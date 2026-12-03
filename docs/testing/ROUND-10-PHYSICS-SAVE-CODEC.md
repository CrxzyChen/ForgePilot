# 完整物理存档：外部容器准入

2026-09-28。ED-07/ED-08 开发增量；不是完整物理存档交付。
冻结合同：[R10-PHYSICS-SAVE-CODEC-v1.json](R10-PHYSICS-SAVE-CODEC-v1.json)。

当前物理层合同已升级为下述 v2。后文保留各阶段记录；其中“外部恢复关闭”
是相应阶段的状态。当前物理及宿主候选恢复、进程传输与主机文件封装已接通；核心/进程保存邮箱已接通，Studio 会话/Worker 与嵌入 Player 编排已接通，真实窗口和完整交付资格仍待完成。

## 当前增量：导航状态接入完整物理存档

导航已经接入 [AIGEXEC2 保存与恢复](ROUND-10-NAVIGATION-SAVE.md)，普通
3D/mixed 项目已有 Studio/Worker 12 组续跑证据；导航Player旧报告因零案例
误报PASS已撤回，当前run-l9v4l0ix六组及独立复核已证明声明场景的完整状态
跨宿主一致，详见链接中的当前修订证据。共享宿主 251 通过、6 项既有忽略；Player 25
通过、1 项既有忽略。后文“导航存档未支持”为相应历史阶段边界；当前
SDK 邮箱完整矩阵、实际窗口与性能/发布资格仍未完成。

## 普通动态物理预制体跨宿主保存续跑

冻结合同：[Studio/Worker 预制体保存](R10-PHYSICS-PREFAB-HOST-SAVE-v1.json)、
[Player 新进程预制体保存](R10-PHYSICS-PREFAB-PLAYER-SAVE-v1.json)。
普通 2D/3D 项目显式选择物理预制体目录和保存邮箱，脚本每三 Tick 执行
出生、冲量、销毁；出生包含普通子对象和稳定 ID 映射，子对象字段可写，
循环复用同一实例 ID。通过普通项目编译器生成 Player 数据，无专用引擎分支。

- Studio 直连与 Worker 共 12 个组合，在 Tick 1/2/3 保存后关闭写入会话，
  新会话恢复并继续 9 Tick。每 Tick 完整检查点和组件观察与未中断参考一致。
  证据：`artifacts/r10-physics-studio-save-v1/run-NwvVNR/result.json`。
- Player 六个组合各启动独立 writer/reader 测试进程，writer 退出后 reader
  才启动。逐 Tick 完整检查点哈希、组件缓存、显示数据一致，最终完整字节
  与同一源项目的 Studio 直连和 Worker 参考完全一致。PID、退出码、存档、
  逐 Tick 轨迹、源码和测试二进制哈希已归档：
  当前有效证据：`artifacts/r10-physics-definition-player-v1/run-yz23jl95/result.json`，
  六组完整运行并附带定义篡改拒绝。原 `run-mgj26_mm`（以及run-dgnidu8b）
  cases为空却误报PASS，已撤回其通过结论，保留原文件供追溯。
- 扩展进程轨迹后的既有 Player 保存回归：
  `artifacts/r10-physics-player-save-v1/run-y_qfs7ra/result.json`，25 通过、
  0 失败、1 项既有导出包 actor 忽略，不计为通过。

此前定向 TypeScript 检查的动画模块四处错误由遗漏项目启用的 `allowJs`
导致；使用 `--allowJs --strict --target ES2024 --moduleResolution bundler`
等项目兼容选项检查本次 runner 和物理保存入口已通过，无需修改动画实现。
这不是全仓类型检查通过声明，也不回写旧失败日志。

以上覆盖动态物理对象的手动保存、生命周期与三条执行路径一致性；未证明
动态对象 SDK 邮箱全矩阵、真实窗口、渲染图像、导航存档或性能/发布资格。
R10 仍 1/15，继续保留原复合验收要求。

## 嵌入 Player 物理保存与独立测试进程续跑

冻结合同：[R10-PHYSICS-PLAYER-SAVE-v1.json](R10-PHYSICS-PLAYER-SAVE-v1.json)、
[R10-PHYSICS-PLAYER-PROCESS-v1.json](R10-PHYSICS-PLAYER-PROCESS-v1.json)。
Player 选择 `native-player-save/4` 保存完整物理传输、来源修订、场景 ID 与
可空目录场景键。复用现有原子文件与 4 MiB 限额；非物理 `/1`–`/3` 保持支持。
保存使用核心的完成回执投影，读档在源/目录/场景校验和完整状态准入后取消
未完成请求。新执行器、元数据、变换和显示缓存构建完毕才替换现场。
源对象列表与新增/删除对象的显示元数据均取自已准入执行器。

证据：`artifacts/r10-physics-player-save-v1/run-u2it_hsa/result.json`，
**25 项通过、零失败、1 项既有忽略**。忽略项为需要导出包的
`player_scenes_exported_package_actor`，不是通过证据。

- 两维显式保存、SDK 缺失读档→保存→恢复成功回执、重复请求返回缓存回执
  且不重写文件，通过。恢复后组件/变换和显示数据匹配，继续 32 Tick 后
  完整物理检查点一致；源变更、坏求解器及失败会话保持现场和旧档。
- 目录内物理场景保存后，可从入口场景恢复正确的目录场景键、求解器状态
  和显示数据；既有非物理保存与场景回归通过。
- 两维分别使用独立 writer/reader 测试进程；writer 保存 Tick 60、记录连续
  Tick 92 参考后退出，reader 从文件恢复并继续 32 Tick。完整字节、组件
  缓存和显示数据相同。子进程 PID、退出码、保存文件和参考数据分别归档于
  证据目录 `2d/`、`3d/`，不把同一进程内重开执行器称为新进程恢复。

补充回归：`artifacts/r10-native-player-worker-save-v1/run-orklhrtl/result.json`
为 Worker 10 项通过、1 项既有导出/GPU actor 忽略，含既有非物理跨进程回归。
`artifacts/r10-player-save-io-faults-v3/run-HGFLAB/result.json` 为当前文件故障
矩阵及保存/Worker 回归通过。此前证据脚本的旧数量断言导致报告失败，已按
实际新增测试和明确忽略项更新；没有删除或计入忽略项。

此处证明嵌入 Player 和独立测试进程。未运行新 Player 窗口、OS 输入、GPU
画面对照或安装/发布验收，物理动态预制体的完整跨端矩阵及性能资格仍须后续
整合。R10 保持 1/15。

## Studio 普通项目会话与 Worker 保存流程

冻结合同：[R10-PHYSICS-STUDIO-SAVE-v1.json](R10-PHYSICS-STUDIO-SAVE-v1.json)。
普通 `/6` 2D、`/7` 3D loader 允许显式选择物理与保存邮箱。
`NativeProjectSession` 的手动保存/读档与 SDK 邮箱分流到完整物理传输，
使用既有原子 store 的 dataVersion 3 和 `native-physics-persistent-save/1`
封装，核对项目修订、场景及完整求解器；非物理格式 `/1`、`/2` 保持原规则。
显式保存精确恢复，SDK 读档选择取消旧待处理请求；场景替换同步物理选择。

进程 `restore_physics` 的 `include_projection` 只在冷恢复按需返回引擎已验证
候选的组件检查点。Studio 由它重建观察/渲染派生状态，再安装引擎返回的
物体元数据与两维变换缓存，不由 JS 解码、改写或重建求解器数据。
普通 Tick 不增加该全量传输；损坏物理数据在替换现场前拒绝。

证据：`artifacts/r10-physics-studio-save-v1/run-mjspGE/result.json`。
新建普通 2D/3D 项目分别通过：SDK 缺失读档→保存→恢复成功回执，手动保存、
现场替换、保存进程关闭后新进程恢复；观察变换在恢复后立即一致，后续回执
及完整保存封装与连续运行一致。Studio Worker（NativeSessionHost）路径也
验证 SDK 读档、回执不再分发、手动保存与观察恢复。源改动、不同场景、坏
文件及坏求解器传输被拒绝，保留现场与原文件。

相关回归：
- `artifacts/r10-native-persistent-save-v1/run-iXNp5V`：非物理显式保存通过。
- `artifacts/r10-native-studio-sdk-save-v1/run-lboKAp`：非物理 Worker 邮箱通过。
- `artifacts/r10-physics-execution-checkpoint-v1/run-RVsWH1/result.json`：宿主
  248 项通过、零失败、6 项既有忽略。
- `artifacts/r10-physics-process-save-v1/run-Oym114/result.json`：无观察恢复的
  物理进程与原子保存回归通过；新 Studio 证据目录 `adapter-tests.log` 中
  进程适配器 7 项通过，零失败/忽略。
- 改动 TS 文件 lint 通过。ES2024 定向类型检查未全绿：
  `animation-root-motion-resources.ts` 和 `animation-script-resources.ts`
  四处 unknown 类型错误，见新 Studio 证据目录 `typecheck.log`。未把运行
  回归或未报改动文件错误表述为完整类型检查通过。

当前完成 Studio 会话及 Worker 编排。没有运行真实 Electron 交互/截图，
嵌入 Player 保存编排和性能资格仍待接入/验证，R10 继续 1/15。

## 物理检查点与保存邮箱状态

冻结合同：[R10-PHYSICS-MAILBOX-v1.json](R10-PHYSICS-MAILBOX-v1.json)。
Rust 源程序可同时选择物理和邮箱 `/1` 或 `/2`；完整物理检查点保存邮箱
版本、序号、待处理请求与已完成结果。恢复要求与当前源的邮箱存在性及
版本一致，并复用请求所有者、操作类型、序号、容量与回执校验。旧 JSON
部分检查点仍拒绝物理；导航完整恢复仍未开放。

`checkpoint_physics` 可携带 `persistence_inputs`，经整批验证后只投影到
导出的独立快照，不修改现场邮箱或求解器。未知、重复、错误操作及已完成
请求的回执拒绝且快照不变。保存文件可包含本次成功回执，避免恢复后再次
执行同一保存请求；实际现场仍由宿主后续输入确认文件写入结果。

`restore_physics` 可显式选择 `cancel_pending_persistence`。该策略只在完整
候选准入成功之后执行：保留已有完成回执，把未完成请求设为
`NATIVE_SAVE_RESTORE_CANCELLED`，不重放旧现场尚未完成的 IO 或场景切换。
默认关闭该策略，继续支持精确状态重放。请求序号不回退，结果只能消费一次。

证据：
- `artifacts/r10-physics-execution-checkpoint-v1/run-Z8Yn5n/result.json`：完整
  宿主 **248 项通过、零失败、6 项既有忽略**。两维、两种邮箱版本的精确
  恢复、投影、取消和一次性消费通过；与显式回执输入的参考执行续跑一致。
- `artifacts/r10-physics-mailbox-process-v1/run-o0nqsgyc/result.json`：真实进程
  四种组合通过，保存进程退出后恢复；拒绝的投影及恢复保留现场，继续至
  Tick 34 后完整封装与参考进程一致；`/2` 还验证旧场景请求被取消。
- 同目录 `adapter-tests.log`：进程适配器 7 项通过，零失败/忽略。
- `artifacts/r10-physics-process-save-v1/run-Tqh2b7/result.json`：已有无邮箱
  原子保存与两维各三次新进程恢复回归通过。

此处完成核心与进程邮箱能力。Studio 项目 loader 仍禁止物理/邮箱组合，
NativeProjectSession、嵌入 Player 的保存编排及界面入口尚须接入完整物理
格式；不能由本次 Rust 准入推断普通游戏项目已可端到端保存。R10 保持 1/15。

## 进程保存与真实新进程恢复

冻结合同：[R10-PHYSICS-PROCESS-SAVE-v1.json](R10-PHYSICS-PROCESS-SAVE-v1.json)。
`native-session/6` 新增 `checkpoint_physics` 与 `restore_physics`，独立于旧 JSON
检查点命令。`native-physics-transfer/1` 使用规范 Base64 携带 AIGEXEC1；编码
上限 128 MiB，超限在解码前拒绝。普通 advance 不调用检查点导出。
恢复要求空连接，或精确匹配当前会话/修订；完整候选验证成功后才安装新
会话 ID，从保存 Tick 继续并重置传输请求序号，失败保留原会话。

主机侧 `NativePhysicsSaveStore` 包装既有 `PlayerSaveStore`，保存项目修订、
场景身份及不经 JS 数字解析的检查点传输。沿用临时文件、fsync、原子 rename、
稳定槽位 ID、游戏隔离、完整性校验和 **4 MiB 槽位上限**，不向脚本或进程
命令提供文件路径。超过该交付预算明确拒绝，不截断状态。读文件只验证
封装与身份，必须继续调用引擎恢复执行物理和源权限准入。

证据：
- `artifacts/r10-physics-process-save-v1/run-kaUGwA/result.json`：2D/3D 各三个
  新进程恢复。保存进程真实退出后读取 Tick 60 的接触世界，继续 32 Tick，
  回执及完整最终检查点字节与独立连续进程一致；记录 PID、会话、文件及
  二进制/源码哈希。过期身份、不同源代码、错误版本/Base64 和损坏检查点
  拒绝且现场不变；合法替换生成新会话；超限写入保留原文件。
- 同目录 `adapter-regression.json`：进程适配器 7 项通过，零失败/忽略。
- `artifacts/r10-save-io-faults-v1/run-NFgU9B/result.json`：复用保存底座的
  部分写入、刷新、关闭、重命名及清理失败矩阵通过。
- `artifacts/r10-physics-execution-checkpoint-v1/run-o21wuE/result.json`：完整
  宿主 246 项通过、零失败、6 项既有忽略。新增 TS 文件定向类型/lint 检查通过。

以上为 debug 进程与共享保存底座证据。Studio/Player 保存邮箱、界面入口、
安装交付和性能资格尚未完成；导航状态仍不在此恢复范围，R10 保持 1/15。

## 宿主外部封装与源校验候选恢复

冻结合同：[R10-PHYSICS-HOST-EXTERNAL-v1.json](R10-PHYSICS-HOST-EXTERNAL-v1.json)。
`NativePhysicsCheckpoint::encode_untrusted` 导出完整组件、脚本、驱动元数据和
AIGPHYS2 求解器数据；`UntrustedNativePhysicsCheckpoint::read` 读取 AIGEXEC1
封装。48 字节头包含分段长度及带域分隔的 SHA256；元数据上限 256 MiB，
求解器段上限 32 MiB + 45 字节。超限在载荷分配前拒绝；读取最多声明长度
加一字节，拒绝截断、尾随数据和校验和不符。元数据须满足规范 JSON 往返，
重复字段、未知字段及反序列化归一化不能被悄悄接受。

`NativeProgram::restore_untrusted_physics` 以当前源重新打开执行器，检查输入
声明，再经过完整外部物理状态准入与后端规范往返，复用执行修订、源模型、
驱动绑定、出生权限、预制体配置/ID、Tick 及组件姿态校验后返回独立候选。
调用方持有的现场不被替换；校验和只证明完整性，不构成来源真实性证明。
此入口仍拒绝导航和保存邮箱，已有 JSON 保存门禁保持原有适用边界。

真实字节往返暴露默认 JSON 浮点读取将 `1.9938688278198242` 变为相邻值
`1.993868827819824`，已在宿主依赖显式启用 `float_roundtrip`，并覆盖极值、
负零及该失败值的按位相等。失败日志：
`artifacts/r10-physics-host-external-v1/before-float-roundtrip.log`。

完整宿主回归：`artifacts/r10-physics-execution-checkpoint-v1/run-68OxZS/result.json`，
**246 项通过、零失败、6 项既有忽略**。2D/3D 普通预制体在九个提交边界导出、
读取、恢复，每次继续三个 Tick，与独立连续执行的回执、组件状态和完整封装
字节一致。有效重算摘要后篡改源修订、Tick、绑定、出生标记或组件姿态仍被
拒绝；无限读取器验证超限头与尾随哨兵的读取边界，原现场保持不变。

尚未接入进程协议、Studio/Player 保存邮箱、原子文件保存或真实新进程恢复。
冷恢复当前复用既有检查点校验链，相关时延/内存资格未测量；不把本次单元
回归当作磁盘交付或性能验收。R10 仍为 1/15。

## 预制体物理对象 ID 映射

冻结合同：[R10-PHYSICS-PREFAB-IDENTITY-v1.json](R10-PHYSICS-PREFAB-IDENTITY-v1.json)。
编译目录保留源预制体 root，恢复的冷路径索引同时记录根对象或非根对象的
哈希后缀。出生体必须同时匹配组件名、物理定义和普通创建路径可生成的 ID。
根对象允许合法实例 ID；非根对象要求 `实例 ID/SHA256(模板对象 ID)`，并
校验实例前缀。源系统的命名空间与初始对象删除权限校验继续适用。

不要求根对象仍存活：独立物理对象可在创建后合法删除。相同定义若也由根
模板提供，则合法根实例仍可匹配，不把形状相同当成唯一来源证明。
此检查只发生在恢复时，不增加普通 Tick 的计算。

`artifacts/r10-physics-execution-checkpoint-v1/run-OecL6o/result.json`：
完整宿主回归 **243 项通过、零失败、6 项既有忽略**。新增两维检查覆盖任意
非根 ID、错误哈希、空实例名、错误命名空间拒绝，以及合法嵌套实例和根已
不存在时的接受。既有普通预制体生命周期恢复仍通过。

这是来源准入增量，不证明历史执行真实性；宿主外部封装、磁盘原子保存与
新进程续跑尚未交付，R10 仍为 1/15。

## 物理定义的源身份

冻结合同：[R10-PHYSICS-DEFINITION-IDENTITY-v1.json](R10-PHYSICS-DEFINITION-IDENTITY-v1.json)。
物理核心提供冷路径的世界/刚体定义指纹。世界指纹包含维度、容量、重力与
积分策略；刚体指纹包含运动类型、阻尼、重力比例、形状、材质、碰撞/传感器
策略、碰撞体质量定义、接触外扩和局部碰撞体姿态。语义 ID、后端句柄、
世界姿态、速度、接触与求解缓存均不参与。

执行恢复先比较世界定义；未重建的初始刚体须与源刚体定义一致，出生体须
匹配源物理预制体的组件名及完整定义指纹，不再仅匹配运动类型。源目录每次
冷恢复建立一次索引；为取得模板定义，在临时单体世界按现有 BodyInit 路径
编译模板，候选世界本身保持完整状态，不通过模板重建求解器。
当前脚本 SDK 不开放这些定义字段的运行时编辑；未来新增配置编辑能力时
必须版本化调整该恢复合同，不能把合法新能力当成损坏存档。

`artifacts/r10-physics-external-restore-v2/run-zCwcKC/result.json`：**84 项物理
测试通过**。两维定义在 64 Tick 运动及不同语义 ID 下稳定；改变形状、密度、
摩擦、恢复系数、传感器、分组、阻尼、重力比例、局部偏移或质量则改变指纹。
`artifacts/r10-physics-execution-checkpoint-v1/run-OFInJO/result.json`：宿主
**242 项通过、零失败、6 项既有忽略**；拒绝改写世界重力、初始配置及与模板
不符的出生体形状，既有合法出生/销毁/复用恢复通过。忽略项不是通过证据。

此增量核对物理定义，不证明预制体实例 ID 映射或历史真实性；宿主外部封装、
完整来源准入及磁盘/新进程恢复继续推进。

## 运行时出生标记的源权限

冻结合同：[R10-PHYSICS-RESTORE-AUTHORITY-v1.json](R10-PHYSICS-RESTORE-AUTHORITY-v1.json)。
执行级候选现在重新校验出生标记：body ID 必须等于所绑定的 object ID，
命名空间必须由当前源系统声明；源物理预制体目录须提供同组件名、同运动
类型的绑定。若该 ID 属于初始源物理体，至少一个源系统还须明确持有原
组件绑定的写权限（现有销毁 API 使用此权限），不能仅凭命名空间将只读
初始体变成可控制的出生体。允许原授权体删除后合法重建同 ID。

规则在候选建立后、安装组件引擎归属前运行；命名空间、模板键和可删除键
按源建立一次索引，再逐出生体查询，避免每个体重复扫描所有目录与系统。
检查输入来自当前源及已恢复的绑定，不读取存档权限列表。

`artifacts/r10-physics-execution-checkpoint-v1/run-sxAbpf/result.json`：宿主
全套 **241 项通过、零失败、6 项既有忽略**。两维负例覆盖只读初始体伪造
出生标记、错误命名空间、未声明组件和缺失物理预制体选择；两维普通项目
显式删除初始体并同 ID 重建后恢复，连续 16 Tick 回执/状态与原会话一致。
既有预制体出生/销毁/复用、通用 Transform 权限和组件/求解器一致性回归
同时通过。六项既有 TypeScript 夹具忽略不计入验收通过。

这只是外部宿主恢复的权限前置条件，不证明预制体几何/实例映射来源或
执行历史。宿主外部封装与完整来源准入仍未接通；内存检查点保持不透明，
磁盘/新进程恢复仍未交付。

## v2 外部物理世界候选

冻结合同：[R10-PHYSICS-EXTERNAL-RESTORE-v2.json](R10-PHYSICS-EXTERNAL-RESTORE-v2.json)。
新增 `World::restore_untrusted`：读取仍只建立有界未信任容器，恢复调用再执行
全部已实现的存储、数值、质量、姿态、岛、图、缓存、宽相位与状态策略检查，
之后才在新世界中反序列化。新世界重编码必须与原始载荷逐字节一致，否则
报 `PHYSICS_SAVE_NONCANONICAL`，不接受静默字段丢弃、补默认值或规范化。
没有清空求解器缓存、重建姿态世界或执行历史回放。

容器 magic 为 `AIGPHYS2`，摘要域为
`native-physics-save/2;rapier/0.36.0;engine-policy/1`，保持原大小/深度/节点预算。
v1 仅用于开发准入，未开放外部恢复，现明确拒绝；未来不兼容策略需更新此域。
这保证格式和策略一致性，不认证存档的历史来源，也不授予项目脚本权限。

`artifacts/r10-physics-external-restore-v2/run-imparN/result.json`：**82 项物理
测试通过，零失败、零忽略**。两维各 64 Tick，在初始、接触演化、删除与重插
状态恢复外部字节，下一 Tick 事件、刚体读值及完整检查点精确一致；原世界
在候选构造期间不变。正确旧域摘要的 v1、错误维度、非法状态及仅重排字段的
非规范载荷拒绝。共享宿主回归
`artifacts/r10-physics-execution-checkpoint-v1/run-2gcmCE/result.json`：
**239 项通过、零失败、6 项既有忽略**，未计作外部文件交付资格。

宿主外部封装、源权限绑定、原子磁盘保存/替换和新进程继续运行尚未接通；
`try_checkpoint` 仍拒绝物理磁盘保存。R10 复合验收分子不变。

## 普通项目入口与预制体恢复

冻结合同：[R10-PHYSICS-PROGRAM-RESTORE-v1.json](R10-PHYSICS-PROGRAM-RESTORE-v1.json)。
`NativeProgram::restore_physics_checkpoint` 校验源输入声明，并通过普通
`open` 路径重新编译当前源，再恢复不透明的执行检查点。外部 JSON restore
入口仍未开放完整物理恢复。

真实预制体回归发现此前源实例键/保留类型规则漏掉运行时物理 Transform
的实例归属，恢复会报 `SDK_ENGINE_WRITE_DENIED`；失败记录为
`artifacts/r10-physics-program-restore-v1/before-fix.json` 及同目录日志。
现在先用源身份校验并恢复物理驱动，再将其完整已验证绑定加入引擎归属；
未从存档读取权限列表，也没有把全部 Transform 类型设为引擎所有。
这些绑定来自引擎签发的不透明检查点，不能将该路径直接用于任意外部数据。

`artifacts/r10-physics-execution-checkpoint-v1/run-vXklKm/result.json`：
宿主全套 **239 项通过、零失败、6 项既有忽略**。2D/3D 各 9 个提交边界
覆盖出生/运动/销毁/ID 复用，恢复后接续 3 Tick 与从源连续运行的参照一致；
命名空间可控制出生体，初始体不会获得同样权限，物理 Transform 禁止直接
写而普通子节点 Transform 可编辑。删除初始体后恢复并运行 16 Tick 也一致。
改变预制体目录拒绝恢复，原会话保持不变。证据哈希扩展为 crates 全部文件，
包括编译使用的 JS 与 JSON 夹具；之前报告仍只代表其原有哈希覆盖范围。
六项忽略仍为既有 root/layer/machine TypeScript 夹具项，不计通过。

## 执行级内存恢复

冻结合同：[R10-PHYSICS-EXECUTION-CHECKPOINT-v1.json](R10-PHYSICS-EXECUTION-CHECKPOINT-v1.json)。
`capture_physics_checkpoint` / `restore_physics_checkpoint` 已连接完整驱动
检查点与组件、脚本状态、随机数和事件恢复；产物为不可反序列化的不透明
内存对象。恢复必须使用新打开、完整执行修订一致的物理源会话；失败、取消、
已运行的候选及尚未支持的导航/持久化邮箱均拒绝。

组件候选共享源会话的只读 validator，重新执行 schema、对象图和空间索引
检查；引擎写入键由源实例键、保留类型及上方已验证物理绑定推导，脚本权限
仍来自源系统声明。
物理 Tick 必须与组件 Tick 相同；候选在引擎写入范围内比较全部求解器姿态与
已保存组件，回滚检查事务后，全部一致才返回候选。活动原会话不被传入或修改。
恢复器单独允许 `engine:physics` 的 `core:physics-contact` 事件，不将该系统
加入脚本状态授权，也不允许其他引擎事件源。

普通 JSON/磁盘 `try_checkpoint` 仍返回 `SDK_PHYSICS_SAVE_UNAVAILABLE`。
本增量不是外部字节准入、原子文件写入或新进程恢复，不计 R10 复合验收完成。

`node scripts/check-r10-physics-execution-checkpoint.ts`：宿主全套 **237 项通过、
零失败、6 项既有忽略**。证据：
`artifacts/r10-physics-execution-checkpoint-v1/run-aDgvzm/result.json`。
新增两维真实碰撞后的检查点继续运行 32 Tick，逐 Tick 回执和组件/脚本检查点
一致；错误源码拒绝且原会话不变，恢复后引擎写保护、失败/取消规则不变。
独立状态负例拒绝伪造引擎脚本状态、其他引擎事件源与非碰撞事件类型。
六项忽略均为原有 TypeScript 对比所需的 root/layer/machine fixture 缺失，
不是本次验收通过项。未新增忽略，不以宿主单元测试代替磁盘/新进程验收。

## 宿主内部驱动检查点基础

冻结合同：[R10-PHYSICS-HOST-CHECKPOINT-v1.json](R10-PHYSICS-HOST-CHECKPOINT-v1.json)。
`physics_tick/checkpoint.rs` 提供私有、不接受反序列化的驱动检查点：保存
引擎签发的完整求解器检查点、执行修订、初始驱动摘要、语义绑定、运行时
出生 ID 与最近角色结果。对象反向索引、活动绑定及引擎写入键集合重新推导；
预制体目录从新编译的源驱动取得，诊断计数归零，不从存档授予脚本权限。

七类待处理队列/ID 集任一非空都拒绝捕获，不静默丢弃命令。源码显示
`finish_tick` 在返回已提交状态前清空这些队列，因此保存边界为已提交 Tick；
会话失败/取消仍由现有 `try_checkpoint` 拒绝。候选恢复不修改源驱动或活动驱动。

此阶段测试直接使用驱动边界，曾临时允许内部未调用方法；上方执行级接口
已接入并移除该豁免。外部求解器准入、原子文件写入与新进程磁盘恢复仍未
接通。`SDK_PHYSICS_SAVE_UNAVAILABLE` 保持不变，不得把内部驱动恢复
记作外部文件存档交付。

`node scripts/check-r10-physics-host-checkpoint.ts`：**54 项宿主物理测试通过，
零失败、零忽略**；证据 `artifacts/r10-physics-host-checkpoint-v1/run-YrrIsz/result.json`。
含新增两维出生对象 32 Tick 连续性、角色结果与派生索引恢复、七类队列拒绝、
绑定/出生标记/角色状态/摘要篡改拒绝及源驱动不变；记录运行前后源码哈希。
此门禁只运行宿主 physics 过滤集，没有宣称宿主全套或新进程恢复通过。

## 岛初始化与冷却期限策略

冻结合同：[R10-PHYSICS-SAVE-ISLAND-POLICY-v1.json](R10-PHYSICS-SAVE-ISLAND-POLICY-v1.json)。
未来拆分期限必须在当前睡眠扫描时钟的 16 次扫描内，过去期限保持允许；
不能利用合法 u32 值将待处理拆分延后数十亿次扫描。`bootstrapped=false`
仅允许初始 Tick、活动岛和持久岛均空、接触边为空的初始状态，防止存档
要求后端静默重建已有岛拓扑。已有队列和引用检查继续执行。

失败基线 `artifacts/r10-physics-island-policy-v1/before-fix.json` 表明原预检
会接受 17 次扫描的超限期限；首个负例停止，不能据此声称其他负例已复现。
修复后 `artifacts/r10-physics-save-codec-v1/run-J1yN41/result.json`：
**80 项通过，零失败、零忽略**。覆盖两维超限/极大期限、现存拓扑重初始化、
伪造初始 Tick，以及过期/当前/合法未来/接近 u32 上限的正例；既有全套物理
回归同时通过。本次仍为冷路径准入增量，完整外部恢复和宿主磁盘恢复未接通。

## 失效求解图的非零提示

冻结合同：[R10-PHYSICS-SAVE-INVALIDATED-HINTS-v1.json](R10-PHYSICS-SAVE-INVALIDATED-HINTS-v1.json)。
后端失效图重建仅重建分桶位置；接触复用只对零计数重新判定。此前将图设为
失效并同时删除动态位和桶成员会通过预检，失败证据为
`artifacts/r10-physics-invalidated-hints-v1/before-fix.json` 及同目录日志。
现在非零提示无论版本是否一致，都必须精确匹配有效 manifold 数量；双方
collider 仍存活时，动态位必须匹配实际清醒动态 parent。已退休的旧引用仍
按删除队列处理，不冒用复用槽位的新刚体。合法零计数保持允许重算。

`artifacts/r10-physics-save-codec-v1/run-vOm67J/result.json`：**78 项通过**。
新增负例覆盖两维 valid=false、活动岛 epoch 不同、multibody epoch 不同；
合法图失效及零计数样本的内部恢复连续 32 Tick 状态/事件一致并通过预检。
原睡眠、唤醒、删除复用、形状矩阵和边界计数回归同时通过。
本次只修改冷路径准入，没有修改 Rapier 或宿主调用链；之前的宿主测试
仍是其记录修订的证据。本增量不证明任意外部缓存的全部语义，完整状态
准入审计和宿主磁盘恢复继续推进，外部恢复保持关闭。

## 睡眠扫描时钟与拆分冷却

冻结合同：[R10-PHYSICS-ISLAND-CLOCK-v1.json](R10-PHYSICS-ISLAND-CLOCK-v1.json)。
原后端在 u32::MAX-7 设置拆分冷却期限时溢出，失败证据为
`artifacts/r10-physics-island-clock-v1/before-fix.json` 及同目录日志。
现在到达 u32::MAX-16 时，在扫描增量或拆分设置期限前重设计时基准；
各岛保留剩余冷却，已过期仍为已过期，并清空跳过序列化的扫描标记。
维护成本 O(岛槽容量 + 扫描工作区)，普通执行约每 2^32 次扫描触发一次，
没有增加每 Tick 的全世界遍历。内部时钟无外部身份含义。

`artifacts/r10-physics-save-codec-v1/run-LzssNf/result.json`：**76 项通过**。
同目录 `script-host-physics.json` 记录共享后端的 **51 项宿主物理测试通过**，
零失败、零忽略，含前后源码哈希和日志哈希；不代表宿主全套验收。
两维边界拆分后的 32 Tick 状态/事件与普通时钟一致，首次扫描后的剩余
冷却精确为 15。独立回归覆盖阈值、临近最大值、最大值及过期/当前/未来
期限，重设后时钟为 1，期限保持正确。测试通过内部检查点构造边界，
没有等待数十亿 Tick；没有实测该罕见维护的性能资格。

失效 epoch 缓存、外部状态完整准入和宿主磁盘恢复仍需收口，外部恢复关闭。

## 岛待拆分计数溢出

冻结合同：[R10-PHYSICS-ISLAND-REMOVAL-COUNT-v1.json](R10-PHYSICS-ISLAND-REMOVAL-COUNT-v1.json)。
边界回归在内部检查点中将岛待处理计数置为 u32::MAX，原后端删除刚体即溢出：
`artifacts/r10-physics-island-removal-count-v1/before-fix.json` 与同目录日志。
两维后端的删除、局部拆分增量及岛合并改为饱和加法；该计数只作为待处理
标志使用，拆分后清零。没有增加全局扫描或改变外部存档权限。

`artifacts/r10-physics-save-codec-v1/run-PDUSum/result.json`：**74 项通过**。
共享后端的脚本宿主物理测试 **51 项通过，零失败、零忽略**，证据为同目录
`script-host-physics.json`（含源码前后哈希与日志哈希）；不是宿主全套测试。
新增回归覆盖两维删除边界及后续 32 Tick，与普通计数样本的状态和事件一致，
检查点通过预检。此回归直接覆盖删除路径，其他饱和增量/合并路径经代码核对；
不把它宣称为全部岛分支的边界覆盖。当时尚待处理的睡眠时钟/deadline
已在上方增量修复；失效 epoch 准入、宿主绑定及磁盘恢复仍未收口。

## 剩余字段集合、力与碰撞策略

冻结合同：[R10-PHYSICS-SAVE-STATE-SCHEMA-v1.json](R10-PHYSICS-SAVE-STATE-SCHEMA-v1.json)。
按锁定后端核对 body/collider 对象及其集合、pose/velocity/forces、岛容器、
链接、narrow-phase 的字段集合，拒绝缺失、重复和额外工作区字段。3D pose
实际有零值整数 padding，2D 无此字段；按维度保留其格式。

力/力矩须有正确维度和有限 f32 值；未开放的 user force/torque 保持零，
3D 陀螺策略保持默认。Collider 只开放 Solid/Sensor 和 u32 collision
membership/filter（And 模式），不允许存档启用 hooks、force events、
其他 solver groups、禁用策略或自定义 user_data。修改标记只能使用后端
已声明位；岛 epoch、睡眠扫描及拆分计数必须是 u32，布尔标记必须是布尔。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **73 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-zmlhrS/result.json`。
新增策略、维度、字段与计数器类型篡改拒绝；两维普通 0／高位／全位分组和
Solid/Sensor 初始化、运行均通过，预检前后检查点字节一致。此前 CCD、
形状矩阵、睡眠/唤醒及删除/复用样本同时通过。

此阶段尚不能据此开放外部恢复：失效 epoch 缓存及长寿命计数器边界待收口。
当时 `constraint_remove_count` 增量／合并和 `sleep_scan_stamp + 16`
使用普通加法；后续修复见上方增量。u32 类型合法不等于
临界值可安全继续，不能将字段类型检查宣称为运行安全证明。

## 提示与分桶联合篡改、颜色所有权

冻结合同：[R10-PHYSICS-SAVE-SOLVER-HINTS-v1.json](R10-PHYSICS-SAVE-SOLVER-HINTS-v1.json)。
求解图与岛版本一致时，直接从活动刚体和接触 manifold 判定应有成员，
不再把存档中的 hint 当作选择前提。有效活动接触必须有 dynamic bit、
准确的有效 manifold 计数和桶成员；同时删除 hint、graph_pos 和桶记录
不能掩盖丢失约束。颜色所有权还须对应实际 collider 的非 Fixed parent，
不能将掩码和 owner 一起转移给无关活刚体。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **70 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-PI8Nq8/result.json`。
两维均拒绝 hint=0、仅计数或仅 dynamic bit 配合成员删除的联合篡改；
无关对象接管颜色的自洽掩码也被拒绝。既有睡眠/唤醒、失效版本及
删除/复用样本继续通过，没有重算接触或改变源世界。

源码复核还明确了剩余审计范围：刚体 force/torque 的维度和未开放策略、
collider flags/事件策略、岛计数器与标记的完整字段合同，以及失效 epoch
缓存的可接受状态。当前版本检查不能证明这些遗漏已安全，外部恢复入口
继续关闭；后续先补齐这些字段与负例，再做外部恢复和宿主事务接入。

## CCD、睡眠策略与活叶覆盖

冻结合同：[R10-PHYSICS-SAVE-BODY-POLICY-v1.json](R10-PHYSICS-SAVE-BODY-POLICY-v1.json)。
核对锁定后端源码后确认 `PhysicsWorld` 不序列化 CCDSolver 的目标缓存、
物理 pipeline 或碰撞 pipeline；现在严格检查世界字段集合，拒绝注入这些
工作区字段。保存的刚体 CCD 厚度则必须与已准入 primitive collider 的
实际派生值逐字节一致，不允许存档自行选择防穿透阈值。

按当前引擎合同限制未开放的 bullet、soft prediction、fast rotation、
dominance、user_data 和禁用刚体策略；CCD active 只能出现在 Dynamic。
睡眠阈值采用后端默认合同，计时非负、历史姿态维度与单位旋转合法。
框架插入 collider 时立即调用 set_aabb，因此所有活 collider 都必须有
BVH 叶子；同时抹去树、位置表和计数也不能绕过检查。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **68 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-WeWTTB/result.json`。
2D/3D 的半径 0.2 球从 X=-2 以 X 速度 400 接近半厚度 0.05 的固定墙，
首 Tick 触发自动 CCD 且中心停在 X<=-0.19；撞击前后预检通过，恢复内部
检查点后 32 Tick 的事件、刚体状态和最终检查点完全一致。篡改厚度、策略、
睡眠姿态、注入工作区和整体删除活叶测试均拒绝；既有夹具全部通过。

这仍是预检及引擎内部恢复证据。完整 hint 来源与剩余状态字段审计尚未
收口，外部 bytes 没有转换为可信检查点的入口，宿主物理磁盘保存继续拒绝。
此前各阶段报告仅对应其当时修订，不作为本次更广验收。

## 宽相位树及碰撞对释放

冻结合同：[宽相位准入](R10-PHYSICS-SAVE-BROAD-PHASE-v1.json)、
[旧碰撞对释放](R10-PHYSICS-BROAD-PAIR-RELEASE-v1.json)。
以有界迭代遍历检查两宽 BVH：节点、父子双向引用、叶子计数、叶子位置表、
空闲槽位完整分区以及有限有序 AABB。拒绝循环、共享子树、孤立槽位和
越界索引。碰撞对必须唯一、端点为活跃或明确退休 collider，且与双向邻接表
精确一致；保留合法的待清理旧叶子和 AABB 更新队列，不重建树来绕过检查。

预检发现 Rapier 在创建新碰撞对后才收集已删除 collider 的邻接记录；同槽
复用会先覆盖旧记录，使旧代数碰撞对无法被后续清理。修复前第一次替换就
从 1 对增至 2 对，失败退出码、日志和源码哈希保存在
`artifacts/r10-physics-broad-pair-release-v1/before-fix.json`。该基线已含前一
阶段颜色位补丁，不称为未修改的原包结果。

本地补丁将原有邻接收集提前到新对象覆盖槽位之前；后续删除和事件处理
仍在原阶段，工作量随已删除对象的邻接记录增长，没有全表扫描。
2D/3D 各 160 次交替替换一个或两个对象，始终只有 1 对有效碰撞对。
另覆盖两维各 3 轮从空树到 24 叶再逐个删除，删除前后均通过，预检不改变
源检查点字节。历史 Player 可执行文件未重建，不宣称已部署此补丁。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **65 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-ONxNWA/result.json`。
执行器核对全部本地依赖哈希，原包差异限定在颜色释放和宽相位更新两份
源码文件。完整 hint/CCD 状态和任意待处理姿态对应的包围盒几何真实性
尚未完成；外部恢复及宿主物理磁盘存档仍未开放，不计复合项验收。

下游 `cargo test --locked -p ai-game-script-host --lib physics` **51 项通过**，
零失败、零忽略、186 项过滤。运行前后核对 crates Rust 源码、Cargo 合同及
本地 Rapier 文件哈希；日志与结果位于同目录 `script-host-physics.log`、
`script-host-physics.json`。此项只覆盖该筛选的物理/导航 SDK 回归。

## 接触点、暖启动与回收缓存

冻结合同：[R10-PHYSICS-SAVE-CONTACT-CACHE-v1.json](R10-PHYSICS-SAVE-CONTACT-CACHE-v1.json)。
预检按当前 primitive 合同检查原始 manifold 和 solver cluster：2D 接触数不超过
2，局部/世界法线的维度及单位长度正确；无复合形状工作区和子形状引用。
暖启动冲量、锚点和切向量必须为对应维度的有限 f32 值。2D 切向冲量是
长度 1 的向量，3D 为长度 2；不能把 2D 格式当作标量。

求解接触 ID 按 u32 拆分：高位为 new-contact 标志，低 31 位必须引用实际
接触点，且同一 manifold 的选择不能重复。检查 solver flags、材料区间、
无 hook 时的 user_data、事件位、刚体与 collider parent 对应；合法删除后
的旧代数引用允许等待清理。回收缓存的相对姿态和两端旋转须合法，extent、
drift 非负。不会清除、重算或覆盖暖启动数据来使存档通过。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **61 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-RZA4UO/result.json`。
新增篡改接触索引/维度/工作区/姿态等拒绝用例；2D 球、盒的 4 种有序组合
和 3D 球、盒、胶囊的 9 种有序组合各连续 32 Tick，通过预检并确认检查前后
源世界检查点字节相同。既有睡眠/唤醒、删除/复用及颜色位释放测试同时通过。

该预检不证明任意有限暖启动值的几何真实性。完整 hint 来源、宽相位树及
CCD 状态准入仍待完成；外部恢复及宿主物理磁盘存档仍未开放。此冷路径
增量不改变运行时求解，不重复声明前一阶段的宿主回归为本次宿主验收。

## 求解分桶及颜色位释放

冻结合同：[求解分桶](R10-PHYSICS-SAVE-SOLVER-BUCKETS-v1.json)、
[颜色位释放](R10-PHYSICS-COLOR-RELEASE-v1.json)。检查固定 130 个桶、
边与 manifold 引用、反向位置、颜色顺序、并行桶刚体索引互斥、u128 颜色位
及力事件位置表。在图版本与活动岛版本一致时，按活动岛重建预期刚体索引，
验证 hint 所选择的有效 manifold 不能同时删除桶记录和反向位置而漏过检查。
版本失效后的有界旧索引允许保留，未通过清空缓存修复数据。

这项检查暴露 Rapier 0.36.0 删除 collider 图节点时未释放相邻 pair 的颜色位。
原包第二次创建即从颜色 0 变成 1；反复删除会耗尽并行颜色。原始失败保存在
`artifacts/r10-physics-color-release-v1/original-failure.json` 及对应日志。
本地依赖补丁仅在删除节点前释放相邻边的颜色位，工作量随相邻边数量增长。
`third-party/rapier2d`、`rapier3d` 保存锁定归档哈希、原文件哈希、许可证和
补丁说明；全局 Cargo 缓存没有修改。Player 既有可执行文件尚未重新构建。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **58 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-yky1YA/result.json`。
包含 2D/3D 各 160 次删除/重建，始终复用颜色 0；高位颜色掩码及有效校验和的
索引、颜色、缺失约束篡改测试。执行器对本地依赖全部文件采集前后哈希，
并确认原包文件中只有两份 `pair_management.rs` 被修改。

受依赖补丁影响的脚本宿主补跑 `cargo test --locked -p ai-game-script-host
--lib physics`：51 项通过、零失败、零忽略、186 项过滤，覆盖物理 Tick、SDK
命令/角色/Prefab/查询及导航关联；完成输出与结果保存在上述运行目录的
`script-host-physics.log`、`script-host-physics.json`。这是定向下游回归，
不是完整宿主套件或冻结的宿主性能验收。

仍未完整验证 hint 的语义来源、所有 manifold 数值/工作区/回收缓存、宽相位
结构。此处是分桶关联准入及泄漏修复，不是完整外部状态安全声明；不开放
外部恢复，不宣称宿主物理磁盘保存或性能资格通过。以下为历史阶段证据。

## 接触图与岛连接表

冻结合同：[R10-PHYSICS-SAVE-CONTACT-GRAPH-v1.json](R10-PHYSICS-SAVE-CONTACT-GRAPH-v1.json)。
预检覆盖接触图和传感器相交图的双向邻接链：每条边必须恰好出现在两端
各自的邻接链中，前后索引互相对应，禁止循环、断链、自连接和重复对象对。
每图至多 16384 个节点、262144 条边；验证不调用后端图遍历。

图节点只能引用活跃或明确退休的 collider；代数及 coarena 节点索引双向
一致。ContactPair 身份须与边端点一致。持久岛连接的 edge_id、位置表和
存活碰撞体 parent 必须互相对应；有存活岛成员的 touching 边不能漏记。
合法删除后的旧 body 引用保留，但只能使用槽位的既往代数。此阶段没有
重算接触或丢弃 warm-start 数据来规避验证。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **55 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-W40X3z/result.json`。
新增校验和正确的循环/断链/重复边/节点索引/岛连接篡改拒绝；真实 2D/3D
接触和传感器图，在对象删除、槽位复用、下一步清理前后均通过。既有休眠、
唤醒和原世界不变检查同时通过。

接触点与接触工作区数值、回收参考姿态、求解器颜色/分桶、宽相位树等
仍未完整准入。尚未开放外部恢复或宿主物理保存，不计复合项验收。
下列报告均保留为对应旧修订证据。

## 岛成员与待处理对象队列

冻结合同：[R10-PHYSICS-SAVE-MEMBERSHIP-v1.json](R10-PHYSICS-SAVE-MEMBERSHIP-v1.json)。
物理状态预检现在包含活动岛、持久岛的槽位计数与完整空闲表，双向 body
成员索引、唤醒/拆分选择器，以及修改和删除队列。岛槽位至多 8193，修改
队列至多 16384 个 handle；重复、越界、未来代数和活跃对象标记不一致均拒绝。

保留后端真实的延迟处理语义：刚插入的对象可以等待入岛，已排队的唤醒
可以尚未迁移睡眠岛；对象删除后的旧代数修改记录可等待下一步清理。
旧记录必须在已分配槽位内，且早于该槽当前代数（空槽则早于全局代数）。
删除碰撞体队列与框架退休身份必须一致。不会删除队列记录来使检查通过。

此阶段 `node scripts/check-r10-physics-save-codec.ts` **52 项通过，零失败、
零忽略**：`artifacts/r10-physics-save-codec-v1/run-bGt6li/result.json`。
新增恶意队列和成员索引测试；2D/3D 连续 240 Tick 后确认实际休眠，再验证
排队唤醒、删除、槽位复用及接触对象删除前后的检查点，原世界工作计数
保持不变。现有接触、数值、质量和容器测试同时通过。

此阶段只验证岛成员关系，不证明岛接触连接表、窄相位接触图、宽相位树
及其他求解缓存已准入。仍无外部恢复、宿主存档或新进程续跑验收；R10
完成分子不变。以下各阶段记录是对应旧版本的证据。

## 派生质量与碰撞体世界姿态

冻结合同：[R10-PHYSICS-SAVE-MASS-v1.json](R10-PHYSICS-SAVE-MASS-v1.json)。
`validate_physical_state()` 进一步使用已验证的基本形状、密度或指定质量、
相对姿态、刚体姿态和运动类型，在临时单刚体装配中重新计算预期质量状态。
不反序列化存档里的质量矩阵，不运行模拟、不修改现场、不重建整个世界。

检查覆盖局部质心、逆质量、主惯量及其方向、世界质心、有效逆质量与惯量、
轴锁定、附加质量和尺度上界，并要求碰撞体世界姿态等于刚体与相对姿态的
组合。比较序列化字节，连正负零也不自动归一化。引擎刚插入但尚未执行
COLLIDERS 更新时的质量状态，仅在该变更标记存在时准入；正常已更新状态
必须与重算结果一致。每个 body 只做一次单刚体装配，数量受 8192 上限约束。

此阶段 `node scripts/check-r10-physics-save-codec.ts` 通过，**49 项通过、
零失败、零忽略**：
`artifacts/r10-physics-save-codec-v1/run-kLtIlu/result.json`。
包含校验和正确的派生质量、惯量、质心、轴锁定、附加质量及形状/质量来源
篡改拒绝；合法 2D/3D 接触状态、冷插入、槽位复用、传感器，以及连续质量、
偏移和姿态更新前后均通过。检查不增加原世界的工作计数。

完整求解缓存图、宿主身份和权限仍未准入；外部世界恢复和 SDK 物理保存
仍未开放，不计 P60-03 或性能资格通过。以下各阶段报告为其当时版本证据。

## 物理数值与固定求解策略

冻结合同：[R10-PHYSICS-SAVE-NUMERIC-v1.json](R10-PHYSICS-SAVE-NUMERIC-v1.json)。
`validate_physical_state()` 包含已有存储检查，并在通用 CBOR 值上检查物理
状态；不反序列化后端形状或世界，不修复、归一化或夹取存档值。

- 存档中的全套积分参数必须等于引擎选定的维度默认配置，包含固定步长
  和迭代预算；每个 body 的额外迭代次数必须为零。关节与软体集合必须
  保持当前引擎不支持这些能力时的空配置。
- 后端浮点数须有限且可精确表示为 f32，拒绝有限 f64 转换后的溢出及
  精度变化。姿态旋转的平方模误差限为 0.0001；重力、阻尼、材质、质量
  来源和碰撞体偏移遵循已有创作合同。
- 仅允许当前受支持的 ball、box 和 3D 竖直 capsule，尺寸遵循原边界；
  自定义或复合形状、软体引用与可篡改的附加求解预算均拒绝。
- 演化后的位移、速度不套用初始创作范围；其浮点表示和姿态仍需合法。
  此阶段的质量矩阵等派生数值仅经过表示检查；一致性由上述新增检查覆盖。

此阶段 `node scripts/check-r10-physics-save-codec.ts` 通过，**46 项通过、
零失败、零忽略**，记录为
`artifacts/r10-physics-save-codec-v1/run-Eetpga/result.json`。
包含重新封装校验和后的配置/数值/旋转/形状篡改拒绝，2D/3D 活跃接触，
带旋转、偏移、质量和阻尼的受支持形状，以及运动越过创作位置边界的
正常检查点。预检前后原世界读数和工作计数保持一致。

此阶段尚未覆盖求解缓存关联、派生质量一致性、宿主源身份及权限；该 API 的
成功不授予恢复能力。没有接通外部 `World::restore` 或 SDK 保存邮箱。
下列 43 项及 40 项报告保留为对应旧修订的历史证据。

## 刚体与碰撞体存储准入

冻结合同：[R10-PHYSICS-SAVE-STORAGE-v1.json](R10-PHYSICS-SAVE-STORAGE-v1.json)。
`UntrustedCheckpoint::validate_body_storage()` 在已有字节/深度/节点预算检查后，
解码为通用 CBOR 值；不反序列化 Rapier 世界，也不修复或提升数据的可信级别。
这条冷路径检查固定 Rapier 0.36.0 的以下关系：

- 两个 arena 的槽位数、已占用计数、代数与完整空闲链；循环、断链、
  越界、指向已占用槽和下一次删除会溢出的代数均拒绝。
- 稳定 body ID 与已占用 handle 一一对应，声明运动类型与实际类型一致。
- 每个 body 恰有一个支持的 collider，双方父子引用一致；碰撞身份映射
  恰好覆盖活跃及退休 handle，退休身份不能冒充当前对象。
- 被读取的结构字段不可重复；相关 ID、Tick、容量与退休数量均有界。

此阶段执行 `node scripts/check-r10-physics-save-codec.ts` 通过，物理核心
**43 项通过、零失败、零忽略**：
`artifacts/r10-physics-save-codec-v1/run-NiNA02/result.json`。
恶意样本重新封装合法校验和后仍被存储检查拒绝；2D/3D 删除复用、三种
运动类型及活跃接触检查点通过。执行器记录当前来源与原始日志哈希。

此存储检查没有验证接触/求解图、宽相位树、岛管理器、物理数值不变量或宿主
权限。容器仍不可传入 `World::restore`，SDK 物理保存门禁保持；没有外部
求解器恢复或新进程续跑的完成声明。以下 40 项结果为前一版本历史证据。

## 容器基础与历史验证

现有 `Checkpoint` 由引擎在内存中生成，包含求解器、稳定 ID 映射、Tick、
容量和碰撞身份状态。它可以复制并恢复独立的内存世界，但没有任意外部
字节构造入口。本次保留该边界，增加冷路径 `encode_untrusted()` 和
`UntrustedCheckpoint::read(reader)`，用于完整状态的外部容器基础。

容器固定头标识 `AIGPHYS1`，绑定维度、长度及固定 Rapier 0.36.0 的
SHA256 域；载荷为原检查点 CBOR，最大 32 MiB。摘要只检查完整性，
不证明文件可信，也不授予任何游戏权限。超限声明在载荷分配前拒绝；
读入最多固定头、声明长度及一个哨兵字节，截断和尾随数据拒绝。

无额外分配的 CBOR 预扫描限制嵌套 64、总节点 1048576、单容器项数
262144，检查 UTF-8、有限浮点、实际剩余字节及受支持类型/tag。
深度、长度与总节点拒绝发生在任何后端反序列化之前。当前可返回的
类型只有“不可信容器”，没有转为 `Checkpoint` 或恢复世界的接口。
该检查不声称已验证求解器内部关联、接触缓存或刚体/碰撞体语义。

`node scripts/check-r10-physics-save-codec.ts` 通过：
`artifacts/r10-physics-save-codec-v1/run-H84xd4/result.json`。

- 物理核心 40 项通过，零失败、零忽略；包含三项外部容器/预算检查。
- 2D/3D 活跃接触世界在 Tick 60 导出并通过容器准入；原世界状态与工作
  计数未因编码改变。原有内存恢复继续执行 180 Tick、施加冲量后仍一致。
  这是内存检查点恢复；没有把外部容器作为求解器恢复输入。
- 校验和正确但 CBOR 深度、长度、节点、UTF-8、浮点或 tag 非法的输入
  拒绝；无限读取器证明超大声明只读固定头、正常声明只多读一个哨兵。
- 内存检查点内部载荷即使被改成仍合法的 CBOR，也不能重新封装摘要；
  导出先验证原检查点完整性。
- 执行器保存 Cargo 退出码、当前来源哈希及原始测试日志哈希。

完整恢复仍需：先对后端内部关联和语义进行准入，再校验源修订、
组件/物理 body 绑定、动态出生身份及权限、角色观察结果、导航状态与
邮箱一致性；在独立候选世界中恢复成功后才能替换现场。还需原子文件
保存、故障保持原档，以及真实新进程的继续执行证据。不能通过删除
`SDK_PHYSICS_SAVE_UNAVAILABLE` 门禁来代替这些工作。

本次没有接通 Studio/Player 保存邮箱，未改变游戏 SDK 的存档声明。
P60-03、P61-01、P61-02 继续未验收，qualification 为 NOT_RUN。
