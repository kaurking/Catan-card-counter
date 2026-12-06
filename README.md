# Catan card counter for Colonist

A Chrome extension that tracks which resource cards each player probably holds in a [Colonist](https://colonist.io) game. It reads only the public game log, the same information you could track with pen and paper, and shows the result in its own small window next to the game.

- **Exact where possible.** Income, builds, trades, discards and visible steals are counted exactly.
- **Odds where not.** A steal between two other players hides the card. The counter keeps every possible outcome and narrows them down as players spend cards. A range like **1–2** means "depends on a hidden steal"; hover over it to see the odds.
- **Who can buy what.** For each player, it shows the chance they can afford a road, settlement, city or development card right now.
- **Development cards.** It counts how many each player has bought and played. The log never says which unplayed cards they are.

It runs on Mac and Windows, in any Chromium browser (Chrome, Edge, Brave).

> **Fair play:** Colonist's community guidelines forbid third-party tools that "show hidden information". The counter only uses the public log, but Colonist hasn't said whether a tracker like this is allowed. Use it in private games with friends who know about it, not in ranked or public games.

## Install (no coding needed)

1. Download the latest `card-counter-x.y.z.zip` from the [Releases](../../releases) page and unzip it.
2. In Chrome, open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.
4. Pin the extension (puzzle icon → pin) so its button stays in the toolbar.

To update, replace the folder with the new version and click the reload icon on the extension's card in `chrome://extensions`.

## Use

1. Open a game on colonist.io. If the tab was already open before you installed the extension, refresh it.
2. Click the extension's toolbar button. The counter opens in its own window, which you can put next to the game or on a second screen.
3. The counter works out which player you are by itself. If it guesses wrong, pick your name under **I am**.

The counter needs to see the log from the start of the game. If you open it mid-game, it still catches up, because the extension starts reading as soon as the Colonist page loads. If you **reload the Colonist page** mid-game, though, earlier rows are lost; scroll the game log to the top and back down to recover them.

**Replay a saved game:** click **Load saved log…** and choose a file saved with the recorder (below), then use the slider to step through the game.

## Develop

Needs [Node.js](https://nodejs.org) 20 or newer.

```sh
npm install
npm run build      # builds the extension into dist/
npm run watch      # rebuilds on every change
npm test           # parser and tracker tests against real recorded games
npm run check      # type-check + tests + build
```

Load `dist/` with **Load unpacked**. After a rebuild, click the reload icon on the extension's card, then refresh the Colonist tab.

| Path | What it is |
|---|---|
| `src/shared/tokens.ts` | turns a log row element into simple tokens: text, player, icon |
| `src/shared/parser.ts` | turns tokens into game events |
| `src/shared/tracker.ts` | the weighted "possible game states" model |
| `src/content/content.ts` | runs on colonist.io; reads the log and sends rows to the extension. It only reads the page |
| `src/panel/` + `static/panel.*` | the counter window |
| `src/background/service-worker.ts` | opens the counter window |
| `tools/record-log.js` | console script that records a full game log to a file |
| `samples/` | recorded games used by the tests |
| `docs/log-format.md` | every log line the parser understands, and where each fact comes from |

### Recording a game for tests

1. When the board appears (before the opening placements), open DevTools → **Console** (Cmd+Option+J on Mac, Ctrl+Shift+J on Windows).
2. Paste the contents of `tools/record-log.js` and press Enter. You may need to type `allow pasting` first.
3. Play the game. You can close DevTools while you play, but don't reload the page.
4. At the end, open the Console again and run `colonistLog.save()`. Move the file into `samples/`.

### Making a release for friends

```sh
npm run check
cd dist && zip -r ../card-counter-0.1.0.zip . && cd ..
```

Attach the zip to a GitHub Release.
