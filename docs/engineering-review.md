# Engineering review · 工程评审

[English](#english) · [中文](#中文) · [Interactive code map / 交互导图](../art-previews/code-map.html)

## English

**Scope.** The active Python service, game rules, three modes, browser state and rendering, shared catalog, tests and developer tooling. Retired artwork and historical renderers are reference material. This is a code and behavior review, not a production load assessment.

**Decision.** Keep one authoritative Python process and a build-free browser client. For ten seats, a complete snapshot per viewer is easier to reason about on reconnect than a stream of partial changes. The main problem was that connection state, hand participation, and UI state had different lifetimes but were sometimes treated as interchangeable.

### Findings addressed

| Priority | Evidence and impact | Change and regression coverage |
|---|---|---|
| P1 · Room could no longer start | With ten seats, nine mid-hand exits left one eligible host and ten occupied slots. Guests and bots could not join, and the next deal needed two players. | [PokerTable.finish](../backend/table.py) keeps contributions until payout, then releases departed seats. [Full-table regression](../tests/test_poker.py) checks the pot, payout and next deal. |
| P1 · Wrong final-hand participants | The ferry event temporarily disconnected seats. Bots are eligible even when disconnected, so a bot that chose to sit out still received cards. Restoring everyone to “connected” also overrode real disconnects. | [before_deal](../backend/career_events.py) passes explicit participants to the engine. [Career regression](../tests/test_career.py) covers a bot opt-out and a human disconnect during the vote. |
| P2 · Unrecoverable seat | Expiring a disconnected session deleted its resume record but left a player in a room still occupied by others. | [Rooms.expire](../backend/rooms.py) uses the normal leave path at expiry, not at disconnect. [Session and host handoff checks](../tests/test_server.py). |
| P2 · Stale UI across rooms | Two tables can generate the same `turnId`. A switch could carry a draft, hints and a raise of 500 into a table whose minimum was 40. | [applyTableState](../public/client-state.mjs) resets room state before comparing turns. [Client regression](../tests/client-state.test.mjs) also checks that same-turn edits survive. |
| P2 · Broadcast cost | Every room update scanned every retained session, including offline and unrelated users. | [Rooms.broadcast](../backend/rooms.py) visits only [Room.clients](../backend/game_room.py). Recipient discovery now scales with connected seats in that room; each still gets its own projection. |
| P3 · Maintenance and rendering | The browser entry owned betting, profiles and dialogs. A hidden skyline canvas was still redrawn on resize. The map needed manual line edits after routine changes. | [Table controls](../public/table-controls.mjs), [dialogs](../public/dialogs.mjs), [editor](../public/editor-ui.mjs) and [backdrops](../public/backdrops) have separate owners. The unused renderer is gone. [The map checker](../tools/code-map.mjs) validates files and regenerates locations. |

### Design limits

1. **Shared event loop.** [Hard bots](../backend/bots.py) and [coaching](../backend/coach.py) run equity calculations synchronously. Simultaneous rooms can delay each other's timers. Measure event-loop lag and action latency under representative play before adding workers. If work moves off-loop, pass a frozen decision snapshot and recheck the room and turn before applying a result.
2. **Process-local state.** Rooms, scores and reconnection records disappear on restart. Independent server processes cannot share a room code. Keep a single instance for this demo; persistent games would require a separate ownership and recovery design.
3. **Full UI redraw.** [render](../public/app.mjs) replaces the app content per snapshot. It reuses the scene and restores text focus; transient DOM-only state can still disappear. Put new editable values in client state and exercise them during chat, reconnect and rotation.
4. **Two evaluators with different jobs.** [poker.py](../backend/poker.py) selects the actual winning five; [strategy.py](../backend/strategy.py) estimates equity. Keep the comparison cases in [test_coach.py](../tests/test_coach.py). Neither sampled equity nor a heuristic range chart proves optimal play.

## 中文

**范围。** 当前 Python 服务、牌局规则、三种模式、浏览器状态与渲染、共享目录、测试和开发工具。旧版画面与历史渲染器仅作参考。这是代码与行为评审，不是生产负载评估。

**结论。** 保留单个 Python 权威进程和免编译的浏览器前端。在最多十人的牌桌上，重连时为每人发送完整可见快照，比重放增量更容易保证正确性。主要问题在于连接状态、当手参与资格与界面状态的生命周期不同，原先却有互相代替的情况。

### 已处理的问题

| 优先级 | 复现与影响 | 改动与回归覆盖 |
|---|---|---|
| P1 · 满桌无法继续 | 十人局中九人中途离席，剩下一位可参赛的房主，却仍显示十个座位已满。无法加人或补机器人，也无法发下手。 | [PokerTable.finish](../backend/table.py) 先用离席者的投入完成派彩，再释放座位。[满桌回归用例](../tests/test_poker.py)核对底池、派彩和重新发牌。 |
| P1 · 末手参与者错误 | 渡轮事件用临时断线表示退出。机器人断线仍有资格，选择上船后仍能拿牌；恢复连接标志还会把真正掉线的人改成在线。 | [before_deal](../backend/career_events.py) 直接传递参赛名单。[职业测试](../tests/test_career.py)覆盖机器人上船和真人投票时断线。 |
| P2 · 过期座位 | 仍有其他玩家的房间中，离线会话过期后无法重连，座位却一直被占。 | [Rooms.expire](../backend/rooms.py) 在会话过期时执行离席，普通断线仍保留座位。[过期与房主交接测试](../tests/test_server.py)。 |
| P2 · 换房残留 | 两桌可能产生相同 `turnId`。换桌后聊天草稿、提示和 500 的加注额可能被带到最低加注额为 40 的新桌。 | [applyTableState](../public/client-state.mjs) 先按房间重置，再比较轮次。[客户端用例](../tests/client-state.test.mjs)也检查同轮更新不丢输入。 |
| P2 · 广播成本 | 每次更新都扫描全服保留的会话，包括离线玩家和其他房间。 | [Rooms.broadcast](../backend/rooms.py) 只遍历本桌的 [Room.clients](../backend/game_room.py)，按在线座位数分发，仍逐人生成快照。 |
| P3 · 维护与渲染 | 浏览器入口同时处理下注、造型和弹窗。窗口缩放还重画不可见的天际线。代码导图行号需手改。 | 拆分[牌桌输入](../public/table-controls.mjs)、[弹窗](../public/dialogs.mjs)、[造型](../public/editor-ui.mjs)和[背景](../public/backdrops)，移除无效绘制，并由[导图工具](../tools/code-map.mjs)检查文件、生成定位。 |

### 设计边界

1. **共用事件循环。** [困难机器人](../backend/bots.py)和[教学复盘](../backend/coach.py)同步计算权益，多桌同时运算可能拖延其他房间的计时。扩容前应测量事件循环延迟与操作耗时。若移到工作进程，只传决策快照，应用结果前重新核对房间和轮次。
2. **进程内状态。** 重启会清空房间、分数和重连记录。多个独立进程不共享房间码。演示版使用单实例，持久化需另行设计房间归属与恢复机制。
3. **界面整体重绘。** [render](../public/app.mjs) 按快照替换页面内容，会复用场景并恢复文本焦点，但只存在于 DOM 的状态仍可能消失。新增输入应保存在客户端状态中，并检查聊天、重连和旋屏时的表现。
4. **两种评分器用途不同。** [poker.py](../backend/poker.py) 确定实际获胜五张牌，[strategy.py](../backend/strategy.py) 估算权益。保留 [test_coach.py](../tests/test_coach.py) 中的对照用例。抽样权益与参考范围都不等于最优策略证明。
