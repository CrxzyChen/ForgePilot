# R10 原生世界与 SDK v2 合同草案

当前产品名称和唯一 SDK 权责由 [ADR 0028](../architecture/0028-single-game-sdk-and-engine-ownership.md) 替代。下文原生原型/早期证据保留其版本范围，不提供历史 SDK 兼容。当前安装声明见 `templates/sdk/files/scripts/game-sdk.d.ts`，清单为 `scripts/runtime.json`。

对应 P59-02 / ED-02。状态：IN_PROGRESS，组件存储与直接绑定已有定向实现，完整运行世界尚未验收。依赖 P59-01；本文固定实现方向，不宣称正式验收已就绪。性能预算沿用 R10-REFERENCE-PROFILE-v1，不降低已有目标。部分证据见 ../testing/ROUND-10-NATIVE-COMPONENTS.md。

单项根字段写入直接暂存已拥有的替换值并复用其容量收费，避免先复制旧值
再覆盖、以及重复收费遍历。Schema、权限、版本、世界容量及事务校验全部
保留；首次成功写入的原记录移入撤销日志，后续失败及整 Tick 回滚语义不变。
子字段写入继续使用独立候选副本；此优化不改变 SDK、检查点或可见性版本。
定向证据见 `../testing/R10-NATIVE-ROOT-WRITE-v1.json` 与 P59-02 对应表。

多项批量写入同样复用每个组件最后一次整值替换的容量计算。最后一次为
子字段写入时，仍在批次提交前计算完整候选容量；中间每个输入的容量限制、
最终 Schema 和世界预算校验不变。见 `../testing/R10-NATIVE-BATCH-CHARGE-v1.json`。

## 当前版本选择

项目清单、进程协议、Player 编译包和磁盘存档分别版本化，不能按数字相同
推断兼容。下文保留的早期实现说明只适用于其明确标注的版本。

| 合同 | 当前入口及边界 |
| --- | --- |
| 项目源清单 | 新建 `empty-2d` 默认 `native-project/3`，新建 `empty-3d` 默认 `/7`；`/4` 选择 Prefab 目录，`/5` 选择对象层级/启停模型，`/6`、`/7` 分别选择二维、三维空间模型。默认 3D 只选择已支持的基础组件；物理、资源与存档仍按需选择。新建 mixed `empty` 默认 `/8`，两套变换/空间查询和呈现已接入；既有项目不自动升级。 |
| 进程回执 | `native-session/6`；旧 `/5` 请求拒绝。 |
| Player 编译程序 | 无资源目录使用 `native-player/2`，有资源目录使用 `/3`，含编译场景目录使用 `/4`。场景目录中的单场景程序仍为 `/2` 或 `/3`。 |
| Player 磁盘存档 | 无持久化邮箱/场景目录写入 `native-player-save/1`；有邮箱且无目录写入 `/2`；有场景目录写入 `/3`，额外保存场景源键。读取三个版本仍须通过对应源修订和内容验证，不承诺任意旧档兼容。 |

版本依据为 `templates/native-2d/files/scripts/native-runtime.json`、
`studio/runtime/native-project-loader.ts`、`studio/workspace/native-player-package.ts`、
`crates/player/src/native_player_scenes.rs` 和 `native_player_save.rs`。
这些是已接入的合同边界，不代表 P59–P63 的性能、真实窗口或完整能力资格通过。

## 当前进程回执协议：native-session/6

编译程序底层新增 `mixed-spatial-snapshots/1`，同时保持两套原生变换与
空间索引，检查点为 8。mixed 查询显式传入 `space: '2d' | '3d'` 并回显，
旧单空间 API 不接受该附加字段。两套派生状态共同验证后发布，空 Tick
不更新索引；恢复必须匹配源选择及执行修订。项目 `/8` 编译、SDK 声明与
发现、mixed 呈现和默认模板已接入普通项目链路，证据见
[原生 mixed 项目](../testing/ROUND-10-NATIVE-MIXED-PROJECT.md)。同对象支持
两种已实现的呈现组，独立相机下 3D 先于 2D 覆盖；资源目录及一个选定维度
的物理求解器可显式启用，不承诺双求解器或物理存档。
边界、操作计数及跨进程证据见
[mixed 双空间索引](../testing/ROUND-10-NATIVE-MIXED-SPATIAL.md)。

引擎组件写权限的内部实现：宿主冷构造可用 `with_engine_owned` 固定受保护
组件键，并将集合绑定到执行修订；guest 仍可读，显式 writable 或命名空间
授权不能覆盖写保护。宿主 `begin_engine_system` 只授予该集合子集，仍执行
原有校验与事务。宿主恢复入口 `open_checkpoint_with_engine_owned` 可显式接收
可信源策略，恢复后重新安装同一保护；默认 `open_checkpoint` 仍按空策略处理，
拒绝非空策略修订。编译程序及进程宿主 open/restore 接受可选的
`engine_write_policy: {version: "native-engine-write-policy/1", components: [...]}`，
组件键严格去重并按稳定顺序绑定修订；Player 经共享 NativeProgram 安装和恢复。
显式 `/2` 增加 `component_types`（最多 256 个唯一语义类型 ID）。已有该类型
的全部组件必须同时列入 components，普通 add/spawn/Prefab 创建这些类型会
原子拒绝，不能只创建脚本记录而缺少引擎对象。空类型集合保留 `/1` 修订语义；
非空集合按规范顺序绑定修订，恢复必须重新提供可信源策略。冷准入 O(C)，
结构创建每组件 O(log 类型数)，不增加热路径世界扫描。普通物理编译器会生成
`/2` 策略；它不授予 guest 引擎写权限，也不从检查点内容推断权限。
详见 `../testing/R10-ENGINE-TYPE-AUTHORITY-v1.json`、`../testing/R10-ENGINE-POLICY-SOURCE-v1.json`、
`../testing/R10-ENGINE-WRITE-AUTHORITY-v1.json`、
`../testing/R10-ENGINE-AUTHORITY-RESTORE-v1.json` 与物理核心实施记录。

宿主 Rust 入口已支持冷挂接二维/三维常驻物理：游戏回调后、事务提交前固定
推进一次并写回受保护变换；接触在下一 Tick 进入事件回调。内部编译程序现可
通过 `physics: {version: "native-physics/1", world: {...}}` 选择二维/三维源配置；
显式 `/2` 为动态体增加必填 `dynamics: {gravity_scale, linear_damping}`，
固定体与运动学体不选择该参数。`/1` 保留重力倍率 1、阻尼 0 的原有语义。
`/2` 还可提供 `collider: {offset, mass?}`：offset 为局部碰撞偏移，mass 为
动态体的总质量；省略 mass 保留由密度计算的质量。配置只在冷加载时提交。
显式 `/3` 从绑定的权威变换组件取得初始姿态，禁止 body 再提供 position/
orientation。原始组件先完整验证，再在创建派生缓存与 VM 前转换到 f32
求解器精度；Tick/组件版本仍为 0，缩放与其他字段保留。位置每轴限 ±10000，
角度限 ±1000000 度，二维绕回、三维 Rz*Ry*Rx 及输出投影使用共同实现。
`/1`、`/2` 的严格初始姿态一致检查不变；转换不会修改磁盘场景。
普通项目现可在 `/6`（二维）或 `/7`（三维）清单显式选择
`physics: {version: "native-scene-physics/1", dimension, gravity, capacity, layers}`，
编译器从权威场景组件生成内部 `/3` 源及 `/2` 写策略。支持初始启用根对象的
单碰撞体、可选刚体、正缩放、局部偏移、质量、阻尼和显式层过滤；不接受
完整物理存档尚未支持时的 persistence 组合。公开运动/角色 guest 命令
及动态刚体生命周期仍未接入，不能用通用组件写入绕过引擎。
普通入口、限制和成本见 `../testing/ROUND-10-PHYSICS-PROJECT.md`。
进程 open/场景替换与 Player 共用准入。源配置排序、初始姿态/写保护、数值及容量边界见
`../testing/R10-PHYSICS-SOURCE-v1.json`。求解后失败会隔离会话；正式保存使用 `try_checkpoint`，
在完整求解器格式接通前拒绝物理世界保存，纯脚本恢复语义不变。原 `checkpoint`
仅可观察物理世界的组件/脚本部分，不能当作完整物理存档。成本、容量、顺序和
证据边界见 `../testing/R10-PHYSICS-TICK-v1.json` 与物理核心实施记录。

已选择常驻物理的回调可调用可选 `ctx.queryPhysicsSnapshot`：二维/三维射线、
轴对齐 box/ball 重叠，支持层过滤、传感器选择及语义 body ID 排除。
所有回调读同一个已提交求解器 Tick；结果为独立值，函数在回调结束后过期。
返回 body 语义 ID 和绑定变换键，不暴露 Rapier 句柄。最多 256 个结果，
超过上限报 `PHYSICS_QUERY_HIT_LIMIT`，不截断。原始 f64 数值先验界再转 f32。
原生常驻 BVH 最坏 O(B) 候选，排序 O(H log H)、绑定查询 O(H log B)，
仅分配有界返回值；没有 JSON 文本往返、求解器快照复制或树重建。
查询次数/返回数量及已有叶更新计数仅用于宿主观察，失败后的真实工作量不回滚。
物理执行修订包含 `native-physics-query/1`，普通无物理执行修订不变。
夹具、错误及证据见 `../testing/R10-PHYSICS-SDK-QUERY-v1.json`。

同一物理选择还安装可选 `ctx.commandPhysics({dimension, commands})`。
当前支持 velocity/impulse；每个命令以 body 语义 ID 寻址，其绑定 transform
必须在当前系统 writable 集合中。引擎所有权不变，通用组件写入仍拒绝。
命令按回调及数组顺序原子加入队列；所有 guest 回调成功后、求解器 step
之前统一执行，同 Tick 查询仍读取原提交态。guest 失败清空队列；进入
求解器阶段后的失败继续隔离会话，不承诺完整求解器回滚。

每 Tick 最多接纳 256 条，单请求还受既有 64KiB 计费/4096 节点/32 层
转换限制；原始有限 f64 向量须在 ±1000 内，再转换为 f32。Velocity 用于
dynamic/kinematic，Impulse 只用于 dynamic。每次 C 条新增命令的原生
准入为 O(C log(B+C))，权限绑定查找 O(C log B)，仅遍历新增命令；队列
Q≤256，提交时统一再次校验。无完整世界或求解器复制，无 JSON 文本转换。
宿主分别记录 commands_queued/applied/discarded，失败不抹掉工作计数。
物理执行身份加入 `native-physics-motion/1`；未选物理的项目不安装该函数。
公开合同及未完成边界见 `../testing/R10-PHYSICS-SDK-MOTION-v1.json`。

Studio 宿主输入队列公开 `nativeInputPolicy`，当前为
`native-studio-input-queue/2`：每次预览合计最多 256 条排队或在途输入，
单 Tick 上限 256，目标范围为接下来 64 个未派发 Tick。相较此前未版本化
的 1024 总上限，此策略对齐冻结性能档案；超限新请求返回结构化
NATIVE_INPUT_QUEUE_LIMIT，不覆盖已接受输入。提交前缀确认后才释放容量。
这是宿主准入合同，不改变 guest InputAction、SDK 或检查点格式；输入审计
仍独立于权威状态。详见 `../testing/ROUND-10-NATIVE-SCHEDULING.md`。

AI/人工操作发现：安装工具提供 `runtime.sdk.describe` 及
`capabilities.list.runtimeSdk` 时，读取所选后端的版本、操作成本、可见性、
限额和最低清单要求。入口只检查选择，不加载世界或切换会话；包版本不代表
执行文件身份，NOT_BOUND / NOT_EVALUATED 必须保留。
详见[发现合同及验证](../testing/ROUND-10-NATIVE-SDK-DESCRIPTION.md)。

宿主可在open/restore中显式指定`observe_timing: true`，TS会话选项为
`observeTiming: true`；默认关闭，不向普通回执添加字段。开启后advance附带
`timing: { format: 'native-tick-timing/1', records: [{ tick, elapsed_ms, committed }] }`，
每批最多8条，记录实际尝试的Tick及失败尾项。重试返回原始计时，不重新执行。
计时包围输入复制、原生step及提交/回滚，排除JSON/IPC/投影，包含OS抢占；
不能称为CPU或整帧耗时。该观测不进入检查点或脚本可见状态，恢复由宿主
重新传递选项，worker缓存键区分模式；消费者校验版本、数量、顺序和有限非负值。
此功能仅提供测量能力，资格结果仍需按冻结档案采样，见
`../testing/R10-NATIVE-TIMING-v1.json`。

恢复编排的所有权边界：直接调用 `NativeProjectSession.restore()` 在排队前
同步复制检查点；`NativeSessionHost.restore()` 由MessagePort完成调用者隔离。
worker接收后只向内部 `restoreTransferredCheckpoint()` 移交独占参数，并清除
消息参数引用；此入口不属于游戏SDK或MCP，其他调用者仍须使用 `restore()`。
两种路径共用修订检查、原生恢复验证、观察投影复制和失败原子性；移交只去掉
第二次完整输入图复制，不省略校验或向调用者暴露可变世界。冻结检查见
`../testing/R10-NATIVE-RESTORE-OWNERSHIP-v1.json`。

进程请求与 advance 回执使用 `native-session/6`；旧 `/5` 请求显式拒绝。
每个 Tick 的 world 带 `component_format: component-records/1`，components
每行固定为 `[objectId, componentId, type, enabled, value]`，删除后三列为
null。完整值与稳定语义 ID 保留，不再发送平行的 types/enabled 数组。
对象成员、元数据、二维矩阵、计算计数和执行状态保持原语义。观察投影直接
校验记录，拒绝重复、混合格式和无效中间 Tick，整批成功后发布。

此版本只改变进程传输布局；项目清单、游戏 SDK、checkpoint 及 Rust Player
内部 WorldDelta 不变。客户端与 native-runtime 必须配套构建。冻结预期见
`../testing/R10-NATIVE-COMPONENT-RECORDS-v1.json`。定向正确性已通过，
内存和时延资格须重新测量；下文 `/5` 工作计数章节为引入时的历史说明。

## 项目加载期的有界TS转译缓存（2026-09-25）

打开与恢复的编排进程复用不可变JS输出，不把Node引入固定Tick。进程级LRU
键为编译器版本、固定ES2022/CommonJS/strict选项、源文件名及内容哈希；
最多128条、8MiB保守UTF-16收费（含固定条目费用），满时淘汰最旧访问项，
超预算单项只返回不驻留，进程退出释放。错误不缓存，源码变化自然产生新键。
缓存没有AST、源文档、权限或可变命令对象；每次加载仍读文件、做预算/Schema/
清单校验、计算项目修订和检查读取竞态。nativeCompilerWork提供独立计数副本。
这是有意驻留缓存，不能把它计为关闭会话必须归零的资源；收费不是实测堆内存。

## 执行与传输观察计数（2026-09-25）

native-session/5的advance回执增加只读`work`：module_compilations、
module_instantiations、system_calls，为当前执行实例的累计实际工作量。
回调进入即计system_calls，异常/超时/非同步返回不会抹去已执行工作；
事务状态仍按原合同回滚。精确重试返回原回执，不重复执行或增长计数。
恢复创建新执行实例并重新计数，计数不进入checkpoint或确定性状态。
这是附加诊断字段；请求格式、SDK可见性及权威状态版本不变。

Node客户端`work`及会话`transportWork`返回独立计数副本：实际交给stdin的
请求数、UTF-8字节数、收到的stdout字节数。计数不是成功请求数；失败响应
也消耗字节，排队前拒绝不计发送。计数不保留原始请求/响应，不增加额外序列化。
不能把传输JSON计数等同于组件读取JSON往返，后者仍需要独立证据。
`observationWork`返回当前投影累计组件/对象记录/矩阵复制数的独立副本；
观察关闭或会话释放后返回null。它不读取全量投影，也不代表进程内存统计。

## 类型索引与分页查询（2026-09-25）

`queryComponents(type, after = null, limit = 256)` 返回 `{keys, next}`，每个key
为稳定object/component ID。limit须为1..256整数；结果按object再component的
字典序排列，含禁用组件，同一对象的多个同类型实例分别返回。无匹配类型返回
空页。next为末项的独立副本；它是下一页的排他排序边界，不是固定快照或存储
句柄。边界对象被删除后仍可继续查询其后成员；跨回调新增在边界之前的成员需
从头重新查询才能看到。回调内结构集合稳定，字段/启停写入不改变成员集合。

ResidentComponents拥有类型到ComponentKey有序集合的派生索引；加载和恢复从
类型化权威记录构造，增删和销毁在回调安全点更新，Tick失败沿同一撤销记录恢复。
字段、启停及其回滚不重建索引，close释放索引；索引与工作量计数不进入存档。
额外索引空间O(组件数)，查询O(log类型数+log匹配数+页大小)，最多访问limit+1
个匹配候选以确定是否还有下一页，不扫描其他类型或复制组件值。独立结果的复制
成本与返回ID字节数成正比。查询绑定不调用JSON文本解析或序列化。

Rust query_work显式提供index_updates与candidates_visited用于定向验证，不是
自动全链路性能资格。执行语义修订增加typed-query-1；旧执行修订checkpoint不
隐式恢复。SDK声明与原生玩法技能已同步，queryObjects保留全对象O(N)语义，未
将已有调用悄悄改为分页。多类型组合过滤及完整空间查询不由本项自动覆盖。

## 二维相机仿射呈现（2026-09-25）

显式 native-project/5 的相机现支持父子平移、旋转、非均匀缩放、剪切、反射及
原有 zoom。原生世界仍持有世界矩阵；相机派生显示部件保存逆线性基底 viewBasis2d，
围绕世界相机位置投影。逆矩阵仅在相机部件失效时计算，Canvas每次绘制只选一次
相机视图，Player将该基底交给GPU统一变换；相机变化不重算或复制静态对象矩阵。

输入世界矩阵与逆基底须有限且在 f32 可表示范围内，零行列式明确返回
NATIVE_CAMERA_MATRIX_INVALID；Studio清除无效画面，源修正后可恢复。不通过抛弃
旋转/缩放或换相机来掩盖奇异矩阵。此范围不包含任意病态矩阵的高精度数值保证。

矩阵和相机基底已加入 runtime-projection Schema。共享仿射几何用于Canvas命中
和AI观察包围盒，保持同一投影定义；后者已与独立解析预期对照，但不替代P62真实
AI开发流程验收。旧平面清单相机限制不因本项自动扩展，默认模板仍为/3。

## 组件启停增量（2026-09-25）

组件记录持有独立 `enabled` 标志，缺省 true；false 随 typed snapshot、Prefab
实例和 checkpoint 保存。`readComponentEnabled(object, component)` 返回局部标志，
`setComponentEnabled(object, component, boolean)` 使用字段写入相同的权限。
写后立即可读，实际变更递增组件版本并使旧视图失效，重复值不记录撤销项。
全 Tick 失败同时撤销数据和标志；结构增删仍在回调退出安全点生效。

读取 O(log N)；写入含权限/索引查找，首次触及该记录时按组件大小复制撤销数据，
后续同 Tick 复用撤销项。当前回执随触及组件携带值、类型和 enabled，不宣称标志
变更已做到零数据复制。全局系统及 queryObjects 成员不因组件禁用而停止或消失，
禁用组件的数据仍可显式读写。对象 effective.enabled 与组件标志分别应用。

已支持的矩形形状/相机禁用时不进入绘制；禁用 Transform2D 使用单位局部变换，
重新启用时传播到受影响子树。显式 native-project/5 的 Scene/Prefab 源文件可带
禁用组件；较早清单保持源加载限制。未实现的物理/音频等组件不能由此推断已支持。

启停功能最初使用 native-session/5、native-player/2；当前进程协议已升级到
上文的 /6，Player 按资源/场景目录选择合同。执行语义修订增加
component-enabled-1，旧执行修订的 checkpoint
不隐式迁移；快照结构版本仍按无对象模型 v3/对象模型 v4。组件 true 序列化可省略，
false 不省略。/5 观察必须接收完整的触及组件启停增量，缺失或非法标记拒绝整个批次；
仅历史组件投影调用保留原始值/类型格式的兼容入口。

定向证据见 `../testing/ROUND-10-NATIVE-EXECUTION.md` 最新章节。

## 所有权与入口

只读画面状态消费：原生open/restore回执包含object_metadata与transforms2d初始化快照；观察会话在组件投影之外安装对象状态索引。常规回执的元数据/矩阵更新和组件变化使用同一批次原子校验，缺父节点、环、继承标记不一致或非有限矩阵拒绝整批。静态记录不复制，单对象观察返回独立副本。恢复矩阵由Rust重建，Node只校验/缓存原生结果。此数据通路及 Canvas/Player 矩形仿射绘制已接通，真实像素及指针命中证据见 ROUND-10-NATIVE-EXECUTION.md 最新章节。

原生二维派生变换（对象模型修订native-object-world/2-transform2d/1）：对象模型启用后，core:transform2d每对象最多一个，缺省为单位矩阵。提交Tick时以完整仿射矩阵组合父子变换，支持非均匀缩放产生的剪切，不拆回近似TRS。矩阵缓存以对象ID索引，仅重算局部变换/父关系变化的子树；无变化0次重算。完整快照只在open/restore及显式观察时生成，常规回执为transforms2d变化对和transform_computations计数。重复组件或非有限矩阵在提交前拒绝，整个Tick撤销。矩阵在Tick提交后发布，不是可变脚本句柄；当前JS尚无世界变换读取API；Studio/Player已消费矩阵绘制矩形，/5相机已支持有限可逆线性基底。此增量是P59对象消费与P60变换能力的基础，不能代替完整阶段验收。

Prefab对象状态扩展：native-project/5使用native-registry/2，目录内每个对象必须携带完整state，/1目录禁止混入state。加载时校验父节点、环和primary root，并建立父节点优先顺序；实例化沿已编译顺序将parent重映射为实例ID，保持名称、order、enabled/visible。组件与元数据同一原子结构批次提交，每对象只计一次256操作预算。未启用对象模型的世界拒绝实例化带state的目录。允许森林式Prefab，首个根映射为instanceId，其余独立根仍保留null parent；销毁一个根只销毁其子树，不隐式删除其他根。此扩展替代下文“Prefab目录不支持层级”的旧限制，矩形画面和组件启停已接通。

对象状态模型增量（native-project/5）：项目可显式选择父子关系、名称、排序、enabled/visible及派生有效标记。`readObject`读取回调开始前已提交的独立记录；`writeObjectState`替换完整局部状态，回调退出后生效，失败Tick统一撤销。写入检查整个子树权限，销毁按子树展开并逐对象计入结构预算。状态不变不产生元数据增量；普通读取不扫描全世界。对象读取O(log N)加有界记录复制；状态写入包含子树授权遍历及祖先环检查，成本O(子树大小+祖先深度)，索引操作另有log N成本。系统回调是全局系统，禁用对象不自动暂停系统。

对象模型使用checkpoint v4并校验恢复后的派生标记；未选择该模型的项目保持v3，后续空间模型另有快照版本，模型差异和源码修订变化明确拒绝。安装SDK将两个方法声明为可选，旧上下文不提供。平面源限制仅适用于早期清单；显式 /5 的层级、隐藏/禁用与二维仿射画面已接入 Studio/Player，并支持上述 native-registry/2 Prefab 状态。不能继续使用早期“/5 画面被拒绝”的实现记录判断当前入口，也不据此宣称完整 B01 验收通过。

运行时Prefab：显式`native-project/4`通过`prefabs`路径数组加载目录；v2/v3不能附带该字段。准备阶段读取并绑定源哈希，编译为`native-registry/1`，与组件Schema共同形成执行修订。`instantiatePrefab(prefabId, instanceId)`在Rust中复制所选已校验组件数据并原子排队，在回调结束处可见；无文件读取、脚本侧逐字段组装或源JSON重解析。返回独立的源对象ID到实例ID映射，目录指定root使用instanceId，其余ID为instanceId加斜杠及源ID的SHA256；组件实例ID保留，以对象ID和组件ID共同寻址。成本O(所选Prefab数据及结构队列校验)，每个对象计入回调256结构操作限额；目录最多256项、每项256对象、每对象256组件，编译注册表上限8MiB。目录变化拒绝旧checkpoint恢复。

旧 /4 源适配器仅支持平面、启用、可见对象，动态对象采用默认展示元数据；其限制不能推广到显式 /5 的状态目录。新模板声明提供此SDK方法，使用目录至少选择 /4，需要层级/启停状态则选择 /5 或适用的后续版本；默认空目录项目仍为 /3。

Rust 会话持有组件、稳定 ID 索引、系统持久状态、随机状态、事件队列和 Tick。QuickJS 只执行游戏规则，通过原生绑定访问世界；Node.js 不进入固定 Tick。场景及模块在 open 时完整校验一次，后续 advance 仅携带会话身份、执行修订、预期 Tick、请求序号和有界输入。旧 JSON run 协议作为显式旧版保留，不能成为新模板的隐式回退路径。

open、advance、observe、checkpoint、restore、close 共用运行服务，供预览、无头和 Player 使用。全量序列化只允许在加载、显式观察、存档与恢复时发生；普通 Tick 发布变更集与明确请求的观察数据。每个请求都绑定执行修订；重复请求返回原回执，过期 Tick 或修订拒绝，不重新执行副作用。

当前Studio侧NativeProjectSession可在open指定observe:true，启用只读组件增量投影；默认无头不启用。observe最多选择256组件、1MiB保守值计费，返回session/revision/Tick与独立数据，无额外IPC。初始化与恢复进行一次全量装载，其余只消费已提交增量；多Tick回执验证完整后统一发布，失败执行仍保留已提交前缀。空对象成员关系独立于组件，关闭释放投影。观察已可由原生Studio控制调用消费；平面2D画面已接通，Player已接入平面2D原生消费，默认empty-2d模板使用native-project/3，默认empty-3d使用/7，mixed默认模板使用/8，基础混合呈现已有跨端证据；不能据此宣布整个预览/Player完成。

2026-09-25控制层进展：已声明native-project/2的项目由Studio现有播放、暂停、继续、单步、重启、停止和数值输入命令选用原生会话，未声明项目保留旧入口；原生初始化失败不降级。MCP使用同一命令，并等待停止完成，在断开连接时释放会话。当前未接通的完整渲染能力、Player高级功能、重放/测试与高级调试不能据控制命令可用宣称完成。连续播放单请求在途；现有输入入口限number/boolean，向量、失焦与调度资格另验。新会话分配新身份与generation；源码或SDK修订变化不可把旧异步结果写入新会话。

## 读写可见性与隔离

组件实例ID与注册类型独立。原生open_typed和结构入口携带component_type/value，正式ComponentSchemas校验器拒绝无类型数据。spawnTyped(object, {instanceId: {component_type, value}})与addTypedComponent(object, instanceId, type, value)使用既有回调安全点；字段写入保持原类型。快照版本3持久化类型绑定，增量回执types与components共同描述修改/删除。类型声明修订进入执行修订；旧快照版本不隐式迁移。此接口已接入native-session/5、显式native-run及声明原生清单的Studio项目控制；mixed默认原生模板已接通；完整原生渲染能力及Player高级功能仍待对应验收。

- 对象、组件和系统以稳定语义 ID 对外标识；不公开指针、数组下标或 ECS 句柄。
- `readField` 返回标量或按值复制的有界数据；不做 JSON stringify/parse。组件查找使用稳定 ID 索引，成本为 O(log N) 或经计数验证的期望 O(1)，字段路径成本 O(depth)，复制成本 O(returned bytes)。不能把遍历全世界藏在读取内部。
  批量读取的根指针 `''` 复用当前原生记录在准入/写入时验证的容量，避免重复遍历计费；子字段按实际选中值计费。重复项仍逐项占结果预算，写入及回滚同步恢复记录容量；独立 JS 返回值的复制成本保持不变。
  普通字段和批量项直接借用已校验记录生成独立JS值，不构造临时ComponentView，也不重复查找组件；显式视图仍有独立版本和作用域校验。
- `readView` 是不可变、带会话代际和系统调用代际的视图，不是旧版每读一次新建并深冻结的对象。字段访问验证代际；退出系统调用、销毁目标、恢复或关闭会话后访问返回 `SDK_VIEW_EXPIRED`。视图不能用于跨 Tick 持久状态，checkpoint 不保存视图。
- 写入先校验类型、范围、权限和完整 patch，再原子提交；非法 patch 不部分修改组件。调用成功后，同系统后续读取立即看到新值，后续系统看到前序系统已提交值。已获取视图读取采用组件版本检查：组件修改后旧视图过期，重新读取取得新版本。
- 批量写入先校验整批，全部通过后一次提交；错误包含操作索引、对象和组件 ID。字段数、返回字节与批量数量有明确上限及结构化超限错误，不静默截断。
- 脚本`readBatch([{object,component,pointer}])`按请求顺序返回独立值，保留重复项；`writeBatch([{object,component,pointer,value}])`按请求顺序原子写入，重复字段后项覆盖前项。最多256项，空批次仍需有效作用域。请求沿用64KiB保守计费、4096节点和32层深度限制；读取结果合计保守计费最多1MiB，超限在构造输出前返回`SDK_BATCH_RESULT_LIMIT`及失败索引/语义ID。读取成本O(请求数×log N + 路径总深度 + 返回数据量)，不遍历未请求组件。用户getter在请求复制时可执行，其自身SDK副作用遵循普通调用规则，不属于外层批次的原子回滚范围；转换期间不持有世界借用，转换后重新检查作用域。SDK批量扩展进入执行修订`native-sdk-v2-checkpoint-3-input-state-batch-1`；快照数据版本仍为3，旧执行修订快照拒绝隐式恢复。
- 生成、销毁和组件增删在当前系统完成的安全点提交，按入队顺序执行；当前遍历的成员集合不变，后续系统重新查询可见结构变化。无效结构命令在排队前拒绝；相互冲突的结构操作在整批验证中拒绝，不留下半个对象。
  结构容量按回调持有增量预约：每次只统计新计划的对象、组件与字节，
  容量判断和提交前复核读取固定大小汇总，不重新遍历已有队列。
  销毁冲突通过待提交组件的有序对象范围查找，成本 O(log Q)，
  Q 为待提交组件数；实际子树展开、组件校验和提交仍按受影响数据计费。
  已排队删除的组件在回调结束前仍可读写；成功写入同步调整其删除字节额度，
  有待删除组件时每个写入增加 O(log Q) 查找。失败计划不合并预约，失败写入
  不更新额度；提交、Tick 回滚或关闭随作用域释放。之后的写入仍可能消耗
  先前预约的容量，因此退出回调时保留 `SDK_WORLD_LIMIT` 复核。

## 系统、事件及脚本生命周期

原生会话协议native-session/5要求advance携带逐Tick inputs帧；一帧最多256动作、最多保留256动作身份。readInput返回持续值，inputEvents返回该Tick有序动作，均服从作用域失效。输入变更进入同一Tick撤销日志。快照当前版本3保存持续输入；版本2及更早快照拒绝。native-project/2必须声明动作类型映射，正式宿主在推进前拒绝未声明动作与类型/阶段错误；声明修订参与恢复兼容性判定。窗口采集和失焦释放由后续输入适配接入，空帧不隐式释放动作。

系统按源文档声明顺序执行，同 Tick 发出的事件按系统顺序和发出序号排序。事件在 Tick 尾交换队列，于下一 Tick 的事件阶段交付；同阶段递归 emit 不同步重入。随机源和系统状态由原生世界持有，可保存与重放；脚本不能获取墙钟、宿主随机、网络或文件系统。

缓存模块代码与保留可变脚本闭包必须区别对待。稳定执行修订下编译产物常驻，重复编译计数为零；不能让模块全局变量成为无法恢复的隐式状态。首版采用每 Tick 从已编译产物创建调用环境，持久玩法状态只能通过原生系统状态接口保存。编译产物实例化计数、耗时与分配单列，不能将重新编译重命名为实例化。实例化的成本若超预算，应优化环境重置与绑定，不改变重放规则。

执行异常或超时不发布该 Tick 的部分世界、事件、随机状态或结构命令。使用写集合/撤销日志回退到 Tick 起点，避免每 Tick 全世界复制。诊断绑定系统 ID、源文件、Tick、请求身份和错误码。后续重试策略显式选择，不自动重复已提交 Tick。

## 实现前必须冻结的验收案例

| 案例 | 输入与预期 |
| --- | --- |
| 写后读 | 两个系统，首个将自定义组件 n 从 0 写为 1 并立即读取，第二个读取 1；同 Tick 事件下一 Tick 才被处理 |
| 原子拒绝 | 一个有效字段加一个非法字段组成 patch；拒绝后组件版本、字段、事件和 Tick 不变 |
| 结构安全点 | 首系统遍历时生成及销毁对象；本次迭代成员不变，次系统查询得到提交后集合，排序按稳定 ID |
| 视图失效 | 修改组件、退出系统、销毁、恢复和 close 五种情形下访问旧视图，均得到 SDK_VIEW_EXPIRED |
| 重放 | 同种子及输入执行 24 Tick，分别按 1/8 Tick 请求及三个新进程运行；规范状态、随机状态和事件完全一致 |
| 隐藏状态 | 模块闭包自增不应跨 Tick 保留；原生系统状态自增应保留。checkpoint 后新进程恢复继续执行与不中断一致 |
| 原子 Tick | 后序系统异常或超时，前序写入及随机消费撤销；未发布部分结果，下一次明确重试使用同一起点 |
| 修订与重试 | 重放同请求返回相同回执，错修订/预期 Tick 拒绝；旧会话 ID 不能访问新世界 |
| 工作量 | 普通 512 对象 SDK 夹具：预热后重复编译、全项目传输、默认读取 JSON 往返、全世界复制计数均为零 |

正式验收前还须提交版本化 JSON 案例清单，填写具体输入、错误码全集、容量限额、运行命令、源/二进制哈希及报告路径，并覆盖以上各行。执行器与默认入口未实现前，readiness 保持 NOT_FROZEN，done 保持 false。SDK v2 的新语义必须在类型定义、能力发现及模板中显式声明，不能仅靠本文改变旧 SDK 行为。

原生画面消费：render:true隐含启用观察投影；平面2D的变换、形状、相机只在相关组件或成员变化时重新转换。不可变部分缓存复用，单纯玩法写入及空Tick不转换。渲染不支持时诊断并隐藏画面，禁止原生会话回退编辑器源场景。当前变化帧仍发送完整显示列表，初始化和恢复仍全量建立派生数据；不据此声明增量渲染协议或性能资格完成。实际Electron组件的按键/像素证据见ROUND-10-NATIVE-EXECUTION.md最新章节。

Scene源元数据：加载前验证Scene标识、名称、顺序、标记及实例身份。visible只影响显示；locked只约束编辑，不撤销原生脚本写权限。prefab来源指向已物化在Scene中的实例，不在播放中重复展开。源元数据参与项目修订，并用于同修订的恢复；显式 /5 已接通对象和组件启停及父子变换，较早清单仍遵循其源加载限制。定向证据见R10-NATIVE-SCENE-METADATA-v1。

原生Player：普通构建链输出player-package 2.0.0，内部编译合同按资源与场景目录选择 native-player/2、/3 或 /4；播放器进程内持有Rust NativeExecution，复用相同注册表/输入修订，初始Scene与编译组件必须一致。旧包版本1显式保留，不以空原生字段触发降级。显示由提交增量维护，无画面变化时只更新帧头；显式观察可导出checkpoint，普通播放不导出全世界。已有独立Player与Studio状态对比和恢复定向证据；完整默认入口、窗口旅程及性能资格仍按相应验收项判定。

当前原生VM固定为256MiB堆、1MiB栈、60Hz逻辑时步；Player包元数据必须匹配，不能声明较小预算却使用更大的执行限制。这是执行上限合同，不是已测稳态内存或帧率达标证明。

Studio宿主控制回执：`NativeSessionHost.advanceSummary(frames)`明确请求
`native-advance-summary/1`，保留原推进回执除`ticks`之外的字段，并增加
`committedTicks`。worker仍完整执行、校验和应用所有已提交增量；失败Tick
撤销与先前已提交Tick保持不变。控制回执与相应呈现更新一并返回，不额外
保留历史增量。原`advance`继续返回完整`ticks`，诊断消费者显式使用它。
摘要节省worker到owner的增量对象图复制；worker侧处理成本与实际变更数量
相关，呈现仍按渲染桥合同计费。该接口不改变SDK、原生会话协议或内存预算。

会话源定义缓存：打开/恢复时按规范化根路径与清单路径复用已准备定义，最多
4项/8MiB保守计费，LRU淘汰；缓存值不可变，运行世界与seed覆盖仍独立。命中
前两遍核对全部文件内容哈希及规范化目标，变更/缺失/路径失效均不能返回旧值。
检查成本O(依赖总字节)，命中不重新JSON解析或重建源定义；超预算定义不缓存。
公开项目准备接口保留独立可变返回值。定义驻留与编译缓存都计入宿主内存，
不作为生命周期预算豁免，亦不意味着P59-02性能验收已通过。

观察投影可复用源缓存中递归冻结的纯JSON组件值；浅冻结、访问器及未计费的
隐藏/符号/额外数组属性不参与复用。值边界仍逐次校验，不可变性证明以弱身份
缓存；不强引用键、无可变对象命中，随对象回收，不需要内容失效。observe
继续复制返回值，更新以新值替换旧值。组件复制与不可变复用分别计数；打开
仍需要遍历已声明组件做验证，不宣称零成本加载或降低生命周期预算。

完整回执传输：worker完成原有校验及增量应用后，完整advance/checkpoint
转发原生进程的原始JSON帧，owner立即解析为普通数据属性，不重新编码游戏值、
不引入延迟getter。内部捕获按请求显式启用，摘要/直接会话默认不捕获；以返回
对象弱引用为键，取用即删除，dispose清空。输入帧仍受原256MiB上限和请求队列
限制，owner再次校验帧大小、操作及成功包络；协议异常拒绝请求并释放所有者资源。
成本仍为O(帧字节+结果节点数)，两端解析及字符串传输不是零成本；省去跨线程
结构化克隆完整增量对象图。没有变更SDK、回执语义、失败Tick或性能验收预算。


### /7 三维只读观察

显式 `native-project/7` 的 open/restore 回执另含 `transforms3d`，按稳定对象 ID
返回 12 项列主序 3×4 世界仿射矩阵；常规 Tick 返回 `transforms3d` 变化对与
`transform3d_computations`。这沿用显式三维模型，不改变旧清单的观察形状。
Studio `objectPresentation` 在三维会话返回独立 `matrix3d` 副本，原有二维
`matrix` 仍保留；矩阵运算由 Rust 完成。打开/恢复缺少三维矩阵、非法增量或
模型不匹配拒绝；组件、对象元数据和两维矩阵在整个响应批次验证后一起发布。
静态矩阵不复制；改变/删除只触及对应语义 ID，关闭/恢复随所属观察会话释放或替换。
它是呈现消费者的派生输入，目前不等于三维绘制已接入，也不是游戏脚本可变句柄。

### 原生持久化请求队列（内部接入中）

Rust `NativeExecution` 可由可信宿主在首 Tick 前显式启用
`native-persistence-mailbox/1`，编译程序及原生进程 open/restore 也支持显式
`persistence: "native-persistence-mailbox/1"`。源项目清单现可显式选择该能力，
并经加载器传至 open/restore 和 Player 包；新模板类型及 SDK 发现已接入，
Studio 默认控制器已按打开世界的声明选择自动 I/O，显式宿主 advancePersistent
也可使用；这尚不代表完整存档资格验收。未启用时不绑定相关方法，快照与
Tick 回执不增加持久化字段，现有 SDK 行为保持原合同。
启用状态及其合同版本参与执行修订哈希；恢复按同一规则核对，不能在保留
原执行身份时去掉队列状态。
当前 Player/进程适配器要求编译程序声明与 checkpoint 的队列存在性匹配；
未声明、缺失状态或未知合同版本均拒绝。不能仅修改检查点开启能力。

类型声明中的三项方法为可选，调用前须检查已选择能力；结果包含请求、
系统、槽位、操作和判别式 outcome。SDK 发现返回每项的
`requiredCapability: "native-persistence-mailbox/1"`；未选择时状态为
`requires-capability-selection`（发现合同 native-sdk-description/2），
表示添加显式能力字段；只有实际低于 minManifest 时才返回
`requires-manifest-upgrade`。选中后 `available` 仅证明绑定选择，不证明一次实际磁盘操作或
性能验收。发现入口与组件发现共享同一套有界清单读取逻辑，
未知/null 能力声明报告 invalid-configuration。

启用后的脚本入口是 `requestSave(slot)`、`requestLoad(slot)`，返回引擎
生成的 `save:<sequence>` ID；`takePersistenceResult(id)` 仅取出当前系统
自己的已完成记录，否则返回 null。记录含 id、system、slot、operation
和 outcome；outcome 状态为 saved/loaded/missing/failed。已消费 ID 不再
复用，序列与记录随 checkpoint 保存。旧版带自定义数据参数的 requestSave
不是此接口；原生宿主将保存完整原生世界，不能混用两个合同。

槽位为 1–64 字节小写字母、数字、下划线或连字符，首位为字母/数字。
待处理与未消费结果合计最多 16 条；满额、序列达到 JS 安全整数边界或非法
槽位明确拒绝。请求 ID 只在所属世界内有意义，宿主还须绑定 session/修订；
不能把旧会话回调仅凭 ID 注入恢复后的世界。

请求及结果消费属于 Tick 事务，失败一同回滚。宿主通过
`persistence_requests()` 读取已提交请求，在 Tick 外执行 I/O；通过
`step_with_persistence_input` 将结果作为后续 Tick 的显式输入。整个输入批次
先验证，未知/重复/已完成 ID、操作不符及非法结果拒绝且不改世界；脚本执行
失败则结果注入也回滚。结果输入保留在提交回执的 `persistence_inputs` 中，
用于宿主记录重放轨迹，不能以当前磁盘内容代替历史结果重放。

原生进程 `advance.request.persistence_inputs` 是可省略的结果数组，仅应用
于本次批量的第一个 Tick；后续 Tick 不重复注入。结果批次在任何 Tick
推进前校验，沿用最多 8 Tick 的有界请求。该字段参与完整请求相等性：
最近请求的相同重试返回原回执，改变结果的同序号重试拒绝；恢复后分配新
session，旧 session 的结果即使请求 ID 相同也拒绝。此内存回执缓存不是
跨崩溃的持久幂等记录。

Studio NativeProjectSession/NativeSessionHost 的可信宿主接口可携带
`NativePersistenceDelivery {session, inputs}`。输入在入队前验证并复制，
实际执行时核对 session；恢复后的旧结果拒绝。普通推进和 summary 路径
共用原生首 Tick 注入规则。此通道不向脚本开放宿主结果伪造，也尚未替代
宿主磁盘恢复协议；默认控制器通过下述自动入口消费替换回执。

可信宿主现可显式选择 `advance.request.persistence_boundary: "yield/1"`。
仅启用邮箱的世界接受该策略；回执可带 native-persistence-yield/1，给出
pending 请求与 remaining_frames。新请求只在 Tick 提交后让出批次；未齐
结果可让出零 Tick，此时 supplied outcomes 也未提交。调用方必须保留未执行
输入，不以原请求长度推断实际 Tick 数；恢复换世界时应明确取消旧输入。
默认不选择仍是原完整批次。该扩展已接入 Studio 显式宿主接口及回执校验，
默认控制器只对明确启用邮箱的会话选择自动派发/续推；原始调用者仍保持
原有批次语义。

可信宿主另有版本化 `advancePersistent`，单次队列操作完成批次边界、存储及
续推。native-persistent-advance/1 的初末身份可不同；提交帧数独立于最终
Tick，加载后的旧剩余帧及已排队旧 session 调用明确取消。保存 `/2` 投影已知
结果，加载时取消文件 pending；失败结果输入不会凭 I/O 完成直接改权威状态。
默认控制器已接入替换语义：递增 generation、保留暂停状态、取消旧世界
未来输入，并在恢复 Tick 同步有物理绑定的标量动作及当前接受的即时物理
输入。显式未来 Tick 的自动化/replay 事件不作为当前物理状态带入新世界。
runtime.read_trace 提供本次持久化回执与输入取消/同步记录；存储固定在项目
`.aigame/local/player-saves`，游戏只提供槽位，不能选择宿主路径。

请求追加及结果查找/消费成本 O(Q)，Q≤16；结果批次校验 O(Q×R)，R≤16。
每个发生请求队列修改的 Tick 首次写入保存一份有界旧记录供回滚，提交后
输出当前记录；未改变请求队列的 Tick 不复制/输出队列快照。完整导出和恢复
校验仅在显式 checkpoint 路径执行。尚未完成成本计数及性能资格。

脚本回调不会直接读写磁盘。Player Worker 已提供显式宿主派发入口，并在
下一 Tick 输入保存/失败结果；Player 窗口控制器已自动派发，加载时取消
旧排队输入并重采当前映射的标量输入，保留暂停并重置墙钟前沿。
该接线已有控制器/Worker/磁盘测试，以及中立编译包在两个真实 Player 窗口
进程之间保存恢复的证据；Studio 默认控制器接线见本节前文，普通导出项目
已有跨进程状态/静态资源恢复定向证据，完整 OS 输入和场景旅程仍待验收。
无场景目录的邮箱世界使用 `native-player-save/2`，有目录则使用 `/3`；
保存时把已知结果写入存档，加载时取消其余 pending
请求；成功加载结束调用世界，加载与旧请求取消回执返回宿主。该持久恢复
策略区别于原始 checkpoint 恢复。最近 16 条 session/请求回执缓存只提供
进程内重试复用，提交/关闭竞态查询、跨崩溃幂等及持久轨迹仍未实现。
不能直接重放原始 checkpoint 内待处理的保存请求，否则可能重复外部副作用。

### 原生宿主组件观察 v1

`native-session/6` 新增显式 `observe_components` 命令，request 的 version
必须为 `native-component-observation/1`，携带 session、revision、expected_tick
及 components（object/component 实例 ID）。这是宿主协议，不是 guest SDK 方法。
结果包含相同身份、已提交 Tick 和按请求顺序排列的 key/objectExists/component；
缺失组件返回 null，存在但禁用的组件仍可读并返回 enabled:false。

最多 256 个键，重复键保留并重复计费；所选记录沿用存储层保守字节计费，
合计最多 1 MiB（不是最终 JSON 信封的字节数）。先检查全部 ID 与预算，再
复制所选记录；成本 O(K log N + 所选值大小)，不枚举世界或生成 checkpoint。
返回值独立于存储，活动事务不可观察；失败 Tick 回滚后可读取此前提交状态。
未知字段、版本、无效 ID、过期身份/Tick 或超限请求拒绝且不改变世界、推进
序号及最近推进重试回执。

`NativeProjectSession.observeNative(keys, expected?)` 与 Worker 宿主同名方法
已接入现有串行队列。未指定 expected 时读取轮到该请求时的已提交状态，
包括排在前面的推进或恢复；指定 `{session, revision, tick}` 时必须完全
匹配，否则返回 `NATIVE_OBSERVATION_CONFLICT`，不能读到另一个世界。
参数入队前复制，回执逐字段和预算校验后才返回，并附加宿主 failed 状态。
关闭拒绝未完成的查询；畸形回执使运输通道终止。结果不安装为 Node 镜像。

这是显式异步宿主 API，每次调用有一个原生请求和所选数据传输成本；原有
同步 observe 和默认 Studio 路线仍保留既有镜像与完整校验。替换默认路线
前还须接入渲染对象观察并验证完整语义；不能以关闭镜像或删除校验来取得
内存门禁通过。

### 原生宿主对象观察 v1

`observe_objects` 使用显式 `native-object-observation/1` 请求，携带 session、
revision、expected_tick 和最多 256 个对象 ID；保留请求顺序及重复 ID。
回复包含 object_state_model、transform3d_model 与对象存在性，以及可用时的
metadata、二维 matrix 和三维 matrix3d。平面旧模型中的已有对象可存在但
presentation 为 null；缺失对象明确 exists:false，不冒充零矩阵。

对象名、父 ID、标志和版本沿用原生对象合同的固定上限，矩阵分别为 6/12
个有限数值。查询仅查对象索引及缓存矩阵，成本 O(K log N)，不遍历层级、
重算变换、复制组件或生成 checkpoint。正在提交的事务不可观察；失败 Tick
回滚后读取此前提交状态。结果由调用方独立持有，不暴露可变内部引用。

直接会话和 Worker 的 `observeObjectsNative(ids, expected?)` 复用有界串行
队列和组件观察相同的守卫语义，回复验证后附加 failed 状态；畸形回复终止
运输通道。现有 objectPresentation 与默认渲染路线保留。此接口补齐元数据
和矩阵观察，不代表已完成渲染组件筛选、增量消费或默认镜像替换。

### 原生展示组件增量策略 v1

`native-session/6` 的 open/restore 可显式设置
`component_observation: "presentation-components/1"`。缺省或显式
`all-components/1` 保持原有完整组件增量。选择属于宿主会话，不能经 Tick
请求修改，也不进入游戏权威状态或检查点；restore 分配新身份并重新选择。
部分模式的 open/restore 和 advance 回执均包含 component_observation 标记，
完整模式沿用旧回执形状。当前完整镜像消费者拒绝未请求的部分模式回执。

展示集合包含 core:transform、core:transform2d、core:transform3d 及所有
render: 类型。保留未知 render: 类型以暴露缺失适配器。提交仍执行全部
组件、结构、变换及空间验证和原子回滚；利用原有 Tick undo 中的旧类型与
当前类型选取变化键，再复制输出值，不先复制全部值然后过滤。选入成本为
O(K log N + 所选输出值大小)，K 为触及组件数。事务回滚所需副本不因此取消。

从选中类型改为非选中类型发送展示删除，从非选中改为选中发送当前值；
销毁按 Tick 前的成员关系决定删除记录。全部对象成员、元数据、矩阵、
状态增量仍传递。此策略仅减少组件观察值；不声称消除全部观察成本。
检查点和有界 observe_components 始终保留完整权威组件状态。

原生端筛选已有 `R10-NATIVE-SELECTED-DELTA-v1.json` 定向证据；默认 Studio
尚未选择该模式。后续须接入仅含展示组件的经过校验的投影、按需原生查询、
恢复/持久化及默认入口验证，再测生命周期预算。不得直接把部分增量交给
假定全部组件持续更新的镜像消费者。

### 默认 Studio 展示消费者接入

默认 Studio 预览现已显式选择 presentation-components/1；上节“尚未选择”
记录的是原生策略先行落地时的状态。NativeProjectSession/NativeSessionHost
新增可选 componentObservation，未选择的显式调用方保持完整模式。
所选模式在 open 前复制，在 open/advance/restore 回执中逐次核对；不匹配
即拒绝并关闭通道。源码定义缓存及 Worker 复用键包含模式，稳定修订无需
重新编码同一模式的 open 请求。

展示投影在冷启动/恢复时先验证全部对象与组件，包括非展示行、重复键、
单值/全世界预算，仅创建展示组件记录，且不复制非展示值。普通 Tick 只消费原生
所选增量；意外出现自定义类型会使整批拒绝，旧已提交投影不部分改变。
对象元数据与二维/三维矩阵仍保留，不能把本改动称为移除全部 Node 镜像。

所选会话的同步 observe 仅允许空选择取得本地提交身份；组件值使用
observeNative。默认 runtime.read_trace 的非空选择走有界原生查询，并保留
原 observation 外形；空选择仍读取本地身份，以免慢 Tick 阻塞状态轮询及
停止诊断。检查点继续完整，存档/恢复不删除自定义状态。查询值不再常驻于
展示镜像，按请求复制并沿用独立所有权、最多 256 键及 1MiB charge 边界。

接入正确性与工作量见 R10-NATIVE-PRESENTATION-CONSUMER-v1.json。
生命周期 v6 保留 v5 的规模、窗口与预算，改测实际默认消费者策略；v5
失败记录保留。未完成实测前不能宣称内存资格通过。

内部 prepared-definition 入口对已验证的完全冻结组件数据按根对象身份以
WeakMap 缓存容量计费结果。公开容量验证、投影构造及恢复不使用此缓存，
即使收到同一冻结对象也完整检查。
同修订定义重开可用 O(1) 容量查询，仍校验每行语义 ID、重复键、所有者、
类型、标志及累计世界预算；首次遇到的新对象完整遍历。缓存仅接受无访问器、
隐藏引用或符号字段的普通冻结数据图，不保留项目强引用。可变值及内部转移
恢复值继续完整检查，调用者 getter 行为不变。该工作量改进不代表生命周期
内存门禁通过，证据按 R10-NATIVE-IMMUTABLE-CHARGE-v1 记录。


### 空闲编译 Worker 生命周期

宿主最多缓存一个已完整释放会话的编译 Worker，空闲 30 秒后自动终止。
再次租用会取消空闲计时；活动会话不受此期限影响。快速重开复用缓存，
过期后重开重新加载并校验源修订。计时器不维持 CLI 存活，终止任务计入
pool residency 并由 shutdown 等待。原生子进程仍在 close 时退出；
这项政策不对游戏暴露线程句柄，不改变 Tick 或存档语义。


单项组件写入的内部成本：普通 `writeField` 直接暂存一个独立 Record，
不创建单元素 Vec，也不创建候选值/操作序号两棵分组映射；单项
`writeBatch` 共用此路径。多项请求保留原分组、重复键顺序和批量原子性。
权限、输入与完整候选值预算、Schema、版本耗尽和世界容量全部在提交前
验证；回滚保留首次原值。该改进不改变 SDK 返回身份、错误或可见性合同。

普通字段访问的 JSON Pointer 遍历在没有 `~` 转义时借用输入 token，避免
参考解码器逐段构造临时字符串；带转义路径继续委托锁定版本的 serde_json。
数组前导零、空字段、Unicode、缺失路径等选择语义不变。readField、视图、
批量读取、单项与批量字段写入共用该内部策略；权限、路径长度、过期视图
及事务验证仍在原调用点执行。不缓存可变字段引用，不向脚本暴露内部句柄。
此优化不省去脚本参数转换、独立返回值或写入暂存成本，也不代表整体零
分配。定向计数和差分证据见 `P59-02-ACCEPTANCE-MAP.md`。
