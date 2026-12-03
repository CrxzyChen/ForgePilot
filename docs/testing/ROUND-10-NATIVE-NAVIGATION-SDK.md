# 原生导航脚本宿主接入

2026-09-28。ED-09 开发增量，P61-02 未验收。

共享 `NativeProgram` 和 native-runtime 的 open 命令支持显式
`navigation.version = "native-navigation/1"` 编译源。源包含导航 ID、
几何/生成配置及代理到物理 body 的唯一映射、导航锚点偏移、速度与
抵达距离。必须同时安装支持该胶囊角色的 3D 物理世界；配置参与执行
修订哈希。该编译源不是普通项目 manifest：TS 项目 loader、schema、
SDK 类型声明与能力发现尚未开放此字段。

## 已实现调用与执行边界

- `ctx.navigate({agent, target:[x,y,z]})`：设置目的地意图。
- `ctx.cancelNavigation(agent)`：取消当前意图。
- `ctx.readNavigation(agent)`：读取上一轮引擎提交的目的地/网格版本、
  查询状态、失败原因、迭代数及跟随状态；首个请求前返回 null。

未选择导航时三个函数均不注册。写入遵循物理角色绑定组件的 writable
权限，新增物理对象沿用既有 namespace 规则。绑定在读取参数 getter
前和转换后验证 callback 生命周期。每 Tick 至多 128 个代理命令，
同代理第二个命令明确冲突；查询状态在提交前不提前变化。

脚本全部成功后，导航引擎应用命令，按共享 64 个调度单位推进查询，
根据实际角色位置计算路径跟随位移，交给已有角色物理队列消费。该队列
仍共享 256 个物理命令上限；显式角色/物理运动与自动跟随冲突时拒绝，
不会移动两次。物理角色被删除时导航取消。零位移不调用角色求解器。
脚本失败丢弃待提交导航命令；原生阶段失败沿用会话禁用，不能声称
已经回滚求解器或导航世界后继续执行。

状态观察使用无路径数组的缓存标量结果；引擎内部借用查询状态，不每
Tick 克隆已完成路径。每帧工作仍与活跃目的地数量有关，参数/状态经过
现有结构化 VM 绑定转换，未取得代表规模 CPU、内存或输入延迟资格。
导航阶段纳入已有 Tick 截止时间和取消检查，尚非完整过载响应验收。

## 证据

冻结合同：`R10-NATIVE-NAVIGATION-SDK-v1.json`。

执行：`node scripts/check-r10-native-navigation-sdk.ts`。

报告：`artifacts/r10-native-navigation-sdk-v1/run-o2CDad/result.json`。

- 6 项真实 QuickJS/编译源测试全部通过：引擎自动绕过真实物理墙，
  到达、取消、换目标及相同源重复执行；权限、失效 callback、参数、
  命令冲突和前后帧观察；脚本异常不推进导航/物理，阶段冲突禁用会话；
  物理角色删除后取消；缺少后端、错误配置、重复映射、修订身份及未
  声明 SDK 缺席。
- 共享宿主回归 227 通过，保留 6 项既有外部动画夹具忽略，逐项原因
  保存在报告中；这些忽略项不计通过，也不构成 R10 资格。
- 进程适配器既有 7 项检查通过。这是适配器单元检查，不冒充真实
  Studio/Player 导航制作旅程。
- 原生导航核心 23 项通过。当前源码的独立核心运行记录为
  `artifacts/r10-native-navigation-core-v1/run-lwOo5N/result.json`，另含
  三个新进程的后端探针及三个新进程的存档继续执行精确比较。

首次角色删除测试使用普通 `destroy`，触发预期的引擎写保护；改用
已有 `destroyPhysicsObject` 后通过，没有绕开所有权规则。

## 尚未交付

普通项目编译器、schema/SDK 声明和共享能力发现随后已接通，见
[普通项目接入证据](ROUND-10-NAVIGATION-PROJECT.md)。动态障碍 SDK 也有后续
[专项证据](ROUND-10-NAVIGATION-OBSTACLE-SDK.md)。完整观察诊断、导航与完整
物理的宿主磁盘存档、真实 Studio/Player 及 AI 制作
旅程、性能/生命周期资格仍待完成。`try_checkpoint` 继续拒绝缺少完整
求解器状态的保存；原生核心导航 JSON 存档不改变该限制。进度保持
IN_PROGRESS，qualification 为 NOT_RUN。
