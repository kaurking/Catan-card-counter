# Colonist game log format

What the parser relies on, and where each fact comes from. Checked December 2026.

**Sources**
- **Recorded:** `samples/game1.html`, a 4-player bot game recorded with `tools/record-log.js` (2026-12-06, 474 rows).
- **Client:** Colonist's own English log templates. The locale file is `cdn.colonist.io/dist/locales/en_strings.<hash>.json`, under `game.gameState.gameLogs`, and the game UI chunk is `ui-game.<hash>.js` (fetched 2026-12-06).
- **Other trackers:** real logs captured by open-source trackers, e.g. SkleKng/colonist-resource-tracker `test/fixtures`, stantheman0128/chrome-extensions `tests/fixtures`, Khuujgee/colonist-resource-tracker `tests/fixtures`.

## Page structure

- The log is a **virtual list**. Only about 8 rows exist in the DOM at a time, and they are positioned with `transform: translateY(...)`. Each row is `<div data-index="N" class="scrollItemContainer-…">`, where `N` is the row's position in the whole game log. Copying the log at the end of a game only gives the last few rows, so rows must be captured as they appear.
- Each row contains `[class*="feedMessage"]`.
- Class names carry a build hash (`feedMessage-O8TLknGe`), so match on the prefix only.
- The separate chat panel (`[class*="chatContainer-"]`) has its own `data-index` numbering, so exclude it, or its rows overwrite log rows. Chat lines shown inline in the log contain `[class*="username-"]`.
- **Player names** are `<span style="font-weight:600;word-break:break-all;color:#CF4449">Name</span>`. They have no class, so the inline style is what identifies them. Names may be wrapped in private-use characters (U+E000–U+F8FF).
- **The local player** appears under their own name in almost every line. "You" and "you" appear only in steal lines. Each row shows the acting player's avatar (`[class*="avatar"] img`, e.g. `icon_bot`, `icon_player_loggedin`), which is how the counter works out who "You" is.
- **Icons** are `<img class="lobbyChatTextIcon" src=".../card_grain.<hash>.svg" alt="Grain">`. Match on the file name without the hash. Alt text is a fallback only: Monopoly lines use lowercase alt text ("grain").
- **Turn separators** are rows containing only `<hr>`.

## Icon names

| Icon | Meaning |
|---|---|
| `card_lumber`, `card_brick`, `card_wool`, `card_grain`, `card_ore` | resource cards |
| `card_rescardback` | hidden resource card (steal between other players). Alt "Any Resource" when it appears in a trade offer |
| `card_devcardback` | development card (bought) |
| `card_knight`, `card_monopoly`, `card_yearofplenty`, `card_roadbuilding`, `card_vp` | development cards |
| `dice_1` … `dice_6` | dice |
| `road_<color>`, `settlement_<color>`, `city_<color>` | pieces |
| `icon_robber`, `prob_N`, `generated_tile_<res>` | robber moves and blocked tiles |
| `icon_longest_road`, `icon_largest_army`, `icon_trophy` | awards and game end |

## Lines that change cards

`@` is a player and `#` is a run of resource icons.

| Line | Event | Source |
|---|---|---|
| `@ got #` | dice income: exactly what was paid, so robber blocks are already accounted for | recorded |
| `@ received starting resources #` | income from the second settlement | recorded |
| `@ built a Road / Settlement / City [piece] (+1 VP)` | paid build | recorded |
| `@ placed a Road / Settlement [piece]` | **free**: opening placements and Road Building roads | recorded; Road Building from other trackers' logs |
| `@ bought [card_devcardback]` | dev card, costs wool + grain + ore | recorded |
| `@ gave bank # and took #` | bank or port trade, with every card listed (6:2 double trades too) | recorded |
| `@ gave # and got # from @` | completed player trade | recorded |
| `@ discarded #` | discard on a 7, with the exact cards shown, bots included | recorded |
| `@ stole [card_rescardback] from @` | hidden steal between two other players | recorded |
| `@ stole [card] from you` / `You stole [card] from @` | steal involving the local player, with the card shown | recorded |
| `@ used Monopoly [card_monopoly]`, then `@ stole N [card]` | Monopoly: **one total across all victims**, no "from" | client; other trackers' logs |
| `@ used Year of Plenty [card]`, then `@ took from bank # #` | Year of Plenty | client; other trackers' logs |
| `@ used Road Building [card]`, then 2 × `@ placed a Road` | Road Building | other trackers' logs |
| `@ used Knight [card_knight]` | Knight | recorded |

## Lines with no card effect

- **Offers:**
  - `@ wants to give # for #`
  - `@ proposed counter offer to @, offering # for #` (may include `[card_rescardback]` meaning "any")

  These are offers, not transfers.
- **Robber:**
  - `@ moved Robber [icon_robber] to [prob_N] [generated_tile_X]`
  - `[prob_N] [tile] is blocked by the Robber. No resources produced`
- **Bots and rolls:**
  - `Bot is selecting cards to discard for @`, followed by the discard line
  - `@ rolled [dice_a] [dice_b]`
- **Awards and game end:**
  - `@ received Longest Road / Largest Army [icon] (+2 VPs)`
  - `Longest Road / Largest Army [icon] passed from @ to @ (+2 VPs)`
  - `[icon_trophy] @ won the game! [icon_trophy]`

  The "passed from" wording is recorded for Longest Road. For Largest Army it comes from the client, which uses the same template.

## Never in the log

- **Victory Point cards.** The client has no log event that reveals them, not even at game end.
- **Hand sizes.** Colonist shows them in the player panels, not the log. They would be a useful cross-check. Other trackers read them via `[data-player-information-container="true"] [data-resource-card="true"] [class*="count-"]` (unverified here).
- **Who lost cards to a Monopoly.** The tracker doesn't need this: everyone else ends with 0 of that resource, and the total prunes impossible states.
