# N14-09 行为实例生命周期

2026-11-16 后续显式合同：[N15-03 Behavior/3](N15-03-DYNAMIC-BEHAVIORS.md)已接通动态prefab模板。本文 /1、/2 历史行为、断言、静态绑定及验收原样保留；当前状态以唯一计划为准。

2026-11-15，合同在实施前冻结；现已完成同源Windows/Ubuntu/macOS有界验收，唯一计划修订131仅将原A1/A2/A3提升PASS，原条件全文保留。

## 有界选择

`behaviors.version = native-object-behavior/2` 显式选择。沿用有界bindings，每项声明system、object和state（自身状态组件实例ID）。同一system可绑定多个对象；本轮最多256个预声明对象槽，每个对象一个行为。对象可由现有spawn/prefab/Scene动态创建、销毁及同ID重建；不存在的槽不执行。任意运行时增添绑定、命名模式匹配与每对象VM不在本轮。共享原模块/调度定义和单一Guest VM；冷路径生成有界实例调用计划，普通Tick不重建计划、不编译新模块。

实例状态继续使用原schema组件；state必须在system原writable声明中。实例回调只取得原writable中属于自身对象的子集，不继承创建namespace，不获得同一system的其他实例写权限。批量System保留原权限和结构操作能力。Behavior/1与getState/setState按调度项的原语义不变；不能把模块全局或getState当作Behavior/2实例状态。

World追踪已声明槽的对象出生代际、有效启用、父关系及有界变更事实；Runtime持初始化/启停阶段及处理资格。对象生灭代际单调、保存并恢复，旧实例身份不因对象ID复用恢复有效。最多256条待生命周期记录；本Tick消费的事实、恢复通知、新增待处理事实及发出事件共用256条/1MiB容量（恢复通知按实际编码的有界身份字节计费）；退休自身状态快照<=64KiB，层级深度<=256，原更小对象/组件/结构/回调截止预算保持。超限使当前事务失败回滚，不丢弃退休记录。

## 阶段和失败

结构变化在既有回调边界提交，下一Tick的生命周期批次处理；生命周期回调产生的变化不递归进入同一批次。一个出生代在首次处理前已经退休，取消该代初始化/启停/销毁通知；不会向未初始化实例发送退出回调。新实例onInitialize恰好一次成功提交，然后有效启用实例onEnable。之后依原顺序onEvent→onFixedUpdate。禁用onDisable，退休先必要的onDisable再onDestroy；退出进程不保证Guest回调，领域退休不依赖Guest。父子启用/初始化按父先，禁用/退休按子先，同层按声明调度序与稳定对象ID。父关系变化有onParentChanged，不能误当作新实例初始化。

退休回调使用冻结的自身身份/状态，只允许有界事件发送；不读写活动World、不创建对象或保存/切场景。旧代普通回调在对象退休后立即失去执行资格。生命周期和组件随Tick提交；失败Tick沿原回滚/failed-session政策，不承诺外部I/O或solver任意回滚。

保存包含已处理生命周期阶段和未处理的对象事实。恢复后已初始化的存活实例进入onRestore，不重跑onInitialize或重复onEnable；未处理出生继续原初始化批次。源定义、权限、版本及检查点形状严格匹配，不作隐式迁移。

## 职责与迁移

| 层 | 状态与职责 |
| --- | --- |
| 源/Compiler/SDK | 显式版本、唯一对象槽、state组件与原写权限、可用回调；不执行生命周期 |
| World | 组件、层级、对象代际/变更事实和事务回滚；不知道JS回调或游戏规则 |
| Runtime / Behavior | 阶段、资格、顺序、作用域、截止和失败；共享VM与原TickState检查点，不增加每对象VM |
| Scene | 仍独占实例成员及Scene代际；对象生灭事实驱动Behavior，不反向持行为状态 |
| Application / Host | 原会话替换、保存恢复和进程退休接线；无可写实例状态副本 |
| Servers / Platform | 原领域执行、设备事实和独立退休；不调度Guest生命周期 |

事实的可写权威只在World的Store；`TickState.behavior.facts`是提交/检查点投影，仅有变化时同步。恢复先校验投影与对象图、Scene身份和状态组件一致，再重建World索引；实例阶段始终由Runtime写入。普通System直接读取原definitions，仅Behavior/2缓存派生的自身权限，避免冷准备修改落在过时副本上。

Behavior/2替换旧“一调度项只对应一个对象、只以当前enabled筛选”的执行假设；Behavior/1保留。继续共用SystemCall的基础SDK/领域绑定与同步回调检查，不建立并列VM或第二运行时。新版本不自动取得活动分区或网络支持，源准入/网络绑定明确拒绝这些组合；移动/Web制作入口明确拒绝Behavior/2，不宣称这些Host已完成新版本验收。

## 顺序与验收

1. 冻结源码和原失败；当前源码与N14-08全回归逐项相同，保留其261原库身份/225ignored及三桌面基线。
2. World有界对象事实 → Runtime阶段/事务 → Compiler/SDK/发现/恢复接入；验证同定义双动态实例、禁用、父子变化、销毁重建、Scene卸载及保存恢复。
3. 逐项验证旧代、未知字段/版本、权限、预算饱和、失败回滚和无Guest配合退出；原Behavior/1和事件/固定更新断言保持。
4. 同源Windows/Ubuntu/macOS普通Player、Studio NativePreview及适用无头验证；清退实际替换分支，更新唯一计划。N14-10按依赖后续实施。

证据目录：`artifacts/engine-product/N14/09-behavior-lifecycle/`。外围继续暂停；原TS4、Control夹具预算、冻结SDK表、历史源证明、GPU/静态矩阵及225ignored保留。性能、实体设备、完整Electron制作/发行、N13和Web缺口独立。

## 已完成验证与保留项

[验收报告](../../../artifacts/engine-product/N14/09-behavior-lifecycle/acceptance.json)绑定最终2676份原生、1619份Host源码和三个目标的普通release二进制。每个桌面验证行为生命周期4项、原场景交接4项、旧2D/3D双Host4项和4项旧入口拒绝；无头行为8项及原场景交接7项。动态双实例各自状态、禁用/父变更/退休/同ID重建、存读档不重复初始化、真实呈现和领域退休均已覆盖。Studio证据范围为普通NativePreview服务链，完整Electron制作流程仍由制作任务验收。

10项新增Rust生命周期用例与365项Runtime用例通过；完整Rust回归保留261原库身份和225项原ignored。Layers及ADR0029 Guard/Contracts/Compiler/Host/World通过。SDK冻结检查仍有原3项game-flow名称差异（本轮前后相同），Control仍有原fixture budget失败，TS仍为原4诊断。原GPU、静态矩阵、历史源证明失败不改判。

实施中完整回归捕获两项普通System权限缓存回归：派生副本遮蔽了既有冷准备权限更新。现普通System引用原definitions，只有Behavior/2缓存受限实例权限；原断言未改且最终全回归通过。首次全回归还出现一次音频默认端点状态差异；音频代码未改，同二进制单测复验及最终全回归均通过，原因未确定，原失败记录保留。新夹具开发错误、原预算拒绝和来源变化导致的排除构建也保留，未改成历史失败或成功证据。

清退仅针对新版本实际替换的单对象执行假设；旧Behavior/1及批量System仍是受支持合同。World事实、Runtime阶段与提交投影无第二个可写生命周期所有者，Host退出独立退休不依赖Guest回调。N14-10未实施；任意动态挂载、每对象VM、移动/Web新版本、活动分区/网络组合不在本轮支持范围。外围暂停，性能、实体设备、完整制作和发行资格继续单列。

普通退出直接验证领域退休和无头驻留归零；Runtime退休回调失败/事务用例及原Application领域失败后退休用例另有最终Rust证据。普通夹具中的closing是每Tick重建的模块局部量，其throw分支不作为已执行的退出失败注入证据。进程退出不调用Guest onDestroy，不依赖该回调配合。
