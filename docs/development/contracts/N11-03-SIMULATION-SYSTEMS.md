# N11-03：模拟 Servers 与 World Systems 分离

状态：DONE，验收范围为 PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES。只使用既有 ai-game-runtime 与 Game SDK；N11-01 的原断言/失败和 N11-02 的普通双端证据保持原来源范围。施工入口再次冻结源码与完整 Rust 回归，不以已知失败伪报全绿。

## 责任与状态

| 模块 | 实际迁移 | 状态/责任 | 禁止依赖 |
| --- | --- | --- | --- |
| Physics Server | `crates/physics` → `crates/servers/physics`，包名不变 | Rapier 2D/3D 常驻求解器、形状、查询、接触与完整 solver checkpoint | ECS、runtime、guest、Player、设备 |
| Navigation Server | `crates/navigation` → `crates/servers/navigation`，包名不变 | Recast/Detour 地图、区域、请求 token、路径/follow 数学及结果版本 | 生产代码不得依赖 Physics、ECS、runtime、设备；原跨后端测试夹具例外保留并显式登记 |
| Animation Server | `crates/animation` → `crates/servers/animation`，包名不变 | 已有采样、混合、控制器、约束、形变等确定性算法；不推进第二份权威时钟 | ECS、runtime、Player、设备 |
| Runtime World Systems | `native_execution` 下的领域集成 → `engine-runtime/src/systems` | 世界/求解器对象映射、待执行命令、权威动画/音频控制时钟、导航→物理命令衔接、提交前写回 | 不把世界绑定放入 Server 或 guest；仅在已许可阶段调用实际后端 |
| NativeExecution | 保留现有事务执行入口 | 阶段许可、事务/提交、取消与失败会话控制；按既有顺序借用 Systems | 不建立新的世界、VM、任务队列或执行时钟 |

Physics/Nav 的领域 `World` 是各自 Server 的内部求解/地图状态，Runtime 的 `ResidentComponents` 才是 ECS。System 持有领域实例及其对象映射，不复制求解状态。运行域 `*Driver` 改为 `*System`；设备 Driver 名称仅用于 platform。

实际调用关系如下；各框不对应新增线程或服务定位器：

```mermaid
flowchart TD
  N[NativeExecution：事务、阶段许可、失败控制] --> S[Runtime systems：SimulationSystems]
  S --> W[WorldStage：借用组件与 TickState]
  S --> P[PhysicsSystem：对象绑定、命令、写回]
  S --> V[NavigationSystem：路径意图与物理衔接]
  S --> A[AnimationSystem：权威动画控制与事件]
  S --> AU[AudioSystem：权威音频控制与事件]
  P --> PS[servers/physics：求解器与完整 checkpoint]
  V --> VS[servers/navigation：地图、路径和请求版本]
  A --> AS[servers/animation：确定性评估算法]
  H[Player host] --> D[platform/drivers：设备与 OS]
```

AudioSystem 在本步只拆出 Runtime 的权威控制和提交验证；音频播放/混音与设备流仍按 N11-07 提取，不能把此 System 当作已实现的新 AudioServer。

`NativeExecution.systems` 替代旧 `backends` 字段。Runtime 内部同级模块以 `pub(crate)` 共享现有事务扩展所需类型和字段，仍属同一个运行 owner；这不是公开可变 SDK 端口，也不宣称已完成 N11-08 的事务/Behavior 内部封装。阶段推进继续通过现有 `Permit`、`WorldStage` 与 `Bindings`，Server 不获得这些 Runtime 类型。旧公共 DTO 出口保持，旧内部模块路径不提供兼容转发。

M10 中 Player 的 `animation_resource` 仍引用 StaticPart、顶点绑定、渲染观测及文件准入，SourceCache/ModelCache 的 CPU 内容租约与 DeviceResources 混合。不能整块移入 Animation Server 而反向导入 Rendering。N11-03 迁移通用算法及权威集成；这部分内容/模型缓存的拆分与 N11-04/M14、N11-05/M11 衔接，精确保留原位置和后续清退清单，不把它们标为本步已提取。

## 不变行为和成本

- 保留 Input → Control → Audio → Animation → Terrain → Navigation → Physics → Validation → Commit 顺序、activity 门控及阶段 Permit；规则绑定只入队，不运行求解器。
- 动态姿态的求解阶段权威及提交前写回维持原路径。导航仅在 Runtime System 中向物理角色命令衔接，公开协议不暴露 backend handle。
- 原组件检查点与完整物理解算器检查点分别验证；拒绝非法 checkpoint、错误阶段、取消和失败会话续跑，不能将组件回滚称为 solver 回滚。
- 原调用/借用与 Rc/RefCell、驻留命令队列、内容版本和预算不变；不新增逐 Tick JSON、世界副本、线程、锁或资源解码。迁目录只调整必需的相对路径，不更换第三方版本/特性。
- 稳定公开 DTO/方法由原 API 出口导出实际新位置的类型；不保留旧源文件或旧内部模块转发。

## 验证与清退

迁移前后实际执行原 Physics/Nav/Animation/Runtime/World/Player 测试，按精确模块映射核对原测试身份及断言。补充同输入/种子/检查点的跨构建结果对照，保留权威组件、事件、阶段/失败边界和 solver 恢复范围。已有失败、ignored 与未测设备条件独立列出。

更新实际 Cargo/ownership/源码检查及活动工具入口；旧三个 crate 目录和被替换的 native_execution 系统源文件不得重新出现。新 Server 增加实际源依赖/跨路径包含检查，不能依赖未知包或通过 `#[path]` 偷带上层实现。保留原 navigation→physics 仅测试例外，不能升级为生产依赖。

同一候选构建运行普通 Player/Studio，各执行原 51 项检查；冻结内容、画质、回放、记录上限及退休方法。报告完整成本分布和输入长尾，失败不以缩小负载、关掉断言或历史 PASS 替代。只有实际链路、适用回归和清退均有证据，才登记 N11-03 验收。

## 已完成的源码与测试核对

- 施工前快照：`artifacts/engine-product/N11/simulation-before-01/`；再次运行完整 Rust 门禁得到 `artifacts/r10-architecture/rust-regression/run-PMkYW7/result.json`。原五类失败继续以 N11-01 初始记录为准；此轮入口中资源池竞态未复现，不能因此删除原记录。
- `simulation-moves-01.json` 记录 23 项文件/目录迁移，实际涉及 134 个 Rust 源文件。旧路径全部删除；原公开 DTO 出口保持，内部旧模块没有转发实现。
- `simulation-source-audit-03/result.json` 对照冻结字节核对 826 个 Rust 文件、14,370 处断言和全部 Rust 字面量。仅按明确内部标识符映射比较断言；三个 Server 的算法/测试 token 完全一致，`Cargo.lock` 不变。此源码核对补充实际测试，不替代运行证据。
- `simulation-registry-01.json` 记录五个包的路径调整：三个 Server 加 Runtime/Player 消费者。包身份、第三方版本、特性和原导航测试夹具依赖保持；`simulation-tool-paths-01.json` 记录活动验证工具的路径调整，历史断言及冻结实验资料不改写。
- 分层检查 `boundaries-zkgc3e/result.json` 通过：21 个实际包、97 个 Server 文件归属、25 项反向验证。检查涵盖实际 Cargo 依赖、Server 源文件包含范围、System 命名与旧路径清退，并保存实际 Server/System 源摘要。中间命名扫描发现的 `DriverDefinition` 已改为 `SystemDefinition`。
- 最终受影响测试：`tests-simulation-02/result.json`，七个包实际执行 1,769 项，1,548 通过、3 个既有失败、218 ignored、0 filtered。Runtime 349 项、World 115 项、Interaction 11 项及 Player 1,078 项保留原身份（Runtime 内 49 项按模块迁移映射）和结果。三个稳定失败仍是 Runtime 观察阶段列表、恢复捕获计数及 Player 物理诊断字段数断言。

以上相对证据路径均以 `artifacts/engine-product/N11/` 为根。初轮 `tests-simulation-01`、构建及命名检查结果也保留；最终运行只使用最后一次命名修正后的源码绑定。

## 回放与完整门禁的范围

`build-runtime-simulation-02/binding.json` 和 `build-ordinary-simulation-02/binding.json` 绑定最终源码、实际构建命令和可执行文件摘要。`simulation-replay-before-04` 与 `simulation-replay-after-01` 通过同一入口、种子和输入：180 Tick 的完整收据、120/180 Tick 完整物理存档数据完全一致；120 Tick 恢复后继续 60 Tick 与未中断运行一致。组件级物理导出仍按原约定拒绝 `SDK_PHYSICS_SAVE_UNAVAILABLE`，不能冒充完整求解器恢复。

完整 Rust 门禁的最终记录为 `artifacts/r10-architecture/rust-regression/run-4Gx3XS/result.json`，仍为 FAIL，源码无变化：两个 Runtime 原失败、Player 诊断字段数原失败，以及未设置外部目录时的静态资源测试原失败。受影响测试显式记录该目录并执行原断言通过；资源池原竞态在中间完整门禁 `run-YyMo49` 再次复现，最终运行未复现，原失败不删除。源门禁 `artifacts/r10-architecture/P68-01/run-lqRoad/result.json` 保留缺失 `process-profile.ts` 的同一失败。

按 Runtime 工作流执行的组合门禁 `artifacts/r10-architecture/P67-03/run-7lM5VO/result.json` 也保留 FAIL：C2/C3 要求完整 Rust 门禁通过；C4 受既有 `process-profile.ts` 缺失阻断；C1 是 Player 显示快照多出的 `streaming` 观察字段。C1 通过 `simulation-composition-before-01` / `simulation-composition-after-01` 补充回溯：保持原 C1 函数体和断言，仅替换绑定程序路径及临时输出位置，在冻结的旧程序与最终程序上得到相同字段差异。补充对照两侧均为 dev Runtime + release Player；它不冒充原 dev Player 组合门禁通过，也没有忽略该字段。缺失文件及其消费者与冻结 Host 源码一致。


## 本步验收与普通路径成本

最终验收为 `simulation-acceptance-01/acceptance.json`，N11-03-A1/A2/A3 均 PASS；保留所有完整门禁失败及其对照。`ordinary/simulation-analysis-01.json` 中 Player/Studio 各 51 项原检查通过，内容/画质/适配器/回放方法保持，记录无截断、无审计丢失；每端退出前驻留 583,648,264 字节，退休后为 0。运行期间源码、Host 与绑定程序无变化。

下表单位为 ms，左侧为 N11-02 普通运行，右侧为本步最终候选；每端各一次顺序采样。完整间隔、输入长尾、存读档和资源数据保存在 `simulation-acceptance-01/ordinary-comparison.json`，没有截去慢帧。

| 普通入口 | 活跃帧间隔 p50/p95/p99/max，前 → 后 | 回放接受→应用 p95，前 → 后 | 读档决策→首次恢复 present，前 → 后 |
| --- | --- | --- | --- |
| Player | 2.523/5.351/6.553/20.856 → 2.713/5.392/6.463/24.294 | 33.573 → 32.464 | 132.777 → 117.725 |
| Studio | 2.714/5.592/6.789/23.592 → 2.796/5.749/6.829/20.602 | 32.712 → 31.273 | 129.211 → 126.520 |

帧间隔 p50/p95 有上升，p99/max 与读档/输入长尾有升有降；本步不据此宣称性能改善或稳定帧率资格。回放输入每端仅 12 个匹配样本；首次恢复 present 不代表全部资源已到位或物理可见。物理输入、设备矩阵、听音及长时间资格维持原范围。N08-09 性能游标与 C11-A1 产品交付独立保留。

下一施工项为 N11-04（NOT_STARTED）。M05/M08/M09 已按本步证据迁移；M10 的算法与权威集成已拆分，Player CPU 内容/模型缓存及 GPU 绑定仍分别列入 N11-04/M14、N11-05/M11；N11-08 继续负责 Runtime 事务/Behavior 内部封装。
