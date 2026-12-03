# Server／Platform 能力补齐方案

当前主线（2026-11-15，计划修订126）：[N14-01制作来源交接](contracts/N14-01-SOURCE-HANDOFF.md)已完成有界实现及本机普通验收；[游戏制作计划](GAME-CREATION-MAINLINE.md)下一项N14-02。制作01–07与[运行08–10](contracts/N14-RUNTIME-GAMEPLAY.md)分别验收，运行08→09→10仍未实施且按依赖推进。90任务/270条原条件保留，仅01三条由本项证据通过；其余任务状态不变。外围扩展暂停，Linux/macOS本项重验NOT_RUN，性能、设备、环境与历史失败独立。下文历史“当前/下一项”不再作为调度入口。


更新：2026-11-15。唯一计划修订122。CA01已按只读辅助合同关闭系统元数据与动作支持不一致：UI持文档/选择，Interaction持焦点/IME，Platform持只读系统投影及原生拒绝；原键盘/IME编辑保持。三桌面同源普通Player／Studio服务路径通过，完整辅助编辑仍未实现，Mac外部AX仍NOT_RUN。N12十二项、N13七项原有界完成状态不变，N13-02/08/09/11仍IMPLEMENTING且A1 NOT_RUN；其他代码缺口、环境NOT_RUN、性能/设备资格分别保留。 见[CA01合同与验收](contracts/CA01-ACCESSIBLE-TEXT-CONTRACT.md)及[能力审计](N12-N13-CAPABILITY-AUDIT.md)。

本次移除“面向 Windows 桌面单机”的产品限制。目标是按版本与能力档案声明支持的跨平台 2D／3D／mixed 引擎，可提供离线模式和后续联网模式。当前Windows x86_64、Ubuntu24.04.2 x86_64 GNU/X11和macOS26.2 M4/aarch64的来源限定功能证据不能扩写为所有发行版/架构；移动、Web和联网分别已有后续有界子集，按其独立合同和证据判断。N11完成的是职责分层及已登记架构遗留修复，不等于达到 Godot 的能力广度，也不等于稳定帧率或设备验收完成。

## 对照方法与能力差距

Godot 的 Server、平台移植和驱动目录不是一一对应的产品功能清单。领域服务与设备适配的分离值得沿用，ResourceLoader、动画、场景网络等能力不必在本项目机械复制为同名Server。当前复核依据为2026-11-15查阅的官方stable文档（初版对照为2026-11-12）；具体库/版本/后端在实施前固定，不能把依赖库潜在能力算作项目已交付。

架构与平台依据：[Godot 架构](https://docs.godotengine.org/en/stable/engine_details/architecture/godot_architecture_diagram.html)、[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。Godot 的不同渲染方法也具有不同功能/驱动要求，见[渲染方法与驱动](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)；本项目同样按能力档位声明，不追求所有设备无条件相同。

| 对照领域 | Godot参考能力／组织 | 当前代码事实／实际缺口 | 本轮分类 |
| --- | --- | --- | --- |
| 平台能力、系统I/O | 平台端口、OS/显示/音频适配与文件访问 | 已有device/queue/surface、窗口、音频、文件、等待；仍以原生文件和现有宿主为主，N12-01档案与N12-02有界流提供者已接入；N13-02已有移动私有目录、N13-03已有IndexedDB子集；不代表通用目标沙箱/所有权限及断电持久化资格 | N12-01/02/11基础；移动/Web/主机N13 |
| 显示与输入 | DisplayServer的显示/窗口/IME；Input的手柄等输入 | N12-03已接入窗口/显示器身份、文字/IME事件、剪贴板/捕获及普通双窗口生命周期；物理IME/混合DPI设备资格独立，N12-06已接XInput/触摸与动作映射；非Windows剪贴板与手柄后端仍未实现；实体手柄/触摸/振动资格另列 | N12-03/06基础；无障碍N13-09 |
| 无障碍 | DisplayServer系统辅助交互 | N13-09已接入桌面可见语义树、焦点和基本触发；Windows UIA内容/键盘及Linux AT-SPI动作通过，Mac外部AX未验；HostText只处理Focus，SetValue/选择代码未交付 | IMPLEMENTING，A1 NOT_RUN；完整辅助编辑、层级列表、TTS及移动/Web可访问树未交付 |
| Text与GPU文字 | TextServerAdvanced的字体、复杂文字shaping与双向文本 | N12-04已接入显式项目字体/回退、基础水平OpenType/BiDi及有界CPU alpha字形缓存；N12-05已接入设备图集页、批量上传与完成租约，N13-09仍未补齐高级排版，详见当前审计 | N12-04/05基础；高级字体/辅助交互N13-09 |
| Physics | PhysicsServer的刚体/多形状/约束等领域接口 | 原2D/3D刚体、角色、查询及N12-07复合体/基础关节保持；N13-05显式3D球铰/弹簧、整组骨段布娃娃/节点软体与完整solver恢复已接普通路径 | 有界子集DONE；蒙皮重定向/布料/FEM/体积守恒/车辆等未交付，设备/性能独立 |
| Navigation | NavigationServer地图/区域、代理与局部避障 | 原3D/XY地图/洞/层/有界避障保持；N13-06显式256冷区域/1024共享入口/8驻留网格、移动删除/可用性/重规划与完整恢复已接三桌面普通路径 | 有界子集DONE；任意off-mesh穿越、大规模人群、完整权威分页/原点重定位及规模长时资格未交付 |
| Audio | AudioServer总线/效果/输入输出控制 | N12-09保持；N13-07有界Host输入1–8声道、Mac六声道实际采集、默认身份和普通场景退休通过；audio/4固定混响/压缩/解析双耳 | DONE（限定桌面功能）；移动/Web录音、测量HRTF/环绕/任意DSP/guest录音UI、听音及设备/性能资格独立 |
| Rendering | 分渲染方法的功能集合；不能把所有特性视为每后端共有 | 已有PBR/toon、粒子、天气、探针、曝光/色调、GPU蒙皮等；N12-10已接显式base/enhanced档位和曝光/空间光照降级合同，N13-04已接显式有界SSR/HDR Bloom；完整实时GI、体积雾、任意后处理及跨设备/后端资格仍未交付 | N12-10基础；高级效果N13-04 |
| Resources／Storage／Animation | ResourceLoader与文件访问、动画/场景模块；不均以Server命名 | CPU租约/有界读取、存档作业与原子提交、动画时钟/混合/IK等已经实现，不能因Godot命名不同判定缺Server | 复用；资源提供者N12-02，完整功能消费N12-12，格式/插件N13-10 |
| 内容扩展与格式 | 自定义资源加载／编辑器导入接口 | N13-10新增受信任内部导入清单/值ABI和sRGB QOI→PNG，真实素材Worker及三桌面消费通过 | 有界子集DONE；动态第三方/原生插件、沙箱/签名、后端替换、其他格式及移动/Web导入另验 |
| 游戏联网、媒体与XR | 网络、媒体与XRServer等独立功能域 | N13-01有界联网保持；N13-08已有Media/Windows采集/跨桌面视频，XR运行实现与其他采集后端未完成 | N13-08 IMPLEMENTING，A1 NOT_RUN；设备/性能独立 |

## 职责、状态和调用关系

| 层／模块 | 唯一拥有的状态 | 调用与边界 |
| --- | --- | --- |
| Core／内容合同 | 中立ID、版本、能力需求与结果DTO；创作源仍为持久权威 | 不持设备、World、任务线程或运行单例 |
| Platform API／Drivers | OS窗口/端点/流、设备代际、提交和真实完成；能力事实 | 提供中立端口。不能决定画质/玩法、持World或把第三方句柄泄漏给公共SDK |
| Resources | CPU产物、身份/版本、依赖、租约、读取预算 | 消费文件/流端口；领域解释归相应服务；GPU代际不使CPU资源无条件失效 |
| Text／Rendering | Text持字体、排版与CPU字形；Rendering持RenderScene、GPU资源/图集及退休 | UI请求排版；Presentation提交描述；Rendering通过Graphics端口执行，不把设备控制反推至UI |
| Physics／Navigation／Animation／Audio | 领域计算上下文、查询/求解/播放状态和领域预算 | World Systems提供版本化输入并在安全点写回；Server不反向访问World或决定游戏规则 |
| Storage | 容器、校验、作业顺序和提交回执 | Runtime捕获玩法，Presentation捕获自有附件，Application验证/安装候选；Driver只做文件I/O |
| Networking | 有界帧、握手、连接epoch、顺序、超时和协议状态 | 消费中立字节端口，不持World/VM；Application在Tick边界交给Runtime准入 |
| WorldRuntime／Systems | 会话期间的玩法状态、固定Tick、输入准入、权威写回 | 消费Servers；网络、动画、物理对同一字段不能形成双权威；无头不依赖图形/音频 |
| Presentation／View／UI／Interaction | 视图投影、布局、显示绑定；焦点/捕获/输入组合；UI文档 | 设备事件进入Interaction；语义输入再进Runtime；显示结果不回写玩法权威 |
| Application／Host／工具 | 会话装配、替换/退出、固定联网角色与配置注入；入口事件与进程；构建冷路径 | Host适配端口；Application编排既有owner，网络协议状态归Networking。不能重新成为所有服务状态的总容器 |

```mermaid
flowchart TD
  Content[项目能力需求] --> Compiler[Compiler结构准入]
  Compiler --> Admission[Application最终准入]
  Provider[Servers领域声明 / Platform端口事实] --> Profile[可信不可变安装档案]
  Profile --> Admission
  Devices[Platform Drivers] -->|中立事件| Interaction[Interaction / UI输入]
  Interaction -->|语义输入| Runtime[WorldRuntime / World Systems]
  Runtime -->|领域请求| Simulation[Physics / Navigation / Animation]
  Simulation -->|结果由System写回| Runtime
  Runtime -->|只读快照| Presentation[Presentation / View / UI]
  Presentation --> Text[Text Server]
  Presentation --> Rendering[Rendering Server]
  Rendering -->|端口 / 完成| Devices
  Presentation -->|提交音频行| Audio[Audio Server]
  Audio -->|PCM流端口| Devices
  Resources -->|CPU音频租约| Audio
  Resources[Resources / CPU租约] -->|内容| Simulation
  Resources -->|内容| Text
  Resources -->|内容| Rendering
  Resources -->|字节读取端口| Devices
  Application[Application捕获与候选安装] --> Storage[Storage Server]
  Storage -->|字节提交端口| Devices
  Application -->|泵送/提交| Network[Networking Server]
  Network -->|有界字节端口| Devices
  Network -->|已准入快照/意图| Application
  Application -->|Tick边界输入| Runtime
  Runtime -->|成功提交的复制输出| Application
```

图中箭头表示运行数据/请求交接，不是新增Cargo依赖许可。继续执行ADR0029/0035的实际白名单：Server不得依赖Runtime/World/Presentation，Drivers不得依赖领域Server，Platform API保持中立。只有确有状态边界时才引入服务；不新增空crate、全局ServiceLocator、对外RID或第二套RHI/运行世界。联网扩展首先分离传输、会话和权威输入，不预设一个持有World的NetworkServer。

## 当前缺口与实施顺序

[2026-11-15能力审计](N12-N13-CAPABILITY-AUDIT.md)逐项对应实际源码与Godot职责；唯一计划`capabilityExpansion.audit.followUps`登记CA01–13。CA01只读一致性已关闭。以下是暂停前的外围建议顺序，仅保留缺口归属：非Windows剪贴板/手柄CA02、摄像头CA03；按所选目标推进Web/移动CA04/05。XR与受限端口CA06/07既缺运行实现也缺目标条件，不能只标设备NOT_RUN；领域广度CA08按需求选入。已实现的iOS中断、Mac AX补证CA09/10可并行；Windows一次真实相机采集PASS保留，相机矩阵CA11、性能CA12、设备/发行CA13保持独立。此顺序不自动启动实现或改变原80项/240条验收状态。

## 基础必补 N12

基础顺序为01→02→03→04→05→06→07→08→09→10→11→12；每项的强制依赖见下方。顺序表示建议施工次序，不要求把互相独立的领域耦合起来。拟落点是规划，文件可能尚不存在；实际起点才是当前证据。每项实施先冻结原合同/断言/失败，再增量实现、跑普通入口、清退旧路径；N12-01至12已完成来源限定基础功能验收，N13-01、03至07保留来源限定验收，N13-02、08、09为IMPLEMENTING且各自缺口独立，N13-10已完成受信任内容导入子集；N13-11预检/拒绝子集通过，实际目标未实现，A1保持NOT_RUN。

### N12-01 能力档案、版本合同与支持状态

前置：N11-16。状态：`DONE`；Godot对照：[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

**实施结果：** 已接入12个有限实现合同及其可信安装档案、精确版本需求和准入回执。实际路径/支持范围、来源绑定与保留失败详见[N12-01实施合同](contracts/N12-01-CAPABILITY-PROFILES.md)。不因此补齐N12其余能力。

**职责／状态：** Core持中立能力/版本DTO；Platform报告设备事实；Server声明领域需求；编译准入和Application协商项目要求，不由Driver选择玩法。 不可变项目需求、后端能力快照、来源/版本、拒绝或显式降级结果；资格证据独立字段。

**实际起点：** [`docs/design/ENGINE-CAPABILITY-SCOPE.md`](../design/ENGINE-CAPABILITY-SCOPE.md)；[`schemas`](../../schemas)；[`crates/platform/api/src/lib.rs`](../../crates/platform/api/src/lib.rs)；[`studio/compiler`](../../studio/compiler)；[`crates/engine-core/src`](../../crates/engine-core/src)。

**实际落点（另见实施合同）：** `crates/engine-core/src/capabilities.rs`；`crates/platform/api/src/capabilities.rs`；`schemas/engine-capabilities.json`。

**交付：** 实现可查询档案及准入消费；分别标记实现、SDK/编译准入、普通入口、性能、设备状态。

**功能验收：三条均PASS，证据限本次源码/构建/后端。**

1. `N12-01-A1`：版本化档案由真实Driver/Server提供并由准入消费，未知/缺失必需能力明确拒绝；不得用新增枚举或计划项冒充支持。
2. `N12-01-A2`：普通模板覆盖完全满足、缺失必需项、允许降级、版本冲突；降级需项目明确声明并写回实际所选档案，不改旧预算/画质断言。
3. `N12-01-A3`：快照绑定源码/构建/后端；原测试、失败与N11边界保留；功能通过不提升性能和设备资格。

### N12-02 系统端口与资源、存储提供者

前置：N12-01。状态：`DONE`；Godot对照：[ResourceLoader](https://docs.godotengine.org/en/stable/classes/class_resourceloader.html)。

**实施结果：** Files使用提供者关联地址、不透明Reader/Lease及能力；本机只读运行包和可写存储已经接入，共用Resources/Storage/Application上层验证独立有界流。系统位置、权限/原子能力拒绝、原容器与失败/候选安装合同见[N12-02实施合同](contracts/N12-02-SYSTEM-PROVIDERS.md)。N12-02受限流仍是易失字节存储；后续N13-02移动私有目录与N13-03 IndexedDB是不同的真实目标实现，均不由此推定断电持久化资格。

**职责／状态：** Platform负责路径/目录、字节流、时钟/唤醒、权限与实际持久化；Resources负责资源身份/依赖/CPU租约；Storage负责存档容器/顺序；Application负责捕获与候选安装。 后端私有文件/流句柄；不可变内容版本和租约；存档作业票据，不能把同一缓存/存档权威复制到Driver。

**实际起点：** [`crates/platform/api/src/files.rs`](../../crates/platform/api/src/files.rs)；[`crates/platform/drivers/src/files.rs`](../../crates/platform/drivers/src/files.rs)；[`crates/servers/resources/src/read.rs`](../../crates/servers/resources/src/read.rs)；[`crates/servers/resources/src/pool.rs`](../../crates/servers/resources/src/pool.rs)；[`crates/servers/storage/src/server.rs`](../../crates/servers/storage/src/server.rs)。

**实际落点（另见实施合同）：** `crates/platform/api/src/system.rs`；`crates/platform/api/src/files.rs`；`crates/platform/drivers/src/files.rs`；`crates/servers/resources/src/context.rs`；`crates/servers/storage/src/file_port.rs`。

**交付：** 本机只读运行包与可写用户存储经可替换提供者接入；保留已有快速本机路径和有界读取；定义移动/Web沙箱所需能力失败语义。

**功能验收：三条均PASS，证据限本次源码/构建/后端及显式失败注入。**

1. `N12-02-A1`：同一资源/存档上层分别消费本机提供者与受限流提供者，文件句柄留后端；原子提交能力不可用时明确拒绝对应持久化保证。
2. `N12-02-A2`：中立工程验证只读包、可写用户目录、Unicode/大小写路径、权限拒绝、损坏、限长、中途取消和同槽顺序；不从网络隐式加载内容。
3. `N12-02-A3`：断电/失败注入不部分安装World，退出作业与租约退休；逐项清退被替换I/O分支，保留原容器/失败/恢复断言。

### N12-03 窗口、显示、文字输入与应用生命周期

前置：N12-01、N12-02。状态：`DONE`；Godot对照：[DisplayServer](https://docs.godotengine.org/en/stable/classes/class_displayserver.html)。

**实施结果：** 原生窗口/显示器身份与DPI代际、Unicode/IME候选、Windows有界剪贴板/捕获、内部UI文档与输入会话、Application生命周期和普通双窗口路由已落地。实际迁移/来源/限制见[N12-03实施合同](contracts/N12-03-WINDOW-INPUT-LIFECYCLE.md)。不是新SDK文本控件、物理IME或混合DPI设备资格。

**职责／状态：** Driver持OS窗口、显示器、IME/剪贴板及生命周期事件；Interaction持焦点/捕获/组合输入会话；UI持编辑文档/选择范围；Application决定暂停/恢复；Text不持输入会话。 窗口/显示器稳定内部身份、DPI代际、IME组合范围、焦点释放、水位；屏幕位置及输入候选不写World为第二权威。

**实施前起点：** [`crates/platform/api/src/input.rs`](../../crates/platform/api/src/input.rs)；[`crates/platform/api/src/window.rs`](../../crates/platform/api/src/window.rs)；[`crates/platform/drivers/src/window/mod.rs`](../../crates/platform/drivers/src/window/mod.rs)；[`crates/engine-interaction/src`](../../crates/engine-interaction/src)；[`crates/engine-presentation/src/views`](../../crates/engine-presentation/src/views)。

**实际落点（完整列表见实施合同）：** `crates/platform/api/src/window.rs`；`crates/platform/api/src/input.rs`；`crates/platform/drivers/src/window`；`crates/engine-interaction/src`；`crates/engine-application/src`。

**交付：** 补齐文本提交、IME候选位置、剪贴板、指针捕获、显示器/DPI及双窗口路由；后台/前台/关闭按平台能力处理。

**功能验收：三条均PASS；OS窗口/剪贴板/捕获为实际端口，IME为明确事件注入，独立DPI/命中为合同测试；设备与性能独立。**

1. `N12-03-A1`：中文组合/取消/提交、组合期间焦点切换、复制粘贴、按键与文本分流有版本合同；不凭物理键码猜Unicode文本。
2. `N12-03-A2`：普通双View/双窗口验证独立DPI/焦点/命中、一个窗口关闭不误关另一会话；平台不支持的窗口请求返回明确能力错误。
3. `N12-03-A3`：暂停/后台/恢复/退出不重复提交输入、不遗留按下态或旧候选；原Player/Studio单窗口51项及资源/进程退休保持。

### N12-04 项目字体、回退链与基础复杂文字排版

前置：N12-02。状态：`DONE`；Godot对照：[TextServerAdvanced](https://docs.godotengine.org/en/stable/classes/class_textserveradvanced.html)。

**实施结果：** 版本化项目字体/字节闭包、显式回退、基础水平OpenType/BiDi、簇光标和CPU缓存已落地；旧版本行为保留。实际迁移与范围见[N12-04合同](contracts/N12-04-PROJECT-FONTS.md)。普通Player/Studio项目预览消费同一Text结果；独立UI编辑器session/2仍为catalog5。

**职责／状态：** Text持字体解析、字体集/回退、排版run与CPU字形；Resources提供不透明字节租约；UI决定宽度/布局/编辑选择；Rendering消费定位后的字形，不重新排版。 font内容版本、face/variation、语言/方向、shaping参数与glyph索引组成缓存键；CPU租约独立于device generation。

**实施前起点：** [`crates/servers/text/src/font.rs`](../../crates/servers/text/src/font.rs)；[`crates/servers/text/src/flow.rs`](../../crates/servers/text/src/flow.rs)；[`crates/servers/text/src/server.rs`](../../crates/servers/text/src/server.rs)；[`crates/ui/src/document_v2`](../../crates/ui/src/document_v2)。

**实际落点：** `servers/text/src/{project,shaping,project_flow,run,server}.rs`；`servers/resources/src/bytes.rs`；`engine-core/src/{text,text_project}.rs`；`engine-presentation/src/ui/{bundle_v3,styled}.rs`；`studio/compiler/native-ui-project-fonts.ts` 及 catalog6/bundle4、Host字体闭包交付。

**交付：** 版本化字体资源、明确回退和缺字策略；基础LTR/RTL混排、连字/组合字符及光标簇映射；登记库/许可，不自动采用OS字体作为隐式回退。

**功能验收：三条均PASS，固定字体/结果、真实项目UI绘制及双Host逻辑结果相同；性能与设备资格独立。**

1. `N12-04-A1`：项目字体和回退链经资源准入后被真实Text消费；字体替换/取消/缺字拒绝与替代策略保持原文，缓存键覆盖字体内容和排版参数。
2. `N12-04-A2`：中英、阿拉伯/希伯来混排、组合字符、连字、换行/省略及光标簇用固定字体和结果夹具验证；普通UI与Player得到同一逻辑结果。
3. `N12-04-A3`：字体/排版CPU状态无GPU/World/OS依赖；释放与预算溢出明确；原中文和旧字体错误断言不删除，新增Schema按版本迁移。

### N12-05 Rendering字形图集与文字显示接入

前置：N12-04。状态：`DONE`；Godot对照：[TextServerAdvanced](https://docs.godotengine.org/en/stable/classes/class_textserveradvanced.html)。

**当前实现：** Text继续提供CPU字形租约；Rendering已以有界页/槽、范围缓冲及批量上传替换逐字形独立GPU纹理。多View共享限于同一Renderer/device，性能与设备矩阵尚未验收。

**职责／状态：** Rendering独占图集页/分配/上传/回收；Text持CPU字形与run；UI持布局；Platform仅设备和提交完成。 字体/字形内容键、atlas页/slot代际、在途引用及GPU预算；设备重建保留CPU租约，旧slot不得被新帧误用。

**实施前起点：** [`crates/servers/rendering/src/gpu_wgpu/ui_raster_v2.rs`](../../crates/servers/rendering/src/gpu_wgpu/ui_raster_v2.rs)；[`crates/servers/text/src/server.rs`](../../crates/servers/text/src/server.rs)；[`crates/engine-presentation/src`](../../crates/engine-presentation/src)。

**实际落点：** Rendering的 `gpu_wgpu/{glyph_atlas,ui_raster_v2,native_sprite_instances,renderer,service}.rs`、`render_resources`、`render_pipeline/{preparation,main_draw}` 与 `player-sprite.wgsl`。Text/Presentation/Platform通过原合同接入，本步无需迁入GPU状态。

**交付：** 有界字形页和批量更新、DPI变化与多View共享；保持原文本布局/透明采样行为。

**功能验收：三条均PASS；性能/设备资格独立。**

1. `N12-05-A1`：真实绘制复用图集；缺页/容量/驱逐/DPI/字体变化及设备代际测试覆盖，没有只改纹理名称而仍逐字形独立分配。
2. `N12-05-A2`：固定字体/画面与原路径做同布局像素对照（如必须改变采样须先冻结明确容差），上传/页/租约计账完整；不得通过降采样或漏字改善数字。
3. `N12-05-A3`：新旧device在途结束后正确退休；普通双端文字/输入检查通过，再删除被替换上传分支；速度与VRAM优势必须另有测量才可声明。


**实施结果：** Rendering私有 `glyph_atlas.rs` 持页、槽、共享范围缓冲、staging和completion租约；`ui_raster_v2` alpha分支转入Atlas，Sprite在片元阶段做页UV转换。Text与Presentation的CPU字体/布局状态不迁移到GPU层；Platform不吸收atlas策略。旧逐字形GPU分配清退，原图片和旧HUD保留。详细迁移、失败分类、六幅零差异图像及普通双Host证据见[N12-05合同](contracts/N12-05-GLYPH-ATLAS.md)。

### N12-06 手柄、触摸及动作映射

前置：N12-03。状态：`DONE`（来源限定功能验收，实体设备子项NOT_RUN）；Godot对照：[Input](https://docs.godotengine.org/en/stable/classes/class_input.html)。

**当前实现与范围：** Windows XInput原生枚举/连接代际/轴/按钮/振动、winit触摸事件、Interaction动作映射/重绑定/语义回放及UI导航已接普通双Host。无设备返回Unavailable，非Windows手柄后端未实现；桌面虚拟键盘明确Unsupported，移动虚拟键盘已由N13-02接入。物理连接移除、触摸及振动硬件验证NOT_RUN；注入/替身证据独立列出。

**职责／状态：** Platform负责设备枚举、原始轴/按钮/触点及振动执行；Interaction负责死区、动作上下文和重绑定；UI负责焦点导航；Runtime只接收准入的语义输入。 设备/连接代际、按下态、触点身份、映射版本、焦点上下文；无设备时明确不可用，不伪造默认设备成功。

**实际起点：** [`crates/platform/api/src/input.rs`](../../crates/platform/api/src/input.rs)；[`crates/platform/drivers/src/window/mod.rs`](../../crates/platform/drivers/src/window/mod.rs)；[`crates/engine-interaction/src/actions.rs`](../../crates/engine-interaction/src/actions.rs)。

**实现落点：** `crates/platform/api/src/input/devices.rs`；`crates/platform/drivers/src/input`；`crates/engine-interaction/src/{actions,devices,recording}.rs`；`crates/ui/src/interaction.rs`；`crates/player/src/{host/devices,window_router,window_commands}.rs`；`studio/contracts/device-input.ts`及`studio/compiler/native-device-bindings.ts`。

**交付：** 键鼠/手柄/触摸统一动作合同、热插拔释放、基础UI导航与重绑定；N12-06当时虚拟键盘命令返回Unsupported，N13-02已接移动IME/虚拟键盘；触摸手势与空间导航仍不属于已交付范围。

**功能验收（来源限定PASS；实体设备子项NOT_RUN）：**

1. `N12-06-A1`：设备标识/轴范围/死区/触点/重复事件和重绑定版本有合同；旧键鼠映射/顺序保持，不把手柄轮询或I/O放入World。
2. `N12-06-A2`：普通中立工程用真实端口验证连接/移除、焦点切换、多触点取消、UI导航和振动终止；替身测试与未具备设备逐项分开报告。
3. `N12-06-A3`：录制/回放绑定语义输入与映射版本，关闭无粘键或活动振动；原51项保持，硬件型号覆盖和端到端时延另验。

实施/迁移/失败保留及逐项证据见[设备输入合同](contracts/N12-06-DEVICE-INPUT.md)。原51项每Host保留；4 TS错误和历史GPU阴影失败不改判。

### N12-07 基础复合碰撞体与常用关节

前置：N12-01。状态：`DONE`（来源限定功能验收）；Godot对照：[PhysicsServer3D](https://docs.godotengine.org/en/stable/classes/class_physicsserver3d.html)。

**当前实现与范围：** 2D/3D有限复合体（Ball/Box及3D Capsule）和固定/铰链/定距关节已经由schema、Compiler、Runtime、SDK及Server接通。关节只按冷源声明，SDK支持连接/断开；删除端点清退关联关节。新solver wire/3完整恢复，旧/2严格策略不变。关节预制体/流式端点、电机等高级约束、嵌套复合体明确不支持。

**职责／状态：** Physics持形状/关节/求解器与恢复；World持声明组件，PhysicsSystem持语义绑定并写回，Platform无物理语义。 语义形状/关节ID、两端绑定、局部变换、约束参数和求解器状态；释放顺序、失败回滚范围必须一致。

**实际起点：** [`crates/servers/physics/src/lib.rs`](../../crates/servers/physics/src/lib.rs)；[`crates/servers/physics/src/body_birth.rs`](../../crates/servers/physics/src/body_birth.rs)；[`crates/servers/physics/src/checkpoint.rs`](../../crates/servers/physics/src/checkpoint.rs)；[`crates/engine-runtime/src/systems/physics`](../../crates/engine-runtime/src/systems/physics)。

**实现落点：** `crates/servers/physics/src/shapes.rs`；`crates/servers/physics/src/joints.rs`；`crates/engine-runtime/src/systems/physics`；`schemas`。

**交付：** 多形状复合体和固定/铰链/距离等明确常用子集；动态三角网格等旧拒绝规则不静默扩大。

**功能验收（来源限定PASS）：**

1. `N12-07-A1`：Schema/SDK/准入/Server一致定义复合形状及支持的2D/3D关节子集，非法参数和跨World引用拒绝；未支持类型显式拒绝。
2. `N12-07-A2`：中立门轴/吊链/复合体场景验证碰撞、约束、断开/删除、查询和确定顺序；原角色/触发/刚体行为断言保留。
3. `N12-07-A3`：保存重建覆盖关节关系和所需solver状态；旧检查点版本不得被误读，失败不伪称外部回滚；普通双端及无头生命周期通过。

逐项证据与实际迁移见[实施合同](contracts/N12-07-COMPOUND-JOINTS.md)。原Player/Studio各51项、新2D/3D普通双Host与Runtime无头精确续跑通过；4 TS错误、历史GPU阴影失败及222忽略保留。性能、设备与跨平台交付资格独立。

### N12-08 2D导航接口与有界局部避障

前置：N12-07。状态：`DONE`（来源限定功能验收）；Godot对照：[NavigationServer3D](https://docs.godotengine.org/en/stable/classes/class_navigationserver3d.html)。

**当前实现与范围：** 显式XY地图/洞/层与有界平面避障已经由新Schema、Compiler、SDK、Runtime和Server接通；3D路径/动态障碍/静态区域portal复用原实现。支持128代理、16邻居、34候选，饱和停止；可走面滑动与物理碰撞分开。2D圆形运动学主体受Physics最多3次扫掠/滑动约束；不支持任意跳跃、爬梯、传送或2D重叠层。

**职责／状态：** Navigation持地图/路径/避障计算；NavigationSystem将期望运动交给PhysicsSystem，由权威阶段写回；服务不直接改World或调用Physics。 地图版本、请求token、邻居/避障上下文、输出有效期；运动最终结果归权威提交，非视觉帧。

**实际起点：** [`crates/servers/navigation/src/lib.rs`](../../crates/servers/navigation/src/lib.rs)；[`crates/servers/navigation/src/obstacles.rs`](../../crates/servers/navigation/src/obstacles.rs)；[`crates/servers/navigation/src/follow.rs`](../../crates/servers/navigation/src/follow.rs)；[`crates/servers/navigation/src/residency.rs`](../../crates/servers/navigation/src/residency.rs)；[`crates/engine-runtime/src/systems`](../../crates/engine-runtime/src/systems)。

**实现落点：** `crates/servers/navigation/src/map2d.rs`；`crates/servers/navigation/src/avoidance.rs`；`crates/engine-runtime/src/systems/navigation.rs`；`schemas`。

**交付：** 明确2D坐标/层语义和有界代理避障，复用已有3D/分区/障碍；不承诺无限人群或战术编队。

**功能验收（来源限定PASS）：**

1. `N12-08-A1`：2D带洞地图、3D路径与区域连接准入/查询合同明确；支持与不支持的连接类型、地图层和坐标转换可诊断。
2. `N12-08-A2`：交叉行走、窄门、运动障碍、取消/改目标验证局部避障与物理碰撞协调；旧mesh/request代际结果拒绝，规划失败必须终结。
3. `N12-08-A3`：邻居数量/迭代/内存有界并报告饱和；暂停/存读/分区退出后不消费旧结果，原路径与恢复断言保持；规模性能另验。

实际代码位置、状态归属、旧实现清退、预算及证据见[实施合同](contracts/N12-08-NAVIGATION-2D-AVOIDANCE.md)。原路径/恢复断言、4 TS错误、历史GPU阴影断言失败及222忽略保留；规模、设备及跨平台资格独立。

### N12-09 音频总线路由、基础效果与空间声像

前置：N12-02。状态：`DONE`（来源限定功能验收）；Godot对照：[AudioServer](https://docs.godotengine.org/en/stable/classes/class_audioserver.html)。

**当前实现与范围：** 显式audio/3已接入最多32总线/128声部的无环单send图、增益/一阶低通、mute/solo/bypass和等功率立体声像；保留原距离衰减、逻辑时钟和解码租约。未知目标/环/预算/单位轴独立校验；浏览器图后端明确拒绝，复杂DSP/HRTF仍属扩展。

**职责／状态：** Audio持路由图、DSP状态、声像、播放与资源；Platform持PCM设备/格式/端点代际；World仅保存意图，Presentation交付提交状态。 无环总线图版本、效果参数/历史、声部游标和设备时钟桥接；解码/内存准备在所有者侧，回调不读文件/World。

**实际起点：** [`crates/servers/audio/src/source.rs`](../../crates/servers/audio/src/source.rs)；[`crates/servers/audio/src/state_v2.rs`](../../crates/servers/audio/src/state_v2.rs)；[`crates/servers/audio/src/backend/mixer.rs`](../../crates/servers/audio/src/backend/mixer.rs)；[`crates/platform/api/src/audio.rs`](../../crates/platform/api/src/audio.rs)。

**实现落点：** `crates/servers/audio/src/{buses,effects,graph,state_v2,output,stream}.rs`；`crates/engine-runtime/src/systems/audio/graph.rs`；`studio/compiler/native-audio-v3.ts`。复用原Platform音频端口及基础mixer，不下放DSP。

**交付：** 明确bus send、基础增益/滤波效果及左右声像；静音/solo/旁路语义和失败终止；复杂混响/HRTF归扩展。

**功能验收（来源限定PASS）：**

1. `N12-09-A1`：总线路由拒绝环/未知目标，参数和空间模型经Schema/SDK准入；总线变化不重复播放或重解码整个音频场景。
2. `N12-09-A2`：固定PCM验证路由、滤波、声像、静音/旁路、pause/seek与设备格式适配；比较波形/能量及预期误差，不能只检查状态字段。
3. `N12-09-A3`：断开/切换/场景退出及并发饱和时所有声部退休；回调分配和阻塞规则明确，原混音/播放断言保持；听音/多实体设备矩阵单独验收。

代码位置、状态归属、旧分支清退及证据见[实施合同](contracts/N12-09-AUDIO-ROUTING.md)。固定PCM验证真实波形/能量与格式，模拟端点验证切换/丢失/退出；普通Player/Studio覆盖32声部、参数更新、暂停、文件存读和退出。保留4 TS错误、GPU历史阴影断言失败及222忽略；人工听音、实体设备和性能资格独立。

### N12-10 渲染功能档位与有界效果接入

前置：N12-01、N12-05。状态：`DONE`；Godot对照：[渲染方法与驱动](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)。

**当前与剩余范围：** 已新增显式base/enhanced功能档案、原生设备事实选择和曝光/空间光照准入/降级；复用现有auto/vulkan/dx12选择机制。基础档仍要求现有HDR/深度/计算管线，不是低端或Web兼容实现；跨设备/OS矩阵及高级效果仍未验收。

**职责／状态：** Rendering决定算法/效果顺序、语义资源和预算；Platform报告格式/特性/限额及实际完成；项目显式选择功能档位；不再包装一套重复RHI。 渲染功能档案、效果依赖/历史、视口目标、资源代际；设备特性与质量选项分开，不因性能失败悄降画质。

**实际起点：** [`crates/servers/rendering/src/gpu_wgpu/render_pipeline/mod.rs`](../../crates/servers/rendering/src/gpu_wgpu/render_pipeline/mod.rs)；[`crates/servers/rendering/src/quality.rs`](../../crates/servers/rendering/src/quality.rs)；[`crates/servers/rendering/src/gpu_wgpu/renderer.rs`](../../crates/servers/rendering/src/gpu_wgpu/renderer.rs)；[`crates/platform/drivers/src/graphics/mod.rs`](../../crates/platform/drivers/src/graphics/mod.rs)。

**实现落点：** `crates/servers/rendering/src/features.rs`、`gpu_wgpu/{renderer,service,device_recovery,feature_guard}.rs`、既有`render_pipeline/{owners,imaging,spatial}.rs`；`crates/platform/{api/src/graphics.rs,drivers/src/graphics/mod.rs}`；Application `source/rendering_features.rs`与Compiler显式档案。原通道依赖算法仍在`pipeline.rs`文件，未新增同名目录或RHI。

**交付：** 复用既有通道，补齐可选效果的版本化输入/输出与能力检查；定义至少基础档与增强档，名称无需照搬Godot。

**功能验收（来源限定PASS）：**

1. `N12-10-A1`：同项目在满足/缺失特性后端得到明确选择或拒绝；必需特性缺失不得黑屏继续，可选降级须项目声明并记录实际选择。
2. `N12-10-A2`：普通窗口、离屏和多View覆盖透明/深度/曝光及效果组合；固定画面/像素、版本、预算与资源生命周期原断言保留。
3. `N12-10-A3`：shader/管线失败、设备丢失、尺寸/DPI变化与在途退休有终结；仍无普通inspection出口，原51编译控制保留；高级GI等归扩展且性能资格独立。

状态、调用、清退及证据见[实施合同](contracts/N12-10-RENDERING-TIERS.md)。同一请求的缺特性分支用中立设备事实负控；本机GPU运行两档并验证逐像素旧行为及恢复，普通Player/Studio分别运行两档和双窗口。实际尺寸变化与OS scale已观察，跨实体DPI显示器切换另列设备验收。N13-04按独立效果分片接入；本轮SSR/HDR Bloom之外的完整GI/任意后处理仍未交付。

### N12-11 Linux/macOS平台接入与无头运行

前置：N12-02、N12-03、N12-06、N12-09、N12-10。状态：`DONE`；Godot对照：[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

**当前与缺口：** N12-11已完成当前来源限定功能验收：Windows x86_64 MSVC、Ubuntu24.04.2 x86_64 GNU/X11和macOS26.2 Apple M4/aarch64已真实构建并运行普通Player、Studio服务、完整Workbench及唯一Runtime无头路径。Retina初始窗口预算问题已按Rendering/Host/Platform边界修复；三目标2489个native和1547个host输入一致。当前Rust1748 PASS/223 ignored、原Player/Studio各51项、ADR0029八组28项、分层330负控和普通构建隐私88项通过；TypeScript原4诊断及原GPU shadow顺序失败保留。Ubuntu临时沙箱权限已恢复，Mac远程通道已释放且自动锁屏保留。N12-12总验收现已完成，详见下一节；N08性能、实体设备/焦点、其他架构/发行环境、签名/安装/发布继续独立。 详见[N12-11合同](contracts/N12-11-DESKTOP-PLATFORMS.md)。

**职责／状态：** 平台专属端点/窗口/进程适配归Drivers/Host；Application保留同一会话组合；Runtime不增加OS分支；构建/导出是工具冷路径。 目标OS/架构/后端/ABI构建档案、设备端点身份、进程/应用生命周期；不能继承Windows成功状态。

**实际起点：** [`crates/platform/drivers/src/audio/endpoint.rs`](../../crates/platform/drivers/src/audio/endpoint.rs)；[`crates/platform/drivers/wait/src/lib.rs`](../../crates/platform/drivers/wait/src/lib.rs)；[`crates/platform/drivers/src/graphics/mod.rs`](../../crates/platform/drivers/src/graphics/mod.rs)；[`crates/player/src`](../../crates/player/src)；[`studio/runtime-host`](../../studio/runtime-host)；[`studio/electron/native-launcher`](../../studio/electron/native-launcher)。

**拟落点：** `crates/platform/drivers/src/audio`；`crates/platform/drivers/src/window`；`crates/platform/drivers/src/system`；`studio/runtime-host`；`studio/electron/native-launcher`；`packaging`。

**交付：** 按Linux→macOS顺序接入实际原生窗口/输入/音频/文件/等待及导出启动；无头使用同一Runtime，明确支持的架构与发行环境。

**功能验收（A1/A2/A3均已来源限定PASS；原条件保留，设备/性能独立）：**

1. `N12-11-A1`：Linux、macOS分别有实际目标构建和运行证据（含QuickJS/native依赖）；能编译不算能运行，不通过删除功能或AlwaysUnsupported桩宣称完成。
2. `N12-11-A2`：同一中立工程在各目标普通Player及适用Studio路径完成输入、文字、渲染、音频、存读和退出；无头不依赖窗口/GPU/音频，跨平台比较按确定性兼容元组。
3. `N12-11-A3`：既有Windows路径无回归；各目标功能支持状态与未测设备逐项记录；安装/发布另需授权，最低硬件、驱动矩阵、耐久及性能不由功能smoke通过推导。

### N12-12 基础能力纵切总验收与旧路径清退

前置：N12-07、N12-08、N12-11。状态：`DONE`（来源限定功能）；Godot对照：[Godot 架构](https://docs.godotengine.org/en/stable/engine_details/architecture/godot_architecture_diagram.html)。

**当前与缺口：** N11职责迁移/AR01–04已限定验收；Animation等既有能力不重做，Scene/Behavior/View的受限合同继续有效。N12-01至12已来源限定验收；本轮三目标30个普通场景、9个工程准入、9次导出后启动通过，495个已清退路径未恢复。原51+51重新分析，Rust/ADR/隐私/完整Workbench/无头证据经相同来源核对复用；330分层负控本轮执行。详见[总验收合同](contracts/N12-12-BASE-CAPABILITY-ACCEPTANCE.md)与[样板复现说明](../../fixtures/engine/vertical-slices/README.md)。

**职责／状态：** Application组合纵切；每个Server和Driver仍持唯一状态；编译/SDK/Host分别证明实际消费，不以声明或后端能力替代。 来源绑定的功能支持矩阵、原断言/失败、迁移路径和退休回执；不创建第二运行库。

**实际起点：** [`crates/engine-application/src`](../../crates/engine-application/src)；[`crates/engine-runtime/src`](../../crates/engine-runtime/src)；[`crates/engine-presentation/src`](../../crates/engine-presentation/src)；[`docs/development/ENGINE-PLAN.json`](ENGINE-PLAN.json)。

**实际落点：** `scripts/engine-product/vertical`、原Physics/Navigation普通检查脚本、`fixtures/engine/vertical-slices/README.md`及当前架构/计划文档。Application/Runtime/Servers/Platform生产实现不变。

**交付：** 中立2D/3D/mixed样板贯通创作、准入、SDK、普通运行、保存恢复及离线构建说明；逐目标保留可用与未验收状态。

**功能验收（A1/A2/A3均PASS，原条件保留）：**

1. `N12-12-A1`：所有N12前置功能验收通过且当前矩阵与代码/SDK/普通入口一致；Animation既有时钟/事件/根运动/恢复合同以及旧Scene/Behavior限制未被扩大宣称。
2. `N12-12-A2`：新路径覆盖普通Player/Studio原51项与对应增量场景；Rust/ADR0029/分层门禁保留原断言/失败/ignored并按改动范围复验，不以文档或编译替代运行。
3. `N12-12-A3`：逐项删除被替换旧实现/临时兼容分支并保留来源与失败；所有资源/线程/进程退休。功能集合完成与N08/N09/C11及各新目标性能/设备资格分别判定。

## 后续扩展 N13

N13不作为N12基础完成的前置。默认优先联网→移动→Web，再按项目需求选高级渲染、物理、导航、音频、媒体/XR、无障碍、生态；主机取决于合法SDK与设备。表内依赖是能力前置；这些宽领域的每个子项实施前仍要确定有界合同，不能凭一个示例把整个领域标为完成。没有自动采购、安装或发布授权。

### N13-01 联网传输、会话与基础复制

前置：N12-01、N12-02。状态：`DONE`（仅network-session/1有界子合同）；Godot对照：[高级多人网络](https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html)。

**当前实现：** network-session/1已落入唯一Networking Server、Platform TCP端口、Runtime事务SDK和普通Player Host；三目标当前源码普通Player/Studio、完整Workbench与离线无头已验证。子集为可信本机/LAN的一权威端/一客户端、显式数字地址和有界标量快照/意图。详见[实施合同及职责/状态/调用关系](contracts/N13-01-NETWORKING.md)。

**职责与状态：** Platform持socket/字节队列/worker，Networking Server持帧/握手/连接代际/顺序，Runtime持玩法权限与复制状态，Application持会话组合与Tick边界，Host注入固定角色和私密端点配置；上层经唯一Game SDK消费，不持socket或网络回调写World。

**实际落点：** `crates/platform/{api,drivers}/src/network.rs`、`crates/servers/networking`、`crates/engine-runtime/src/{network.rs,execution/network.rs}`、`crates/engine-application/src/{network.rs,execution/network.rs}`、`crates/player/src/network_host.rs`、Compiler/Schema/Game SDK及普通路径验收脚本。

**拆分及清退：** 之前不存在游戏联网实现，无旧网络owner需迁移或删除；既有Studio IPC保留编辑器职责。在线存读档/场景替换显式拒绝，无头NativeProjectSession拒绝新网络选择。审计旧495个路径和原断言，禁止恢复旧转发层。

**后续子集：** TLS/公网身份与安全、DNS/其他传输、多peer拓扑、匹配/中继、专用无头联网Host、预测回滚均未实现/未验收。不能用本子合同扩大支持范围。

**功能验收（A1/A2/A3在network-session/1有界子集均PASS；原条件保留）：**

1. `N13-01-A1`：双进程客户端/权威端验证连接、消息顺序、丢包/乱序/重复/断线/重连、超限与恶意包；旧连接消息拒绝，无隐式双权威；回滚预测另需独立确定性合同。
2. `N13-01-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-01-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

**当前证据与限制：** 三目标2503 native/1551 Host输入一致；Rust1763 PASS/223 ignored、原51+51、ADR28、355分层负控、88隐私编译控制通过；原TS4/GPU shadow顺序失败保留。汇总见`artifacts/engine-product/N13/network-acceptance-01/acceptance.json`。实际网络故障验证使用真实TCP回环双进程，不提升物理LAN/WAN或性能设备资格。

### N13-02 Android/iOS平台端口

前置：N12-12。状态：`IMPLEMENTING`；Godot对照：[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

**当前与缺口：** N13-02 已实现显式 mobile2d 与移动端口，Android/iOS模拟器已验证文字/触摸、旋转、生命周期和退休；三桌面当前源码普通Player/Studio通过。iOS跨进程恢复保留原过载保护及单步恢复前提，系统音频中断仍需真机补证。A2/A3通过，A1不作整项通过；性能、真机和正式签名独立。 实际支持边界及失败见[移动端口合同](contracts/N13-02-MOBILE-PORTS.md)。

**职责／状态：** Driver持移动窗口/触摸/虚拟键盘/权限/挂起；Application协调生命周期；Server保持领域状态，工具链负责包和签名配置。 状态按本项职责归属唯一所有者；内容版本、设备/连接代际、取消和退休必须进入合同。

**实际起点：** [`crates/platform/api/src`](../../crates/platform/api/src)；[`crates/platform/drivers/src`](../../crates/platform/drivers/src)；[`crates/player/src`](../../crates/player/src)。

**实际落点：** `crates/platform/api/src/mobile.rs`、`crates/platform/drivers/src/mobile/`、`crates/player/mobile-entry`与共享`src/app.rs`、Application生命周期、Rendering表面代际、Audio流中断、`studio/workspace/studio-mobile-build-service.ts`、`packaging/mobile/`。

**交付：** `mobile-host/1`、显式`rendering-mobile2d/1`、实际Android/iOS Simulator ABI包与源码绑定记录；资源/存档沙箱及生命周期复用唯一运行时。音频中断按各目标实测单列，iOS仍待真机补证。

**功能验收（原条件保持；中间证据不提升完成状态）：**

1. `N13-02-A1`：实际目标中立项目验证触摸/IME、旋转、前后台、权限拒绝、音频中断、保存退出和恢复；SDK/签名/实体设备缺失逐项NOT_RUN，模拟器不替代设备资格。
2. `N13-02-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-02-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

**验收记录：** [N13-02 移动端口](contracts/N13-02-MOBILE-PORTS.md)。原三条条件不改；A2/A3通过，A1尚有明确未执行的系统/设备项目，任务保持IMPLEMENTING。

### N13-03 Web/WASM运行与浏览器平台

前置：N12-12。状态：`DONE`（仅显式有界合同）；Godot对照：[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

**当前与缺口：** N13-03 有界 Web/WASM 子集已完成：同一 Runtime/World/QuickJS，Canvas矩形、键鼠、异步存档及离线包；真实Edge13项、Windows Player/Studio各51项及Ubuntu/macOS双Host普通路径通过。未开放Text/UI、游戏音频、3D等能力，其他浏览器未验收。N13-02仍IMPLEMENTING，A1未全验收；性能、设备、真机与签名独立。

**职责／状态：** 浏览器适配持canvas/用户手势/存储/权限；Application协调异步生命周期；World与VM继续唯一权威，不移入Studio或新JS玩法runtime。 状态按本项职责归属唯一所有者；内容版本、设备/连接代际、取消和退休必须进入合同。

**实际起点：** [`crates/platform/api/src/files.rs`](../../crates/platform/api/src/files.rs)；[`crates/engine-script-quickjs`](../../crates/engine-script-quickjs)；[`crates/engine-runtime/src`](../../crates/engine-runtime/src)；[`studio/runtime-host`](../../studio/runtime-host)。

**实际落点：** `crates/platform/drivers/src/web`；`crates/player/web-entry`、`crates/engine-application/src/browser.rs`、`crates/servers/*/src/browser.*`；`packaging/web`。

**交付：** 显式web-player/1、canvas-rectangles/1与web-support/1；原Studio编译输出、源绑定WASI构建、SHA256离线包、真实浏览器设备端口、原Runtime及异步存档。详见[职责/限额/证据/清退合同](contracts/N13-03-WEB-PLATFORM.md)。

**功能验收（A1/A2/A3按上述有界子集通过，原条件不变）：**

1. `N13-03-A1`：实际浏览器离线包验证启动、输入、Web音频解锁、后台、存档配额拒绝/提交、刷新恢复及退出；浏览器/Worker限制和缺失图形能力显式记录。
2. `N13-03-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-03-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

**未实现能力与未验收范围：** Text/UI、游戏音频、3D/WebGL/WebGPU、纹理、Physics/Navigation/Animation/联网与Studio Web编辑器未开放；Firefox/Safari/移动浏览器及物理配额耗尽NOT_RUN。它们不是本轮已通过能力，也不属于已完成设备资格。

### N13-04 高级光照与后处理

前置：N12-10。状态：`DONE`（有界SSR/HDR Bloom）；Godot对照：[功能清单](https://docs.godotengine.org/en/stable/about/list_of_features.html)。

**当前与缺口：** N13-04 有界 SSR／HDR Bloom 已完成功能验收：显式 rendering-features/2，Rendering 按 View 独占资源，Platform 只报设备事实，上层传递冷意图；关闭时保留原画面。三桌面当前源码普通 Player／Studio NativePreviewService、Windows 原51项/端、Edge 原13项及6项真实GPU检查通过。原TS4项、GPU7成功/1失败及历史SDK失败保留。N13-02 A1、Web能力缺口、性能、实体设备与签名继续独立。 完整实时GI、体积雾、材质粗糙度反射及任意后处理图仍未交付，不将旧AO/一阶间接光重复计为新增。

**职责／状态：** Rendering独占有界SSR/Bloom算法、每View目标/参数/命令依赖/退役及实际档位选择；Platform只提供设备事实/代际/完成；Application验证冷意图与目录闭包，Presentation交付视图，Runtime/World无新增GPU状态。 SSR/Bloom不保留跨帧历史；每效果16 B/pixel，合计最高256 MiB新增纹理，参数缓冲176 B另计；无隐式降分辨率/采样。

**实际起点：** [`crates/servers/rendering/src/gpu_wgpu/render_pipeline`](../../crates/servers/rendering/src/gpu_wgpu/render_pipeline)；[`crates/servers/rendering/src/native_reflection_probes.rs`](../../crates/servers/rendering/src/native_reflection_probes.rs)。

**实际落点：** `crates/servers/rendering/src/gpu_wgpu/render_pipeline`。

**交付：** 显式/2准入、逐效果optional/required降级、每View资源与生命周期、SSR→原透明/天气→Bloom→原曝光/色调映射→2D/UI；旧/1与受限移动/Web保持原合同。实现/顺序/迁移与来源证据见[实施合同](contracts/N13-04-ADVANCED-IMAGING.md)。仅清退曝光硬编码输入依赖，原算法/断言保留；无待删除的重复SSR/Bloom所有者。

**功能验收（以下原条件在本轮有界子集均通过）：**

1. `N13-04-A1`：每个效果以固定场景/画面、关闭基线、遮挡/透明/相机切换/设备失效及内存预算验证；画质和成本分开报告，不以降质宣称达标。
2. `N13-04-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-04-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-05 高级物理、布娃娃与软体

前置：N12-07。状态：`DONE`（有界骨段布娃娃／节点弹簧软体）；Godot对照：[PhysicsServer3D](https://docs.godotengine.org/en/stable/classes/class_physicsserver3d.html)。

**当前与缺口：** N13-05 有界高级物理已完成功能验收：显式3D球铰/阻尼弹簧、刚体骨段布娃娃与节点弹簧软体；Physics独占组模式/求解器，World Systems持全成员权限和共享待提交预算，Runtime持提交/恢复，Platform无新增物理状态。三桌面当前源码普通Player／Studio、Windows原51项/端、Edge原13项通过。原断言、TS4项、GPU7成功/1失败及历史SDK失败保留。N13-02 A1、Web缺口、性能、实体设备与签名继续独立。 蒙皮重定向/部分动画混合、布料表面/FEM/体积守恒/撕裂及车辆模型均未交付。

**职责／状态：** Physics Server持唯一组定义/当前模式/成员索引/实际约束与完整solver；World Systems持语义组件绑定、全成员权限和共享待提交意图，Runtime持固定Tick/提交/失败/完整存档组合；Platform无新增物理策略或状态。Presentation只消费已提交实体变换。

**实际起点：** [`crates/servers/physics/src`](../../crates/servers/physics/src)；[`crates/engine-runtime/src/systems/physics`](../../crates/engine-runtime/src/systems/physics)。

**实际落点：** Physics `assemblies.rs`/`checkpoint_advanced.rs`；Systems `physics_assemblies.rs`/恢复权限；Compiler `native-physics-assemblies.ts`；Schema `/4`及单一SDK增量。详见[合同与迁移](contracts/N13-05-ADVANCED-PHYSICS.md)。

**交付：** 先冻结版本/预算/唯一状态，再Server高级关节与组，再Systems/Runtime/SDK与恢复，最后普通三桌面/Web回归。所有组共用原求解器和命令预算；旧Pose后端写入收敛为一个函数，无旧布娃娃/软体实现待删，495历史旧路径仍不存在。

**功能验收（以下原条件在本轮有界子集均通过）：**

1. `N13-05-A1`：中立布娃娃或车辆逐项验证驱动权切换、接触、暂停/恢复/销毁与存档；明确不可恢复状态和失败终结，禁止伪称只有组件回滚即solver回滚。
2. `N13-05-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-05-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-06 更大规模导航与世界驻留

前置：N12-08、N12-12。状态：`DONE`（有界区域图／派生导航网格驻留）；Godot对照：[NavigationServer3D](https://docs.godotengine.org/en/stable/classes/class_navigationserver3d.html)。

**当前与缺口：** N13-06 有界区域导航与导航网格驻留已完成功能验收：显式3D区域图，最多256冷区域/1024共享入口/8驻留网格，入口移动删除、区域可用性、版本重规划与完整恢复；Navigation独占图/查询/LRU，Systems持全代理权限与待提交意图，Runtime持提交/失败/恢复，Platform无新增导航状态。三桌面普通Player／Studio、Windows原51项/端、Edge原13项通过。原断言及TS4、GPU7成功/1失败、历史SDK失败保留。N13-02 A1、Web缺口、完整World分页/原点重定位、性能与设备资格继续独立。

**职责／状态：** Navigation Server持唯一区域图、可用性/连接位置、地图版本、查询/路径/FIFO和网格LRU；World Systems持全代理权限、语义绑定和有界待提交意图；Runtime持Tick/提交/失败/完整候选恢复与原World活动权威；Physics持最终碰撞/位置；Resources持原冷内容租约；Platform无新增导航状态。

**实际起点：** [`crates/servers/navigation/src/residency.rs`](../../crates/servers/navigation/src/residency.rs)；[`crates/engine-runtime/src/scene`](../../crates/engine-runtime/src/scene)；[`crates/engine-runtime/src/systems`](../../crates/engine-runtime/src/systems)。

**实际落点：** Navigation `residency/topology.rs`/`residency/checkpoint.rs`；Systems `navigation_regions.rs`及`navigation/checkpoint.rs`；Compiler `native-navigation-regional.ts`与独立Schema/4、单一SDK增量。Scene活动权威与Platform端口保持。详见[合同与迁移](contracts/N13-06-NAVIGATION-WORLD.md)。

**交付：** 先冻结合同/职责和失败，再共享Server构造/拓扑/驻留/恢复，再Systems权限/延迟提交/SDK，最后三桌面和Web原路径。旧静态专用构造/恢复分派与Compiler重复验证已收敛；原版本策略保持，无第二套地图/查询器，495历史退休路径保持。

**功能验收（以下原条件在本轮有界子集均通过）：**

1. `N13-06-A1`：长距离跨区、连接移动/删除、部分区域不可用和查询取消验证版本/可达性；旧区域退休与检查点一致，规模及长时资格另建档案。
2. `N13-06-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-06-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-07 音频输入、高级DSP与空间音频

前置：N12-09。状态：`DONE`（显式有界子集）；Godot对照：[AudioServer](https://docs.godotengine.org/en/stable/classes/class_audioserver.html)。

**当前与缺口：** N13-07有界桌面音频功能已完成，A1–A3通过。输入支持1–8离散声道并保持整帧；Mac六声道/16kHz实际采集及默认端点身份已验证。普通GameHost组合Audio输入所有者，Host持不可续期授权和有限回执，Audio持PCM/代际/缓冲，Platform持端点/流；普通退出、取消、EOF和load/recover撤销并退休输入，存档不能恢复授权。三桌面普通Player／Studio各26例、Windows原51项/端、Edge13项通过；原断言及TS4、GPU7成功/1失败、历史SDK失败保留。N13-02未完成项、Web缺口、性能和设备资格继续独立。

**职责／状态：** Platform只持端点/格式/流/许可，Audio持单录音代际/缓冲/CPU结果和输出效果历史，Host持授权与消费；Runtime/World只持既有意图/时钟/权限，Presentation只交付DTO；外部PCM不进存档或网络。

**实际起点：** [`crates/platform/api/src/audio.rs`](../../crates/platform/api/src/audio.rs)；[`crates/platform/drivers/src/audio/capture.rs`](../../crates/platform/drivers/src/audio/capture.rs)；[`crates/servers/audio/src`](../../crates/servers/audio/src)。

**实际落点：** Platform `audio/input.rs`/`endpoint.rs`和审计后的CPAL身份方法；Audio `input.rs`/`advanced.rs`/既有`graph.rs`；普通Host `audio/input_session.rs`、`host/persistence.rs`；中立`audio-input-control.ts`及NativePreviewService。前轮42项与本轮19项迁移分开保留，见[N13-07合同](contracts/N13-07-AUDIO-ADVANCED.md)。

**交付：** 冻结职责/版本/失败→输入端口/所有者→固定DSP/双耳与版本闭包→普通三桌面/浏览器回归→实际短采集→原断言/失败/清退审计。原/3专用分派收敛到显式/4选择的同一输出图；WASAPI回环仍仅诊断，未伪作麦克风。

**功能验收（保留以下原条件；A1–A3已通过；各目标及基线复用范围见合同）：**

1. `N13-07-A1`：实际输入端点验证拒权、切换、缓冲溢出、录制结束/取消及场景退出；DSP用固定PCM验证；实际听音、端点矩阵与录音隐私授权单独记录。
2. `N13-07-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-07-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-08 摄像头、视频与XR设备能力

前置：N12-10、N12-11。状态：`IMPLEMENTING`；Godot对照：[XRServer](https://docs.godotengine.org/en/stable/classes/class_xrserver.html)。

**当前与缺口：** N13-08有界摄像头/视频纵切已接普通入口：Platform持Windows采集流，Media持CPU解码/帧代际/独立时钟，Rendering持纹理，Host持不可续期授权与场景退休。三桌面各原22+媒体2例、Windows原51项/端及Edge原13项通过；Windows实际摄像头在2秒授权上限内只处理内存帧并验证退出；实采绑定来源3，随后来源4仅收紧空命令字段解析，未重复采集。A2/A3通过，A1仍NOT_RUN，任务保持IMPLEMENTING：Linux/macOS采集适配器和XR运行实现未完成，XR头显本轮不可用。N13-02、Web缺口、性能与设备资格独立；原断言和TS4/GPU7成功1失败/历史SDK失败保持。

**职责／状态：** Platform设备流/格式/原生退休；Media CPU帧/解码/独立时钟；Rendering GPU纹理/上传/提交寿命；Host可信授权/文件根/显示交付/场景退休。Runtime/World/Resources不持外部媒体会话。 外部帧和媒体时钟不进入World、存档、复制或权威Tick。Host最多一个待确认GPU交付；成功退休可重复调用，失败继续保留重试；旧许可不能由load恢复。

**实际起点：** [`crates/platform/api/src/lib.rs`](../../crates/platform/api/src/lib.rs)；[`crates/engine-presentation/src/views`](../../crates/engine-presentation/src/views)；[`crates/servers/rendering/src`](../../crates/servers/rendering/src)。

**实际落点：** `platform/api/{camera,xr}.rs`、`platform/drivers/camera*`、`servers/media`、Rendering私有`gpu_wgpu/media`、Host `media_session`及中立`media-control.ts`；见[合同](contracts/N13-08-MEDIA-DEVICES.md)。

**交付：** Windows采集及有界AGMJPEG1解码/显示纵切；原单一Runtime与RenderOwner复用。未存在旧媒体所有者，无空XR Server。实际源/旧路径/失败证据分项保留。

**功能验收（原条件保持：A1未全执行，A2/A3有界范围通过）：**

1. `N13-08-A1`：先选择一种设备纵切，验证权限拒绝/格式/帧代际/暂停/断开和GPU退休；XR追踪丢失、多视图及预测时钟不得污染权威Tick，未有设备不标PASS。
2. `N13-08-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-08-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-09 无障碍、扩展文本与平台交互

前置：N12-03、N12-04、N12-06。状态：`IMPLEMENTING`；Godot对照：[DisplayServer](https://docs.godotengine.org/en/stable/classes/class_displayserver.html)。

**当前与缺口：** N13-09有界桌面无障碍桥接已接普通入口：UI生成语义，Interaction持已呈现身份/焦点，Platform持AccessKit适配与有界动作队列，Host复用原输入及退休；Text/Rendering/Runtime原职责保持。三桌面各原22+无障碍2+字体2+媒体2例、Windows原51项/端及Edge原13项通过；Windows系统树与键盘导航、Linux实际AT-SPI树/焦点/触发/文本已验证。Mac外部AX查询缺权限，A1仍NOT_RUN，任务IMPLEMENTING；A2/A3有界范围通过。N13-02、N13-08原缺口、Web能力、性能与设备资格独立，原失败不改判。

**职责／状态：** UI生成脱离布局的语义值；Presentation交付同代际View；Interaction持已呈现身份/键盘焦点/动作资格；Platform持系统树/平台节点ID/缓存和32项队列；Host回主线程组合原输入。Text/Rendering/Runtime不持OS辅助对象。 系统编号与队列仅在Bridge；权威UI焦点沿原Interaction；Host纯文本仍由原UI Document和Interaction文本会话持有。所有可操作目标只来自已呈现View，旧代际/禁用/已退休请求拒绝。

**实际起点：** [`crates/ui/src/document_v2`](../../crates/ui/src/document_v2)；[`crates/engine-interaction/src`](../../crates/engine-interaction/src)；[`crates/servers/text/src`](../../crates/servers/text/src)；[`crates/platform/api/src`](../../crates/platform/api/src)。

**实际落点：** Core/UI语义值、Interaction已呈现树、Presentation View、Platform API/Drivers accessibility、Host accessibility_host；见[合同](contracts/N13-09-ACCESSIBILITY.md)。

**交付：** 有界桌面系统树与原输入纵切；完整高级文本/TTS/辅助交互仍为后续子项，不以一个桥接替代全领域验收。

**功能验收（原条件保留：A1未全执行，A2/A3有界范围通过）：**

1. `N13-09-A1`：中立菜单/列表/文本输入验证键盘可达、焦点变化、读屏内容与语言回退；不支持平台明确报告，真实辅助设备/语言矩阵另验。
2. `N13-09-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-09-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-10 扩展插件与更多内容格式

前置：N12-01、N12-02、N12-12。状态：`DONE`（内部受信任导入扩展子集）；Godot对照：[ResourceLoader](https://docs.godotengine.org/en/stable/classes/class_resourceloader.html)。

**当前与缺口：** N13-10有界内容扩展已完成：工具层独占受信任导入器的清单、版本、权限声明、调用和代际退休；sRGB QOI经真实素材Worker转为待审PNG，原Resources/Rendering消费及生命周期保持。三桌面各原22+字体2+媒体2+扩展2例通过；Windows完整Electron素材选择及Edge原13例/Web合同10例通过，Web贴图仍明确拒绝。动态第三方/原生插件、后端热替换和更多格式未交付；N13-02、08、09原缺口、原失败、性能和设备验收继续独立。

**职责／状态：** Contracts定义内部清单/选择/回执与预算；Validation纯QOI解码；Compiler持受信任注册表、代际、准入与PNG编码；素材工具组合读取已选字节并产出待审草稿。Resources持CPU产物/租约，Rendering持图像解释和GPU，Platform不持导入器或上层状态。 注册表与单次调用属于冷导入Worker，finally卸载退休；令牌身份/代际不可伪造或跨注册表复用，卸载后旧调用拒绝。PNG为独立版本化内容，随后走原内容租约与GPU退休；不在Tick、World或Application加载扩展代码。

**实际起点：** [`studio/compiler`](../../studio/compiler)；[`studio/resource-validation`](../../studio/resource-validation)；[`crates/servers/resources/src`](../../crates/servers/resources/src)；[`crates/engine-core/src`](../../crates/engine-core/src)。

**实际落点：** `studio/contracts/content-extension.ts`、Compiler注册表/PNG编码、Validation QOI、素材sourceDraft与原Electron选择器；原Resources/Rendering/Platform代码未改。见[合同](contracts/N13-10-CONTENT-EXTENSIONS.md)。

**交付：** 内部TS值ABI与engine:qoi修订1；仅测试隔离目录安装/调用/卸载及待审草稿，未安装用户插件或发布用户库。更多格式逐项后续。

**功能验收（原条件保留，三条在上述有界子集通过）：**

1. `N13-10-A1`：一个实际格式/扩展完成安装声明、准入、调用、版本冲突拒绝和卸载退休；符号/许可/权限及破坏性升级可诊断；实际安装/发布按当次授权。
2. `N13-10-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-10-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

### N13-11 主机与其他受限平台端口

前置：N12-12。状态：`IMPLEMENTING`（预检/拒绝子集通过，实际目标NOT_RUN）；Godot对照：[平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

**当前与缺口：** N13-11受限平台预检与拒绝子集已验收，任务仍IMPLEMENTING：Platform持中立合同和不可用事实，Host/导出工具执行有界准入，Servers/Runtime无厂商状态；显式受限目标不再被忽略后生成桌面包。三桌面普通Player/Studio各28项、真实MCP及拒绝后普通导出通过；Mac标准输出管道适配已修复。用户确认无SDK/设备，原A1保持NOT_RUN，厂商端口/目标运行未交付。N13-02、08、09、Web、原失败、性能与设备资格继续独立。

**职责／状态：** Platform API持版本化中立请求/事实；Drivers报告编译宿主与未实现端口，不加载厂商SDK。Compiler严格验证报告；Host/导出工具持可信Player查询、预算与拒绝策略。Servers/Runtime/Application保留原权威状态和生命周期，不依赖厂商或冷工具。 预检是无缓存的单次冷查询，无World/GPU/设备会话；Host只持子进程和回执。拒绝早于内容编译、构建锁和输出。未来真实端口的设备代际/取消/退休、SDK与包约束仍须实机验收。MCP输出队列/收据所有者不变，POSIX可写就绪适配只持固定stdout描述符。

**实际起点：** [`crates/platform/api/src`](../../crates/platform/api/src)；[`crates/platform/drivers/src`](../../crates/platform/drivers/src)；[`packaging`](../../packaging)。

**实际落点：** Platform API/Drivers的`restricted.rs`、Player查询入口、Studio Contracts/Compiler/构建准入、`packaging/restricted/preflight.mjs`；Host的`mcp-output-stream.ts`。见[合同](contracts/N13-11-RESTRICTED-PLATFORM-PORTS.md)。

**交付：** 当前只有版本化不可用事实与严格拒绝，无厂商适配或桌面冒充；取得许可/工具链/设备后实施目标端口，原验收条件不改。

**功能验收：A1保持NOT_RUN；A2/A3在预检、拒绝和原桌面路径范围通过，原条件文字保留。**

1. `N13-11-A1`：获得合法SDK和目标设备后，按选定目标跑普通功能/存储/输入/挂起/退出与导出验证；厂商认证/安装/发行和性能设备资格另列，缺条件保持NOT_RUN。
2. `N13-11-A2`：明确Schema/SDK/准入、能力失败、状态归属和后端边界；有真实普通入口消费并通过对应Player/Studio增量案例，保留原断言、失败和门禁。
3. `N13-11-A3`：记录源码/构建/目标/后端与实际支持子集，清退被替换路径并验证退休；每个子项独立验收，缺许可、环境或设备保持NOT_RUN，性能和设备资格不由功能验收提升。

## 范围外

| ID | 能力 | 原因与边界 |
| --- | --- | --- |
| O01 | Godot/Unity项目、脚本API和插件ABI的直接兼容 | 借鉴职责与能力，不承诺第三方项目无迁移导入或二进制兼容。 |
| O02 | 完整DCC/CAD/雕刻及影视离线渲染替代 | 已有模型工具和运行渲染保留；通用工业建模或影视工具链不纳入本轮引擎基础/扩展验收。 |
| O03 | 账号、支付、匹配托管、云运营与云协作SaaS | 游戏联网属于N13-01；云业务服务和多人创作协作属于独立产品，不塞入Platform或游戏Servers。 |
| O04 | 背包、任务、战斗、经济、战术编队和胜负规则 | 属于项目/示例库；引擎提供数据、运动、避障和表现能力，不固定玩法。 |
| O05 | 任意设备/无限规模/固定帧率的无条件保证 | 支持按版本、后端、负载和实测档案声明；未知或超限必须有拒绝/降级合同，不能用架构名称承诺。 |

这里的范围外不再包含游戏联网、移动、Web、主机或有界世界扩展；这些已进入N13。固定帧率/任意规模的无条件承诺仍不成立。Godot全量API、编辑器生态和所有渲染特性逐项兼容不是验收目标。

## 平台支持与独立资格

| 目标 | 功能实施／普通路径 | 性能／设备资格 |
| --- | --- | --- |
| Windows | 当前源码普通Player/Studio各51项及N12-01–10增量功能验收已记录；不代表其他目标平台 | N08/N09/C11原失败与暂缓保留，未形成完整资格 |
| Linux x86_64 GNU | N12-11：Ubuntu原生目标场景及完整Electron Workbench PASS（需正常沙箱配置，临时权限已恢复）；其他架构/发行版NOT_RUN | `NOT_QUALIFIED`，各目标另建硬件/后端/负载档案 |
| macOS aarch64 | N12-11：macOS26.2 / Apple M4 / Metal / CoreAudio，当前原生与完整Studio功能PASS；x86_64未运行 | `NOT_QUALIFIED`；性能、设备/焦点矩阵、签名/安装/发布独立 |
| Android/iOS | N13-02，`IMPLEMENTING`；模拟器有界子集已验证，A1未全验收 | `NOT_RUN`；模拟器不能替代实体设备资格 |
| Web/WASM | N13-03，`DONE`有界子集；Edge157真实13项通过，原Runtime/VM、Canvas2D/IndexedDB | 其他浏览器/性能/设备`NOT_RUN`；未实现能力单列，不自动扩展 |
| 主机/其他受限平台 | N13-11为`IMPLEMENTING`；预检/拒绝子集通过，厂商端口未实现，原A1 `NOT_RUN` | 用户确认无SDK/工具链/设备；目标运行、签名/认证/发行与性能设备资格独立 |
| 无头运行 | 复用已有Runtime；现有来源验证保留，新目标逐一验证 | 无窗口不等于已具备联网权威服务器或达到吞吐资格 |

每个能力至少分开记录：实现、编译/SDK准入、普通入口、性能、设备。功能报告绑定源码、构建、OS/架构、后端、合同版本和输入；不以库可编译、模拟端口、一次启动或枚举注册替代真实交付。功能失败保持FAIL；条件缺失保持NOT_RUN/明确暂缓，不能改成不适用后宣称全通过。

N08-09继续处理执行节奏/稳定帧率；N08其他内存、启动和长时项目、N09交付以及C11范围保持原任务与原断言。新平台从未测开始补充自身资格记录，不能沿用Windows性能结论。既有51项普通检查、Render API原35控制与现51编译检查、17入口/85变异及ADR0029门禁保持，改到相关合同再增量验证；初始建表阶段仅更新文档；后续N12实施验收以各任务来源绑定证据为准。

效率要求贯穿功能设计：版本化资源与缓存、增量更新、有界队列/容量、取消/合并、缓冲复用、明确线程和提交退休、避免每帧全量扫描/分配。每步报告实际成本和未知项，不把有界设计写成性能PASS；不以降质、减少负载、删失败或绕过普通路径达标。

## 初始建表文档验收（历史范围）

检查唯一计划依赖、条目状态、全部原57项任务/171条条件及证据不变，原N08/N09/C11与设备约束不变；校验源码/检查器未改、文档链接与公开镜像一致。运行 `npm run sync:engine:board-docs` 和 `npm run check:engine:planning`；新文档/范围文档额外同步镜像，不改代码里的文档目录注册。记录在 `artifacts/engine-product/server-platform-capability-plan-20261112-01/`。这仅是文档正确性，不完成任何N12/N13验收。
