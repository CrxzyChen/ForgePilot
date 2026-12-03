# N12-07：基础复合碰撞体与常用关节

状态：DONE（来源限定功能验收）。2026-11-13 用户授权；冻结计划修订81与源码、原断言、失败基线于 `artifacts/engine-product/N12/physics-before-01`。不改变性能N08-09及设备/交付验收。

## 职责、状态与依赖

Physics Server持形状、关节、后端句柄、求解器状态与检查点；单个World内稳定语义ID查找，后端句柄不公开。World持创作声明组件；Runtime PhysicsSystem持声明到当前World刚体的绑定、写权限及待提交意图，按原Tick阶段调用Server并写回。Runtime负责事务、失败隔离、完整存档组合；不在World或Platform中创建第二套约束求解器。

复合体限定1–16个Ball/Box及3D Capsule，局部位置/朝向、唯一子形状ID，单刚体/单复合Collider共享原有材质、质量和碰撞组；查询仍返回语义刚体ID。不支持嵌套复合体或TriMesh子形状，旧动态/传感器三角网格拒绝规则保留。

支持2D/3D固定、铰链（可选角限位）及定长距离关节；两个不同的当前World刚体、至少一个dynamic，局部锚点/朝向、有限参数。3D铰链自由轴为局部frame的X轴；2D为平面外轴。端点碰撞策略显式声明；电机、弹簧、滑动、球铰、多体关节及自动断裂不属于本次支持子集。

关节声明由项目准入创建，SDK通过有界、带版本、回调内有效的语义连接/断开意图控制；必须拥有两个端点的写权限。与现有运动、创建和删除共享每Tick256命令预算，失败的guest Tick丢弃意图，求解器阶段失败隔离整个会话，不声称外部I/O回滚。删除刚体按索引清退关联关节，顺序确定。

旧版本仅接受旧子集。新物理源/创作schema与新增SDK合同显式选型；完整检查点区分旧primitive策略与复合/关节策略，恢复须覆盖关系、求解器状态和来源绑定，禁止把新数据塞入旧版本后放宽校验。

## 实施顺序与验收

1. 冻结旧代码和原断言；实现Server形状/关节及有界原子准入、生命周期与检查点。
2. 接入纯合同/schema、Compiler、Runtime/PhysicsSystem和唯一SDK；明确版本与能力准入。
3. 中立门轴、吊链和复合体验证碰撞/约束/查询、连接断开、删除、失败隔离和保存重建；保留原角色/触发/刚体断言。
4. 完整Rust、ADR0029、分层与真实普通Player/Studio原51项；新中立工程分别跑普通入口与无头生命周期。记录真实失败/忽略，不以替身或零退出码替代场景覆盖。
5. 清退被替换的primitive专用入口、重复构造或旧状态；同步唯一计划、架构、当前清单及文档镜像。性能、设备矩阵仍独立。


### Explicit source and delivery contract

- Authoring selects `native-scene-physics/3`, with required `compounds` and `joints` arrays; Runtime accepts `native-physics/5`. Existing collider components select `shape: compound`; their size and transform scale must be identity, and their semantic body ID resolves exactly one entry in the Scene physics declarations. Parts have explicit local model-space geometry/poses. No string-encoded nested component payload or new World storage is introduced. Extra/unresolved compound definitions reject. Joint endpoints resolve only bodies in the currently compiled Scene.
- The authoring IR owns these immutable declarations and physical components. PhysicsSystem retains source fingerprints, semantic bindings, endpoint authority and pending intents. Physics Server retains solver definitions, connection state, body-to-joint indices, compound child identity and backend handles. Runtime owns ordering, commit/failure quarantine and persistence composition. Platform acquires no physics responsibility.
- `commandPhysicsJoints` uses `physics-joints/1` and source joint IDs; `isPhysicsJointConnected` reads committed state. Cold declarations cannot be added after the solver starts. Both endpoints require control authority; connected commands share the existing 256-operation Tick budget. Endpoint deletion/character work conflicts with queued joint intents; ordinary velocity/impulse work can coexist. Guest failure discards pending intents. A solver failure still quarantines the session, without claiming external I/O rollback.
- Joint prefabs and streamed joint endpoints are explicitly unsupported by this version; `/1` physics prefabs reject `/3` selection. Motors, springs, sliders, spherical/multibody joints, nested compounds and compound query shapes remain outside this implementation. Existing primitive queries can hit compound bodies and return the same semantic body identity.
- External solver wire `/3` includes compound metadata and the joint graph. Old `/2` retains its exact primitive/no-joint policy. `/3` captures require a completed solver boundary after joint creation/connection changes; before that, `PHYSICS_CHECKPOINT_PENDING_JOINTS` rejects explicitly. Cold source identity is a separate digest, never presented as a restorable checkpoint. A restored connection state differing from its cold source requires a single source System with authority over both endpoints; immutable joint/compound definitions must still match. Ordinary save requests are processed after the committed solver step.
- Additive provider `server:physics-compound-joints@1` depends on `server:physics-basic@1`. Basic/1 remains unchanged. SDK/schema additive deltas are separately registered in ADR0029-CURRENT-EVOLUTION; predecessor snapshots and original assertions remain checked.


## 实际迁移位置与旧路径处理

| 模块 | 实际位置 | 责任与状态归属／迁移结果 |
| --- | --- | --- |
| Physics 几何 | `crates/servers/physics/src/shapes.rs` | 原 `lib.rs` 内的 Collider 构造分支已移出，旧 primitive 与新 compound 共用一个构造入口。子形状只持局部几何与身份；同一刚体仍对应一个 Collider、材质和查询身份。 |
| Physics 关节 | `crates/servers/physics/src/joints.rs` | 冷声明与活动连接分离，Server 私有持 Rapier handles；body→joint 索引负责删除清退。连接操作不重新扫描整个 World。 |
| Physics 存档 | `checkpoint_extended.rs`、`checkpoint_shapes.rs`、`checkpoint_joints.rs`及现有校验模块 | `/3` 完整校验关节图、岛链接、复合体 BVH、接触 workspace 和恢复所需 impulse；所有既有数值、质量、接触图、solver bucket、broad phase、结构校验继续调用。`/2` 版本合同保留原严格策略，未改为宽松兼容。 |
| 创作与编译 | `schemas/native-scene-physics-v3.schema.json`、`studio/contracts/physics-constraints.ts`、`studio/compiler/native-physics-constraints.ts`与`native-scene-physics.ts` | Scene 的组件给出刚体和世界姿态，显式物理声明给出复合体局部几何及关节关系；编译器只生成有版本 DTO 和 engine-write policy，不创建求解器。 |
| Runtime 准入 | `crates/engine-runtime/src/admission/physics.rs` | `/5` 准备组件姿态，排序并建立私有候选 Server World。旧 `/1–4` 不接收复合体；旧 prefab/1 与关节驻留组合显式拒绝。 |
| World Systems | `crates/engine-runtime/src/systems/physics_joints.rs`、`physics/checkpoint.rs` | 两端权限、共享有界 pending commands、读作用域与恢复来源权限。冷源恢复定义保留初始关节/连接声明，仅用于恢复授权；实时连接直接读 Server，不建第二份可变约束状态。 |
| Behavior／Runtime 调度 | `crates/engine-runtime/src/behavior/calls.rs`及既有 Tick／persistence | 仅安装 scoped SDK；复用已有客体成功后提交、异常清理、会话隔离及存读档组合，没有第二套关节 Tick 或外部回滚承诺。 |
| 能力与 SDK | `crates/engine-runtime/src/capabilities.rs`、`sdk/game-sdk`、`studio/capabilities` | 独立 `server:physics-compound-joints@1`，原 basic/1 不变。新命令经版本、维度、语义 ID 和权限准入；无后端索引泄漏。安装合同增加独立操作表和类型反例，历史表与类型样例不变；发现层在物理/3下同时报告原基础接口与新关节接口可用。 |
| 架构门禁 | `scripts/engine-product/physics/boundaries.ts` | 增补所有者公开面、两端授权、共享预算、Guest 不直接改 solver、版本隔离、完整存档校验链与恢复权限的变异检查。 |

普通路径证据分别覆盖 2D／3D Player 和 Studio：门轴、固定连接、吊链、复合体查询、连接变更、删除、实际文件保存／恢复与完整退出。旧 51 项每端单独保留；无头路径检查精确续跑、非法输入、失败会话和越权恢复。验收与限定范围如下；本次不推进后续能力或性能/设备资格。

## 实施中发现的问题与证据处理

- 首轮全 Rust 期间补充了恢复授权，输入发生变化，该轮不作为验收；第二轮暴露新增测试闭包的布尔类型推断错误，修复后第三轮完整回归通过。前两轮原始报告保留为 `run-TV1a6H`、`run-yZxHYB`，最终为 `run-lzjxip`，不增加历史失败豁免。
- ADR 组合检查发现 SDK 冻结操作表缺少两个新增接口。这是新增合同登记未完成；以独立附加表和类型正反例补齐，历史表和原断言不变。同时修复发现层在物理/3下错误标记原查询/运动接口未选择的问题，以/1、/2、/3对照测试验证。
- 普通新场景第01–03次因测试工程选错 project/10、缺少材质及相机必填字段被现有准入拒绝；修正测试工程为 project/9并消费正式 Schema 默认值，未放宽引擎检查。第04次四条真实普通路径全部通过，额外验证动态刚体落在复合体上稳定停住。各次 `physics-ordinary-XX` 原始失败及部分成功记录均保留。

## 最终验收

证据：`artifacts/engine-product/N12/physics-acceptance-01/acceptance.json`。完整Rust 1715通过/0失败/222原忽略；Interaction 23；ADR0029原28项；分层29包/257负控。原Player/Studio各51项及新增4条2D/3D普通物理旅程通过。原2864 Rust声明/17020断言及68 TS测试文件不改写；4 TS错误和实际GPU7通过/1历史阴影断言失败保留。

关节连接变更或初始创建后尚未完成solver step时，捕获明确返回`PHYSICS_CHECKPOINT_PENDING_JOINTS`；正常Runtime保存处理在提交求解后。冷源指纹与可恢复检查点分开。旧checkpoint/2仍由原策略读取；未假定新格式兼容旧格式。新连接状态恢复也必须满足同一System的两端权限。

本轮仅接受明确支持子集和当前源码的功能；规模、吞吐、帧率、设备及跨平台资格未由这些结果推出。下一规划项N12-08尚未启动，性能入口保持N08-09。
