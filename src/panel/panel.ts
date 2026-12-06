// The counter window. Live mode follows the Colonist tab; replay mode steps through
// a log file saved with tools/record-log.js. Either way the whole game is replayed
// from its rows on every update: it takes milliseconds and keeps things simple
// (late rows, filled gaps and a changed "I am" all just work).

import { replay } from '../shared/game';
import type { ContentMessage, GetAllMessage, GetAllResponse, ResetGameMessage } from '../shared/messages';
import { extractRows } from '../shared/tokens';
import type { PlayerSummary, ResourceSummary } from '../shared/tracker';
import { UNKNOWN_ME, type LogRow } from '../shared/types';

const COLONIST_URLS = ['https://colonist.io/*'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $<HTMLDivElement>('status');
const meSelect = $<HTMLSelectElement>('me');
const loadButton = $<HTMLButtonElement>('load');
const liveButton = $<HTMLButtonElement>('live');
const resetButton = $<HTMLButtonElement>('reset');
const fileInput = $<HTMLInputElement>('file');
const replayBox = $<HTMLDivElement>('replay');
const stepInput = $<HTMLInputElement>('step');
const stepLabel = $<HTMLSpanElement>('stepLabel');
const tbody = document.querySelector<HTMLTableSectionElement>('#hands tbody')!;
const warningsBox = $<HTMLDetailsElement>('warningsBox');
const warningsTitle = $<HTMLElement>('warningsTitle');
const warningsList = $<HTMLUListElement>('warnings');

type Mode = { kind: 'live'; tabId?: number; gameId?: string } | { kind: 'replay'; fileName: string };

let mode: Mode = { kind: 'live' };
let rows = new Map<number, LogRow>();
let me = '';
/** When the followed tab last sent rows; used to switch to another Colonist tab. */
let lastHeard = 0;
/** Bumped on every (re)connect so an older, slower connect can't overwrite a newer state. */
let connectGeneration = 0;
const SWITCH_TAB_AFTER_MS = 15000;

// ---------- rendering ----------

let renderQueued = false;
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  let list = [...rows.values()].sort((a, b) => a.index - b.index);
  if (mode.kind === 'replay') {
    const upTo = Number(stepInput.value);
    list = list.filter((r) => r.index <= upTo);
    stepLabel.textContent = `row ${upTo} of ${stepInput.max}`;
  }
  const result = replay(list, me || undefined);
  const { summary } = result;

  updateMeOptions(result.players, summary.players.find((p) => p.isMe)?.name);

  tbody.replaceChildren(...summary.players.flatMap(playerRows));

  const warnings = summary.warnings;
  warningsBox.hidden = warnings.length === 0;
  warningsTitle.textContent = `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
  warningsList.replaceChildren(
    ...warnings.slice(-50).map((w) => {
      const li = document.createElement('li');
      li.textContent = w.index >= 0 ? `Row ${w.index}: ${w.message}` : w.message;
      return li;
    }),
  );

  if (mode.kind === 'live') {
    if (mode.tabId === undefined) setStatus('No Colonist tab found. Open a game on colonist.io, then this window picks it up.');
    else if (list.length === 0) setStatus('Watching the Colonist tab. Waiting for the game log…');
    else setStatus(`Live · ${list.length} log rows · ${summary.worlds} possible state${summary.worlds === 1 ? '' : 's'}`, true);
  } else {
    setStatus(`Replay of ${mode.fileName} · ${summary.worlds} possible state${summary.worlds === 1 ? '' : 's'}`, true);
  }
}

function setStatus(text: string, ok = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('ok', ok);
}

function playerRows(p: PlayerSummary): HTMLTableRowElement[] {
  const tr = document.createElement('tr');
  tr.className = 'player';
  const name = cell('td', p.name, 'name');
  if (p.isMe) name.append(' ', Object.assign(document.createElement('span'), { className: 'you', textContent: '(you)' }));
  tr.append(name, ...p.resources.map(countCell), cell('td', fmt(p.total), 'total'), devCell(p));

  const afford = document.createElement('tr');
  afford.className = 'afford';
  const td = document.createElement('td');
  td.colSpan = 8;
  td.className = 'afford';
  const parts: [string, number][] = [
    ['road', p.canAfford.road],
    ['settlement', p.canAfford.settlement],
    ['city', p.canAfford.city],
    ['dev card', p.canAfford.devCard],
  ];
  td.append('Can buy: ');
  parts.forEach(([label, prob], i) => {
    if (i > 0) td.append(' · ');
    const b = document.createElement('b');
    b.textContent = pct(prob);
    td.append(`${label} `, b);
  });
  afford.append(td);
  return [tr, afford];
}

function countCell(r: ResourceSummary): HTMLTableCellElement {
  if (r.min === r.max) return cell('td', String(r.min), r.min === 0 ? 'count zero' : 'count');
  const td = cell('td', `${r.min}–${r.max}`, 'count unsure');
  td.title = r.probs
    .map((p, k) => (p > 0.0005 ? `${k}: ${pct(p)}` : ''))
    .filter(Boolean)
    .join('\n');
  return td;
}

function devCell(p: PlayerSummary): HTMLTableCellElement {
  const td = cell('td', String(p.devUnplayed), 'dev');
  const played = Object.entries(p.devPlayed)
    .map(([card, n]) => `${n}× ${card}`)
    .join(', ');
  td.title = `Bought ${p.devBought}${played ? `, played ${played}` : ''}`;
  return td;
}

function cell(tag: 'td' | 'th', text: string, className = ''): HTMLTableCellElement {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const pct = (p: number) => (p >= 0.995 ? '100%' : p <= 0.005 ? '0%' : `${Math.round(p * 100)}%`);

function updateMeOptions(players: string[], current?: string) {
  const wanted = ['', ...players.filter((p) => p !== UNKNOWN_ME)];
  const have = [...meSelect.options].map((o) => o.value);
  if (wanted.join('\n') !== have.join('\n')) {
    meSelect.replaceChildren(
      ...wanted.map((name) => {
        const o = document.createElement('option');
        o.value = name;
        o.textContent = name || '(auto)';
        return o;
      }),
    );
  }
  meSelect.value = me && players.includes(me) ? me : '';
  meSelect.options[0]!.textContent = !me && current ? `(auto: ${current})` : '(auto)';
}

// ---------- live mode ----------

async function findColonistTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({ url: COLONIST_URLS });
  return tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

async function connectLive(tabId?: number) {
  const generation = ++connectGeneration;
  const live: Mode = { kind: 'live' };
  mode = live;
  rows = new Map();
  const id = tabId ?? (await findColonistTab())?.id;
  if (generation !== connectGeneration) return;
  if (id !== undefined) {
    live.tabId = id;
    lastHeard = Date.now();
    try {
      const response = (await chrome.tabs.sendMessage(id, { type: 'ccc/getAll' } satisfies GetAllMessage)) as GetAllResponse | undefined;
      if (generation !== connectGeneration) return;
      if (response) {
        // Rows that arrived while we waited are kept unless they belong to another game.
        if (live.gameId && live.gameId !== response.gameId) rows = new Map();
        live.gameId = response.gameId;
        for (const r of response.rows) rows.set(r.index, r);
      }
    } catch {
      if (generation !== connectGeneration) return;
      // The tab was opened before the extension was installed/reloaded: it needs a refresh.
      setStatus('Found a Colonist tab, but it needs a page refresh before the counter can read it.');
      return;
    }
  }
  queueRender();
}

chrome.runtime.onMessage.addListener((message: ContentMessage, sender) => {
  if (mode.kind !== 'live') return;
  if (message?.type !== 'ccc/rows' && message?.type !== 'ccc/reset') return;
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  if (mode.tabId !== undefined && tabId !== mode.tabId) {
    // Another Colonist tab is active while the followed one has gone quiet: follow it.
    if (Date.now() - lastHeard > SWITCH_TAB_AFTER_MS) void connectLive(tabId);
    return;
  }
  if (mode.tabId === undefined) mode.tabId = tabId; // first Colonist tab to speak up
  lastHeard = Date.now();

  if (message.type === 'ccc/reset' || (mode.gameId && message.gameId !== mode.gameId)) {
    rows = new Map();
  }
  mode.gameId = message.gameId;
  if (message.type === 'ccc/rows') for (const r of message.rows) rows.set(r.index, r);
  queueRender();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (mode.kind === 'live' && mode.tabId === tabId) void connectLive();
});

resetButton.addEventListener('click', async () => {
  if (mode.kind !== 'live' || mode.tabId === undefined) return;
  rows = new Map();
  queueRender();
  try {
    await chrome.tabs.sendMessage(mode.tabId, { type: 'ccc/resetGame' } satisfies ResetGameMessage);
  } catch {
    // Tab gone; onRemoved will reconnect.
  }
});

// Retry finding a tab while none is known (e.g. the window was opened before the game).
setInterval(() => {
  if (mode.kind === 'live' && mode.tabId === undefined) void connectLive();
}, 3000);

// ---------- replay mode ----------

loadButton.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const doc = new DOMParser().parseFromString(await file.text(), 'text/html');
  const loaded = extractRows(doc);
  fileInput.value = '';
  if (loaded.length === 0) {
    setStatus(`No game log rows found in ${file.name}.`);
    return;
  }
  connectGeneration++; // cancel any connect in progress
  mode = { kind: 'replay', fileName: file.name };
  rows = new Map(loaded.map((r) => [r.index, r]));
  resetButton.hidden = true;
  const last = loaded[loaded.length - 1]!.index;
  stepInput.max = String(last);
  stepInput.value = String(last);
  replayBox.hidden = false;
  liveButton.hidden = false;
  queueRender();
});

stepInput.addEventListener('input', queueRender);

liveButton.addEventListener('click', async () => {
  replayBox.hidden = true;
  liveButton.hidden = true;
  resetButton.hidden = false;
  await connectLive();
});

// ---------- "I am" ----------

meSelect.addEventListener('change', async () => {
  me = meSelect.value;
  await chrome.storage.local.set({ me });
  queueRender();
});

async function init() {
  const stored = await chrome.storage.local.get('me');
  me = typeof stored.me === 'string' ? stored.me : '';
  await connectLive();
}

void init();
