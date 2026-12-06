export const RESOURCES = ['lumber', 'brick', 'wool', 'grain', 'ore'] as const;
export type Resource = (typeof RESOURCES)[number];

/** Card counts in RESOURCES order: [lumber, brick, wool, grain, ore]. */
export type Cards = [number, number, number, number, number];

export const emptyCards = (): Cards => [0, 0, 0, 0, 0];

export const resourceIndex = (r: Resource): number => RESOURCES.indexOf(r);

/**
 * One piece of a log row, as read from the page. Rows are reduced to tokens in
 * the content script so the rest of the code never touches Colonist's DOM.
 */
export type Token =
  | { t: 'text'; s: string }
  | { t: 'player'; name: string; color: string }
  | { t: 'icon'; name: string } // asset name without hash, e.g. "card_grain", "road_red"
  | { t: 'hr' };

/** A log row: its position in the game log plus its tokens. */
export interface LogRow {
  index: number;
  tokens: Token[];
  /** True for chat lines shown inline in the log. */
  chat?: boolean;
  /** Avatar icon shown next to the row (e.g. "icon_bot"); used to work out who "You" is. */
  avatar?: string;
}

/** Placeholder the parser uses for "You"/"you"; the tracker maps it to the local player. */
export const YOU = '\u0000you';

/** Name shown for the local player until we know who they are. Can't clash with a real name. */
export const UNKNOWN_ME = 'You (not identified yet)';

export type Piece = 'road' | 'settlement' | 'city';
export type DevCard = 'knight' | 'monopoly' | 'yearofplenty' | 'roadbuilding' | 'vp' | 'unknown';

export type LogEvent =
  /** Cards from the bank with nothing given back: dice income, starting resources, Year of Plenty. */
  | { kind: 'gain'; player: string; cards: Cards; source: 'roll' | 'start' | 'yearofplenty' }
  /** A paid build. */
  | { kind: 'build'; player: string; piece: Piece }
  /** A free placement: opening placements and Road Building roads. */
  | { kind: 'place'; player: string; piece: Piece }
  | { kind: 'buyDev'; player: string }
  | { kind: 'playDev'; player: string; card: DevCard }
  | { kind: 'bankTrade'; player: string; gave: Cards; took: Cards }
  | { kind: 'trade'; from: string; to: string; gave: Cards; got: Cards }
  | { kind: 'discard'; player: string; cards: Cards }
  /** Steal where the card is shown (it involved the local player). */
  | { kind: 'steal'; thief: string; victim: string; resource: Resource }
  /** Steal between two other players: the card is hidden. */
  | { kind: 'stealHidden'; thief: string; victim: string }
  /** Monopoly result: total taken from all other players combined. */
  | { kind: 'monopoly'; player: string; resource: Resource; count: number }
  | { kind: 'roll'; player: string; dice: [number, number] }
  | { kind: 'award'; player: string; award: 'longestRoad' | 'largestArmy'; from?: string }
  | { kind: 'gameOver'; winner: string }
  /** Rows that carry no card information (offers, robber moves, separators...). */
  | { kind: 'info'; what: string }
  /** Rows the parser does not recognise. Shown as warnings so changes to Colonist get noticed. */
  | { kind: 'unknown'; text: string };
