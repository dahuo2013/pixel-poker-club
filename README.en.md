# Pixel Poker Club · 像素牌友会

[简体中文](README.md) · **English** · [Contributor and agent guide](AGENTS.md) · [Engineering review](docs/engineering-review.md#english)

A browser-based, pixel-art Texas Hold’em game for 2–10 seats. Play with friends or bots, customize an avatar, chat, reconnect, or practice six-handed decisions. **Virtual chips only.** The game UI is in Chinese; the following instructions include the on-screen labels.

[Quick start](#quick-start) · [Friends](#friends-and-invitations) · [Six-max practice](#six-max-practice) · [Careers](#career-matches) · [Code map](#code-map) · [Development](#development)

**Interactive map:** [English](art-previews/code-map.html#en) · [中文](art-previews/code-map.html#zh). Open `art-previews\code-map.html` locally in a browser. It works offline; GitHub's file viewer shows the HTML source. Search in either language, select a flow, then follow the linked source and test.

## Quick start

Run in PowerShell from the repository root. The game requires Python 3.12 and `aiohttp`, not Node.js.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m backend
```

Open **http://localhost:3100**. Only the last command is necessary on subsequent starts. Check `http://localhost:3100/health` for readiness. The default is all IPv4 interfaces. For local-only play set `$env:HOST = "127.0.0.1"` before startup. To change ports set `$env:PORT = "3200"` and use that port in your URL.

## Play a hand

| On screen | What it does |
|---|---|
| 普通桌 AI | Pick **简单** (easy), **中等** (medium, default), or **困难** (hard) before starting practice or creating a friend room. This sets the level for all classic bots in that room, including later additions. |
| 单人练习 | Start immediately with four bots. On a phone, turn to landscape to start. Rotating back to portrait does not pause an active game. |
| 创建好友房 / 输入房间码 | Create a friend room or enter a six-character code. Two eligible players are enough to start. |
| ＋ 机器人 / 10 | The host can add one bot or fill empty seats. Mid-hand arrivals wait for the next deal. |
| 捏脸工坊 | Choose one of nine Rainy Café regulars or customize a pixel avatar. New players start as 小雨. Three saved looks are stored locally and retain their slot numbers. Appearance does not affect play. |
| 调额 / 免费补满筹码 | Adjust the raise-to total using a slider, number or preset. Refill an empty stack between hands. |
| 聊天 · 动态 / ♪ | Open chat or the action log, send reactions, or enable sound. |

**Rainy Café starters:** the classic cast is 小雨, 阿哲, 岑青, 祁越, 唐梨, 程铎, 罗伊, 乔蓝 and GTO, whose black hood stays up and face hidden. Visit `/casting.html#A` and select **九人赢输动作** for [all nine idle, win and loss poses](public/assets/characters/regulars/reactions.png), or **同桌预览** to pick a winner. B Weekend on the Bay, C Midnight Jazz and D City Streetwear remain [review options](public/assets/characters/regulars/lineup.png). Mixing them only changes the URL.

Classic and career winners share a crown, flying coins and fireworks. Every paid seat celebrates in a split pot. Your classic reaction appears at the upper left. At a full table the seats use depths **1, 2, 3, 4, 5, 4, 3, 2, 1** from left to right. Nearer bodies, forearms and effects may overlap farther guests, but cards, chips and controls stay on top.

**Eight-guest archive:** [original seated portraits and four earlier sets](public/archive/casting-v29.html) can be mixed offline. Eight-letter picks such as `/casting.html#ACAAAAAA` still open the earlier cast.

Use **F** to fold, **C** to check/call, **R** to raise and **A** to go all-in when legal. `D` marks the dealer. Classic decisions default to 20 seconds, then check if possible, otherwise fold.

Chip stacks represent balances. The gold wager is the current street; **投入** is the total invested in the hand. Payments appear as negative amounts. Uncalled excess is returned before payout. Tap a seat, cards, or the pot for a closer look. At showdown the winning five are highlighted; cycle through split winners with **逐手看**. An uncontested win does not reveal the winner's cards.

Easy uses basic hand strength and call price. Medium adds position, draws and pot odds. Hard also infers ranges from the current hand's public actions, samples multiway outcomes and varies sizing and bluff frequency. No bot difficulty changes the deal or reads an opponent's hole cards. Careers and coaching have separate policies.

### Friends and invitations

**Same computer:** choose **邀请朋友 → 在新标签页加入** to open a separate seat in the same Chrome profile. Alternatively paste the URL into a new tab or enter the code. Reload the original tab to resume its seat. Leave explicitly before closing if you want to give up that seat.

**Same trusted LAN:** all players must use the same server and port. `localhost` and `127.0.0.1` refer to the device opening the link, not the host's computer.

```powershell
$env:HOST = "0.0.0.0"
$env:PORT = "3100"
.\.venv\Scripts\python.exe -m backend
```

Use a `LAN` address printed at startup, or choose a reachable LAN link from the invitation dialog. If clipboard access is unavailable, select and copy the URL manually. Invite career players before the seats lock. If the home page is unreachable, check that both devices are on the same network, client isolation is off and the trusted network permits the connection. The game does not change firewall or router settings. Internet play requires a mutually reachable deployment.

### Six-max practice

Choose **GTO 教学** and a starting position (UTG by default). One student and five bots start every hand with 50 big blinds each. The button rotates through all positions in six hands. The student has no timer. Use **提示** for a hint.

Preflop order is UTG → HJ → CO → BTN → SB → BB. After the flop, play starts with the first player able to act left of the button. Reviews distinguish opens, limps, squeezes, reraises and blind defense. For unopened pots, expand the 13×13 reference chart; the gold outline marks the actual holding.

After settlement, including an early fold, inspect each decision's visible board, opponents, pending action, price and suggested sizing. **查看牌桌** returns to the result; **下一手** deals the next hand manually. The last ten reviews survive same-tab reloads while the room exists. Leaving or restarting loses the history.

The reference equity deals disjoint random holdings to all live opponents on a common runout for 320 samples. With one opponent left on the river, it enumerates all 990 holdings. Ties split the pot by winner count. With no further investment, break-even equity is `call / (pot + call)`. Real betting ranges differ. **This is local heuristic coaching, not a solved GTO strategy.** No AI API or keys are needed.

### Career matches

Choose **职业娱乐局**, a career, then **入座练习** for practice or **创建好友房** for friends. Use **换职业** at the bottom right of the lobby to switch before play starts. Reconnecting is allowed after seats lock.

**Preview the cast:** append `#careers` to the home URL. Select a portrait and replay or pause **待机 / 绝活 / 大招 / 赢牌 / 输牌** (idle, basic, ultimate, win, loss). Previews do not join a table or spend inspiration. [Mirror Fox in action](art-previews/v23-illusionist/mirror-motion.webp) · [Reader: Feidie’s four poses](art-previews/v25-reader/reader.png) · [Mosswood Witch and Berry Courier poses](art-previews/v27-careers/poses.png) · [Ten seats and four scenes on mobile](art-previews/v23-illusionist/mobile-scenes.webp).

**Career skin archive:** the [eight-career picker](public/archive/casting-v28.html) preserves the [64-design contact sheet](public/assets/characters/casting/lineup.png), the original portraits, full sets, mixed table previews and copy controls. Open the local HTML file or visit `/archive/casting-v28.html`. Old links such as `/casting.html#Q3` still open the archived selection.

**Archived picker:** the [Alchemist and Underdog page](public/archive/casting-v26.html#L8-N2) preserves all 16 designs, the earlier portraits and the table. It also works offline. Old links such as `/casting.html#L8-N2` open the archived pairing independently of the live L3 and N2.

Each of the ten careers has a distinct character name. Human players keep their nicknames. Career bots have neutral, numbered labels in the lobby and pre-deal votes, then use character names at the table and in the standings from the first deal.

Your character appears on your career badge. Opponents' costumes are revealed at the first deal. Skills get a close-up, or a portrait inside the choice dialog when a decision is required. All pot winners celebrate, including split pots; seats sitting out do not react. Career costumes never overwrite saved looks or replace the classic and training cast. If the main atlas fails to load, the game tries a compact copy. If both fail, select **重试职业造型** to retry without leaving the room.

- Start with 2 inspiration, capped at 4. A played hand without a cast restores 1. Cast at most once per hand. Basics cost 1–2 and skip the following hand; ultimates cost 4 and are once per match. Practice can preview full energy or a first-hand event.
- Strong redraws, predictions or reading both hole cards can restrict raising. Declined challenges and failed crafting refund the cost, not another attempt.
- Choose an evolution and refill inspiration after hand 4 (no ultimate reset). Pick a boon after hand 8. After 12 hands, rank by remaining chips minus total buy-ins. Heat increases by 1 per hand, up to 2 with an all-in, river reraise or multiway showdown. Events have a shared finite reward bank and cannot run consecutively.
- Open **技能** at the bottom right to view basic and ultimate skills and event rules. Green notes are private. When two boards are in play, the second is shown separately. Winning combinations are recorded for each board or high/low split.

**Choosing a career.** Judge's inspection now belongs to Reader; Director's last action belongs to Time Traveler. Prize-bearing careers each have a separate **12 BB** match budget. Actual prizes are capped by the remaining budget, paid at settlement, and never taken from the pot or the event bank. Rebuying does not refill it. At blinds of 10/20, 6 BB means 120 chips.

| Career | Basic (cost) | Ultimate (4 inspiration) |
|---|---|---|
| 幻术师 · Illusionist | Show a real card and win at showdown for 3 BB. Bet after showing a decoy: get 3 BB if someone folds and you reach showdown, or 6 BB for winning by folds (1). | Lock one card and secretly choose between two public candidates. |
| 千术师 · Dealer | Publicly discard one card on the flop and draw blind (2). | See the flop with three cards, then keep two. |
| 炼金师 · Alchemist | Publicly change the suit of a 2–9 at random (2). | Specify a suit; the replacement must be available in the deck. |
| 双面赌徒 · Twin | Redraw both cards preflop (2). | Choose one of two complete holdings after the flop. |
| 读心师 · Reader | Privately check an opponent's current hand category (1). | On turn or river see both of one opponent's cards. They are notified; you cannot raise this street. |
| 占卜师 · Oracle | Learn the next suit and whether the card is J or higher (1). | See the exact card. Check automatically if free, otherwise decide whether to call or fold. |
| 时间旅人 · Time Traveler | Check, bet again if checked through, then act last on the next street's first pass (1). | Run two rivers for half the pot each; cover up to 8 BB of net pot loss at showdown. |
| 地下拳王 · Boxer | Invite one opponent to stake 1 BB each; reveal only if accepted. Winners share a 3 BB bonus (1). | Invite everyone to stake 2 BB each; winners share a 6 BB bonus. |
| 逆命师 · Underdog | Expose a small card. Keep the original hand to earn 3 or 6 BB for a win, or recover up to 2 BB for losing at showdown (1). | With two distinct A–8 cards and no event, start high/low on the first action preflop or on the flop. |
| 风暴赌徒 · Storm | Guess the next suit and stay until it appears for 6 BB on a hit (1). | Pick a suit and add a sixth board card. Either river can trigger one 8 BB payout. Evaluate just once. |

### Scenes

The home café has rain, a moving ferry, animated windows and five pets. **暂停动效** pauses motion; **沉浸欣赏** hides the menu and **Esc** restores it. At the table choose **场景 ▾** beside the room code. The preference is local, and pausing visuals never pauses the game clock.

If an animation layer still fails to load after a retry, the game uses a still of the selected scene. Select the same scene again to retry the animation without leaving the table.

The two Seattle cafés share a panoramic window. Night adds raindrops and city lights; daylight reveals the mountain, gulls and sunlit water. The cats and dogs breathe, wake, yawn, groom or bark. Las Vegas has casino visitors and a waiter; Chengdu has mahjong players and a tea server. Background characters are not seats. [Four-scene animated preview](art-previews/v21-backdrops/scenes.webp).

## Code map

**Trace a raise:** [submitAction](public/table-controls.mjs) sends an intent. [Room.apply_command](backend/game_room.py) checks the turn. [PokerTable.act](backend/table.py) validates the street total and debits only the difference: raising to 80 after paying 20 costs 60. Each seat receives its own `view_for(pid)` snapshot. [applyTableState](public/client-state.mjs) updates local state; [room-ui.mjs](public/room-ui.mjs) renders it.

```mermaid
flowchart TD
  subgraph Browser["Browser · public"]
    Controls["table-controls.mjs · dialogs.mjs · editor-ui.mjs"] --> App["app.mjs"]
    App <--> Client["client.mjs · client-state.mjs"]
    App --> Views["room-ui.mjs · room-scene.mjs · backdrops"]
  end
  subgraph Backend["Python · backend"]
    Server["server.py"] <--> Registry["rooms.py"]
    Registry <--> Room["game_room.py"]
    Registry --> Timer["turns.py"]
    Timer <--> Bots["bots.py · strategy.py"]
    Timer -->|act| Table["table.py · seats.py"]
    Room -->|act| Table
    Table -->|view_for| Room
    Table --> Poker["poker.py"]
    Career["career.py · career_events.py · career_skills.py"] -->|extends| Table
    Coach["coach.py · coach_advice.py"] -->|extends| Table
  end
  Client -->|intent| Server
  Server -->|seat view| Client
  Data["shared/catalog.json"] -->|model.mjs| App
  Data -->|catalog.py| Career
```

`rooms.py` manages membership, `game_room.py` handles commands, and `turns.py` handles deadlines. `table.py` owns betting. The table, bots and coaching share `hand_score` in `poker.py`; only settlement needs `evaluate_hand` to select the winning five. `strategy.py` estimates equity, never payouts. `unified-scene.mjs` owns the single home/table animation clock. See [AGENTS.md](AGENTS.md) for change paths and invariants, the [review](docs/engineering-review.md#english) for fixes and limits, and the [Chinese development walkthrough](开发导览.md) for the project's design history.

## Development

Only the Python service is needed for the backend tests. Node.js 22+ and npm are for browser tests, frontend unit tests and development tools.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
npm.cmd ci
npm.cmd test
npm.cmd run test:e2e
```

For automatic Python restarts, run `npm.cmd run dev` instead of the normal server. Refresh after `public` edits. Restart Python after `backend` edits; for `shared\catalog.json` both restart and refresh. **Restarting clears in-memory rooms.**

Playwright starts a dedicated server at `127.0.0.1:4319`; run one browser suite at a time. It prefers installed Edge, then Chrome. If neither is installed use `npx.cmd playwright install chromium`.

Focused examples:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_server.py
node --test .\tests\client-state.test.mjs
npm.cmd run test:e2e -- room.spec.mjs
```

**Maintain the offline map:** edit `map-data` in `art-previews\code-map.html` for new paths, bilingual descriptions and traces. The tool updates only `source-lines`. Run it after moving source or renaming functions:

```powershell
node .\tools\code-map.mjs --write
node .\tools\code-map.mjs --check
```

## Art and assets

| Location | Purpose |
|---|---|
| `art-source` | Original paintings and historical references. `v04-unified` supplies home layers, `v13-mockup-style` supplies court cards, and `v29-regulars`, `v30-regulars` and `v31-rain` supply the classic cast. |
| `public\assets\v06` | Home painting, masked poses, glass, moon, steam, lights, ferry and coordinates on a 1280×720 grid. |
| `public\assets\room` | Four 640×270 backgrounds and their 320×135 thumbnails, Seattle pet atlases, glass mask, ferry, `room-guests.png` and the transparent `low-table.png`. |
| `public\assets\characters` | Rainy Café poses (`regulars\reactions.png`), court cards (`courts.png`), career atlas (`careers.png`), compact fallbacks and historical sources. |
| `public\fonts` | Fusion Pixel, Simplified Chinese 12 px. Keep the SIL OFL 1.1 license and accompanying notices. |
| `art-previews` / `test-results` | Persistent previews versus disposable Playwright output. The game loads neither videos nor full-screen frame sequences. |

On Windows, `.\tools\prepare-unified-scene.ps1` builds home assets, `node tools\inspect-scene.mjs` exports diagnostics and `node tools\capture-scene.mjs` records the home animation. `prepare-pet-assets.ps1` is the historical pipeline, not the current one.

After changing `TABLE` in `public\room-layout.mjs`, run `node tools\prepare-round-table.mjs`. `npm ci` installs `pngjs` for offline encoding only; neither the browser nor the Python service needs it. Playwright and art tools share browser selection in `tools\browser.mjs`. `.\tools\prepare-characters.ps1` and `node tools\prepare-seated-cast.mjs` rebuild the historical v13 and v16 sheets. `node tools\preview-table.mjs` captures fixed hands; `node tools\capture-room.mjs` captures live play against a running server.

To rebuild both career atlases, run `python tools\prepare-career-cast.py` with Pillow and NumPy (offline only). Starting from `art-source\v22-careers`, it applies Mirror Fox (`v23-illusionist`), Feidie (`v25-reader`), Mosswood Witch and Berry Courier (`v27-careers`). Cells are 152×128 or 76×64. Columns follow `CAST` in `public\career-art.mjs`; rows are idle, cast, win and loss. Basics and ultimates share the cast pose but differ in motion, timing and effects. `career-ui.mjs` owns the picker and badge, `career-scene.mjs` binds public events to the shared clock, and `career-art.mjs` draws the poses and effects.

`python tools\prepare-casting.py --regulars` builds the four review sets, the live `regulars\reactions.png` atlas and a half-size fallback from `v29-regulars`, `v30-regulars` and `v31-rain`. Columns follow `CHARACTERS` in `shared\catalog.json`; rows are idle, win and loss. `avatar.character` is the one-based column, with 0 reserved for custom avatars. The same command extracts J/Q/K from v13 into `courts.png` so the browser need not load the old cast. Use `--v29` for the archived eight-guest sets or no flag for the archived v28 career sheets.

## What persists

The browser's `localStorage` holds appearance, saved looks, AI level, backdrop and motion settings. Each tab keeps its seat identity in `sessionStorage`; do not share browser storage. Disconnecting reserves the seat for reconnection. Explicit departure forfeits the current hand; the seat is released after settlement. The last human leaving explicitly closes the room immediately unless someone still holds an offline seat. Same-turn updates preserve raise edits. Changing rooms clears local drafts and raise edits. The server holds rooms, chat, chips and reviews in memory. This demo has no accounts, cloud saves, voice, public matchmaking or payments.
