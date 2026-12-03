# N11-08 WorldRuntime / Scene / Behavior 冻结合同

日期：2026-11-12。对应唯一计划 N11-08 / M02、M03、M04；不继承 N08 性能或 C11 交付资格。

## 实施前事实与基线

实际脏工作区冻结于 `artifacts/engine-product/N11/upper-before-01/source.zip`，不是 Git HEAD。相关基线 `tests-upper-before-01/result.json`：1,027 cases，1,000 PASS、3 FAIL、24 ignored，sourcesUnchanged=true。Runtime observation、retained definition、Player physics observation 的原失败与断言不删除、不改成通过。完整 Rust 及 guard/composition/world 的失败沿用 storage-final-receipt-01 记录并在最终实现后重跑。

现有 GameSession 是唯一权威会话；NativeExecution 持有一个 World、一个 RuleExecutor、既有 Systems 和一个事务。defineBehavior 目前只是系统工厂别名。Prefab 有对象克隆与父子关系，没有实例成员账本。新增能力须显式选择版本，旧项目的系统执行、层级、ID 映射和存档格式不隐式迁移。

## 职责与状态归属

| 模块 | 所有状态及职责 | 禁止拥有 |
| --- | --- | --- |
| Runtime admission | 已编译程序准入、不可变来源与版本/恢复策略 | 文件 I/O、设备、第二份活动世界 |
| Runtime execution / WorldRuntime | 唯一活动 World/执行器的生命周期、输入、确定阶段、事务、失败状态、恢复候选 | Host 安装、显示、文件和设备流 |
| World scene | SceneDefinition 的纯数据；SceneInstance 成员与代际；结构事务内的实例变更 | VM、Servers、Host、SceneTree 副本 |
| Runtime scene | 准入的场景策略、实例化/卸载/引用接口与恢复校验 | 独立成员表、业务强引用图、自动文件加载 |
| Runtime behavior | 不可变规则定义和对象绑定、同一 GuestVm 的回调调度、同阶段预算与权限 | 第二 VM/调度器、隐藏持久玩法状态 |
| Runtime commit / persistence | 已提交身份与收据、玩法状态捕获和恢复 | Storage 容器、GPU、音频设备状态 |
| Runtime Systems | World 组件到模拟 Server 的桥接与命令安全点 | 窗口、设备、第二份玩法权威 |
| Servers / Platform | Server 算法及后端状态；Platform 设备/文件能力 | Scene 成员、对象行为策略、World 生命周期 |

变换父子只决定既有 transform/enabled/visible/order 语义；实例成员决定卸载范围；业务引用是可存储的弱引用，包含实例代际，卸载后解析为空，重建相同 ID 不复活旧引用。跨实例父子关系不得使卸载隐式销毁其他实例。原 instantiatePrefab 保留原语义，实例账本仅由显式新场景接口建立。

## 新语义的准入约束

新增版本化 Scene / Behavior 选择块同步 Runtime、编译器、SDK 描述、模板及普通项目。未选择时不改变原执行 revision/存档字段；未知版本拒绝，不静默回退。SceneInstance 只在 World，参与同一结构安全点、事务回滚与保存恢复；只复制改动日志，不每 Tick 序列化/复制整份 World。

对象 Behavior 绑定现有 schedule entry，沿用 Events → FixedUpdate、权限、namespace、同步调用/截止时间与事务；每次回调检查对象存在及有效 enabled，visible 不控制逻辑。全局系统仍保留原执行语义。模块局部状态每 Tick 重建；getState/setState 仍按声明的 schedule entry 管理，可保存；实例数据进入 World 组件。绑定本身不是对象生命周期拥有者。

## 实施与验收顺序

1. 迁移实际 GameSession → execution/WorldRuntime、plan、Behavior 回调实现、Admission、Commit；改完全部消费者，删除原同义路径。相关测试对照冻结身份和断言，构建绑定源码的 Player 并验证普通 Player/Studio 两条路径。
2. 接入 World 场景成员/弱引用代际、Runtime 场景策略及对象行为选择；完成两个实例创建、跨实例引用、卸载、ABA 防护、保存恢复、阶段/权限/失败隔离的纵切。同步编译准入、SDK 和模板，不以类型声明代替运行能力。
3. 清退检查、完整 Rust、依赖/负控制和受影响架构/编译/Guest gates；普通两 Host 路径再验。保留原失败与忽略，新增失败不能算基线。同步 ADR、主线架构、实现与验证文档及唯一计划的原 A1/A2/A3，不削弱验收。

物理 Prefab 的同一模板 ID 不可经 CPU 场景接口创建：编译器与 Runtime 均拒绝，仍须使用现有物理生命周期接口。普通 CPU 实例可与已有物理 World 共存，完整物理保存恢复同时保留成员和 Behavior 绑定。

## 最终验收

N11-08 已完成 M02/M03/M04 的来源绑定迁移验收。唯一运行权威更名为 `execution::WorldRuntime`；准入、阶段计划、Behavior 回调和 Commit 身份分别迁入实际模块，46 个旧文件及旧运行 GameSession 类型已清退，无别名/转发或第二套 World/VM。51 处 Player 消费代码只作机械名称迁移。

World 独占 SceneDefinition/SceneInstance 成员与代际，ObjectGraph 继续独占变换父子和有效 enabled/visible/order；Runtime scene 提供准入及 scoped 操作，Behavior 在原 VM/阶段/预算/权限内调度对象绑定。实例成员、父子关系和业务弱引用各有明确职责；同 ID 重建不会复活旧代引用。新能力通过 `native-scene-composition/1`、`native-object-behavior/1` 显式选择，编译准入、唯一 SDK、发现描述和新项目模板同步，未选择项目的 revision/存档字段保持原样。

原 14,421 条 Rust 断言和 1,027 个受影响测试身份全部保留，新增 34 条断言及 8 个场景/行为测试。受影响回归为 1,008 PASS、3 原 FAIL、24 ignored；完整 Rust 为 1,631 项，原 1,623 项身份和状态一一对应，仍为原 4 个失败。原三项失败断言载荷逐字一致。guard 3/4、composition 0/4、world 1/3；compiler 2/3 保留原 resourceBudget/sceneSource 差异，Guest 0/4 保留施工前已失配的固定 SDK 哈希和 Rust 前置阻塞，均不改判为全绿。补跑 Host 3/4，C4 同样被施工前已缺失的 process-profile.ts 阻塞；Contracts 1/3 保留原 TextEncoder/TextDecoder 类型环境和 capability-descriptor schema 登记问题。新增的两项 SDK 能力枚举单独完成精确哈希与结构演进校验，原演进链完整保留。

两个实施阶段均完成普通 Player/Studio 各 51 项检查；最终各 79.5 秒，跟踪载荷退休为 0。新建项目实际安装共享 SDK/技能引用，并经编译、独立 Studio 进程保存恢复重放、导出 Player 精确检查点对照与实际 GPU smoke 共 11 项纵切检查。实际依赖门禁为 27 包、72 个禁止边反例通过，无 Player 平台旧债。

本步新 Scene 是 CPU 对象实例组合；物理模板同 ID 选择在编译器和 Runtime 均拒绝，继续走原物理生命周期。普通 CPU 实例与物理 World 共存及物理保存恢复已有测试；分区持久化与新 Scene 组合显式拒绝，尚未扩展。Behavior state 仍按声明的 schedule entry 保存，实例状态存入组件；模块局部量仍逐 Tick 重建。未新增线程、逐 Tick JSON 或全 World 副本，实例化只复制一次组件数据。上述是代码及行为边界，不是性能资格；N08-09 和 C11-A1 不改判。下一项为 N11-09 Presentation/View/Interaction，公共 Application GameSession 仍待 N11-11。

[机器验收](../../../artifacts/engine-product/N11/upper-acceptance-02/acceptance.json)；原断言与测试映射 `upper-audit-after-02/`；完整 Rust 映射与失败载荷 `upper-acceptance-02/`；逐文件迁移 `upper-moves-01.json`；实际范围 `upper-native-scope-01.json`。失败的初次编译/绑定记录保留；纵切夹具的旧 shape 必填字段及错误包包装已修正，两个失败尝试保留且不作为通过证据。

## 普通路径成本观察

| 路径 | 来源 | 活跃间隔 p50 / p95 / p99 / max (ms) | 输入到应用 max (ms) | 读档到首呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-10 冻结 | 2.808 / 5.899 / 7.261 / 30.594 | 31.606 | 125.506 |
| player | N11-08 最终 | 21.452 / 31.012 / 45.828 / 419.278 | 28.18 | 136.309 |
| studio | N11-10 冻结 | 2.857 / 5.755 / 6.933 / 25.063 | 29.614 | 129.68 |
| studio | N11-08 最终 | 21.787 / 37.269 / 47.82 / 276.667 | 26.97 | 139.903 |

每条路径前后各一次同负载样本，保留长尾，不作因果归因或性能资格推断。首呈现不是完整资源画面或物理显示器可见时刻。

### 普通路径设备条件

最终普通路径与前阶段的设备条件不同：N11-10 冻结及 N11-08 机械迁移使用 RTX 3060 Laptop、1280×720、DPI 1.0；最终两端使用 Intel Iris Xe、1920×1080、DPI 1.5。相同玩法回放的 51 项行为检查通过，但帧间隔不能作同条件性能对比，也不能据此归因于重构。设备、尺寸与全部原样数值见 `artifacts/engine-product/N11/upper-ordinary-context-01.json`；任务未修改用户显示设置，N08-09 性能资格不变。
