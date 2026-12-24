# Engineering review · 工程评审

[English](#english) · [中文](#中文) · [Interactive code map / 交互导图](../art-previews/code-map.html)

## English

**Scope.** The active Python service, game rules, three modes, browser state and rendering, shared catalog, tests and developer tooling. Retired artwork and historical renderers are reference material. This is a code and behavior review, not a production load assessment.

**Decision.** Keep one authoritative Python process and a build-free browser client. For ten seats, a complete snapshot per viewer is easier to reason about on reconnect than a stream of partial changes. The main problem was that connection state, hand participation, and UI state had different lifetimes but were sometimes treated as interchangeable.

### Findings addressed

| Priority | Evidence and impact | Change and regression coverage |
|---|---|---|
| P1 · Empty rooms exhausted capacity | Creating a lobby and explicitly leaving it 100 times blocked the next creation. Tables left with only bots could still have a turn scheduled. | [Rooms.leave](../backend/rooms.py) releases the room and its timer when no human can return. [Lifecycle tests](../tests/test_server.py) distinguish an offline guest from an explicit exit, including a pending career vote. |
| P2 · Raise draft lost | A same-turn snapshot closed the sizing controls and replaced an unfinished 275 with the minimum of 40. | [Turn state](../public/client-state.mjs) owns the draft and expansion state. [Controls](../public/table-controls.mjs) keep a separate legal total for submission. [Browser regression](../e2e/room.spec.mjs) covers typing through a snapshot and resetting on a new hand. |
| P2 · Duplicate scoring | The simulation and game maintained separate rankings. Even a chat update on the river tried 21 combinations per live viewer just to name a hand. | [hand_score](../backend/poker.py) scores 5–8 cards directly. Only settlement enumerates the actual winning cards. [Special hands](../tests/test_poker.py) cover competing flushes, quads, full houses and a higher pair with two triples. |
| P2 · Public cards after replacements | A public card can change slots or disappear when a player keeps a third card. Copying slot numbers to the next hand shape risks exposing a different card. | [CareerPlayer](../backend/career.py) tracks the physical cards shown. [Career tests](../tests/test_career.py) distinguish blind replacements from publicly selected cards after an auction. |
| P3 · Repeated infrastructure | Two atlas fallback paths, repeated canvas reads, six browser selectors and a custom PNG encoder had to stay in sync. | Reuse [actor art](../public/actor-art.mjs), [image utilities](../public/game-image.mjs), [browser selection](../tools/browser.mjs) and the offline `pngjs` encoder. Removed retired controls and consolidated card and betting styles in [room.css](../public/room.css). |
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
4. **Scoring is not strategy.** [strategy.py](../backend/strategy.py) reuses the same scorer but samples unknown hands. [Comparison cases](../tests/test_coach.py) check direct scores against five-card enumeration. Neither sampled equity nor a heuristic range chart proves optimal play.

## 中文

**范围。** 当前 Python 服务、牌局规则、三种模式、浏览器状态与渲染、共享目录、测试和开发工具。旧版画面与历史渲染器仅作参考。这是代码与行为评审，不是生产负载评估。

**结论。** 保留单个 Python 权威进程和免编译的浏览器前端。在最多十人的牌桌上，重连时为每人发送完整可见快照，比重放增量更容易保证正确性。主要问题在于连接状态、当手参与资格与界面状态的生命周期不同，原先却有互相代替的情况。

### 已处理的问题

| 优先级 | 复现与影响 | 改动与回归覆盖 |
|---|---|---|
| P1 · 空房耗尽名额 | 连续建房并主动退出 100 次后，再次建房被拒。只剩机器人的房间还可能继续计时。 | [Rooms.leave](../backend/rooms.py) 在没有真人可返回时释放房间并取消计时器。[房间测试](../tests/test_server.py) 区分离线保留座位、主动退出和职业投票中离席。 |
| P2 · 调额输入丢失 | 输入 275 尚未移开焦点时，同回合更新会收起面板，并把金额改回最低的 40。 | [回合状态](../public/client-state.mjs) 保存面板开关和输入草稿，[控制器](../public/table-controls.mjs) 单独维护可提交的合法总额。[浏览器测试](../e2e/room.spec.mjs) 覆盖输入中途更新和换手重置。 |
| P2 · 两套牌型评分 | 牌局和权益模拟曾各自维护一套评分。河牌圈即使只是收到聊天，每个在局座位也要枚举 21 组牌才能显示牌型。 | [hand_score](../backend/poker.py) 统一直接计算 5–8 张牌的分数，只在结算时枚举获胜五张。[特殊组合测试](../tests/test_poker.py) 覆盖同时成同花与四条、葫芦，以及双三条外加更大的对子。 |
| P2 · 换牌后的公开信息 | 第三张选牌可能让已亮出的牌换位置或被弃掉，沿用槽位容易误亮新牌。 | [CareerPlayer](../backend/career.py) 按实际牌记录公开状态。[职业测试](../tests/test_career.py) 覆盖拍卖后盲换与公开选择两种情况。 |
| P3 · 重复的基础功能 | 两套图集回退、多处画布取色、六处浏览器选择和自写的 PNG 编码都需分别维护。 | 复用[角色舞台](../public/actor-art.mjs)、[图像工具](../public/game-image.mjs)、[浏览器入口](../tools/browser.mjs)和离线 `pngjs` 编码。清除旧控件样式，牌面和下注布局归入 [room.css](../public/room.css)。 |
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
4. **评分不等于决策。** [strategy.py](../backend/strategy.py) 复用牌局评分，但仍需抽样估算未知对手手牌。[对照测试](../tests/test_coach.py) 比较直接评分与枚举五张牌的结果。抽样权益与参考范围都不等于最优策略证明。
