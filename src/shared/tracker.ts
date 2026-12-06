import { emptyCards, RESOURCES, UNKNOWN_ME, YOU, type Cards, type DevCard, type LogEvent, type Piece, type Resource } from './types';

// The tracker keeps a list of possible game states ("worlds"). In each world every
// player's hand is known exactly; worlds only differ in the outcome of hidden steals.
//
// - A hidden steal splits every world into one world per resource the victim could
//   have lost, weighted by how many of that resource the victim held.
// - Any event that would make a hand negative removes that world: it can't be true.
// - Monopoly reports a total; worlds whose total doesn't match are removed.
// - Identical worlds are merged and weights renormalised after every event.
//
// Because worlds hold the whole table, a deduction about one player (e.g. the
// victim spent ore they could only have had if the steal wasn't ore) automatically
// updates the thief too.

export const COSTS: Record<Piece | 'devCard', Cards> = {
  road: [1, 1, 0, 0, 0],
  settlement: [1, 1, 1, 1, 0],
  city: [0, 0, 0, 2, 3],
  devCard: [0, 0, 1, 1, 1],
};

const MAX_WORLDS = 5000;

interface World {
  hands: Cards[]; // indexed like Tracker.players
  weight: number;
}

export interface Warning {
  index: number; // log row index, -1 if not tied to a row
  message: string;
}

export interface ResourceSummary {
  resource: Resource;
  expected: number;
  min: number;
  max: number;
  /** probs[k] = probability the player holds exactly k of this resource. */
  probs: number[];
}

export interface PlayerSummary {
  name: string;
  isMe: boolean;
  total: number;
  resources: ResourceSummary[];
  devBought: number;
  devPlayed: Partial<Record<DevCard, number>>;
  devUnplayed: number;
  /** Probability the player can pay for each item right now. */
  canAfford: Record<Piece | 'devCard', number>;
}

export interface TrackerSummary {
  players: PlayerSummary[];
  worlds: number;
  warnings: Warning[];
  lastIndex: number;
}

export class Tracker {
  players: string[] = [];
  private worlds: World[] = [{ hands: [], weight: 1 }];
  private dev = new Map<string, { bought: number; played: Partial<Record<DevCard, number>> }>();
  warnings: Warning[] = [];
  private lastIndex = -1;
  private hitWorldCap = false;

  /** me: the local player's name, used for "You"/"you" in the log. */
  constructor(private me?: string) {}

  private resolve(name: string): string {
    if (name === YOU) return this.me ?? UNKNOWN_ME;
    return name;
  }

  private idx(rawName: string): number {
    const name = this.resolve(rawName);
    let i = this.players.indexOf(name);
    if (i === -1) {
      i = this.players.length;
      this.players.push(name);
      for (const w of this.worlds) w.hands.push(emptyCards());
    }
    return i;
  }

  private warn(index: number, message: string) {
    this.warnings.push({ index, message });
  }

  /** Apply one log event. Rows must be applied in data-index order. */
  apply(event: LogEvent, index: number) {
    if (index !== this.lastIndex + 1) {
      if (this.lastIndex === -1) this.warn(index, `Log starts at row ${index}, not 0: hands from before that are unknown.`);
      else this.warn(index, `Rows ${this.lastIndex + 1}–${index - 1} are missing: scroll the game log up to recover them.`);
    }
    this.lastIndex = Math.max(this.lastIndex, index);

    switch (event.kind) {
      case 'gain':
        this.delta(index, this.idx(event.player), event.cards);
        break;
      case 'build':
        this.delta(index, this.idx(event.player), neg(COSTS[event.piece]), `build a ${event.piece}`);
        break;
      case 'place':
        this.idx(event.player);
        break;
      case 'buyDev': {
        this.delta(index, this.idx(event.player), neg(COSTS.devCard), 'buy a development card');
        this.devOf(this.resolve(event.player)).bought += 1;
        break;
      }
      case 'playDev': {
        this.idx(event.player);
        const d = this.devOf(this.resolve(event.player));
        d.played[event.card] = (d.played[event.card] ?? 0) + 1;
        break;
      }
      case 'bankTrade':
        this.delta(index, this.idx(event.player), sub(event.took, event.gave), 'trade with the bank');
        break;
      case 'trade': {
        const a = this.idx(event.from);
        const b = this.idx(event.to);
        this.transfer(index, [
          [a, sub(event.got, event.gave)],
          [b, sub(event.gave, event.got)],
        ], 'trade');
        break;
      }
      case 'discard':
        this.delta(index, this.idx(event.player), neg(event.cards), 'discard');
        break;
      case 'steal': {
        const card = emptyCards();
        card[RESOURCES.indexOf(event.resource)] = 1;
        this.transfer(index, [
          [this.idx(event.thief), card],
          [this.idx(event.victim), neg(card)],
        ], 'be robbed');
        break;
      }
      case 'stealHidden':
        this.stealHidden(index, this.idx(event.thief), this.idx(event.victim));
        break;
      case 'monopoly':
        this.monopoly(index, this.idx(event.player), RESOURCES.indexOf(event.resource), event.count);
        break;
      case 'roll':
      case 'award':
      case 'gameOver':
        // Register players in order of appearance; no card change.
        if (event.kind === 'roll') this.idx(event.player);
        break;
      case 'unknown':
        this.warn(index, `Unrecognised log line: "${event.text}"`);
        break;
      case 'info':
        break;
    }
  }

  private devOf(name: string) {
    let d = this.dev.get(name);
    if (!d) this.dev.set(name, (d = { bought: 0, played: {} }));
    return d;
  }

  private delta(index: number, p: number, change: Cards, what = 'do that') {
    this.transfer(index, [[p, change]], what);
  }

  /** Apply card changes to several players at once; drop worlds that go negative. */
  private transfer(index: number, changes: [number, Cards][], what: string) {
    const survivors: World[] = [];
    let failed = changes[0]![0];
    for (const w of this.worlds) {
      const hands = w.hands.map((h) => [...h] as Cards);
      let ok = true;
      for (const [p, c] of changes) {
        const h = hands[p]!;
        for (let r = 0; r < 5; r++) {
          h[r]! += c[r]!;
          if (h[r]! < 0) {
            ok = false;
            failed = p;
          }
        }
      }
      if (ok) survivors.push({ hands, weight: w.weight });
    }
    if (survivors.length > 0) {
      this.worlds = survivors;
    } else {
      // No possible state explains this: a row was missed or misread. Keep going by
      // clamping at zero so one mistake doesn't break the rest of the game.
      const name = this.players[failed] ?? '?';
      this.warn(index, `${name} couldn't ${what} with the cards the tracker thought they had; the tracker was off and has been corrected.`);
      for (const w of this.worlds) {
        for (const [p, c] of changes) {
          const h = w.hands[p]!;
          for (let r = 0; r < 5; r++) h[r] = Math.max(0, h[r]! + c[r]!);
        }
      }
    }
    this.normalise();
  }

  private stealHidden(index: number, thief: number, victim: number) {
    const next: World[] = [];
    for (const w of this.worlds) {
      const vh = w.hands[victim]!;
      const n = sum(vh);
      if (n === 0) continue; // Colonist doesn't log a steal from an empty hand.
      for (let r = 0; r < 5; r++) {
        if (vh[r] === 0) continue;
        const hands = w.hands.map((h) => [...h] as Cards);
        hands[victim]![r]! -= 1;
        hands[thief]![r]! += 1;
        next.push({ hands, weight: (w.weight * vh[r]!) / n });
      }
    }
    if (next.length === 0) {
      this.warn(index, `${this.players[victim]} was robbed but the tracker thought they had no cards; the steal was ignored.`);
      return;
    }
    this.worlds = next;
    this.normalise();
  }

  private monopoly(index: number, player: number, r: number, count: number) {
    const survivors: World[] = [];
    for (const w of this.worlds) {
      let total = 0;
      w.hands.forEach((h, q) => {
        if (q !== player) total += h[r]!;
      });
      if (total !== count) continue;
      const hands = w.hands.map((h) => [...h] as Cards);
      hands.forEach((h, q) => {
        if (q !== player) h[r] = 0;
      });
      hands[player]![r]! += count;
      survivors.push({ hands, weight: w.weight });
    }
    if (survivors.length === 0) {
      this.warn(index, `Monopoly took ${count} ${RESOURCES[r]}, which doesn't match any possible state; the tracker was off and has been corrected.`);
      for (const w of this.worlds) {
        w.hands.forEach((h, q) => {
          if (q !== player) h[r] = 0;
        });
        w.hands[player]![r]! += count;
      }
    } else {
      this.worlds = survivors;
    }
    this.normalise();
  }

  /** Merge identical worlds, renormalise weights, cap the number of worlds. */
  private normalise() {
    const merged = new Map<string, World>();
    for (const w of this.worlds) {
      const key = w.hands.map((h) => h.join(',')).join('|');
      const existing = merged.get(key);
      if (existing) existing.weight += w.weight;
      else merged.set(key, w);
    }
    let worlds = [...merged.values()];
    if (worlds.length > MAX_WORLDS) {
      worlds.sort((a, b) => b.weight - a.weight);
      worlds = worlds.slice(0, MAX_WORLDS);
      if (!this.hitWorldCap) {
        this.hitWorldCap = true;
        this.warn(this.lastIndex, `Too many possible states; keeping the ${MAX_WORLDS} most likely.`);
      }
    }
    const total = worlds.reduce((s, w) => s + w.weight, 0);
    for (const w of worlds) w.weight /= total;
    this.worlds = worlds;
  }

  summary(): TrackerSummary {
    const players = this.players.map((name, p): PlayerSummary => {
      const resources = RESOURCES.map((resource, r): ResourceSummary => {
        const probs: number[] = [];
        let expected = 0;
        let min = Infinity;
        let max = -Infinity;
        for (const w of this.worlds) {
          const k = w.hands[p]![r]!;
          probs[k] = (probs[k] ?? 0) + w.weight;
          expected += k * w.weight;
          min = Math.min(min, k);
          max = Math.max(max, k);
        }
        for (let k = 0; k < probs.length; k++) probs[k] ??= 0;
        return { resource, expected, min, max, probs };
      });
      const canAfford = {} as Record<Piece | 'devCard', number>;
      for (const [item, cost] of Object.entries(COSTS) as [Piece | 'devCard', Cards][]) {
        canAfford[item] = this.worlds.reduce((s, w) => (w.hands[p]!.every((c, r) => c >= cost[r]!) ? s + w.weight : s), 0);
      }
      const d = this.dev.get(name) ?? { bought: 0, played: {} };
      const played = Object.values(d.played).reduce((s, n) => s + (n ?? 0), 0);
      return {
        name,
        isMe: name === this.me,
        total: Math.round(resources.reduce((s, r) => s + r.expected, 0) * 100) / 100,
        resources,
        devBought: d.bought,
        devPlayed: d.played,
        devUnplayed: Math.max(0, d.bought - played),
        canAfford,
      };
    });
    return { players, worlds: this.worlds.length, warnings: this.warnings, lastIndex: this.lastIndex };
  }
}

const neg = (c: Cards): Cards => c.map((x) => -x) as Cards;
const sub = (a: Cards, b: Cards): Cards => a.map((x, i) => x - b[i]!) as Cards;
const sum = (c: Cards): number => c.reduce((s, x) => s + x, 0);
