import { describe, expect, it } from 'vitest';
import { parseRow } from '../src/shared/parser';
import { YOU } from '../src/shared/types';
import { icon, loadSample, player, rowFromHtml } from './helpers';

const rows = loadSample('game1.html');
const events = rows.map((r) => ({ index: r.index, event: parseRow(r) }));
const byIndex = new Map(events.map((e) => [e.index, e.event]));

describe('recorded bot game (samples/game1.html)', () => {
  it('extracts every row with no gaps', () => {
    expect(rows).toHaveLength(474);
    expect(rows.map((r) => r.index)).toEqual([...Array(474).keys()]);
  });

  it('recognises every row', () => {
    expect(events.filter((e) => e.event.kind === 'unknown')).toEqual([]);
  });

  it('finds the expected number of each event', () => {
    const counts: Record<string, number> = {};
    for (const { event } of events) counts[event.kind] = (counts[event.kind] ?? 0) + 1;
    expect(counts).toMatchObject({
      gain: 128, // 124 "got" + 4 starting resources
      build: 34, // 19 roads + 8 settlements + 7 cities
      place: 16,
      buyDev: 10,
      playDev: 4,
      bankTrade: 25,
      trade: 17,
      discard: 4,
      steal: 11,
      stealHidden: 5,
      roll: 70,
      award: 2,
      gameOver: 1,
    });
  });

  it('parses specific rows correctly', () => {
    expect(byIndex.get(15)).toEqual({ kind: 'gain', player: 'Ernest', cards: [0, 1, 2, 0, 0], source: 'start' });
    expect(byIndex.get(30)).toEqual({ kind: 'roll', player: 'Dorsy', dice: [2, 2] });
    expect(byIndex.get(42)).toEqual({ kind: 'trade', from: 'Memedelivery', to: 'Morry', gave: [0, 1, 0, 0, 0], got: [1, 0, 0, 0, 0] });
    expect(byIndex.get(54)).toEqual({ kind: 'stealHidden', thief: 'Dorsy', victim: 'Morry' });
    expect(byIndex.get(78)).toEqual({ kind: 'bankTrade', player: 'Dorsy', gave: [4, 0, 0, 0, 0], took: [0, 0, 1, 0, 0] });
    expect(byIndex.get(127)).toEqual({ kind: 'steal', thief: 'Ernest', victim: YOU, resource: 'lumber' });
    expect(byIndex.get(169)).toEqual({ kind: 'playDev', player: 'Memedelivery', card: 'knight' });
    expect(byIndex.get(171)).toEqual({ kind: 'steal', thief: YOU, victim: 'Morry', resource: 'lumber' });
    expect(byIndex.get(470)).toEqual({ kind: 'award', player: 'Morry', from: 'Memedelivery', award: 'longestRoad' });
    expect(byIndex.get(472)).toEqual({ kind: 'gameOver', winner: 'Morry' });
  });

  it('treats trade offers and counter offers as information only', () => {
    expect(byIndex.get(33)).toEqual({ kind: 'info', what: 'trade offer' });
    expect(byIndex.get(96)).toEqual({ kind: 'info', what: 'trade offer' });
  });
});

// Events that weren't in the recorded game. Markup follows Colonist's templates
// (docs/log-format.md) and real logs from other trackers.
describe('events not in the recording', () => {
  it('Monopoly: one total, no victims, lowercase alt text', () => {
    const used = rowFromHtml(1, `<span class="messagePart-A">${player('Ann')} used </span><div class="tooltipTrigger-B"><span> Monopoly ${icon('card_monopoly', 'Monopoly')} </span></div>`);
    const took = rowFromHtml(2, `<span class="messagePart-A">${player('Ann')} stole 6 ${icon('card_grain', 'grain')}</span>`);
    expect(parseRow(used)).toEqual({ kind: 'playDev', player: 'Ann', card: 'monopoly' });
    expect(parseRow(took)).toEqual({ kind: 'monopoly', player: 'Ann', resource: 'grain', count: 6 });
  });

  it('Year of Plenty', () => {
    const used = rowFromHtml(1, `<span>${player('Ann')} used </span><div><span> Year of Plenty ${icon('card_yearofplenty', 'Year of Plenty')} </span></div>`);
    const took = rowFromHtml(2, `<span>${player('Ann')} took from bank ${icon('card_ore', 'Ore')} ${icon('card_ore', 'Ore')}</span>`);
    expect(parseRow(used)).toEqual({ kind: 'playDev', player: 'Ann', card: 'yearofplenty' });
    expect(parseRow(took)).toEqual({ kind: 'gain', player: 'Ann', cards: [0, 0, 0, 0, 2], source: 'yearofplenty' });
  });

  it('Road Building roads are free placements', () => {
    const used = rowFromHtml(1, `<span>${player('Ann')} used </span><div><span> Road Building ${icon('card_roadbuilding', 'Road Building')} </span></div>`);
    const road = rowFromHtml(2, `<span>${player('Ann')} placed a Road ${icon('road_red', 'road')}</span>`);
    expect(parseRow(used)).toEqual({ kind: 'playDev', player: 'Ann', card: 'roadbuilding' });
    expect(parseRow(road)).toEqual({ kind: 'place', player: 'Ann', piece: 'road' });
  });

  it('Largest Army received and passed', () => {
    const got = rowFromHtml(1, `<span>${player('Ann')} received Largest Army ${icon('icon_largest_army', 'largest army')} (<span class="vp-text">+2 VPs</span>)</span>`);
    const passed = rowFromHtml(2, `<span>Largest Army ${icon('icon_largest_army', 'largest army')} passed from ${player('Ann')} to ${player('Bob')} (<span class="vp-text">+2 VPs</span>)</span>`);
    expect(parseRow(got)).toEqual({ kind: 'award', player: 'Ann', award: 'largestArmy' });
    expect(parseRow(passed)).toEqual({ kind: 'award', player: 'Bob', from: 'Ann', award: 'largestArmy' });
  });

  it('flags lines it does not recognise', () => {
    const odd = rowFromHtml(1, `<span>${player('Ann')} did something new</span>`);
    expect(parseRow(odd)).toEqual({ kind: 'unknown', text: 'Ann did something new' });
  });
});
