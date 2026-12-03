# N11-12：完整分层与普通路径成本总验收

状态：ACCEPTED_AUDIT_WITH_EXISTING_FAILURES_AND_COST_INCREASES。2026-11-12 完成总审计；性能仍 NOT_QUALIFIED。

## 冻结与范围

以 `artifacts/engine-product/N11/final-before-01/` 固定 N11-11 完成后的真实工作树、计划与证据，原断言、失败和忽略不改判。审计 M01–M21 的实际状态所有者、API、直接依赖、普通消费者与旧实现清退链。已有测试只在源码与方法依赖仍一致时复用；不把历史 PASS 自动当成当前资格。

本步首先复核而不改变执行拓扑。运行使用来源绑定的 N11-01 旧 release 和 N11-11 最终 release；不重新编译旧实现，不恢复旧文件到生产树。二进制的历史来源与当前宿主源码分别记录。

## 成本方法（采集前冻结）

两个版本在当前同一设备上重跑原 Frontier 高画质内容、预算、12 条输入、4 条控制、3 存 1 读和退休流程。普通样本保持原 79.5 秒、32768 呈现行和 51 项业务断言。每端两对，顺序 baseline→final、final→baseline；每次使用隔离工程和新存档，保留全部尝试。不清 OS 缓存，冷启动指新进程/新工程的启动，不能声称机器冷缓存。

普通窗口分别报告进程启动、前 5 秒、5–30 秒暖态、明确暂停区间、恢复后 1 秒、保存决定后 1 秒、读档决定至首恢复呈现以及其后 1 秒。仅确认的宿主暂停从活跃间隔统计中排除；所有其他长尾保留。阶段可能交叠，不能相加。用真实呈现身份连接 CPU/GPU/队列样本；输入按原接受→应用因果。CPU 帧执行经过 acquire/present 等等待，是观察执行时长，不能当纯 CPU 占用；GPU color-pass elapsed 不是整帧 GPU active。

普通样本与有界诊断分开。诊断沿用现有 tails recorder 和实际分配/复制/解码/上传计数，不给原生实现增加采样点；若使用启用后的额外 GPU pass 查询，单独标明开销。所有未覆盖计量范围明确标 NOT_MEASURED（例如全局 allocator、驱动总 VRAM、物理输入到光子），不得填零或由局部计数推导。

原冻结没有新的回退容差：每个可比较指标的上升直接列 `FAIL_OBSERVED_INCREASE`，下降列 `NO_INCREASE_OBSERVED`；两个样本不作显著性或因果结论，不用平均 FPS 抵消尾部上升。审计完成可以保留成本失败，不能据此标性能通过；现有业务断言失败必须单独 FAIL，不能混入原失败基线。无法比较的项写明原因。

## 资格隔离

N11-12 的 A2 是完成分项核对和真实判定，不能将其 PASS 解释为所有成本无回退。N08 稳定 60Hz、240FPS、60 分钟/长期内存、最低设备矩阵、192 DPI、物理输入、人工听音和第二音频设备分别保持原状态。执行拓扑仅在测量支持并有明确新变更验证后调整；本步不预设优化、不降低画质或负载。

## 最终结果

N11-12 已完成完整分层的来源绑定总审计。M01–M21 均核对实际声明/字段、生产消费者和 Cargo 依赖：29 个登记包、93 个既有依赖负例，500 条已登记旧路径（含目录和中间迁移位置）不再存在；原 N11 基线中的 578 个 native 文件已离开旧路径。修正唯一计划中 M11/M14/M17/M19 的 16 处滞后位置。N11-12 没有改变运行实现、线程拓扑、公开 SDK、画质、预算或外部依赖版本。

在当前同一 Iris Xe/Vulkan 设备、1920×1080、DPI 1.5、实际 Immediate surface/latency 1、high 和原 Frontier 负载下，重跑 N11-01 冻结 release 与 N11-11 最终 release。两者均使用当前同一 Host/编译器，因此该对照只隔离原生版本，不代表整个历史 Host 的前后比较。两端各两组 AB/BA，共 8 个普通样本，每个 79.5 秒且原 51/51 通过；另 4 个 tails 诊断样本也逐个通过原业务检查。冷启动/前 5 秒、5–30 秒暖态、暂停、恢复、三次保存及读档分别报告；实际进程与受跟踪资源全部退休。真实生命周期控制/场景替换/关闭通过；同一 Frontier 包的无头 180 Tick、两次语义输入在新旧二进制中按原断言验证：独立会话 ID 合法且不同，其余输出 JSON 完全一致。

成本核对完成不等于无退化或性能通过。四组普通配对中有 402 个分项上升，均逐项标 `FAIL_OBSERVED_INCREASE`；两组诊断另有 253 个分项上升，未与普通结果混算。这是同条件短窗观察，不能据两次配对认定因果或显著性。每阶段 CPU/GPU 的 p50/p95/p99/max、输入因果、队列、解码/上传及计数在机器报告中保留，未用平均 FPS 抵消尾部。

CPU 帧执行时长含等待，GPU color-pass span 不等于完整提交或 active time；诊断的分配/复制调用数只覆盖实际命名计数点和保留尾部，资源读取有界记录按同一 recorder epoch 归窗。全局 allocator、总堆峰值、驱动总 VRAM、完整资源首屏、物理输入到光子未测，不能填零；每阶段未保留细节明确列出。冷启动是新进程而非清空 OS 缓存。N08 稳定 60Hz、240FPS、60 分钟/长期内存、最低设备矩阵、192 DPI、人工听音和第二实体音频设备资格均不由本轮建立。

原源码未变，复用的完整 Rust 和 ADR 0029 门禁逐输入哈希复核：Rust 1,634 项为 1,411 PASS、4 原 FAIL、219 原 ignored；当前 14,499 条断言及历次迁移映射保留。原架构门禁失败、音频既有非确定性记录和设备暂缓仍独立开放。下一项由唯一计划指向 N08-09，未在本步启动其余性能施工。

## 21 项实际职责 / 状态 / 调用

| 模块 | 实际状态与职责 | 生产调用 | 边界 |
| --- | --- | --- | --- |
| M01 应用 GameSession | 生命周期/替换阶段/终态/控制回执；ExecutionOwner 组合单 Runtime 与投影 | GameHost.application → GameSession；SimulationRunner → ExecutionOwner | 不持 RenderScene/mixer；GameSession 不逐 Tick 搬运 |
| M02 WorldRuntime | 唯一权威时钟/输入/事务/提交/失败与恢复 | Application execution → WorldRuntime → NativeExecution | 不持 OS/GPU；只有一个 World/VM |
| M03 World / Scene Composition | World 的 SceneInstance 成员/组件/关系；Runtime 安全点实例化 | SDK → Runtime scene/admission → World scene | 源定义不可变；没有第二 SceneTree；物理模板/分区组合仍拒绝 |
| M04 Behavior / RuleExecutor | Behavior 绑定、回调/阶段权限；Guest VM 隔离 | WorldRuntime 阶段 → Behavior → Guest 受控绑定 | 持久玩法状态进组件；不新增 VM 调度 |
| M05 World Systems | 语义对象到服务句柄绑定、输入转换、阶段写回 | NativeExecution → Systems → 模拟 Servers | System 知道 World；Server 不知道 ECS/玩法对象 |
| M06 Presentation / Views / UI 投影 | 已提交读模型/增量投影/快照；View 的视口/UI/显示版本 | Application Commit → Presentation → Rendering/Audio | 只读已提交数据；Publisher 在 Application；不持 GPU owner |
| M07 Interaction / UI 基础 | 已显示命中、焦点、捕获、动作路由；UI 纯布局 | Host 显示回执 → Interaction → Runtime 再准入 | 准备就绪不授权命中；不直接改 World |
| M08 PhysicsServer | 2D/3D 物理世界、查询、角色与检查点 | runtime systems::physics → ai_game_physics | 仅领域 DTO；服务句柄内部使用 |
| M09 NavigationServer | 导航网格/区域/障碍/路径跟随 | runtime systems::navigation → ai_game_navigation | 导航请求/结果由 Systems 写回 |
| M10 AnimationServer | 控制器/播放/采样/骨架状态；CPU 版本缓存外置 Resources | Runtime 权威采样；Presentation 独立显示采样 | 显示采样不推进权威动画时间 |
| M11 RenderingServer | RenderScene、pass、裁剪、材质、GPU 资源代际与退休 | Presentation + player render_output → Renderer 服务操作 | GPU 后端私有；CPU 内容不随 device generation 清空 |
| M12 TextServer | 字体选择、排版、CPU 字形缓存/租约 | UI 度量注入；Presentation 文本 → Rendering atlas | 不含 UI 布局状态或 GPU 上传 |
| M13 AudioServer | PCM/播放/声部/混音/音频设备代际策略 | Presentation audio → Host port → AudioServer | 原生流归 Driver；设备回调不读 World/文件或解码 |
| M14 ResourceServer / CPU 内容 | 通用 CPU 读取、内容版本、任务/缓存/租约与预算 | 领域 Context → Resources → Files 能力 | 领域解析留消费者；不持 GPU/device generation |
| M15 StorageServer / 恢复 | 存档容器/作业/同槽顺序/结果；捕获和候选归应用/Runtime | Application persistence → Storage → 注入 Files | 不拥有活动 World 或候选安装；I/O 不等于权威恢复 |
| M16 Window / Input Driver | 窗口和标准设备事件适配 | Host OS event → neutral Platform DTO → Interaction | 不做 UI/玩法路由 |
| M17 Graphics Driver | 设备/surface/提交/完成/健康与设备代 | Host device assembly / Rendering → Graphics | 不拥有 RenderScene/资源策略 |
| M18 Audio Device Driver | 默认端点/原生音频流/回调与实际停止 | AudioServer Device 端口 → Host assembly → native stream | 不持播放策略/声部/混音 owner |
| M19 Files Driver | 文件读写/锁/sync/rename/remove 原语 | Storage/领域内容通过 Context 调用 NativeFiles | 不解释存档槽位/游戏来源/快照 |
| M20 Wait / Wake Driver | 单调时钟、事件等待、计时器、唤醒 | Host owners → bounded wait/wake | 不依赖 Runtime/World/领域包 |
| M21 产品入口 / 诊断 | 产品入口、设备/线程装配与可选诊断 | Studio NativePreviewService / Player → 同一 Application | 无第二运行库；环境/进程采样归 Host |

详细源文件哈希、声明行、生产消费者引用及 Cargo 生产/dev 依赖见 `final-ownership-04/modules.json` 与 `packages.json`。迁移退役路径不是新增的空门面，历次普通路径/断言/像素与生命周期证据由模块记录链接。

## 滞后清单修正

| 模块 | 滞后路径 | 已核对实际位置 |
| --- | --- | --- |
| M11 | `crates/player/src/visual/render.rs` | `crates/servers/rendering/src/visual/render.rs` |
| M11 | `crates/player/src/platform/renderer.rs` | `crates/servers/rendering/src/gpu_wgpu/renderer.rs` |
| M11 | `crates/player/src/platform/render_pipeline/selection.rs` | `crates/servers/rendering/src/gpu_wgpu/render_pipeline/selection.rs` |
| M11 | `crates/player/src/render_resources/mod.rs` | `crates/servers/rendering/src/gpu_wgpu/render_resources/mod.rs` |
| M11 | `crates/player/src/native_controller_presentation.rs` | `crates/servers/rendering/src/gpu_wgpu/native_controller_presentation.rs` |
| M11 | `crates/player/src/native_mesh_parse_cache.rs` | `crates/servers/rendering/src/native_mesh_parse_cache.rs` |
| M14 | `crates/player/src/content/texture_delivery.rs` | `crates/servers/rendering/src/content/texture_delivery.rs` |
| M14 | `crates/player/src/visual/resources.rs` | `crates/servers/rendering/src/visual/resources.rs` |
| M14 | `crates/player/src/content/static_glb.rs` | `crates/servers/rendering/src/content/static_glb.rs` |
| M14 | `crates/player/src/render_resources/mod.rs` | `crates/servers/rendering/src/gpu_wgpu/render_resources/mod.rs` |
| M14 | `crates/player/src/content/animation_resource.rs` | `crates/servers/rendering/src/content/animation_resource.rs` |
| M14 | `crates/player/src/content/owner.rs` | `crates/servers/rendering/src/content/owner.rs` |
| M14 | `crates/player/src/content/job_context.rs` | `crates/servers/rendering/src/content/job_context.rs` |
| M14 | `crates/player/src/render_resources/gpu.rs` | `crates/servers/rendering/src/gpu_wgpu/render_resources/gpu.rs` |
| M17 | `crates/player/src/platform/renderer.rs` | `crates/servers/rendering/src/gpu_wgpu/renderer.rs` |
| M19 | `crates/player/src/content/texture_delivery.rs` | `crates/servers/rendering/src/content/texture_delivery.rs` |

## 同条件普通样本

| 入口 / 配对 | 版本 | 活跃间隔 p95 / p99 / max (ms) | Host 执行 p95 (ms) | GPU color span p95 (ms) | 接受到应用 max (ms) |
| --- | --- | --- | --- | --- | --- |
| player / 2 | baseline | 38.83 / 47.468 / 206.412 | 39.164699999999996 | 36.99213451353836 | 30.22 |
| player / 2 | final | 38.856 / 47.507 / 189.545 | 38.9981 | 35.95338453889847 | 25.595 |
| player / 3 | baseline | 38.398 / 46.881 / 233.056 | 38.3934 | 36.43130119389725 | 24.403 |
| player / 3 | final | 38.638 / 47.161 / 183.13 | 39.1723 | 36.86885326654816 | 32.195 |
| studio / 2 | baseline | 39.411 / 47.353 / 216.035 | 39.5469 | 37.25801992371368 | 22.634 |
| studio / 2 | final | 39.806 / 47.036 / 148.302 | 40.3378 | 37.201144925102234 | 22.836 |
| studio / 3 | baseline | 39.877 / 47.776 / 150.189 | 40.0951 | 37.99218657245636 | 32.184 |
| studio / 3 | final | 38.633 / 47.188 / 215.671 | 38.589800000000004 | 36.442394943626404 | 23.554 |

分阶段完整数据、每一个增量判定和诊断独立比较见 [成本报告](../../../artifacts/engine-product/N11/final-acceptance-01/cost-comparisons.json)。`final-cost-*/` 保存每个呈现的身份配对、原始分项/资源数据；`final-diagnostic-*/` 保存每阶段保留细节和缺失范围。辅助 CPU 时钟 1000 μs 限制仍逐样本判定，无跨时钟换算。

## 实际尝试与方法限制

- 初始旧版 Player 样本与源码 ZIP 冻结重叠，已完成的初始配对仅留痕，不纳入成本比较。正式 02/03 配对在归档与初始进程退出后预先固定 AB/BA 顺序，不按结果挑样本。
- 首次附加 GPU render-node 查询因 `GPU_PROFILE_CAPACITY: expected 1..4200 frames` 拒绝原 32768 容量，进程正常退出。失败未改判；后续保留原容量，关闭附加查询，继续记录原 GPU color/exposure 区间及 tails CPU/领域计数。没有放宽容量、缩短负载或修改生产实现。
- 无头首次审计错误地要求独立进程的随机会话 ID 完全相等；该 FAIL 与原始输出保留。核对 N11 基线源码和现有原测试，它们要求独立会话 ID 不同，随后只按该已有规则验证 ID 格式/差异并精确比较其余全部 JSON 字段；未更改生产代码或原断言。
- 第一次所有权脚本仅枚举 crates/，发现其遗漏 examples/ 与 Studio 原生辅助包；已改按 Cargo workspace 实际 29 个成员枚举。随后明确 M21 的 TS 生产调用入口；这些属于审计工具修正，原失败目录保留。

## 可复核证据

- [总验收](../../../artifacts/engine-product/N11/final-acceptance-01/acceptance.json) 与同目录 `runs.json`、`source-scope.json`、`failure-and-deferral-ledger.json`、`inputs.json`。
- `final-before-01/`：N11-11 实际来源与原计划；`final-audit-documents-01/`：录制时的计划和冻结方法合同。本文增加最终结论，旧录制合同以该只读副本的哈希核对。
- `application-lifecycle-overall-final-01/`：真实普通控制及适用工具入口；`final-headless-01/` 保留原输出及全 JSON 相等检查失败；`final-headless-semantic-01/` 按原断言验证会话身份与其余 180 Tick 输出。
- `application-gate-paths-01.json`：所有输入仍相同的完整 Rust/ADR 0029/分层门禁。状态不重写成全绿；继承的失败和忽略逐条存档。
