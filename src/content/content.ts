// Runs on colonist.io. Reads the game log and forwards rows to the extension.
// It only reads the page: no DOM changes, no network requests, nothing injected.
//
// Colonist's log is a virtual list: only ~8 rows exist in the DOM at a time, keyed by
// data-index. We keep every row we ever see so the counter window can replay the
// whole game.

import type { ContentMessage, GetAllResponse, PanelMessage } from '../shared/messages';
import { extractRow, rowSignature, SELECTORS } from '../shared/tokens';
import type { LogRow } from '../shared/types';

interface Stored {
  row: LogRow;
  /** Content only: the avatar is left out because it changes when a player disconnects or a bot takes over. */
  sig: string;
}

/** Rows 0-1 ("Happy settling!" and a separator) are identical in every game. */
const FIRST_GAME_SPECIFIC_ROW = 2;

let location_ = currentLocation();
let resets = 0;
let gameId = makeGameId();
let committed = new Map<number, Stored>();
/**
 * Rows read once. A row is accepted on its second identical read (icons can render
 * after the text), or when it leaves the screen before a second read.
 */
let pending = new Map<number, Stored>();

function currentLocation(): string {
  return `${location.pathname}${location.search}${location.hash}`;
}

// Same room + same reset count = same game, so a page refresh mid-game keeps the
// rows the counter window already has.
function makeGameId(): string {
  return `${location_}|${resets}`;
}

let stopped = false;
function send(message: ContentMessage) {
  if (stopped) return;
  if (!chrome.runtime?.id) {
    // The extension was reloaded or removed; this copy of the script is orphaned.
    stop();
    return;
  }
  try {
    // Fails harmlessly when the counter window isn't open.
    chrome.runtime.sendMessage(message).catch(() => {});
  } catch {
    stop();
  }
}

function reset() {
  resets += 1;
  gameId = makeGameId();
  committed = new Map();
  pending = new Map();
  send({ type: 'ccc/reset', gameId });
}

function scan() {
  if (stopped) return;
  if (currentLocation() !== location_) {
    location_ = currentLocation();
    resets = 0;
    gameId = makeGameId();
    committed = new Map();
    pending = new Map();
    send({ type: 'ccc/reset', gameId });
  }

  const seen = new Map<number, Stored>();
  for (const el of document.querySelectorAll(SELECTORS.row)) {
    const row = extractRow(el);
    if (row) seen.set(row.index, { row, sig: rowSignature(row) });
  }

  // A row we already accepted now shows different content: a new game started in
  // this tab (Colonist reuses the tab and the log for "play again").
  // (A row that only gained content, e.g. a tooltip appearing, is just an update.)
  for (const [index, s] of seen) {
    const old = committed.get(index);
    if (old && old.sig !== s.sig && index >= FIRST_GAME_SPECIFIC_ROW && !onlyGained(old.row, s.row)) {
      reset();
      break;
    }
  }

  const accepted: LogRow[] = [];
  const accept = (s: Stored) => {
    committed.set(s.row.index, s);
    accepted.push(s.row);
  };

  for (const [index, s] of seen) {
    const old = committed.get(index);
    if (old?.sig === s.sig) {
      if (s.row.avatar !== old.row.avatar) old.row = s.row; // keep the latest avatar, don't resend
      continue;
    }
    const p = pending.get(index);
    if (p?.sig === s.sig) {
      pending.delete(index);
      accept(s);
    } else {
      pending.set(index, s);
    }
  }
  // Rows that scrolled out of view after only one read: better to keep them than lose them.
  for (const [index, p] of pending) {
    if (!seen.has(index)) {
      pending.delete(index);
      if (!committed.has(index)) accept(p);
    }
  }

  if (accepted.length > 0) send({ type: 'ccc/rows', gameId, rows: accepted });
}

function words(row: LogRow): string[] {
  return row.tokens.flatMap((t) =>
    t.t === 'text' ? t.s.split(/\s+/).filter(Boolean) : t.t === 'player' ? [`@${t.name}`] : t.t === 'icon' ? [`[${t.name}]`] : ['--'],
  );
}

/** True if every word of the old row still appears, in order, in the new row. */
function onlyGained(oldRow: LogRow, newRow: LogRow): boolean {
  const next = words(newRow);
  let i = 0;
  for (const w of words(oldRow)) {
    while (i < next.length && next[i] !== w) i++;
    if (i === next.length) return false;
    i++;
  }
  return true;
}

let scheduled = false;
function scheduleScan() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    scan();
  }, 60);
}

const observer = new MutationObserver(scheduleScan);
observer.observe(document.body, { childList: true, subtree: true, characterData: true });
// Second read for rows that stop changing, and a safety net for missed mutations.
const interval = setInterval(scan, 400);
const onVisible = () => {
  if (!document.hidden) scan();
};
document.addEventListener('visibilitychange', onVisible);

function stop() {
  stopped = true;
  observer.disconnect();
  clearInterval(interval);
  document.removeEventListener('visibilitychange', onVisible);
}

scan();

chrome.runtime.onMessage.addListener((message: PanelMessage, _sender, sendResponse) => {
  if (message?.type === 'ccc/getAll') {
    const response: GetAllResponse = {
      gameId,
      rows: [...committed.values()].map((s) => s.row).sort((a, b) => a.index - b.index),
    };
    sendResponse(response);
  } else if (message?.type === 'ccc/resetGame') {
    reset();
    scan();
  }
  return false;
});
