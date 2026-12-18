# 像素牌友会 · Pixel Poker Club

一个可在浏览器试玩的像素德州扑克 Demo。支持 2–10 人好友房、机器人练习、模块化捏脸、聊天表情和断线重连。仅使用虚拟筹码。

**协作入口：** [代码导图 · Code map](#code-map) · [开发导览](开发导览.md) · [职业局预览](art-previews/v20-careers/roster.png)

**交互版 · Interactive map：** [中文](art-previews/code-map.html#zh) · [English](art-previews/code-map.html#en)

请用浏览器打开本地 `art-previews\code-map.html`，可切换语言、追踪操作和搜索源码。GitHub 文件页只显示 HTML 源码。

Open `art-previews\code-map.html` locally in a browser to switch languages, trace actions and search the source. No server is needed.

## 开始玩

游戏服务只需要 Python 3.12 和 `aiohttp`，无需 Node.js。Windows 下在项目根目录打开 PowerShell，运行：

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m backend
```

打开 **http://localhost:3100**。首次安装后，只需运行最后一行。默认监听所有网卡；仅在本机玩时，可在启动前设置 `$env:HOST = "127.0.0.1"`。

`backend` 是独立的 Python 后端，负责发牌、结算、房间、计时和 WebSocket。机器人的打牌决策在 `backend\bots.py` 的 `choose_bot_action()`。`public` 是浏览器界面，`shared\catalog.json` 是双端读取的公开数据，不包含服务端代码。

- **一个人体验**：点「单人练习」，自动加入 4 位机器人。手机只支持横屏玩牌，竖屏点练习会等到横屏才开局。
- **坐满十人**：房主点击「10」，空座会补成机器人；本手中途入座的玩家下一手参与。
- **朋友一起玩**：创建好友房，发出邀请链接或六位房间码，2 人即可开局。
- **修改角色**：点「捏脸工坊」；可以保存三个本地造型。
- **操作**：按钮或快捷键 `F` 弃牌、`C` 过牌/跟注、`R` 按当前金额下注/加注、`A` 全下。
- **补充筹码**：筹码为零时，在两手之间免费补满。
- **声音**：牌桌右上角 `♪` 按钮开启，默认关闭。

### 职业娱乐局 · v20

点紫色「职业娱乐局」，选择职业后按「入座练习」或「创建好友房」。职业不改变捏脸外观。好友通过房间码加入，开局前点左侧职业牌换职业。发牌后锁定座位，断线可重连。

- **快速体验**：练习开场默认满灵感。选幻术师，跟到翻牌，首次轮到你时点职业牌，使用「镜中双生」。先选要锁住的底牌，再秘密保留两张候选之一。练习下拉框还能指定黑市拍卖、双城河流等首手事件。
- **正式对局**：好友局或练习的「正式节奏」从 2 灵感开始。每参与两手回 1，最多 4。每手一招，绝活花 2，隔一手再用；大招花 4，每场一次。第 4 手后选择进化，第 8 手后选加成，12 手后按剩余筹码减去累计买入排名。
- **酒馆事件**：每手骚动 +1；全下、河牌反加、三人以上摊牌额外 +1，单手最多 +2。满 4 后投票，连续两手不会重复触发。奖励从全场共享的有限酒馆金中支付。
- **看牌**：甲桌在绿绒布中央，双牌面的乙桌在上方，结算时随赢家一起展示。职业牌可打开招式和事件说明，选项按钮直接执行。绿色文字为私人信息，聊天的「动态」保留公共记录。

职业说明在 `shared\catalog.json`，选职与牌桌在 `public\career-ui.mjs`，规则与选择由 `backend\career.py` 和 `backend\career_skills.py` 管理。`art-previews\v20-careers` 中有实际界面截图。

### 自由技能 · v19

首页默认是「普通德扑」。切换到「自由技能」后再点「技能练习」或「创建娱乐房」。加入已有房间时跟随房主创建时的模式。角色技能与外观独立，不用换装。

每手重新获得 3 能量。轮到自己时点左上角「娱乐技能」，可用的招式会亮起。每招每手限一次，可组合 2 点技能和 1 点表演。选目标或牌面即发动，不重置 40 秒行动倒计时。暗加注、投保下注和被迫全下会直接结算行动，其他情况下仍需正常操作。

| 技能 | 能量 | 时机 | 效果 |
| --- | --- | --- | --- |
| 私家侦探 | 2 | 翻牌、转牌 | 私看一人的两张底牌花色，对方收到红字警告。 |
| 占卜师 | 3 | 翻牌、转牌 | 私看下一张公共牌，之后换牌不改变预言。 |
| 测谎专家 | 2 | 转牌、河牌 | 私下得到目标当前是否两对及以上的答案。 |
| 千面魔术师 | 3 | 转牌、河牌 | 暗加注总额最多为发动前底池，不可隐藏全下。面对暗注只能弃牌或盲跟，盲跟立即扣款，每人跟注后才揭晓金额。 |
| 虚张声势 | 2 | 翻牌后 | 公开一张底牌。无人摊牌获胜时，系统奖励有效底池的 25%。 |
| 戏精影帝 | 1 | 翻牌后 | 模仿查牌、占卜或老千换牌的广播与特效，无实际效果。 |
| 收税官 | 2 | 翻牌、转牌 | 自己行动完，本街只能过牌、跟注或弃牌。 |
| 保险经纪 | 3 | 全下或跟注全下前 | 投保与下注一起执行。摊牌未赢任何池，系统赔付有效投入的 35%。 |
| 赏金猎人 | 2 | 翻牌前、翻牌 | 标记一名对手。自己赢池且目标曾投入筹码，从其结算余额拿走最多 2 个大盲。 |
| 顺手牵羊 | 3 | 翻牌前 | 与未弃牌对手各随机交换一张底牌，其他人看不到新牌。 |
| 老千洗牌手 | 3 | 翻牌 | 明弃一张底牌，私下从牌堆顶摸一张。 |
| 赌命狂徒 | 2 | 翻牌前 | 未弃牌者额外投入 2 个大盲，不抵跟注。不足时全下，照常计算边池。 |

奖励和赔付均向下取整，退还未被跟注的筹码后再计算，不扣赢家奖金。点「聊天 · 动态」查看本桌广播和结算。桌上显示的暗注前余额和底池是快照，不是当前扣款数。

首页第一幕是「西雅图雨夜咖啡馆」。当前 v08 保留 v07 的明亮城市灯光（窗灯比原画平均亮约 30%，带暖色像素光晕），闪烁节奏回到每扇窗约每秒一次可见变化（稳定微闪、慢速跳闪或短暂熄灭），11 盏塔顶红色航空警示灯各自按节奏闪烁。轮船速度减半，约 2 分钟（119 秒）从左侧玻璃外横穿三块玻璃后再循环。呼吸只抬起动物自身像素，窗框、阳台栏杆、立柱、窗台和花箱都会正确遮挡轮船与倒影。右下角可以暂停或进入「沉浸欣赏」，按 `Esc` 返回菜单；若按钮显示「播放动效」，点击即可开启。若刷新后恢复到原牌局，先离桌回首页。

第二幕是「西雅图夜湾」。牌桌后方复用首页的窗灯、雨滴、月光和航行的邮轮，沿用首页的暂停设置。`D` 表示当前庄家。点「聊天 · 动态」展开聊天，点「调额」展开加注滑杆、手动金额和预设。手机转回竖屏会显示旋转提示；联机牌局继续计时，转回横屏可继续操作。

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

```mermaid
flowchart TD
  subgraph UI["浏览器 · Browser / public"]
    App["界面入口 · app.mjs"]
    Views["牌桌与场景 · Table and scenery<br/>room-ui.mjs · unified-scene.mjs"]
    Client["连接与状态 · Connection and state<br/>client.mjs · client-state.mjs"]
    App --> Views
    App <--> Client
  end
  subgraph Python["Python 服务端 · Backend"]
    Server["HTTP / WebSocket<br/>server.py"]
    Rooms["房间与计时 · Rooms and timers<br/>rooms.py"]
    Bots["机器人决策 · Bot decisions<br/>bots.py"]
    Table["牌局状态机 · PokerTable<br/>table.py"]
    Poker["牌型与分池 · Hands and pots<br/>poker.py"]
    Modes["自由技能与职业 · Party and career<br/>party.py · career.py"]
    Server <--> Rooms
    Rooms -->|调度 / Schedule| Bots
    Bots -->|决策 / Decision| Rooms
    Rooms -->|act| Table
    Table -->|view_for| Rooms
    Modes -->|继承 / Extend| Table
    Table --> Poker
  end
  Client -->|操作 / Action| Server
  Server -->|可见状态 / Seat view| Client
  Data["共享定义 · Shared definitions<br/>shared/catalog.json"] -->|model.mjs| App
  Data -->|catalog.py| Modes
```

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

网页静态文件修改后刷新浏览器即可。默认浏览器测试优先使用本机 Edge/Chrome；如果二者都没有，先运行 `npx playwright install chromium`。

Windows 下用 `.\tools\prepare-unified-scene.ps1` 从完整原画重新生成当前资源。所有图层统一在 1280×720 坐标内，复用绘图缓冲，不预加载整屏视频帧。当前底图与图片纹理约 6.75 MiB，复用缓冲约 5 MiB，合计约 11.7 MiB，不含浏览器、主画布、JS 对象及平台缓存。`node tools\inspect-scene.mjs` 会把呼吸变化像素、栏杆遮挡和窗灯闪烁的放大诊断图输出到 `art-previews\v08-bright-calm-lights\analysis`。旧的 `prepare-pet-assets.ps1` 是 v03 对照流程，不用于当前首页。

修改 `public\room-layout.mjs` 的 `TABLE` 后运行 `node tools\prepare-round-table.mjs` 生成圆桌。`node tools\prepare-seated-cast.mjs` 从 `art-source\v16-close-table` 生成入座图集。`node tools\preview-table.mjs` 用固定牌面导出构图对照图；`node tools\capture-room.mjs` 连接已运行的服务，导出实机预览到 `art-previews\v17-low-table`。

角色、荷官、空椅和扑克人像的原画都在 `art-source\v13-mockup-style`（纯色或透明背景，每张图并排画若干姿势）。修改后运行 `.\tools\prepare-characters.ps1`：按空隙自动切分姿势、抠掉背景、取众数色缩小，输出 `public\assets\characters\characters.png`（约 1760×491：正面姿势 + 荷官、四分之三侧身 + 空椅、J/Q/K）和坐标文件 `characters.json`；放大检查图在 `art-previews\v13-mockup-style\character-atlas-x2.png`。网页加载后还会把每个角色按座位大小再「像素化」一次，所以远近座位的像素颗粒一样粗。新增角色时，在脚本的 `$characters` 列表和 `public\model.mjs` 的 `CHARACTERS` 中按相同顺序各加一项，并同步更新 `shared\catalog.json` 的 `AVATAR_LIMITS.character`。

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
| `public\assets\room` | `low-table.png` 是横屏透明圆桌，旧背景 `tavern.png` 与旧桌图保留作对照 |
| `public\assets\characters` | 角色像素图集 `characters.png` 与坐标 `characters.json`（由 `prepare-characters.ps1` 生成） |
| `public\fonts` | 界面像素字体 Fusion Pixel（12px 简体中文，SIL OFL 1.1 开源授权；授权文本 `OFL-fusion-pixel.txt` 与 `LICENSES` 一起保留） |
| `art-previews` | 固定保留的效果截图与导出的动态预览，按版本分目录 |
| `test-results` | 自动化测试临时截图；后续测试会覆盖，重要预览另存到 `art-previews` |

运行中的动画由代码和图集组成，并不依赖整屏 GIF 或视频。原始大图不会在网页里加载。

运行 `node tools\capture-scene.mjs` 可导出无声的原生 720p WebM，时长自动等于一次完整航线再加 6 秒（当前约 125 秒），并保存左、中、右航段及桌面/手机截图到 `art-previews\v08-bright-calm-lights`。动态预览是 `scene-animation.webm`，中段实际网页截图是 `scene-desktop.png`。导出预览为 12 FPS，网页场景目标约 30 FPS；它不作为游戏运行素材加载。完整原画仍保留在 `art-previews\v04-unified\01-unified-master.png`，v05–v07 预览保留作对照。

## 数据保存范围

昵称、外观、三个造型保存在此浏览器的 localStorage。座位身份保存在各标签页的 sessionStorage，刷新可重连。牌局、聊天和筹码保存在服务器内存，服务器重启会重置。不要把自己的浏览器存储发给别人。

这是验证玩法与美术方向的 MVP，不包含账号系统、云存档、语音、公网匹配或付费内容。

## 想理解它是怎么做出来的

从 [开发导览](开发导览.md) 开始：实际技术栈、目录、状态机、联机消息、捏脸图层、规则测试，以及独立游戏的开发取舍。
