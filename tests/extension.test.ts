// @vitest-environment jsdom
// End-to-end checks of the content script and the counter window in a simulated
// browser, with a fake `chrome` API. The real Colonist page isn't available in tests,
// so the recorded game is played into an 8-row virtual list, like Colonist's.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentMessage, GetAllResponse } from '../src/shared/messages';

const sampleHtml = readFileSync(resolve(__dirname, '../samples/game1.html'), 'utf8');
const sampleRows = (): Element[] => [...new DOMParser().parseFromString(sampleHtml, 'text/html').querySelectorAll('[data-index]')];

type Listener = (msg: unknown, sender: { tab?: { id: number } }, sendResponse: (r: unknown) => void) => unknown;

function fakeChrome() {
  const listeners: Listener[] = [];
  const sent: ContentMessage[] = [];
  const store: Record<string, unknown> = {};
  const chromeApi = {
    runtime: {
      id: 'test-extension' as string | undefined,
      sendMessage: vi.fn(async (msg: ContentMessage) => {
        sent.push(msg);
      }),
      onMessage: { addListener: (l: Listener) => listeners.push(l) },
    },
    tabs: {
      query: vi.fn(async () => [] as { id: number }[]),
      sendMessage: vi.fn(async () => undefined as unknown),
      onRemoved: { addListener: vi.fn() },
    },
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (o: Record<string, unknown>) => Object.assign(store, o)),
      },
    },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = chromeApi;
  return { chromeApi, listeners, sent };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  // A fresh <body> per test: content scripts from earlier tests keep observing the old one.
  document.body.replaceWith(document.createElement('body'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('content script', () => {
  async function playGame(list: HTMLElement, rows: Element[], from = 0) {
    for (let i = from; i < rows.length; i++) {
      list.innerHTML = rows.slice(Math.max(0, i - 7), i + 1).map((e) => e.outerHTML).join('');
      await tick(150);
    }
    await tick(1000);
  }

  it('captures every row of a game shown through an 8-row virtual list', async () => {
    const { listeners, sent } = fakeChrome();
    document.body.innerHTML = '<div class="gameFeedsContainer-x"><div class="virtualScroller-y"></div></div>';
    const list = document.querySelector<HTMLElement>('.virtualScroller-y')!;
    await import('../src/content/content');

    const rows = sampleRows();
    await playGame(list, rows);

    const streamed = new Set(sent.flatMap((m) => (m.type === 'ccc/rows' ? m.rows.map((r) => r.index) : [])));
    expect(streamed.size).toBe(474);
    expect(sent.some((m) => m.type === 'ccc/reset')).toBe(false);

    let response: GetAllResponse | undefined;
    listeners[0]!({ type: 'ccc/getAll' }, {}, (r) => (response = r as GetAllResponse));
    expect(response!.rows.map((r) => r.index)).toEqual([...Array(474).keys()]);
  });

  it('detects a new game in the same tab', async () => {
    const { sent } = fakeChrome();
    document.body.innerHTML = '<div class="virtualScroller-y"></div>';
    const list = document.querySelector<HTMLElement>('.virtualScroller-y')!;
    await import('../src/content/content');

    const rows = sampleRows();
    await playGame(list, rows.slice(0, 40));
    // New game: the same indices now hold different content.
    const swapped = rows.slice(0, 40).map((el, i) => {
      const clone = el.cloneNode(true) as Element;
      clone.setAttribute('data-index', String(i));
      clone.querySelectorAll('span[style*="font-weight:600"]').forEach((s) => (s.textContent = 'Newplayer'));
      return clone;
    });
    list.innerHTML = swapped.slice(20, 28).map((e) => e.outerHTML).join('');
    await tick(1000);
    expect(sent.some((m) => m.type === 'ccc/reset')).toBe(true);
  });

  async function setup() {
    const chromeFake = fakeChrome();
    document.body.innerHTML = '<div class="virtualScroller-y"></div>';
    const list = document.querySelector<HTMLElement>('.virtualScroller-y')!;
    await import('../src/content/content');
    const getAll = () => {
      let response: GetAllResponse | undefined;
      chromeFake.listeners[0]!({ type: 'ccc/getAll' }, {}, (r) => (response = r as GetAllResponse));
      return response!;
    };
    return { ...chromeFake, list, getAll };
  }

  it('detects a new game whose rows arrive one at a time', async () => {
    const { sent, list, getAll } = await setup();
    const rows = sampleRows();
    await playGame(list, rows.slice(0, 60));
    // New game: Colonist clears the log; rows 0, 1 are the same, row 2 onwards differ.
    const fresh = rows.slice(0, 12).map((el) => {
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('span[style*="font-weight:600"]').forEach((sp) => (sp.textContent = 'Newplayer'));
      return clone;
    });
    await playGame(list, fresh);
    expect(sent.filter((m) => m.type === 'ccc/reset')).toHaveLength(1);
    const after = getAll();
    expect(after.rows.map((r) => r.index)).toEqual([...Array(12).keys()]);
    expect(JSON.stringify(after.rows)).not.toContain('Dorsy');
  });

  it('does not reset when an avatar changes (player disconnects, bot takes over)', async () => {
    const { sent, list, getAll } = await setup();
    const rows = sampleRows();
    await playGame(list, rows.slice(0, 40));
    list.innerHTML = rows
      .slice(32, 40)
      .map((e) => e.outerHTML.replaceAll('icon_bot', 'icon_player_disconnected'))
      .join('');
    await tick(1000);
    expect(sent.some((m) => m.type === 'ccc/reset')).toBe(false);
    expect(getAll().rows).toHaveLength(40);
  });

  it('does not reset when a row only gains content (e.g. a tooltip)', async () => {
    const { sent, list } = await setup();
    const rows = sampleRows();
    await playGame(list, rows.slice(0, 172));
    const knight = rows[169]!.outerHTML.replace('Knight <img', 'Knight <span>Move the robber and steal a card.</span> <img');
    list.innerHTML = [...rows.slice(165, 169).map((e) => e.outerHTML), knight, ...rows.slice(170, 172).map((e) => e.outerHTML)].join('');
    await tick(1000);
    expect(sent.some((m) => m.type === 'ccc/reset')).toBe(false);
  });

  it('stops quietly when the extension is reloaded (orphaned script)', async () => {
    const { chromeApi, list } = await setup();
    const rows = sampleRows();
    await playGame(list, rows.slice(0, 10));
    const callsBefore = chromeApi.runtime.sendMessage.mock.calls.length;
    chromeApi.runtime.id = undefined;
    await playGame(list, rows.slice(0, 30), 10);
    expect(chromeApi.runtime.sendMessage.mock.calls.length).toBe(callsBefore);
  });

  it('keeps a row that scrolled away after a single read', async () => {
    const { list, getAll } = await setup();
    const rows = sampleRows();
    await playGame(list, rows.slice(0, 20));
    // A burst: rows 20-35 appear and 20-27 are pushed out within one scan.
    list.innerHTML = rows.slice(20, 28).map((e) => e.outerHTML).join('');
    await tick(70);
    list.innerHTML = rows.slice(28, 36).map((e) => e.outerHTML).join('');
    await tick(1500);
    expect(getAll().rows.map((r) => r.index)).toEqual([...Array(36).keys()]);
  });
});

describe('counter window', () => {
  it('replays the game it gets from the Colonist tab', async () => {
    const { chromeApi } = fakeChrome();
    const { extractRows } = await import('../src/shared/tokens');
    const rows = extractRows(new DOMParser().parseFromString(sampleHtml, 'text/html'));
    chromeApi.tabs.query.mockResolvedValue([{ id: 7 }]);
    chromeApi.tabs.sendMessage.mockResolvedValue({ gameId: 'g1', rows } satisfies GetAllResponse);
    globalThis.requestAnimationFrame ??= ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)) as unknown as typeof requestAnimationFrame;

    const panelHtml = readFileSync(resolve(__dirname, '../static/panel.html'), 'utf8');
    document.body.innerHTML = new DOMParser().parseFromString(panelHtml, 'text/html').body.innerHTML;
    await import('../src/panel/panel');
    await tick(50);

    const names = [...document.querySelectorAll('#hands tbody tr.player td.name')].map((td) => td.textContent);
    expect(names).toEqual(['Dorsy', 'Morry', 'Memedelivery (you)', 'Ernest']);
    const totals = [...document.querySelectorAll('#hands tbody tr.player td.total')].map((td) => td.textContent);
    expect(totals).toEqual(['6', '21', '2', '5']);
    expect(document.getElementById('status')!.textContent).toMatch(/^Live · 474 log rows/);
    expect(document.getElementById('warningsBox')!.hidden).toBe(true);
  });
});
