# 像素牌友会 · Pixel Poker Club

**简体中文** · [English README](README.en.md) · [开发者与代理指南 / Contributor guide](AGENTS.md) · [工程评审 / Engineering review](docs/engineering-review.md)

一个可在浏览器试玩的像素德州扑克 Demo。支持 2–10 人好友房、机器人练习、模块化捏脸、聊天表情和断线重连。仅使用虚拟筹码。

**快速入口：** [开始玩](#开始玩) · [GTO 教学](#gto-教学) · [职业娱乐局](#职业娱乐局) · [局域网邀请](#局域网邀请) · [代码导图](#code-map) · [开发命令](#开发命令) · [开发导览](开发导览.md)

**交互版 · Interactive map：** [中文](art-previews/code-map.html#zh) · [English](art-previews/code-map.html#en)

请用浏览器打开本地 `art-previews\code-map.html`，可切换语言、按中英文搜索源码、追踪操作并查看对应测试命令。GitHub 文件页只显示 HTML 源码。

For installation, gameplay, architecture and testing in English, see the [English guide](README.en.md). Open `art-previews\code-map.html` locally for the interactive map. No server is needed for the map.

## 开始玩

游戏服务只需要 Python 3.12 和 `aiohttp`，无需 Node.js。Windows 下在项目根目录打开 PowerShell，运行：

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m backend
```

打开 **http://localhost:3100**。首次安装后，只需运行最后一行。默认监听所有网卡；仅在本机玩时，可在启动前设置 `$env:HOST = "127.0.0.1"`。`http://localhost:3100/health` 可查看服务是否就绪。

`backend` 是独立的 Python 后端，负责发牌、结算、房间、计时和 WebSocket。机器人的打牌决策在 `backend\bots.py` 的 `choose_bot_action()`。`public` 是浏览器界面，`shared\catalog.json` 是双端读取的公开数据，不包含服务端代码。

- **普通桌 AI**：在首页选择「简单 / 中等 / 困难」，再点「单人练习」或「创建好友房」。默认中等，浏览器会记住选择。同一房间的所有机器人使用建房时的难度，房间人数旁显示当前档位。职业局与 GTO 教学不受影响。
- **一个人体验**：点「单人练习」，自动加入 4 位机器人。手机只支持横屏玩牌，竖屏点练习会等到横屏才开局。
- **坐满十人**：房主点击「10」，空座会补成机器人；本手中途入座的玩家下一手参与。
- **朋友一起玩**：创建好友房，发出邀请链接或六位房间码，2 人即可开局。
- **修改角色**：点「捏脸工坊」选择九位雨夜常客或自定义像素人。新玩家以小雨入座，已有造型沿用原编号，可保存三个本地造型。
- **操作**：按钮或快捷键 `F` 弃牌、`C` 过牌/跟注、`R` 按当前金额下注/加注、`A` 全下。
- **补充筹码**：筹码为零时，在两手之间免费补满。
- **声音**：牌桌右上角 `♪` 按钮开启，默认关闭。

**雨夜常客**：小雨、阿哲、岑青、祁越、唐梨、程铎、罗伊、乔蓝和始终戴着黑色兜帽的 GTO 是普通桌初始阵容。打开 `/casting.html#A`，点「九人赢输动作」看[九人三态](public/assets/characters/regulars/reactions.png)，或点「同桌预览」指定赢家。B 海湾周末、C 午夜爵士、D 街区潮流仍是[试选造型](public/assets/characters/regulars/lineup.png)，混搭只改网址，不写入游戏。

普通桌与职业局共用胜利皇冠、金币喷泉和烟花，分池时所有赢家都庆祝。普通桌自己的结算动作显示在左上方。满桌从左到右分为 **1、2、3、4、5、4、3、2、1** 层，近席人物、前臂和特效可以遮住远席，手牌、筹码和操作区仍在上方。

**八人旧稿**：[原版坐姿与四套候选存档](public/archive/casting-v29.html) 可离线混搭。旧的八位搭配如 `/casting.html#ACAAAAAA` 仍打开当时的角色。

简单档沿用原来的牌力和跟注价格判断。中等档会按位置选牌，结合成牌、听牌和底池赔率行动。困难档还会根据本手的公开下注记录估算对手可能持有的牌，模拟多人摊牌，并调整下注尺度和诈唬频率。所有档位只看自己的底牌及公开信息，不读取其他底牌和未来发牌。

### GTO 教学

点「GTO 教学」，选择首手位置，与 **5 名机器人** 同桌练习。每手六人各从 50 个大盲（BB）开始，按钮顺时针轮换，六手坐遍所有位置。默认从枪口位（UTG）开始，首手你先行动。学员不限时，可以随时点「提示」。

- **翻牌前**：按 UTG → HJ → CO → BTN → SB → BB 行动。复盘区分无人入池、跛入、开池、多人跟注后的挤压、再加注和盲位防守。无人入池时可展开 13×13 的位置开池范围图，金框标出本手。
- **翻牌后**：从按钮左侧第一个能行动的玩家开始。复盘会显示当时的公共牌、在局对手、待行动人数、下注顺序、跟注门槛和参考尺度。多人底池中，诈唬需要让所有对手都弃牌。
- **逐手复盘**：每手结算后自动打开，包括翻牌前弃牌的手。点左侧决策逐步回看，点「查看牌桌」看结算，点「下一手」才会发牌。同一标签页刷新可恢复当前练习桌最近 10 手，离桌或重启服务后清空。

权益只用行动时可见的牌，给所有未弃牌对手同时随机发牌，补齐同一块公共牌，模拟 320 次。若河牌只剩一个对手，则枚举其 990 种底牌。并列赢家按人数平分。假设之后无人再投入，跟注门槛 = 待跟金额 ÷ 跟注后的总底池。实际对手会筛选起手牌，**随机牌权益和参考范围不是完整 GTO 均衡解**。

教学全部由本地 Python 服务计算，不需要 AI API 或密钥。`backend\coach.py` 保存当时的决策快照，`backend\coach_advice.py` 只根据快照生成建议，`backend\strategy.py` 估算权益，界面在 `public\coach-ui.mjs`。

### 职业娱乐局

点紫色「职业娱乐局」，选择职业后按「入座练习」或「创建好友房」。好友通过房间码加入，开局前点右下角「换职业」。发牌后锁定座位，断线可重连。

**先看角色**：在首页地址末尾加 `#careers` 可直达选职页。选中头像，点「待机 / 绝活 / 大招 / 赢牌 / 输牌」反复试演，也可以暂停看细节。预览不入座、不消耗灵感。[幻术师「镜狐」动图](art-previews/v23-illusionist/mirror-motion.webp) · [读心师「绯蝶」四态](art-previews/v25-reader/reader.png) · [炼金师「苔林魔女」和逆命师「莓果邮差」四态](art-previews/v27-careers/poses.png) · [手机横屏十人桌与四种背景](art-previews/v23-illusionist/mobile-scenes.webp)

**职业皮肤存档**：[八职业试选页](public/archive/casting-v28.html) 保留[64 款编号总览](public/assets/characters/casting/lineup.png)、当时的原版对照、整套试穿、混搭同桌和复制选择。可直接打开本地 HTML，或访问游戏服务的 `/archive/casting-v28.html`。旧链接如 `/casting.html#Q3` 仍会打开对应存档。

**旧页存档**：[炼金师和逆命师试选页](public/archive/casting-v26.html#L8-N2) 保留原 16 款、原版头像与桌面，可本地打开。旧链接 `/casting.html#L8-N2` 仍会打开当时的搭配，和实战采用的 L3、N2 相互独立。

十个职业各有独立角色名。真人保留自己的昵称；职业机器人在大厅和发牌前的投票中只显示「牌客」及编号，首手发牌后才以角色名参与牌局和排名。

实战中，自己的角色在左侧职业牌上，对手的职业造型到发牌时才公开。出招时有专属特写，需选牌时人物出现在选择框内。分池时所有赢得底池的玩家都会庆祝，没参与这手的玩家不会做输牌动作。职业造型不覆盖捏脸存档，普通桌和教学桌仍用原来的角色。大图加载失败会自动改用轻量图集；两份都不可用时，点「重试职业造型」即可在原牌局恢复。

- **节奏**：练习默认与好友局一样从 2 点灵感起步。每参与一手且未出招，结算回 1 点，上限 4。每手限一招，绝活消耗 1 或 2 点，使用后隔一手才能再用；大招消耗 4 点，每场一次。练习时也可选满灵感或指定首手事件。
- **取舍**：强力换牌、预知或看穿对手底牌会限制当街加注。擂台需自愿参加，未获应战或炼金失败时退还实际消耗，但本手不可重试。
- **赛程**：第 4 手后选进化并回满灵感（不重置已用的大招），第 8 手后选加成，12 手后按剩余筹码减去累计买入排名。
- **酒馆事件**：每手骚动 +1；全下、河牌反加、三人以上摊牌额外 +1，单手最多 +2。满 4 后投票，连续两手不会重复触发。事件奖励从全场共享的有限酒馆金中支付。
- **看牌**：甲桌在绿绒布中央，双牌面的乙桌在上方，结算时随赢家一起展示。点右下角「技能」查看绝活、大招和事件说明，选项按钮直接执行。绿色文字为私人信息，聊天的「动态」保留公共记录。

**十个职业怎么选？** 审判官的验牌并入读心师，幕后导演的压轴并入时间旅人。换牌与情报只在职业局生效。带奖金的职业各有独立的 **12 BB** 额度，按实际余额结算，不从事件金或底池扣，不计入起始筹码，不随补码重置。1 BB 是一个大盲；盲注 10/20 时，6 BB 就是 120。

| 职业 | 绝活（灵感） | 大招（4 灵感） |
|---|---|---|
| 幻术师 | 亮真牌摊牌赢池奖 3 BB；亮假牌后下注、有人随后弃牌且自己摊牌奖 3 BB，逼退全桌奖 6 BB（1） | 锁一张，公开两张候选牌并秘密选一张 |
| 千术师 | 翻牌时明弃一张，盲换一张（2） | 带三张看翻牌，再留两张 |
| 炼金师 | 公开一张 2–9，随机换花色（2） | 指定目标花色，牌堆中需有该牌 |
| 双面赌徒 | 翻牌前整手重抽（2） | 看完翻牌再从两副底牌中选一副 |
| 读心师 | 私查一人此刻的牌型（1） | 转牌或河牌私看一人两张底牌，目标收到提醒，本街禁加注 |
| 占卜师 | 看下一张花色和高低提示（1） | 看确切牌；若无人下注自动过牌，否则自己决定跟或弃 |
| 时间旅人 | 过牌后若全桌过牌可补下注，下街首次行动压轴（1） | 两条河牌各分半池，摊牌后补回最多 8 BB 的底池净亏损 |
| 地下拳王 | 自愿单挑各押 1 BB，应战后才亮牌，赢家另分 3 BB（1） | 邀全桌各押 2 BB，赢家另分 6 BB |
| 逆命师 | 亮小牌，原牌赢池奖 3 或 6 BB，原牌摊牌未赢最多补回 2 BB（1） | 无事件时持两张不同的 A–8，翻牌前或翻牌圈首次行动开高低分池 |
| 风暴赌徒 | 猜下一张花色，留到发牌且命中奖 6 BB（1） | 末轮多发一张公牌，任一命中奖 8 BB，只计一次、只比一次 |

职业说明与消耗在 `shared\catalog.json`，选职与职业牌在 `public\career-ui.mjs`。`career-scene.mjs` 根据公开快照安排出招和结算，`career-art.mjs` 绘制角色与特效。`backend\career.py` 管赛程、选择与奖金，`career_events.py` 管投票、拍卖等事件，`career_skills.py` 管技能条件和执行。

### 场景与牌桌

首页第一幕是「西雅图雨夜咖啡馆」。当前 v08 保留 v07 的明亮城市灯光（窗灯比原画平均亮约 30%，带暖色像素光晕），闪烁节奏回到每扇窗约每秒一次可见变化（稳定微闪、慢速跳闪或短暂熄灭），11 盏塔顶红色航空警示灯各自按节奏闪烁。轮船速度减半，约 2 分钟（119 秒）从左侧玻璃外横穿三块玻璃后再循环。呼吸只抬起动物自身像素，窗框、阳台栏杆、立柱、窗台和花箱都会正确遮挡轮船与倒影。右下角可以暂停或进入「沉浸欣赏」，按 `Esc` 返回菜单；若按钮显示「播放动效」，点击即可开启。若刷新后恢复到原牌局，先离桌回首页。

入座后，点房间码旁的**「场景 ▾」**，可在「西雅图雨夜」「西雅图晴天」「拉斯维加斯赌场」「成都麻将馆」之间切换。[四景动态预览](art-previews/v21-backdrops/scenes.webp)。背景选择仅影响自己的画面，浏览器会记住选择。动效开关与首页共用，暂停动画不会暂停牌局计时。

换景时如果个别贴图重试后仍未加载，会先显示所选场景的静态图。重新选择同一场景即可重试动效，无需离桌。

两幅西雅图场景是同一家猫狗咖啡馆的昼夜两景：全景落地窗外是太空针塔、海湾和缓缓驶过的渡轮（雨夜有城市灯火、雨丝和玻璃水珠，晴天有雪山、海鸥和水面闪光）。窗前猫爬架上睡着橘猫和黑白长毛猫，绿色窗台软垫上睡着柴犬、Labradoodle 和窝里的约克夏。熟睡时身体随呼吸起伏；它们会轮流醒来：先迷糊睁眼，再抬头张望，然后橘猫和柴犬、Labradoodle 打哈欠，黑白猫舔爪，约克夏连叫几声，最后慢慢睡回去。赌场有巡场侍者、酒廊客人和老虎机玩家；麻将馆有出牌和喝茶的牌友、送茶人和庭院行人。背景人物和宠物不占牌桌座位。

`D` 表示当前庄家。点「聊天 · 动态」展开聊天，点「调额」展开加注滑杆、手动金额和预设。手机转回竖屏会显示旋转提示；联机牌局继续计时，转回横屏可继续操作。

点玩家、手牌、筹码或底池可放大查看，再点放大框或按 `Esc` 收起。筹码堆表示余额，桌面金色数字表示本轮下注，名牌和左下角的「投入」表示本手累计入池额。每次扣款时，实际扣除的金额会加粗浮现并淡出。结算时退回未跟注部分，下一手重新累计。

摊牌时组成赢家牌型的五张牌会亮起金边。多人分池或一人赢得多组牌型时，点「逐手看」可依次查看每一组。其他玩家都弃牌时不亮底牌。

<details>
<summary>旧版牌桌设计记录（v10–v13）</summary>

当前 v10：电脑上牌桌**铺满整个窗口**，房间信息、操作按钮和聊天都是浮在画面上的半透明面板；右上角 `⛶` 可进入浏览器全屏（或按 F11）。聊天默认收起，只留输入框，发出的话会以气泡冒在说话人的座位上，点「聊天记录」可展开历史与牌局动态。当前 v11 的角色是 8 位原创的「咖啡馆常客」，画风、光线与牌桌背景一致（暖色吊灯正面光 + 雨窗冷色轮廓光）：小雨（街头摄影师）、阿哲（咖啡师）、老海（退休渡轮船长）、林夏（夜班护士）、奥蒂斯（独立乐手）、玛格丽特（旧书店老板）、老K（雨夜牌客）、普丽娅（熬夜大学生）。在「捏脸工坊 → 角色」中选择；也可以选「像素自定义」继续自己捏。机器人默认使用这些角色。

当前 v12：牌桌上的角色不再都正对镜头，而是**朝向桌子中心、低头看自己的牌**——远端三位正面低头，两侧转成四分之三侧身，靠近你的两个角落是侧面；右侧的人用左侧姿势镜像。他们的手放在台面上，腰部被桌沿挡住。

当前 v13：牌桌按效果图统一了风格——粗描边、高饱和的「大像素」画风，一间藏在咖啡馆后面的砖墙小屋，吊灯光柱照在大号绿色牌桌上。坐在对面的是荷官（远端中间的座位空着时她站在那里），8 位常客坐在红色皮椅上朝向桌心；空座显示空椅子，少人时玩家会分散坐开。每人头顶浮着 `[名字] $筹码 [动作]` 标签，弃牌红、跟注蓝、加注橙、全下黄。桌面上有像素筹码堆和底池，你的底牌是大号像素扑克牌（J/Q/K 有原创人像）。左下角显示你的筹码和当前牌型（含同花/顺子听牌提示），右下角是红色弃牌、蓝色跟注、绿色加注（带滑杆）和黄色全下按钮，快捷键 `F`/`C`/`R`/`A`。界面文字统一使用开源像素字体 Fusion Pixel；首页菜单和捏脸工坊也换成了同一套字体、面板和按钮。
</details>

### 同一台电脑测试好友房

在 Chrome 创建好友房，点「邀请朋友 → 在新标签页加入」，或将邀请链接粘贴到新的普通标签页。也可以在新窗口打开同一个游戏地址，输入房间码。两个标签页分别入座，人数显示 `2/10` 后房主即可发牌。无需无痕窗口。刷新原标签页会回到原座位；关闭前请先离桌。

### 局域网邀请

房主和好友要连接**同一台服务器、同一端口**。`localhost` 和 `127.0.0.1` 指各自的设备，不能直接发给好友。房间码只在创建它的服务进程中有效。

在可信的家庭网络中，用 PowerShell 在项目根目录启动局域网服务。以下命令会监听所有 IPv4 网卡；已有本机服务占用端口时，请选一个空闲端口。重启会清空内存中的房间。

```powershell
$env:HOST = "0.0.0.0"
$env:PORT = "3100"
.\.venv\Scripts\python.exe -m backend
```

1. 用启动时显示的 `LAN` 地址打开游戏并创建好友房。也可以从 `localhost` 打开；检测到多个局域网地址时，请选择与好友同一网络的地址。
2. 点「邀请朋友」，把链接发给好友。浏览器不允许自动复制时，点选链接手动复制。也可以让好友先打开同一 `LAN` 地址，再输入六位房间码。职业局须在锁座前邀请。
3. 如果好友连首页也打不开，检查是否处于同一网络、路由器是否启用了客户端隔离，以及防火墙是否允许可信网络中的游戏连接。跨互联网邀请需另行部署到双方均可访问的服务器。本程序不会修改防火墙或路由。

<a id="code-map"></a>
## 代码导图 · Code map

**先跟一次加注。** 在 [table-controls.mjs](public/table-controls.mjs) 找到 `submitAction`，再读 [Room.apply_command](backend/game_room.py) 和 [PokerTable.act](backend/table.py)。本街已投入 20、加注到 80，实际只扣 60。服务端按座位调用 `view_for(pid)`，[applyTableState](public/client-state.mjs) 接收快照，[room-ui.mjs](public/room-ui.mjs) 显示余额、投入和高亮。

```mermaid
flowchart TD
  subgraph UI["浏览器 · Browser / public"]
    App["入口 · Entry<br/>app.mjs"]
    Controls["输入 · Controls<br/>table-controls.mjs · dialogs.mjs · editor-ui.mjs"]
    Views["牌桌与场景 · Views<br/>room-ui.mjs · room-scene.mjs · backdrops"]
    Client["连接与状态 · Connection and state<br/>client.mjs · client-state.mjs"]
    Controls --> App
    App --> Views
    App <--> Client
  end
  subgraph Python["Python 服务端 · Backend"]
    Server["HTTP / WebSocket<br/>server.py"]
    Rooms["会话与房间 · Registry<br/>rooms.py"]
    Room["单桌指令 · Room commands<br/>game_room.py"]
    Turns["轮次与超时 · Timers<br/>turns.py"]
    Bots["机器人与权益 · Bots and equity<br/>bots.py · strategy.py"]
    Table["牌局与座位 · PokerTable<br/>table.py · seats.py"]
    Poker["牌型与分池 · Hands and pots<br/>poker.py"]
    Career["职业 · Career<br/>career.py · career_events.py · career_skills.py"]
    Coach["教学 · Coaching<br/>coach.py · coach_advice.py"]
    Server <--> Rooms
    Rooms <--> Room
    Rooms --> Turns
    Turns <--> Bots
    Turns -->|act| Table
    Room -->|act| Table
    Table -->|view_for| Room
    Career -->|继承 / Extends| Table
    Coach -->|继承 / Extends| Table
    Table --> Poker
  end
  Client -->|操作 / Action| Server
  Server -->|可见状态 / Seat view| Client
  Data["共享定义 · Shared definitions<br/>shared/catalog.json"] -->|model.mjs| App
  Data -->|catalog.py| Career
```

**模块边界：** `rooms.py` 管会话与房间，`game_room.py` 校验本桌操作，`turns.py` 管计时。`table.py` 管下注，`poker.py` 的 `hand_score` 供牌局、机器人和教学共用；结算时才由 `evaluate_hand` 找出实际获胜的五张牌。`strategy.py` 只按公开行动和当前座位的手牌估算权益，不负责派彩。首页与牌桌共用 `unified-scene.mjs` 的动画时钟，具体背景在 `public\backdrops`。

**协作：** [AGENTS.md](AGENTS.md) 按任务列出入口、必须保持的约定和最小测试。[工程评审](docs/engineering-review.md#中文)记录可复现的问题、已采取的改动和单进程架构的边界。

## 开发命令

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests  # 牌局、机器人和真实 WebSocket 测试
```

只有开发工具、前端测试和素材脚本使用 Node.js 22+。需要自动重启时额外安装 `requirements-dev.txt`，重启会清空内存牌局。

```powershell
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
npm ci
npm run dev       # 监视 Python 文件变更
npm test          # 后端与前端单元测试
npm run test:e2e  # 使用真实浏览器测试玩家流程
```

修改 `public` 后刷新浏览器即可。修改 `backend` 或 `shared\catalog.json` 后须重启 Python，后者还要刷新浏览器。Playwright 会独占 `127.0.0.1:4319`，优先使用本机 Edge/Chrome；如果二者都没有，先运行 `npx playwright install chromium`。

只改一个模块时可缩小范围。示例：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_server.py
node --test .\tests\client-state.test.mjs
npm.cmd run test:e2e -- room.spec.mjs
```

**维护离线导图。** 在 `art-previews\code-map.html` 的 `map-data` 中编辑双语职责、流程和测试名称。文件新增、移动或函数行号变化后运行以下命令。工具只重写 `source-lines` 数据块，不改手写说明。

```powershell
node .\tools\code-map.mjs --write
node .\tools\code-map.mjs --check
```

Windows 下用 `.\tools\prepare-unified-scene.ps1` 从完整原画重新生成当前资源。所有图层统一在 1280×720 坐标内，复用绘图缓冲，不预加载整屏视频帧。当前底图与图片纹理约 6.75 MiB，复用缓冲约 5 MiB，合计约 11.7 MiB，不含浏览器、主画布、JS 对象及平台缓存。`node tools\inspect-scene.mjs` 会把呼吸变化像素、栏杆遮挡和窗灯闪烁的放大诊断图输出到 `art-previews\v08-bright-calm-lights\analysis`。旧的 `prepare-pet-assets.ps1` 是 v03 对照流程，不用于当前首页。

修改 `public\room-layout.mjs` 的 `TABLE` 后运行 `node tools\prepare-round-table.mjs` 生成圆桌。`pngjs` 只用于离线编码，随 `npm ci` 安装，不进入浏览器或 Python 服务。预览工具和 Playwright 共用 `tools\browser.mjs` 选择浏览器。`node tools\preview-table.mjs` 用固定牌面导出构图对照图；`node tools\capture-room.mjs` 连接已运行的服务，导出实机预览到 `art-previews\v17-low-table`。

职业原画在 `art-source\v22-careers`，正式换装来自 `v23-illusionist`（镜狐）、`v25-reader`（绯蝶）和 `v27-careers`（苔林魔女、莓果邮差）。仅重新制图时需要 Pillow 和 NumPy：运行 `python tools\prepare-career-cast.py`。标准图集每格 152×128，轻量版每格 76×64；列按 `public\career-art.mjs` 的 `CAST` 编号，四行依次是待机、出招、赢牌、输牌。绝活和大招共用出招姿态，动作幅度、持续时间和特效不同。

`python tools\prepare-casting.py --regulars` 用 `art-source\v29-regulars`、`v30-regulars` 和 `v31-rain` 生成四套试选图、正式雨夜角色图集 `regulars\reactions.png` 及半尺寸备用版。列按 `shared\catalog.json` 的 `CHARACTERS` 排列，三行依次为待机、赢牌、输牌。`avatar.character` 为列号加一，0 为自定义。`--v29` 仅重建八人存档的四套候选；不带参数仅重建 v28 职业试选图集。

旧图集由 `.\tools\prepare-characters.ps1`（v13）及 `node tools\prepare-seated-cast.mjs`（v16）重建。`--regulars` 从 v13 的 `characters.png` 和 `characters.json` 单独导出 `courts.png`，正式牌桌无需下载旧人物即可绘制 J/Q/K。

更换端口：

```powershell
$env:PORT = "3200"
.\.venv\Scripts\python.exe -m backend
```

## 图片、视频与动图素材位置

所有项目素材都保存在仓库内，以下路径相对于项目根目录：

| 目录 | 内容 |
|---|---|
| `art-source` | `v04-unified` 保存完整原画、全景动作版本和 `07-pets-removed.png` 无宠物底图；`v09-room` 保存牌桌原画；`v13-mockup-style` 保存当前牌桌原画、8 位常客的两姿势图、荷官与空椅、J/Q/K 人像和参考效果图（`v11`/`v12` 为上一版画风，保留对照）（上一版角色移到 `archive\v10-characters-retired`）；`concepts` 保存最早三张设计图，其他旧源图保留对照 |
| `public\assets\v06` | 当前底图、带动物遮罩的动作区、原画船与热气、月光区域、含栏杆的玻璃遮罩、整窗灯光与红色信号灯数据及场景坐标 |
| `public\assets\room` | 四幅牌桌背景 `seattle-rain.png`、`seattle-sun.png`、`las-vegas.png`、`chengdu.png`；咖啡馆昼夜宠物图集 `seattle-rain-pets.png`、`seattle-sun-pets.png`（每只 4 个姿态），共用的玻璃遮罩 `seattle-glass.png` 与渡轮 `seattle-ferry.png`，四景缩略图 `*-thumb.png`（320×135）；背景人物 `room-guests.png`，透明圆桌 `low-table.png` |
| `public\assets\characters` | 雨夜三态 `regulars\reactions.png` 与轻量版、扑克人像 `courts.png`、职业图集 `careers.png` 与轻量版；旧图保留作源素材 |
| `public\fonts` | 界面像素字体 Fusion Pixel（12px 简体中文，SIL OFL 1.1 开源授权；授权文本 `OFL-fusion-pixel.txt` 与 `LICENSES` 一起保留） |
| `art-previews` | 固定保留的效果截图与导出的动态预览，按版本分目录 |
| `test-results` | 自动化测试临时截图；后续测试会覆盖，重要预览另存到 `art-previews` |

运行中的动画由代码和图集组成，并不依赖整屏 GIF 或视频。原始大图不会在网页里加载。

运行 `node tools\capture-scene.mjs` 可导出无声的原生 720p WebM，时长自动等于一次完整航线再加 6 秒（当前约 125 秒），并保存左、中、右航段及桌面/手机截图到 `art-previews\v08-bright-calm-lights`。动态预览是 `scene-animation.webm`，中段实际网页截图是 `scene-desktop.png`。导出预览为 12 FPS，网页场景目标约 30 FPS；它不作为游戏运行素材加载。完整原画仍保留在 `art-previews\v04-unified\01-unified-master.png`，v05–v07 预览保留作对照。

## 数据保存范围

昵称、外观、三个造型、AI 难度、背景与动效偏好保存在此浏览器的 `localStorage`。座位身份保存在各标签页的 `sessionStorage`，刷新可重连。断线保留座位；主动离席会弃牌，当手派彩后释放座位。最后一位真人主动离开且无人保留离线座位时，立即关闭房间。同一轮更新保留调额输入，换房清空草稿和调额，不影响个人偏好。牌局、聊天和筹码保存在服务器内存，重启会重置。不要把自己的浏览器存储发给别人。

这是验证玩法与美术方向的 MVP，不包含账号系统、云存档、语音、公网匹配或付费内容。

## 想理解它是怎么做出来的

从 [开发导览](开发导览.md) 开始：实际技术栈、目录、状态机、联机消息、捏脸图层、规则测试，以及独立游戏的开发取舍。
