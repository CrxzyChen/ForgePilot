# ADR 0029：引擎架构目录、模块依赖与整理边界

2026-11-15重新对照Godot官方文档、ADR0029/0035与实际源码：N12全部12项、N13七项完成有界合同；N13-02/08/09/11仍IMPLEMENTING且A1 NOT_RUN。职责主干、实际依赖与495条登记旧路径清退保持；不等于Godot全能力或完整产品资格。代码缺口与环境NOT_RUN分列，性能/设备/发行独立；本次仅核查和更新文档，不改实现、原断言或验收状态。 见[当前能力审计](../development/N12-N13-CAPABILITY-AUDIT.md)；本表与机器规则33域同步，未扩大依赖白名单。

N11-16来源结论：N11-16已关闭AR04 Rendering inspection门禁覆盖缺口：17入口绑定条件属性、85种移除/放宽/伪装变异拒绝、51项普通release编译正反例通过，原35项控制与全部原断言保留。实际29包/187负例、八组原28领域用例及新跑普通Player/Studio各51/51通过。完整Rust经源码/输入/二进制哈希一致后复用1668成功/0失败/220原ignored；N11-16未改运行实现。详见[N11-16验收](../development/contracts/N11-16-RENDERING-INSPECTION-GUARDS.md)。N11-01–16已完成限定架构验收；性能、设备和完整产品资格独立，当时下一项N08-09。

阅读范围：以下N11各阶段计数、失败和“下一项”均属于当时来源；当前规划以本页首段、能力补齐方案及唯一计划为准，既有架构验收以N11-16合同为准，原N11-15三项关闭记录及AR04漏检证据保留。
2026-11-11 目标修订：完整上层 / Servers / Platform 组织以 [ADR 0035](0035-layered-engine-composition-servers-platform.md) 和[逐模块迁移清单](../development/ENGINE-CODE-ORGANIZATION.md)为准。**本文实际依赖上限仍有效；N11 已按真实迁移登记 Platform、模拟 Servers、Resources、完整 Rendering owner、Text、Audio、Storage 、原生 Presentation 和 Application。** N11 首次提取真实实现时逐包登记新目录/包名/API/第三方依赖；目标路径不是自动批准的新边。运行域已在 N11-08 更名并归位为 WorldRuntime；中立 Platform 与模拟 Server/System 已完成各自来源限定迁移，Rendering 与 Text 已完成来源限定迁移；Audio 的职责分离与最终验证见 N11-07 合同，历史验收不扩大。

日期2026-09-30。状态：新R10框架整理与适用迁移验收完成，15/15。ADR0028继续定义唯一公开SDK与权责；实际入口和检查方法见 [框架工作流](../ENGINE-FRAMEWORK-WORKFLOW.md)，能力资格与负责人确认分别记录。

## 域与允许依赖

| 域 | 实际位置 | 职责与状态归属 | 允许依赖上限 |
| --- | --- | --- | --- |
| core | `crates/engine-core/` | 稳定语义 ID、基础类型、错误/预算 DTO | 无其他产品域 |
| world | `crates/engine-world/` | 唯一常驻组件、索引、层级、实例成员/生命周期 | core |
| guest | `crates/engine-script-quickjs/` | QuickJS VM、沙箱、基础受控绑定；后端适配在 runtime | core, world |
| runtime | `crates/engine-runtime/` | WorldRuntime、Scene/Behavior、World Systems、权威 Tick/提交/恢复 | core, world, guest, physics, navigation, animation |
| player | `crates/player/` | 程序入口、OS 事件执行适配、装配和诊断；不拥有世界/GPU 算法 | core, runtime, animation, ui, interaction, platform-wait, platform-api, platform-drivers, resources, rendering, text, audio, storage, native-presentation, application, media |
| physics | `crates/servers/physics/` | 物理解算及后端状态；世界组件映射在 Systems | core |
| navigation | `crates/servers/navigation/` | 导航图/路径算法与查询状态；权威集成在 Systems | core |
| animation | `crates/servers/animation/` | CPU 采样、评估与内容解释 | core |
| ui | `crates/ui/` | UI 布局/几何命中；字体与字形不在此 | core |
| contracts | `studio/contracts/` | 纯 DTO、预算和校验；无宿主全局/I/O | 无其他产品域 |
| sdk | `sdk/game-sdk/` | 唯一公开 SDK 声明/描述契约 | contracts |
| compiler | `studio/compiler/` | 项目准入、内容编译、依赖闭包和运行包 | contracts, sdk, math, validation |
| host | `studio/runtime-host/` | 进程/Worker、会话身份、有界输入和回执 | contracts, compiler, validation |
| presentation | `studio/presentation/` | TS 已提交结果到 Studio 展示的适配 | contracts, math, validation |
| control | `studio/commands/、workspace/、external-art/、server/ 等已登记规则` | 人工/AI 工具、编辑审批/审计；external-art 为冷 DCC 创作 | contracts, compiler, host, presentation, sdk, math, validation |
| math | `studio/engine-math/` | 纯值数学 | contracts |
| validation | `studio/resource-validation/` | 纯资源解析/值校验 | contracts, math |
| interaction | `crates/engine-interaction/` | 设备动作、焦点、可见 UI 命中与输入意图 | core, runtime, ui, platform-api |
| platform-wait | `crates/platform/drivers/wait/` | OS 唤醒/期限等待，不拥有调度或 Tick | 无其他产品域 |
| platform-api | `crates/platform/api/` | 中立设备、文件、PCM/流及完成契约 | core |
| platform-drivers | `crates/platform/drivers/` | OS/窗口/图形/音频/文件实际适配与设备完成 | platform-api, core |
| resources | `crates/servers/resources/` | CPU 内容版本、任务、缓存/租约及容量；不拥有 GPU generation | core, platform-api |
| rendering | `crates/servers/rendering/` | RenderScene、GPU generation/缓存/退休、渲染算法和字形图集 | core, animation, resources, platform-api, platform-drivers, platform-wait, text |
| text | `crates/servers/text/` | 字体、度量、排版、CPU 字形缓存 | core |
| ui-host | `crates/ui-host/` | 独立 UI 协议进程，组合 UI 与 Text | ui, text |
| audio | `crates/servers/audio/` | 播放/混音/解码/游标与设备代际策略；Driver 执行设备流 | core, resources, platform-api |
| storage | `crates/servers/storage/` | 存档容器、I/O 作业与结果；不捕获或安装 World | platform-api, core |
| networking | `crates/servers/networking/` | 有界字节帧、握手、连接epoch、消息顺序与超时；不持World、VM或socket实现 | platform-api, core |
| native-presentation | `crates/engine-presentation/` | 提交投影、View、UI/音频派生绑定及交付状态 | core, runtime, interaction, ui, text, rendering, audio, resources, animation |
| application | `crates/engine-application/` | GameSession 应用生命周期/替换控制与实际执行组合；注入中立联网端口 | core, runtime, native-presentation, rendering, audio, storage, text, resources, networking, platform-api, media |
| player-entry | `crates/player/mobile-entry/` | Android ABI窄入口，调用同一Player库；不拥有运行时或设备策略 | player |
| web-entry | `crates/player/web-entry/` | WASM导出ABI入口，调用同一Application会话 | application |
| media | `crates/servers/media/` | 有界CPU媒体帧、解码/时钟/会话代际；无World或GPU所有权 | core, platform-api |

本表按当前 `R10-ARCHITECTURE-BOUNDARIES.json` 的 33 域逐项同步；所有权精确前缀以 OWNERSHIP.json 为准。本轮没有扩大允许依赖。R10 原轮次是历史 **FRAMEWORK_ONLY**；N11 当前分层实现按各合同独立验收，不追溯扩大 R10。

这些依赖是上限。第三方后端分别登记；测试/dev依赖单列，不用测试例外污染生产依赖。TS边界包括类型导入、重导出与静态可解析动态导入；Cargo检查直接与传递生产依赖。例外事前登记理由、范围、期限和验证，不能临时加白名单消除失败。

world通过语义ID与受控访问端口提供能力，不拥有VM、窗口或宿主进程。guest调用端口而不持有公开引擎句柄；runtime组合world、guest和计算后端，负责顺序执行与提交。Player只消费运行库和提交结果，不自建第二份玩法世界。

compiler只依赖契约、SDK源与单列的纯数学/资源校验；共享Scene文档和渲染设置类型不得定义在编辑器服务中再反向导入运行契约。host不直接调用呈现实现；控制面通过明确会话/发布接口协调host与presentation，防止相互依赖。

引擎内部直接调用和常驻状态保持；拆crate不是增加进程、JSON边界或全世界拷贝的理由。基础core只收稳定类型与契约，业务与工具编排留在各自域。

### N10-01 运行会话所有权

2026-10-24 的责任重构在唯一 `ai-game-runtime` 内新增 `session::GameSession`。
它拥有已编译执行器、会话身份、输入声明和待提交外部结果；输入准入、推进、提交消费及检查点邮箱策略由它执行。
Player 的普通入口持有会话端口，消费冷观察或增量 DTO；不再持有 `NativeExecution`，不修改检查点邮箱，不取得实时 world/VM。
既有 `native_session` 保持进程传输协议适配，未因此完成全部入口统一。

此纵切不新增 Cargo 包或依赖边，适用上表现有 runtime/player 上限，实际门禁照常执行。
[代码组织方案](../development/ENGINE-CODE-ORGANIZATION.md)中六个后续领域的依赖方向为建设约束；
第一次创建对应包时须将实际包名/依赖登记到门禁并验证，不因目标目录存在而放行未知包。
这不是扩大历史 R10 的验收；当前合同、删除映射和断言绑定见
[运行会话合同](../development/contracts/N10-01-RUNNING-SESSION.md)。

## 命名与迁移

公开名称保持Game SDK、game-sdk/2、@aigame/sdk、GameContext、game-runtime和ai-game-player。内部名称按职责调整，删除旧路径，不留兼容重导出。错误码、内部协议、检查点标签与公开接口语义保持；不把改名当版本升级，不在本轮新增API或改变协议语义。

唯一SDK声明和描述数据源已归位到sdk/game-sdk，模板安装、ADR0028与发现读取同步，公开声明内容保持。Rust运行库为ai-game-runtime，旧script-host源码入口已移除；Player仅通过core/runtime与准入端口接线。逐文件归属、移动映射、测试身份、允许依赖、实际能力缺口及既有失败在P64冻结，当前映射保留原始身份。已有SDK/模板资源与共享指令按已安装合同维护。

范围是框架结构整理、现有实现拆分与构建接线、依赖门禁、测试和开发指令。只修复结构迁移引入的回归；已有功能缺陷与缺口登记DEFERRED。新能力、SDK新API、算法、可玩游戏、视觉品质、性能优化/测量建设、发布和性能资格由后续计划定义。当前15项见 [R10机器计划](../design/R10-ARCHITECTURE-PLAN.json)。

## 既有共享计算与资源校验的落位

施工确认编译准入与呈现共用纯数学和资源数据校验。新增两个内部归属域只搬迁既有实现：`studio/engine-math/`依赖contracts；`studio/resource-validation/`依赖contracts与math。compiler、presentation与control可以消费它们。它们不得依赖编辑器、compiler、runtime-host、presentation、控制面或进程/文件I/O；既有文件访问与资源编译仍由compiler负责。这是结构细化，不增加SDK方法或算法。禁止通过把整套编辑器归为共享库绕过门禁。

## 实际内部端口与测试范围

`GuestVm`管理原有工厂、上下文与VM，通过借用回调安装既有SDK绑定；后端相关适配器留在runtime，guest无后端依赖。`WorldRestoreSource`仅借用原有检查点记录；world不依赖求解器或VM。基础BodyState/Orientation从物理实现抽入core，原求解器实现保持。端口不增加公开操作或每Tick序列化，不扩大任何恢复保证。

### R15 已提交姿态传输的依赖落位

后续功能轮次的 [已提交姿态传输合同](../design/R15-COMMITTED-POSE-DEFLATE-TRANSPORT-CONTRACT.json) 把有界无损编码归于 runtime；仅 `ai-game-runtime` 可直接依赖 `flate2`，使用锁定的 1.1.10 与 zlib-rs 后端。core、world 和 guest 的允许外部依赖不增加。TypeScript 解压属于 runtime-host 的进程适配器；纯数值与语义校验留在 resource-validation。presentation 只消费校验完成的 DTO 与内部端口，SDK 不暴露传输格式、压缩操作或缓存注册。实际 Cargo/TS 门禁按这一具体依赖检查，禁止依赖方向及未知外部库仍拒绝。该落位属于 R15 功能施工，不扩大历史 R10 的验收范围；性能和交付以新合同的实际证据为准。

Schema JSON是共享契约本身，可由contracts/compiler/validation读取，不是编辑器反向依赖。既有navigation→physics、Player→physics仅为dev测试依赖，生产图禁止这两条边；对应跨域测试不证明新的SDK交付。navigation的本地Recast是既有后端。world的任何VM/GPU/runtime依赖，包括dev依赖，均被实际门禁拒绝；这些限定例外不得泛化为下层依赖上层的许可。

### R16 宿主等待适配器

`studio/runtime-host/native-clock` 是 host 域的独立二进制 Cargo 成员，
只提供有界的顺序等待和 JSON 行回执。它不是运行时库，不依赖 engine/world/
guest/player；唯一直接外部依赖为 `serde_json`，实际 Cargo 门禁检查此限制。
控制层仍拥有 Tick 准入、期限和取消；等待不会进入权威世界或无头模拟语义。
施工和交付以 [R16 宿主时钟合同](../design/R16-HOST-CLOCK-CONTRACT.json) 为准；
目录及二进制存在不代表普通 Studio 接线或性能验收通过，不扩大历史 R10 验收。

### N08 Studio 原生启动程序

`studio/electron/native-launcher` 归于 Studio shell，提供进程初始化前的
V8 nursery 参数及原进程退出转交。它是 std-only 的独立二进制，不依赖
core/world/guest/runtime/player，也不承担仿真或工具协议。开发命令与 Windows
普通启动入口共用它；依赖门禁应验证实际 Cargo 图。容量与实际交付依
[N08 启动容量合同](../development/contracts/N08-STUDIO-STARTUP-CAPACITY.md)
验证，启动器源码或构建成功不代表内存资格，不扩大历史 R10 验收。


## N10-02 交互领域的实际依赖（2026-10-24）

新增实际库 `ai-game-interaction`（`crates/engine-interaction`），普通 Player 已直接消费。它持有设备动作/释放状态、输入审计、UI retained model 与可见视图；不是 GameHost 的转发壳。依赖 `ai-game-runtime::input` 的 owned 输入 DTO 和 `ai-game-ui` 的布局/交互算法；无窗口、GPU、world 或 VM 句柄。Player 的对应状态、动作解释与释放规则已经移除。公开 Game SDK、项目准入版本和调度策略不变。

实际 Cargo 方向为 Player→interaction→runtime/ui。`R10-ARCHITECTURE-BOUNDARIES.json`、`R10-ARCHITECTURE-OWNERSHIP.json`、Cargo guard 和 Rust 来源集合登记这一库，不能让未知库绕过依赖检查。普通原生 UI 使用可见版本；非原生隔离旧渲染样例的矩形命中算法明确留在 `interaction::legacy_snapshot`，不作为当前 SDK 的交付路径。

### N08-09 平台期限等待

`crates/platform-wait`（`ai-game-platform-wait`）是 Player 可依赖的内部平台后端，
只拥有有界命令通道的 OS 唤醒与期限等待，不拥有游戏状态、帧调度或线程。
仅依赖 std 和 Windows 条件依赖 `windows-sys = 0.61.2`；runtime/world/guest 不依赖它。
Player 保持 unsafe forbid；平台库默认 deny unsafe，仅 Windows FFI 模块局部允许并解释
句柄与指针安全，使用 OwnedHandle 管理生命周期，不导出 OS 句柄或 SDK 能力。
原 std MPSC 的容量、FIFO、断连与全队列拒绝语义保持；Windows 定时等待替换为
事件与高精度单次定时器共同等待。通知失败保留并在最长 1 秒空闲检查内传播；
创建、设置或等待失败直接进入原失败退休路径。没有新增线程或全局计时设置。
具体合同与实测范围见 N08-09 平台合同及 `wake-readiness-20261024/contract.json`。

## N11-05 当前依赖登记

`ai-game-rendering` 位于 `crates/servers/rendering`，实际依赖 Core、Animation、Resources、Platform API/Drivers/Wait；禁止 Runtime/World/Player/UI/VM 反向边，包括 dev 依赖。外部依赖只复用原 Player 的 bytemuck/glam/serde/serde_json/sha2/wgpu/ab_glyph/gltf/image/pollster/resvg/winit，锁定版本与外部包解析不变。

具体设备操作仅在私有 `gpu_wgpu` 目录；CPU draw/snapshot/static_texture_source 保留原数值 Color/FilterMode 输入，守卫不允许这些文件引入 Device/Queue/Buffer。CPU content 只调用已登记的 Files/NativeFiles，时间线只读 Platform Wait 计时能力。Platform 不反向依赖 Rendering。Player 的普通依赖关闭 inspection，原跨层集成测试通过 dev 特性检查真实 owner；普通源码和实际编译同时约束私有字段访问。旧实现路径登记在 N11-LAYER-BOUNDARIES.json 并拒绝回流。

Rendering 显式开启 `glam/libm` 和 `glam/scalar-math`，固定原 Player 经 Physics 特性合并得到的数值行为；独立服务不应依赖上层包偶然提供数学后端。普通 Player 的有效特性和 release 二进制保持不变。

## N11-06 实际 Text 与 UI 边界

新增实际包 `ai-game-text` 和 `ai-game-ui-host`。Text → Core；UI 生产 → Core；UI Host → UI、Text；Player → Text；Rendering 的旧 HUD 转图元适配 → Text。只允许 UI 原整合测试的精确 Text dev 边，禁止生产 UI → Text 及任何 Text → UI/Rendering/Platform/World/Host。Core text 是中立值与函数端口，不包含字体算法。ab_glyph/sha2/unicode-segmentation 的原版本登记在 Text；Player/Rendering/UI 的 ab_glyph 直接依赖删除。实际 Cargo、源码和反例门禁均覆盖这些边。

原 `ui-runtime` / `ui-runtime-v2` 名称和协议不变，构建入口改为 `cargo build --locked --offline -p ai-game-ui-host --bins`。

## N11-07 实际 Audio / Platform 边界

新增 `ai-game-audio`，生产只允许 Core、Resources、Platform API；原 NativeFiles 单元测试的 Drivers dev 边单独登记。Player 装配 Audio、Drivers 和原任务观测 Context；Audio 不依赖 Rendering。公共中立 PCM/格式/流端口定义在 Platform API，Rodio Source/Sink 和 CPAL 对象不越过公共音频契约。Rodio/Symphonia 原版本保持，CPU 算法依赖在 Audio；播放设备依赖在 Drivers。实际 Cargo、源码、退休路径和禁止依赖反例同时登记。

Resources 接管通用目录/内容 hash 与解码观测，Rendering 保留模型/图像/探针种类策略，Audio 保留原音频目录准入。Runtime Systems、World 状态和 Host 可靠交付不下移。

## N11-10 实际 Storage / Runtime / Host 边界（2026-11-12）

`ai-game-storage` 的生产 Cargo 边仅为 Platform API、serde/serde_json/sha2；NativeFiles 只通过 Host 的 Context 注入，Storage 的精确 native 文件测试 dev 边单独登记。Runtime 不依赖 Storage/Platform，World、VM 和 solver 语义留在 Runtime；Storage 不导入 Runtime/World/Player/Presentation。实际包注册、源内引用与禁止边反例均由原分层门禁检查。

Storage 的容器/pack/哈希/预算、真实 I/O 结果、16 项回执账本与原单线程有界作业 owner 已提取。Host 自有捕获/候选/安装/SDK 结果在 `player/src/persistence`；Runtime DTO/编码解码在 `engine-runtime/src/persistence`，会话捕获在 `session/persistence`。没有新的 VM、World、副本通道或 SDK；具体冻结、顺序修订和验证见 [Storage 合同](../development/contracts/N11-10-STORAGE-SERVER.md)。


### N11-09 原生 Presentation 的实际依赖（2026-11-12）

`crates/engine-presentation` / `ai-game-presentation` 登记为 **native-presentation** 域，与现有 TypeScript `studio/presentation` 域分别检查。实际生产边是 Core、Runtime 的已提交 DTO、Interaction、UI、Text、Rendering 领域 DTO/算法以及 Resources；Player 组合该包，Runtime/World/Guest/Servers 不反向依赖它。既有 serde/serde_json/sha2/image 随实际实现迁入；bytemuck 和 Rendering inspection 仅供原测试 oracle，普通 release 不启 inspection。未新增外部库版本。

`read_model`、`projection::Projection` / `ProjectionCache` 是已提交数据的派生所有者；`views::View` 持本地视口、DPI、UI 上下文和不可变快照租约。Rendering 的 RenderScene/GPU 与 Text 的字体/CPU 字形所有权不迁入。Platform 不解释玩法或 UI：普通 Host 注入冷图片 Files 能力，处理标准窗口事件与呈现回执；UI bundle 原有格式/长度/hash/解码准入在 Presentation 保留。调度、线程和可靠输出 Publisher 仍由 Host 组合，公共 Application 的提取留 N11-11。

实际依赖及源码禁止边由 `N11-LAYER-BOUNDARIES.json` 和 layered/boundaries.ts 检查；本步来源、原断言/测试及普通路径验收见 [N11-09 合同](../development/contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)。原 R10 表和验收是历史来源范围，不能据此将新的实际分层判为完成。

## N11-11 实际 Application 依赖（2026-11-12）

`ai-game-application` / `crates/engine-application` 已注册到 R10 ownership、Cargo 依赖门禁和 N11 分层门禁。直接生产依赖为 core、runtime、presentation、rendering、audio、storage；第三方仅原有 serde、serde_json、sha2。Rendering/Audio 边只用于已有领域值/自有捕获与安装组合，不授予 GPU/mixer 内部访问。无 world、guest、具体 driver、窗口库或 wgpu 的直接依赖。Host→Application 为实际消费者边，Application→Host 被禁止。

Storage 的 inspection 仅测试依赖；Application inspection 只为保留原测试观察，普通 release 未启用。源码负例同时拒绝 Application 的 OS 服务与 GameSession 的领域 owner/普通帧载荷。旧表是 R10 初始范围；当前准确边由已登记清单和下述来源绑定门禁给出。

分层门禁通过：29 个包、93 个负例、0 项旧平台债务。ADR 0029 门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL；四个 Rust 失败分别为保留定义计数、execution observation 额外 runtimeActivity、Player 运动观测 21/17、Rendering 静态资源测试缺少 AIGAME_STATIC_RESOURCE_ARTIFACTS。架构门禁保留原缺失 process-profile、streamingdiff、SDK hash、编译快照、TextEncoder/Decoder、未登记 schema、音频准入和 immutable 旧预期等失败，具体逐项状态及原始消息见 `application-acceptance-02/failure-baselines.json`。

[实际职责和迁移验收](../development/contracts/N11-11-APPLICATION-SESSION.md)。

## N11-12 当前核对

29 个实际 workspace 成员及 M01–M21 的生产消费者已核对，93 个原禁止依赖负例的来源保持。所有原 Cargo/TS/Rust 门禁输入与 N11-11 完全相同；本步只变更审计/文档，复用来源一致证据，保持原 4 个 Rust 失败及 TS 架构失败。准确包、依赖、源码引用和旧路径证据见 [N11-12 合同](../development/contracts/N11-12-OVERALL-ACCEPTANCE.md)。目标分层完成不扩大历史 R10 FRAMEWORK_ONLY 或 N08/C11 资格。

## N11-14 观察与计数边界

实际计量归产生工作的 Runtime/System/Server，安全 canonical 捕获的成本不得因测试期望或应用组合被清零。Application 拥有版本化诊断 DTO 的字段投影，不能把内部 BackendWork 的新增字段直接泄漏到固定版本协议。可选 System 的阶段观察必须与准入选择一致，失败/取消不报告未完成阶段。测试中的历史统计起点适配必须严格验证当前原始值与来源阶段，仅用于旧基线对照；不成为生产兼容层。实现与完整验收见 N11-14 合同，不扩大允许依赖。

## N11-15 公开 API 和夹具归属

Rendering的私有目录不自动形成公开边界：根别名、类型别名、重导出及raw构造也须受控。普通消费者只使用明确服务操作、detached data及工具diagnostics；25个GPU后端模块与visual所有者不公开，跨包测试仅显式inspection。无inspection release编译负例是实际可见性证据，源码声明门禁用于防止未审查的新增出口。Player SocketResource没有生产消费者，现只在test_support经cfg(test)编译；不把其夹具解析/采样职责登记成Host或新的运行Server。

## N11-16 检查API的条件边界

inspection属于显式测试能力，不进入普通构建。公开声明的条件属性是边界合同的一部分：每个登记入口须绑定直接附着的inspection cfg，cfg/cfg_attr的移除或放宽不能被声明签名清单掩盖。17入口均有属性变异和无inspection真实rustc覆盖，原声明/编译控制保留。GPU与RenderScene所有者、CPU/GPU代际及Platform设备边界不变。本次只修复AR04防回归门禁，性能和设备资格独立。

## Server／Platform能力补齐（2026-11-12，待实施）

新增能力的拟落点不自动增加依赖白名单。任何实际Cargo/模块边界变更必须按该步合同补充正反例；保留Rendering普通API封闭、inspection条件编译绑定、原35与现51编译控制及85变异。Drivers不得反向依赖领域服务；Servers不得取得World或Presentation状态。

详见[能力差距、职责、状态、实际起点、拟落点与验收](../development/SERVER-PLATFORM-CAPABILITY-PLAN.md)。


## CA01辅助文本适配合同（2026-11-15）

UI持文档/选择，Interaction持焦点和IME，Platform仅持只读辅助投影与OS动作入口。`third-party/accesskit-{windows,atspi-common,macos}`是锁定原版本的外部适配依赖，不新增业务域/Server；Cargo patch与精确附加补丁、源哈希及拒写变异必须一并登记。未支持写值/选择在原生返回前拒绝，不能仅在应用回调丢弃后返回成功。原层级依赖白名单不放宽。见[CA01合同](../development/contracts/CA01-ACCESSIBLE-TEXT-CONTRACT.md)。
