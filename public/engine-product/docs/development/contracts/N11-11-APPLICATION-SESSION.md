# N11-11 Shared Application and thin Player

Status: ACCEPTED_WITH_EXISTING_FAILURES. N11-11 migration completed on 2026-11-12; N11-12 remains NOT_STARTED.

## Frozen baseline

`artifacts/engine-product/N11/application-before-02/freeze.json` binds the 2,317 native / 1,502 Host sources to the previous ordinary Player/Studio evidence (51/51 each). The interrupted empty `application-before-01` directory is not evidence. `tests-application-before-01/result.json` is the completed, source-unchanged scoped baseline. Preserve 14,481 Rust assertions and all original test identities, failures and ignored reasons. Full Rust retains the four failures documented in the N11-09 acceptance; audio nondeterminism remains separately bounded.

## Responsibilities and state

- Application ExecutionOwner assembles the sole WorldRuntime and Presentation projections, preserving admission, commit/delta/projection order and failure quarantine. It has no device, window or concrete driver. Runtime remains the only authority for World and Behavior.
- Application GameSession coordinates lifecycle, replacement tickets and bounded receipts. It owns no WorldRuntime, RenderScene, mixer or per-Tick payload relay. Inputs and committed outputs continue directly between their existing owners.
- Replacement tickets advance on one application coordinator; source preparation and storage jobs carry detached values. Domain owners retire their own resources, including on cancellation, join failure and output failure.
- Player bootstrap selects platform capabilities, starts owners, adapts OS events and supplies optional diagnostics. Studio and applicable offline tools consume the same Application implementation. Storage receives a statically selected Context; Application never imports NativeFiles or platform-drivers.
- Ordinary release does not enable inspection. Test-only field access and fault injection preserve the original oracles and are not product APIs.

## Execution and acceptance

1. Extract execution/source/persistence/output composition and retire corresponding Player implementations. Verify original assertions/tests and both ordinary hosts.
2. Move lifecycle/replacement coordination into GameSession, retain direct delivery and domain retirement, and verify startup/pause/step/resume/scene replacement/close plus cancellation and failures through the real owners.
3. Run source-bound full Rust and ADR 0029/layer gates, map original failures without weakening assertions, record migration paths, costs and limitations, then synchronize architecture, plan and checklist. N08/C11 qualification remains separate.

## 最终验收与职责归属

N11-11 已完成 M01/M21 的来源绑定迁移验收。`ai-game-application` 的 `execution::ExecutionOwner<C>` 组合唯一 WorldRuntime、不可变准入来源及 Presentation 已提交读模型/投影；`session::GameSession<C>` 单独拥有生命周期、替换票据、调度控制与有界回执。Player 的 GameHost 改持应用控制对象，产品侧保留入口、OS/窗口、线程与设备适配、具体 Storage Context 和可选诊断。普通 Player、Studio 及适用无头观察调用同一实现。

31 个旧文件已清退，原 NativePlayer、session_replacement、native_schedule、源准入、可靠 Publisher 和持久化组合均迁入实际所有者；线程/传输适配归 `player/src/host/`，进程诊断归 `player/src/diagnostics/`。没有第二套 Runtime、新增线程或普通 Tick 转发、JSON 编解码或全世界拷贝。Runtime/World/Guest、各 Server/Platform 实现与 1,502 个 Host 来源文件（studio/lib/sdk/schemas 及包清单）未变，外部依赖版本未变。

原 14,481 条断言、1,506 个相关测试及完整 Rust 的 1,632 个原执行身份/状态/忽略原因全部保留。新增两个取消、退休和 join 失败测试通过；当前相关测试 1,508 项、完整 Rust 1,634 项。相关回归保留原 3 个失败，完整 Rust 保留原 4 个失败；本次迁移未新增最终失败。两次实施切片各完成普通 Player/Studio 51/51、每端 79.5 秒；真实入口的暂停/单步/恢复/换场景/关闭和无头观察也通过，受跟踪资源退休为 0，测试进程全部退出。

| 所有者 / 实际位置 | 唯一状态与责任 | 调用边界 |
| --- | --- | --- |
| Application `session.rs` / `replacement.rs` / `schedule.rs` | 生命周期、单个替换阶段/票据、控制句柄、持久化交付和有界回执 | 通过类型化控制端口请求暂停/单步/取消；领域资源由各 owner 退休 |
| Application `execution/` / `source/` | 一个 WorldRuntime、准入来源和已提交投影组合；准入→推进→提交→读模型→领域投影顺序 | Runtime 拥有权威玩法；Presentation 拥有派生算法/缓存；不直接接触 World/VM/设备 |
| Application `output.rs` | 可靠输出 producer 身份、版本、预算/失败游标 | 直接连接既有消费者；GameSession 不逐 Tick 搬运输出 |
| Application `persistence/` / `operations.rs` | 自有捕获、来源/附件、候选准备、安装与回执编排 | Runtime 检查点；Storage 作业/容器/顺序；Host 选择 Files Context |
| Player `host/`、`bootstrap.rs`、`entry.rs` | OS/窗口、线程 join、输入/控制传输、准备/设备装配及显示回执 | 注入控制/存储能力；设备回调只请求控制，不能写 World |
| Player `diagnostics/` / `presentation_observation.rs` | 可选进程 CPU/cycles 与环境选择 | 向 Application/Presentation 注入观察端口，不形成普通帧必经工作 |
| Runtime / Presentation / Servers / Platform | 原有权威与派生状态、领域资源/设备生命周期 | 本轮实现未改；Application 不接管 RenderScene、mixer、CPU/GPU 资源内部状态 |

`GameSession` 不持 WorldRuntime、RenderScene 或 mixer；其 Replacement 可在冷替换期间暂存一个已有预算约束的修复 DTO，不参与普通 Tick 数据中转。GameHost 的 tick、提交水位和首帧标记是消费者观察，不是运行权威。`closed` 表示终态准入已关闭，即使 join 失败也不能重开；成功退休以返回结果/回执为准。所有域先尝试各自退休，再始终 join，保留原首错优先级。

Storage Context 与控制端口静态绑定，BoundWork 仅增加 PhantomData；观察时钟和启用开关由 Host 注入，未安装观察端口使用禁用值且不封死后续安装。普通 release 不启用 inspection。现有预算、缓存、转换计账和失败 oracle 保留；未采样全局 allocator 调用数。普通单次前后成本既有升也有降，不能证明因果提速或稳定帧率。N08-09 / C11-A1 状态不变，N11-12 普通路径总验收与成本核对仍未开始。

分层门禁通过：29 个包、93 个负例、0 项旧平台债务。ADR 0029 门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL；四个 Rust 失败分别为保留定义计数、execution observation 额外 runtimeActivity、Player 运动观测 21/17、Rendering 静态资源测试缺少 AIGAME_STATIC_RESOURCE_ARTIFACTS。架构门禁保留原缺失 process-profile、streamingdiff、SDK hash、编译快照、TextEncoder/Decoder、未登记 schema、音频准入和 immutable 旧预期等失败，具体逐项状态及原始消息见 `application-acceptance-02/failure-baselines.json`。

## 实施切片与失败记录

1. 第一切片迁移执行/准入/输出/持久化；普通双端各 51/51，真实控制和无头路径通过。初次 Application 单独测试因缺少 Storage inspection dev feature 编译失败，第二切片已补齐；该失败证据保留在 `tests-application-slice1-01/`。
2. 第二切片实际迁入 GameSession 生命周期/取消/退休结果规则，并将线程与进程诊断归 Host；最终相关测试 1,508 项，原 3 失败不变。两项新增测试覆盖幂等取消、前域失败仍 join、首错顺序、缺失 worker 与 join 失败后的终态。既有准备取消、晚到结果、输出失败 oracle 原样保留。最终普通双端各 51/51，控制/场景替换/无头通过。
3. 生命周期夹具初版沿用单测 64 MiB，普通准入显式拒绝；已将中立夹具预算改为现有要求的 256 MiB，未修改准入实现。`application-lifecycle-slice1-01/result.json` 的 FAIL 保留，slice1-02/final-01 通过。机器验收首次仅因 immutable 探针输出的证据目录随机编号差异中断；仅规范化该编号后通过，其断言消息/状态保持一致，未重跑或改变门禁。

## 逐文件迁移与旧实现清退

| 原实现位置 | 实际位置 | 处理 |
| --- | --- | --- |
| `crates/player/src/native_player.rs` | `crates/engine-application/src/execution/mod.rs`、`crates/player/src/application_execution_tests.rs`、`crates/engine-application/src/source/mod.rs`、`crates/player/src/diagnostics/execution.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/session/receipts.rs` | `crates/engine-application/src/execution/receipts.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_player_motion.rs` | `crates/engine-application/src/execution/observation.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/session/install.rs` | `crates/engine-application/src/execution/install.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/session/dispatch.rs` | `crates/engine-application/src/execution/dispatch.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/session/save.rs` | `crates/engine-application/src/execution/save.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_source.rs` | `crates/engine-application/src/source/mod.rs`、`crates/player/src/application_source_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_source_restore.rs` | `crates/engine-application/src/source/restore.rs`、`crates/player/src/application_restore_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_source_catalog.rs` | `crates/engine-application/src/source/catalog.rs`、`crates/player/src/application_scene_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_source_index.rs` | `crates/engine-application/src/source/index.rs`、`crates/player/src/application_index_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/audio/delivery.rs` | `crates/engine-application/src/source/audio.rs`、`crates/player/src/audio/admission_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_ui_delivery_v2.rs` | `crates/engine-application/src/source/ui.rs`、`crates/player/src/ui_validation.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/execution_error.rs` | `crates/engine-application/src/execution_error.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/output/mod.rs` | `crates/engine-application/src/output.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_replacement.rs` | `crates/engine-application/src/replacement.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_host_operations.rs` | `crates/engine-application/src/operations.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/delivery.rs` | `crates/engine-application/src/persistence/delivery.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_save_profile.rs` | `crates/engine-application/src/observation/save.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/restore_profile.rs` | `crates/engine-application/src/observation/restore.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/session_replacement/tests.rs` | `crates/engine-application/src/replacement_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/capture.rs` | `crates/engine-application/src/persistence/capture.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/candidate.rs` | `crates/engine-application/src/persistence/candidate.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/jobs.rs` | `crates/engine-application/src/persistence/jobs.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/persistence/mod.rs` | `crates/engine-application/src/persistence/mod.rs`、`crates/player/src/persistence/mod.rs` | 拆分，保留具体 Host Context |
| `crates/player/src/output/tests.rs` | `crates/engine-application/src/output_tests.rs`、`crates/player/src/application_output_tests.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_schedule.rs` | `crates/engine-application/src/schedule.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_player_worker.rs` | `crates/player/src/host/execution.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_player_dispatch.rs` | `crates/player/src/host/dispatch.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_simulation_owner.rs` | `crates/player/src/host/simulation_owner.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_presentation_worker.rs` | `crates/player/src/host/preparation.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_persistence_window.rs` | `crates/player/src/host/persistence.rs` | 旧文件删除；原测试按身份映射 |
| `crates/player/src/native_player_process.rs` | `crates/player/src/diagnostics/process.rs` | 旧文件删除；原测试按身份映射 |

## 验收证据

- [机器验收](../../../artifacts/engine-product/N11/application-acceptance-02/acceptance.json)：A1/A2/A3、29 包/93 个负例、31 个旧路径清退。
- `application-before-02/` 冻结源码和来源；`application-native-scope-01.json` 限定迁移边界（2,337 native / 1,502 Host）；`application-audit-final-01/` 与验收目录保存原断言、原测试的逐条映射。
- `ordinary/application-slice1-analysis-01.json`、`ordinary/application-final-analysis-01.json`：每切片两端各 51/51；`application-lifecycle-slice1-02/`、`application-lifecycle-final-01/`：同一 release 普通控制及三 Tick 无头观察。
- `application-gate-paths-01.json` 绑定完整 Rust 与八个 ADR 0029 门禁、分层门禁；验收目录 `failure-baselines.json` 保留原失败与阶段性失败；`inputs.json` 保存证据哈希。

## 普通路径成本观察

| 路径 | 样本 | 活跃间隔 p50 / p95 / p99 / max (ms) | 输入接受到应用 max (ms) | 读档决定到首恢复呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-09 冻结 | 22.534 / 38.716 / 47.799 / 228.745 | 44.144 | 136.013 |
| player | N11-11 最终 | 21.496 / 40.268 / 47.292 / 56.616 | 27.01 | 142.76 |
| studio | N11-09 冻结 | 21.793 / 40.06 / 47.407 / 200.633 | 37.435 | 150.244 |
| studio | N11-11 最终 | 20.926 / 39.159 / 46.816 / 65.201 | 45.42 | 136.967 |

前后各端一次 79.5 秒，同 Intel Iris Xe / Vulkan、1920×1080、DPI 1.5、release 与原负载/画质/预算。Player p95 和读档决定到呈现上升、Studio 输入 max 上升，其余部分指标下降；原始数据见 `application-acceptance-02/cost.json`。这是本步行为迁移的观察，不作噪声归因或性能通过判定；N11-12 仍需完整冷暖成本核对。读档指标不是完整资源就绪或物理显示延迟。
