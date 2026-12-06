import { emptyCards, RESOURCES, YOU, type Cards, type DevCard, type LogEvent, type LogRow, type Piece, type Resource } from './types';

// Every pattern here is either seen in a real recorded game (samples/game1.html) or
// taken from Colonist's own log templates (see docs/log-format.md).
//
// A row's tokens are first turned into a "template" string: players become @0, @1...
// (their names are kept in a side array), icons become [icon_name], text stays as is.
// Example: "@0 gave bank [card_lumber] [card_lumber] [card_lumber] [card_lumber] and took [card_wool]"

interface Template {
  text: string;
  players: string[];
}

export function toTemplate(row: LogRow): Template {
  const players: string[] = [];
  let text = '';
  for (const tok of row.tokens) {
    if (tok.t === 'text') text += tok.s;
    else if (tok.t === 'player') {
      text += ` @${players.length} `;
      players.push(tok.name);
    } else if (tok.t === 'icon') text += ` [${tok.name}] `;
    else text += ' ---- ';
  }
  return { text: text.replace(/\s+/g, ' ').trim(), players };
}

/** Count resource icons in a template fragment: "[card_ore] [card_ore] [card_wool]" -> [0,0,1,0,2]. */
export function cardsIn(fragment: string): Cards {
  const cards = emptyCards();
  for (const m of fragment.matchAll(/\[card_(lumber|brick|wool|grain|ore)\]/g)) {
    cards[RESOURCES.indexOf(m[1] as Resource)]! += 1;
  }
  return cards;
}

const PIECES: Record<string, Piece> = { Road: 'road', Settlement: 'settlement', City: 'city' };

function devCard(fragment: string): DevCard {
  if (/card_knight|Knight/.test(fragment)) return 'knight';
  if (/card_monopoly|Monopoly/.test(fragment)) return 'monopoly';
  if (/card_yearofplenty|Year of Plenty/.test(fragment)) return 'yearofplenty';
  if (/card_roadbuilding|Road Building/.test(fragment)) return 'roadbuilding';
  if (/card_vp|Victory Point/i.test(fragment)) return 'vp';
  return 'unknown';
}

// Actor at the start of a line: "@0" or "You". Object: "@1" or "you".
const ACTOR = '(@\\d+|You)';
const OBJECT = '(@\\d+|you)';

/** Rows that carry no card information. Matched after the real events. */
const INFO_PATTERNS: [RegExp, string][] = [
  [/^----$/, 'separator'],
  [/^Happy settling!/, 'welcome'],
  [/ wants to give /, 'trade offer'],
  [/ proposed counter offer /, 'trade offer'],
  [/ moved Robber /, 'robber move'],
  [/ is blocked by the Robber/, 'robber block'],
  [/^Bot is selecting cards to discard/, 'discard prompt'],
  [/^Bot is /, 'bot action'], // e.g. "Bot is placing a road for X" when a player is away
  [/ (has )?(re)?connected| disconnected| left the game| joined the game/, 'connection'],
  [/ is now (controlled by )?a? ?bot|replaced by (a )?bot/i, 'bot takeover'],
  [/Karma/i, 'karma'],
  [/^@\d+ lost (Longest Road|Largest Army)/, 'award lost'],
  [/Game Paused|Game Resumed/i, 'pause'],
];

export function parseRow(row: LogRow): LogEvent {
  if (row.chat) return { kind: 'info', what: 'chat' };
  const { text, players } = toTemplate(row);
  const who = (ref: string): string => (ref === 'You' || ref === 'you' ? YOU : players[Number(ref.slice(1))] ?? '?');
  let m: RegExpExecArray | null;

  if ((m = new RegExp(`^${ACTOR} (got|received starting resources) (.*)$`).exec(text)))
    return { kind: 'gain', player: who(m[1]!), cards: cardsIn(m[3]!), source: m[2] === 'got' ? 'roll' : 'start' };

  if ((m = new RegExp(`^${ACTOR} took from bank (.*)$`).exec(text)))
    return { kind: 'gain', player: who(m[1]!), cards: cardsIn(m[2]!), source: 'yearofplenty' };

  if ((m = new RegExp(`^${ACTOR} built an? (Road|Settlement|City)\\b`).exec(text)))
    return { kind: 'build', player: who(m[1]!), piece: PIECES[m[2]!]! };

  if ((m = new RegExp(`^${ACTOR} placed an? (Road|Settlement|City)\\b`).exec(text)))
    return { kind: 'place', player: who(m[1]!), piece: PIECES[m[2]!]! };

  if ((m = new RegExp(`^${ACTOR} bought \\[card_devcardback\\]`).exec(text)))
    return { kind: 'buyDev', player: who(m[1]!) };

  if ((m = new RegExp(`^${ACTOR} used (.*)$`).exec(text)))
    return { kind: 'playDev', player: who(m[1]!), card: devCard(m[2]!) };

  if ((m = new RegExp(`^${ACTOR} gave bank (.*) and took (.*)$`).exec(text)))
    return { kind: 'bankTrade', player: who(m[1]!), gave: cardsIn(m[2]!), took: cardsIn(m[3]!) };

  if ((m = new RegExp(`^${ACTOR} gave (.*) and got (.*) from ${OBJECT}$`).exec(text)))
    return { kind: 'trade', from: who(m[1]!), to: who(m[4]!), gave: cardsIn(m[2]!), got: cardsIn(m[3]!) };

  if ((m = new RegExp(`^${ACTOR} discarded (.*)$`).exec(text)))
    return { kind: 'discard', player: who(m[1]!), cards: cardsIn(m[2]!) };

  if ((m = new RegExp(`^${ACTOR} stole \\[card_rescardback\\] from ${OBJECT}$`).exec(text)))
    return { kind: 'stealHidden', thief: who(m[1]!), victim: who(m[2]!) };

  // Not seen in a real log, but reported by another tracker: a steal line without the card image.
  if ((m = new RegExp(`^${ACTOR} stole from ${OBJECT}$`).exec(text)))
    return { kind: 'stealHidden', thief: who(m[1]!), victim: who(m[2]!) };

  if ((m = new RegExp(`^${ACTOR} stole \\[card_(lumber|brick|wool|grain|ore)\\] from ${OBJECT}$`).exec(text)))
    return { kind: 'steal', thief: who(m[1]!), victim: who(m[3]!), resource: m[2] as Resource };

  // Monopoly: "@0 stole 6 [card_grain]" - a total over all victims, no "from".
  if ((m = new RegExp(`^${ACTOR} stole (\\d+) \\[card_(lumber|brick|wool|grain|ore)\\]$`).exec(text)))
    return { kind: 'monopoly', player: who(m[1]!), resource: m[3] as Resource, count: Number(m[2]) };

  if ((m = new RegExp(`^${ACTOR} rolled \\[dice_(\\d)\\] \\[dice_(\\d)\\]`).exec(text)))
    return { kind: 'roll', player: who(m[1]!), dice: [Number(m[2]), Number(m[3])] };

  if ((m = new RegExp(`^${ACTOR} received (Longest Road|Largest Army)`).exec(text)))
    return { kind: 'award', player: who(m[1]!), award: m[2] === 'Longest Road' ? 'longestRoad' : 'largestArmy' };

  if ((m = new RegExp(`^(Longest Road|Largest Army) .*passed from ${OBJECT} to ${OBJECT}`).exec(text)))
    return {
      kind: 'award',
      player: who(m[3]!),
      from: who(m[2]!),
      award: m[1] === 'Longest Road' ? 'longestRoad' : 'largestArmy',
    };

  if ((m = new RegExp(`^(?:\\[icon_trophy\\] )?${ACTOR} won the game!`).exec(text)))
    return { kind: 'gameOver', winner: who(m[1]!) };

  for (const [re, what] of INFO_PATTERNS) if (re.test(text)) return { kind: 'info', what };

  return { kind: 'unknown', text: text.replace(/@(\d+)/g, (_, i: string) => players[Number(i)] ?? '?') };
}
