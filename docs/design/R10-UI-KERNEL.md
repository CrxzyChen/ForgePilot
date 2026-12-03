# 原生 UI 内部基础

2026-09-28，ED-13 / P62-02，状态 IN_PROGRESS。

以下按增量保留历史边界；最新增量见文末。早期“未接入”描述不覆盖后续
已验证的宿主能力，guest SDK 和 Player 动态状态仍须单独验收。

`crates/ui` 提供无窗口、无时钟、无游戏状态依赖的 Rust 几何与交互基础。
它已有内部版本化源文档入口，但尚未成为项目可用能力：没有原生项目清单
准入、guest SDK、文本绘制或宿主接线。

## 当前规则

- 布局使用逻辑像素，归一化锚点加边缘偏移；尺寸、坐标和列表范围有界。
  命中矩形使用左上闭、右下开区间，子控件可与祖先裁剪矩形求交。
- 固定行高列表范围为 O(1)，最多 100,000 行。返回索引仅供内部定位，
  对外仍须映射为语义行 ID。100 行首尾与部分可见行已经检查。
- 宿主提供真实显示比例，物理坐标转换不会查询或模拟 OS DPI。
- 交互集合按绘制顺序提交，最多 4,096 个控件、每个 ID 最多 256 字节。
  校验重复/空 ID、无效矩形和容量；失败不修改焦点或按下状态。
- Tab 按提交顺序遍历可见、启用且有面积的控件，反向遍历及环绕一致。
  命中从绘制顺序末端查找；宿主须提供已完成祖先裁剪的逻辑矩形。
- 指针只在同一控件按下并释放时产生一次语义激活。重复按下不更换目标，
  控件删除/禁用/隐藏取消其捕获，窗口失焦清除焦点和按下状态。
  布局替换可以保留同 ID 的有效焦点，不把数组位置作为控件身份。

布局替换 O(N log N)，输入命中和焦点遍历 O(N)，仅布局版本变化时替换集合。
Tab 在现有集合中遍历，只复制选中的语义 ID，不临时收集全部有效控件。
尚无代表性输入成本测量，不能声明性能达标。
这些内部规则不是已发布的内容或 SDK 合同。

## 证据及待接通边界

冻结预期：`R10-UI-LAYOUT-KERNEL-v1.json` 和
`R10-UI-INTERACTION-KERNEL-v1.json`（均位于 `docs/testing`）。
`cargo test --locked --offline -p ai-game-ui` 实际执行 7 项，全部通过，
失败/忽略为 0；doc-tests 为 0，不计入通过数。
严格 Clippy 通过。记录及输入哈希：
`artifacts/r10-ui-interaction-kernel-v1/result.json`。

后续必须接通源数据/清单、权限与事务、SDK、增量布局失效和两端呈现。
宿主输入接受/消费计数、文本与中文字体回退、真实窗口/OS DPI、
列表滚轮和字段增量更新均未由这些单元测试证明。P62-02 保持未验收；
全项操作矩阵仍 NOT_FROZEN，不能用内部夹具代替实际 UI 旅程。

## 输入路由增量

`route(Input)` 返回消费标记和可选语义激活 ID。支持主指针、Tab、Enter、
Space 与失焦事件；没有多指针、文本输入或模态屏蔽声明。宿主只向游戏
转发未消费事件，未知按键仍由宿主处理。

同一按下/释放对的所有权在按下时确定：UI 目标删除、隐藏或禁用后，
仍消费相应重复和释放，但不再激活；游戏先接收的按下不会因后出现 UI
而被接管。Enter/Space 在同一有效焦点的释放时激活一次，重复按下不激活。
Tab 每次按下导航一次，Shift 反向；匹配释放也消费。离开焦点后再返回
不恢复旧的键盘激活。失焦清除 UI 状态，宿主必须同时清除游戏侧 held input；
内部模块不能替宿主证明 OS 失焦和取消通知已经接通。

冻结 `docs/testing/R10-UI-INPUT-ROUTING-v1.json` 后实现，当前检查命令：
`python -X utf8 scripts/check-r10-ui-kernel.py`。
结果 `artifacts/r10-ui-input-routing-v1/run-rozakd9g/result.json`：11 项实际
测试全部通过、失败/忽略为 0，严格 Clippy 通过；保存原始日志、逐案例
覆盖和运行前后源码哈希。包括 4096 控件准入与 4097 原子拒绝。
以上替代当前修订的 7 项检查记录，但不替代 SDK/窗口/性能验收。

## 单控件增量

`Interaction::patch` 按语义 ID 更新矩形、启用和可见性，保持绘制顺序与
身份不变；结构变化使用 `replace`。内部持久索引将 ID 映射到内部位置，
不对公共协议暴露索引。N 个控件中更新 K 项的索引/重复校验成本为
O(K log N + K log K)，不遍历或重建无关控件；单批最多 4096 项。

所有补丁验证后才修改状态，重复 ID、未知 ID、无效几何和超限整批拒绝。
返回实际验证与变更记录数；同值更新不计变更。更新造成目标不可交互时
取消其焦点/激活目标，但保留按下时的输入归属至释放。

冻结预期 `docs/testing/R10-UI-INCREMENTAL-CONTROLS-v1.json`。
当前执行 `python -X utf8 scripts/check-r10-ui-kernel.py`，证据：
`artifacts/r10-ui-incremental-controls-v1/run-gpvtfuu2/result.json`。
14 项测试全部通过，失败/忽略为 0，严格 Clippy 通过。新增检查包括
4096 控件单项更新、同值零变更、与全量重建的状态/事件对照、整批拒绝、
结构替换后旧 ID 拒绝；报告含原始日志和执行前后输入哈希。

这是交互数据的增量能力，尚未接入源字段变更、父子布局依赖、文字重排
或 GPU 绘制，所以不能宣布“单字段更新不重建无关 UI”的宿主验收已通过。

## 版本化文档到交互

`Document::parse` 接受 `native-ui-document/1` JSON，文档节点按绘制顺序
排列，父节点必须位于子节点之前。节点通过语义 ID 引用父节点，包含
panel/button/label 类型、锚点、偏移、可见/启用、子节点裁剪与文本字段。
该格式目前仅供 Rust UI 内部入口使用，项目清单尚不接收此选择。

源文件最多 4 MiB、4096 节点、文本总计 65536 UTF-8 字节。未知版本和字段、
重复或非法 ID、缺失/后置父节点、非法锚点等拒绝。Panel 不承载文本。
布局时再验证实际视口及解析后的尺寸，不把单位视口当实际窗口验证。

`resolve` 计算父子锚点，传递祖先裁剪和可见/启用状态。只有 Button 进入
交互集合；Panel 和 Label 不接管输入。超出父裁剪的按钮区域不可命中。
文档解析/完整布局为修订变化操作，调用方必须按源和视口版本缓存结果，
内部常驻会话随后已实现下述缓存；实际宿主尚未接入，不将完整布局放进每个 Tick。

冻结 `docs/testing/R10-UI-DOCUMENT-v1.json` 后实现，当前执行器输出：
`artifacts/r10-ui-document-v1/run-yk3jacpl/result.json`。
17 项实际测试通过，失败/忽略 0，严格 Clippy 通过；含两种分辨率的源菜单
解析→布局→指针语义激活、父状态继承及格式拒绝。首次严格检查因零大小
Map 值失败，改用 Set 后通过；失败记录保留在 `run-xy8wvog2`。

中文字符串只验证内容保存，不证明字体回退、实际绘制或无缺字。没有原生
项目创建、SDK 权限、文本样式、列表源组件或真实宿主输入/画面验收。

## 常驻呈现会话

`session::Session` 拥有文档、已解析布局及交互状态。窗口尺寸和焦点是
呈现状态，不加入权威仿真 Tick。初始化解析/布局一次；`resize` 对相同
视口 O(1) 返回，实际变化才重新解析布局，且不再次解析 JSON 源。
`replace_source` 仅在源修订变化时调用，先完成解析和布局，再提交新状态。
失败只增加尝试计数，不修改现有文档、布局、焦点或按下状态。

`nodes()` 返回借用的不可变呈现数据，输入走已有路由，不为每个事件
复制整份文档。诊断区分解析/布局尝试次数、成功解析的节点数和控件集合
替换次数。源文件替换仍是完整布局；后续新增的非几何源字段补丁见下节，
不能把交互层或部分字段支持扩展声称为完整 UI 增量支持。

冻结 `docs/testing/R10-UI-SESSION-v1.json` 后执行：
`artifacts/r10-ui-session-v1/run-4zeju9ny/result.json`。
20 项实际测试全部通过，失败/忽略 0，严格 Clippy 通过。1000 次同尺寸
刷新不新增解析/布局/控件替换；改变尺寸不重新解析源且保留语义焦点；
失败源/尺寸保持原菜单，新源移除控件后释放仍消费但不激活。

该会话仍未由 Studio/Player 调用。检查项目编译器和原生宿主后确认，
不能直接把呈现状态塞入 `NativeProgram`/Tick 检查点；后续需明确项目
源依赖、两端呈现所有权及向仿真提交语义输入的合同，再完成实际接线。

## 非几何源字段补丁

常驻会话 `patch_state(id, StatePatch)` 更新文本、可见性和启用状态，先
验证 ID、Panel 文本限制与累计 UTF-8 预算，再提交源节点和呈现节点。
父状态变化利用常驻子节点索引遍历受影响子树，独立分支不访问；文本变化
只访问一个节点，不重排几何，不替换整个交互集合。同值补丁返回零访问。
交互状态通过已有原子 `Interaction::patch` 更新，隐藏/禁用后仍正确消费
原先 UI 接收的释放。源字段更新保留在会话文档中，后续 resize 不会丢失。

结果返回访问数、实际变化的语义 ID 及控件变更数；宿主未来可据此更新
对应绘制记录。ID 查找 O(log N)，状态传播到 D 个后代的处理为
O(D log N + D log D)，文本成本另按字符串字节数计。当前不支持锚点、
偏移、父子结构或字体度量的增量重排，也没有自动文字尺寸适配声明。

冻结 `docs/testing/R10-UI-SOURCE-PATCH-v1.json` 后执行，结果：
`artifacts/r10-ui-source-patch-v1/run-el7nfpry/result.json`。
23 项实际测试通过，失败/忽略 0，严格 Clippy 通过。新增检查覆盖局部文本、
父子状态与全量重建对照、resize 保留源修改、释放所有权、源替换后索引
失效、65536 字节累计预算边界及超限原子拒绝。首次 Clippy 因通配导入
失败，修正后通过，原报告保留于 `run-a8njaurp`。这些仍是内部模块证据，
未改变项目清单、SDK、两端宿主或 P62-02 的未验收状态。

## 原生呈现进程入口

`crates/ui/src/bin/ui-runtime.rs` 将同一常驻会话暴露为独立原生进程，
协议 `native-ui-session/1`，stdin/stdout 一行一个 JSON 请求/响应。
支持 open、snapshot、resize、patch、input 和 close；没有窗口、设备
或仿真访问。输入采用逻辑像素，OS DPI 转换仍由未来宿主负责。

单进程最多一个活动会话，命令携带语义会话 ID 和呈现修订；内容或尺寸
实际变化推进修订，过期命令拒绝。关闭的 ID 不可在同一进程复用，以防
旧消息落到新会话；最多保存 4096 个历史 ID，超限明确拒绝新会话。
修订不代表 Tick，输入不自动成为游戏事件，未来宿主需通过已支持的
有序输入合同转发语义激活。

请求行上限 4 MiB（含换行），超限返回结构化错误并关闭连接，不解析
截断后缀。普通输入响应仅返回消费/激活信息；完整 snapshot 是显式观察，
不作为每事件默认输出。该入口尚未接入 Studio/Player 启动、打包或生命周期。

冻结 `docs/testing/R10-UI-PROCESS-v1.json` 后执行
`python -X utf8 scripts/check-r10-ui-process.py`。真实 debug 二进制管道
6 组检查通过，结果 `artifacts/r10-ui-process-v1/run-c97w1gk3/result.json`，
含源码/二进制哈希、请求响应轨迹和日志。覆盖打开源文档、语义按钮激活、
文本更新跨尺寸保留、过期身份/未知字段原子拒绝、关闭/ID 复用拒绝和
4 MiB 超限连接终止。首次构建缺少 Read trait 导入已修复；首次严格检查
dispatch 函数超过长度规则，抽出会话 ID 校验后通过，失败记录保留。

当前 23 项库回归全部通过、无失败/忽略，严格 Clippy 通过：
`artifacts/r10-ui-source-patch-v1/run-9awng3hh/result.json`。
进程入口是接线基础，仍不证明原生项目准入、guest SDK、实际窗口、字体
回退或跨宿主 UI 性能；R10 完成数不变。

## Studio 侧原生 UI 客户端

`studio/runtime/adapters/native-ui-client.ts` 提供可信宿主组合入口，复用
`NativeRuntimeClient` 的有界串行队列、响应缓冲、超时和进程回收。
仅为 UI 选择 `native-ui-session/1`，默认 5 秒超时、16 个已接受请求、
累计待处理请求与单次响应各不超过 4 MiB。可执行文件由宿主指定，
不由游戏或工具输入选择。Node 只负责传输；布局和命中仍在 Rust 中执行。

共享传输层的默认仿真协议保持 `/6`。UI 响应 `value` 和字符串错误被
适配为现有调用结果/ProjectError；不能向 UI 连接提交预编码的仿真请求。
UI 超时后结果可能不确定，客户端终止连接并拒绝全部未完成请求，不自动
重启或重放输入。dispose 等待实际进程关闭后才表示资源释放。

冻结 `docs/testing/R10-UI-CLIENT-v1.json` 后执行
`node scripts/check-r10-ui-client.ts`，结果：
`artifacts/r10-ui-client-v1/run-Yf3PuK/result.json`。三次真实 UI 子进程的
打开/按钮输入/观察/关闭通过；过期请求拒绝后已排队的观察仍正确完成；
仿真预编码隔离、请求字节超限、单槽队列超限、处理中 dispose 与零驻留
检查通过。超时使用明确标注的静默传输注入，验证所有 pending 拒绝与回收。
报告保存逐轮 PID、传输工作量及输入/二进制哈希。

原仿真传输回归 `node scripts/check-r10-native-client.ts` 通过；定向 strict
TypeScript 与 lint 通过。尚无 Workbench 生命周期、项目清单、OS 输入、
文本/GPU 呈现接线，以上客户端可调用性不能当作 Studio 游戏 UI 已可用。

## 有界节点观察

`Session::observe` 和原生进程 `observe` 命令按语义 ID 读取已提交节点，
每次最多 256 个唯一 ID，保持请求顺序；未知、重复或超限请求整批拒绝。
查询 O(K log N + K log K)，不触发布局、不改变焦点和按下状态。
补丁返回的 changed IDs 可分页进入该接口，宿主无需为单字段改动索取
完整 snapshot；显式完整观察仍用于初始化、恢复或整体尺寸变化。

冻结 `docs/testing/R10-UI-OBSERVATION-v1.json` 后执行真实进程检查，结果：
`artifacts/r10-ui-observation-v1/run-uuiypcse/result.json`，7 组检查通过。
源文档含 4096 节点，单节点读取只返回 1 项，保留中文文本；两 ID 请求
保持指定顺序；256 项可读、257 项及重复/未知 ID 拒绝。观察前后完整
状态及工作计数相同，按下期间观察后仍能正确释放激活。

23 项当前库回归与严格 Clippy 通过：
`artifacts/r10-ui-source-patch-v1/run-2ag_2k65/result.json`；三次当前二进制
客户端回归通过：`artifacts/r10-ui-client-v1/run-0nrMuW/result.json`。
提取进程打开处理函数时首次 Clippy 要求借用参数，修正后通过；失败
记录保留在 `artifacts/r10-ui-observation-v1/run-wxwjudyt`。尚无绘制消费者，
不将低传输量单独认定为完整 UI 性能或 P62-02 已验收。

## Electron 画面消费者

`studio/electron/renderer/native-ui-surface.ts` 将 Rust 的已提交逻辑像素
矩形、裁剪、文本和启用/可见状态绘制为 DOM。`replace` 用于结构更新，
`patch` 每批最多 256 个已存在节点，保持其他 DOM 身份；类型变化需走
结构更新。节点、几何、重复 ID 和总文本预算在修改 DOM 前校验；文本
始终通过 textContent 写入，不解释 HTML。默认 CSS 使用独立的 game-ui
变量，未修改 Studio 外壳设计，也不代表游戏最终美术。

冻结 `docs/testing/R10-UI-SURFACE-v1.json` 后执行
`python -X utf8 scripts/check-r10-ui-surface.py`：
`artifacts/r10-ui-surface-v1/run-bh0H3P/result.json` 通过。隔离 Electron
窗口在 1280×720 和 1920×1080 **逻辑像素**下，真实 UI 原生进程打开菜单，
经生产客户端观察后调用生产画面消费者；按钮文本修改仅读取一个节点，
created 保持 4、updated 为 1，无关 DOM 身份保留。重复/未知补丁拒绝、
HTML 字面量显示、右边缘 80px 裁剪与 dispose 清空均检查通过。

两张截图已人工查看，中文测试标题和按钮可见，裁剪节点停在父边缘。
当前 devicePixelRatio=1.5，PNG 实际尺寸分别为 1920×1080、2880×1620；
截图名表示逻辑尺寸。视觉记录及 Electron 包版本/二进制身份保存在
同目录 `visual-review.json`。这没有确认或改变系统 DPI 配置，不等于
100%/150% OS DPI 矩阵、全部中文字体回退或无缺字资格。

最初窗口内容高度多 2px，单纯关闭边框仍未消除；创建后显式 setContentSize
后实际 innerWidth/innerHeight 与冻结尺寸完全一致，未放宽断言。失败记录
保留在 `run-y8gH1J`、`run-kGZt9E`。定向 strict TypeScript 与 lint 通过。
画面链路由隔离测试驱动，尚未接入 Workbench、游戏项目清单、真实输入
分发或 Player；仍不计 P62-02 完成。

## Renderer 输入到原生路由

`native-ui-input.ts` 把主指针、Tab/Enter/Space 和失焦事件规范化后有序送入
原生进程；渲染器不决定命中。原生 input 响应新增可选消费方所需的 focus
字段，画面消费者只修改旧/新焦点控件，避免每个输入遍历整个 UI。
识别的事件在 DOM 中截获，宿主通过 deliver 转发未消费事件，不能再让
第二个游戏 DOM 监听器同步处理同一输入。未识别的按键不拦截。

每个绑定最多 64 个待完成事件；超载或路由失败明确报告并取消绑定，不
自动重放不确定输入。计数区分 accepted/completed/consumed/canceled/
rejected/pending。dispose 移除监听并清理游戏 held input；拥有者仍须关闭
其原生连接，不能把绑定 dispose 当作 native session 已销毁。失败回调
要求拥有者取消连接。失焦清理回调应使用宿主的幂等 held-input 释放。

冻结 `docs/testing/R10-UI-DOM-INPUT-v1.json` 后执行
`python -X utf8 scripts/check-r10-ui-surface.py --input`：
`artifacts/r10-ui-dom-input-v1/run-KfUKzY/result.json` 通过。两个逻辑尺寸
各使用 Electron sendInputEvent 注入点击、外部点击、Tab、重复 Enter
及 Space；经隔离测试 preload/IPC、生产客户端进入真实 Rust 进程。
每组 accepted=completed=12、consumed=8、pending=0，只有两次预期激活。
外部指针按下/释放各转交一次，Tab 焦点及按钮高亮检查通过。

失焦为 DOM blur 注入，取消 Space 按下后的激活；销毁后事件不再进入绑定。
静默路由过载注入各组 accepted=64、canceled=64、rejected=1、pending=0，
未将其称为真实慢进程测量。截图 `1280-focus.png` 已查看，按钮焦点框可见；
去除了输入容器多余的浏览器默认框。实际 OS 输入、系统失焦、延迟及
100%/150% DPI 矩阵仍待验收。

当前 23 项库回归/严格 Clippy 通过：
`artifacts/r10-ui-source-patch-v1/run-tewj9gif/result.json`；三次客户端回归
通过：`artifacts/r10-ui-client-v1/run-JSnRPM/result.json`。客户端首次因旧
精确响应预期尚无新增 focus 字段失败，更新预期后通过，失败记录保留。
定向 strict TypeScript 和 lint 通过。此时仍为隔离窗口接线，不是完整
Workbench/项目清单/Player 或 guest SDK 交付，不改变 R10 完成数。

## 托管宿主会话

`studio/runtime/native-ui-host.ts` 统一拥有语义会话 ID、呈现修订和顺序
队列。调用方只提交 patch/input/observe/resize 等语义操作；实际派发时
才读取当前修订，消除并发操作各自捕获旧修订的问题。默认最多 16 个
未完成操作，超限明确拒绝；传输层同时只处理一个请求。

输入坐标、查询 ID 和字段值在入队时复制，调用方后续修改原数组不会
改变已接受操作。合法拒绝不推进修订，后续排队操作可继续；错误的响应
修订或形状则终止连接，不猜测结果或重试。dispose 关闭原生进程并等待
全部 host pending 终结。共享输入类型位于 `native-ui-protocol.ts`，运行时
不依赖 renderer 实现。

冻结 `docs/testing/R10-UI-HOST-v1.json` 后执行
`node scripts/check-r10-ui-host.ts`，结果：
`artifacts/r10-ui-host-v1/run-C1dgnB/result.json`。三次真实进程的并发
文本更新、指针按下/释放、观察和 resize 使用正确修订，入队后坐标修改
不影响命中；非法补丁后合法操作、同值零修订变化、队列容量、取消后
零驻留均通过。定向 strict TypeScript 与 lint 通过。

隔离 Electron 检查已切换到托管入口，去除测试桥手工维护的修订号：
`artifacts/r10-ui-dom-input-v1/run-5mmuhm/result.json`。两个尺寸仍各有
12 个接受/完成事件、8 个消费、0 个遗留；过载计数及画面增量检查通过。
1280 焦点截图与先前已检查版本 SHA256 一致，见 `visual-comparison.json`。
以上完成宿主组合基础，仍未接入项目清单、Workbench 或 Player。

### 打开期间取消

托管入口现在接受 `AbortSignal`：已取消的请求不会创建客户端；打开期间
取消会拒绝交付会话，并等待实际进程关闭。即使成功响应已经到达、Promise
尚未交给调用方，也不能返回已取消的宿主。信号在就绪后继续拥有生命周期，
取消时终结排队工作；普通关闭、打开失败与进程退出均移除监听器。已关闭
宿主不再发布迟到的操作结果，不自动重放输入。

冻结 `docs/testing/R10-UI-HOST-CANCELLATION-v1.json`；当前证据为
`artifacts/r10-ui-host-v1/run-cHOfDD/result.json`。9 组检查通过，其中
打开期间的两种响应竞态使用注入传输精确控制，显式检查关闭前不得完成
拒绝；就绪后取消运行了 3 个真实原生进程，均达到零请求、零定时器、零
进程和零宿主排队。失败路径及普通关闭检查监听器清理。定向 TypeScript
和 lint 通过。这是后续停止/切换项目接线的基础，尚不代表 Workbench
已使用该信号，不增加 P62-02 或 R10 完成数。

### 项目源文件加载基础

`NativeUiHost.openSource` 从项目内的可移植 JSON 路径打开文档，返回宿主及
`native-ui-source/1` 回执（源路径、精确字节数、SHA256）。仅会话创建时
读取文件，不在输入或 Tick 路径轮询；运行中的会话持有已加载内容，文件
更新在下一次打开时生效。Rust 继续负责文档结构和布局语义验证，未增加
与 Rust 并行维护的 TypeScript 布局实现。

加载器拒绝路径穿越、绝对路径、备用数据流和解析后的目录联接越界；
检查打开文件的类型及 4 MiB 上限，最多读取已检查长度加一个字节以发现
读期间长度变化。严格 UTF-8 解码，非法编码或 JSON 明确拒绝。该检查
不构成对恶意外部进程并发置换文件系统的沙箱保证。

冻结 `R10-UI-SOURCE-LOADING-v1.json` 后运行
`node scripts/check-r10-ui-source.ts`，5 组检查通过，证据为
`artifacts/r10-ui-source-loading-v1/run-JzvzNp/result.json`。两个真实进程
分别加载修改前后中文按钮，激活和内容版本隔离正确；实际目录联接越界、
路径、编码、体积、取消前置及原生文档拒绝检查通过。宿主 9 组回归通过：
`artifacts/r10-ui-host-v1/run-mxVYAf/result.json`；定向 TypeScript/lint 通过。
宿主及 Electron 检查的输入哈希清单补入新增加载器与路径依赖。

此入口供可信宿主组合使用，尚未加入项目 manifest、guest SDK、Workbench
或 Player，不宣称普通游戏已经可以选择该能力，不改变 R10 验收状态。

### 异步读取与取消

复核 Studio 主进程组合后，将上述同步加载改为异步文件系统调用和
WebCrypto SHA256；每次读取最多 64 KiB，每次异步边界后检查取消，已打开
的文件总在 finally 中关闭。取消既覆盖源文件加载，也继续覆盖原生会话
打开及就绪生命周期。解析仍为有 4 MiB 上限的同步 UTF-8/JSON 解码，
本次不宣称完整主线程延迟达标；后续实际接线仍须按受影响路径测量。

冻结 `docs/testing/R10-UI-SOURCE-ASYNC-v1.json` 后，当前源文件检查为
`artifacts/r10-ui-source-loading-v1/run-rKBhO7/result.json`（7 组通过），
宿主回归为 `artifacts/r10-ui-host-v1/run-fxxXGd/result.json`（9 组通过）。
除既有真实进程加载/激活及版本隔离外，验证了精确 4 MiB 边界、SHA256、
加载期间事件循环执行，以及首次异步文件操作待完成时取消不会构建传输。
此取消案例不冒充随机文件读取阶段全覆盖或实际输入延迟测试。定向
TypeScript/lint 通过；尚无 Workbench/manifest/Player 接入验收。

### 源文件到真实窗口

隔离 Electron 执行器现从版本化中立文件
`tests/fixtures/r10-ui-source/menu.ui.json` 加载，通过生产 `openSource`
入口、Rust 布局/命中、生产 DOM 与输入适配器完成验证。执行器不再内嵌
同内容的文档对象；生成目录中的副本、源文件、加载回执与产物均有哈希。

冻结 `docs/testing/R10-UI-SOURCE-SURFACE-v1.json` 后执行
`python -X utf8 scripts/check-r10-ui-surface.py --input`，结果为
`artifacts/r10-ui-dom-input-v1/run-WUC0iN/result.json`。1280×720 和
1920×1080 各接受/完成 12 个事件、消费 8 个、遗留 0；两个回执与源文件
SHA256 相同。初始创建 4 节点，按钮文本修改只更新 1 节点，保留无关
DOM 身份。裁切、重复按键、取消、过载及关闭检查通过。两张焦点截图
已检查，规定中文与焦点框正常；原生进程均关闭。定向 TypeScript/lint
通过。此测试仍使用 Electron sendInputEvent 与合成失焦，不证明物理
OS 输入、系统 DPI 矩阵、100 行列表、Workbench 或 Player 交付。

### 生产侧视图所有权

`studio/electron/renderer/native-ui-view.ts` 组合生产 Surface 和 InputBinding，
负责异步初始快照、焦点、增量投影、输入交付与关闭。其 port 必须绑定到
创建时的会话，不能在每次调用时重新寻找“当前项目”。启动中关闭后，迟到
快照被拒绝，不能重建 DOM 或监听器；关闭立即清理显示和输入，再等待
port 结束。关闭 Promise 在调用游戏输入清理回调前发布，防止回调重入
造成重复关闭；即使回调抛错，也先完成原生端关闭并报告错误。

冻结 `docs/testing/R10-UI-VIEW-v1.json` 后，在两个实际 Electron 窗口尺寸
运行同一生产组件。证据：`artifacts/r10-ui-dom-input-v1/run-R3pwSV/result.json`。
实际 native snapshot/input/patch/observe/close 经隔离 IPC 驱动，Tab/Enter
四个 DOM 注入事件完成一次激活并同步焦点；原生文本补丁更新 1 节点，
无关 DOM 身份保留。每个尺寸检查正常关闭、迟到启动、失败启动和重入且
抛错的清理回调，各关闭 port 一次，最终 DOM 与监听器清空。迟到/失败/
重入采用受控 port，不能声称是操作系统故障注入。既有源文件、几何和
sendInputEvent 检查仍通过；定向 TypeScript/lint 通过。此为生产组合组件，
Workbench/Player 还未调用它，不增加 P62-02 完成数。

### 尺寸更新与布局投影

宿主 `resizeSnapshot` 在同一个有界队列项内完成原生 resize 和对应修订的
snapshot，后续输入不能插在两者之间。尺寸未变只执行 resize，不请求全量
投影。异步响应校验失败或关闭时仍终止连接，不发布不确定布局。
Surface 增加完整布局刷新：最多 4096 节点，先核对数量、语义 ID 顺序、
类型、几何及文本总量，再更新有变化的节点，保留所有 DOM 身份。普通
字段 patch 的 256 节点上限不变。

View 提供显式 resize 入口，使用同会话 port 的组合投影更新几何和焦点；
正在 resize 时拒绝第二次 resize，停止后迟到结果不能恢复显示。当前尚
未绑定 Workbench 的 ResizeObserver，也未宣称自动窗口缩放已交付。

冻结 `docs/testing/R10-UI-RESIZE-PROJECTION-v1.json` 后，宿主三次真实
进程回归通过：`artifacts/r10-ui-host-v1/run-QXpmuK/result.json`。
变小后的命中使用新几何；同值只派发一次请求。Electron 两尺寸结果为
`artifacts/r10-ui-dom-input-v1/run-aCm3jf/result.json`：显式扩大再恢复布局
保留全部节点及键盘焦点；同值更新不增加 paint 计数；重排及非法几何整帧
拒绝前后 DOM 相同；受控迟到 resize 在关闭后拒绝且 port 只关闭一次。
定向 TypeScript/lint 通过。这些是布局刷新与生命周期正确性，不替代
真实窗口 resize 事件、OS DPI、Workbench、Player 或完整 P62-02 验收。

### 容器尺寸观察与合并

View 的 `observeViewport()` 现在可绑定实际容器 ResizeObserver，使用逻辑
CSS 内容尺寸调用原生布局链路。容器需无边框和 CSS transform，与输入
坐标合同一致。观察器只合并呈现尺寸，不承载或丢弃输入及权威 Tick：
最多一个正在执行的请求和一个最新待处理尺寸。已应用的相同尺寸不派发，
隐藏容器的零尺寸暂停布局，保留最后有效几何，等待恢复可绘制尺寸。
View 关闭时立即断开观察和清空待处理尺寸，原生关闭仍由绑定 port 完成。

冻结 `docs/testing/R10-UI-VIEWPORT-v1.json` 后运行真实 Electron 检查，
证据为 `artifacts/r10-ui-dom-input-v1/run-oKn7eJ/result.json`。两个窗口
尺寸均通过：实际容器改变触发原生布局且保留节点；隐藏/恢复同尺寸没有
额外请求。受控延迟 port 的 ResizeObserver 实际收到 4 次变化，只派发
300×200、500×400 两次，合并一次待处理尺寸；停止取消最后待处理项，
最终 active=0、pending=0、closed=true。延迟由测试 port 注入，不宣称
该计数来自慢原生计算。定向 TypeScript/lint 通过。

此项完成生产组件的观察与调度能力；Workbench 尚未挂载该 View，实际
Studio/Player 窗口交付、DPI 矩阵和完整 UI 验收仍未完成。

### 原生垂直滚动

Rust Session 增加 `scroll_y`，原生进程提供 additive `scroll` 操作，使用
既有会话/修订校验。目标必须是启用子节点裁切的 panel。内容范围由未滚动
的直接子节点底边决定；嵌套 panel 独立管理范围。偏移被夹到有效范围，
尺寸变化保留并重新夹紧滚动状态，源文档整体替换则重置呈现滚动状态。
命中与显示共用滚动后的几何和裁切；按住旧行再滚动，不会在释放时激活
滚到指针下的新行。滚动不重新解析 JSON，不修改游戏仿真状态。

当前实现对非重复请求执行两遍最多 4096 节点的布局，计入 layout_attempts
与 resolved_nodes；这是明确的成本，不宣称脏子树增量或列表虚拟化已完成。
显式传入当前有效偏移直接返回，无布局；超范围请求夹紧后若有效值未变，
不更新控制集合或呈现修订，但当前仍会进行范围计算及布局。

冻结 `R10-UI-SCROLL-v1.json` 与 `R10-UI-SCROLL-PROCESS-v1.json` 后，
26 项库测试及严格 Clippy 通过：
`artifacts/r10-ui-source-patch-v1/run-lu4re1vp/result.json`。包括 100 行首尾
命中、裁切、resize 后范围夹紧、嵌套滚动、错误原子拒绝和按下/释放归属。
真实进程 8 组检查通过：
`artifacts/r10-ui-observation-v1/run-8smna90h/result.json`，新增滚到第 100
行并激活、非法请求和无变化修订检查。早期 Clippy 的浮点精确比较及函数
长度失败保留；精确比较用于请求身份，分发函数通过拆分修复。

尚未接入 TS 宿主滚动 API、滚轮、列表键盘导航与窗口呈现；不把 Rust
库/管道检查记为 100 行真实窗口或完整 P62-02 验收。

### 滚动宿主与真实窗口链路

宿主 `scrollSnapshot` 与 resize 共用原子布局/快照队列路径，View 的
`scroll` 接收原生几何并复用全部 DOM。偏移参数在进入原生之前验证，
有效布局未变化时不拉取快照或更新 DOM。此 API 是宿主/呈现接口，尚
不是 guest SDK，也没有把滚轮事件误当作已经接通。

冻结 `docs/testing/R10-UI-SCROLL-SURFACE-v1.json`，新增中立源文件
`tests/fixtures/r10-ui-source/list.ui.json`。真实 Electron 证据：
`artifacts/r10-ui-dom-input-v1/run-6o22sA/result.json`。两个窗口尺寸各自
从文件打开独立原生会话，101 个节点显示；通过 View API 滚到末尾再返回，
Electron sendInputEvent 的 6 个指针事件各接受/完成/消费一次，激活顺序
精确为 row:0、row:99、row:0。节点身份始终保留，往返共更新 200 个节点，
没有额外创建；重复 3800 偏移仅派发一次请求，无快照/paint。两张末尾
截图已检查，条目 096–100 与焦点框显示正确。关闭后节点与原生进程为零。

宿主回归 `artifacts/r10-ui-host-v1/run-r1BITg/result.json`、定向
TypeScript/lint 通过。当前未做可见行虚拟化；此结果不替代滚轮、键盘
列表导航、真实 OS DPI、Workbench/Player 或 AI 制作流程的剩余验收。

### 垂直滚轮路由

原生 `wheel` 命令从最上层可见且启用的命中节点沿祖先查找第一个可滚动
裁切 panel，按逻辑像素/40 像素行/容器高度页解释 delta。命中容器后到达
边界仍消费，不向外层滚动冒泡；列表外输入不消费。边界请求在调用布局前
夹紧至当前偏移，零布局、零投影传输。变化时同一响应携带提交后的几何、
修订与焦点，View 在后续输入交付前应用几何；不经第二次 snapshot。

输入适配器将垂直 wheel 送入原有有界有序队列，不合并或丢弃已接受事件。
当前 Ctrl-wheel、纯水平/混合水平滚轮不在支持范围，保留其浏览器事件；
未消费的已接受垂直事件通过已有 deliver 回调交给游戏，不双重派发 DOM。

冻结 `docs/testing/R10-UI-WHEEL-v1.json`；28 项库测试及严格 Clippy 通过：
`artifacts/r10-ui-source-patch-v1/run-83x9g51z/result.json`。真实进程检查
通过：`artifacts/r10-ui-observation-v1/run-1qej09h5/result.json`。Electron
结果：`artifacts/r10-ui-dom-input-v1/run-pKV7qD/result.json`，两个尺寸均
通过 sendInputEvent 滚到末行并点击、边界滚轮、列表外滚轮、滚回首行并
点击。完整每轮接受/完成 14、消费 13、遗留 0；四个滚轮的布局节点数为
101、0、0、101。关闭后零节点/进程。两张滚轮末尾截图与已检查的列表末尾
截图 SHA256 相同；1280 版本也重新目视检查。宿主回归
`artifacts/r10-ui-host-v1/run-qLffx2/result.json`、定向 TypeScript/lint 通过。
这是隔离 Electron 的垂直滚轮能力，不替代物理 OS 输入、DPI 矩阵、
Workbench/Player、列表键盘可见性或 AI 旅程验收。

### 键盘焦点自动滚入视野

原先 Tab 仅遍历裁切后仍有面积的控件，在长列表中会循环于当前几行。
原生 Session 现在按源顺序选择可见且启用的按钮，包括纵向裁切的行，
计算其裁切 panel 祖先需要的滚动偏移，再提交布局与语义焦点。Tab 重复
按住不重复前进；源顺序正反向环回，Enter/Space 保持原有按下/释放归属。
横向滚动不在此合同范围。仅布局实际变化时推进呈现修订并在同一输入
响应携带节点，宿主和 View 随即应用；普通焦点移动不传全量几何。

冻结 `docs/testing/R10-UI-KEYBOARD-REVEAL-v1.json`。29 项库测试及严格
Clippy 通过：`artifacts/r10-ui-source-patch-v1/run-84ww7234/result.json`，
新增遍历 100 行逐行检查可见区域、重复键、反向环回和末行 Enter 激活。
真实进程回归：`artifacts/r10-ui-observation-v1/run-4_rct5nb/result.json`。
Electron 证据：`artifacts/r10-ui-dom-input-v1/run-yopMlt/result.json`，
两个尺寸下 Shift+Tab 从首行转到末行并滚入视野，Enter 激活 row:99，
Tab 回到首行并滚回。完整每轮接受/完成 20、消费 19、遗留 0。两张键盘
末行截图与已目视检查的末行画面 SHA256 相同。宿主回归
`artifacts/r10-ui-host-v1/run-qDWwZt/result.json`、定向 TypeScript/lint 通过。

导航候选扫描及祖先范围计算有界；需要滚动时仍最多两遍完整 UI 布局，
没有新解析或每 Tick 更新。本次不等于 Workbench/Player、物理键盘、
系统 DPI 矩阵或完整 P62-02 通过。

### 屏幕外节点延后绘制

Surface 现在区分原生节点数据与当前 DOM 绘制。新旧状态均不可绘制
（隐藏或完全裁切）的节点只更新缓存，不重复写样式和文本；从可见区
离开时隐藏并设置 aria-hidden，重新进入时一次应用最新几何、文本和
禁用状态。初始结构仍是保留的 101 个节点，这不是列表虚拟化，也没有
减少原生布局遍历或投影大小。`updated` 计实际 paint 调用，`deferred`
计延后绘制的已变化节点。

冻结 `docs/testing/R10-UI-HIDDEN-PAINT-v1.json` 后，先核对先前 Electron
报告与修改前 Surface SHA256 一致，取得首部到末尾 100 次 paint 的失败
基线：`artifacts/r10-ui-hidden-paint-v1/baseline.json`。当前真实 Electron
证据：`artifacts/r10-ui-dom-input-v1/run-MQ4mXb/result.json`，两个尺寸
均为 10 次 paint、90 次 deferred、0 个新节点。隐藏的 row:50 修改文本
与禁用状态时不 paint，进入可见区时正确显示最新值。

独立复核 `artifacts/r10-ui-hidden-paint-v1/verified-summary.json` 核对计数，
两尺寸各三张首尾/滚轮/键盘末行截图共 6 张，与已检查基线逐字节同哈希。
原有输入、焦点、取消、缩放及滚动检查通过；定向 TypeScript/lint 通过。
此处 90% 的减少仅指该跳转的 DOM paint 调用，不能推断总 CPU/帧耗时
同比下降，不增加 R10 或 P62-02 完成数。

### 游戏运行时持有 UI 会话

`NativeStudioRuntime` 通过 `NativeUiSessionOwner` 持有 UI 源及进程。
打开后返回语义 token；读取、输入、缩放、滚动和关闭均绑定该 token，
替换会话后旧请求不得作用于新 UI。关闭同步撤销所有权、取消待完成的
打开操作，再等待进程清理。游戏停止、重启和成功切换场景会撤销所属 UI；
场景准备失败保留原 UI。自动持久化世界替换路径也已调用清理，但此次
未直接覆盖该路径，不把显式切场景证据扩展到自动恢复。

定向证据：`artifacts/r10-ui-session-owner-v1/run-jUkbxS/result.json`，
五组检查实际运行通过，涵盖旧 token、并发打开、取消打开、真实游戏
停止/重启，以及失败和成功的显式场景切换。切换后旧关闭请求不能关闭
新 UI。定向 TypeScript 和 lint 通过。立即取消覆盖异步打开入口，
不声称覆盖每个文件读取或进程启动阶段的所有竞争时序。

上述证据对应可信运行时内部方法；当时尚未接通项目清单准入、脚本 SDK、
renderer IPC、Workbench 挂载或 Player。测试使用真实运行时进程及
程序化 UI 调用，不代表普通项目已能创作交付 UI，也不增加复合验收数。

### Studio 结构化 UI 命令

命令注册表新增异步 `runtime.ui.open/snapshot/input/resize/scroll/close`。
打开参数为项目相对 `source` 与逻辑 `viewport`，后续调用绑定返回的
语义 `token`。输入经严格字段、类型及有限数值检查后派发，不接收
额外字段；文件读取沿用 UI 源加载器的路径与体积边界。关闭返回
`{closed:true}`。这些命令操作会话，不修改 Game IR 或项目文件。

证据 `artifacts/r10-ui-session-owner-v1/run-DtAS1U/result.json` 六组通过，
新增真实 `StudioCommandRegistry.executeAsync` 到原生进程的打开、读取、
输入、缩放、关闭和 100 行滚动投影检查；非法参数后原会话仍可读，
游戏停止后旧 token 失效。原有生命周期五组回归通过。
当时尚未提供 MCP 工具描述、普通项目清单或脚本绑定，也未在 Workbench
挂载 UI。此命令基础不代表完整 P62-02 或普通游戏交付验收。

### MCP UI 控制入口

六个 `runtime.ui.*` 命令现已提供 MCP 描述与分派，使用当前 token、
逻辑像素、严格输入事件联合类型与有限数值范围。描述明确区分结构化
会话、真实窗口、玩法动作绑定和 Player 交付；只有 snapshot 标为只读。
这里没有文件写入，也不扩展内容审批权限。

真实独立 MCP 服务进程证据：
`artifacts/r10-ui-session-owner-v1/run-KsjXuv/result.json`，共七组通过。
新增检查实际 `tools/list` 描述与当前声明一致，`tools/call` 经注册表
到原生 UI 完成打开、快照、Tab/Enter 激活 `menu:start`、缩放、关闭、
100 行列表滚动；非法额外字段被拒绝且原会话保持可读，游戏停止后旧
token 拒绝。服务进程正常关闭。原有六组生命周期及注册表回归通过。
包含 MCP 服务源文件的定向 TypeScript 检查与 lint 通过。

此证据不是实际 AI 自主创作旅程、已安装 Studio 桥接或窗口交互验收。
普通项目清单、脚本绑定、Workbench 挂载和 Player UI 仍待接通；不增加
P62-02/P62-03 或 R10 完成数。

### UI 轻量命令桥

通用 `workspace.execute` 会构造工作区快照，Electron 处理器还会刷新
查询快照，不适合逐输入调用。新增 `executeNativeUi` 数据接口及
`workspace.nativeUi` IPC/preload 入口，限定六个 UI 命令，只返回 UI 结果。
MCP UI 分派也使用此接口。通用命令兼容入口仍保留，但视图应使用轻量入口。

桥接函数在派发前核对项目根，完成后核对原工作区实例；端口固定绑定
项目和 token，不在每次调用时重新查找当前项目。关闭端口立即停止新
请求并压制迟到结果，关闭 Promise 幂等；仅对已经失效的会话或已切换
项目接受清理完成，其他关闭错误仍向上传递。

`artifacts/r10-ui-session-owner-v1/run-QsPWs4/result.json` 九组通过。
新增真实注册表/原生进程与生产桥接函数、视图端口组合检查，工作区
snapshot 计数为零，重复关闭及关闭后输入不增加派发，旧端口不影响
替换会话；受控异步检查确认项目切换后的结果被拒绝。既有 MCP 与
生命周期回归通过。主进程、preload、MCP 和端口的定向类型检查通过；
lint 中测试保存未绑定方法的问题已修正后通过。

此次没有运行真实 Electron IPC 或挂载 Workbench；上述是生产组件组合
及原生进程证据，不能认定窗口链路验收。后续挂载还需遵循 Game UI
输入消费/转发合同并实际检查画面，R10 验收数不变。

### 真实 Electron 轻量通道检查

冻结 `docs/testing/R10-UI-ELECTRON-BRIDGE-v1.json`，使用生产 preload、
IPC 常量、桥接函数、注册表、原生 Worker/进程及视图端口/View，运行
隔离 Electron 窗口；测试处理器校验 sender 后调用生产桥接函数，
没有启动完整 main/Workbench。证据：
`artifacts/r10-ui-electron-bridge-v1/run-cKSzhc/result.json` 与 `capture.json`。

1280×720、1920×1080 逻辑尺寸均通过。Electron 注入的鼠标按下/抬起
各完成一次、消费两次，激活 `menu:start`，没有错误或遗留输入；UI
操作中工作区 snapshot 构造计数为零。重复 dispose 后节点数为零，
继续派发键盘 DOM 事件不增加 IPC 次数。两张截图已目视检查：中文、
按钮焦点和右侧故意越界按钮的裁切正常。截图物理尺寸为逻辑尺寸的
1.5 倍，不代表完整系统 DPI 矩阵或物理键盘/鼠标覆盖。运行结束未发现
残留 native-runtime/ui-runtime 进程，执行器类型检查与 lint 通过。

保留测试失败记录：run-N708Ml 为 ESM 测试打包器错误内联 CommonJS
依赖；run-ZEpBVJ 为入口顶层等待 Electron ready 导致超时；run-NeasEH
在第一轮成功后因最后窗口关闭触发退出，第二轮加载失败。修复测试
依赖加载、ready 回调及两轮之间的退出处理后，两轮完整通过；这些
失败不能删除，也不归因于已通过的原生 UI 行为。

Workbench 挂载、普通项目清单/脚本绑定、Player 与实际 AI 创作旅程
仍未验收，本检查不增加 R10 复合验收完成数。

### 文档预览组件与 Workbench 入口

Workbench 通用源码编辑器现在识别已保存 JSON 的 `native-ui-document/1`
版本并显示 `NativeUiDocumentPreview`。只有原生运行时 running/paused
且源文件已保存、无外部冲突时可打开预览；它使用轻量命令端口，并显示
语义按钮激活结果，不自动派发玩法动作。项目、文件、源修订或游戏会话/
generation 变化会重建组件；失效或卸载时关闭其 token，迟到打开结果
也会清理。加载、错误、关闭与未保存状态有明确反馈。该入口不构成
项目清单 UI 准入或脚本绑定。

`artifacts/r10-ui-electron-bridge-v1/run-vvzAER/result.json` 通过：隔离
Electron 中实际挂载生产 React 预览组件，经生产 preload/桥/注册表/
原生进程验证 960×640、1280×720、1920×1080 三尺寸打开、按钮激活，
源变 dirty 后禁用并移除节点，卸载后清理；原有直接视图检查仍通过，
工作区 snapshot 为零。960 尺寸截图已目视检查，标题、按钮、焦点和
激活反馈正确。尝试按窗口高度压缩逻辑视口导致最小窗口的固定布局
按钮中心落在裁切区，run-BrTrAm 失败已保留；恢复 360px 逻辑预览高度
后通过，不更改夹具布局或输入命中规则。

包含 Workbench 的定向类型检查通过。新增组件及执行器 lint 通过；
Workbench 全文件 lint 仍报告原有 `onRuntimePublication` 未绑定方法
引用，非此次新增代码，未借机修改该路径。首次类型检查遗漏 Electron
全局声明文件，补入真实 `studio/electron/global.d.ts` 后通过。

尚未在完整 Workbench 实例中验证文件打开、分栏/冲突提示及切换生命周期；
当前证据覆盖生产组件及真实 IPC。完整 Workbench、玩法绑定、Player 和
AI 创作交付验收仍待完成，R10 保持原验收数。

### 完整开发版 Workbench 检查

`docs/testing/R10-UI-WORKBENCH-v1.json` 定义文档预览集成范围。
`scripts/check-r10-ui-workbench.py` 从模板创建新项目并叠加中立原生
夹具，隔离构建当前 Studio，通过实际文件树、Workbench、preload、
主进程 IPC 和原生 UI 进程运行；不重启用户客户端、不安装或发布。

最新证据 `artifacts/r10-ui-workbench-v1/run-4tnqlzjs/result.json` 和
`workbench.json` 通过六个阶段：文件树入口与运行状态门禁、真实挂载、
切换普通文档后清理、停止后清理、新游戏会话显式重开，以及 Electron
注入鼠标在完整 Workbench 中激活 `menu:start`。源码编辑器顶部与预览
底部同为 467 逻辑像素，源码编辑区高度约 232.33，无重叠。最终截图已
目视检查，原生菜单、焦点、激活反馈、源码编辑器与周围 Studio 样式正常。
定向类型检查及新增执行器 lint 通过。

run-pv0afps7 在前两阶段成功后因测试对带 Git 状态的 AGENTS 行使用
精确 title 选择器而失败，改用未变更的项目清单行检查切换。
run-6a6xp4aq 行为通过但隐藏窗口截图仍为旧项目管理器画面，不能作为
视觉通过证据；后续令隔离窗口 showInactive 并等待绘制，取得真实画面。
历史结果保留，不以 PASS 字样替代实际覆盖和截图审阅。

本次证明当前开发版文档预览链路，未覆盖完整最小窗口/分栏/冲突提示
矩阵、物理设备输入、普通游戏清单 UI 准入、玩法动作绑定、Player 或
AI 自主创作交付；P62-02 及 R10 完成数保持不变。

### 项目 UI 源目录准入

原生项目清单可显式选择
`ui: { version: "native-ui-catalog/1", source: "ui/catalog.json" }`。
目录源为 `{version:"native-ui-catalog/1",documents:[{id:"ui:menu",source:"ui/menu.ui.json"}]}`。
ID 与源路径均唯一；路径必须是项目内可移植 JSON 路径。上限为 64 份
文档、目录 256KiB、单文档 4MiB、总文档 16MiB、单文档 4096 节点。
UI 源使用严格 UTF-8 解码，不将非法字节替换成可接受的文本。

编译所得 Definition.ui 保留语义 ID、源路径、字节数和 SHA256；目录
及每份源文件进入既有依赖检查、项目修订和不可变定义缓存。UI 目录
不混入 Rust 仿真 open 协议，也不在 Tick 中读取文件。这里仅验证目录
合同及文档 version/nodes 外层结构；完整节点、父子关系、几何和布局
仍由 UI 内核在打开时验证，不把通过项目编译称为完整 UI 验证。

证据 `artifacts/r10-ui-catalog-v1/run-eQr4tk/result.json` 四组通过：
普通清单准入及内容标识、文档修改改变项目修订、不可变缓存先复用后
失效、重复项/路径逃逸/版本与字段/目录数量/非法 UTF-8 拒绝。类型检查
和 lint 通过。共享 loader 回归
`artifacts/r10-ui-session-owner-v1/run-C87vI3/result.json` 九组通过。

宿主按目录 ID 打开、清单自动挂载、脚本事件绑定与 Player 目录交付尚未
接通。现有 Workbench 文档预览仍使用显式源路径，不代表这些环节完成。
节点内容准入和所有边界矩阵亦未在此测试中穷尽，R10 验收数不变。

### 按活动会话目录 ID 打开

UI 目录现随 NativeProjectSession 的启动及场景替换提交，通过 Worker
metadata 到 NativeSessionHost。两端对外读取均复制，不暴露可变内部
目录。`runtime.ui.documents` 返回活动会话的目录，最多复制 64 项，
不读磁盘；`runtime.ui.open_document` 接受 `{id,viewport}`，仅允许
该目录声明的语义 ID。MCP、注册表和轻量 UI 分派共用这一实现。

打开目录文档时，异步源读取器对实际内容计算 SHA256，在创建 UI
进程前与编译时目录哈希比较；不同则报 `NATIVE_UI_SOURCE_CHANGED`。
不会悄悄把旧项目修订与新 UI 文档混用。成功读取后仍经过原生内核完整
节点/布局验证。替换沿用已有关闭旧 UI 的语义，失败不承诺恢复旧 UI。
显式源路径打开仍供文档预览使用，不宣称与编译项目修订绑定。

证据 `artifacts/r10-ui-session-owner-v1/run-75LY9M/result.json` 十组通过：
新增目录读取副本不可污染内部、未知 ID 拒绝、按 ID 打开、修改源字节
后拒绝、重启编译后接受新修订；真实 MCP 已通过目录发现及 ID 打开并
继续键盘激活，既有生命周期/轻量桥回归通过。定向类型检查与 lint 通过。
场景替换传递已实现，但此次新增证据未单独覆盖不同 UI 目录的切场景
矩阵。没有逐输入读取或重编译目录。

清单自动挂载、脚本事件绑定、Player 目录打包及播放仍未接通；上述
目录入口不等于这些能力，也不增加 R10 复合验收数。

### 显式按钮到脚本事件绑定

`native-ui-catalog/2` 在每份文档条目增加必填 `bindings` 数组，例如
`[{node:"menu:start",action:"input:start"}]`。清单选择和目录源版本必须
一致，动作必须已声明为 number，节点必须为源文档中的 button，单节点
只能绑定一次。`/1` 保持原语义，没有自动玩法派发。每文档绑定最多
4096 项，继承目录总字节预算。

通过 `runtime.ui.open_document` 打开的 `/2` 会话，在原生内核确认一次
激活后向下一个尚未发送的仿真 Tick 排入一个 `{action,phase:"value",value:1}`。
复用既有有序输入队列与容量门禁，不扫描全世界或逐 Tick 重编译 UI。
脚本用 `context.inputEvents()` 按 action 处理；这是所有系统可观察的
当 Tick 事件批次，不是读一次就从队列删除。不要用持有状态 `readInput()`
判断一次性激活；后续空 Tick 的 inputEvents 不重复该事件。

UI 回执返回后再次核对游戏 generation 与 UI token，避免会话切换竞态
把旧激活派入新世界。关闭、停止和切场景释放绑定。队列超限明确报错，
不自动重试；失败前 UI 自身焦点/按键状态可能已经改变，不承诺 UI 状态
与玩法队列跨进程原子回滚。显式源路径预览没有绑定，不派发玩法事件。

`artifacts/r10-ui-bindings-v1/run-U23WUT/result.json` 五组通过，真实
原生脚本依次收到两个 first 和一个 second 激活，组件得到 112，空 Tick
仍为 112；还覆盖绑定准入拒绝、源码预览无派发、256 队列容量拒绝及
重启清除输入/旧 token。类型检查和 lint 通过。`/1` 目录回归
`artifacts/r10-ui-catalog-v1/run-cPRMm6/result.json` 通过。

这接通了 Studio 目录会话到既有原生脚本输入 SDK；自动 Game 视图挂载、
Player 对应实现、完整 AI 制作旅程及性能资格仍未完成，不增加复合验收数。

## Game 视图启动目录与统一输入归属（2026-09-29）

`native-ui-catalog/3` 沿用 `/2` 的显式按钮绑定，并要求 `entry` 为已声明的
文档 ID；未知或缺失入口在项目准入时拒绝。旧 `/1`、`/2` 不隐式选择首项。
原生游戏运行后打开 Studio Game 视图，按活动会话目录自动挂载入口文档。
每个项目、session、generation 对应独立视图生命周期，资源操作继续通过
轻量 UI 桥，不引入逐 Tick 文档读取或完整 workspace snapshot。

叠加层取得输入所有权时禁用底层 canvas 的游戏键盘入口。普通按键与原生
UI 按键、主指针共享有界串行队列；UI 已消费的操作不再交给场景。未消费的
按键保持按住/释放及重复抑制；未消费的完整指针点击按原场景命中路径投递。
关闭释放已交给游戏的按键。Electron runtimeInput 可附项目/session/generation，
注册表在入队前核对，避免旧视图清理或延迟事件进入新世界；不读取整个快照。

实测证据：

- `artifacts/r10-ui-game-view-v1/run-FcUsEe/result.json`：真实 Electron 的
  960×640、1280×720、1920×1080 三档均通过自动挂载、点击隔离、按键重复/
  释放、未消费点击和卸载释放；整个轻量链没有调用 workspace snapshot。
- `artifacts/r10-ui-workbench-v1/run-lxoion_f/result.json`：完整开发 Studio
  七个阶段通过；真实鼠标点击 Game 菜单后只排入一个事件，原生脚本 x=1，
  下一空 Tick 仍为 1。已检查截图，中文标题和按钮可见。
- `artifacts/r10-ui-session-owner-v1/run-OSvIU9/result.json`：11 组通过，
  包括错误项目、session、generation 的输入拒绝及有效身份接受。
- `artifacts/r10-ui-catalog-v1/run-CqtKxY/result.json`：5 组通过，包含 `/3`
  入口准入与旧目录回归。主进程/renderer 定向类型检查和新增模块 lint 通过。

保留失败：Workbench `run-eblujbij`、`run-7ye_dxej` 点击固定布局菜单的
被裁切中心而未命中；后者几何记录明确按钮底部裁切 40px。Workbench 测试
改用适配 260px 视口的普通紧凑菜单，未改变原内核裁切规则或原始夹具。
这不是完整布局/DPI 资格验收。Player UI、脚本动态更新/切换 UI、完整 AI
旅程及性能资格仍未完成；P62-02 和 R10 总验收数不变。

## 独立包 UI 数据闭包（2026-09-29，窗口仍未接通）

此前导出器没有携带项目 UI 目录。现在单场景使用 `native-player/7`，带场景
目录使用 `/8`，通过 `ui: native-ui-bundle/1` 内嵌文档 ID、原始 UTF-8 文本、
SHA-256 和按钮绑定；`entry` 为明确文档 ID 或 null。旧包格式不能偷带 UI。
无 UI 的项目仍使用原版本。新格式兼容既有资源/音频能力，但不证明全部
组合已经验收。

导出阶段按准入时的字节数和哈希读取有界文件，拒绝变化和目录逃逸。
Player 不再依赖开发目录里的 UI JSON：冷启动通过同一 Rust UI 内核校验
节点、布局、按钮、action 类型、唯一 ID、入口与容量；多场景包的非活动
UI 文档也提前校验。UI 文档不进入高频世界快照或 Tick 传输。

`artifacts/r10-ui-player-bundle-v1/run-gU0OsT/result.json` 三组通过，普通
导出单场景及多场景包后搬走原项目路径，分别运行 Rust 原生 Player 准入。
每轮实际执行 3 项测试，无失败/跳过；覆盖哈希/绑定/版本/容量拒绝、非活动
目录损坏及新版本音频准入。TypeScript 定向类型检查和 lint 通过。
既有场景链回归实际 7 项通过，1 项依赖外部导出包的测试跳过，记录于
`artifacts/r10-ui-player-bundle-v1/scene-regression-retry.log`。首次误用文件名
作为测试过滤器运行了 0 项，保留 `scene-regression.log`，不作为通过证据。

严格 Player Clippy 未通过：依赖检查先报告 physics 126 项；`--no-deps`
进一步报告 Player 355 项，日志为
`artifacts/r10-ui-player-bundle-v1/clippy.log`。未为本次 UI 数据改动扩展清理
这些广泛告警，也不将严格静态门禁记为 PASS。

当时 Player 窗口尚无这份目录的显示/输入消费者（后续接入见下文）。包含 UI 的包启动窗口时明确
返回 `NATIVE_UI_WINDOW_NOT_IMPLEMENTED`，包括非活动场景中的 UI，避免静默
丢失。包准入通过不是独立游戏 UI 交付；下一步需要常驻窗口 UI 会话、文本/
绘制、缩放、输入归属及场景替换。P62-02、P63 和 R10 验收数保持不变。

## 单场景 Player 窗口（2026-09-29）

单场景 `native-player/7` 已接入常驻 Rust UI Session。窗口尺寸和真实系统
scale factor 转换成逻辑像素；原生 UI 内核负责布局、裁切、焦点、Tab 揭示、
滚轮和命中。UI 消费的事件不再重复进入游戏，未消费的键鼠沿既有 Player
输入队列进入原生脚本；关闭/失焦释放状态，恢复同场景存档重新建立 UI。

默认文本使用 Player 内嵌 Noto Sans SC。CPU 绘制数据仅在布局变化时重建，
焦点切换只改旧/新按钮背景，不重新生成无关文字。单次绘制数据限 262,144
个 primitive，文本生成在达到上限时停止并明确报错。当前仍沿用普通 primitive
提交链，每帧会复制缓存 primitive 到提交列表；这不是 GPU 常驻 UI 或性能资格。
文档任意字段修改、脚本动态切换 UI 尚未接通。

`artifacts/r10-ui-player-window-v1/run-czrt2s21/result.json` 是普通模板经正式
导出器生成的真实 Winit/wgpu 窗口测试。使用 posted Win32 键鼠消息（非硬件
输入），系统 DPI=144、逻辑视口1280×720、截图1920×1080；没有用浏览器缩放
代替系统 DPI。Tab/Enter 和一次按钮点击产生两次 UI 激活，W 的按下/重复/
释放只有一次有效按下，共4个输入接受并应用、0拒绝；120 Tick 后角色 x=3。
120帧里 Session 布局1次、绘制数据构建1次、焦点背景更新1次。截图已检查，
中文标题和按钮可见。这些计数不包含冷启动包准入的独立校验，也不证明
CPU/GPU帧预算或全部文本/字体/DPI组合达标。

保留失败 `run-55g03gi1`、`run-1libnvt5`：测试进程未声明 DPI 感知，注入
坐标被 Windows 再次缩放，后者记录 logical point=(270,315.333)，未命中。
测试进程采用 per-monitor-v2 后实际 point=(180,210)，与内核按钮坐标一致。
仅改变测试进程的 DPI 感知，没有更改用户显示缩放设置。

该单场景增量完成时，多场景目录 UI 仍由临时窗口门禁拒绝；后续接入见下节。
100行列表的真实窗口矩阵、双宿主动态 UI、完整 AI 旅程及性能资格仍待完成，
P62-02/P63 不结项，R10 保持1/15。

同修订定向验证：`artifacts/r10-ui-player-window-v1/unit.log` 3项通过，
覆盖保留绘制/焦点局部更新、逻辑尺寸等价、裁切和文本输出预算；
`font-regression.log` 2项字体回归通过。包准入回归
`artifacts/r10-ui-player-bundle-v1/run-qEgfIy/result.json` 通过，单场景和
多场景各执行3项、无跳过；该包测试本身不声明运行窗口。

## 多场景 Player UI 生命周期（2026-09-29）

`native-player/8` 的窗口现已消费活动场景 UI。Worker 只在初始化、成功场景
替换或存档恢复时传递 UI 文档与输入声明；普通 Tick 回执不携带 UI 源码。
恢复使用实际活动场景的源数据，不再错误地重新打开原始包入口菜单。
`Some(null)` 明确清除 UI，未替换回执的 `None` 不触发重建。新 UI Session
清除旧焦点、按键/指针状态和 shift 状态，按当前窗口尺寸与系统缩放布局。

新增 Worker 测试覆盖不同场景绑定、切到无 UI 场景、保存不重传 UI、切回
入口和恢复目标场景；控制器测试覆盖旧 Enter 按住后切换不误激活新菜单、
目标 action 绑定与清除 UI。场景回归 9 项通过、1 项导出夹具测试跳过，不能
将该跳过算作通过；UI 绘制/裁切/预算回归 3 项通过。日志在
`artifacts/r10-ui-player-scenes-window-v1/scenes-regression.log` 与 `ui-regression.log`。

普通模板经正式导出器生成 `/8`，真实 Winit/wgpu 窗口通过 UI 输入请求切换，
最终 activeSceneId 为 `fixture:second`，目标 UI 激活/消费计数不继承旧会话，
120 帧呈现、0 输入拒绝。截图已观察到第二场景标题：
`artifacts/r10-ui-player-scenes-window-v1/run-agv58kxk/result.json` 和 `menu.png`。
这是 posted Win32 输入证据；画面中的“恢复后的菜单”是夹具文字，此窗口
流程执行的是场景切换，存档恢复证据来自上述 Worker 测试。先前
`run-qmc24urk` 同样通过，但目标菜单标题未区分场景，后续修正夹具并重跑。

包准入回归 `artifacts/r10-ui-player-bundle-v1/run-wk1Fp1/result.json`：
单场景和多场景各 3 项通过、无跳过。移除临时多场景窗口拒绝门禁；旧包
版本禁止 UI、hash/绑定/容量校验保留。尚未完成真实窗口跨进程恢复矩阵、
动态脚本 UI、100 行列表窗口矩阵或性能资格，P62-02/P63 和 R10 分子不变。

补充回归：`native_persistence_window` 7 项通过、无跳过，包含失败会话恢复、
损坏存档拒绝、排队取消与关闭保存；日志为同证据目录的
`persistence-regression.log`。共享 UI 参考已更新为按安装适配器判断多场景
支持；源码及搬迁模板六种初始化通过，参考逐字节一致，证据
`artifacts/p38-project-knowledge-tMHKVk/evidence.json`。

## 100 行列表真实 Player 窗口（2026-09-29）

按 `R10-UI-PLAYER-LIST-v1.json` 使用普通模板、源码 UI 目录和正式导出器。
实际客户区 1280×720 与 1920×1080，操作系统 DPI=144（150%）；对应逻辑
视口为 853.333×480 和 1280×720。没有改变用户显示设置，也不将窗口尺寸
变化或 DPI-unaware 坐标模拟算作 100% DPI 证据。

每组执行 100 次 Tab，分别以 Enter 激活首尾；鼠标点击末尾，滚轮回到首部
并点击，再滚到末尾截图。首行事件贡献 1，末行事件贡献 100，普通游戏脚本
通过 inputEvents 得到 x=202，证明四次激活对应预期首尾绑定。
每组 210 次 UI 输入接受/消费、4 次绑定激活、4 次游戏输入应用、0 拒绝。
120 帧期间文档解析一次；两组绘制重建分别 3/2 次，布局尝试 196/195 次。
Tab 揭示与滚动仍会重算布局，这不是“所有交互恒定成本”或性能资格声明。

证据：`artifacts/r10-ui-player-list-v1/run-_ww2mkfs/result.json` 和
`run-vnjvwucs/result.json`。两张 `menu.png` 均已检查，末尾 096–100 的中文
文字显示完整、没有越出列表裁切范围。输入通过 Win32 posted messages，
不证明硬件键鼠延迟。100% DPI、字体回退、UI 开合/脚本动态更新及相应
增量成本仍待验收，不能据此勾选整个 P62-02。

扩展测试工具后的单菜单回归通过：
`artifacts/r10-ui-player-window-v1/run-xop2onlb/result.json`。
多场景窗口回归亦通过：`artifacts/r10-ui-player-scenes-window-v1/run-ev47hlpz/result.json`。

## 状态补丁到 Studio 命令与增量视图（2026-09-29）

新增 `runtime.ui.patch({token,node,fields})`，fields 为 text/visible/enabled 的
非空子集。原生内核继续承担容量、节点和状态验证；失败不改变已提交状态。
UI 会话 token 及项目所属检查沿用既有链路。此操作仅改变临时展示状态，
不写项目源文件，不改变权威游戏状态，也不会自动进入游戏存档。

原生 patch 回执现在带同一次提交的 changed nodes 和 focus。通过内部
ID 索引按最多 256 个一批观察已知变更 ID，输出上限为已有 4096 节点；
不再要求调用方另发完整 snapshot，也不在两条命令之间暴露输入交错窗口。
文本修改访问一个节点，无变化返回空增量；父级状态仅传播到其子树。
旧 host.patch 返回形状保留，新 patchProjection 暴露增量供所有权层消费。

`NativeUiView.updateState` 经真实 Electron command port 提交后原子应用
节点状态与焦点，保留其他 DOM 身份。新 subtree state consumer 上限 4096，
原有通用 patch 的 256 节点上限保留。当前 Game 视图尚无针对外部 MCP
修改的自动推送订阅；MCP 回执不等于已挂载视图自动刷新。脚本 guest SDK、
Player 的运行中字段修改和源文件持久编辑各有独立合同，不能由本次推断。

验证：

- 内核 29 项测试通过。真实管道协议及严格 UI crate Clippy 通过，证据
  `artifacts/r10-ui-observation-v1/run-tklofcgl/result.json`。
- 宿主队列/取消/修订回归通过：`artifacts/r10-ui-host-v1/run-qZv47S/result.json`。
- 所有权、严格参数、无变化增量、隐藏后按键释放、实际 MCP 补丁路径等
  12 个案例通过：`artifacts/r10-ui-session-owner-v1/run-Q7JTvo/result.json`。
- 960×640、1280×720、1920×1080 的真实 Electron 消费链通过，workspace
  snapshot 调用为 0；单文本更新恰好更新一个元素、无变化补丁不重绘、
  隐藏再显示保留全部元素身份。证据
  `artifacts/r10-ui-game-view-v1/run-4wVBlr/result.json`、`capture.json`。
  `ui-1280.png` 已检查，可见更新后的中文标题。
- 修改的 TS 模块定向 lint 和 host/owner/view 定向类型检查通过。

保留首次 `run-iWsAxm` 失败：MCP 描述已公布新命令但分发分支遗漏，补齐
后重跑通过。`run-WiUvSq` 的逻辑断言通过，但截图未等待合成帧，仍显示
旧标题；补入 DOM 文本断言及两帧等待后的 `run-4wVBlr` 作为画面证据。
这些是本次实现与执行器问题，未放宽验收条件。P62-02/P63 不结项。

## 所属会话的有界 UI 更新通知（2026-09-29）

Studio registry 现将状态补丁发布到已订阅的 Game/文档视图。新增只读
`runtime.ui.current` 查询当前 UI token 与来源，不必为取得 token 替换已挂载
菜单。通知协议 `native-ui-publication/1` 与游戏 Tick 发布分离；静止时无轮询，
不为 UI 补丁拉取整个 workspace 或 UI snapshot。

每个所属视图最多一条通知在途，收到匹配 token/sequence 的 ACK 后继续发送。
待发状态按节点 ID 合并，上限 4096 节点；合并保留各节点原来的操作序号，
不合并输入激活事件。旧 token、旧 ACK 和旧视图取消订阅不能影响新视图。
订阅早于初始 snapshot；启动期间按节点合并，初始 snapshot 淘汰更早更新。
视图对每个节点和焦点分别记录序号，迟到的输入/布局回执不能覆盖新状态，
也不会因另一节点有较新更新而漏掉独立节点的较早更新。序号在派发前预留，
上限到达后拒绝新操作。停止/切项目沿既有 token 与视图生命周期释放状态。

注意会话边界：独立启动的 Engine MCP 服务实例仍拥有独立 registry/runtime。
它可以在自己的会话中使用 current/patch，但未接入 Studio 当前运行会话的
跨进程路由，不能把“项目目录相同”当作“同一活动会话”。本次证明的是
同一 Studio 所属会话通过命令触发已挂载视图自动刷新，不声明跨进程 MCP
共享、guest SDK 或 Player 动态字段更新已完成。

验证：

- `artifacts/r10-ui-publication-v1/run-eYFmjm/result.json`：2 万次提交诊断中
  仅一条在途，未 ACK 时两节点待发状态保持有界；错误 ACK、替换及旧取消
  订阅检查通过。这是工作量检查，不是吞吐/延迟或完整内存资格。
- `artifacts/r10-ui-game-view-v1/run-HcvAyc/result.json`：三种 Electron
  尺寸通过，包括外部 20 次补丁自动刷新、逐节点乱序处理、初始 snapshot
  覆盖旧缓冲、旧状态不覆盖新布局、关闭后不复活；无 workspace snapshot。
- `artifacts/r10-ui-workbench-v1/run-7sczt9zr/result.json`：完整 Workbench
  8 阶段通过，production preload/main IPC/订阅链显示“外部补丁已送达”，
  原有节点保留，按钮仍只生成一次玩法事件。前一同视觉实现的
  `run-6krk_5y5/workbench.png` 已人工观察；最后序号预留改动后重跑通过。
- `artifacts/r10-ui-session-owner-v1/run-7ziavO/result.json`：12 个所有权、
  命令及独立 MCP 案例通过，不把独立 MCP 测试称为 Studio 会话接入。
- 定向 lint 与包含 preload、React 消费者、global.d.ts 的类型检查通过。
  类型检查使用项目的 bundler/strict/allowJs/lib 条件；初次 NodeNext 模式、
  未加载 JS 与 Window 声明的检查失败属于执行命令配置不完整，未修改生成
  协议或关闭类型检查来掩盖。初次队列参数属性不兼容 Node strip-only，
  以及测试代码嵌套引号问题均已修正并重跑。

正式性能、100% DPI、跨进程 AI 会话共享、动态 guest UI 及 Player 更新仍
未完成；P62-02/P62-03/P63 不结项，R10 保持 1/15。

### 跨进程 MCP 接入 Studio 原生会话（2026-09-29）

本增量实现上述跨进程会话共享缺口。复用 Studio 已有随机令牌、127.0.0.1
监听及活动项目校验，在独立 `/v1/runtime-tools` 端点转发明确支持的原生
运行控制和 UI 命令。独立 MCP 通过 Studio 启动配置连接当前 owner；仅路径
相同仍不构成连接。完整配置缺失、连接中断或不支持的命令直接返回错误，
不重试不确定是否已提交的操作，也不退回独立世界。项目/owner 替换后拒绝
旧操作回执；既有 lifetime 机制负责取消旧 owner 的工作。

支持范围由 `studio/runtime/native-live-tools.ts` 明列：运行、停止、暂停、
恢复、重启、输入、逐 tick/批量推进、切场景、状态/trace 及 UI 命令。
绑定模式的截图、性能和输入日志工具尚无 live adapter，明确拒绝；
`runtime.sdk.describe` 保持静态能力读取。非原生运行后端尚未接入。

当前证据：

- `artifacts/r10-live-runtime-bridge-v1/run-etMUq9/result.json`：真实 stdio
  MCP + HTTP + 原生 registry，8 组检查通过。共享 session/tick/UI token；
  输入加单步使所属世界位置恰加 1；UI patch 发布一次；错误身份、项目、
  非法连接和不支持命令拒绝；受控 in-flight owner 替换拒绝旧回执；断线
  不创建替代世界。
- `artifacts/p38-project-knowledge-j934pJ/evidence.json`：更新的宿主连接
  能力说明随 2D/3D/mixed、源码/搬迁模板 6 种初始化组合交付通过。
- `artifacts/r10-ui-game-view-v1/run-LXPcvW/result.json`：真实 Electron
  三种尺寸中，独立 MCP 发出的 20 次补丁通过 production HTTP handler、
  registry、publication、preload 到达已挂载 Game view，零 workspace
  snapshot。已检查 1280 尺寸截图中的“外部更新 19”。使用隔离测试 main，
  不将其称为完整产品 main 端点的端到端验证。
- `artifacts/r10-ui-workbench-v1/run-mbndkcmc/result.json`：完整产品构建及
  Workbench 原有 8 阶段通过，验证 main/preload 集成回归；此门禁的修改
  来自同进程命令，不重复算作完整产品 AI 启动连接证据。
- `artifacts/r10-ui-session-owner-v1/run-a0kEyT/result.json`：独立 MCP 与
  UI 所有权原有 12 项回归通过。定向 lint 与含 main/MCP 的类型检查通过。

隔离视图门禁后新增的 token-only 配置拒绝分支由最后 bridge 检查和产品
构建覆盖；此前视图证据的源码哈希保留，不宣称字节完全相同。
这些是功能与隔离证据，不是正式性能、完整产品 AI 会话创建或交付验收。
100% DPI、动态 guest UI 和 Player 动态更新仍未完成，R10 保持 1/15。

### 实时桥接传输边界（2026-09-29）

客户端在发起网络请求前检查编码后的 256 KiB 上限，原生端点在发出成功
回执前检查 4 MiB 上限；客户端仍独立限制接收量，防止旧端点或不兼容端点
发回过大内容。接收端验证 JSON 成功/错误信封，缺少成功值、错误字段类型
不正确等情况明确拒绝。响应中断/取消不会触发重试或独立世界回退。

限制针对传输字节，不声称消除 owner 构造结果和 JSON 编码前的内存占用。
超大回执、断线和取消可能发生在操作已提交之后，错误不构成回滚凭证；
调用方应重新观察会话再决定下一步。30 秒超时保留，当前测试没有等待完整
超时期限，不能将主动取消测试当作超时计时证据。

- 冻结断言：`docs/testing/R10-LIVE-RUNTIME-BRIDGE-FAILURES-v1.json`。
- `artifacts/r10-live-runtime-bridge-failures-v1/run-vCmFH0/result.json`：
  10 组真实 HTTP 检查通过，包括精确字节边界、超额拒绝、错误信封、响应
  中断、提交后取消、预先取消及原有 asset 路由兼容。用受控 owner/故障
  端点隔离传输行为，不作为真实游戏执行或回滚证据。
- `artifacts/r10-live-runtime-bridge-v1/run-7uptjB/result.json`：真实原生
  registry + MCP 的 8 组共享会话、状态修改和隔离回归通过。
- 定向类型与 lint 检查通过；初次测试计数变量触发 TS7022，补充明确的
  数值类型后重跑通过，未修改产品类型规则。

此增量不改变验收计数；尚未证明桥接并发容量、完整产品 AI 会话创建、
正式延迟或内存资格。

### 产品 main、原生启动器与打包 MCP（2026-09-29）

抽出 `engineMcpLaunch`，由 Codex 管理器和开发验收共同生成相同的原生
启动器、运行程序、打包 server、项目参数及认证环境配置。令牌仅通过
主进程/子进程环境传递，不向 renderer 或结果报告暴露。审批模式沿用
原有配置，没有新增审批绕过。独立验收仍不调用模型服务。

完整 Workbench 验证发现原生 `runtime.read_state` 只在 live bridge 有
特殊处理，普通命令入口却拒绝。已将无参数状态读取归入 NativeStudioRuntime
的同一命令实现，移除 bridge 特例；状态读取不推进 Tick。

- 冻结范围：`docs/testing/R10-LIVE-RUNTIME-PRODUCT-v1.json`。
- `artifacts/r10-ui-workbench-v1/run-x2qqgt7j/result.json`：完整产品构建、
  product main HTTP、原生 `aigame-mcp`、打包 server、preload 和实际 Game
  视图共同通过 9 阶段验证。两端 session/token 一致；MCP 修改标题可见，
  原节点保留；UI 激活后 x 从 1 变为 2，再推进一 Tick 仍为 2，Workbench
  读取到相同状态。子进程正常退出、游戏停止均有断言。记录源码、实际
  bin 工具及构建产物哈希，并验证执行前后未变化。
- 同视觉实现 `run-yesxfgbl/workbench.png` 已人工检查标题“MCP 已连接当前
  游戏”；最终运行只补强退出断言和产物哈希，未改变 UI 实现。
- `artifacts/r10-live-runtime-bridge-v1/run-Rxsy2e/result.json`：独立 stdio
  MCP + 原生 owner 的 8 组功能与隔离回归通过。定向类型和 lint 检查通过。
- 首次 `run-e9tiwfb9` 失败于旧验收模式跳过 Broker 启动及项目未就绪，
  已启用真实产品端点并延后获取连接；`run-hgrtv90g` 暴露上述 read_state
  不一致。失败记录保留，未绕过问题或移除断言。

本证据覆盖产品连接链，仍不证明真实模型自主制作/修复、正式安装包、
并发/延迟/内存资格或 guest UI 与 Player 动态状态更新。P59-04、P62-02、
P62-03 未结项，R10 保持 1/15。

### 原子多控件状态提交（2026-09-29）

为游戏脚本同 Tick 更新多个控件补齐共有提交基础：Rust `Session.patch_states`
最多接收 256 个不同节点，先验证全部节点、文本和最终总文本预算，再计算
受影响子树的并集，最后一次性修改源状态、展示状态与交互状态。文本预算
仍为 65536 UTF-8 字节，允许在同一事务内从一节点移至另一节点，不以中间
状态超额拒绝合法最终状态。非法/重复 ID、panel 文本、超额整批拒绝。

父子补丁按源节点拓扑顺序计算最终继承状态，与请求顺序无关；重叠子树
只访问一次，无关分支不遍历。已有单节点 patch_state 复用同一事务，保留
原单节点错误及返回语义。不重新解析源或运行全量布局，不复制完整文档。
相同值的批次为零节点工作，返回空增量。

内部 `native-ui-session/1` 新增 `patch_batch` 操作；它在现有 session/revision
检查后原子提交，一个有效批次最多增加一次 revision，再观察并返回实际
变化节点。TS `NativeUiHost.patchBatchProjection` 在单个有界队列槽内执行，
提前校验容量/重复键并复制调用参数，提交后修改调用方对象不会改变请求。
这尚不是公开 guest SDK 或 AI 工具，也未接入游戏组件到展示的状态通道。

证据：

- `docs/testing/R10-UI-ATOMIC-STATE-BATCH-v1.json` 冻结界限与断言。
- `artifacts/r10-ui-source-patch-v1/run-e8pbalhe/result.json`：33 项内核
  测试，0 失败/忽略/过滤，严格 Clippy 通过，源码前后哈希一致。含失败后
  按下/释放仍可激活、父子顺序一致、预算转移、4096 节点中仅更新 256 个，
  第 257 项拒绝和既有单节点回归。bin/doc-tests 的零测试不计通过数。
- `artifacts/r10-ui-host-v1/run-yn5sx0/result.json`：重建真实 ui-runtime
  后的宿主检查通过，新增一次修订、两节点投影、晚到非法节点整批拒绝、
  参数隔离和同值零工作。定向 TypeScript/lint 通过。
- `artifacts/r10-ui-session-owner-v1/run-iCeoh3/result.json`：既有 UI
  所有权、命令与独立 MCP 的 12 项回归通过。
- 初次严格检查分别在 `run-fmnx62zz`、`run-gl8cxhea` 指出 panic 文档和
  函数长度问题；拆分验证阶段、移除 expect 并提取协议字段转换后通过，
  未禁用检查。对应测试当时均已通过，整组仍保留 FAIL。

下一步仍需版本化游戏状态绑定、脚本权限/存档/回滚与 committed delta
接线，以及 Studio 和 Player 消费者验证。本增量不能计 guest 动态 UI、
完整 P62-02 或正式性能通过，R10 保持 1/15。


### 游戏 UI 状态增量通道（2026-09-29）

新增显式 `presentation-components/4`：保留 /3 的动画、音频和渲染类型，
额外选择精确类型 `ui:state`，不选择整个 ui 命名空间。Rust producer、TS
投影、session 与 host 的显式选项已接通；默认 Studio 仍使用 /3，直到
游戏状态绑定与消费者完成。/1–/3 行为不变，完整检查点仍保留全部权威状态。

冻结断言：`docs/testing/R10-NATIVE-UI-SELECTION-v1.json`。
真实 debug 原生宿主证据：

- `artifacts/r10-native-ui-selection-v1/run-3fjT8B/result.json`：四版本各
  128 个空闲 Tick 无组件记录，提交值投影、失败 Tick 回滚、全量检查点
  跨策略一致及四次新进程恢复通过。输入源与二进制前后哈希一致。
  该夹具直接构造 compiled program，不证明引擎 UI schema 或普通项目准入。
- 同目录 `rust-tests.log`：4 项增量策略测试通过，0 失败/忽略，273 项过滤；
  包含 UI 类型替换后的 tombstone 与旧版本隔离。
- `artifacts/r10-native-audio-selection-v1/run-P4eG0c/result.json`：2D、3D、
  mixed 四版本共 12 组，/4 保留音频投影、恢复与空闲零工作。
- `artifacts/r10-native-selected-delta-v1/run-naaCeR/result.json`：旧版增量、
  回滚及恢复回归通过。未知版本拒绝夹具更新为尚不存在的 /5。
- 定向 TypeScript 和 lint 通过。整个 script-host 严格 Clippy 未通过：
  physics 依赖报告 126 个既有 lint 错误，未关闭检查或计为通过。

新夹具初次把代码写进模块路径，受到 SDK_SCHEDULE_INVALID 拒绝；随后
补齐对象投影初始化，最终通过。失败运行目录保留，未将其计为成功。

剩余：引擎所有的 UI 状态 schema、文本总预算、source 绑定、权限与存档
及 Studio/Player 窗口消费。当前只交付增量通道，不计 guest UI、P62-02
或性能资格通过。R10 保持 1/15。


### 原生 UI 状态与文本预留校验（2026-09-29）

新增内部注册表 `native-registry/3`，在 /2 的对象状态 Prefab 基础上要求
`uiBindings` 数组。每份文档声明 `id`、`staticTextBytes` 和
`bindings: [{node,key:{object,component},maxTextBytes}]`。最多 64 份文档，
每份最多 4096 个不同节点；静态字节加所有预留不得超过现有 65536 UTF-8
字节。同一组件绑定多处取最小额度，不把额度放入可写组件字段。每次写入
通过键索引校验，成本 O(log B)，B 为不同绑定组件数；不扫描全部文档。

状态 schema 约束只在 /3 启用，旧注册表拒绝附带该元数据；旧版原有类型语义
保留。`ui:state` 必须使用 `schemas/native-ui-state-component.json` 的字段
及默认值，状态版本固定 `native-ui-state/1`，只有 text、visible、enabled
可按既有权限写入。绑定身份不可由字段重定向；未绑定 ui:state 或已绑定
键改用其他类型被拒绝。注册表修订包含预留源，预算变化不复用旧修订。
组件存储自身的字节上限仍适用，预留不是绕过全组件容量的许可。

同一校验器覆盖首次加载、单写/批写、Tick 回滚和检查点恢复。多个文档
可以共享一个状态；各文档额度独立预留，避免只校验单个文本而导致合计
超额。源节点是否存在、是否为 panel、静态文本与声明一致，需要下一步
项目编译器核对；本次未把信任声明直接当作真实文档对应关系。

证据：

- `docs/testing/R10-NATIVE-UI-STATE-BUDGET-v1.json` 冻结来源、预算及范围。
- 原生库 `cargo test --locked -p ai-game-script-host --lib`：274 通过、
  0 失败、6 忽略、0 过滤。忽略项为需单独夹具的动画跨端测试，不计通过。
  新增三项 schema 测试覆盖 UTF-8、原子拒绝、版本、身份和预算修订。
- `artifacts/r10-native-ui-selection-v1/run-UScXMO/result.json`：重建 debug
  宿主后四种增量选择全部通过。真实 QuickJS 在修改 visible 后写入
  17 字节到 16 字节额度，整个 Tick 拒绝且检查点不变；伪造超额检查点
  在新进程恢复时拒绝，合法检查点仍可恢复。每种模式 128 空闲 Tick
  无组件增量，源码/二进制哈希前后相同。前一次相同语义运行 LsgGqH
  保留，但最终证据以格式整理后重建的 UScXMO 为准。
- 定向 TypeScript 与 lint 通过。本次没有重跑已知受 physics lint 阻断的
  严格 Clippy，也没有声称其通过。

仍是 compiled-program 层交付：项目 UI catalog、普通模板、UI source
对应校验和 Studio/Player 展示尚未消费该状态；不计完整 guest UI、
P62-02 或性能资格。R10 保持 1/15。


### 项目源中的 UI 状态绑定（2026-09-29）

`native-ui-catalog/4` 在 /3 的每份 document 增加必填
`stateBindings: [{node,key:{object,component},maxTextBytes}]`，仍要求 entry
与按钮 bindings。`native-ui-state-source.ts` 从实际节点计算未绑定文本
UTF-8 字节数，编译成注册表 /3 的 uiBindings；作者不能提交静态总量。
需要具备对象状态注册表的原生项目（/5–/8）；旧 catalog 字段语义保持不变。

编译器验证源文本总量、节点身份/重复、panel 零文本额度、初始源文本额度、
组件存在/类型/初值和共享状态的最小额度。引擎安装 ui:state schema，拒绝
项目覆盖。额度与文档源参与项目修订，既有写权限继续约束脚本。布局几何
仍由 UI 内核验证，本增量不冒充完整布局源验证。

`artifacts/r10-native-ui-state-source-v1/run-EXebpw/result.json`：17 类
检查通过，包含正常项目编译后真实原生脚本更新到“分数1”、检查点恢复
重放相同、无 writer 权限时失败且状态不变、静态 UTF-8 计算、总预算、
重复/缺失/错误类型、共享最小额度、版本隔离和 schema 覆盖拒绝。输入
文件、源码和 debug 宿主哈希前后相同。测试创建完整项目元数据后进入
Studio runtime；早期 BvOVLR 缺 project.aigame.json 的夹具失败保留。
最初 TypeScript unknown 类型访问已修正，最终定向 tsc/lint 通过。

旧版 catalog 回归：`artifacts/r10-ui-catalog-v1/run-YJjpzb/result.json`。
冻结断言：`docs/testing/R10-NATIVE-UI-STATE-SOURCE-v1.json`。

展示消费者尚未完成，故状态绑定文档在 Studio 的 openUiDocument 返回
NATIVE_UI_STATE_PRESENTATION_UNAVAILABLE；Player 导出返回
NATIVE_UI_STATE_DELIVERY_UNAVAILABLE。上述真实宿主/导出拒绝均已验证，
不允许忽略绑定后输出仅含旧文本的画面。直接源预览仍是既有不绑定状态
的源预览。后续接通 committed delta → UI 原子补丁及 Player 消费后移除
这两个临时拒绝；当前不计完整 guest UI 或 P62-02，R10 保持 1/15。


### 已提交 UI 状态的增量投影（2026-09-29）

`NativeUiStateProjection` 建立组件键→目标节点、对象→绑定键两个索引，
只读取变更的绑定组件或受对象变化影响的成员。共享状态一次读取后分发；
节点结果保持不可变，仅实际 text/visible/enabled 变化进入按 document/node
合并的 journal。队列容量由源绑定节点总数界定，相同节点的新值覆盖旧值；
空闲 drain 返回 undefined。冷启动/请求 snapshot 才构造整份文档的状态数组，
普通 Tick 不解析源、不跑布局、不扫描无关 UI 节点。

NativeProjectSession 在全量或 /4 选择下创建投影，提交 world delta 后更新；
恢复或场景替换构造新投影，首次 drain 标记 replace，close 的前后清理均
释放它。/1–/3 不创建 UI 状态投影。缺失组件及禁用成员输出不可见/不可用；
对象有效 enabled/visible 参与结果。初始、恢复和 scene replacement 路径均
已接线，但本次尚未覆盖真实跨场景窗口及父子对象可见性变化旅程。

冻结：`docs/testing/R10-NATIVE-UI-STATE-PROJECTION-v1.json`。
`artifacts/r10-native-ui-state-source-v1/run-vYiCtT/result.json` 有 19 类
检查：100 节点/两文档共享组件，初始转换计数 1；无关组件变化为 0；
两次未消费更新仍只有 100 条 pending；同值无新节点变化，禁用、删除、
重新添加及不可变返回通过。真实项目运行后得到“分数1”，恢复重建初始
投影并可重放，128 空闲 Tick 无新增转换/节点工作，writer 拒绝无增量。
这些是工作计数及正确性，不是 CPU/端到端时延资格。

`artifacts/r10-native-audio-selection-v1/run-mOu3UC/result.json` 的 12 组
音频投影/恢复回归通过；定向 tsc/lint 通过。输入源码与二进制身份见各
运行目录 inputs.json，检查前后哈希一致。

剩余 Worker 传输、宿主消费、UI 原子补丁和 Player 展示。之前的两个
展示/导出拒绝仍有效；本次没有把 UI 投影称作窗口画面完成，也没有计
P62-02 或性能资格。R10 维持 1/15。


### UI 状态 Worker 增量传输（2026-09-29）

`native-worker-ui-state/1` 接通 session projection → Worker presentation →
NativeSessionHost。首帧/恢复携带源文本预算和完整绑定节点，后续只携带
journal 增量。空闲返回 undefined，无额外 UI 行传输。宿主按节点合并
待消费变化，并提供冷路径文档 snapshot；尚未消费到 Studio UI 内核。

每条补丁绑定 session/execution、递增 epoch 和 serial/baseSerial。
会话替换增加 epoch，清空 UI 保留代际进度，旧 reset 不能重新安装。
同代际不能倒退 Tick 或重复序号。完整验证节点集合、重复、文本 UTF-8
额度及字段类型后再改宿主数据；错误保留前一份 UI 状态。宿主最终关闭
清理 UI decoder；Worker dispose 重置 encoder，遵守既有 worker lease 生命周期。

冻结断言：`docs/testing/R10-NATIVE-UI-STATE-BRIDGE-v1.json`。
`artifacts/r10-native-ui-state-source-v1/run-yuD1sk/result.json` 含真实
Worker 初始“初始”→脚本“分数1”、128 空闲 Tick sentNodes 不增加、恢复
replace 及关闭清理。直接 decoder 检查 6 类非法补丁的原子拒绝、重放、
Tick 倒退、旧 epoch、清空后新代际和不可变返回。该运行保留现有 20 类
项目/投影/Worker 检查；源码/宿主哈希前后一致。

音频共享通道回归 `artifacts/r10-native-audio-bridge-v1/run-Tw1o5L/result.json`
为 2D/3D/mixed 两轮共 6 组通过，含 idle、restore、发布恢复；随后仅将
新 UI decoder 的 apply 命名改为 accept 以消除 lint 对 Function.apply 的
误判，UI 完整定向检查重跑通过。TypeScript 检查通过，最终定向 lint 通过；
未禁用规则，也未把最初 lint 失败计为成功。

未完成：宿主到 UI 内核的文档级原子提交、真实窗口发布、Player UI 状态
消费及物理输入/性能资格。因此 Studio/Player 的状态绑定展示拒绝仍保留，
不能把传输通过计为画面通过。R10 维持 1/15。


### Studio 权威状态到 UI 内核与发布（2026-09-29）

内部 `patch_document` 与 Rust `patch_document_states` 提供 4096 节点单次
原子提交，复用既有预检、子树并集和交互提交。`patch_batch` 仍限 256；
总文本仍限 65536 UTF-8 字节，不拆成多个可见批次。NativeUiHost 和 owner
保留同一个有界操作队列与 token/sequence 校验。

Studio 默认消费 /4 增量选择。打开 catalog/4 文档后，在返回前将最新
权威状态投影到 UI 内核；Tick 提交后将 journal 中当前文档变化提交一次，
随后沿既有 native-ui-publication/1 发布实际变化节点。无视图时仍清空
已消费 journal，冷打开读取宿主保留的最新状态。UI 替换/关闭时旧更新
不影响新 owner；初始 open 若被取代则返回 stale，而不是返回无效 token。

绑定节点不再允许 runtime.ui.patch 临时覆写；同一绑定文档的静态文本
也须修改源并重新编译，防止临时增加文本打破预留预算。未绑定节点的
可见/启用状态及直接源预览继续使用既有规则。Player 状态交付拒绝仍保留。

证据：

- `docs/testing/R10-NATIVE-UI-STUDIO-COMMIT-v1.json` 冻结本段范围。
- `artifacts/r10-ui-source-patch-v1/run-jdps9gur/result.json`：33 内核测试
  0 失败/忽略/过滤，严格 Clippy 通过。4096 节点原子提交、4097 拒绝、
  同值零访问与旧 256 限制已检查。初次 run-3oszxmhz 因 doc_markdown
  失败保留，补文档标记后通过，没有关闭规则。
- `artifacts/r10-native-ui-state-source-v1/run-bImvZa/result.json`：普通
  项目→QuickJS→Worker→Studio→真实 ui-runtime 更新为“分数1”，发布
  回调含相同值，空闲推进没有新发布；绑定状态和静态文本临时覆写被拒。
  同一运行还覆盖真实 UI 进程 4096 节点单次回复、同值 revision 不变、
  4097 拒绝、旧批量 257 拒绝。含全部 21 类检查，输入/二进制前后哈希
  一致。最初推进夹具未携带 session/generation/tick 受到冲突拒绝，改为
  使用当前身份后通过，没有放宽产品身份检查。
- `artifacts/r10-ui-host-v1/run-6uEMzn/result.json` 和
  `artifacts/r10-ui-session-owner-v1/run-2HNerB/result.json` 通过既有宿主、
  所有权和 MCP 回归；最后增加静态文本预算保护后重新执行上述完整状态
  链路。最终定向 tsc/lint 通过。

本段完成的是 UI 内核与发布回调，不是实际 Electron DOM/窗口图像验收。
后续应验证真实窗口显示、关闭/重开/恢复竞态与输入，再接 Player 状态
消费。不能据此计完整 P62-02 或性能资格，R10 仍 1/15。


### 真实 Electron 中的脚本状态 UI（2026-09-29）

扩展隔离 Electron gate，沿用生产 preload、NativeGameUi、发布/ACK、
Studio owner 和连接的 MCP。新增普通 /5 场景与 catalog/4：切换后显示
权威初始文本，再经两次 MCP step_tick 触发真实脚本更新，窗口显示
“脚本界面 · 第0帧”和“脚本界面 · 第1帧”。两次更新都保持原 DOM 元素
身份；8 空闲 Tick 保持文本；卸载后重开取得最新值。

证据：`artifacts/r10-ui-game-view-v1/run-B1YIGv/result.json` 和 capture.json。
既有 960×640、1280×720、1920×1080 三组逻辑尺寸的源预览、输入、外部
发布回归仍通过；新增状态场景为 1280×720 逻辑尺寸。0 workspace snapshot、
无 renderer 错误，来源和构建产物哈希前后相同，进程退出码 0。
已查看 `script-state.png`：中文文本显示清晰，截图为本机 150% 比例下的
1920×1080 像素。右侧裁剪控件来自既有边界夹具，未改变源布局。
此处没有把 DPI 比例截图当作 100% DPI 测试，也没有把 Electron 注入输入
当作物理 OS 输入时延。隔离 gate 不是完整 Workbench 安装包资格。

冻结断言：`docs/testing/R10-NATIVE-UI-ELECTRON-STATE-v1.json`。
定向 tsc/lint 通过。原生 gameplay UI 技能参考已记录 catalog/4 写法、
自动安装 schema、writer 权限、UTF-8 额度、不可临时覆写边界及 Player
仍拒绝交付；`artifacts/p38-project-knowledge-2YSTbI/evidence.json` 的源码
和搬迁模板共 6 种初始化通过，不作为真实模型任务通过。

下一步为 Player 状态绑定包与运行时消费，并补关闭/重开/恢复竞态与完整
跨端资格。P62-02 和 R10 复合验收仍未完成，R10 保持 1/15。

### Player 已提交 UI 状态消费（2026-09-29）

Player 新增显式 `native-ui-bundle/2` 冷准入：源节点、静态文本和绑定额度
必须与 `native-registry/3` 一致；保留源哈希、布局和按钮校验。注册表存在
绑定时，不允许删除源绑定并退回 /1 绕过一致性检查。

常驻投影按组件键和对象建立反向索引；同一状态绑定多个文档/节点只读取
一次，待发布记录按文档/节点合并。成功 Tick 后随有界 Worker 回执发送
类型化变化；窗口只提交当前文档的变化，并在原子补丁前检查节点和 UTF-8
额度。空闲帧及同值更新保留现有画面缓存。初始化与恢复从已提交世界重建，
失败 Tick 不更新派生 UI。此内部消息复用 Worker 的顺序及生命周期控制，
不开放 ECS 或窗口句柄给脚本。

冻结检查为 `R10-NATIVE-UI-PLAYER-SOURCE-v1.json`、
`R10-NATIVE-UI-PLAYER-STATE-v1.json`；执行入口为
`scripts/check-r10-native-ui-player-state.ts`。普通项目导出仍明确拒绝
catalog/4；此增量先贯通编译程序到 Player 消费，不代表普通交付、实际 GPU
图像、物理输入时延或性能资格。下一步应接通导出并验证独立 Player 状态
更新和恢复画面，而不是提前勾选 P62-02。

当前证据：`artifacts/r10-native-ui-player-state-v1/run-8ZNksw/result.json`
及同目录 cargo.log，13 项通过、0 失败、1 项普通导出夹具测试跳过、253 项
被定向过滤。已检查真实案例输出：100 节点/2 文档共享状态只转换一次；
128 空闲 Tick 无 UI 行或渲染快照；组件及对象启停、删除、合并、同值更新、
脚本失败回滚、检查点恢复、启动缺行/重复行、窗口补丁原子拒绝通过。
源码与依赖哈希前后相同；定向 TypeScript 检查和 lint 通过。

保留失败记录：首次新增集成夹具漏填 `op`，导致 `NATIVE_PLAYER_PROGRAM_INVALID`，
修正后重跑通过；更早未指定主二进制的 cargo test 被既有 `player-save-probe`
测试入口的 `crate::native_player` 引用错误阻断。上述定向通过不声称修复了
该探针入口，也不将跳过项计入交付通过。R10 仍为 1/15。

### 普通导出与真实 Player 动态界面（2026-09-29）

普通导出已接通 catalog/4：将精确源文本、哈希、按钮及状态绑定嵌入
`native-ui-bundle/2`，共享注册表仍为 /3。旧 catalog 保持 bundle/1。
修复场景目录冷准入仍调用旧版 UI 校验的遗漏，使未激活场景也使用相同
源/注册表一致性检查。本段取代上一增量的“普通导出明确拒绝”限制；安装
中的旧 Player 不会因此自动获得新格式支持。

冻结断言：`docs/testing/R10-NATIVE-UI-PLAYER-DELIVERY-v1.json`。
证据如下：

- `artifacts/r10-ui-player-state-bundle-v1/run-YgXrDI/result.json`：普通项目
  单场景和场景目录包各运行 4 项 Rust 测试，均 0 失败、0 跳过；移动原
  源码目录后仍可加载，真实脚本更新后的状态也进入窗口消费者。
- `artifacts/r10-ui-player-state-window-v1/run-nat0p3b4/result.json`：隔离
  debug Player、真实 Winit/wgpu 窗口、120 Tick/120 帧；显示
  `Player · 脚本状态 1`。UI 解析 1 次、布局 1 次、画面重建 3 次；
  6 次 UI 事件、2 次激活、4 条权威输入全部应用，0 拒绝。已查看
  `menu.png`，中文与按钮清晰；右侧裁剪来自既有边界夹具。实际 150% DPI、
  1280×720 逻辑视口、1920×1080 截图，不能记为 100% DPI 或物理按键时延。
- `artifacts/r10-ui-player-bundle-v1/run-4cpbaQ/result.json`：旧静态包
  单场景/场景目录回归通过；同样各 4 项、0 跳过。
- `artifacts/r10-native-ui-player-state-v1/run-y3DVbC/result.json`：13 项
  定向 UI 回归通过，普通导出参数化测试在此命令中跳过，由以上专属导出
  检查提供运行证据，不能将两者计数混为同一次全通过。
- `artifacts/r10-native-ui-state-source-v1/run-i0MUGt/result.json`：21 组
  来源、权限、Worker、Studio 状态检查通过，原导出拒绝断言改为保留绑定。

首轮失败保留在 `run-weJIN5`（场景目录旧准入）和 `run-vhw4uqvu`（窗口
夹具升级到内置类型后漏 `render:shape2d.shape`）；修复共享入口及夹具必填
字段后重跑，未放宽合同。源码/依赖哈希前后匹配，窗口证据记录包和实际
二进制哈希。定向类型/lint 检查通过。更新的游戏 UI 技能参考经
`artifacts/p38-project-knowledge-wOAuGU/evidence.json` 的 6 种初始化验证。

仍缺新进程磁盘恢复后的动态 UI 图像、完整关闭/重开/恢复竞态、性能与
跨端完整资格；此处不是 P62-02 复合项通过，R10 保持 1/15。

### 动态 UI 的新进程磁盘恢复与画面（2026-09-29）

新增普通源项目夹具 `fixtures/r10/native-ui-persistence/game.ts`，使用
安装模板的 `NativeContext` 类型、普通字段写入及持久化 mailbox。冻结
断言位于 `R10-NATIVE-UI-PLAYER-PERSISTENCE-v1.json`；执行入口为
`scripts/check-r10-ui-player-persistence.py`，没有为此改动运行时保存语义。

证据：`artifacts/r10-ui-player-persistence-v1/run-t26r1alz/result.json`。
同一个 catalog/4 导出包移走原源码目录后，三轮各运行三个独立 Player：

1. writer 收到 missing、saved，在 Tick 2 保存“已保存 · 中文状态”，
   继续至 Tick 6，实际画面显示“继续运行 · 第5帧”。
2. 新进程 restored 从磁盘加载，停在 Tick 2；未执行后续回调即显示保存
   文本。当前 UI 解析 1 次、画面重建 1 次。
3. 另一个新进程 continued 从同一存档继续至 Tick 6；脚本消费保存完成
   回执并断言恢复文本，再更新 UI。最终语义画面及文本与 writer 相同。

九个进程均退出 0、捕获真实 wgpu 画面；每轮进程及 session 身份不同，
两个读进程均不改写存档字节。包、二进制、源码及依赖哈希保持一致。
已查看第一轮 restored.png 和 continued.png，保存文本和继续文本均清晰，
按钮和原边界裁剪布局保持一致。其余轮次保留截图及哈希，未将截图存在
等同于逐张人工视觉验收。定向 SDK 类型检查与 lint 通过；最初未标注
上下文类型的夹具在 lint 报 TS7006 后补齐类型，最终上述证据已重跑。

这补齐单场景动态 UI 的新进程磁盘恢复画面；尚未证明跨场景动态 UI、
损坏存档、完整恢复竞态或性能资格。解析/画面重建计数为当前挂载会话
计数，不是整个进程生命周期累计。P62-02 与 R10 状态仍不升级。

### 跨场景动态 UI 的新进程恢复（2026-09-29）

在同一普通导出流程增加入口和第二场景脚本，选择 persistence mailbox/2。
第二场景使用不同的 UI 文档、状态节点、组件及按钮动作：`ui:second`、
`second:title`、`instance:second-ui`、`input:next`，以检测旧场景残留。
Player 的显式窗口诊断增加当前文档和动作绑定；没有增加每 Tick 诊断传输。

冻结断言为 `R10-NATIVE-UI-PLAYER-SCENE-PERSISTENCE-v1.json`，入口为
`scripts/check-r10-ui-player-persistence.py --scenes`。证据
`artifacts/r10-ui-player-scene-persistence-v1/run-tzwtnvnj/result.json`：
三轮各三个真实 Player 进程均通过，writer 的回执为 missing→switched→saved，
两个新 reader 均直接 loaded 到第二场景。Tick 2 显示“第二场景 · 已保存”，
Tick 6 显示“第二场景 · 第5帧”；writer 与 continued 语义画面一致，读进程
不改写存档。全部运行的活动场景、当前文档、状态节点和动作绑定均匹配
第二场景，挂载后的焦点为空、激活计数为零。

已查看第一轮 restored/continued 的实际 GPU 截图，中文及按钮清晰。九张
截图、进程/session 身份、包/二进制/源码哈希均归档；定向 SDK 类型检查
与 lint 通过。此门禁没有投递恢复后的按钮输入，不将绑定报告当作实际
激活证据；损坏存档、关闭/恢复竞态和完整性能资格仍待补齐。

修改后的单场景三轮/九进程回归通过：
`artifacts/r10-ui-player-persistence-v1/run-qmy1_php/result.json`。
`artifacts/r10-native-ui-player-state-v1/run-TVFOje/result.json` 的 13 项
定向 UI 回归也通过，包含既有静态 UI 的持键/焦点替换及无 UI 场景清除；
1 项需导出路径的测试在该命令中跳过，不记作本次通过。保持 R10 1/15。

### 恢复后的窗口输入与非法 UI 存档（2026-09-29）

冻结断言：`R10-NATIVE-UI-PLAYER-RESTORE-INPUT-v1.json`。普通第二场景
脚本现在消费 `input:next` 并记录激活次数；无输入时保持既有存档/续跑
夹具行为。`check-r10-ui-player-persistence.py --scenes --input` 每轮
增加一个加载存档后的窗口进程：先确认 loaded 回执和第二场景，再暂停，
投递 Tab/Enter 与指针点击，并投递旧场景 W 键作负例，随后续跑至 Tick 120。

`artifacts/r10-ui-player-restore-input-v1/run-2kqgkbf6/result.json` 通过：
三轮共 12 个独立 Player 进程，包括原三类恢复/续跑回归。三个输入进程
均为 2 次按钮激活、6 次消费事件、2 条接受/提交/应用的 `input:next`，
队列峰值 2、0 拒绝/取消、审计未截断；旧 W 键不产生额外权威输入。
最终 UI 均为“第二场景 · 输入2”，存档字节保持不变。已查看第一轮
input.png：中文状态及焦点按钮清晰。输入通过限定 PID 的 Win32 消息
投递，实际 DPI 144；没有把消息测试当作物理 OS 输入或输入到画面时延资格。

`artifacts/r10-native-ui-player-state-v1/run-A5K1O5/result.json` 的 13 项
定向回归通过（1 个参数化导出测试仍跳过）。新增非法存档断言在真实
NativePlayer 中验证：破损 JSON 返回 `SAVE_CORRUPT`；完整性合法但绑定
文本 129 字节超过源额度 128 的检查点也拒绝。两次拒绝后，当前 UI、会话
身份、待发布 UI 日志保持不变；恢复有效原文件后 load 成功且下一 Tick
可更新到“得分1”。该非法存档检查是 Player API 层，不是窗口 F9 恢复流程。

定向类型检查与 lint 通过；源码/依赖、包及运行二进制哈希归档。此增量
补上恢复后真实窗口消息链和 UI 存档准入原子性；完整关闭/恢复竞态与
性能资格仍未完成，不升级 P62-02 或 R10 复合验收状态。


## Player 节点绘制复用（2026-09-29）

按 `R10-NATIVE-UI-PAINT-CACHE-v1.json` 为每个 UI 节点保留绘制片段。
键覆盖文本、边界、裁剪、类型、启停、视口和焦点；隐藏节点释放片段，
文档替换重新建立缓存。焦点快速改色同步缓存，输出仍受 262144 图元上限约束。

诊断基线 `artifacts/r10-ui-paint-cache-v1/baseline.log` 中，单标题更新
生成 4 个节点；实现后为 1，128 次同值更新无额外生成。基线未单独归档
旧源哈希，因此仅作工作计数诊断，不作正式性能资格。定向检查
`artifacts/r10-native-ui-player-state-v1/run-ADJ6wB/result.json`：15 通过、
0 失败、1 个需外部导出输入的参数化测试跳过。文本、启停、显隐、焦点
和尺寸变化后的缓存结果与强制完整生成逐字节一致。

普通导出真实窗口 `artifacts/r10-ui-player-state-window-v1/run-fg5fn6y3/result.json`
通过，累计生成 6 个节点（首次 4 个及两次标题更新）。同目录
`paint-comparison.json` 记录与缓存实现前相同场景的截图逐像素及 PNG 哈希一致；
这是补充视觉对照，不是事先冻结的性能门禁。
列表窗口 `artifacts/r10-ui-player-list-v1/run-nxddqzbj/result.json` 通过，
人工查看最终截图，末尾中文条目与列表边界正常。

该缓存仍需拼接平面绘制列表和 GPU 上传，也增加保留片段的内存；工作量
下降不等于 CPU、内存或输入延迟资格通过。P62-02 继续 IN_PROGRESS。


## Player 窗口控制器的动态 UI 失败恢复（2026-09-29）

冻结 `R10-NATIVE-UI-WINDOW-RECOVERY-v1.json` 后，新增真实 Worker 与磁盘
存档驱动的控制器检查。普通 UI 状态先经已提交 Tick 和 mailbox 保存；
下一 Tick 写 UI 后抛错，窗口仍保留已提交文本及逐字节一致的绘制数据。
恢复破损 JSON 时，失败状态、会话身份及绘制保持不变；恢复有效文件后，
UI 从存档重建，旧焦点、按住的 Enter 与 Shift 状态清空。下一有序 Tick
更新到 continued UI，失败输入未重放，存档字节不被改写；关闭后 Worker
释放。共用的 UI 测试夹具仅提取为测试 helper，生产实现未改动。

证据：`artifacts/r10-native-ui-player-state-v1/run-4y80FN/result.json`，
16 项通过、0 失败、1 个需要外部导出包的参数化测试跳过；必跑清单包含
新增恢复案例。脚本类型检查、lint 通过。此检查不创建 OS 窗口或 GPU，
不补称物理 F9、恢复中关闭竞态、当前修订 GPU 或性能资格通过。


## 恢复回执与关闭竞态修复（2026-09-29）

冻结 `R10-NATIVE-UI-RECOVERY-CLOSE-v1.json`，真实 Worker 的恢复回执已
提交、窗口尚未消费时请求关闭。暂停/运行与有效/损坏存档共 4 组合验证。
失败基线显示：原先运行的游戏在有效恢复后，会把已被关闭请求暂停的
调度器重新恢复。修复在消费已提交回执时检查终止请求；保留 UI/回执
更新，但不恢复终止中的调度器。未改动存档或 Worker 取消协议。

`artifacts/r10-ui-recovery-close-v1/baseline.log` 及 baseline-inputs.json
保留失败与源哈希。修复后
`artifacts/r10-native-ui-player-state-v1/run-VAsV3v/result.json`：17 通过、
0 失败、1 个外部导出参数化测试跳过。四种竞态组合均不多跑 Tick、不
产生新输入，恰好消费一次恢复回执，Worker 释放，重复关闭安全；有效
恢复重建 UI、清空旧焦点，损坏存档保留已提交 UI，槽位字节均不变。
另外 3 项 window_recovery 检查通过，确认未关闭时的正常恢复仍遵循
此前暂停/运行状态；日志见 `artifacts/r10-ui-recovery-close-v1/result.json`。
类型检查与 lint 通过。

这验证已提交回执与关闭的确定性交错，不涵盖磁盘提交前取消、物理关闭
事件或当前修订 GPU/性能资格。宿主生命周期长测输入未改变。


关闭竞态修复后的真实窗口复测：
`artifacts/r10-ui-player-restore-input-v1/run-rip7x62w/result.json` PASS。
普通多场景项目导出后移走原源目录，三轮各 writer/restored/continued/input
共 12 个独立 Player 进程完成。恢复在 Tick 2 进入第二场景；窗口消息
Tab/Enter 与指针点击恰好产生两次 input:next，均提交并应用，0 拒绝/取消，
旧 KeyW 未产生权威输入。存档字节保持一致，writer 与续跑的语义画面一致。
全部源码输入哈希复核一致；实际 DPI 144，已查看首轮 input.png 的 GPU
截图，中文“第二场景 · 输入2”和焦点按钮清晰。此轮确认修复后的正常
跨场景恢复链路，不将它当作关闭竞态的 OS 事件复现或输入延迟资格。
