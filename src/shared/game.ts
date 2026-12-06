import { parseRow, toTemplate } from './parser';
import { Tracker, type TrackerSummary } from './tracker';
import { YOU, type LogEvent, type LogRow } from './types';

export interface ReplayResult {
  summary: TrackerSummary;
  events: { index: number; event: LogEvent }[];
  /** Player names in order of first appearance. */
  players: string[];
}

/**
 * Work out the local player's name. The log calls you "You" only in steal lines,
 * but every row shows the acting player's avatar. The avatar on "You ..." rows is
 * yours; the player whose own rows carry that same avatar is you.
 * Returns undefined if it can't tell (e.g. no "You" row yet, or avatars are shared).
 */
export function guessMe(rows: LogRow[]): string | undefined {
  return guessMeFromAvatars(rows) ?? guessMeFromRobber(rows);
}

function guessMeFromAvatars(rows: LogRow[]): string | undefined {
  const myAvatars = new Set<string>();
  const avatarsByPlayer = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.avatar || row.chat) continue;
    const { text, players } = toTemplate(row);
    if (text.startsWith('You ')) myAvatars.add(row.avatar);
    else if (text.startsWith('@0 ') && players[0]) {
      let set = avatarsByPlayer.get(players[0]);
      if (!set) avatarsByPlayer.set(players[0], (set = new Set()));
      set.add(row.avatar);
    }
  }
  if (myAvatars.size !== 1) return undefined;
  const mine = [...myAvatars][0]!;
  const matches = [...avatarsByPlayer].filter(([, set]) => set.has(mine)).map(([name]) => name);
  return matches.length === 1 ? matches[0] : undefined;
}

function namedPlayers(events: LogEvent[]): Set<string> {
  const names = new Set<string>();
  for (const e of events) {
    for (const key of ['player', 'from', 'to', 'thief', 'victim', 'winner'] as const) {
      const v = (e as Partial<Record<typeof key, unknown>>)[key];
      if (typeof v === 'string' && v !== YOU) names.add(v);
    }
  }
  return names;
}

/** "You stole ..." always follows your own robber move, so you moved the robber last. */
function guessMeFromRobber(rows: LogRow[]): string | undefined {
  let lastRobberMover: string | undefined;
  for (const row of rows) {
    if (row.chat) continue;
    const { text, players } = toTemplate(row);
    if (/^@0 moved Robber/.test(text)) lastRobberMover = players[0];
    else if (text.startsWith('You stole ') && lastRobberMover) return lastRobberMover;
  }
  return undefined;
}

/** Replay rows (any order; sorted by index here) into a fresh tracker. */
export function replay(rows: LogRow[], me?: string): ReplayResult {
  const sorted = [...rows].sort((a, b) => a.index - b.index);
  const events = sorted.map((row) => ({ index: row.index, event: parseRow(row) }));
  // A saved "I am" choice only counts if that player is in this game (it may be from
  // another game, a guest account, or someone else's saved log).
  const named = namedPlayers(events.map((e) => e.event));
  const tracker = new Tracker(me && named.has(me) ? me : guessMe(sorted));
  for (const { index, event } of events) tracker.apply(event, index);
  return { summary: tracker.summary(), events, players: tracker.players };
}
