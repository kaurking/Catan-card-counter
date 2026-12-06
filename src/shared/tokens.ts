import type { LogRow, Token } from './types';

// Colonist appends a build hash to class names (e.g. "feedMessage-O8TLknGe"), so
// everything here matches on the class prefix only.
export const SELECTORS = {
  row: '[data-index]',
  message: '[class*="feedMessage"]',
  chatPanel: '[class*="chatContainer-"]',
  avatar: '[class*="avatar"]',
  chatUsername: '[class*="username-"]',
} as const;

/** "https://cdn.colonist.io/dist/assets/card_grain.09c9d82146a64bce69b5.svg" -> "card_grain" */
export function iconName(img: Element): string {
  const src = img.getAttribute('src') ?? '';
  const file = src.split('/').pop() ?? '';
  const match = /^([A-Za-z0-9_]+?)(?:\.[0-9a-f]{6,})?\.(?:svg|png|webp)$/.exec(file);
  if (match?.[1]) return match[1];
  // Fall back to alt text ("Grain" -> "card_grain" for resources).
  const alt = (img.getAttribute('alt') ?? '').trim().toLowerCase();
  if (['lumber', 'brick', 'wool', 'grain', 'ore'].includes(alt)) return `card_${alt}`;
  return alt.replace(/\s+/g, '_') || 'unknown';
}

function isPlayerSpan(el: Element): boolean {
  const style = el.getAttribute('style') ?? '';
  return el.tagName === 'SPAN' && /font-weight:\s*(600|700|bold)/.test(style) && /color:/.test(style);
}

function playerColor(el: Element): string {
  return /color:\s*([^;]+)/.exec(el.getAttribute('style') ?? '')?.[1]?.trim() ?? '';
}

/** Is this element a game-log row (not a row of the separate chat panel)? */
export function isLogRow(el: Element): boolean {
  return el.matches(SELECTORS.row) && !!el.querySelector(SELECTORS.message) && !el.closest(SELECTORS.chatPanel);
}

/** Reduce one log row element to tokens. Returns null if it isn't a usable row. */
export function extractRow(el: Element): LogRow | null {
  if (!isLogRow(el)) return null;
  const index = Number(el.getAttribute('data-index'));
  if (!Number.isInteger(index)) return null;
  const message = el.querySelector(SELECTORS.message)!;
  const tokens: Token[] = [];

  const pushText = (s: string) => {
    const last = tokens[tokens.length - 1];
    if (last?.t === 'text') last.s += s;
    else tokens.push({ t: 'text', s });
  };

  const walk = (node: Node) => {
    if (node.nodeType === 3 /* text */) {
      pushText(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1 /* element */) return;
    const el = node as Element;
    if (el.matches(SELECTORS.avatar)) return;
    if (el.tagName === 'IMG') {
      tokens.push({ t: 'icon', name: iconName(el) });
      return;
    }
    if (el.tagName === 'HR') {
      tokens.push({ t: 'hr' });
      return;
    }
    if (el.tagName === 'BR') {
      pushText(' ');
      return;
    }
    if (isPlayerSpan(el)) {
      // Names can be wrapped in private-use characters (U+E000-U+F8FF); strip them.
      const name = (el.textContent ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
      tokens.push({ t: 'player', name, color: playerColor(el) });
      return;
    }
    el.childNodes.forEach(walk);
  };
  message.childNodes.forEach(walk);

  // Normalise whitespace and drop empty text tokens.
  const clean: Token[] = [];
  for (const tok of tokens) {
    if (tok.t === 'text') {
      const s = tok.s.replace(/\s+/g, ' ');
      if (s.trim() === '') continue;
      clean.push({ t: 'text', s });
    } else clean.push(tok);
  }

  const row: LogRow = { index, tokens: clean };
  if (message.querySelector(SELECTORS.chatUsername)) row.chat = true;
  const avatarImg = message.querySelector(`${SELECTORS.avatar} img`);
  if (avatarImg) row.avatar = iconName(avatarImg);
  return row;
}

/** Extract every log row inside a root element (a whole page, or a saved log file). */
export function extractRows(root: ParentNode): LogRow[] {
  const rows: LogRow[] = [];
  root.querySelectorAll(SELECTORS.row).forEach((el) => {
    const row = extractRow(el);
    if (row) rows.push(row);
  });
  return rows.sort((a, b) => a.index - b.index);
}

/** Stable string for comparing whether a row's content changed. */
export function rowSignature(row: LogRow): string {
  return JSON.stringify(row.tokens);
}
