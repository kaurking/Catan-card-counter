import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { extractRows } from '../src/shared/tokens';
import type { LogRow } from '../src/shared/types';

export function loadSample(name: string): LogRow[] {
  const html = readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
  return extractRows(new JSDOM(html).window.document);
}

/** Build one row element the way Colonist renders it, for events missing from the samples. */
export function rowFromHtml(index: number, messageInnerHtml: string): LogRow {
  const html = `<div data-index="${index}" class="scrollItemContainer-X"><div class="feedMessage-Y">${messageInnerHtml}</div></div>`;
  const rows = extractRows(new JSDOM(html).window.document);
  if (rows.length !== 1) throw new Error('expected exactly one row');
  return rows[0]!;
}

export const player = (name: string, color = '#000000') =>
  `<span style="font-weight:600;word-break:break-all;color:${color}">${name}</span>`;

export const icon = (asset: string, alt = asset) =>
  `<img src="https://cdn.colonist.io/dist/assets/${asset}.0123456789abcdef.svg" alt="${alt}" height="20" width="14.25" class="lobbyChatTextIcon">`;
