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
| 捏脸工坊 | Choose one of eight café regulars or customize a pixel avatar. Three saved looks are stored locally. Appearance does not affect play. |
| 调额 / 免费补满筹码 | Adjust the raise-to total using a slider, number or preset. Refill an empty stack between hands. |
| 聊天 · 动态 / ♪ | Open chat or the action log, send reactions, or enable sound. |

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

Choose **职业娱乐局**, a career, then **入座练习** for practice or **创建好友房** for friends. Career and appearance are independent. Change careers from the lobby before play starts. Reconnecting is allowed after seats lock.

- Start with 2 inspiration, capped at 4. A played hand without a cast restores 1. Cast at most once per hand. Basics cost 1–2 and skip the following hand; ultimates cost 4 and are once per match. Practice can preview full energy or a first-hand event.
- Strong redraws or predictions can restrict raising. Declined challenges and failed crafting refund the cost, not another attempt. The low-hand ultimate requires two distinct A–8 cards and a normal preflop first action.
- Choose an evolution after hand 4 and a boon after hand 8. After 12 hands, rank by remaining chips minus total buy-ins. Heat increases by 1 per hand, up to 2 with an all-in, river reraise or multiway showdown. Events have a shared finite reward bank and cannot run consecutively.
- Open your career badge to read available skills and event rules. Green notes are private. When two boards are in play, the second is shown separately. Winning combinations are recorded for each board or high/low split.

### Scenes

The home café has rain, a moving ferry, animated windows and five pets. **暂停动效** pauses motion; **沉浸欣赏** hides the menu and **Esc** restores it. At the table choose **场景 ▾** beside the room code. The preference is local, and pausing visuals never pauses the game clock.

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

`rooms.py` determines where a session belongs, `game_room.py` handles one room's commands, and `turns.py` decides what happens when a deadline fires. Settlement stays in the engine. `unified-scene.mjs` owns the single home/table animation clock. See [AGENTS.md](AGENTS.md) for change paths and invariants, the [review](docs/engineering-review.md#english) for fixes and limits, and the [Chinese development walkthrough](开发导览.md) for the project's design history.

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
| `art-source` | Original paintings and historical references. `v04-unified` supplies home layers; `v13-mockup-style` and `v16-close-table` supply character and seated artwork. |
| `public\assets\v06` | Home painting, masked poses, glass, moon, steam, lights, ferry and coordinates on a 1280×720 grid. |
| `public\assets\room` | Four 640×270 backgrounds, Seattle pet atlases, glass mask, ferry and thumbnails, `room-guests.png` and the transparent `low-table.png`. |
| `public\assets\characters` | Cast, seated poses and court-card atlases with metadata. |
| `public\fonts` | Fusion Pixel, Simplified Chinese 12 px. Keep the SIL OFL 1.1 license and accompanying notices. |
| `art-previews` / `test-results` | Persistent previews versus disposable Playwright output. The game loads neither videos nor full-screen frame sequences. |

On Windows, `.\tools\prepare-unified-scene.ps1` builds home assets, `node tools\inspect-scene.mjs` exports diagnostics and `node tools\capture-scene.mjs` records the home animation. `prepare-pet-assets.ps1` is the historical pipeline, not the current one.

After changing `TABLE` in `public\room-layout.mjs`, run `node tools\prepare-round-table.mjs`. `.\tools\prepare-characters.ps1` and `node tools\prepare-seated-cast.mjs` rebuild character atlases. Keep cast order and `AVATAR_LIMITS.character` consistent with `public\model.mjs` and `shared\catalog.json`. `node tools\preview-table.mjs` captures fixed hands; `node tools\capture-room.mjs` captures live play against a running server.

## What persists

The browser's `localStorage` holds appearance, saved looks, AI level, backdrop and motion settings. Each tab keeps its seat identity in `sessionStorage`; do not share browser storage. Disconnecting reserves the seat for reconnection. Explicit departure forfeits the current hand; the seat is released after settlement. Changing rooms clears local drafts and raise edits. The server holds rooms, chat, chips and reviews in memory. This demo has no accounts, cloud saves, voice, public matchmaking or payments.
