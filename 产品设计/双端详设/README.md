# 历史方案 · 双端页面与中英文索引

> **历史方案**　这份文档保留原桌面协作方案及当时的优先级。当前范围见 [Argo Super Agent 产品文档](../README.md)。

[返回产品设计](../历史方案/README.md) · [46 页协作评审稿](../../output/pdf/Argo-原生桌面助手评审稿.pdf) · [310 页线框图册](../../output/pdf/Argo-双端逐页线框图册.pdf) · [跨页状态](10-跨页状态与验收.md) · [中英文规范](../历史方案/14-中英文与界面文案.md)

**按场景找入口，按编号找细节。** 点击编号查看原生布局、键盘、状态与返回路径。每一行列出图册里的窗口或面板标题、一个示例状态和当时的主操作。图中同一页左侧为 macOS，右侧为 Windows。页码以整份文件为准，首页是第 1 页。右上角的语言按钮可以在简体中文和 English 间往返。

**English guide**　Open the [screen atlas](../../output/pdf/Argo-双端逐页线框图册.pdf#page=156) on page 156 or the [guided walkthrough](../../output/pdf/Argo-原生桌面助手评审稿.pdf#page=24) on page 24. Select a section, then a screen. Use the language switch to keep your place. Original messages, names, citations and drafts stay in their source language. The specifications are in Chinese.

## 推荐路线

| 评审问题 | 按顺序打开 | 观察重点 |
| --- | --- | --- |
| 一份要求能否直接分配 | [B02](03-消息.md#b02) → [M03](02-事项与任务.md#m03) → [M06](02-事项与任务.md#m06) → [B11](03-消息.md#b11) | 一次填入要求，默认一个任务。预览后再执行 |
| 怎样分别验收两份稿 | [M03](02-事项与任务.md#m03) → [M04](02-事项与任务.md#m04) → [M05](02-事项与任务.md#m05) → [M06](02-事项与任务.md#m06) → [A10](01-入口与全局导航.md#a10) → [B11](03-消息.md#b11) | 共用资料与各自任务。区分已交付、已验收和已完成 |
| 从同事或频道消息转入 | [B01](03-消息.md#b01) → [B03](03-消息.md#b03) → [B04](03-消息.md#b04) → [B05](03-消息.md#b05) → [B06](03-消息.md#b06) → [M03](02-事项与任务.md#m03) | 频道需企业开放。核对摘录与权限，不把新稿自动发回原聊天 |
| 给同事分配和跟进 | [M05](02-事项与任务.md#m05) → [M06](02-事项与任务.md#m06) → [R03](03a-消息卡片与任务处理.md#r03) → [B10](03-消息.md#b10) → [M09](02-事项与任务.md#m09) → [M10](02-事项与任务.md#m10) | 同事在自己的助手私信确认。聊天和评论不代替开始 |
| 从原话题找结果 | [B11](03-消息.md#b11) → [B07](03-消息.md#b07) → [B08](03-消息.md#b08) → [B09](03-消息.md#b09) → [R02](03a-消息卡片与任务处理.md#r02) | 同一任务的版本和原消息。扩大搜索仍限本空间 |
| 读过后还有什么待办 | [B12](03-消息.md#b12) → [B02](03-消息.md#b02) → [R01](03a-消息卡片与任务处理.md#r01) → [A09](01-入口与全局导航.md#a09) → [R05](03a-消息卡片与任务处理.md#r05) | 未读与待处理独立。同一决定仅处理一次 |
| 退回、修改与再验收 | [R05](03a-消息卡片与任务处理.md#r05) → [R06](03a-消息卡片与任务处理.md#r06) → [R07](03a-消息卡片与任务处理.md#r07) → [R08](03a-消息卡片与任务处理.md#r08) → [C09](04-会话与工作区.md#c09) → [B07](03-消息.md#b07) → [R11](03a-消息卡片与任务处理.md#r11) → [R12](03a-消息卡片与任务处理.md#r12) → [M15](02-事项与任务.md#m15) | 经办人确认后才续做。回传同一稿，核实会话再报告是否沿用 |
| 切换中英文 | [A01](01-入口与全局导航.md#a01) → [S11](08-个人设置与设备.md#s11) → [B05](03-消息.md#b05) → [M05](02-事项与任务.md#m05) → [R07](03a-消息卡片与任务处理.md#r07) → [R12](03a-消息卡片与任务处理.md#r12) → [F18](07-管理后台与审计.md#f18) | 原文、确认过的交付语言、版本和决定不变。待决确认退回核对 |
| 轻问转为事项 | [A08](01-入口与全局导航.md#a08) → [C02](04-会话与工作区.md#c02) → [C06](04-会话与工作区.md#c06) → [C03](04-会话与工作区.md#c03) → [C07](04-会话与工作区.md#c07) → [M03](02-事项与任务.md#m03) | 只有主动选择且允许共享的摘录进入草稿 |
| 断线或回执丢失 | [C10](04-会话与工作区.md#c10) → [R09](03a-消息卡片与任务处理.md#r09) → [R13](03a-消息卡片与任务处理.md#r13) → [F12](07-管理后台与审计.md#f12) → [F13](07-管理后台与审计.md#f13) | 查原请求。已有交付只修复回执。换会话必须明确确认 |
| 完成、归档与重新打开 | [M15](02-事项与任务.md#m15) → [M16](02-事项与任务.md#m16) → [R08](03a-消息卡片与任务处理.md#r08) → [M12](02-事项与任务.md#m12) | 取消归档只恢复可见性。按影响预览重开。签收记录仍归原稿 |
| 资料已失效 | [D09](05-资料库与版本.md#d09) → [M09](02-事项与任务.md#m09) → [M13](02-事项与任务.md#m13) → [M16](02-事项与任务.md#m16) → [R10](03a-消息卡片与任务处理.md#r10) → [R03](03a-消息卡片与任务处理.md#r03) | 核对受影响任务、替换来源和重新授权。已通过项按范围重开 |
| 交接与撤权 | [F03](07-管理后台与审计.md#f03) → [F05](07-管理后台与审计.md#f05) → [E07](06-成员与权限.md#e07) → [E08](06-成员与权限.md#e08) → [E12](06-成员与权限.md#e12) → [R04](03a-消息卡片与任务处理.md#r04) | 设备、员工和资料分别处理。交接不开放原来的私信 |

## 读懂编号和范围

- **143 个编号**覆盖页面、面板与关键步骤。P0 包含 A、B、M、R、C、D、E、F、S 共 121 项。H01–H10、L01–L06 为 P1 共 16 项。H11–H14、L07–L08 为 P2 共 6 项。首版隐藏后续入口。H、L 可从原有业务页或管理区进入。
- **消息与工作。** B 是消息页，R 是从卡片等入口打开的处理步骤。R01 从 Argo 助手页头打开。B、R、M 中同号任务有同样的状态和版本。D10 与 E10 共用一份申请，C11 与 R10 共用一次确认。
- **编号与实例。** M07 是页面，M-07 是一个示例事项，T-2 是其中一个任务。S02 是设置页，S-02 是会话短号。AT01–AT28 是[试点用例](../12-试点与场景验收.md)。各页示例可取自不同时间点，不以翻页次序代表完整状态变化。
- **双语与双端。** 先核对页面语言和对象，再分别看两种系统下的布局。遇到设备特有的措辞、快捷键或操作位置，以同号详设为准。PDF 的目录、前后页和语言切换可跳转，画面中的业务控件只演示布局。

<a id="groups"></a>

## 分组和图册页码

| 分组 | Section | 范围 | 中文 | English |
| --- | --- | --- | --- | --- |
| [A　入口与全局导航](#a) | Entry and navigation | A01–A15 | [2–17](../../output/pdf/Argo-双端逐页线框图册.pdf#page=2) | [157–172](../../output/pdf/Argo-双端逐页线框图册.pdf#page=157) |
| [B　消息](#b) | Messages | B01–B12 | [18–30](../../output/pdf/Argo-双端逐页线框图册.pdf#page=18) | [173–185](../../output/pdf/Argo-双端逐页线框图册.pdf#page=173) |
| [M　事项与任务](#m) | Work items and tasks | M01–M16 | [31–47](../../output/pdf/Argo-双端逐页线框图册.pdf#page=31) | [186–202](../../output/pdf/Argo-双端逐页线框图册.pdf#page=186) |
| [R　消息卡片与任务处理](#r) | Task cards and reviews | R01–R13 | [48–61](../../output/pdf/Argo-双端逐页线框图册.pdf#page=48) | [203–216](../../output/pdf/Argo-双端逐页线框图册.pdf#page=203) |
| [C　会话与工作区](#c) | Sessions and working context | C01–C12 | [62–74](../../output/pdf/Argo-双端逐页线框图册.pdf#page=62) | [217–229](../../output/pdf/Argo-双端逐页线框图册.pdf#page=217) |
| [D　资料库与版本](#d) | Library and versions | D01–D12 | [75–87](../../output/pdf/Argo-双端逐页线框图册.pdf#page=75) | [230–242](../../output/pdf/Argo-双端逐页线框图册.pdf#page=230) |
| [E　成员与权限](#e) | Members and permissions | E01–E12 | [88–100](../../output/pdf/Argo-双端逐页线框图册.pdf#page=88) | [243–255](../../output/pdf/Argo-双端逐页线框图册.pdf#page=243) |
| [F　管理后台与审计](#f) | Admin and audit log | F01–F18 | [101–119](../../output/pdf/Argo-双端逐页线框图册.pdf#page=101) | [256–274](../../output/pdf/Argo-双端逐页线框图册.pdf#page=256) |
| [S　个人设置与设备](#s) | Settings and devices | S01–S11 | [120–131](../../output/pdf/Argo-双端逐页线框图册.pdf#page=120) | [275–286](../../output/pdf/Argo-双端逐页线框图册.pdf#page=275) |
| [H　自动化与外部连接](#h) | Automation and connections | H01–H14 | [132–146](../../output/pdf/Argo-双端逐页线框图册.pdf#page=132) | [287–301](../../output/pdf/Argo-双端逐页线框图册.pdf#page=287) |
| [L　资料整理与受控交付](#l) | Files and controlled delivery | L01–L08 | [147–155](../../output/pdf/Argo-双端逐页线框图册.pdf#page=147) | [302–310](../../output/pdf/Argo-双端逐页线框图册.pdf#page=302) |

页码链接可在支持 PDF 定位的阅读器中直达。若阅读器从首页打开，请输入表中页码或使用图册内目录。\
Page numbers refer to the full PDF. If your reader opens at the beginning, enter the page number or use Contents.

<a id="a"></a>

## A　入口与全局导航 · Entry and navigation

从登录到快速面板，找回上次工作。　[查看分组详设](01-入口与全局导航.md#a01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [A01 企业登录与身份确认](01-入口与全局导航.md#a01) | P0 | [3](../../output/pdf/Argo-双端逐页线框图册.pdf#page=3) | 用企业账号登录 · 等待认证 → **取消登录** | [158](../../output/pdf/Argo-双端逐页线框图册.pdf#page=158) | Sign in to Argo · Waiting for sign-in → **Cancel sign-in** |
| [A02 企业首页与没有空间](01-入口与全局导航.md#a02) | P0 | [4](../../output/pdf/Argo-双端逐页线框图册.pdf#page=4) | 企业首页 · 尚未加入空间 → **查看邀请** | [159](../../output/pdf/Argo-双端逐页线框图册.pdf#page=159) | Organization home · No workspace yet → **View invitations** |
| [A03 企业邀请与接受](01-入口与全局导航.md#a03) | P0 | [5](../../output/pdf/Argo-双端逐页线框图册.pdf#page=5) | 邀请你加入青屿项目 · 待接受 → **接受邀请** | [160](../../output/pdf/Argo-双端逐页线框图册.pdf#page=160) | Join 青屿项目 · Invitation pending → **Accept invitation** |
| [A04 主动申请加入](01-入口与全局导航.md#a04) | P0 | [6](../../output/pdf/Argo-双端逐页线框图册.pdf#page=6) | 申请加入 · 填写用途 → **提交申请** | [161](../../output/pdf/Argo-双端逐页线框图册.pdf#page=161) | Request to join · Add a reason → **Submit request** |
| [A05 首次引导与示范](01-入口与全局导航.md#a05) | P0 | [7](../../output/pdf/Argo-双端逐页线框图册.pdf#page=7) | 第一次使用 Argo · 入门示范 → **试用示范** | [162](../../output/pdf/Argo-双端逐页线框图册.pdf#page=162) | Welcome to Argo · Try an example → **Try example** |
| [A06 切换企业与空间](01-入口与全局导航.md#a06) | P0 | [8](../../output/pdf/Argo-双端逐页线框图册.pdf#page=8) | 切换空间 · 当前企业 · 远帆科技 → **进入空间** | [163](../../output/pdf/Argo-双端逐页线框图册.pdf#page=163) | Switch workspace · 远帆科技 → **Open workspace** |
| [A07 菜单栏与托盘](01-入口与全局导航.md#a07) | P0 | [9](../../output/pdf/Argo-双端逐页线框图册.pdf#page=9) | Argo · 1 项工作待处理 → **打开消息** | [164](../../output/pdf/Argo-双端逐页线框图册.pdf#page=164) | Argo · 1 action needed → **Open messages** |
| [A08 快速面板与两种意图](01-入口与全局导航.md#a08) | P0 | [10](../../output/pdf/Argo-双端逐页线框图册.pdf#page=10) | 新建事项 · 青屿项目 → **查看草稿** | [165](../../output/pdf/Argo-双端逐页线框图册.pdf#page=165) | New work item · 青屿项目 → **View draft** |
| [A09 今天与个人待办](01-入口与全局导航.md#a09) | P0 | [11](../../output/pdf/Argo-双端逐页线框图册.pdf#page=11) | 今天 · 等我处理 1 → **比较并验收** | [166](../../output/pdf/Argo-双端逐页线框图册.pdf#page=166) | Today · 1 action needed → **Compare and review** |
| [A10 执行概览与排队](01-入口与全局导航.md#a10) | P0 | [12](../../output/pdf/Argo-双端逐页线框图册.pdf#page=12) | 执行概览 · 按事项分组 → **查看执行** | [167](../../output/pdf/Argo-双端逐页线框图册.pdf#page=167) | Runs · By work item → **View run** |
| [A11 搜索与快捷操作](01-入口与全局导航.md#a11) | P0 | [13](../../output/pdf/Argo-双端逐页线框图册.pdf#page=13) | 搜索与快捷操作 · 青屿项目 → **查看执行** | [168](../../output/pdf/Argo-双端逐页线框图册.pdf#page=168) | Search and actions · 青屿项目 → **View runs** |
| [A12 搜索结果与原位返回](01-入口与全局导航.md#a12) | P0 | [14](../../output/pdf/Argo-双端逐页线框图册.pdf#page=14) | 搜索结果 · 6 月 19 日 → **打开当前稿** | [169](../../output/pdf/Argo-双端逐页线框图册.pdf#page=169) | Search results · 6 月 19 日 → **Open current version** |
| [A13 主窗、检查器与对照窗口](01-入口与全局导航.md#a13) | P0 | [15](../../output/pdf/Argo-双端逐页线框图册.pdf#page=15) | 另窗查看 · 固定 v1 · 只读 → **去主窗口处理** | [170](../../output/pdf/Argo-双端逐页线框图册.pdf#page=170) | Separate window · v1 · Read-only → **Go to main window** |
| [A14 系统通知与深层链接](01-入口与全局导航.md#a14) | P0 | [16](../../output/pdf/Argo-双端逐页线框图册.pdf#page=16) | Argo 有一项工作待处理 · 身份待核对 → **返回工作台** | [171](../../output/pdf/Argo-双端逐页线框图册.pdf#page=171) | An item in Argo needs your attention · Verify identity → **Return to Argo** |
| [A15 离线、锁屏与离开工作台](01-入口与全局导航.md#a15) | P0 | [17](../../output/pdf/Argo-双端逐页线框图册.pdf#page=17) | 连接已断开 · 结果待核对 → **重新连接** | [172](../../output/pdf/Argo-双端逐页线框图册.pdf#page=172) | Connection lost · Outcome unknown → **Reconnect** |

<a id="b"></a>

## B　消息 · Messages

从助手私信发起工作，回到话题看进展。　[查看分组详设](03-消息.md#b01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [B01 消息主页与对话列表](03-消息.md#b01) | P0 | [19](../../output/pdf/Argo-双端逐页线框图册.pdf#page=19) | 消息 · 1 条未读 → **新私信** | [174](../../output/pdf/Argo-双端逐页线框图册.pdf#page=174) | Messages · 1 unread message → **New direct message** |
| [B02 Argo 助手私信](03-消息.md#b02) | P0 | [20](../../output/pdf/Argo-双端逐页线框图册.pdf#page=20) | Argo 助手 · 可用 → **查看草稿** | [175](../../output/pdf/Argo-双端逐页线框图册.pdf#page=175) | Argo Assistant · Available → **View draft** |
| [B03 同事私信与新对话](03-消息.md#b03) | P0 | [21](../../output/pdf/Argo-双端逐页线框图册.pdf#page=21) | 周宁 · 交付管理 → **发送** | [176](../../output/pdf/Argo-双端逐页线框图册.pdf#page=176) | 周宁 · 交付管理 → **Send** |
| [B04 频道与成员范围](03-消息.md#b04) | P0 | [22](../../output/pdf/Argo-双端逐页线框图册.pdf#page=22) | #项目交付 · 仅受邀 → **查看成员** | [177](../../output/pdf/Argo-双端逐页线框图册.pdf#page=177) | #项目交付 · Invite only → **View members** |
| [B05 输入、附件与发送](03-消息.md#b05) | P0 | [23](../../output/pdf/Argo-双端逐页线框图册.pdf#page=23) | 发给周宁 · 草稿 → **发送** | [178](../../output/pdf/Argo-双端逐页线框图册.pdf#page=178) | Message 周宁 · Draft → **Send** |
| [B06 回复、反应与转为事项](03-消息.md#b06) | P0 | [24](../../output/pdf/Argo-双端逐页线框图册.pdf#page=24) | 消息操作 · 已选择原文 → **转为事项** | [179](../../output/pdf/Argo-双端逐页线框图册.pdf#page=179) | Message actions · Selected text → **Create work item** |
| [B07 话题与原消息](03-消息.md#b07) | P0 | [25](../../output/pdf/Argo-双端逐页线框图册.pdf#page=25) | 话题 · 2 条回复 → **在话题中回复** | [180](../../output/pdf/Argo-双端逐页线框图册.pdf#page=180) | Thread · 2 replies → **Reply in thread** |
| [B08 搜索聊天记录](03-消息.md#b08) | P0 | [26](../../output/pdf/Argo-双端逐页线框图册.pdf#page=26) | 搜索聊天记录 · 1 条结果 → **搜索所有房间** | [181](../../output/pdf/Argo-双端逐页线框图册.pdf#page=181) | Find in chat · 1 match → **Search all chats** |
| [B09 聊天资料](03-消息.md#b09) | P0 | [27](../../output/pdf/Argo-双端逐页线框图册.pdf#page=27) | 资料 · 仅此对话 → **查看资料** | [182](../../output/pdf/Argo-双端逐页线框图册.pdf#page=182) | Details · This chat → **View file** |
| [B10 任务侧栏](03-消息.md#b10) | P0 | [28](../../output/pdf/Argo-双端逐页线框图册.pdf#page=28) | 任务侧栏 · 仅此对话 → **查看任务** | [183](../../output/pdf/Argo-双端逐页线框图册.pdf#page=183) | Task panel · This chat only → **View task** |
| [B11 分配卡与交付回流](03-消息.md#b11) | P0 | [29](../../output/pdf/Argo-双端逐页线框图册.pdf#page=29) | 任务进展 · 已验收 1/2 → **查看交付** | [184](../../output/pdf/Argo-双端逐页线框图册.pdf#page=184) | Task updates · 1 of 2 tasks approved → **View deliverable** |
| [B12 未读、提醒与返回](03-消息.md#b12) | P0 | [30](../../output/pdf/Argo-双端逐页线框图册.pdf#page=30) | 未读与提醒 · 1 项待处理 → **标为已读** | [185](../../output/pdf/Argo-双端逐页线框图册.pdf#page=185) | Unread and notifications · 1 action needed → **Mark as read** |

<a id="m"></a>

## M　事项与任务 · Work items and tasks

一件事先用一个任务，需要时再拆分。　[查看分组详设](02-事项与任务.md#m01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [M01 事项列表](02-事项与任务.md#m01) | P0 | [32](../../output/pdf/Argo-双端逐页线框图册.pdf#page=32) | 事项 · 我参与的 → **打开概览** | [187](../../output/pdf/Argo-双端逐页线框图册.pdf#page=187) | Work items · My work items → **Open overview** |
| [M02 筛选与私有视角](02-事项与任务.md#m02) | P0 | [33](../../output/pdf/Argo-双端逐页线框图册.pdf#page=33) | 保存视角 · 仅自己 → **保存视角** | [188](../../output/pdf/Argo-双端逐页线框图册.pdf#page=188) | Save view · Only me → **Save view** |
| [M03 新建事项与草稿](02-事项与任务.md#m03) | P0 | [34](../../output/pdf/Argo-双端逐页线框图册.pdf#page=34) | 新建事项 · 仅本人可见的草稿 → **预览分配** | [189](../../output/pdf/Argo-双端逐页线框图册.pdf#page=189) | New work item · Private draft → **Preview assignment** |
| [M04 拆分任务与编辑清单](02-事项与任务.md#m04) | P0 | [35](../../output/pdf/Argo-双端逐页线框图册.pdf#page=35) | 任务清单 · 可同时起草 → **预览分配** | [190](../../output/pdf/Argo-双端逐页线框图册.pdf#page=190) | Tasks · Can run together → **Preview assignments** |
| [M05 分工检查器与选人](02-事项与任务.md#m05) | P0 | [36](../../output/pdf/Argo-双端逐页线框图册.pdf#page=36) | 客户说明 · 分工 · 需异人验收 → **完成编辑** | [191](../../output/pdf/Argo-双端逐页线框图册.pdf#page=191) | Assign 客户说明 · Separate reviewer → **Done** |
| [M06 分配预览与确认](02-事项与任务.md#m06) | P0 | [37](../../output/pdf/Argo-双端逐页线框图册.pdf#page=37) | 确认分配 · 仅参与人可见 → **确认分配** | [192](../../output/pdf/Argo-双端逐页线框图册.pdf#page=192) | Confirm assignment · Participants only → **Confirm assignment** |
| [M07 事项概览](02-事项与任务.md#m07) | P0 | [38](../../output/pdf/Argo-双端逐页线框图册.pdf#page=38) | 青屿项目延期说明 · 已验收 1/2 → **查看 T-2** | [193](../../output/pdf/Argo-双端逐页线框图册.pdf#page=193) | 青屿项目延期说明 · 1 of 2 tasks approved → **View T-2** |
| [M08 任务列表与看板](02-事项与任务.md#m08) | P0 | [39](../../output/pdf/Argo-双端逐页线框图册.pdf#page=39) | 任务看板 · 按状态 → **查看 T-2** | [194](../../output/pdf/Argo-双端逐页线框图册.pdf#page=194) | Task board · By status → **View T-2** |
| [M09 任务检查器](02-事项与任务.md#m09) | P0 | [40](../../output/pdf/Argo-双端逐页线框图册.pdf#page=40) | T-2 客户说明 · 待验收 → **查看交付** | [195](../../output/pdf/Argo-双端逐页线框图册.pdf#page=195) | T-2 客户说明 · In review → **View deliverable** |
| [M10 评论与讨论检索](02-事项与任务.md#m10) | P0 | [41](../../output/pdf/Argo-双端逐页线框图册.pdf#page=41) | 讨论与评论 · 定位一条讨论 → **添加评论** | [196](../../output/pdf/Argo-双端逐页线框图册.pdf#page=196) | Comments · 1 match → **Add comment** |
| [M11 交付清单](02-事项与任务.md#m11) | P0 | [42](../../output/pdf/Argo-双端逐页线框图册.pdf#page=42) | 事项交付 · 共两项 → **比较版本** | [197](../../output/pdf/Argo-双端逐页线框图册.pdf#page=197) | Deliverables · 2 tasks → **Compare versions** |
| [M12 动态与历史](02-事项与任务.md#m12) | P0 | [43](../../output/pdf/Argo-双端逐页线框图册.pdf#page=43) | 事项动态 · 仅看 T-2 → **查看签收** | [198](../../output/pdf/Argo-双端逐页线框图册.pdf#page=198) | Activity · T-2 only → **View decision** |
| [M13 调整分工与交接](02-事项与任务.md#m13) | P0 | [44](../../output/pdf/Argo-双端逐页线框图册.pdf#page=44) | 交接分工 · 交接预览 → **发起交接** | [199](../../output/pdf/Argo-双端逐页线框图册.pdf#page=199) | Hand over ownership · Preview → **Request handover** |
| [M14 追加与取消](02-事项与任务.md#m14) | P0 | [45](../../output/pdf/Argo-双端逐页线框图册.pdf#page=45) | 取消任务 · 核对影响 → **取消 T-2** | [200](../../output/pdf/Argo-双端逐页线框图册.pdf#page=200) | Cancel task · Check impact → **Cancel T-2** |
| [M15 完成与归档](02-事项与任务.md#m15) | P0 | [46](../../output/pdf/Argo-双端逐页线框图册.pdf#page=46) | 完成事项 · 已验收 2/2 → **完成事项** | [201](../../output/pdf/Argo-双端逐页线框图册.pdf#page=201) | Complete work item · 2 of 2 tasks approved → **Complete work item** |
| [M16 取消归档与重开](02-事项与任务.md#m16) | P0 | [47](../../output/pdf/Argo-双端逐页线框图册.pdf#page=47) | 重新打开 T-2 · 已取消归档 → **确认重开 T-2** | [202](../../output/pdf/Argo-双端逐页线框图册.pdf#page=202) | Reopen T-2 · Unarchived → **Reopen T-2** |

<a id="r"></a>

## R　消息卡片与任务处理 · Task cards and reviews

核对来源、退回这一稿、查看修订与再次验收。　[查看分组详设](03a-消息卡片与任务处理.md#r01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [R01 助手私信中的收件箱](03a-消息卡片与任务处理.md#r01) | P0 | [49](../../output/pdf/Argo-双端逐页线框图册.pdf#page=49) | 收件箱 · 待处理 1 → **打开待办** | [204](../../output/pdf/Argo-双端逐页线框图册.pdf#page=204) | Inbox · 1 action needed → **Open request** |
| [R02 原消息与任务回执](03a-消息卡片与任务处理.md#r02) | P0 | [50](../../output/pdf/Argo-双端逐页线框图册.pdf#page=50) | 原消息与任务回执 · 两项已回收 → **查看当前稿** | [205](../../output/pdf/Argo-双端逐页线框图册.pdf#page=205) | Original message and task receipts · 2 results received → **View current version** |
| [R03 接受或退回分工](03a-消息卡片与任务处理.md#r03) | P0 | [51](../../output/pdf/Argo-双端逐页线框图册.pdf#page=51) | 请确认分工 · 等待本人授权 → **确认开始** | [206](../../output/pdf/Argo-双端逐页线框图册.pdf#page=206) | Your assignment · Waiting for you → **Confirm and start** |
| [R04 交接与授权待办](03a-消息卡片与任务处理.md#r04) | P0 | [52](../../output/pdf/Argo-双端逐页线框图册.pdf#page=52) | 交接待办 · 待接手 → **查看交接** | [207](../../output/pdf/Argo-双端逐页线框图册.pdf#page=207) | Handover request · Pending acceptance → **Review handover** |
| [R05 验收阅读页](03a-消息卡片与任务处理.md#r05) | P0 | [53](../../output/pdf/Argo-双端逐页线框图册.pdf#page=53) | 验收 T-2 v1 · 待验收 → **查看依据** | [208](../../output/pdf/Argo-双端逐页线框图册.pdf#page=208) | Review T-2 v1 · In review → **View sources** |
| [R06 依据核对](03a-消息卡片与任务处理.md#r06) | P0 | [54](../../output/pdf/Argo-双端逐页线框图册.pdf#page=54) | 核对验收依据 · 待手动确认 → **确认已对照** | [209](../../output/pdf/Argo-双端逐页线框图册.pdf#page=209) | Review sources · Check required → **Confirm comparison** |
| [R07 选区与要求修改](03a-消息卡片与任务处理.md#r07) | P0 | [55](../../output/pdf/Argo-双端逐页线框图册.pdf#page=55) | 要求修改 · 退回 v1 → **退回 T-2 v1 给林澄** | [210](../../output/pdf/Argo-双端逐页线框图册.pdf#page=210) | Request changes · Return v1 → **Return T-2 v1 to 林澄** |
| [R08 经办人确认修改](03a-消息卡片与任务处理.md#r08) | P0 | [56](../../output/pdf/Argo-双端逐页线框图册.pdf#page=56) | 确认修改 · 原任务 T-2 → **提交修改** | [211](../../output/pdf/Argo-双端逐页线框图册.pdf#page=211) | Confirm changes · Original task T-2 → **Submit changes** |
| [R09 核对状态与原会话重试](03a-消息卡片与任务处理.md#r09) | P0 | [57](../../output/pdf/Argo-双端逐页线框图册.pdf#page=57) | 核对上次提交 · 受阻 → **核对状态** | [212](../../output/pdf/Argo-双端逐页线框图册.pdf#page=212) | Check last submission · Blocked → **Check status** |
| [R10 新建会话继续](03a-消息卡片与任务处理.md#r10) | P0 | [58](../../output/pdf/Argo-双端逐页线框图册.pdf#page=58) | 新建会话继续 · 原执行已结清 → **使用新会话** | [213](../../output/pdf/Argo-双端逐页线框图册.pdf#page=213) | Continue in a new session · Previous run resolved → **Use new session** |
| [R11 比较版本与再次核对](03a-消息卡片与任务处理.md#r11) | P0 | [59](../../output/pdf/Argo-双端逐页线框图册.pdf#page=59) | 比较交付版本 · v2 待验收 → **对照 T-1** | [214](../../output/pdf/Argo-双端逐页线框图册.pdf#page=214) | Compare versions · v2 in review → **Check T-1** |
| [R12 验收通过与签收记录](03a-消息卡片与任务处理.md#r12) | P0 | [60](../../output/pdf/Argo-双端逐页线框图册.pdf#page=60) | 确认验收 · 客户说明 v2 → **确认验收 T-2 v2** | [215](../../output/pdf/Argo-双端逐页线框图册.pdf#page=215) | Confirm approval · 客户说明 v2 → **Approve T-2 v2** |
| [R13 过期决定与回执修复](03a-消息卡片与任务处理.md#r13) | P0 | [61](../../output/pdf/Argo-双端逐页线框图册.pdf#page=61) | 决定已更新 · 另一端已处理 → **查看最新决定** | [216](../../output/pdf/Argo-双端逐页线框图册.pdf#page=216) | Decision updated · Already reviewed → **View latest decision** |

<a id="c"></a>

## C　会话与工作区 · Sessions and working context

区分个人问答和执行记录，确认会话是否沿用。　[查看分组详设](04-会话与工作区.md#c01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [C01 会话列表](04-会话与工作区.md#c01) | P0 | [63](../../output/pdf/Argo-双端逐页线框图册.pdf#page=63) | 会话 · 本人可访问 → **打开会话** | [218](../../output/pdf/Argo-双端逐页线框图册.pdf#page=218) | Sessions · Available to me → **Open session** |
| [C02 新会话与个人输入](04-会话与工作区.md#c02) | P0 | [64](../../output/pdf/Argo-双端逐页线框图册.pdf#page=64) | 新会话 · 仅本人可见 → **发送** | [219](../../output/pdf/Argo-双端逐页线框图册.pdf#page=219) | New session · Only me → **Send** |
| [C03 个人问答与回答操作](04-会话与工作区.md#c03) | P0 | [65](../../output/pdf/Argo-双端逐页线框图册.pdf#page=65) | 交付日期核对 · 回答已送达 → **转为事项** | [220](../../output/pdf/Argo-双端逐页线框图册.pdf#page=220) | 交付日期核对 · Reply received → **Create work item** |
| [C04 会话搜索与轮次定位](04-会话与工作区.md#c04) | P0 | [66](../../output/pdf/Argo-双端逐页线框图册.pdf#page=66) | 在会话内查找 · 交付 · 2 处 → **回到最新** | [221](../../output/pdf/Argo-双端逐页线框图册.pdf#page=221) | Find in session · 交付 · 2 matches → **Jump to latest** |
| [C05 工作区资料检查器](04-会话与工作区.md#c05) | P0 | [67](../../output/pdf/Argo-双端逐页线框图册.pdf#page=67) | 工作区 · 第 2 次执行 → **查看处理范围** | [222](../../output/pdf/Argo-双端逐页线框图册.pdf#page=222) | Working context · Run 2 → **View processing scope** |
| [C06 处理范围与发送确认](04-会话与工作区.md#c06) | P0 | [68](../../output/pdf/Argo-双端逐页线框图册.pdf#page=68) | 将发送到哪里 · 首次确认 → **确认发送** | [223](../../output/pdf/Argo-双端逐页线框图册.pdf#page=223) | What will be sent · First confirmation → **Confirm and send** |
| [C07 转为事项](04-会话与工作区.md#c07) | P0 | [69](../../output/pdf/Argo-双端逐页线框图册.pdf#page=69) | 转为事项 · 摘录预览 → **查看草稿** | [224](../../output/pdf/Argo-双端逐页线框图册.pdf#page=224) | Create work item · Preview excerpt → **View draft** |
| [C08 任务执行记录](04-会话与工作区.md#c08) | P0 | [70](../../output/pdf/Argo-双端逐页线框图册.pdf#page=70) | 任务执行记录 · S-02 · 只读 → **返回 T-2** | [225](../../output/pdf/Argo-双端逐页线框图册.pdf#page=225) | Task run history · S-02 · Read-only → **Back to T-2** |
| [C09 会话信息与执行核对](04-会话与工作区.md#c09) | P0 | [71](../../output/pdf/Argo-双端逐页线框图册.pdf#page=71) | 会话信息 · 沿用已核实 → **查看执行记录** | [226](../../output/pdf/Argo-双端逐页线框图册.pdf#page=226) | Session details · Reuse verified → **View run history** |
| [C10 停止与断线恢复](04-会话与工作区.md#c10) | P0 | [72](../../output/pdf/Argo-双端逐页线框图册.pdf#page=72) | 正在确认停止 · 等待结果 → **核对状态** | [227](../../output/pdf/Argo-双端逐页线框图册.pdf#page=227) | Confirming stop · Waiting for result → **Check status** |
| [C11 新建会话继续](04-会话与工作区.md#c11) | P0 | [73](../../output/pdf/Argo-双端逐页线框图册.pdf#page=73) | 保留 T-2，新建会话继续 · 已重新选材 → **使用新会话** | [228](../../output/pdf/Argo-双端逐页线框图册.pdf#page=228) | Keep T-2 and use a new session · Files reselected → **Use new session** |
| [C12 会话归档与恢复](04-会话与工作区.md#c12) | P0 | [74](../../output/pdf/Argo-双端逐页线框图册.pdf#page=74) | 已归档会话 · 个人整理 → **取消归档** | [229](../../output/pdf/Argo-双端逐页线框图册.pdf#page=229) | Archived sessions · Personal view → **Unarchive** |

<a id="d"></a>

## D　资料库与版本 · Library and versions

从单个文件导入，回查引用当时的版本。　[查看分组详设](05-资料库与版本.md#d01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [D01 资料库首页](05-资料库与版本.md#d01) | P0 | [76](../../output/pdf/Argo-双端逐页线框图册.pdf#page=76) | 资料库 · 青屿项目 → **导入单个文件** | [231](../../output/pdf/Argo-双端逐页线框图册.pdf#page=231) | Library · 青屿项目 → **Import a file** |
| [D02 检索与筛选](05-资料库与版本.md#d02) | P0 | [77](../../output/pdf/Argo-双端逐页线框图册.pdf#page=77) | 检索与筛选 · 双方书面确认 → **查看命中** | [232](../../output/pdf/Argo-双端逐页线框图册.pdf#page=232) | Search and filters · 双方书面确认 → **View match** |
| [D03 选择项目资料](05-资料库与版本.md#d03) | P0 | [78](../../output/pdf/Argo-双端逐页线框图册.pdf#page=78) | 选择项目资料 · 已选 2 份 → **确认选择** | [233](../../output/pdf/Argo-双端逐页线框图册.pdf#page=233) | Choose project files · 2 selected → **Confirm selection** |
| [D04 本机选取与预览](05-资料库与版本.md#d04) | P0 | [79](../../output/pdf/Argo-双端逐页线框图册.pdf#page=79) | 本机预览 · 尚未上传 → **下一步** | [234](../../output/pdf/Argo-双端逐页线框图册.pdf#page=234) | Local preview · Not uploaded → **Next** |
| [D05 确认导入](05-资料库与版本.md#d05) | P0 | [80](../../output/pdf/Argo-双端逐页线框图册.pdf#page=80) | 确认导入 · 只读快照 → **确认导入** | [235](../../output/pdf/Argo-双端逐页线框图册.pdf#page=235) | Confirm import · Read-only snapshot → **Import file** |
| [D06 上传与正文提取](05-资料库与版本.md#d06) | P0 | [81](../../output/pdf/Argo-双端逐页线框图册.pdf#page=81) | 准备文件 · 需要核对 → **检查提取结果** | [236](../../output/pdf/Argo-双端逐页线框图册.pdf#page=236) | Preparing file · Check required → **Review extracted text** |
| [D07 资料详情与使用记录](05-资料库与版本.md#d07) | P0 | [82](../../output/pdf/Argo-双端逐页线框图册.pdf#page=82) | 排期表 · v5 可使用 → **查看版本** | [237](../../output/pdf/Argo-双端逐页线框图册.pdf#page=237) | 排期表 · v5 available → **View versions** |
| [D08 引用定位与来源核对](05-资料库与版本.md#d08) | P0 | [83](../../output/pdf/Argo-双端逐页线框图册.pdf#page=83) | 查看引用 · 定位原文 → **返回原句** | [238](../../output/pdf/Argo-双端逐页线框图册.pdf#page=238) | View source · Original passage → **Back to sentence** |
| [D09 版本历史与更新冲突](05-资料库与版本.md#d09) | P0 | [84](../../output/pdf/Argo-双端逐页线框图册.pdf#page=84) | 资料有新版 · 需要选择 → **核对变化** | [239](../../output/pdf/Argo-双端逐页线框图册.pdf#page=239) | New file version · Choose a version → **Review changes** |
| [D10 访问申请与授权管理](05-资料库与版本.md#d10) | P0 | [85](../../output/pdf/Argo-双端逐页线框图册.pdf#page=85) | 申请资料访问 · 只申请必要权限 → **申请权限** | [240](../../output/pdf/Argo-双端逐页线框图册.pdf#page=240) | Request file access · Minimum access → **Request access** |
| [D11 交付清单与历史追溯](05-资料库与版本.md#d11) | P0 | [86](../../output/pdf/Argo-双端逐页线框图册.pdf#page=86) | 交付清单 · 按任务汇总 → **查看历史** | [241](../../output/pdf/Argo-双端逐页线框图册.pdf#page=241) | Deliverables · By task → **View history** |
| [D12 对比交付与关联依据](05-资料库与版本.md#d12) | P0 | [87](../../output/pdf/Argo-双端逐页线框图册.pdf#page=87) | 交付对比 · v1 → v2 → **前往验收** | [242](../../output/pdf/Argo-双端逐页线框图册.pdf#page=242) | Compare deliverables · v1 → v2 → **Go to review** |

<a id="e"></a>

## E　成员与权限 · Members and permissions

分配职责、核对资格，申请或撤销访问。　[查看分组详设](06-成员与权限.md#e01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [E01 成员列表](06-成员与权限.md#e01) | P0 | [89](../../output/pdf/Argo-双端逐页线框图册.pdf#page=89) | 成员 · 已加入 8 人 → **添加成员** | [244](../../output/pdf/Argo-双端逐页线框图册.pdf#page=244) | Members · 8 members → **Add members** |
| [E02 成员详情](06-成员与权限.md#e02) | P0 | [90](../../output/pdf/Argo-双端逐页线框图册.pdf#page=90) | 周宁 · 空间成员 → **查看角色** | [245](../../output/pdf/Argo-双端逐页线框图册.pdf#page=245) | 周宁 · Workspace member → **View role** |
| [E03 添加成员](06-成员与权限.md#e03) | P0 | [91](../../output/pdf/Argo-双端逐页线框图册.pdf#page=91) | 添加成员 · 已选 2 人 → **核对邀请** | [246](../../output/pdf/Argo-双端逐页线框图册.pdf#page=246) | Add members · 2 selected → **Review invitations** |
| [E04 邀请复核与撤回](06-成员与权限.md#e04) | P0 | [92](../../output/pdf/Argo-双端逐页线框图册.pdf#page=92) | 撤回邀请 · 尚未接受 → **撤回邀请** | [247](../../output/pdf/Argo-双端逐页线框图册.pdf#page=247) | Withdraw invitation · Not accepted → **Withdraw invitation** |
| [E05 加入申请审批](06-成员与权限.md#e05) | P0 | [93](../../output/pdf/Argo-双端逐页线框图册.pdf#page=93) | 加入申请 · 待审批 → **批准加入** | [248](../../output/pdf/Argo-双端逐页线框图册.pdf#page=248) | Workspace access request · Pending approval → **Approve request** |
| [E06 更改角色与移除](06-成员与权限.md#e06) | P0 | [94](../../output/pdf/Argo-双端逐页线框图册.pdf#page=94) | 调整空间角色 · 需要先交接 → **查看交接清单** | [249](../../output/pdf/Argo-双端逐页线框图册.pdf#page=249) | Change workspace role · Handover required → **View handovers** |
| [E07 交接清单](06-成员与权限.md#e07) | P0 | [95](../../output/pdf/Argo-双端逐页线框图册.pdf#page=95) | 待交接清单 · 按职责分组 → **指定接手人** | [250](../../output/pdf/Argo-双端逐页线框图册.pdf#page=250) | Handover checklist · By responsibility → **Choose replacement** |
| [E08 更换负责人和分工](06-成员与权限.md#e08) | P0 | [96](../../output/pdf/Argo-双端逐页线框图册.pdf#page=96) | 更换验收人 · T-2 客户说明 → **确认更换** | [251](../../output/pdf/Argo-双端逐页线框图册.pdf#page=251) | Change reviewer · T-2 客户说明 → **Confirm change** |
| [E09 事项可见范围](06-成员与权限.md#e09) | P0 | [97](../../output/pdf/Argo-双端逐页线框图册.pdf#page=97) | 事项可见范围 · 仅参与人 → **预览变化** | [252](../../output/pdf/Argo-双端逐页线框图册.pdf#page=252) | Work item visibility · Participants only → **Preview changes** |
| [E10 申请资料权限](06-成员与权限.md#e10) | P0 | [98](../../output/pdf/Argo-双端逐页线框图册.pdf#page=98) | 申请资料权限 · 合同节选 v3 → **提交申请** | [253](../../output/pdf/Argo-双端逐页线框图册.pdf#page=253) | Request file permissions · 合同节选 v3 → **Submit request** |
| [E11 资料授权审批](06-成员与权限.md#e11) | P0 | [99](../../output/pdf/Argo-双端逐页线框图册.pdf#page=99) | 审批资料访问 · 仅限 v3 → **同意查看** | [254](../../output/pdf/Argo-双端逐页线框图册.pdf#page=254) | Review file access · v3 only → **Allow viewing** |
| [E12 撤销资料授权与移交](06-成员与权限.md#e12) | P0 | [100](../../output/pdf/Argo-双端逐页线框图册.pdf#page=100) | 撤销资料授权 · 核对影响 → **确认撤销** | [255](../../output/pdf/Argo-双端逐页线框图册.pdf#page=255) | Revoke file access · Check impact → **Confirm revocation** |

<a id="f"></a>

## F　管理后台与审计 · Admin and audit log

查看开通条件、运行状态、预算和决定记录。　[查看分组详设](07-管理后台与审计.md#f01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [F01 管理概览](07-管理后台与审计.md#f01) | P0 | [102](../../output/pdf/Argo-双端逐页线框图册.pdf#page=102) | 管理概览 · 远帆科技 → **查看运行告警** | [257](../../output/pdf/Argo-双端逐页线框图册.pdf#page=257) | Admin overview · 远帆科技 → **View alert** |
| [F02 成员与设备](07-管理后台与审计.md#f02) | P0 | [103](../../output/pdf/Argo-双端逐页线框图册.pdf#page=103) | 成员与设备 · 企业管理员 → **查看成员** | [258](../../output/pdf/Argo-双端逐页线框图册.pdf#page=258) | People and devices · Organization admin → **View member** |
| [F03 企业角色与停启用](07-管理后台与审计.md#f03) | P0 | [104](../../output/pdf/Argo-双端逐页线框图册.pdf#page=104) | 紧急停用成员 · 核对影响 → **确认停用** | [259](../../output/pdf/Argo-双端逐页线框图册.pdf#page=259) | Deactivate member · Check impact → **Confirm deactivation** |
| [F04 设备详情与撤销](07-管理后台与审计.md#f04) | P0 | [105](../../output/pdf/Argo-双端逐页线框图册.pdf#page=105) | 撤销单台设备 · 仅此设备 → **撤销访问** | [260](../../output/pdf/Argo-双端逐页线框图册.pdf#page=260) | Revoke device access · This device only → **Revoke access** |
| [F05 撤权进度](07-管理后台与审计.md#f05) | P0 | [106](../../output/pdf/Argo-双端逐页线框图册.pdf#page=106) | 撤权进度 · 部分待核对 → **刷新进度** | [261](../../output/pdf/Argo-双端逐页线框图册.pdf#page=261) | Revocation progress · Partially verified → **Refresh progress** |
| [F06 项目空间](07-管理后台与审计.md#f06) | P0 | [107](../../output/pdf/Argo-双端逐页线框图册.pdf#page=107) | 项目空间 · 组织范围 → **新建空间** | [262](../../output/pdf/Argo-双端逐页线框图册.pdf#page=262) | Workspaces · Organization-wide → **New workspace** |
| [F07 新建空间与指定管理员](07-管理后台与审计.md#f07) | P0 | [108](../../output/pdf/Argo-双端逐页线框图册.pdf#page=108) | 新建项目空间 · 尚未开通 → **核对创建** | [263](../../output/pdf/Argo-双端逐页线框图册.pdf#page=263) | New workspace · Not active yet → **Review workspace** |
| [F08 助手与资料](07-管理后台与审计.md#f08) | P0 | [109](../../output/pdf/Argo-双端逐页线框图册.pdf#page=109) | 助手与资料 · 企业托管 DSH → **核对更改** | [264](../../output/pdf/Argo-双端逐页线框图册.pdf#page=264) | Assistant and files · Managed DSH → **Review changes** |
| [F09 策略变更与暂停](07-管理后台与审计.md#f09) | P0 | [110](../../output/pdf/Argo-双端逐页线框图册.pdf#page=110) | 收回资料处理许可 · 影响 1 项执行 → **确认收回** | [265](../../output/pdf/Argo-双端逐页线框图册.pdf#page=265) | Revoke processing permission · 1 run affected → **Confirm revocation** |
| [F10 开通检查](07-管理后台与审计.md#f10) | P0 | [111](../../output/pdf/Argo-双端逐页线框图册.pdf#page=111) | 开通检查 · 仅限试点 → **查看检查记录** | [266](../../output/pdf/Argo-双端逐页线框图册.pdf#page=266) | Readiness checks · Pilot only → **View check history** |
| [F11 运行与告警](07-管理后台与审计.md#f11) | P0 | [112](../../output/pdf/Argo-双端逐页线框图册.pdf#page=112) | 运行与告警 · 有 1 项待核对 → **查看运行** | [267](../../output/pdf/Argo-双端逐页线框图册.pdf#page=267) | Runs and alerts · 1 to check → **View run** |
| [F12 执行详情](07-管理后台与审计.md#f12) | P0 | [113](../../output/pdf/Argo-双端逐页线框图册.pdf#page=113) | EX-204 · 未确认终态 → **核对状态** | [268](../../output/pdf/Argo-双端逐页线框图册.pdf#page=268) | EX-204 · Outcome unknown → **Check status** |
| [F13 停止执行与核对交付](07-管理后台与审计.md#f13) | P0 | [114](../../output/pdf/Argo-双端逐页线框图册.pdf#page=114) | 停止单次执行 · 仅本次请求 → **申请停止** | [269](../../output/pdf/Argo-双端逐页线框图册.pdf#page=269) | Stop one run · This request only → **Request stop** |
| [F14 处置告警](07-管理后台与审计.md#f14) | P0 | [115](../../output/pdf/Argo-双端逐页线框图册.pdf#page=115) | 处置运行告警 · 已认领 → **标记已解决** | [270](../../output/pdf/Argo-双端逐页线框图册.pdf#page=270) | Resolve run alert · Claimed → **Mark resolved** |
| [F15 用量与预算](07-管理后台与审计.md#f15) | P0 | [116](../../output/pdf/Argo-双端逐页线框图册.pdf#page=116) | 用量与预算 · 本月 · 示例 → **查看计量范围** | [271](../../output/pdf/Argo-双端逐页线框图册.pdf#page=271) | Usage and budget · This month · Example → **View coverage** |
| [F16 预算调整](07-管理后台与审计.md#f16) | P0 | [117](../../output/pdf/Argo-双端逐页线框图册.pdf#page=117) | 调整预算 · 下周期生效 → **预览影响** | [272](../../output/pdf/Argo-双端逐页线框图册.pdf#page=272) | Change budget · Next cycle → **Preview impact** |
| [F17 审计列表](07-管理后台与审计.md#f17) | P0 | [118](../../output/pdf/Argo-双端逐页线框图册.pdf#page=118) | 审计 · 按对象筛选 → **查看事件** | [273](../../output/pdf/Argo-双端逐页线框图册.pdf#page=273) | Audit log · Filtered by object → **View event** |
| [F18 审计详情](07-管理后台与审计.md#f18) | P0 | [119](../../output/pdf/Argo-双端逐页线框图册.pdf#page=119) | 审计事件 · 验收通过 → **查看关联事件** | [274](../../output/pdf/Argo-双端逐页线框图册.pdf#page=274) | Audit event · Approved → **View related events** |

<a id="s"></a>

## S　个人设置与设备 · Settings and devices

调整本机语言、输入、提醒与设备权限。　[查看分组详设](08-个人设置与设备.md#s01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [S01 设置主页与搜索](08-个人设置与设备.md#s01) | P0 | [121](../../output/pdf/Argo-双端逐页线框图册.pdf#page=121) | 搜索设置 · 启动 → **定位设置** | [276](../../output/pdf/Argo-双端逐页线框图册.pdf#page=276) | Search settings · Startup → **Show setting** |
| [S02 启动、常驻与关闭](08-个人设置与设备.md#s02) | P0 | [122](../../output/pdf/Argo-双端逐页线框图册.pdf#page=122) | 启动与常驻 · 仅本机 → **查看系统设置** | [277](../../output/pdf/Argo-双端逐页线框图册.pdf#page=277) | Startup and background · This device → **Open system settings** |
| [S03 快捷键与中文输入](08-个人设置与设备.md#s03) | P0 | [123](../../output/pdf/Argo-双端逐页线框图册.pdf#page=123) | 录制快捷键 · 按键冲突 → **重新录制** | [278](../../output/pdf/Argo-双端逐页线框图册.pdf#page=278) | Record shortcut · Shortcut conflict → **Record again** |
| [S04 外观、阅读与窗口](08-个人设置与设备.md#s04) | P0 | [124](../../output/pdf/Argo-双端逐页线框图册.pdf#page=124) | 外观与阅读 · 跟随系统 → **恢复窗口布局** | [279](../../output/pdf/Argo-双端逐页线框图册.pdf#page=279) | Appearance · Use system settings → **Reset window layout** |
| [S05 通知、提醒与静默](08-个人设置与设备.md#s05) | P0 | [125](../../output/pdf/Argo-双端逐页线框图册.pdf#page=125) | 通知与提醒 · 应用内仍可查看 → **查看系统设置** | [280](../../output/pdf/Argo-双端逐页线框图册.pdf#page=280) | Notifications · Available in the app → **Open system settings** |
| [S06 账号与登录设备](08-个人设置与设备.md#s06) | P0 | [126](../../output/pdf/Argo-双端逐页线框图册.pdf#page=126) | 登录设备 · 仅本人 → **查看设备** | [281](../../output/pdf/Argo-双端逐页线框图册.pdf#page=281) | Signed-in devices · Only me → **View device** |
| [S07 处理范围、隐私与本机占用](08-个人设置与设备.md#s07) | P0 | [127](../../output/pdf/Argo-双端逐页线框图册.pdf#page=127) | 隐私与本机占用 · 仅清理预览 → **核对清理范围** | [282](../../output/pdf/Argo-双端逐页线框图册.pdf#page=282) | Privacy and storage · Previews only → **Review cleanup** |
| [S08 连接、状态与诊断](08-个人设置与设备.md#s08) | P0 | [128](../../output/pdf/Argo-双端逐页线框图册.pdf#page=128) | 连接与诊断 · 部分可用 → **重新检查** | [283](../../output/pdf/Argo-双端逐页线框图册.pdf#page=283) | Connection and diagnostics · Partly available → **Check again** |
| [S09 版本、更新与重启](08-个人设置与设备.md#s09) | P0 | [129](../../output/pdf/Argo-双端逐页线框图册.pdf#page=129) | 关于 Argo · 企业管理 → **查看更新安排** | [284](../../output/pdf/Argo-双端逐页线框图册.pdf#page=284) | About Argo · Managed by organization → **View update schedule** |
| [S10 个人用量与排队说明](08-个人设置与设备.md#s10) | P0 | [130](../../output/pdf/Argo-双端逐页线框图册.pdf#page=130) | 个人用量 · 暂无计量 → **查看执行概览** | [285](../../output/pdf/Argo-双端逐页线框图册.pdf#page=285) | My usage · No usage data → **View runs** |
| [S11 语言与地区](08-个人设置与设备.md#s11) | P0 | [131](../../output/pdf/Argo-双端逐页线框图册.pdf#page=131) | 语言与地区 · 仅此设备 → **应用** | [286](../../output/pdf/Argo-双端逐页线框图册.pdf#page=286) | Language & region · This device → **Apply** |

<a id="h"></a>

## H　自动化与外部连接 · Automation and connections

后续范围。复用工作方法，按次核对授权。　[查看分组详设](07-管理后台与审计.md#h01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [H01 工作模板](07-管理后台与审计.md#h01) | P1 | [133](../../output/pdf/Argo-双端逐页线框图册.pdf#page=133) | 保存工作模板 · 只保留工作方法 → **预览模板** | [288](../../output/pdf/Argo-双端逐页线框图册.pdf#page=288) | Save work template · Method only → **Preview template** |
| [H02 定时计划](07-管理后台与审计.md#h02) | P1 | [134](../../output/pdf/Argo-双端逐页线框图册.pdf#page=134) | 定时计划 · 当前空间 → **新建计划** | [289](../../output/pdf/Argo-双端逐页线框图册.pdf#page=289) | Schedules · Current workspace → **New schedule** |
| [H03 新建与编辑计划](07-管理后台与审计.md#h03) | P1 | [135](../../output/pdf/Argo-双端逐页线框图册.pdf#page=135) | 新建定时计划 · 草稿 → **预览时间** | [290](../../output/pdf/Argo-双端逐页线框图册.pdf#page=290) | New schedule · Draft → **Preview times** |
| [H04 时间预览与启用](07-管理后台与审计.md#h04) | P1 | [136](../../output/pdf/Argo-双端逐页线框图册.pdf#page=136) | 下次运行预览 · 北京时间 → **确认启用** | [291](../../output/pdf/Argo-双端逐页线框图册.pdf#page=291) | Upcoming runs · Beijing time → **Enable schedule** |
| [H05 计划详情与立即运行](07-管理后台与审计.md#h05) | P1 | [137](../../output/pdf/Argo-双端逐页线框图册.pdf#page=137) | 立即运行一次 · 计划已暂停 → **确认运行** | [292](../../output/pdf/Argo-双端逐页线框图册.pdf#page=292) | Run once · Schedule paused → **Confirm run** |
| [H06 运行历史](07-管理后台与审计.md#h06) | P1 | [138](../../output/pdf/Argo-双端逐页线框图册.pdf#page=138) | 运行历史 · 按实际发生记录 → **查看当次运行** | [293](../../output/pdf/Argo-双端逐页线框图册.pdf#page=293) | Run history · By occurrence → **View run** |
| [H07 暂停与归档](07-管理后台与审计.md#h07) | P1 | [139](../../output/pdf/Argo-双端逐页线框图册.pdf#page=139) | 归档定时计划 · 已暂停 → **确认归档** | [294](../../output/pdf/Argo-双端逐页线框图册.pdf#page=294) | Archive schedule · Paused → **Confirm archive** |
| [H08 受控工具与规则](07-管理后台与审计.md#h08) | P1 | [140](../../output/pdf/Argo-双端逐页线框图册.pdf#page=140) | 受控工具规则 · 默认不开放 → **预览规则** | [295](../../output/pdf/Argo-双端逐页线框图册.pdf#page=295) | Controlled tool policy · Off by default → **Preview policy** |
| [H09 工具申请与审批](07-管理后台与审计.md#h09) | P1 | [141](../../output/pdf/Argo-双端逐页线框图册.pdf#page=141) | 审批一次写入 · 仅本次申请 → **批准一次** | [296](../../output/pdf/Argo-双端逐页线框图册.pdf#page=296) | Review one write · This request only → **Allow once** |
| [H10 工具执行结果](07-管理后台与审计.md#h10) | P1 | [142](../../output/pdf/Argo-双端逐页线框图册.pdf#page=142) | 工具执行结果 · 等待核对 → **核对结果** | [297](../../output/pdf/Argo-双端逐页线框图册.pdf#page=297) | Tool result · Awaiting verification → **Check result** |
| [H11 外部连接](07-管理后台与审计.md#h11) | P2 | [143](../../output/pdf/Argo-双端逐页线框图册.pdf#page=143) | 外部连接 · 企业受控 → **查看连接** | [298](../../output/pdf/Argo-双端逐页线框图册.pdf#page=298) | External connections · Managed → **View connection** |
| [H12 授权范围与断开](07-管理后台与审计.md#h12) | P2 | [144](../../output/pdf/Argo-双端逐页线框图册.pdf#page=144) | 断开外部连接 · 需处理在途工作 → **检查影响** | [299](../../output/pdf/Argo-双端逐页线框图册.pdf#page=299) | Disconnect source · Work in progress → **Check impact** |
| [H13 外部同步与冲突](07-管理后台与审计.md#h13) | P2 | [145](../../output/pdf/Argo-双端逐页线框图册.pdf#page=145) | 同步冲突 · 需要人工决定 → **确认映射** | [300](../../output/pdf/Argo-双端逐页线框图册.pdf#page=300) | Sync conflict · Decision required → **Confirm mapping** |
| [H14 跨组织交付与撤回](07-管理后台与审计.md#h14) | P2 | [146](../../output/pdf/Argo-双端逐页线框图册.pdf#page=146) | 跨组织交付 · 送达待核对 → **核对送达** | [301](../../output/pdf/Argo-双端逐页线框图册.pdf#page=301) | External delivery · Delivery unverified → **Check delivery** |

<a id="l"></a>

## L　资料整理与受控交付 · Files and controlled delivery

后续范围。整理资料，核对写入与外部接收人。　[查看分组详设](09-资料整理与受控交付.md#l01) · [回到分组](#groups)

| 详设 | 阶段 | 中文页 | 标题 · 状态 → 主操作 | EN page | Title · State → Primary action |
| --- | --- | --- | --- | --- | --- |
| [L01 个人收藏与固定](09-资料整理与受控交付.md#l01) | P1 | [148](../../output/pdf/Argo-双端逐页线框图册.pdf#page=148) | 个人收藏 · 固定版本 → **移出收藏** | [303](../../output/pdf/Argo-双端逐页线框图册.pdf#page=303) | Favorites · Pinned version → **Remove from favorites** |
| [L02 分组与移动](09-资料整理与受控交付.md#l02) | P1 | [149](../../output/pdf/Argo-双端逐页线框图册.pdf#page=149) | 移到分组 · 仅整理个人引用 → **确认移动** | [304](../../output/pdf/Argo-双端逐页线框图册.pdf#page=304) | Move to group · Personal references → **Confirm move** |
| [L03 移除资料与恢复](09-资料整理与受控交付.md#l03) | P1 | [150](../../output/pdf/Argo-双端逐页线框图册.pdf#page=150) | 恢复资料 · 重新核验权限 → **确认恢复** | [305](../../output/pdf/Argo-双端逐页线框图册.pdf#page=305) | Restore file · Recheck access → **Confirm restore** |
| [L04 检查本机来源变化](09-资料整理与受控交付.md#l04) | P1 | [151](../../output/pdf/Argo-双端逐页线框图册.pdf#page=151) | 来源有变化 · 尚未送达 → **作为新版导入** | [306](../../output/pdf/Argo-双端逐页线框图册.pdf#page=306) | Source changed · Not submitted → **Import as new version** |
| [L05 写回预览与一次授权](09-资料整理与受控交付.md#l05) | P1 | [152](../../output/pdf/Argo-双端逐页线框图册.pdf#page=152) | 写回预览 · 尚未授权 → **申请一次写入** | [307](../../output/pdf/Argo-双端逐页线框图册.pdf#page=307) | Preview write · Not authorized → **Request one write** |
| [L06 内部版本链接](09-资料整理与受控交付.md#l06) | P1 | [153](../../output/pdf/Argo-双端逐页线框图册.pdf#page=153) | 复制内部链接 · 仅定位 → **复制链接** | [308](../../output/pdf/Argo-双端逐页线框图册.pdf#page=308) | Copy internal link · Location only → **Copy link** |
| [L07 对外交付前复核](09-资料整理与受控交付.md#l07) | P2 | [154](../../output/pdf/Argo-双端逐页线框图册.pdf#page=154) | 对外交付前复核 · 仅申请 → **申请批准** | [309](../../output/pdf/Argo-双端逐页线框图册.pdf#page=309) | Review external delivery · Request only → **Request approval** |
| [L08 接收、到期与撤回](09-资料整理与受控交付.md#l08) | P2 | [155](../../output/pdf/Argo-双端逐页线框图册.pdf#page=155) | 交付撤回 · 部分待核实 → **查看未确认项** | [310](../../output/pdf/Argo-双端逐页线框图册.pdf#page=310) | Withdraw delivery · Partially verified → **View unconfirmed items** |

[回到分组](#groups) · [跨页状态与验收](10-跨页状态与验收.md) · [从 Mira 功能查去向](../历史方案/13-Mira功能复核与取舍.md) · [产品总览](../历史方案/README.md)
