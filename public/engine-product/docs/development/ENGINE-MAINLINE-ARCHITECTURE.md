# 引擎目标架构：上层组合、Servers 与 Platform

当前主线（2026-11-17，计划修订162）：N17-01新增3条验收通过。4个TypeScript、188条标准lint及Guest C1／Composition C4已逐项修复；旧失败日志保留。三桌面实际制作、普通Player／Studio和独立包通过。原101任务303验收保持；9431原检查中9400逐字节不变，31份原断言与身份保留。外围暂停，性能/设备/SDK/发行独立；Ubuntu使用更宽等待的功能回放，原固定时序三次失败保留。下一项待选择，N08-09仅资格游标。下文N16及更早结论为对应时点历史。

N17-01见[工程收敛合同](contracts/N17-01-ENGINEERING-QUALITY.md)和[验收](../../artifacts/engine-product/N17/01-engineering-quality/acceptance.json)。UI的SourceHandoffUI按项目持提示/等待/退休token，旧chooser和迟到结果不能影响新项目；DocumentSession与原Coordinator继续持源及保存准入。Validation沿原schema生成静态JS和类型facade，无动态编译或CSP变化。SDK声明本体不改，精确登记N15已交付差异并保留原声明断言，发现/准入对齐显式pause/2。Runtime、Servers和Platform的2719份原生输入逐字节未改，Rust1930通过/0失败/225ignored及绑定构建仅在身份一致时复用，本轮未重跑Rust。原26文件50测试、7组语义回归、106项安装SDK、8组ADR0029门禁、33包695负例通过；三桌面Electron39组/9次预览和72条普通路径（独立包48、Studio24）通过；Ubuntu功能回放增加恢复等待，原固定时序失败不改判。

历史 N16-04 验收（2026-11-17，计划修订160）：N16-04新增3条验收通过。调试会话可显式完成当前Tick，在提交边界保存完整World，并以同源新会话恢复原Tick/状态。旧/7、纯进度/8、load/1和/2、默认拒绝及原断言/失败保持。三桌面实际制作、普通Player/Studio与独立Development/Release通过。原100任务300条、9419检查保持；暂停栈/VM堆、跨场景续栈和通用runtime.start持久化另列。外围暂停，性能/设备/SDK/签名独立，下一制作项待选择；N08-09仅资格游标。下文N16-03及更早为历史范围。

N16-04见[完整World调试合同](contracts/N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](../../artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

N16-03见[调试保存合同](contracts/N16-03-DEBUG-PROGRESS-SAVE.md)与[验收](../../artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)。Runtime唯一持有玩法进度，在原成功提交点发布只读观察；Application校验新纯进度封套，Host捕获当前session/revision/stop后准备可信写入进程，ready后再次核对来源与停止身份，再发一次commit。准备可取消；commit后停止必须等待真实结果，断链/超时报告未确认，不自动重试或伪造回滚。UI仅持写入意图/回执；Storage复用原锁/容量/原子替换，Platform不解释玩法。新进度通道256KiB与旧调试快照32KiB分离；普通Runtime无调试进度复制。三桌面完整Electron33组/9次普通预览、新Host18组、原组合/加载Host30组、72条普通路径（独立包48、Studio24）通过，包括/8同版本、跨版本、迁移拒绝重试及旧/7恢复。当前完整Rust1924通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4旧失败保持。未增加第二套迁移器、VM、World或文件后端。

N16-02见[调试进度交接合同](contracts/N16-02-DEBUG-PROGRESS-LOAD.md)与[验收](../../artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)。`runtime.script_debug.load_progress`明确选择`native-save-evolution-debug-load/1`及当前session/revision/stop和普通预览槽位。Application复用完整原存档封套、精确兼容表、资源、schema和迁移校验，Host只传一次性候选并复核来源/代际，Runtime在未运行候选安装进度；候选成功后才取消旧未提交Tick、退休旧栈并接入新会话。准备失败保留旧停止；停止取消并等待候选退休；候选不入闲置worker池。UI只展示回执和真实局部变量，Storage/Platform原I/O不变。旧入口、原精确修订与旧格式拒绝保持；新入口不恢复或保存旧暂停栈，加载不改写存档字节，原Storage空锁侧文件沿用。三桌面完整Electron27组/9次普通预览、新Host15组、旧组合Host15组、普通交付36条（独立包24、Studio12）通过。当前源码完整Rust重跑1919通过/0失败/225ignored；原TS4、标准lint188及两项SDK旧失败保持，性能与设备资格独立。

N16-01见[组合合同](contracts/N16-01-SAVE-EVOLUTION-DEBUG.md)与[验收](../../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)。Studio显式选择`native-save-evolution-source-debug/1`，复用原`native-script-debug/1`真实VM和停止身份；已声明项目从当前场景初态/Tick调试，无需删除release/兼容表。Host只持选择、会话与只读回执；Compiler仍准入完整保存源，Application独占普通存档迁移，Runtime独占真实事务/调用栈，Servers/Platform无新增玩法或调试状态。原默认Host拒绝保持；新组合在读写槽位或场景替换前拒绝。源/release更改要求重编译重启。三桌面完整Electron21组/9次普通预览、Host15组、普通交付36条（独立包24、Studio12）及实际玩法保存/加载/场景操作3项拒绝通过。原9398检查未改，2704 native/2507测试输入及工具身份未变时复用Rust1914通过/0失败/225ignored；本轮未重跑Rust。原SDK摘要/操作表两项失败、TS4和项目标准`npm run lint`范围188条保持。

N15-07见[端到端合同](contracts/N15-07-END-TO-END-DELIVERY.md)与[验收](../../artifacts/engine-product/N15/07-e2e-delivery/acceptance.json)。同一项目串联64操作/32文件事务、完整9部件/4clips角色、八关卡及入口/目标场景、动态prefab、暂停与既有动画音频、64格背包/32任务、源码断点和两版显式进度迁移。源码调试在未选入演进时运行，之后通过实际审阅选入；不宣称两种模式可同时组合。SourceEditor重复声明已清退，规范SDK文本成为语言服务唯一源。三桌面各自保存源、普通运行和独立包身份逐项对应；失败输出清理、原档保留、重建、冷恢复和退休均有证据。原9393检查未改，Rust1914通过/0失败/225ignored仅在2704 native和2507原测试输入、工具完全相同时复用，未冒称本轮重跑。原SDK摘要/操作表两项失败、TS4及全仓lint188（Workbench3为其子集）保持。

N15-06见[显式存档演进合同](contracts/N15-06-SAVE-EVOLUTION.md)与[验收](../../artifacts/engine-product/N15/06-save-evolution/acceptance.json)。新/7包装原完整存档和同提交点进度；同版本仍走原精确恢复，跨release仅按精确白名单迁移背包/任务字段、数组项和默认值，目标World/行为/solver/动画/音频/UI/Tick重新创建。资源身份必须不变，加载不改写旧槽；未知版本、坏数据/资源/迁移、预算、取消和过期候选拒绝。旧/1至/6不隐式迁移。36条新普通路径、30条原普通回归及48项原无头组合通过；Rust1914通过/0失败/225忽略，9378原检查输入未改。受控Runtime/源码调试对选入项目明确拒绝；任意World跨版本迁移、资源remap、迁移链、完整非Windows Electron制作和语言服务/刷新缺口仍独立。原Guest SDK摘要、Composition操作表、TS4、Workbench lint3及历史失败保留；扩大范围的全仓lint另有188条冻结源码同样可复现的问题，不能把定向3条当成全仓总数。

N15-05见[源码调试合同](contracts/N15-05-SCRIPT-DEBUG.md)与[验收](../../artifacts/engine-product/N15/05-script-debug/acceptance.json)。原源SHA/行列/site、会话/停止/Tick/system/行为对象代际绑定；暂停保留未提交Tick，单步不重放前缀。只读取词法基本值，不遍历getter/Proxy；对象明确opaque，超量OMITTED。源码变化重编译重启，取消和异常保持原事务/退休。三桌面30条新旧普通路径、48项无头组合、实际Host/MCP及旧调试通过；Rust1905通过/0失败/225忽略。完整栈、任意表达式、step-over/out、保状态热更新、跨场景调试和帧Profiler未实现；既有Monaco内置SDK声明缺getState/setState提示问题仍独立，不能用运行成功冒充语言服务完成。SDK冻结摘要/操作表、TS4、Workbench lint3和历史失败保留。

N15-04见[结构化进度合同](contracts/N15-04-STRUCTURED-PROGRESS.md)与[验收](../../artifacts/engine-product/N15/04-structured-progress/acceptance.json)。64格背包、32项任务、嵌套目标；continue全部携带、restart按根策略、new_game用目标默认值，精确读档不迁移schema。深度、节点、数组元素、UTF8文本和JSON字节独立限制；新版本不再使用标量转换的32字节/节点估算。25文件实际审阅/取消/事务、Monaco保存/构建按钮、同一88文件源三桌面30条新旧普通路径及48项无头检查通过；Rust 1900通过/0失败/225 ignored。Mac原TMPDIR链接路径导致新旧测试拒绝，任务真实目录复验通过，原失败保留。嵌入式无头磁盘存档仍要求调用方选择保存场景；普通Application从目录自动恢复，单独实测。SDK冻结摘要/操作表、TS4、历史失败及性能/设备资格不由本项转绿。

N15-03见[动态行为合同](contracts/N15-03-DYNAMIC-BEHAVIORS.md)与[验收报告](../../artifacts/engine-product/N15/03-dynamic-behaviors/acceptance.json)。两项模板、128活实例、累计640次创建；逐Tick结构/生命周期/事件单独观察，未提高原256边界。父子次序、禁用、同ID跨模板新代、旧引用、精确恢复与伪造来源拒绝、暂停、饱和、失败/取消/不配合退出通过。普通创建、Scene与物理prefab统一来源提交，静态预枚举和零实例全局兜底仅在新合同清退，旧/1/2保持。完整Rust 1890通过/0失败/225 ignored；Windows完整审阅/Monaco/构建按钮、三桌面30条新旧普通路径与24项无头检查通过。历史检查与本轮400ms回放在冷读档期间的输入拒绝、旧源码证据拒绝均保留；最终三桌面功能探针显式采用2000ms读档后松开，原400ms探针及43个断言保持；400ms时序覆盖继续单列。新源复验不替代完整非Windows Electron制作或性能/设备资格。

N15-02见[暂停组合合同](contracts/N15-02-PAUSE-COMPOSITION.md)与[验收](../../artifacts/engine-product/N15/02-pause-composition/acceptance.json)。完整输出域映射、同事务双时钟、冷读档及重复恢复、跨域拒绝和失败回滚已验证；清退新合同下全局跳过/统一时钟及全时钟即controller actor的假设。Rendering新增普通资源投影校验登记公开API门禁，原资源/hash断言和检查接口条件保持。完整Rust 1880通过/225 ignored，Compiler/合同/Control各3/3、实际源码守卫4/4和当前声明5组通过；原7031检查仅附加新模块，11个原测试体/68断言保持。TS4、Workbench lint3、SDK冻结表、历史P64/GPU/静态矩阵等失败分别保留。非Windows完整Electron制作留N15-07，人工听音、实体输入和性能不由功能证据代替。

N15-01落点见[制作容量合同](contracts/N15-01-AUTHORING-CAPACITY.md)与[验收](../../artifacts/engine-product/N15/01-authoring-capacity/acceptance.json)。contracts持纯版本；Workspace持来源、单事务/历史与批准身份；Host/worker选择可信档位并取消退休；UI完整展示与确认；Runtime/Servers/Platform没有新增制作状态。新合同的固定16/16和528审阅封套已替换。29项定向检查、原Control3/3、当前声明5组和实际依赖4/4通过；P64历史对照仍2/3，ADR0029漏列Animation边已补。原7022检查文件及2688 native完全不变，Rust1873通过/225ignored仅按2491输入复用，未重跑。Linux/macOS本轮为普通Studio服务证据，完整Electron制作留N15-07。

实施前[制作限制核查](GAME-CREATION-LIMITS-AUDIT.md)记录真实准入复核与实施顺序。17个小编辑仅1413字节仍被数量拒绝，179字节结构化进度因schema不支持被拒绝；Behavior/2依赖预声明对象绑定，暂停与高级动画/菜单音频未接通。资源分类已修复的旧失败不重复施工。该段记录实施前审计；后续N15-01/02的实现与功能资格见文首，性能资格仍未提升。

N14-07落点见[离线交付合同](contracts/N14-07-OFFLINE-DELIVERY.md)及[验收](../../artifacts/engine-product/N14/07-offline-delivery/acceptance.json)。项目源/DocumentSession持制作身份，Compiler/Resources准入闭包，Build独占输出/归档/回执，Player沿用唯一Application/Runtime，Servers/Platform职责未迁移。Development无过滤复制诊断的旧路径已清退；私有元数据排除，正常诊断和原预算/失败退休保留，TypeScript排除说明明确诊断例外。原生2688份完全未变，完整Rust1873通过/225ignored仅按2491个原输入哈希复用，未重跑。原TS4、Workbench lint3、Control2/3、SDK/组合、R17恢复1/2和历史GPU/静态矩阵/来源/刷新失败保留；P64-02旧文档声明对比在冻结前后均2/3，实际依赖守卫与层级门禁通过，原断言不改。

N14-06落点见[保存恢复合同](contracts/N14-06-SAVE-RECOVERY.md)及[验收](../../artifacts/engine-product/N14/06-save-recovery/acceptance.json)。制作源/DocumentSession、事务历史与游戏存档身份分开；部分写入失败只退休本次临时文件，保留主要错误与清理错误；POSIX首次保存创建锁父目录。Runtime/World持游戏状态，Application验候选，Storage持版本容器，Platform持I/O；不新增存档owner或跨修订回退。RenderOwner保留未消费替换回执中的真实painter退休证明，后续租约失败不能借用旧证明。三桌面均验证场景/玩法/动画/UI/项目字体与资源画面；原短重放在交接屏障中仍拒绝，新的普通功能场景留出交接区间，不视为性能通过。原检查不改；本轮原生源码变化，完整Rust重新执行，结果绑定验收来源。

N14-05落点见[预览与调试合同](contracts/N14-05-PREVIEW-DEBUG.md)及[验收](../../artifacts/engine-product/N14/05-preview-debug/acceptance.json)：项目源与DocumentSession保持制作权威；Runtime持唯一活跃会话，Host持有界诊断和退休，Studio只显示身份/观察及录制回放回执。普通编译位置不再被worker丢弃；无位置显式UNAVAILABLE。MCP hostDebug与游戏SDK分开，断点/watch/保状态热更明确拒绝且不分配owner。现有语义记录/独立回放接入真实UI，无期望哈希保持NOT_RUN；普通预览与受控调试保持独占。项目关闭/切换/退出等待两种owner，旧停止状态不遮挡当前调试。三端各8组合同、4组新普通路径、原4路径/4拒绝及7项预览测试通过；1528份原检查未改。2687份native及测试哈希未变，复用上一轮完整Rust1871通过/0失败/225ignored；本轮未重新执行完整Rust。

N14-04落点见[UI与项目资源合同](contracts/N14-04-UI-RESOURCES.md)及[验收](../../artifacts/engine-product/N14/04-ui-resources/acceptance.json)：项目源持字体/catalog/动作与状态绑定，DocumentSession持唯一草稿。Compiler准入冷资源闭包，独立UI Host组合Text排版/CPU缓存与UI布局，Presentation消费原生字形输出；普通Rendering仍持GPU图集，Platform仅提供I/O事实。显式catalog/6清退独立编辑只接受/5和强制固定字体的分支，原/5合同保持。字体与绑定通过既有源编辑器保存并重新预览；草稿不运行World，按钮→玩法→HUD沿普通Interaction/Runtime链。41项旧UI检查、三桌面普通新旧路径和完整Rust1871通过/0失败/225ignored；1524份旧检查文件逐字保持。

N14-03落点见[场景与玩法组装合同](contracts/N14-03-SCENE-GAMEPLAY.md)及[验收](../../artifacts/engine-product/N14/03-scene-gameplay/acceptance.json)：项目源持场景/Prefab/运行定义，DocumentSession持草稿，SceneAuthoringService与冷源关系帮助器准备有界候选，WorkspaceTransactions持来源守卫、完整候选视图、历史与恢复。显式复制运行场景接原命令/UI，场景及文件树重命名同步有类型的清单/入口，引用中删除与过时来源明确拒绝。原JSON格式算法已提为唯一共享实现；旧单入口修补、逐文件候选视图和文件树绕行已替换。Runtime/World仍独占交接、生命周期、暂停状态，Servers/Platform无新增权威。24项定向检查、实际制作6组、每桌面新双Host2条+旧入口4条/拒绝4条及无头6阶段通过；2685份原生源码未改，原完整Rust证据仅按身份复用，1515份既有检查文件逐字未改。

N14-10实际落点见[游戏暂停合同](contracts/N14-10-GAME-PAUSE.md)：Runtime TickState持唯一暂停、玩法Tick、路由修订及有界待事件；World持组件/结构，Interaction持物理来源与释放屏障，Presentation将提交时钟映射到既有动画/音频输出锚。Application保留调试/OS控制，Host只接线，Servers/Platform不新增游戏暂停权威。新合同下无条件推进玩法、全局Tick充当玩法时钟及持键重放分支已原位替换；未选择的新旧有效合同仍受支持。[本轮验收](../../artifacts/engine-product/N14/10-game-pause/acceptance.json)绑定2685份原生/1622份Host源码，每桌面16项普通双Host、4项旧入口拒绝及21项无头场景通过；完整Rust通过，376项Runtime、261原库身份及225ignored保持。SDK冻结表原3项名称差异加本轮显式新增2项，原断言不改。高级动画与暂停混用、活动分区/网络、移动/Web新合同明确拒绝，完整制作和性能/设备资格仍独立。

N14-09实施落点见[行为生命周期合同](contracts/N14-09-BEHAVIOR-LIFECYCLE.md)：显式Behavior/2的对象槽与自身状态组件经Compiler准入；World的`native_components/lifetimes.rs`持对象事实，Runtime的`behavior/lifecycle.rs`持阶段与调用计划，`TickState.behavior`持提交/存档投影。共用原SystemCall、VM、事务和Host恢复链；旧Behavior/1保持。[本轮验收](../../artifacts/engine-product/N14/09-behavior-lifecycle/acceptance.json)记录10项新增生命周期测试、365项Runtime测试及完整Rust回归通过，261原库身份与225ignored保持；每个桌面12项普通双Host场景、4项旧入口拒绝及15项无头场景通过。原TS4、SDK冻结表和Control夹具失败不改判。

N14-02实际落点、职责及清退见[完整角色合同](contracts/N14-02-CHARACTER-AUTHORING.md)，证据为`artifacts/engine-product/N14/02-character-authoring/acceptance.json`。Host按核验来源选择既有有界制作profile；Studio修正完整资源审阅、大文档读取与原始动画GLB分类，保持旧格式/预算/来源与批准门禁。完整9部件、10图片、4clips及普通Player/Studio、存读档/重开/回退/退休通过；2669项原生源码未改，不新增Servers/Platform状态或推导性能资格。

N14-01实际落点与清退：[交接合同](contracts/N14-01-SOURCE-HANDOFF.md)。DocumentSession持草稿/代际/回执，协调器持单次操作，Host核验路径/hash并沿原Compiler准备；普通按钮直发分支已清退，运行独占不再误拦截制作保存。Windows Electron10、普通新建2D/3D双Host4及导出Player2通过；TS4与Control夹具预算失败保持，后者恢复旧registry亦复现。目标环境、性能和设备资格独立。

## N14 运行顶层调整（08/09/10有界完成）

[运行侧08–10合同](contracts/N14-RUNTIME-GAMEPLAY.md)补充完整游戏流程：场景切换有界交接，Behavior共享定义与独立实例状态，玩法暂停和控制暂停明确分层。08已接入显式标量进度：Runtime TickState持事务状态，Application复用单候选准备/安装，不存可写进度；09按Behavior/2、10按native-game-pause/1完成三桌面有界验收。原GameSession/ExecutionOwner、WorldRuntime及提交投影主干继续复用。

| 边界 | 状态归属与交付 |
| --- | --- |
| 场景与状态 | Runtime提交交接意图 → Application按来源/票据准备 → 安全点安装；进度进入目标Runtime TickState，Application只留有界操作元数据 |
| 行为实例 | World持组件/对象代际/有界事实；Runtime Behavior持阶段、共享VM与受限回调，Scene持成员；回调失败沿原事务及failed-session规则处理 |
| 暂停与输入 | Application控制OS/调试调度，Runtime TickState持游戏暂停与gameplayTick；Interaction路由语义输入，Runtime复验；Presentation的显示版本决定点击身份 |

运行08→09→10后汇合制作03/04/05/06和最终07；01/02及独立前期制作可先行。新旧语义、普通运行、完整制作、性能、设备与环境证据分别判定，旧版本不因新合同出现而失效。


更新：2026-11-15。唯一计划修订122。CA01已按只读辅助合同关闭系统元数据与动作支持不一致：UI持文档/选择，Interaction持焦点/IME，Platform持只读系统投影及原生拒绝；原键盘/IME编辑保持。三桌面同源普通Player／Studio服务路径通过，完整辅助编辑仍未实现，Mac外部AX仍NOT_RUN。N12十二项、N13七项原有界完成状态不变，N13-02/08/09/11仍IMPLEMENTING且A1 NOT_RUN；其他代码缺口、环境NOT_RUN、性能/设备资格分别保留。 见[CA01合同与验收](contracts/CA01-ACCESSIBLE-TEXT-CONTRACT.md)及[能力审计](N12-N13-CAPABILITY-AUDIT.md)。

N12-10实际实现与验收见[渲染功能档位合同](contracts/N12-10-RENDERING-TIERS.md)：Platform报告设备事实，Rendering持base/enhanced选择、可选效果/预算及代际历史，Application验证项目目录闭包；上层只提交参数及读取语义结果。两档与low/medium/high独立，降级必须显式声明，required不可降级。复用原曝光/空间光照和通道所有者，普通双Host/双View与真实离屏像素通过；仍不代表低端兼容后端、性能或设备矩阵通过。

N12-09实际实现与验收见[音频路由与空间声像合同](contracts/N12-09-AUDIO-ROUTING.md)：Audio Server持有界总线图、低通历史、PCM游标/租约和立体声像；World Systems持有权限的意图、逻辑时钟与提交校验，Presentation只交付提交行，Platform仅持设备/格式/代际。显式audio/3接普通双Host，新选择清退原逐声部总线增益分支，原版本保持。固定PCM/模拟端点证据与人工听音、实体设备和性能资格分开。

N12-08实际迁移与验收见[二维导航与有界避障合同](contracts/N12-08-NAVIGATION-2D-AVOIDANCE.md)：Navigation Server持XY多边形/洞、路径及有界避障/表面查询；World Systems持语义绑定、权限和统一物理意图；Physics持最终碰撞/pose，Runtime持Tick/暂停/存档安装，Platform无导航状态。新版本接入普通2D/3D双Host，旧3D专用Systems与2D空提交路径已替换，原版本入口和断言保持；规模性能与设备资格独立。

N12-07实际迁移与验收见[复合碰撞体与关节合同](contracts/N12-07-COMPOUND-JOINTS.md)：Physics Server独占几何/关节连接/求解器与检查点，World Systems持语义绑定/两端权限/待提交意图，Runtime持Tick与失败隔离及存档组合，Platform无物理状态。2D/3D固定、铰链、定距与1–16子形状已接普通双Host。旧重复Collider构造清退；新旧源/检查点显式分版，关节预制体/流式端点等明确拒绝；性能和设备资格独立。

N12-06实际迁移与验收见[设备输入合同](contracts/N12-06-DEVICE-INPUT.md)：Platform持原生设备/连接代际/振动与触摸身份，Interaction持死区/动作映射修订/按下态及语义记录，UI/Presentation持可见导航与布局，Host组合，Runtime/World只接收语义输入。Interaction新增对Platform API的单向依赖，不依赖Driver；原release已统一为多来源恢复及有序fence。普通双Host通过；实体手柄/触摸/振动NOT_RUN，虚拟键盘Unsupported，性能/设备资格独立。

N12-05实际落点与验收见[Rendering字形图集合同](contracts/N12-05-GLYPH-ATLAS.md)：Text保留不可变alpha/字体与CPU租约，Presentation/UI保留布局/裁剪与View状态，Rendering独占设备页/槽/范围缓冲/批量上传/完成租约，Platform仅提供设备/队列事实。原独立字形GPU分配已清退；六幅原路径画面零差异，普通双Host文字/输入通过。性能、物理显存和设备矩阵仍独立。

N12-04实际迁移与验收见[项目字体与基础复杂文字合同](contracts/N12-04-PROJECT-FONTS.md)：Resources持不透明校验字节，Text持不可变字体/回退、OpenType/BiDi排版与CPU字形，UI持布局/选择，Rendering消费定位字形。普通Player及Studio项目预览已验证；独立UI编辑器仍用旧版本。N12-05已接入图集；扩展排版和性能/设备资格单列。

N12-03实际代码、迁移及验收见[窗口与输入生命周期合同](contracts/N12-03-WINDOW-INPUT-LIFECYCLE.md)：Platform提供OS事实与设备操作，Interaction持输入会话，UI/Presentation持文档/选择和View状态，Application持暂停/恢复策略，Host按窗口身份路由和退休。普通双Host单/双窗口已验证；物理IME、混合显示器DPI、其他平台与性能/设备资格不由本轮功能测试推出。

N12-02实际迁移、状态和调用见[系统与提供者实施合同](contracts/N12-02-SYSTEM-PROVIDERS.md)：Platform独占文件/流/锁与系统位置，Resources负责CPU读取/身份/预算，Storage负责容器与顺序，Application负责捕获与候选安装；同一上层已验证本机和有界流，普通Host保持本机选型。

N12-01当前证据与调用边界见[能力档案实施合同](contracts/N12-01-CAPABILITY-PROFILES.md)。Platform只报端口/设备事实，Servers声明有限领域合同，Compiler只验证并携带需求，Application依据可信安装档案做最终准入；原SDK、领域验证和预算仍有效。

N11-16来源结论：N11-16已关闭AR04 Rendering inspection门禁覆盖缺口：17入口绑定条件属性、85种移除/放宽/伪装变异拒绝、51项普通release编译正反例通过，原35项控制与全部原断言保留。实际29包/187负例、八组原28领域用例及新跑普通Player/Studio各51/51通过。完整Rust经源码/输入/二进制哈希一致后复用1668成功/0失败/220原ignored；N11-16未改运行实现。详见[N11-16验收](contracts/N11-16-RENDERING-INSPECTION-GUARDS.md)。N11-01–16已完成限定架构验收；性能、设备和完整产品资格独立，当时下一项N08-09。

阅读范围：以下N11各阶段计数、失败和“下一项”均属于当时来源；当前规划以本页首段、能力补齐方案及唯一计划为准，既有架构验收以N11-16合同为准，原N11-15三项关闭记录及AR04漏检证据保留。
## N11-12 阶段总验收（2026-11-12，历史来源）

N11-12 已完成完整分层的来源绑定总审计。M01–M21 均核对实际声明/字段、生产消费者和 Cargo 依赖：29 个登记包、93 个既有依赖负例，500 条已登记旧路径（含目录和中间迁移位置）不再存在；原 N11 基线中的 578 个 native 文件已离开旧路径。修正唯一计划中 M11/M14/M17/M19 的 16 处滞后位置。N11-12 没有改变运行实现、线程拓扑、公开 SDK、画质、预算或外部依赖版本。

在当前同一 Iris Xe/Vulkan 设备、1920×1080、DPI 1.5、实际 Immediate surface/latency 1、high 和原 Frontier 负载下，重跑 N11-01 冻结 release 与 N11-11 最终 release。两者均使用当前同一 Host/编译器，因此该对照只隔离原生版本，不代表整个历史 Host 的前后比较。两端各两组 AB/BA，共 8 个普通样本，每个 79.5 秒且原 51/51 通过；另 4 个 tails 诊断样本也逐个通过原业务检查。冷启动/前 5 秒、5–30 秒暖态、暂停、恢复、三次保存及读档分别报告；实际进程与受跟踪资源全部退休。真实生命周期控制/场景替换/关闭通过；同一 Frontier 包的无头 180 Tick、两次语义输入在新旧二进制中按原断言验证：独立会话 ID 合法且不同，其余输出 JSON 完全一致。

成本核对完成不等于无退化或性能通过。四组普通配对中有 402 个分项上升，均逐项标 `FAIL_OBSERVED_INCREASE`；两组诊断另有 253 个分项上升，未与普通结果混算。这是同条件短窗观察，不能据两次配对认定因果或显著性。每阶段 CPU/GPU 的 p50/p95/p99/max、输入因果、队列、解码/上传及计数在机器报告中保留，未用平均 FPS 抵消尾部。

CPU 帧执行时长含等待，GPU color-pass span 不等于完整提交或 active time；诊断的分配/复制调用数只覆盖实际命名计数点和保留尾部，资源读取有界记录按同一 recorder epoch 归窗。全局 allocator、总堆峰值、驱动总 VRAM、完整资源首屏、物理输入到光子未测，不能填零；每阶段未保留细节明确列出。冷启动是新进程而非清空 OS 缓存。N08 稳定 60Hz、240FPS、60 分钟/长期内存、最低设备矩阵、192 DPI、人工听音和第二实体音频设备资格均不由本轮建立。

原源码未变，复用的完整 Rust 和 ADR 0029 门禁逐输入哈希复核：Rust 1,634 项为 1,411 PASS、4 原 FAIL、219 原 ignored；当前 14,499 条断言及历次迁移映射保留。原架构门禁失败、音频既有非确定性记录和设备暂缓仍独立开放。下一项由唯一计划指向 N08-09，未在本步启动其余性能施工。

[分项合同与证据](contracts/N11-12-OVERALL-ACCEPTANCE.md)。下方旧阶段的“下一项”是当时记录；N11结案时曾指向N08-09，当前能力施工入口与独立性能入口以页首和唯一计划为准。


历史N11实施指令（2026-11-11，仅适用于已登记N11范围）：用户已授权从 N11-01 冻结实际职责/依赖/行为基线并按计划逐步重构，普通路径验证后清退旧实现。当前施工与验收状态以唯一计划的 architectureRevision.currentTask 和各项证据为准。原 C11-A1 交付和 N08-09 性能资格保留独立归属，验收只按新证据更新。

更新：2026-11-12。本文是 [ADR 0035](../architecture/0035-layered-engine-composition-servers-platform.md) 的目标设计；N11-01–15 已完成来源限定迁移、总审计和指定遗留修复，性能与设备资格独立开放。实际起点、目标文件、顺序和清退见[代码组织](ENGINE-CODE-ORGANIZATION.md)；N11-01–12 按[唯一计划](ENGINE-PLAN.json)逐步实施；先取得同源基线，再迁移和清退。历史验收范围不扩张。

当前实际结构已包含 `platform/api`、`platform/drivers`、`servers/{physics,navigation,animation,resources,rendering,text,audio,storage,networking,media}` 、`ui-host` 和 `engine-runtime/src/systems`。平台提取按 N11-02 证据验收；模拟分层已按 [N11-03 合同](contracts/N11-03-SIMULATION-SYSTEMS.md)完成本步验收，既有失败保留。N11-04 的 CPU/GPU owner 已分离：通用 Resources 为独立库，领域 `content` 与 `render_resources` 已随 N11-05 迁入 Rendering，验收见 [资源生命周期合同](contracts/N11-04-CPU-RESOURCE-LIFETIMES.md)。N11-08/09/11 已落实 WorldRuntime、Presentation/View 与 Application；现有实现范围见各合同，目标能力和性能资格不由目录迁移自动完成。

## 完整目标结构

实线表示主要业务调用或数据流；虚线表示创建、注入与生命周期协调。图不规定线程，不表示每个框必须独立建库；Core 为各域共享基础，图中省略重复依赖。

```mermaid
flowchart TB
  Product["Studio / 独立 Player / 工具入口"] --> App["engine-application · GameSession<br/>启动、暂停、替换、失败、关闭"]
  Content["Game IR / SceneDefinition / Prefab / 脚本资源"] --> Admission["编译与准入"]
  Admission --> Scene["Scene Composition"]
  subgraph Upper["上层组合与运行"]
    Scene --> Runtime["WorldRuntime<br/>阶段、逻辑时间、输入、事务、提交"]
    Interaction["Interaction<br/>设备状态、焦点、当前可见 UI 命中"] --> Runtime
    Runtime --> Behavior["Behavior / RuleExecutor"]
    Runtime --> Systems["World Systems<br/>意图转换、后端绑定、结果写回"]
    Behavior --> World["World<br/>对象、组件、关系、玩法状态"]
    Systems --> World
    Runtime --> Commit["版本化 Commit / 可靠事件 / 自有检查点"]
    Commit --> Present["Presentation<br/>投影绑定、Views、派生 UI、显示插值"]
  end
  subgraph Servers["领域 Servers · 常驻状态和批量 API"]
    Sim["Physics / Navigation / Animation"]
    Render["Rendering<br/>RenderScene、资源策略、裁剪、通道"]
    Audio["Audio<br/>声部、时间线、混音"]
    Text["Text<br/>字体、排版、CPU 字形"]
    Resources["Resources<br/>内容版本、读取、CPU 租约"]
    Storage["Storage<br/>容器、作业、结果、同槽顺序"]
    Network["Networking<br/>帧、握手、epoch、顺序与协议预算"]
    Media["Media<br/>视频解码、CPU帧代际、独立播放时钟"]
  end
  Product --> MediaHost["可信Host媒体组合<br/>显式授权、主视图交付、场景退休"]
  MediaHost --> Media
  Media -->|"不可变CPU帧"| MediaHost
  MediaHost -->|"有界帧/清除命令"| Render
  Media -->|"摄像头端口"| API
  Systems --> Sim
  Sim --> Systems
  Present --> Render
  Present --> Audio
  Present --> Text
  Present --> Resources
  Present --> Sim
  Commit -->|"自有捕获"| Persistence["应用 Persistence / Replacement<br/>来源、附件、候选与安装"]
  Present -->|"版本化自有显示附件"| Persistence
  Persistence --> Storage
  Storage -->|"实际 I/O 结果"| Persistence
  App -->|"显式联网会话泵送"| Network
  Network -->|"已准入快照/意图"| App
  App -->|"Tick边界输入"| Runtime
  Commit -->|"成功提交的有界复制输出"| App
  Persistence -->|"输入准入 / 候选安装"| Runtime
  Render -->|"实际显示的视图凭据"| Interaction
  subgraph Platform["Platform"]
    API["platform/api<br/>设备 / OS 中立契约"]
    Drivers["platform/drivers<br/>window / graphics / audio / camera / files / TCP / wait"]
    API --> Drivers
  end
  Render --> API
  Audio --> API
  Resources --> API
  Storage --> API
  Network -->|"有界字节端口"| API
  Drivers -->|"标准设备事件"| Interaction
  App -.-> Runtime
  App -.-> Present
  App -.-> Interaction
  App -.-> Servers
  Product -.->|"Host 注入设备能力"| Drivers
```

Presentation 到模拟服务组的调用仅限 Animation 的独立显示采样上下文，不能直接查询或修改权威 PhysicsWorld / NavigationWorld。上图 API → Drivers 表示运行时经注入端口调用；编译依赖恰好相反：drivers 实现并依赖 api，api 不导入 drivers。允许的领域可依赖 Resources 的只读租约，不能反过来让 Resources 依赖全部领域。当前 Text 的生产依赖只有 Core 与登记的 CPU 库，字体和 CPU 字形由 Text 自持，并不调用 Resources。

Game IR 和源资源是创作权威；WorldRuntime 是会话运行权威。Studio 负责创作与外部控制，普通 Studio 和独立 Player 共用原生应用装配。无头 WorldRuntime 不依赖窗口、GPU、音频设备、文件 I/O 或 OS 墙钟。

## 上层模块、状态及允许的调用

| 模块 | 职责与唯一状态 | 调用关系及边界 |
| --- | --- | --- |
| 应用 GameSession | 会话生命周期、替换操作身份/票据、执行所有者控制端口 | 协调控制和退休；不保存 WorldRuntime，不中转每帧数据 |
| 应用 ExecutionOwner | 一个 WorldRuntime、准入来源及 Presentation 已提交读模型/投影组合 | 保持推进→提交→读模型→投影的原顺序；不接触 World/VM/设备内部 |
| Scene Composition | 定义实例化、Prefab 覆盖、语义引用解析、卸载规则 | 在 Runtime 结构变更安全点修改 World；实例成员表归 World，不另建 SceneTree 存储 |
| World | 对象、组件、索引、关系、可保存玩法状态、SceneInstance 成员 | 由 Runtime 及受许可 Behavior/Systems 访问；不依赖 VM、服务、窗口 |
| Behavior / RuleExecutor | VM 模块、回调注册、规则权限与执行预算 | 通过同一 GameContext/阶段执行；持久玩法变量进入受管理状态，不藏在不可恢复 VM 全局中 |
| World Systems | 对象语义 ID 到内部服务句柄的绑定、待执行意图、写回规则 | 批量调用 Physics/Nav/Animation；把后端输出写回 World；不承担 OS Driver 职责 |
| WorldRuntime | 逻辑时钟、RNG、输入/事件顺序、阶段许可、事务、提交身份、失败与恢复 | 组合唯一 World/VM/Systems；服务求解与输出准备不在此重复实现 |
| Presentation | 已提交读模型、对象到输出服务的绑定、Views、显示插值、派生 UI、消费者版本 | 向 Rendering/Audio/Text/Animation 提交变化；只读提交数据，不能借实时 World/VM |
| Interaction | 物理按下/捕获、焦点、悬停/滚动、最后实际显示的命中视图版本 | 设备事件转语义动作；玩法动作回到 Runtime 复核，本地反馈可直接更新 View |

原 runtime::session::GameSession 已在 N11-08 更名为 WorldRuntime；N11-11 的应用 GameSession 已从宿主提取冷生命周期控制。单个 ExecutionOwner 组合唯一 WorldRuntime 和既有投影，旧 NativePlayer 实现已删除，二者不持重复运行权威。

对象级 Behavior 已在 N11-08 以 native-object-behavior/1 实现：编译准入验证 system→object 绑定，Runtime 的 BehaviorSource/BehaviorBinding 在既有阶段执行并提供 ctx.behavior；typed components、instantiatePrefab/spawnTyped 和 systems 回调继续复用。当前持久行为状态仍按声明的 schedule entry 管理，实例状态放入组件，模块局部量逐 Tick 重建；没有独立对象 VM 或任意脚本实例生命周期。Scene 的 CPU 模板、物理模板/分区组合限制继续按 N11-08 合同。

## Scene、World 与 View 的含义

| 名称 | 所属与生命周期 |
| --- | --- |
| SceneDefinition / Prefab | 经过准入的不可变内容；Resources 提供版本与租约 |
| SceneInstance | World 中实例身份、成员和卸载范围；不等同物理/渲染场景 |
| World | 同一会话的玩法世界；可以容纳多个 SceneInstance |
| PhysicsWorld / NavigationWorld | 服务的计算上下文；绑定由 World Systems 管理 |
| RenderScene | RenderingServer 的常驻绘制对象/材质/空间状态；从提交及资源重建 |
| View | Presentation 的相机显示选择、视口、DPI/UI 上下文；一个 World 可以有多个 View |

实例所有权/卸载关系、变换父子关系、业务引用分别定义。现有 ObjectGraph 的 parent/enabled/visible 语义在迁移前冻结；不能仅因换目录悄悄改变继承行为。多实例/多 View 是目标能力，支持范围须由 N11-08/09 的实际场景证明。

## Servers 与 Platform 的边界

| Server | 拥有的状态与计算 | 不拥有 / 设备边界 |
| --- | --- | --- |
| Media | 单输入源、解码、有限CPU帧、代际/序号、独立视频时钟 | Platform持原生摄像头；Rendering持纹理；Host持授权与场景寿命。不依赖World、Runtime或Rendering，不保存外部画面 |
| Physics | 2D/3D 刚体、碰撞形状、求解器、接触缓存、查询与真实后端检查点 | 不读 ECS；动态姿态在求解阶段产生，System 在提交前写回 |
| Navigation | 导航地图、路径查询、请求和结果版本 | 不直接驱动物理求解器；运动意图由 Runtime 系统衔接 |
| Animation | 采样/混合/控制器评估、骨架缓存；权威与显示分别建上下文 | 玩法时钟归 Runtime；显示采样不能再次推进根运动/事件 |
| Rendering | RenderScene、实例/材质、可见性/LOD、阴影/水面/通道、GPU 动画和语义资源退休 | 平台只建设备/队列/Surface、执行提交及报告实际完成，不判断角色或场景规则 |
| Audio | 声部、播放时间线、事件去重、空间处理、混音与游标 | 设备格式、设备流、回调与断开归平台；音频回调不执行文件解码/世界逻辑 |
| Text | 字体内容、排版、测量与 CPU 字形缓存 | UI 布局仍归 ui；字形图集/GPU 上传归 Rendering；N12-04基础水平OpenType/BiDi与显式字体回退已实现，完整高级排版仍未承诺 |
| Resources | 内容身份/版本、加载去重、共享 CPU 租约、容量与取消 | 领域解码归消费者；GPU 语义缓存归 Rendering；实际读写归平台 |
| Storage | 存档容器、校验/编码、同槽作业、I/O 结果和幂等回执 | Runtime 捕获/恢复；Presentation 的可选历史自有捕获；应用协调候选安装 |

平台 window/input 管 OS 窗口、DPI、原始事件；graphics 管实例、设备、队列、Surface、能力、device generation 与完成；audio 管设备/流；files 管句柄、锁、限长读写、同步、原子替换；wait 管唤醒和期限等待。它们不持有游戏会话语义。

渲染端私有 gpu_wgpu 可使用 wgpu 创建算法所需管线/缓冲；平台提供设备上下文及完成依据。资源“为什么分配、用多久、何时可逻辑退休”由 Rendering 决定，“设备何时真正用完”由后端报告。禁止把所有 wgpu 调用一律搬到 Driver。

## 主要调用链

1. **启动**：运行包 → 准入 → 应用 GameSession 装配 → Resources 就绪定义 → Runtime 实例化场景/绑定服务 → 首次 Commit → Presentation 建立输出绑定。每个所有者取得自己的状态，应用只保留必要控制端口。
2. **正常推进**：设备事件 → Interaction → Runtime 输入准入 → Behavior → Systems → 服务批量计算 → 写回/校验 → Commit。Rendering、Audio、Storage 独立消费各自数据；模拟不等待无关窗口/GPU 工作。
3. **创建和销毁**：Behavior 提交结构意图 → Runtime 安全点修改 World/服务绑定 → Commit 创建/删除输出绑定 → 服务退休 → 设备完成后释放在途资源。不能每次生成对象重建全部服务。
4. **保存和恢复**：Runtime 捕获/编码完整声明范围的自有检查点 → Host 组合来源与显示附件 → Storage 容器编码/Files 写入 → Host 将实际结果再准入。恢复先校验候选内容/World/服务上下文及输出候选，再由应用按版本协调安装/旧代际退休；部分输出失败不伪称外部 I/O 或已提交世界回滚。
5. **设备失效**：Driver 报告代际失效 → 输出所有者停止旧代工作/退休 → 创建设备 → 用仍有效的 CPU 租约和最新兼容提交重建。继续、暂停或终结玩法由 Runtime/应用政策决定，设备回调不直接写世界。

## 效率约束

- 同所有者直接借用与批量调用；跨所有者只传必要自有数据/只读租约。分层不增加 JSON、全场景复制或无条件队列。
- 常驻 World/服务上下文；按成员、内容版本和依赖 dirty 更新。热路径避免重复解析/准入、临时 String/Vec 和全表扫描；采用 dense/SoA/代际槽位必须依据实际成本。
- 多材质角色共享兼容姿态；权威动画时钟只推进一次。静态 CPU 内容不随设备重建无条件丢弃；动态输出、会话代际与 GPU 代际各自失效。
- 可靠事件/释放/保存回执保序且不可覆盖；只有完整、版本兼容的视觉结果可合并。队列、作业、缓存与退休都有容量和终结规则。
- 每步报告普通路径的分配/复制、冷/暖读取解码上传、CPU/GPU、P95/P99/max、输入因果、队列峰值与退休。不能从分层推导性能已经达标。
- 保留 ADR 0034 安全上限、项目容量和画质三者分离；稳定 60Hz、现行 240FPS 优化目标、设备及长时资格按各自冻结合同判断。

这些是项目的设计约束。Godot 的[架构分层](https://docs.godotengine.org/en/stable/engine_details/architecture/godot_architecture_diagram.html)和[渲染设备边界](https://docs.godotengine.org/en/stable/engine_details/architecture/internal_rendering_architecture.html)只提供参考，不构成本项目实现或性能证据。

## N11-05 完整 Rendering 所有者

Rendering 已迁入完整领域所有者：`RenderingServer` 位于 `servers/rendering/src/gpu_wgpu/service.rs`，独占 Renderer、RenderScene、ScenePipeline、角色绘制、内容适配、设备代际资源和恢复/退休。原 Player 的对应实现已经删除，不保留转发模块。Presentation 的 `render_service_owner` 保留已有线程、窗口、提交匹配和呈现时机，`visual/render_output::Output` 只组合 Server 与宿主帧统计；普通路径使用 `install_shared`、`replace_scene`、`render_frame`、`poll_recovery`、`retire` 等操作，不能取得 Renderer 内部字段。

Resources 仍独占通用 ReadLane/Pool/不可变内容缓存；Rendering 的 `content::CpuContent` 持有领域租约和解析结果，私有后端的 `render_resources::DeviceResources` 持有 GPU 分配/上传/预算。设备恢复先取消旧代请求、移交 CPU owner，再释放旧 GPU 并接入新 wake。Platform 持设备/Surface/队列和实际完成依据，不解释场景、材质、角色或资源选择。固定 Tick 单位移到 Core；Rendering 没有 Runtime、World、Player、UI 或 VM 依赖。

共享输入为借用 DrawSource、不可变 Arc Drawables/Versions/ControllerFrame 和 Glyph 像素，不新建线程、邮箱、全场景副本或逐帧 JSON。UI 文档/图像准入仍在上层；N11-06 已将字体和 CPU 字形缓存移入 Text，Painter 只持服务及绘制租约。Renderer 字段包内私有，GPU 后端模块私有；跨包旧测试通过仅 dev 依赖启用的 inspection 观察真实 owner。该特性不进入普通发行构建。完整源/断言/测试/普通路径及 GPU 配对证据见 N11-05 合同和唯一计划；性能与交付资格分别仍属 N08-09、C11-A1。


N11-05 完整 owner 迁移已按 `rendering-owner-acceptance-01/acceptance.json` 验收：原 1,080 个测试与 14,399 条断言保留；30 个 GPU 用例前后同结果、122 组 PNG 字节一致；普通双端原 51 项各通过。275 个旧 Player 文件清退，42 个依赖反例和 4 个真实编译隐私反例通过。原失败与第一次数值特性/运行配置问题记录均保留；该 N11-05 记录的 N11-06 当时尚未开始；本轮 Text 结果见后续 N11-06 章节，N08-09/C11-A1 不改判。

## N11-06 文字链路的实际所有者

```mermaid
flowchart TD
  P[Presentation / Painter] --> T[TextServer: 字体与 CPU 字形]
  H[UI Host] --> U[UI: 几何布局与命中]
  H --> T
  P --> U
  U --> C[Core text: 值与注入 Metrics]
  T --> C
  P --> R[Rendering: 图元 / 设备纹理 / 上传]
  R -->|旧 HUD CPU 扫描线| T
  R --> D[Platform: 设备与队列]
```

UI 沿原节点失效路径调用注入 Metrics，返回只读排版结果；暖态继续复用原 Arc。TextServer 的 2048 项/32 MiB CPU alpha8 缓存与 Rendering 的 GPU 设备代际分开，后者保留弱CPU来源；仅待上传批次短暂持字形Arc，提交后释放CPU引用。Resources 不持这些领域字体缓存，Platform 不解释字体。旧 HUD/ UI2 的字体与算法差异保留，N12-05已接入Rendering有界atlas packing、范围缓冲、批量上传和设备完成租约。N12-04新增不可变Fonts和布局Metrics上下文；CPU glyph按字体实例隔离、独立GPU代际，Resources提供校验字节。精确路径、预算和验证见 N11-06 与 N12-04 合同。

## N11-07 音频链路的实际所有者

```mermaid
flowchart TD
  W[World / Runtime AudioSystem: 权威意图与 Tick] --> H[Presentation Audio Host: 已提交投影与可靠交付]
  H --> A[AudioServer: 播放状态、声部、PCM 租约]
  H --> C[Audio Controller: 设备代际与恢复策略]
  C --> A
  A --> M[Audio CPU mixer: 批量声音 / 旧 Sink]
  A --> R[Resources: 作业池、内容标识、观测]
  R --> F[Platform Files: 冷读取]
  M --> P[Platform PCM stream API]
  P --> D[Drivers: 原 Rodio OutputStream / CPAL WASAPI]
  D -->|设备丢失信号| C
```

权威播放状态只由 World Systems 写入；Audio 持已接纳投影的执行状态、播放游标和 PCM。Host 持 commit identity、可靠通道、原邮箱/期限监督和线程生命周期。CPU 内容租约独立于设备代际；Platform 不知道声音 ID、总线或游戏提交。设备 ID 的原生成函数由 Host 注入，避免 Audio/Drivers 依赖 Runtime。

Audio 与 Rendering 通过 Resources 共享通用资源基础设施，Audio 不调用 Rendering。Host 显式注入原任务观测上下文，保留统计/唤醒行为；热路径不增加线程、JSON、全世界副本或文件读取。公开 PCM 数据不携带 Rodio/CPAL 类型。完整证据和限制见 N11-07 合同。

## N11-10 存读档的实际所有者

| 状态 | 唯一所有者与普通路径 |
| --- | --- |
| 权威组件/solver/待完成请求 | Runtime GameSession/World；自有 DTO 与编码解码在 Runtime persistence，不接触文件 |
| 来源/Tick/显示附件/候选安装 | Host persistence；Presentation 持版本化 History，先 Runtime 恢复再按原优先级验证安装附件 |
| 容器/pack/哈希/预算/有界顺序作业 | Storage Server；一条既有线程和容量 1 通道，Host 作业只携自有数据 |
| 原生 lease/read/sync/rename/cleanup | Platform Files，由 Host 静态注入，无 slot/检查点策略 |

完成回执只在实际文件操作后返回；玩法成功仍需后续 commit。准备完成不是已安装，候选安装前校验来源，旧结果不应用到新会话。分区根发布后的回收失败仍为成功附带 deferred reclamation，不伪称撤销已写文件。组件、solver 与外部 I/O 的恢复保证分别处理。详见 [Storage 合同](contracts/N11-10-STORAGE-SERVER.md)。

## N11-08 上层实际职责与调用关系

```mermaid
flowchart TD
  H[Host: 安装 / 退休 / 输出可靠交付] --> W[execution WorldRuntime]
  A[admission: NativeProgram / 不可变来源] --> W
  W --> E[NativeExecution: 原阶段事务内核]
  E --> B[behavior: RuleExecutor / 对象绑定]
  E --> S[World Systems: 权威组件与 Server 桥接]
  B --> G[GuestVm: 工厂 / 沙箱 / Tick 局部上下文]
  B --> C[Runtime scene: 准入策略与 scoped 操作]
  C --> D[同一 World: 组件 / ObjectGraph / SceneInstance / 事务日志]
  S --> D
  S --> V[领域 Servers: 模拟算法与后端状态]
  V --> P[Platform API / Drivers: 设备与 I/O]
  W --> O[已提交自有读模型]
  O --> R[Presentation / Interaction / Host 输出]
  W --> K[Runtime persistence: 自有检查点]
  K --> H
  H --> T[Storage Server: 容器与顺序 I/O 作业]
  T --> P
```

应用 GameSession 仍是 N11-11 的目标。此处旧运行 GameSession 已正式更名 WorldRuntime；`native_session` 是既有进程协议适配器，继续调用同一事务内核，不是新执行实现。World 的 SceneInstance 是成员与代际的唯一权威；ObjectGraph 仍拥有父子与有效标志，引用不拥有对象。不可变 SceneDefinition 随准入 registry 共享，资源加载、包路径及 Server 生命周期不进入 World。

Behavior 复用原 Control 阶段和 GuestVm，新增声明只建立 schedule entry → object 的只读映射；实例数据在组件，每系统 state/RNG/事件在原 TickState。对象卸载不隐式重置 schedule entry 的 state。所有写入继续受原权限与预算限制，失败隔离和恢复候选不承诺 solver 或外部 I/O 的自动回滚。Commit 模块只提供身份值与连续性校验；Host Publisher 仍拥有输出游标及可靠队列。

Scene 新接口显式选择 `native-scene-composition/1`，对象行为选择 `native-object-behavior/1`。未选择时原执行 revision 算法和存档字段不变；新实例快照使用内层版本并加入来源校验。未知版本、缺失模板、伪造成员、重复代际和源模型不匹配均拒绝。新增 SDK、编译准入、发现描述、模板引用与普通调用一致推进，最终验收与限制见 [N11-08 合同](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)。

N11-08 上述职责已完成来源绑定迁移验收：原断言/测试/失败保留，两阶段普通双端验证与新能力纵切通过。新 Scene 仅选择 CPU 模板及整世界保存；物理模板和分区组合明确拒绝。完整 Rust 与架构门禁仍有原失败，N08/C11 资格不继承。下一项 N11-09；Application 提取仍待 N11-11。

## N11-09 已实施并限定验收：Presentation / View / Interaction（2026-11-12）

已建立实际 `ai-game-presentation`：`read_model` 消费已提交 observation/delta；`projection` 拥有增量绑定、`ProjectionCache`、排序/准备和不可变共享片段；`frame`/`snapshot`/`delivery` 拥有 detached 输出与视觉最新值游标；UI/音频投影共享同一读模型。`views::View` 拥有独立标识、视口/DPI、UI 上下文、快照租约和实际显示提交，普通 Host 已直接消费。玩法 Scene 成员仍只在 World，Rendering Server 仍唯一拥有 RenderScene/GPU。

`ui::{legacy,styled,context}` 接管原 UI 显示、布局准备和 Painter，`ui::layout` 调用 UI 纯算法，Text Server 持字体/排版/CPU 字形，Rendering 持图集/纹理上传。Interaction 原有 Model 持实际显示命中版本、焦点与捕获；准备完成不安装命中。Host 在真实呈现回执中携带对应提交身份，才调用 View/Interaction。原始窗口事件、标准设备输入和文件能力由 Platform 提供；Host 的 `ui_files` 装配现有 Files 实现，Presentation 通过冷读取能力做原图片路径/长度/hash/格式准入，不依赖原生驱动。

Host 保留 Publisher、可靠队列、模拟/显示线程和候选安装；`render_service_owner` 只持已消费的不可变快照租约、设备/窗口装配与呈现时机，`render_output` 组合 Rendering Server 和宿主统计。没有新 World/VM、线程、逐 Tick JSON 或全场景拷贝。应用 GameSession 的提取仍属于 N11-11。

两个切片已完成来源绑定验证：14,455 条原 Rust 断言、1,106 个相关测试与 1,631 个原完整 Rust 执行身份及状态一一保留，新增双 View GPU 纵切通过；每个切片普通 Player/Studio 均 51/51。原 4 个 Rust 失败及相关架构门禁失败单独保留，N11-09 只标记本步迁移完成；见[本步合同](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)。

### 本步实际调用与显示时序

```mermaid
flowchart TD
    W[唯一 WorldRuntime / Scene / Behavior] -->|提交 observation / delta / identity| P[Presentation ReadModel 与增量 Projection]
    P -->|不可变视觉捕获| V[View / Snapshot / visual latest-value channel]
    P -->|可靠 UI 行| U[每个 View 的 UiContext / Interaction]
    P -->|可靠音频提交| A[Audio Server]
    V --> R[Rendering Server / RenderScene / GPU]
    U -->|布局与绘制准备| R
    R -->|真实呈现完成回执，经 Host| U
    U -->|语义动作，经 Host 有界输入端口| W
    F[Platform 标准事件 / 窗口 / Files] -->|Host 装配与规范化| U
    R -->|设备与 Surface 能力| F
```

UI 显示回执配对的是绘制准备上下文的提交身份；UI 未变化时，该身份可以早于最新视觉/World Tick。相同 owner/version 的重复呈现复用已记录身份，不新增逐帧 JSON 解析或字符串克隆。Interaction 的私有 owner/version 与实际显示几何仍是命中依据，Runtime 再按现有规则复核目标；`visible_commit` 只记录显示上下文，不取代运行权威。最新值通道可以合并完整视觉捕获，可靠 UI、音频、输入释放和持久化回执仍保持原顺序。

多 View 是引擎组合能力：一个已提交捕获按 Arc 共享给各 View；每个 View 分别准备布局与呈现。普通 Player/Studio 仍使用原单窗口入口，未新增项目/SDK 多窗口语义。共享 Application / GameSession、通用窗口创建与宿主统一仍属后续 N11-11。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

## N11-11 已实施：共享 Application 与薄 Player（2026-11-12）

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

```mermaid
flowchart TB
  Product["Studio / Player / 适用工具"] --> Host["Player Host<br/>入口、窗口、线程、设备、诊断"]
  Host --> Session["Application GameSession<br/>生命周期 / Replacement / 控制回执"]
  Host --> Owner["Application ExecutionOwner<br/>来源 / 单 Runtime / 投影组合"]
  Session -. "类型化控制" .-> Owner
  Input["Interaction 语义输入"] --> Owner
  Owner --> Runtime["WorldRuntime<br/>唯一 World / Behavior / Systems"]
  Runtime --> Commit["已提交 Commit"]
  Commit --> Presentation["Presentation<br/>ReadModel / 投影 / View"]
  Presentation --> Output["Application Publisher<br/>版本 / 预算 / 可靠输出"]
  Output --> Consumers["View / Rendering / Audio 消费者"]
  Session -. "安装 / 退休协调" .-> Consumers
  Host -. "具体能力注入" .-> Platform["Platform API / Drivers"]
  Consumers --> Platform
```

上图是组合与调用关系，不新增线程。ExecutionOwner 的推进编排调用 Runtime 后把提交送入既有投影；GameSession 的控制不成为中间数据队列。Rendering、Audio 等仍各自掌握领域资源与退休。

`GameSession` 不持 WorldRuntime、RenderScene 或 mixer；其 Replacement 可在冷替换期间暂存一个已有预算约束的修复 DTO，不参与普通 Tick 数据中转。GameHost 的 tick、提交水位和首帧标记是消费者观察，不是运行权威。`closed` 表示终态准入已关闭，即使 join 失败也不能重开；成功退休以返回结果/回执为准。所有域先尝试各自退休，再始终 join，保留原首错优先级。

Storage Context 与控制端口静态绑定，BoundWork 仅增加 PhantomData；观察时钟和启用开关由 Host 注入，未安装观察端口使用禁用值且不封死后续安装。普通 release 不启用 inspection。现有预算、缓存、转换计账和失败 oracle 保留；未采样全局 allocator 调用数。普通单次前后成本既有升也有降，不能证明因果提速或稳定帧率。N08-09 / C11-A1 状态不变，该阶段记录时 N11-12 普通路径总验收与成本核对尚未开始；现已完成来源限定验收，性能资格仍独立。

[迁移合同与证据](contracts/N11-11-APPLICATION-SESSION.md)。此前分步记录中的“待 N11-11”表示当时状态，由本节更新。

## Server／Platform能力补齐（2026-11-12，待实施）

新增能力沿用当前状态所有者：Text持CPU排版，Rendering持图集/GPU，Platform持设备事实，Interaction/UI持输入/编辑状态；World Systems是领域结果写回权威的唯一集成处。联网分离传输、会话和Runtime权威，不让网络回调直接写World。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。
