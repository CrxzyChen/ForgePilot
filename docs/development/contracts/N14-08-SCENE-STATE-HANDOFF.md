# N14-08 场景与状态交接

2026-11-16 后续显式合同：[N15-04结构化进度](N15-04-STRUCTURED-PROGRESS.md)已完成记录/数组接入。本文/1标量、原断言及历史验收保持；不是隐式迁移。当前调度以唯一计划为准。

2026-11-15，实施与有界验收完成，唯一计划修订129。原 N14-RUNTIME-GAMEPLAY 的三条验收全文保持，A1/A2/A3按本合同实际证据通过。

## 选择与范围

项目与编译程序显式声明 `game_flow.version = native-game-flow/1`，必须选择 `native-persistence-mailbox/2`。本轮只实现标量进度：具名、带类型和默认值的 boolean / finite number / string 字段。最多256字段，序列化状态及交接载荷各不超过64KiB UTF-8；没有嵌套值、资源引用或活动句柄。更一般的嵌套schema/资源版本迁移未实现，不用隐式JSON绕过。未知字段、版本、类型、非有限数值和过量数据拒绝。

定义指定一个已声明的调度system作为读写及发起交接的所有者。`getGameState()` 返回独立纯数据副本；`setGameState(state)` 整体校验并写入 Runtime 的 TickState 持久化事务。原 `getState/setState` 的每调度项状态与对象组件语义保持。新进度不是 Host/编辑器全局变量，不替代对象组件。

`requestGameFlow(scene, mode)` 只有显式选入后可用：`new_game` 不携带进度；`restart` 只携带源schema声明 `carry_on_restart` 的字段；`continue` 捕获当次调用的事务进度。意图与该Tick一起提交，失败Tick不会发出请求。目标schema身份、字段类型/重开政策必须匹配，默认值可以不同。目标先建立其源默认值，再安装获准字段；候选尚未推进任何Tick。`requestLoad` 仍按精确来源检查点恢复，不重新混合默认值或交接载荷。旧 `requestScene` 保留无载荷重置语义。

新选择最多一个未完成的替换（Scene/Load/GameFlow共用），邮件总容量仍16；未选新合同时旧Scene的16条上限不变。失败回执完成后可重试。在线持久化拒绝、Scene/regions互斥、现有回调截止与原更小预算保持。

## 所有者和安装

| 所有者 | 唯一责任 / 状态 |
| --- | --- |
| 项目源 / Compiler / SDK | schema身份、默认值、唯一system权限及显式版本；拒绝不支持目标 |
| Runtime | `TickState.persistence.game_flow` 的schema和已提交进度；复用邮箱事务日志、回滚、检查点及严格源匹配；SDK不做I/O |
| Application | 捕获不可变请求及 session/revision/tick/request/target；复用现有候选准备/安装路径。完成必须匹配原请求载荷；不保存可写进度副本 |
| Presentation / Interaction | 新提交投影、显示身份、旧输入释放与失效；既有安装完成前不恢复输入 |
| Storage / Resources / Servers | 已有容器、内容和领域退休；不决定进度字段、关卡规则或新游戏 |
| Host / Platform | 普通Player/Studio共同Application接线和文件/窗口/输入端口；不写World状态 |

旧权威只在既有安全点停止，候选准备无Tick。取消、旧代、来源或请求冲突、准备或候选安装失败均不交换权威；只有仍合法的旧会话按现有政策恢复。安装后输出失败继续原失败范围，不新增全World回滚。成功后旧待请求、输入和领域资源按已有所有者退休。

存档继续既有外层来源/sceneKey容器，内层检查点新增显式 `game_flow` 版本、schema和唯一已提交值。源选择参与execution revision；读档同时比较源定义与保存定义，缺失、多出或伪造定义拒绝。未选择时序列化不新增字段、revision不变；旧存档不迁移到新选择。

## 顺序与验收

1. 冻结旧源码、Rust全回归和原断言；落地版本/准入/事务状态/SDK与负例。
2. 共用候选链接入进度捕获和安装，验证A→B、重开、新游戏、退出后读档及失败票据；清退被替换的无条件reset分支，保留旧无载荷入口。
3. 来源绑定的普通Windows/Ubuntu/macOS Player、Studio NativePreview与适用无头路径；实际不可用环境明确NOT_RUN，不能用单元测试冒充窗口/输入/退休。
4. 同步架构、支持档案和唯一计划；N14-09/10保持按依赖未实施。

原TS4、Control P66-03历史失败、历史deadline源身份失败、GPU失败、SDK/静态矩阵及225 ignored单列。外围施工暂停；性能、设备、移动/Web缺口和完整Electron制作资格独立。本合同实现不包含双World推进、任意进度迁移、行为生命周期或玩法暂停。

证据目录：`artifacts/engine-product/N14/08-scene-state-handoff/`。实施和最终验收状态以唯一计划及该目录最终报告为准。

## 实际落点与旧路径清退

| 位置 | 实际职责及替换 |
| --- | --- |
| `engine-runtime/src/native_execution/game_flow.rs`、`game_flow/binding.rs` | schema/值/Transfer校验，唯一system权限、显式SDK、候选初值安装；持久值只在原TickState邮箱事务中。未新增全局状态或第二份World |
| `native_execution/persistence.rs`、`checkpoint.rs`、`restore_source.rs`及`admission/mod.rs` | 复用原请求、事务日志、回滚、检查点和源定义；新选择参与execution revision，恢复时精确比较定义。未选择时revision和序列化字段保持 |
| `engine-application/src/persistence/candidate.rs`与`execution/install.rs` | 原`Source::scene`及安装链增加不可变Transfer校验，替换“所有Scene候选固定无进度”的假设；旧来源/取消/重复完成检查继续共用，没有并列协调器 |
| `game-runtime`、`studio/runtime-host/native-project-session.ts` | 无头适配传递声明、沿原运行替换/精确恢复协议接线；不保留另一份进度。显式Host快照v1与游戏邮箱存档v2仍是不同合同，不隐式混读 |
| Compiler、共享DTO、Game SDK及能力发现 | 显式版本/schema/权限/预算从源到运行包和发现一致；3个可选方法按ADR0029精确增量登记，冻结原断言不改 |
| Web/移动导出及Browser准入 | 明确拒绝本轮未支持的game_flow，不用桌面结果扩充移动/Web资格 |

原`requestScene`无载荷重置、旧邮箱和精确存档来源仍是有效合同，保留实现及原断言。只清退被新合同实际替换的固定无进度分支；不删除有效兼容入口。新游戏/重开/继续不会改写同World Scene实例的成员操作。

## 本轮验收

最终报告：[acceptance.json](../../../artifacts/engine-product/N14/08-scene-state-handoff/acceptance.json)。构建及运行前后绑定2673项原生源码，三台Host的1619项源码和4个运行脚本逐项一致；普通release不启用inspection。

| 目标 | 新合同普通Player / Studio NativePreview | 旧2D/3D普通双Host | 无头Runtime |
| --- | --- | --- | --- |
| Windows | 4/4，含各自退出后读档 | 4/4，另4项拒绝 | 7/7 |
| Ubuntu | 4/4，含各自退出后读档 | 4/4，另4项拒绝 | 7/7 |
| macOS | 4/4，含各自退出后读档 | 4/4，另4项拒绝 | 7/7 |

普通新合同验证A→B携带进度、重开选择字段与目标默认值、新游戏重置、保存/读回及退出后恢复；实际呈现帧非零，暂停/单步/恢复、正常退出和全部领域退休通过。输入采用既有语义回放，不能算实体输入验收。Studio证据为普通NativePreview服务和原生窗口，不替代完整Electron制作操作。

新增Runtime6项、Application3项及TS定向2项覆盖权限、未知版本/字段、预算、事务回滚、旧代/重复/载荷篡改/取消、来源冲突、准备/安装失败与重试；同时保留2项原场景TS断言。Rust全回归通过，原261个库测试身份和225项ignored保留。Layer、Guard4/4、Contracts3/3、Compiler3/3、Host4/4通过。

Composition仍3/4，失败为冻结SDK操作表不一致；施工前声明已有20项差异，当前另增加精确登记的3个可选方法，原检查未改。Control独立复验2/3，原夹具超过16操作后未到取消断言的失败保持；并发构建时额外一次服务启动超时及复验均留档。TS仍为原4项诊断。初次夹具、文件执行权限、提前使用旧构建和存档API混用的验收脚本失败也保留，不计为通过。

本轮只提升N14-08原3条验收，90任务/270条原条件及其他89任务的状态、证据不改。当前N14-09，随后10；外围暂停。性能、实体设备、完整制作/发行资格、原GPU/静态矩阵/历史源证明失败及N13/Web缺口继续独立。
