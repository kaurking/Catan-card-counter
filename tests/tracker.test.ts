import { describe, expect, it } from 'vitest';
import { guessMe, replay } from '../src/shared/game';
import { Tracker, type PlayerSummary } from '../src/shared/tracker';
import type { Cards, LogEvent } from '../src/shared/types';
import { loadSample } from './helpers';

function run(events: LogEvent[], me?: string) {
  const t = new Tracker(me);
  events.forEach((e, i) => t.apply(e, i));
  return t.summary();
}
const get = (players: PlayerSummary[], name: string) => players.find((p) => p.name === name)!;
const res = (p: PlayerSummary, r: string) => p.resources.find((x) => x.resource === r)!;
const gain = (player: string, cards: Cards): LogEvent => ({ kind: 'gain', player, cards, source: 'roll' });

describe('hidden steals', () => {
  // Bob holds 2 lumber + 1 ore; Alice steals a hidden card.
  const setup: LogEvent[] = [gain('Alice', [0, 0, 0, 0, 0]), gain('Bob', [2, 0, 0, 0, 1]), { kind: 'stealHidden', thief: 'Alice', victim: 'Bob' }];

  it('splits into one state per possible card, weighted by count', () => {
    const s = run(setup);
    expect(s.worlds).toBe(2);
    expect(res(get(s.players, 'Alice'), 'lumber').probs[1]).toBeCloseTo(2 / 3);
    expect(res(get(s.players, 'Alice'), 'ore').probs[1]).toBeCloseTo(1 / 3);
    expect(get(s.players, 'Alice').total).toBe(1);
    expect(get(s.players, 'Bob').total).toBe(2);
  });

  it('a deduction about the victim also updates the thief', () => {
    // Bob spends ore without gaining any: the steal can't have been ore.
    const s = run([...setup, { kind: 'bankTrade', player: 'Bob', gave: [0, 0, 0, 0, 1], took: [0, 0, 1, 0, 0] }]);
    expect(s.worlds).toBe(1);
    expect(res(get(s.players, 'Alice'), 'lumber').min).toBe(1);
    expect(res(get(s.players, 'Bob'), 'lumber').max).toBe(1);
    expect(s.warnings).toEqual([]);
  });

  it('the thief spending the stolen card resolves it', () => {
    const s = run([...setup, { kind: 'discard', player: 'Alice', cards: [0, 0, 0, 0, 1] }]);
    expect(s.worlds).toBe(1);
    expect(res(get(s.players, 'Bob'), 'ore').max).toBe(0);
    expect(res(get(s.players, 'Bob'), 'lumber').min).toBe(2);
  });

  it('merges states that end up identical', () => {
    // Bob has only lumber: both "steals" lead to the same state.
    const s = run([gain('Alice', [0, 0, 0, 0, 0]), gain('Bob', [3, 0, 0, 0, 0]), { kind: 'stealHidden', thief: 'Alice', victim: 'Bob' }]);
    expect(s.worlds).toBe(1);
  });
});

describe('monopoly', () => {
  const setup: LogEvent[] = [
    gain('Alice', [0, 0, 0, 0, 0]),
    gain('Bob', [1, 0, 0, 0, 1]),
    gain('Carol', [2, 0, 0, 0, 0]),
    { kind: 'stealHidden', thief: 'Alice', victim: 'Bob' }, // lumber (1/2) or ore (1/2)
  ];

  it('keeps states whose total matches and zeroes everyone else', () => {
    // If Alice stole the lumber, Bob+Carol have 2 lumber; otherwise 3. Dave plays Monopoly and takes 3:
    // Alice holds 1 in the "lumber" state, so totals across Alice+Bob+Carol are 3 either way.
    const s = run([...setup, gain('Dave', [0, 0, 0, 0, 0]), { kind: 'monopoly', player: 'Dave', resource: 'lumber', count: 3 }]);
    expect(s.warnings).toEqual([]);
    expect(res(get(s.players, 'Dave'), 'lumber').min).toBe(3);
    for (const name of ['Alice', 'Bob', 'Carol']) expect(res(get(s.players, name), 'lumber').max).toBe(0);
  });

  it('removes states whose total does not match', () => {
    // Alice plays Monopoly on lumber and gets 3 -> Bob still had his lumber -> she stole the ore.
    const s = run([...setup, { kind: 'monopoly', player: 'Alice', resource: 'lumber', count: 3 }]);
    expect(s.worlds).toBe(1);
    expect(res(get(s.players, 'Alice'), 'ore').min).toBe(1);
    expect(res(get(s.players, 'Alice'), 'lumber').min).toBe(3);
  });

  it('warns and recovers when no state matches', () => {
    const s = run([...setup, { kind: 'monopoly', player: 'Alice', resource: 'lumber', count: 9 }]);
    expect(s.warnings).toHaveLength(1);
    expect(res(get(s.players, 'Alice'), 'lumber').min).toBeGreaterThanOrEqual(9);
  });
});

describe('contradictions', () => {
  it('warns instead of breaking when a hand would go negative', () => {
    const s = run([gain('Alice', [0, 0, 0, 0, 0]), { kind: 'build', player: 'Alice', piece: 'city' }]);
    expect(s.warnings).toHaveLength(1);
    expect(get(s.players, 'Alice').total).toBe(0);
  });
});

describe('recorded bot game (samples/game1.html)', () => {
  const rows = loadSample('game1.html');

  it('works out who "You" is from avatars', () => {
    expect(guessMe(rows)).toBe('Memedelivery');
  });

  it('replays the whole game with no contradictions', () => {
    const { summary } = replay(rows);
    expect(summary.warnings).toEqual([]);
    const totals = Object.fromEntries(summary.players.map((p) => [p.name, p.total]));
    // Totals are certain even with hidden steals (each one moves exactly one card).
    // Cross-checked against an independent per-event tally of the same log.
    expect(totals).toEqual({ Dorsy: 6, Memedelivery: 2, Morry: 21, Ernest: 5 });
  });

  it('knows the local player\'s hand exactly', () => {
    const me = replay(rows).summary.players.find((p) => p.isMe)!;
    expect(me.name).toBe('Memedelivery');
    for (const r of me.resources) expect(r.min).toBe(r.max);
  });

  it('resolves Ernest\'s hidden steal (row 94) when he discards a lumber he could only have stolen (row 125)', () => {
    const before = replay(rows.filter((r) => r.index <= 124)).summary;
    const after = replay(rows.filter((r) => r.index <= 125)).summary;
    const ernestLumberBefore = res(get(before.players, 'Ernest'), 'lumber');
    expect(ernestLumberBefore.min).toBe(0);
    expect(ernestLumberBefore.max).toBeGreaterThanOrEqual(1);
    expect(after.warnings).toEqual([]);
    expect(after.worlds).toBeLessThan(before.worlds);
  });

  it('counts development cards', () => {
    const me = replay(rows).summary.players.find((p) => p.isMe)!;
    expect(me.devBought).toBe(7);
    expect(me.devPlayed).toEqual({ knight: 2 });
    expect(me.devUnplayed).toBe(5);
  });
});

describe('working out who "You" is', () => {
  it('falls back to the robber move when avatars are missing', () => {
    const rows = loadSample('game1.html').map(({ avatar: _avatar, ...rest }) => rest);
    expect(guessMe(rows)).toBe('Memedelivery');
  });
});

describe('the "I am" choice', () => {
  const rows = loadSample('game1.html');

  it('ignores a saved name that is not in this game', () => {
    const { summary } = replay(rows, 'Alice');
    expect(summary.players.map((p) => p.name)).not.toContain('Alice');
    expect(summary.players.find((p) => p.isMe)?.name).toBe('Memedelivery');
    expect(summary.warnings).toEqual([]);
  });

  it('uses a placeholder that cannot clash with a player named "You"', () => {
    const t = new Tracker();
    t.apply({ kind: 'gain', player: 'You', cards: [1, 0, 0, 0, 0], source: 'roll' }, 0);
    t.apply({ kind: 'steal', thief: 'You', victim: '\u0000you', resource: 'lumber' }, 1);
    expect(t.players).toEqual(['You', 'You (not identified yet)']);
  });
});
