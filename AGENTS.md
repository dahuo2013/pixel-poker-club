# Pixel Poker Club · Contributor and agent guide / 开发者与代理指南

[English README](README.en.md) · [中文说明](README.md) · [Code map / 代码导图](art-previews/code-map.html) · [Engineering review / 工程评审](docs/engineering-review.md)

## Start at the owner / 先找负责模块

The Python process owns the game. The browser sends **intent**, then renders the server's view for **one seat**. No frontend build step, database, model API or Node server is involved.

Python 决定牌局结果。浏览器只发送**操作意图**，并渲染服务端为**当前座位**生成的快照。前端无需编译，不依赖数据库、模型 API 或 Node 服务端。

| Change / 改动 | Start here / 入口 | Focused checks / 对应测试 |
|---|---|---|
| Bets, blinds, side pots / 下注、盲注、边池 | `backend\table.py` → `seats.py`, `poker.py` | `test_poker.py` |
| Reconnect, host, deadlines / 重连、房主、计时 | `backend\server.py` → `rooms.py` → `game_room.py`, `turns.py` | `test_server.py`, `demo.spec.mjs` |
| Bot strategy / 机器人策略 | `backend\bots.py` → `strategy.py`; `turns.play_bot` selects the mode / 分模式调度 | `test_poker.py` |
| Career / 职业局 | `shared\catalog.json` → `backend\career.py`, `career_events.py`, `career_skills.py` → `public\career-ui.mjs` | `test_career.py`, `career.spec.mjs` |
| Career art / 职业角色 | `tools\prepare-career-cast.py` → `public\career-art.mjs`, `career-scene.mjs`, `career-ui.mjs` | `client-state.test.mjs`, `career.spec.mjs` |
| Six-max practice / 六人教学 | `backend\coach.py` → `coach_advice.py` → `public\coach-ui.mjs` | `test_coach.py`, `coach.spec.mjs` |
| Browser actions and state / 交互与状态 | `public\app.mjs`, `client-state.mjs`, `table-controls.mjs`, `dialogs.mjs`, `editor-ui.mjs` | `client-state.test.mjs`, `demo.spec.mjs` |
| Table art / 牌桌美术 | `public\room-ui.mjs`, `room-layout.mjs`, `room-scene.mjs`, `room-backdrops.mjs` → `backdrops\` | `room-layout.test.mjs`, `room.spec.mjs` |
| Home and animation clock / 首页与动画时钟 | `public\unified-scene.mjs`, `city-lights.mjs`, `pet-actors.mjs` | `pet-animation.test.mjs`, `cafe.spec.mjs`, `ambience.spec.mjs` |

## Contracts to preserve / 关键约定

- **Money / 筹码** — `raise.amount` is the street **total**. Raising from 20 to 80 costs 60. `bet` resets each street; `totalBet` survives settlement and reflects refunds. `pot_fee` is dead money, not a bet to match. 加注传本街总额，已投 20 加到 80 只扣 60。`bet` 换街清零，`totalBet` 扣除退款后保留至下手；拍卖费用不提高跟注额。
- **Career prizes / 职业奖金** — `bank` funds events only. `prize_left` is a per-seat match budget, distinct from player chips, the pot and arena stakes. Only settle prizes after payout; never replenish on rebuy. 酒馆金只支付事件，职业额度按人按场独立，派彩后发奖，不因补码重置。
- **Seats / 座位** — Use `order_after` and `hand_positions`, not array order. `in_hand` includes folds, `live` includes all-ins, `pending` is still to act. Keep departed contributions through payout. 按实际座号排序。弃牌不改变原位置，全下仍可赢池；离席者的投入参与结算后才释放座位。
- **Messages / 消息** — Echo the latest `turnId` on `action` and `skill`, and the question `key` on `choice`. Do not parse IDs. Never broadcast one shared table view. `Room.clients` holds online recipients, not every seated player. 轮次标识仅在本房间有效；选择题用独立编号。每人单独调用 `view_for(pid)`，在线列表不等同于牌桌座位。
- **Time / 时间** — A snapshot is not a new turn. The same timer key keeps its deadline. A skill can consume a turn or open another question. A human student has no timeout or automatic next hand. 广播不重置同轮时钟；技能可能推进轮次或产生新问题。学员不限时、手动发下一手。
- **Information / 信息** — Coaching and ordinary bots use the acting seat's cards and public information only. Capture before `act`, record only after success. Equity simulation never settles a pot. 教学和普通机器人不读对手底牌或未来牌堆。行动前取快照，成功后才记录；模拟不能替代正式比牌。
- **Rendering / 绘制** — `#app` is replaced on state updates. Bind controls once on a stable root. Reuse `RoomScene` and the one `UnifiedScene` clock; never start a second animation loop on render. 快照会重建 `#app` 的内容，在稳定节点上绑定事件并复用场景和时钟。首页用 `assets\v06`，牌桌用 `assets\room`，旧版 `cafe-scene.mjs` 不是当前入口。
- **Career art / 职业立绘** — Render revealed roles only. Preview actions are local. Time live poses from `applyTableState`, not DOM creation; use every `result.winners` entry, not chip deltas. 对手职业未公开时保留普通造型。选职试演不发指令；重绘不重播特效。分池赢家都庆祝，职业奖金不决定胜负。

## Local workflow / 本地流程

Run from the repository root in PowerShell after [setup](README.en.md#development). Pick checks from the table above; these are examples. 在仓库根目录按[开发命令](README.md#开发命令)装好依赖后，根据上表选择检查。例如：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_server.py
node --test .\tests\client-state.test.mjs
npm.cmd run test:e2e -- demo.spec.mjs
node .\tools\code-map.mjs --check
```

Playwright owns `127.0.0.1:4319`; use one runner at a time. Restart Python for `backend` or `shared` changes **only when losing in-memory rooms is acceptable**. Refresh for `public` changes. Keep the Windows `AIOHTTP_NOSENDFILE` setting before the first aiohttp import.

Playwright 独占 `127.0.0.1:4319`，不要同时启动多个测试进程。修改 `public` 后刷新即可；修改 `backend` 或 `shared` 必须重启 Python，**重启会清空内存房间**。Windows 的 `AIOHTTP_NOSENDFILE` 必须在首次导入 aiohttp 前设置。

For new or moved files, edit `map-data` inside `art-previews\code-map.html` in both languages. Run `node .\tools\code-map.mjs --write` after source lines move. Keep both READMEs in sync. 新增或移动文件时同步中英文索引和两份 README；行号变动后用上述命令更新 `source-lines`，不要手改生成区。
