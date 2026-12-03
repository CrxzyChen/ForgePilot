# 引擎建设总纲

2026-11-19，计划修订 166。N18-02 在 101 区地图上验证了分区留守角色。127 名西营居民离区后释放 254 个活行为节点；同行者持续运行，东营可招募第 129 名角色。东营完整存档经新进程读取后，返西的居民保留原代际和状态。Windows Studio 工作台预览与独立 Player 的结果一致。[制作与运行合同](contracts/N18-02-REGIONAL-RESIDENTS.md) · [验收与复现](../../artifacts/engine-product/N18/02-regional-residents/acceptance.json)

2026-11-18，计划修订 164。N18-01 将已有活动区调度与动态 prefab 行为组合起来。正式合同和 Windows 制作、跨区存档及独立运行证据见[大地图跨区动态角色](contracts/N18-01-CROSS-REGION-ACTORS.md)。旧版组合按原合同准入。下文各轮结论保留其原适用时间。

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


## N11-11 当前结果（2026-11-12）

N11-11 已完成 M01/M21 的来源绑定迁移验收。`ai-game-application` 的 `execution::ExecutionOwner<C>` 组合唯一 WorldRuntime、不可变准入来源及 Presentation 已提交读模型/投影；`session::GameSession<C>` 单独拥有生命周期、替换票据、调度控制与有界回执。Player 的 GameHost 改持应用控制对象，产品侧保留入口、OS/窗口、线程与设备适配、具体 Storage Context 和可选诊断。普通 Player、Studio 及适用无头观察调用同一实现。

31 个旧文件已清退，原 NativePlayer、session_replacement、native_schedule、源准入、可靠 Publisher 和持久化组合均迁入实际所有者；线程/传输适配归 `player/src/host/`，进程诊断归 `player/src/diagnostics/`。没有第二套 Runtime、新增线程或普通 Tick 转发、JSON 编解码或全世界拷贝。Runtime/World/Guest、各 Server/Platform 实现与 1,502 个 Host 来源文件（studio/lib/sdk/schemas 及包清单）未变，外部依赖版本未变。

原 14,481 条断言、1,506 个相关测试及完整 Rust 的 1,632 个原执行身份/状态/忽略原因全部保留。新增两个取消、退休和 join 失败测试通过；当前相关测试 1,508 项、完整 Rust 1,634 项。相关回归保留原 3 个失败，完整 Rust 保留原 4 个失败；本次迁移未新增最终失败。两次实施切片各完成普通 Player/Studio 51/51、每端 79.5 秒；真实入口的暂停/单步/恢复/换场景/关闭和无头观察也通过，受跟踪资源退休为 0，测试进程全部退出。

分层门禁通过：29 个包、93 个负例、0 项旧平台债务。ADR 0029 门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL；四个 Rust 失败分别为保留定义计数、execution observation 额外 runtimeActivity、Player 运动观测 21/17、Rendering 静态资源测试缺少 AIGAME_STATIC_RESOURCE_ARTIFACTS。架构门禁保留原缺失 process-profile、streamingdiff、SDK hash、编译快照、TextEncoder/Decoder、未登记 schema、音频准入和 immutable 旧预期等失败，具体逐项状态及原始消息见 `application-acceptance-02/failure-baselines.json`。

`GameSession` 不持 WorldRuntime、RenderScene 或 mixer；其 Replacement 可在冷替换期间暂存一个已有预算约束的修复 DTO，不参与普通 Tick 数据中转。GameHost 的 tick、提交水位和首帧标记是消费者观察，不是运行权威。`closed` 表示终态准入已关闭，即使 join 失败也不能重开；成功退休以返回结果/回执为准。所有域先尝试各自退休，再始终 join，保留原首错优先级。

Storage Context 与控制端口静态绑定，BoundWork 仅增加 PhantomData；观察时钟和启用开关由 Host 注入，未安装观察端口使用禁用值且不封死后续安装。普通 release 不启用 inspection。现有预算、缓存、转换计账和失败 oracle 保留；未采样全局 allocator 调用数。普通单次前后成本既有升也有降，不能证明因果提速或稳定帧率。N08-09 / C11-A1 状态不变，该阶段记录时 N11-12 普通路径总验收与成本核对尚未开始；现已完成来源限定验收，性能资格仍独立。

[迁移合同](contracts/N11-11-APPLICATION-SESSION.md)；[机器验收](../../artifacts/engine-product/N11/application-acceptance-02/acceptance.json)。下文旧步骤的“下一项”仅表示其记录时点，该阶段当时下一项为 N11-12；现已完成限定验收。


历史N11实施指令（2026-11-11，仅适用于已登记N11范围）：用户已授权从 N11-01 冻结实际职责/依赖/行为基线并按计划逐步重构，普通路径验证后清退旧实现。当前施工与验收状态以唯一计划的 architectureRevision.currentTask 和各项证据为准。原 C11-A1 交付和 N08-09 性能资格保留独立归属，验收只按新证据更新。

## 2026-11-11：上层 / Servers / Platform 目标与迁移规划

负责人已授权按完整分层方案开始实施，先完成 N11-01 基线冻结，再按依赖推进。目标权威改为 [ADR 0035](../architecture/0035-layered-engine-composition-servers-platform.md) 与[完整目标架构](ENGINE-MAINLINE-ARCHITECTURE.md)；[代码组织清单](ENGINE-CODE-ORGANIZATION.md)逐项记录 21 个模块的实际源码、目标位置、状态、职责拆分和旧路径清退。

唯一 ENGINE-PLAN.json 新增 N11-01–12、36 条验收，N11-01 开始实施，其余按依赖推进、验收按新证据登记。先冻结依赖/来源/失败基线，再分离平台设备、模拟服务与系统、CPU 资源、渲染/文字/音频、WorldRuntime/Scene/Behavior、Presentation/Interaction、存储恢复，最后提取应用 GameSession 并验普通双端。计划详细验收在[验证规格](ENGINE-VALIDATION.md)与各任务中；目录移动不能作为完成依据。

历史 N10 和 C 系列已验收范围继续成立，不继承为 N11 完成；currentDelivery=C11-A1、performanceTask=N08-09、项目资源预算和其他欠账保持。architectureRevision.currentTask 从 N11-01 开始，layeredTarget 记录新目标与实施顺序。没有启动连续 Goal、安装或发布。新增 crate/依赖/SDK 语义只能在后续实际施工中按门禁与版本合同落地。

文档验证仅确认结构、引用、清单生成、原验收保留与计划依赖；不证明稳定 60Hz、240FPS、设备、听音、物理输入或长时资格。下面按原日期保留历史建设记录；其中旧 GameSession/visual/platform 名称描述当时实现，目标组织以上述新文档为准。

## 原生诊断策略：C11-A9（2026-11-08，PARTIAL）

Graphics普通冷启动采用原生API诊断off，保留显式on；仅控制VALIDATION位，DEBUG、间接调用、core/Naga、预算、版本和失败/退休保留。10项CPU与1项实际GPU负向检查、3组同镜头逐字节图像及5轮各51项普通回放通过。同EXE DX12 Player on→off活跃间隔P50/P95/P99由65.997/81.119/89.099ms降至16.670/17.564/27.565ms，仍有61.260ms长帧；默认backend、shader策略和安全同步不改。DX12 off Studio辅助clock1220μs>原1000μs失败保留；Vulkan off Studio出现未归因非恢复71.252ms长帧。首帧另计、完整首屏NOT_CAPTURED；GPUelapsed非active、语义输入非物理到光子、跟踪回收非总VRAM。策略实施/验收PASS_SCOPED，C11-A9整项PARTIAL、performance NOT_QUALIFIED，当前C11-A1/N08-09/13项不变。

五轮普通入口各79.5秒、原51条件全通过；实际负向证明core/Naga在off仍拒绝错误，3组GPU图像逐字节一致。策略作用于冷装配，无新线程/游戏分支；on保持重诊断，默认backend不切换。旧初始对照与失败按时间保留。[当前报告](../../artifacts/backend-validation-policy-20261108/REPORT.md) · [初始报告](../../artifacts/resume-backend-ab-20261108/REPORT.md) · [冻结补充契约](contracts/C11-A9-BACKEND-VALIDATION-POLICY.md)。 同源Vulkan Studio／DX12 Player两轮tails+OS原51条件各通过；恢复长帧主要落在必要同步的阻塞，Vulkan取图前提交复用等待36.1549ms blocked、DX12帧延迟等待44.4992ms blocked，Ready仅0.0223/0.0524ms。独立Vulkan频率轮51条件通过，恢复初期低频读数与38.4–47.2ms GPU elapsed处于同一时间邻域；同Tick绘制数不增加，完整静态上传/配额记录未见恢复附近新工作。GPU唤醒/功耗状态是下一步优先核查方向，仍未证明逐帧实频或active因果；没有依据在CPU层硬改。上述诊断轮生产零变更、当时未实施新优化，旧71.252ms未复现、DX12首帧未覆盖及所有分析失败保留，稳定60Hz未资格。 详见[诊断报告](../../artifacts/resume-off-tails-20261108/REPORT.md)和[独立频率关联](../../artifacts/resume-gpu-clock-20261108/CLOCK-FINDINGS.md)。

后续依据 GPU 节点实测，辅助视图改用自身矩阵与当前保守边界裁剪，清退无条件绘制；未知动画边界仍可见，材质／资源失败检查仍先执行。每个视图1246个候选，空间与折射各提交60个、反射86个；晚段三个辅助节点 elapsed P50 分别由1.148928／1.215488／1.156096ms降至0.202752／0.321536／0.312320ms。主与阴影节点反而上升，原因未证实；恢复两秒各仅8个 tails 样本中，3800次 mesh 编码调用未减少、wall P50由2.4308升至2.8278ms，没有线程 CPU time／同期 ETW，额外 CPU 开销仍待归因。query elapsed不是GPU active。

实际同镜头 PNG／RGBA 字节一致；15项适用检查由14项相关功能未变的原通过限定复用和1项最终构建实际重测组成。三轮普通、两轮成功诊断各原51条件通过；最终四轮来源、输入、跨区、存读档及正常退出回收已核实，跟踪payload均583648264B→0，不代表总VRAM归零或实际听音。普通Player GPU color elapsed P50由5.275648降至3.776512ms，恢复后两秒最大活跃间隔由51.104降至21.484ms，Studio候选20.045ms；全程Player P99由19.015升至19.724ms，未改善。候选首帧host64.0354／render62.2872ms，全程host最大值由51.4341升至64.0354ms（旧最大值在恢复p2650，不是旧首帧）。候选Player／Studio全程最大活跃间隔42.763／40.666ms均在约36.156秒，不应写成恢复仍40ms。

初次wrapper、构建漏nodes及未映射Readback清理失败均保留；一次性回读owner改用destroy并通过原失败用例及新增等待map取消断言。after诊断辅助CPU时钟1271μs超过原1000μs，失败保留、不做转换。DX12 p29与采集启动期间同适配器外部挂起／恢复仅有强时间关联；旧71.252ms未复现、完整首屏NOT_CAPTURED、稳定60Hz仍未资格。C11-A9保持PARTIAL，当前C11-A1／N08-09与13项清单不变。[本轮报告](../../artifacts/resume-gpu-work-20261108/REPORT.md)。

本轮将阴影分辨率变化收敛为目标纹理替换，并删除读档提前销毁同内容UI纹理的路径；8项定向实跑通过，实际GPU同镜头PNG／RGBA字节一致。普通Player／Studio四轮各原51条件通过，退出跟踪payload及上传预留归零。读档渲染线程wall分别27.968 → 23.659／30.426 → 22.703ms；相邻呈现间隔41.000 → 42.812／43.599 → 34.466ms，Player未改善。全程P99分别19.606 → 19.781／19.315 → 19.852ms，Studio首帧与双端暂停恢复长尾亦未改善。诊断阴影首帧4.030→0.235ms、UI分支4.815→0.060ms；代际清理剩余9.626ms中不可变动画清理9.556ms，内部取消、锁与各容器释放仍须分开，未跳过。v2将独立审查路径误当同一来源的分析失败保留，v3补齐来源链验证，不改原数据、断言或门槛。完整资源首屏仍未捕获，C11-A9为PARTIAL、稳定60Hz为NOT_QUALIFIED，13项清单及C11-A1／N08-09不变。[本轮报告](../../artifacts/resume-command-tails-20261108/REPORT.md)。

**2026-11-08：C11-A9 不可变动画驻留后续。** 读档清理实测以解码模型7.2519ms、动画源1.8505ms、静态绑定0.6064ms为主；仅清退generation触发的无条件CPU不可变缓存销毁，按精确版本和原预算保留，旧冷任务及动态输出仍失效，终结仍回收。诊断边界9.7137→0.0012ms；普通Player读档相邻间隔34.845→27.604ms，Studio34.371→34.871ms未改善，两个读档render分别22.5182→15.5664与22.3481→16.1115ms。8项定向全部实跑、同镜头GPU字节一致，4轮普通与2轮诊断各原51项通过；夹具准入初次失败及修复保留。Studio启动、Player输入/恢复及部分P99回退未隐藏。首恢复画面工作量不同，不能把动态上传增加解释为纯GPU回退；下一步区分静态GPU输入与动态输出生命周期，并细分UI/context准备。状态保持PARTIAL，性能NOT_QUALIFIED；完整资源首屏、物理输入、长期60Hz和总内存仍未资格。见[本轮报告](../../artifacts/restore-immutable-residency-20261108/REPORT.md)。

2026-11-09：完整输入与精确资源版本未变时复用实例准入；同键集合就地更新，绘制直接读取已准入部件，清退逐帧候选重建/树查找和变更时整批搬动的旧路径。动态几何仍实时发布，冷资源变化重新校验；预算、版本、取消、失败及回收保留，无新线程或游戏分支。11项定向检查通过，同镜头PNG/像素逐字节一致，最终普通Player/Studio各51项通过，跟踪payload583648264B→0。同画质/同预算release+uncapped实测，平均呈现率267.0→321.2、277.0→355.9FPS；4.167ms内比例66.3%→83.9%、72.9%→88.3%，P99为6.674/6.250ms，仍未稳定240FPS。Player恢复max22.100→26.111ms，输入及读档部分回退保留；最终分段诊断触及131072行上限，原完整时间线失败不放宽，局部耗时不采用。首帧执行另计、完整资源首屏及物理显示未资格；完整跨Tick dirty传播仍待实现。C11-A9为PARTIAL/NOT_QUALIFIED，C11-A1/N08-09及13项清单不变。[本轮报告](../../artifacts/instance-render-240-20261109/REPORT.md)；[前轮驻留输入证据](../../artifacts/resident-render-240-20261108/REPORT.md)保留。

## 指定性能修复：C11-A8（2026-11-08）

按上游#10714精确回移wgpu-hal30.0.1的Windows acquire fence条件，仅Fifo/FifoRelaxed保留该节拍等待；前次提交的semaphore复用保护、图像获取、失败及生命周期处理不变。保留画质、预算、版本，最大帧延迟请求仍为1，没有增加帧排队、保活、绑核或游戏分支。

精确回移上游Windows acquire fence条件后，4项原生检查、普通Player/Studio各51项回放条件及同镜头GPU逐字节比较通过；另轮native-host20项及正常退出回收通过，已观察最小化/恢复/最大化，最终原尺寸还原未观察。普通恢复max53.220→51.394ms，Studio51.169ms，主卡顿未解决。新OS诊断两段acquire36.726/44.764ms中blocked36.375/44.411ms，匹配候选PDB的精确switch-in恢复栈定位到vkAcquire之前的必要submission TimelineSemaphore等待；不是已修后置fence。更早GPU提交完成距Ready28.0/20.9μs，符合复用等待，但wait_value未导出、GPU活跃时间未证实。诊断66.608ms不混入普通A/B；legacy control13失败、Studio辅助clockmapping失败和其他中间失败保留。

本轮4项唯一原生检查通过、0失败/0忽略；同镜头实际GPU输出逐字节一致；普通Player/Studio各79.5秒、51项原观察条件通过。Player活跃间隔P95/P99/max 17.874/18.612/51.394ms，回放接受→权威应用max 19.332ms，跟踪payload 583648264B→0。Studio活跃间隔P95/P99/max 17.858/18.767/51.169ms，回放接受→权威应用max 28.760ms，跟踪payload 583648264B→0。

这是本机普通入口的限定修复与测量，不完成N08-09 A3或稳定60Hz、物理输入到光子、FIFO实机矩阵、完整资源恢复及设备/长时资格；原失败与验收记录保留。当前交付C11-A1、框架主项N08-09及13项剩余工作不变。[报告](../../artifacts/resume-acquire-20261108/REPORT.md) · [契约](contracts/C11-A8-WINDOWS-ACQUIRE-FENCE.md)。

## 指定契约修复：C11-A7（2026-11-07）

统一完整、共享和准备完成快照的驻留成员、排序、灯光、资源与streaming输出，修复共享路径漏字段和未筛选成员；显式refresh由真实Scene owner按可靠队列完成，保留同会话滞回及进出历史，删除最后驻留成员正确计入left。清退模拟侧冷重建观察和三处分叉编排；不新增线程、游戏分支或配额。本轮42项唯一原生检查全部通过/0失败/0忽略；包括A6中两项实际失败的原断言。frozen oracle函数保持原文本，无分区夹具只用独立精确零值扩展新streaming契约；完整值、字节、顺序及捕获隔离断言保留。新鲜Tick240权威/展示全字段一致（只排除独立sessionId），实际GPU图片逐字节一致；普通Player配置79.5秒、Studio配置80秒，各51条观察条件通过。Player原80秒记录4201/4200超限的50/51失败原样保留；只缩短最后观察尾部500ms，12条输入、4条控制时刻和原生记录预算不变。A6原63过/2失败记录及其来源不改写，本slice记录后续修复；稳定60Hz、物理输入、完整资源恢复与设备资格仍未完成。

普通Player配置79.5秒、实录79.472秒；活跃间隔P95/P99/max为17.997/19.339/53.493ms，回放输入接受→应用max24.675ms；跟踪场景payload 583648264B→0。
普通Studio配置80秒、实录79.968秒；活跃间隔P95/P99/max为17.854/18.730/53.483ms，回放输入接受→应用max25.483ms；跟踪场景payload 583647840B→0。

[本轮报告](../../artifacts/snapshot-stream-contract-20261107/REPORT.md) · [快照契约](contracts/C11-A7-SNAPSHOT-STREAMING.md)。跨区/折返、12次语义输入、3存1读、暂停恢复与回收按普通路径验证；只排除明确宿主暂停，保留读档和其它长尾。实际待办保持13项，当前交付C11-A1、框架主项N08-09不变。

## 指定框架收敛：C11-A6（2026-11-07）

视觉/姿态、UI和音频投影的可变状态、失效与载荷准备归还各领域；共享读模型只应用一次提交，NativePlayer保留会话组合、阶段顺序和生命周期。清退旧UI/upload源文件及宿主投影转发；保留预算、版本、取消、后提交失败终结和退休边界。本轮65项唯一原生检查实际运行，63通过/2项旧基线同失败/0忽略；原断言保留，既存失败以旧绑定实际运行及同名失败操作数逐一核对，不归为通过。新鲜Tick240权威/展示结果一致（只排除独立sessionId），各自实际GPU图片逐字节一致。普通Player/Studio各80秒、51条观察条件通过，12次语义输入、跨区、3存1读、暂停恢复与跟踪资源回收保持；不宣称稳定60Hz、物理输入或完整资源恢复资格。

普通Player活跃间隔P95/P99/max为18.052/19.580/53.223ms，回放输入接受→应用max25.156ms；跟踪场景payload 583647840B→0。
普通Studio活跃间隔P95/P99/max为18.043/19.494/53.503ms，回放输入接受→应用max34.004ms；跟踪场景payload 583647840B→0。

[本轮报告](../../artifacts/projection-ownership-20261107/REPORT.md) · [所有权合同](contracts/C11-A6-PROJECTION-OWNERSHIP.md)。统计只排除明确宿主暂停，保留读档与其它长尾；输入不是物理到显示延迟，回收不是整机显存资格。当前C11-A1、N08-09及13项实际剩余工作不变。

## 指定框架收敛：C11-A5（2026-11-07）

AR-04与AR-05限定完成：源准入真实迁出NativePlayer、版本化替换事务统一阶段/恢复意图，清退旧布尔与重入编排；修复错误请求前置校验、取消回执互等与旧视觉载荷残留。Studio按领域结果刷新，清退bridge重复快照及metadata倒灌runtime；共享Git路径归一化。最终44项原生、15项命令领域、5项bridge及3项原runtime-store检查通过；两项既存全仓类型错误保留。实际GPU同镜头逐字节一致，普通Player/Studio各80秒51条件通过，回放/跨区/3存1读/暂停恢复与跟踪资源回收保持；不宣称稳定60、完整画面恢复或物理输入资格。

普通Player活跃间隔P95/P99/max为25.692/29.717/88.157ms，语义输入接受→应用max31.362ms。
普通Studio活跃间隔P95/P99/max为25.225/28.135/81.964ms，语义输入接受→应用max37.380ms。

[本轮报告](../../artifacts/session-command-refactor-20261107/REPORT.md) · [所有权合同](contracts/C11-A5-SESSION-COMMAND-OWNERSHIP.md)。AR-04/AR-05移出当前清单；C11/C04既有欠账和C11-A4性能工作保持。


## 指定框架收敛：C11-A4（2026-11-07）

已修正公共契约与曝光算法的依赖倒置，清退两处旧定义文件；动画消费者共享不可变强类型准入，资源需求按成员/版本变化维护，GPU动画冷管线沿现有执行器九步准备。普通同步ensure路径删除，读取与有界上传独立推进；预算、版本、整角色发布、取消/设备/失败处理保留，同设备读档复用Ready管线。完整清退映射见[本轮报告](../../artifacts/framework-refactor-20261107/REPORT.md)。

17项Rust定向检查（11CPU/6实际GPU）、6项新依赖检查通过；同镜头PNG逐字节一致。旧Player/新Player/新Studio各80秒、各51条件通过，输入12次、3存1读、跨区3进1出、暂停/退出，payload583647840B→0。全仓tsc的两处既有错误、旧P65 gate失败和两次构建接线失败均保留。

同轮Player首次render53.418→39.355ms，活跃P95/P99为18.185/19.661→17.978/19.068ms；新Studio17.857/18.924ms。启动两秒最大间隔28.198→30.950ms、恢复53.787→54.221ms没有改善（Studio分别30.966/53.950ms）。新双端输入接受→应用max25.848/25.819ms，读档决定→首次恢复呈现155.398/159.522ms；不代表物理输入或完整恢复。

完整诊断4076呈现全部匹配、四owner零遗漏，首次资源3.465ms、命令准备29.880ms；后台管线连续耗时未进入该四owner记录，不能当作成本为零。恢复acquire约40ms与GPU主颜色约41–44ms重叠。首次无场景/材质延期代理仍第93呈现，非普通完整首屏资格。四项实现PASS_SCOPED，C11-A4性能与稳定60Hz继续NOT_QUALIFIED；下一步细分首次命令准备和恢复GPU/驱动等待，AR04/05后续完成情况见上方C11-A5；原C11/C04欠账独立保留。currentDelivery仍C11-A1，架构主项仍N08-09。

## 指定性能跟进：启动与暂停恢复长帧（2026-11-07）

已将普通1.9动画的静态GPU原型上传接入既有8MiB／16工作／64部件配额，清退姿态阶段同步排空。设备资源所有者保留完整预留和未完成上传，完整绑定才可见，多部件角色、预算、版本、取消／恢复／设备及失败处理保持。没有游戏专用分支、新线程或画质改变。

完整诊断捕获旧版一次42.474ms同步空提交；候选该路径记录为0。普通Player首呈现后2秒内最大间隔196.288→25.263ms，新Studio27.559ms；首次呈现render72.614→76.556ms，恢复后最大52.861→55.383ms，均没有改善。候选Player／Studio活跃P95为18.228／18.124ms，仍未稳定60Hz。恢复长帧中acquire与GPU主颜色耗时重叠，只读遥测支持空闲降频相关性，尚无完整GPU／驱动因果结论。

当前6项唯一Rust定向用例最终通过，同镜头GPU图片逐字节一致；初次夹具失败、原二进制同失败和诊断截断全部保留。普通双端各80秒、51条观察条件通过，12输入、3存1读、跨区3进1出、暂停及四owner退休，跟踪payload583647840B→0。输入接受到应用最大22.243／20.608ms；读档决策到首次恢复呈现151.319／149.543ms，不代表完整恢复画面。Studio另有保存完成wall196.104ms未归因。诊断新旧首次无场景／材质缺失均第93呈现，不作为普通完整首屏资格。

下一步测清首次帧管线创建／命令准备与暂停恢复的完整GPU、acquire及OS／驱动边界，再按实测改动；不通过绑核、电源修改或后台保活处理。C11-A2失败输出与受控写入取消、C04原范围、完整恢复、听音、设备和长期资格仍独立保留。全局C11-A1、N08-09及既有未完成状态不改为已完成。

[本轮报告](../../artifacts/frontier-frame-tails-20261107/REPORT.md) · [来源与结果](../../artifacts/frontier-frame-tails-20261107/stage-summary-01.json) · [冻结合同](contracts/C11-A3-FRAME-TAILS.md)

## 前序限定交付：C11 脚步尘土采用与大场景素材升级（2026-11-07）

2026-11-07完成Frontier作者副本尘土r3参数采用与大场景共享素材升级窄修：实际2,395,147B场景在后续引用扫描误用2MiB元数据限制，改用既有scene64MiB，默认元数据/累计64MiB、引用冲突、读守卫及候选准入保留。40唯一CPU用例通过/0失败/0忽略；原失败、旧边界fixture失败及明确迁移均保留。复用已发布私有r3和既有framework事务，普通预览后真实事务修改5文件，六配置值实际改变5值，保留8粒子、媒体/寿命/声音/运动/分区。普通Player/Studio各20秒市场点位观察尘土可辨认、各24条件；各80秒跨区回放49条件、12输入、3存1读、3进1出、暂停与四owner退休通过，payload583647840B→0。活跃P95/P99为18.013/19.479及18.109/19.619ms，max76.330/182.334ms完整保留，分别位于暂停恢复后Tick2282与启动Tick8；未将wall/GPU差额归为等待或计算。读档决策到首次恢复呈现157.564/157.609ms，不以相邻37.686/41.769ms替代。输入接受到应用max28.322/23.611ms。复用当前4414cb原生build，无新Cargo/画质降级/游戏分支或原用户工程改动；Studio冷首帧仍有资源迟到。此前Beach时序、Research及A2矩阵各自来源范围保留；连续画面、听音、完整资源恢复、物理输入、设备/耐久及稳定60仍未资格。C11/A1/A2/GAP06保持PARTIAL。

下一步：继续C11尚缺的独立失败bundle即时清理、写blob中途取消纵切，先核对实际所有者、失败边界及现有证据，落实源身份、预算、取消与资源退休，再验证普通入口；不重跑已限定完成的Frontier尘土采用、Beach通用时序、A2迁移/离库/拒绝矩阵或C04同源恢复。原生首屏资源迟到、启动182.334ms/暂停恢复后76.330ms长帧、实际听音、受控在途I/O、完整恢复画面/历史保存长尾、设备与稳定60资格分别保留；独立reimport/publish来源关联仍未闭环。作者文件撤销不等于活动VM/solver/外部I/O回滚。

[本段报告](../../artifacts/c11-frontier-dust-20261107/REPORT.md) · [来源与验收](../../artifacts/c11-frontier-dust-20261107/stage-summary-01.json)

## 指定补充验收：C04-A2 同源恢复（2026-11-07）

2026-11-07指定同源恢复验收：复用完整当前源码匹配的已成功普通/测试构建，实际21项定向通过、0失败/0忽略；固定564Tick高档GPU PNG及权威/展示数据逐字节一致。无本轮新增生产优化，B13收益仅按原A/B引用。普通Player/Studio程序准入0.6294/0.7404ms，接受读档→首次恢复呈现128.398/143.185ms；相邻旧帧→恢复帧110.907/114.565ms。各80秒12输入、3存1读、跨区3进1出、暂停恢复及489993488B→0通过；活跃P95 18.187/18.087ms，输入接受→应用最大20.295/31.543ms。诊断旧typed/metadata准入未重现；后台45.7239ms、owner55.4692ms仍是主要成本。保存wall最大69.7255/79.5746ms，历史748.7807ms仍未归因。离线Sprite分析曾因复用构建路径失败，修正来源解析后只重分析原数据，原失败保留，无游戏重跑或断言放宽。普通完整资源恢复帧、物理输入到显示和稳定60仍未资格，C04-A2 PARTIAL；全局C11计划不变。

这一限定交付已经完成验证，不再把同源恢复当作待构建候选。接下来若继续C04，应细分独立求解器恢复、空间索引与视觉初始化，并评估预算计数和规范字节比较中临时序列化的重复分配；保留精确上限及全部外部存档校验，不预报整段时间均可节省。首次恢复呈现不等于完整资源画面。

[本轮报告](../../artifacts/c04-host-restore-followup-20261107/REPORT.md) · [来源与实测](../../artifacts/c04-host-restore-followup-20261107/verification-summary.json) · [当前来源复用核对](../../artifacts/c04-request-reconciliation-20261107/REPORT.md)

## 当前推进：C11 通用效果时钟与重爆炸采用（PARTIAL）

Game SDK 配方新增显式 `effect-execution/2`：语义时钟与真实 Tick 分开校验，按音频 cue 追加有界距离延迟，先集中入队再统一执行；暂停可以取消视觉、停止活动声音，同时保留尚未到期的炮声。原 v1 接口及15项断言保持，新时钟16项和真实迁移模块13项分别通过。没有新增原生线程、运行时或游戏名称分支；本轮复用完整源码匹配的 `4414cb` 原生构建，不重复称为新构建收益。

完整 Beach 作者副本经真实 ChangeSet 修改5个文件、新增3个文件，清退 heavy 本地视觉 pending、advance 和重爆炮声 report 编排。场景、素材、权限与原4个 burst／4个 voice 不变，heavy 与 naval 仍共用32条报告上限。用户原游戏项目未改。8个独立冷原生前缀的236条观察条件确认：火／土／尘从 Tick250 开始，烟从256开始；首枚航弹声音 anchor272，暂停30回调后顺延到302，已取消的烟未重发。这些条件不是236项独立测试，也没有读取不可用的物理存档或隐藏 guest 状态。

| 普通60秒自动回放 | Player | Studio NativePreviewService |
| --- | ---: | ---: |
| 观察条件／失败；语义输入 | 30／0；14 | 28／0；14 |
| 活跃呈现 P95／P99／最大（ms） | 18.288／19.727／32.345 | 17.950／19.164／37.176 |
| 回放输入接受→应用最大（ms） | 18.665 | 28.720 |
| 重开决策→新 Tick 首次呈现（ms） | 254.498 | 259.177 |
| 跟踪场景 payload（B） | 323396856→0 | 325424164→0 |

呈现统计仅排除各自约3秒的明确宿主暂停，保留重开和其它长尾。旧世界仍能刷新，所以较短的相邻呈现间隔不代表重开完成；重开等待单独列出。两端战斗暂停、宿主暂停、重开、可靠音频排空、配额、四类 owner 和实际进程退出通过。实际 GPU 原镜头以及普通窗口可见火焰、喷土和残烟；时点检查不证明连续淡出、像素一致或实际听音。本工程未选择存读档／跨区功能，不以此替代已封存的 C04／Frontier 验证。

原 candidate01 新文件误用 write 的拒绝、初始测试夹具／读取器失败及 Player01 重开200ms后松键触发 `NATIVE_WORLD_TRANSITION` 均保留。后者只将回放松键改到1秒，仍要求14条输入全部接受并应用；没有改动引擎版本隔离或放宽断言。SDK静态审查发现的两项遗漏与实际执行失败分开记录。

下一步处理已接地 Frontier 脚步尘土在原游戏视角下仍不可可靠辨认的问题，再补独立失败 bundle 即时清理与写入中取消等既有欠账。先前 Research 门交互、Frontier 支撑、A2 迁移／离库及 C04 同源恢复证据保留各自来源范围，不重复验收。C11／A1／A2／GAP06 仍为 PARTIAL；稳定60Hz、听音、物理输入到显示与完整资源恢复帧均未资格。

[本轮报告](../../artifacts/c11-effect-clock-20261107/REPORT.md) · [结构化结果](../../artifacts/c11-effect-clock-20261107/stage-summary-01.json) · [执行时钟合同](contracts/C11-A1-EFFECT-EXECUTION-CLOCK.md) · [原生时序](../../artifacts/c11-effect-clock-20261107/native-timing/analysis-01.json) · [双端独立复核](../../artifacts/c11-effect-clock-20261107/ordinary-review-01.json)

## 前序限定交付：C11 真实场景采用与支撑修正（PARTIAL）

研究站完整 r2 副本已通过库安装、显式应用和作者事务，将共享金属反馈接入原门面交互。保留距离、输入边沿、钥匙／开门、光照和脚步；这不是射线命中或伤害系统验证。5 条作者条件、8 项纯检查与双端各 63 条普通观察分列。原门系统无待执行特效队列；本轮将提前的 held-only 写入改为末尾一次 held+metal 写入，直接调用通用配方。

《荒野商路》新增一个与铺石匹配的局部物理支撑体，保留视觉几何与原脚步参数。实际 Tick120/240 脚底高于支撑面约 1cm；出生点分析扣除既有 10.5cm 配方偏移后，8 条条件通过。旧读取器错误和原场景反证保留。两张实际 GPU 近景及普通窗口已检查，尘土可辨认度仍未资格。536 刚体、191 物理驻留单元与 190 持久区是不同计数；新增支撑的组件保存在 root，不增加持久区引用。原模型、画质和预算未降低。

| 当前普通回放 | Research Player / Studio | Frontier Player / Studio |
| --- | --- | --- |
| 时长及观察条件 | 各44秒，各63过／0失败 | 各80秒，各49过／0失败 |
| 语义输入；存／读 | 各34；各3／2 | 各12；各3／1 |
| 呈现间隔P95／P99（ms） | 17.196／17.603；17.262／17.741 | 17.929／19.330；18.061／19.363 |
| 保留的最大间隔（ms） | 188.806／178.694 | 197.095／77.856 |
| 回放输入接受→应用最大（ms） | 17.027／22.854 | 34.496／20.228 |
| 跟踪场景payload退休 | 112707664／112708552B→0 | 两端583647840B→0 |

Research 统计排除已确认暂停及两次回绕相邻间隔，保留读档后的约30ms尾帧；Frontier仅排除已确认暂停，保留读档间隔。Frontier各静态区3进1出，保存／恢复、完整pack引用和四类原生owner退休通过。额外20秒Research亮闪及20秒Frontier Player全景只计目视和生命周期，不混入上述统计。听音、物理输入到显示、完整恢复资源帧和稳定60均未资格，没有新的性能A/B结论。

下一步回到 C11-A1 尚缺的 Beach 重爆炸采用。完整源、原4层及4voice的绑定已核对，但现有固定延迟配方无法保持距离炮声、独立战斗时钟和暂停语义。先冻结并实现通用版本化时序，再迁移并清退 heavy 本地编排；保持与naval共享32条report预算，禁止伪造Tick或提前播放。A2已完成的迁移／离库／版本拒绝不重跑，剩余尘土视觉、听音、失败清理和设备／性能欠账保留。C04指定同源恢复已封存，其构建、21项检查和双端收益不重计，C04-A2仍PARTIAL。

[本轮报告](../../artifacts/c11-game-adoption-20261107/REPORT.md) · [结构化结果](../../artifacts/c11-game-adoption-20261107/stage-summary-01.json) · [Research接入](../../artifacts/c11-game-adoption-20261107/research-metal/REPORT.md) · [Frontier双端](../../artifacts/c11-game-adoption-20261107/frontier-support-ordinary-analysis-03.json) · [重爆炸实际时序缺口](../../artifacts/c11-game-adoption-20261107/beach-heavy/TIMING-GAP.md)

## 前序限定交付：C11-A2 共享派生纹理与普通双端（PARTIAL）

普通纹理准备统一写入 `native-texture-delivery/2`，按内容共享基础 RGBA 与完整非基础 Mip 链，清退逐模型重复写入；旧 `/1` writer 仅保留在测试，已选旧产物显式只读。原画质、768MiB 唯一磁盘、256MiB 每模型展开及独立加载分配预算、版本／源摘要／损坏拒绝和资源所有权保持，没有游戏分支或新执行线程。完整 28 模型实际交付 662,677,084B，另索引 30,270B；同内容旧格式 838,744,352B，减少 176,067,268B。这是派生磁盘交付节省，不是设备驻留内存或帧率收益。

Rust 原4＋新5共9通过／0失败／0忽略；TS 原5＋新10共15条 mock 回执检查分别计数。真实当前 GPU 以同一来源绑定 Tick120 快照比较 raw／derived，PNG逐字节一致；不据此宣称当前运动的逐帧画面或动作幅度已验收。普通 Player／NativePreviewService 各80秒、12个语义输入、4个控制、3存1读、暂停／恢复及静态分区3进1出，各40条观察条件通过，源未变、退出0且无强制终止。两端实际窗口时点可见日间、夜间／雨景、货车和地表纹理；不是 Workbench shell 或听音验收。

| 本轮普通观察 | Player | Studio |
| --- | ---: | ---: |
| 活跃呈现间隔 P95 / P99 / max（ms） | 17.995 / 18.870 / 72.551 | 18.292 / 19.775 / 68.515 |
| 12个输入接受→应用 P50 / max（ms） | 8.254 / 23.570 | 13.415 / 27.746 |
| 恢复回绕处相邻呈现间隔（ms） | 37.105 | 35.993 |
| 保存 I/O 最大 wall（ms） | 70.5055 | 70.8833 |
| 场景跟踪 payload（B） | 583,647,416→0 | 583,647,416→0 |

活跃帧仅排除实际匹配的暂停，仍包含读档。恢复列不是接受读档到首次呈现或完整资源首帧；输入列不是物理输入到光子。当前新增负载缺少可运行的旧格式同负载窗口基线，不作帧率 A/B。上述回收是跟踪 payload 与已观察 owner／进程退休，不代表全部显存归零。

原超预算失败、25个 pending 产物、headless Tick240 持续walk预期失败和作者迁移失败均保留。初版 Player 分析误将准备前后包哈希比较；修订 reader 使用此前保存且与当轮准备前 SHA 完全相同的原包，完整比较除唯一 texturePreparation 外的字段并验证选择／索引／回执，10项正负例通过，不删减原40条条件，也不重跑窗口覆盖失败。首份进程检查的 shell 变量展开错误保留，修订记录没有残留原生客户端／编译器。

离库仍限四个已移动的私有库／配置路径，旧副本和其他库仍存在。成功退出回收已测，独立 StudioGameBuildService 失败 bundle 的即时磁盘清理及写 blob 中途强制取消未覆盖，不能称所有失败 staging 均立即回收。下一步核对 Tick240 已提交运动与动画选择，并完成剩余真实版本矩阵路径；连续NPC动画、同Tick walking恢复、听音、受控在途I/O、稳定60及设备性能边界不关闭。C11／A2／GAP-06仍PARTIAL、性能NOT_QUALIFIED；C04节点、封存收益和欠账原样保留。

[本轮报告](../../artifacts/c11-shared-texture-delivery-20261106/REPORT.md) · [共享纹理合同](contracts/C11-A2-SHARED-TEXTURE-DELIVERY.md) · [实际GPU等价](../../artifacts/c11-shared-texture-delivery-20261106/derived-equivalence-01/result.json) · [磁盘计账](../../artifacts/c11-shared-texture-delivery-20261106/derived-equivalence-01/blob-account.json) · [Rust检查](../../artifacts/c11-shared-texture-delivery-20261106/checks-cpu-01/result.json) · [TS回执检查](../../artifacts/c11-shared-texture-delivery-20261106/ts-receipt-01/implementation-review.json) · [普通双端](../../artifacts/c11-shared-texture-delivery-20261106/ordinary-analysis-02.json) · [reader修订](../../artifacts/c11-shared-texture-delivery-20261106/package-reader-correction-02/correction-review.json) · [实际目视](../../artifacts/c11-shared-texture-delivery-20261106/visual-observation-01.json) · [进程退休](../../artifacts/c11-shared-texture-delivery-20261106/process-retirement-02.json)

## 前序限定交付：C11-A2 类型化迁移与确认写集合（PARTIAL）

Frontier 第二真实项目的动画／效果作者迁移已完成限定验证：05 实际执行 14 条，两类各覆盖引用拒绝、显式升级、撤销／重做、旧版回退、取消、损坏拒绝和最终 r2 完整候选准入；另复用精确来源绑定的 5 条 r1 安装／组合准备，共 19 条通过、0 失败／忽略。后置只读检查另 6 条通过，不与事务计数合并。原经营／导航／分区／存档、车轮动画、业务脚本及预算保持；新合法单 skin 技术演员不称原游戏美术升级。安装／版本迁移沿现有入口，组合夹具内部 approved 作者事务不冒称 Workbench 审批 UI。

真实02父目录缺失、03派生 skin key 错占 `/mesh`、04确认把未变读取守卫当写入而触发 `NATIVE_PREFAB_INVALID` 的失败全部保留。控制器现统一以 UTF-8／base64 解码后的字节差生成审核与确认写集合，保留完整 before hashes、工程指纹、完整候选编译及真正修改的 prefab 校验；Windows 大小写别名排除路径也显式拒绝。最终 7 条 CPU 条件通过，包含原六项而不重复累计，定向类型／格式检查通过；未改原生帧循环或增加预算。05 已实际确认失败04工程仍等于 r1 donor，作者撤销仍不等于活动 VM／solver／外部 I/O 回滚。

三个独立 headless prefix Tick0／120／240 均退出0，位置前进、Tick120为walk3:2，但Tick240为idle1:1、anchor239，原持续walk预期仍失败；新只读分析13过／1败，不改成全通过。原缓存过期history断言失败保留，按既有phase过滤后120／240各一条有效尘土历史，voice序号合计0→2→6；这不证明GPU可见或听音，已消费物理结果未采集。离库仅完成4个私有路径迁移及r1／r2副本准备，原／历史库仍存在，不是全局隔离或离库运行验收。

普通Player已通过native-player/15＋audio2包合同，但窗口启动前纹理准备报 `TEXTURE_DELIVERY_SIZE_LIMIT`，退出1且源未变；没有本轮帧／输入／回收指标，Studio与新增负载GPU图未执行。精确累计交付为838,744,352B，现有768MiB上限805,306,368B，超33,437,984B；原26模型763,250,836B，新增Explorer67,109,264B及dust8,384,252B。25个pending共805,207,424B后拒绝下一个原车轮，未发布完整selection。此为磁盘交付预算，不是单模型／设备驻留内存。

实际55条完整图像链仅34条唯一，base＋每层mip＋尺寸／颜色空间精确相等的重复像素176,065,512B（167.91MiB），只作为下一步通用派生纹理共享潜力，不称新格式已实现或性能收益。下一步保持768MiB和画质／版本／hash／失败回收语义实现共享，再验新增负载普通双端和图像，补Tick240运动结果与动画选择观察。C11／A2／GAP06保持PARTIAL、性能NOT_QUALIFIED；原容量两图／双端及单模型来源按前阶段绑定保留，不替代新演员运行。C04封存请求已完成但总体PARTIAL，原指标与欠账不变。

[本阶段报告](../../artifacts/c11-version-transition-20261106/REPORT-05.md) · [05迁移](../../artifacts/c11-version-transition-20261106/frontier-transition-05/result.json) · [独立审查](../../artifacts/c11-version-transition-20261106/frontier-matrix-postreview-02/result.json) · [控制器修复](../../artifacts/c11-version-transition-20261106/shared-import-write-set-01/implementation-review-02.json) · [headless边界](../../artifacts/c11-version-transition-20261106/frontier-matrix-observation-analysis-02.json) · [交付预算](../../artifacts/c11-version-transition-20261106/texture-delivery-budget-audit-01/REPORT.md)

## 前序限定交付：C11-A2 已应用素材版本迁移（PARTIAL）

沿原资源安装器、不可变 release/4–6、lock/5 和普通 ChangeSet 完成显式类型化迁移；完整候选准入、局部身份、未选引用、预算、before 守卫、取消和原子失败规则保留。前阶段 Research 效果 9 个真实事务条件、动画 8 个真实事务条件及效果双端各 59 条观察条件保持原来源范围，不合并为唯一测试总数。作者事务撤销不代表活动 VM、求解器或外部 I/O 回滚。

新增动画 r2 离库普通 Player／Studio 各 44 秒，各 28 个语义输入、13 个控制、3 存 1 读，分别通过原效果 59 加动画 24，共各 83 条观察条件。保存证明真实 walk 3:2、idle 1:1 和精确 r2 skin/source/clock 绑定；idle 保存 Tick 768 恢复后再存为 995／994，推导相位由 36 前进到 263／262，与实际经过 Tick 一致，不要求后存相位与旧存档数值相等。该相位来自真实保存的权威时钟及原生公式，不是逐帧 GPU palette 或 95% 动作幅度的同 Tick 画面对比。私有库原注册位置不可用的离库范围不扩展成所有库副本消失。Research 的多个副本仍是同一个游戏来源。

| 动画离库普通运行 | Player | Studio |
| --- | ---: | ---: |
| 输入接受→应用 P50 / max（ms） | 15.475 / 20.386 | 14.185 / 15.998 |
| 活跃呈现间隔 P95 / P99 / max（ms） | 17.509 / 18.234 / 56.671 | 17.792 / 18.194 / 44.710 |
| load 决策→首个恢复 Tick 呈现（ms） | 73.515 | 71.402 |
| 全部呈现间隔最大值（ms） | 1190.350 | 1196.385 |
| 场景跟踪 payload（B） | 95,935,816→0 | 95,936,752→0 |

活跃指标仅排除分析中逐项列出的暂停及读档区间；读档列是接受决策到首次回绕 Tick 呈现，不是相邻帧间隔、完整资源首帧、磁盘 I/O 或 scanout。两端音频 owner pending／retained 归零，已记录上传、反射 atlas、曝光 buffer 及场景所有者退休；设备 fallback（含 736B 禁用探针）不算泄漏，也不宣称全部显存归零。这些运行不是性能 A/B；受控 I/O 期间输入、听音和 stable60 仍未资格。

动画版本 UI 在实际 960×640 DIP 最小窗、Chromium `--force-device-scale-factor=1.5` 下完成默认 0/1 未选、显式选择、四个 walk 姿态、9 文件审核、取消与重新准备后确认 r2。这是设备缩放，不是 CSS 浏览器缩放。取消保留 149 个作者文件；确认恰好修改审核中的 9 个已有文件，无新增／删除，其余 140 个、原项目、两份库及业务脚本／场景／相机／物理未变。Node 与 Electron 的 adapter runtime 差异导致模型派生身份更新；GLB BIN 5,222,244B 相同、JSON 仅 geometryHash 改变，不据此推断像素或性能相等。13 个已观察所属 PID 退休。前阶段效果 UI 的 10 文件、输入缓存 3,679,311B 及撤销历史 61,859,657B 仍按旧证据描述，不与本次 9 文件混算。

独立音频在真实 Beach `local:game-2002` 完成 9 个实际事务条件：内容 r1→r2、精确撤销、重做、显式旧版回退、取消、过期的已安装 release 拒绝、损坏 WAV 拒绝、不支持的 release 版本拒绝和审核后作者编辑拒绝。r2 是隔离技术夹具的原 PCM16 按 0.95 倍、逐样本 Math.round 派生，原素材／许可保留，已有 voice 绑定和战斗脚本不改。之后离库普通 Player／Studio 各 32 秒、各 12 个语义输入，分别 18／17 条观察条件通过；Studio 中间 audio pause 快照未采集，不补成第 18 条。音频 owner 消费／退休不代表逐 voice 声音播放回执或人工听感。原分析器对两个构建包装配置的排除口径失败保留，新 reader 仅对原规则的两个精确路径修正，5 项正反检查与实际分析独立计数。

音频两端输入接受→应用最大 26.750／33.777ms；活跃呈现 P95 为 19.049／19.434ms，P99 为 20.920／21.314ms，最大 34.241／35.044ms；restart 接受→首次回绕呈现 325.258／348.595ms。restart 不称读档；本轨迹没有存读档或跨区。只有 Studio 有本轮实际目视及保存截图（炮堡、机炮、中文 HUD 和爆炸），Player 未捕获画面。Studio 编译包未保留，中间 audio pause 状态未采集；最终 owner 计账有实际记录。场景及音频跟踪 payload、已观察 owner 回收；保留不利值，不作性能收益、听音或 stable60 资格。

旧动画 r1 存档在活动 r2 普通 Player／Studio 各通过 24 条拒绝观察条件：实际 HUD 消费 `NATIVE_SAVE_REVISION_CONFLICT`、槽字节保持、无 Tick 回绕／替换、后续输入继续、无会话失败且退出回收。这里没有原始 persistence receipt API，也没有跨版本存档迁移；拒绝后输入在预期 I/O 完成后，不是受控在途输入试验。

完整“两个真实游戏使用同一动画与效果并升级／回退／损坏／离库”矩阵仍未完成，独立音频的 Beach 证据不代替该矩阵。Frontier 冻结作者集合的实际分类为源 66,095,537B／64MiB、资产 266,051,711B／256MiB；仅所选动画模型与动画源就需再加 19,113,182B，所选两闭包参考二进制增量 13,515,245B，且不变贴图／WAV 6,268,501B 已超过资产余量 2,383,745B。目标重新发布 GLB 的确切大小仍未实测。容量治理已冻结，未压缩重导、未删除资源、未增加预算、未运行第二项目；无完整 typed 引用闭包和合法回收接口的文件不按“未引用”删除。Beach 满 16 burst 的原战斗也未裁减或借槽。

C11／C11-A1／C11-A2／GAP-06 保持 PARTIAL，性能 NOT_QUALIFIED。保留所有前阶段失败及本轮 reader 失败，不将后来通过抹作首轮成功。下一步先确定满足现有源／资产预算的第二真实项目同类型矩阵路径，再完成其明确安装、迁移、普通双端与离库；听音、性能、设备及未测动作／GPU 范围独立保留。C04 节点、其封存收益和保存 wall748.7807ms 欠账均不重记或提升；C10 历史性能／设备缺口保持。

[前阶段报告](../../artifacts/c11-version-transition-20261106/REPORT.md) · [新增限定报告](../../artifacts/c11-version-transition-20261106/REPORT-02.md) · [动画双端](../../artifacts/c11-version-transition-20261106/animation-analysis-review-01.json) · [动画 UI](../../artifacts/c11-version-transition-20261106/ui-animation-scale-01/post-confirm-review.json) · [音频双端](../../artifacts/c11-version-transition-20261106/audio-ordinary-analysis-02.json) · [旧源拒绝](../../artifacts/c11-version-transition-20261106/save-revision-dual-host-summary-01.json)


## 前序限定交付：C11-A1 行走恢复限定验收

完整研究站新增一个默认、非忽略的 CPU 行走恢复回归，实际构建完成，1 通过、0 失败、0 忽略。Tick 38 保存真正行走且无外部请求待处理的会话，保留不中断的参照；新会话载入后不重新按移动键，仅以空事件数组继续八个 Tick。边界及 Tick 39–46 的完整求解器字节、权威与输入状态、组件、非空展示 payload、独立尘土历史逐项相同。Tick 44 两路均仅新增一步，voice 序号 [1,0]→[1,1]，新 burst 的 startTick、seed 与矩阵一致；最终两份存档逐字节相同，原槽不变。

本轮仅新增测试和完整编译夹具，旧测试全文及生产路径未改；不把一个用例中的八对 Tick 计作八项测试。此前普通 Player／Studio 的画面、输入、idle 恢复和退出回收证据按原来源复用，本轮没有新窗口、GPU、音频设备或性能采样。声音触发状态相等不等于已听音；离地恢复、骨骼接触相位、完整消散过程及异步保存窗口时延未因此验证。

下一步推进 C11-A2：复用既有库发布、安装、ChangeSet 和确定性实例生成，为已应用动画与效果补齐可审核的版本重新绑定，再验证跨项目选择、升级回退、损坏/版本拒绝和离库运行。候选合同仍是提案，不记为已实现。C11／C11-A1／GAP-06 保持 PARTIAL，C11-A2 为 NOT_IMPLEMENTED；听音、稳定60Hz、C04/C10 性能及设备欠账保留。

[行走恢复报告](../../artifacts/c11-footsteps-20261106/walking-restore-report-01.md) · [实际逐 Tick 结果](../../artifacts/c11-footsteps-20261106/walking-player-checks-01/evidence/result.json) · [独立复核](../../artifacts/c11-footsteps-20261106/walking-result-review-01.json) · [A2 合同提案](../../artifacts/c11-shared-resources-20261106/C11-A2-VERSION-TRANSITION-CANDIDATE.md)

## 前序限定交付：C11-A1 已提交运动驱动的脚步效果

可选 Game SDK2 脚步配方复用调用方已有的位置与已提交角色运动，按有界步距触发现有复合效果，不新增物理查询、后台线程或游戏分支。停止、顶墙、离地、滑坡及不连续样本不累计步距；同 Tick 去重、身份、版本、容量和失败处理保持。真实脚步录音以许可与派生参数绑定，尘土和声音沿既有素材库发布、选中引入、显式应用事务接入完整研究站候选。声音可靠交付与人工听感分别验收。

实际纵切发现并修复两项公共问题：首个声音效果在合并真实 voice 前误拒绝空声音列表，现对完整候选仅做一次原 schema/编译准入；3D 角色求解器把平地与上坡错误报告为滑坡，现仅按已有实际下滑条件设置标记。五个中立场景修复前后的位移 f32 位模式、接地、碰撞与查询数均一致，只改变错误标记。SDK 11、应用 12、Physics 10、Runtime 3 项定向检查分开计数；旧失败与原断言保留，不合并为全工程通过。

原镜头普通 Player／Studio 各44秒，各28输入、3保存、1读档和59条观察条件通过。实际空闲存档恢复后，脚步、效果及声音触发序号保持；这不证明行走中恢复首回调与不中断运行等价。两端跟踪资源分别95,935,840／95,934,904B→0，音频和上传所有者正常退休。原相机裁掉脚底，另用作者事务只改相机初始变换和跟随距离；新镜头双端44秒也各59条条件通过，均95,935,816B→0。Player窗口与追加20秒Studio窗口实际看到地面脚步尘团；完整消散过程、骨骼脚掌接触和听感仍未验收。新增镜头改变可见负载，不算引擎性能 A/B。

原镜头活跃帧P95为17.385／17.270ms、最大31.448／31.815ms，回放接受→应用最大20.352／20.736ms，读档接受决策→首恢复呈现76.630／58.203ms；新镜头对应P95为17.476／17.554ms，最大32.888／32.678ms。排除暂停／读档后的活跃指标不能掩盖加载长帧，也不是物理输入到屏幕的测量；稳定60Hz仍未资格。初次声音ID分析错误、首份短视觉回放相同时间戳被拒绝及其修正均保留，未改生产准入规则来通过回放。

下一步：沿既有 NativePlayer 持久化测试入口补齐行走中保存、恢复首回调及逐Tick完整求解器／脚步状态等价，再推进C11-A2跨项目升级、回退、损坏和离库矩阵。C11／C11-A1／GAP-06保持PARTIAL，C11-A2仍NOT_IMPLEMENTED；听音、性能、C04保存长尾、C10历史失败及设备范围不因此关闭。

[本轮报告](../../artifacts/c11-footsteps-20261106/FOOTSTEP-REPORT-03.md) · [脚步合同](contracts/C11-A1-FOOTSTEPS.md) · [求解标记合同](contracts/C11-A1-CHARACTER-SLIDE-FLAG.md) · [普通Player](../../artifacts/c11-footsteps-20261106/footstep-player-01-analysis-02.json) · [普通Studio](../../artifacts/c11-footsteps-20261106/footstep-studio-01-analysis-01.json) · [Studio尘土目视](../../artifacts/c11-footsteps-20261106/studio-foot-dust-visual-02.json)

## 前序限定交付：C11-A1 点光复合效果库与普通双端限定验收

既有共享音频、动画、复合效果和独立烟尘历史恢复证据保留。本轮修复不透明八位点光色值的SDK准入不一致，为含点光预览增加有界中性受光参照；真实入库/安装/显式应用通过，5个原生Tick样本及3张原相机图验证点光0/0/8/4.8/0。普通双端各40秒、34输入、7保存、1读取和2切场景，同43条条件通过，存档保持同序号曲线、取消/清理/到期归零，跟踪payload及上传/音频所有者回收。15项recipe、3+8项预览检查分开计，定向类型/格式通过；两次lint失败和首个采样夹具准入失败保留。稳定60Hz、脚步/听音及完整C11-A2矩阵未资格；不重做或扩张C04来源范围。

点光继续通过普通render:point-light组件和有界recipe状态处理；预览接光板只属于临时预览，不进入发布资源或安装场景。旧六位专用色值限制已替换，无并行旧校验或新游戏分支。两端的存档证明恢复后沿同一序号衰减，取消、清理、自然到期与场景退出已覆盖。原生定点真实采样和窗口目视分开记录，不将组件数值当画面验收。

普通Player/Studio活跃呈现P99为17.752/17.513ms，最大23.092/22.801ms；输入接受→应用最大17.660/15.722ms；读档决定→首次回绕呈现19.377/25.528ms，保存wall最大37.1422/16.9098ms。每端仅排除列明两段暂停及三次替换边界，完整间隔保留；这不是GPU计时、完整首屏或性能A/B。跟踪资源25,159,584B→0不是整机显存证明。没有本轮C04大图复验；其748.7807ms保存长尾等欠账保持。

下一步：继续C11-A1脚步等实际应用纵切，区分可靠音频交付与实际听感；随后按C11-A2完成跨项目升级、回退、损坏和离库矩阵。保留点光、烟尘恢复的来源边界、全部失败与C04/C10性能欠账，不用中性场景结果替代大图或稳定60Hz资格。

[本轮报告](../../artifacts/c11-composite-effects-20261106/point-light-report-01.md) · [机器证据](../../artifacts/c11-composite-effects-20261106/point-light-report-01.json) · [点光合同](contracts/C11-A1-LIGHT-CUES.md)

## 前序进展：C11-A1 独立粒子历史恢复与普通双端限定验收（历史）

复合效果库源、release/6、显式应用、有限SDK时序和既有音频/动画限定交付证据继续保留。本步修复普通读档后独立烟尘历史缺失：沿现有有序准备所有者设置保存frontier，只在保存时捕获；仅非空历史使用native-player-save/6封装原1..5数据，1MiB历史、4MiB完整存档、版本/源/失败顺序和分区回收保留。已转移视觉所有权的异步保存即使最终历史为空，仍执行一次frontier捕获；不称零额外工作或延迟不变。定向首轮33过5失败，夹具准入修正后原5项通过，共38唯一用例有当前有效证据，不是单轮38全过。普通38秒Player/Studio各25条件、22语义输入通过，含暂停、保存读档、切场景与退出回收；另45秒两端各22条件、10输入与两次真实保存，源/组件/recipe序号及burst/seed/冻结矩阵精确保持。实际匹配PID/HWND的原生窗口中读档前后均可见高层残烟和低层扬尘；不是同Tick像素相等或听音。旧恢复画面缺失、5项夹具失败、初次编译失败及分析器finalCaptureTick观察口径失败均保留。没有每Tick历史复制或游戏专用分支；5秒为轮间超时，非硬实时。C11/C11-A1/GAP06仍PARTIAL，C11-A2完整升级/回退/损坏/离库矩阵未实现，点灯cue、脚步、听感及稳定60Hz未资格；C04/C10欠账不删除。

保存屏障使用同一个准备队列的可靠frontier；Runtime继续拥有权威状态，视觉准备所有者只提供已捕获的发射姿态。普通路径不读取陈旧本地Scene，不从当前transform猜旧烟，不重放脚本或声音。候选通过原Runtime准入后才安装有界历史，失败不替换活动会话；首个dirty seed保留相关原Part给既有转换，不复制整场景。旧1..5读取和空历史保存版本完整保留，只有非空历史选择新/6；外层文件格式1/3、原分区pack算法与失败回收不分叉。已转移视觉所有权的异步保存即使最终无历史，仍经过一次frontier捕获，不能据格式不变宣称零额外工作或没有延迟变化。本轮未重跑C04大图，既有C04证据保留其原来源边界，不证明本次保存协调在C04全场景无性能回归。

两轮38秒完整轨迹各25项条件、22语义输入，与两轮45秒视觉/再次保存轨迹各22项条件、10语义输入分别计量，不合并成新的独立单测。两次真实保存核对源、36组件及除lastTick以外的recipe状态、原触发序号和冻结矩阵；采集间无记录过期时不称实际覆盖过期回收。独立窗口目视确认烟尘连续，但不声称同Tick像素逐字节一致。退出场景payload、上传pending/reserved和已报告音频/视觉所有者归零，只代表跟踪资源，不代表全设备显存。

- `effect-history-player-01`：全部呈现间隔P95/P99/max为17.334/18.317/1493.201ms；仅排除列明的4条暂停/替换间隔后为17.333/18.305/22.671ms。语义输入接受→应用最大20.36ms；load决定→首次回绕呈现31.022ms；保存I/O wall最大4.4055ms。
- `effect-history-studio-01`：全部呈现间隔P95/P99/max为17.374/18.292/1502.459ms；仅排除列明的4条暂停/替换间隔后为17.367/18.232/22.755ms。语义输入接受→应用最大17.14ms；load决定→首次回绕呈现27.086ms；保存I/O wall最大4.6262ms。

上述呈现间隔不是GPU时间，首次回绕呈现不是完整资源首帧；语义回放输入不是物理输入延迟，排除项逐条见分析，未删未解释长帧。可靠音频publish/consume不是听音；无性能A/B或稳定60Hz资格。旧45秒恢复基线3→1绘制、239帧仅地板的失败保留；38秒完整轨迹的旧同Tick绘制为9→1。新版两种轨迹分别恢复为3→3和9→9。首轮38定向33过5失败和夹具修正后的5项复测按38唯一身份计；普通Player分析01的24过1失败源自错误要求切场景后的final仍保留历史captureTick，修正后Player按真实保存后的control观察；Studio未导出该中途字段，明确NOT_CAPTURED，其保存Tick由实际存档胶囊另证。两端final只证明pending已退休。原分析不覆写，不作为资源回收产品失败。

下一步：在现有复合效果纵切上补齐真实点光cue与相应普通路径覆盖，明确音频可靠交付与实际听感的区别，再按C11-A2完成跨项目升级/回退、损坏和离库矩阵。保留本轮恢复前失败、所有长帧与预算/版本/回收边界；不重复已完成C04同源恢复限定复验，不将不同回放或纯计数当作性能A/B。 C11-A2保持NOT_IMPLEMENTED；generic AI重爆炸22>16文件拒绝、原全局TS2322、C04保存wall748.7807ms及完整恢复/性能欠账、C10历史失败和设备范围均保留。C04显式同源恢复请求的既有21检查/画质/双端限定结果不重做、不计为本轮收益。

[本轮实测报告](../../artifacts/c11-composite-effects-20261106/history-recovery-report-02.md) · [实现与职责](../../artifacts/c11-composite-effects-20261106/history-implementation-review-02.md) · [38唯一CPU用例范围](../../artifacts/c11-composite-effects-20261106/history-checks-summary-01.md) · [实际双端目视](../../artifacts/c11-composite-effects-20261106/history-visual-review-01.json) · [恢复合同](contracts/C11-A1-EFFECT-RECOVERY.md)

## 前序进展：C11-A1 复合效果实现与普通验收前记录（历史）

复合效果的数据化源、完整依赖闭包、release/6、显式应用计划与可复制SDK recipe已实现。层/音频/灯光按cueId分配有限槽位，64 pending、有序延迟、JSON状态、cancel/clear和失败边界沿合同；原ray/damage不改。音频与动画的前序限定交付继续保留。

普通管理器宿主完成两项真实引入；applied-demo04经三个批准事务完成Tick1/13/30/2701权威观察。最后history0来自显式clear；旧03的history8虽已在参数寿命外，不能宣称GPU消失或缓存归零。实际预览最终为两效果各四张、共8张原生PNG，前次8图保留不重复计用例；framing02仅所选alpha/additive路径复用，opaque mesh新分支只受纯检查保护。预览wall不是GPU时间，音频明确未播放。

真实异步render阶段取消后，已观测worker/native身份退休，settlement62.0706ms；不扩展为所有同步编译阶段或超时证明。首轮Electron完成metal四样点、无项目heavy四样点（尾端45s）、4文件审核取消与第二次确认、pending关闭/重开无陈旧结果；3更新1新增与审核吻合，原库及原项目未变。关闭项目实际出现`RUNTIME_PORT_WORKSPACE_CLOSED`，首轮状态为PARTIAL_WITH_OBSERVED_PRODUCT_FAILURE。新版普通Studio实际打开同源项目后关闭，首页无WORKSPACE_CLOSED或警报；仅复验此边界，首轮失败保留。 修复后证据：`artifacts/c11-composite-effects-20261106/ui-close-fixed-02.json`、`artifacts/c11-composite-effects-20261106/close-workspace-01/implementation-review.json`。未采集Electron进程退出码或临时目录before；只记录正常UI关闭后owned身份与临时目录当前缺席。

本阶段定向记录按唯一身份分列：parser7、core8、recipe13、install8、apply9、metadata6、host4、UI隔离3、preview/framing8和UI身份6；不同修订仍按来源限定，不合成全当前源PASS。原audio7/animation8只列兼容，重复执行不累加。通用AI ChangeSet的22>16文件失败仍保留，批准的资源事务不改变该边界。

普通Player/Studio复合效果运行、输入/暂停/存读档和资源回收尚待，实际点灯cue、音频交付/听感与C11-A2跨项目升级回退/损坏/离库矩阵未完成。C11/C11-A1/GAP-06保持PARTIAL、性能NOT_QUALIFIED，C11-A2仍NOT_IMPLEMENTED。原全局TS2322及C04/C10失败和性能欠账保留；C04已完成明确请求的21检查/GPU/普通双端限定复验，不重做或计为本轮收益。

[阶段证据](../../artifacts/c11-composite-effects-20261106/progress-draft-02.md) · [UI首轮实际结果](../../artifacts/c11-composite-effects-20261106/ui-observed-01.md) · [复合效果合同](contracts/C11-A1-COMPOSITE-EFFECTS.md)

## 前序限定交付：C11-A1 音频与骨骼动画共享（历史证据范围）

音频沿原独立封存结果，动画现完成release/5单skin/完整clips/PBR闭包、lock/4独立项目副本、真实资源安装与显式实例绑定两个ChangeSet。原研究站和脚本未改；安装前后idle/walk八张960×540原生PNG逐字节一致。紧凑JSON排版修复保留16,000,000B模型/4MiB动画预算、版本、完整解析与引用保护，不报运行时性能收益。

当前核心8、安装10、预览4、宿主6、退休边界2项定向通过；真实源预算3组和音频兼容7项分列，重复检查不累加。独立Electron库管理、动作选择/四姿态、忙时关闭/迟到隔离等14条件通过。普通Player/Studio各27条件通过（同一组条件在双端验证，不是54个独立单测），各26语义输入、2保存1读档；实际保存walk Tick230/速度3:2、idle Tick764/速度1:1。仅证明两个权威状态与实际时点目视，不等于连续动画时序或物理输入资格。

原库位置在两端运行前移走，9个安装文件与独立来源保持一致，普通编译/启动/运行通过；这两份目录是同源研究站副本，只证明原库位置不可用时可运行。Project9/animation2/rendering1/UI4/SDK2→native-player11是当前显式支持合同，不静默升级。场景跟踪payload与pending/reserved上传退出后归零，不是整个显存；未显式选择audio、direct=null只核对宿主pending0/audioReleased，不授予听音或direct服务资格。

全部呈现间隔P95/P99/max为18.320/18.996/1216.825ms与18.425/19.369/1206.483ms；各剔除1条暂停和2条load关联间隔后的active为18.304/18.989/37.202ms与18.413/19.309/37.394ms。语义输入接受→应用最大5.429/16.041ms；load决定→首次回绕Tick呈现42.233/45.767ms（不是完整资源首帧）。03修改了walk保存时刻，不与02作性能A/B，稳定60Hz未资格。

首次pretty预算失败、Player01配置文件来源守卫失败、02双端walk覆盖失败及全局tsc原TS2322全部保留。C04请求已完成21检查/GPU/普通双端限定复验，不重复或归入C11收益；C04保存wall748.7807ms、完整恢复可见性欠账及C10原22PASS/2FAIL、208B/44B等问题继续开放。

C11/C11-A1/GAP-06保持PARTIAL，C11-A2为NOT_IMPLEMENTED。下一步冻结复合效果的数据化源与既有SDK recipe组合，再做跨项目选取、升级回退、损坏与离库完整矩阵；当前在用旧sourceHash的升级会拒绝，不隐式迁移实例。

[限定交付报告](../../artifacts/c11-animation-library-20261106/REPORT.md) · [源绑定验收](../../artifacts/c11-animation-library-20261106/acceptance-02.json) · [普通双端实际分析](../../artifacts/c11-animation-library-20261106/ordinary-animation-analysis-03.json) · [离库范围补充](../../artifacts/c11-animation-library-20261106/offline-source-review-01.json)

## 前序进展：C11-A1 动画普通验收前记录（历史）

显式release/5与lock/4保留资源、实例和项目版本的独立归属。核心、安装、预览身份和宿主取消定向检查通过；研究站两动作共8张原生蒙皮/PBR样本已逐张观察，两个真实ChangeSet完成资源安装与独立实例绑定，原项目和脚本不变。实际引入暴露JSON排版扩大源的问题，已用紧凑序列化清退该路径，不放宽16,000,000B/4MiB预算。隔离Electron构建通过，相关类型检查通过；全局天气测试TS2322保留。

动画普通Player/Studio、输入、存读档、回收和真实管理器交互尚未验收，C11-A1/C11/GAP-06仍PARTIAL；性能、复合效果及完整C11-A2没有晋级。下一步按实际Project9/animation2合同完成上述普通入口，不重复C04已有21项与双端复验，不把历史准入收益重新记账。C04约133/135ms接受读档到首次恢复呈现、保存wall748.7807ms及C10原失败保持开放。

[实施进展](../../artifacts/c11-animation-library-20261106/PROGRESS-01.md) · [来源与未验边界](../../artifacts/c11-animation-library-20261106/progress-01.json)

## 上一子范围：C11-A1 音频共享限定验收

音频沿用现有PCM WAV校验、独立素材库、不可变发布和项目批准文件事务。只捕获选中的一个音效与明确来源元数据，保留原字节；release/4和lock/3分别管理库版本与项目副本。安装不创建voice/bus/播放规则，不隐式升级SDK或catalog，运行时不读取素材库。旧默认静态类型分支已收紧，没有新运行时或游戏专用分支。

最终25项不同定向检查通过（核心7、安装11、预览/生命周期7），类型与相关UI lint/format通过。音频文件25MiB、单clip解码64MiB、项目独立PCM总256MiB和库原预算保留。末轮删除的是已准入payload缓存的重复查找；staging原本已检查实际文件大小，不能称为修复128MiB磁盘读取漏洞或新增性能收益。新增用例修复前10通过/1失败保留，修复后11通过；新真实ChangeSet复验单列，不重计旧10项。

采用抢滩Demo已有24kHz/单声道/120ms枪声，库与项目副本SHA一致。实际捕获发布后，通过一个ChangeSet安装、另一个只更新已有voice的clipId；原场景其他值与游戏脚本未变。普通Player/Studio各30秒、12/12输入接受应用，可靠音频发布/消费1668/1668和1667/1667，暂停Tick冻结、恢复、重开及资源退休通过。场景/音频跟踪payload退出均0B。该场景不覆盖大图跨区或存读档；那些保留C04/C10各自原证据，不能以重开代替读档。

剔除唯一明确host暂停间隔后，呈现P95/P99为17.661/18.693ms和18.137/19.040ms，最大24.869/32.478ms；输入接受到权威应用最大21.469/19.745ms。重开决策到首次重绕画面233.569/253.420ms，不能用相邻帧间隔冒充重启响应。无性能A/B或稳定60Hz资格；普通音频消费不等于逐样本播放或实际听感。Studio音频暂停中间字段未捕获，Player已捕获。

实际Electron独立管理验证了未打开游戏项目的音频筛选、元数据、显式播放到结束、停止复位、关闭重开无旧预览和主进程退出。短音效在手动停止前已结束，活动播放取消与迟到回调由专项检查覆盖；未声称声学回环、设备矩阵、最小宽度或多版本UI验收。普通双端与UI各自冻结来源；后续只有冷安装两行缓存取值改动，真实ChangeSet另验，不冒充重新运行native或新UI构建。

C11-A1/C11/GAP-06保持PARTIAL，C11-A2未实施。下一步以研究站已采用角色完成动画源、骨骼/skin/clip与模型/PBR的明确闭包和独立预览，再补复合效果；当前静态发布GLB实际不含骨骼和动作，不能仅按mesh入库。相关只读盘点不是实施通过。C04约113–114ms首次恢复相邻间隔、Studio保存wall748.7807ms、C10旧22通过/2失败及208B聚合、44B历史断言、性能/设备/耐久欠账全部保留。

[限定报告](../../artifacts/c11-shared-resources-20261106/REPORT.md) · [验收与源码边界](../../artifacts/c11-shared-resources-20261106/acceptance-final.json) · [下一动画纵切盘点](../../artifacts/c11-shared-resources-20261106/animation-preparation.md)

## 上一交付：C10-A3 三场景限定验证（来源范围保留）

研究站、炮堡与荒野商路完成同源固定画面对照及9轮普通 Player／Studio／关闭效果对照。探针边界已采用半格平滑混合；曝光诊断使用实际GPU值、时钟锚点和独立有界compute计时；效果纹理按所有者记录与回收。炮堡保留动态太阳、炮火与战斗，只通过原ChangeSet迁移曝光目标及精确权限。未增加游戏专用路径。

ordinary02/test03 的24项实际检查为 **22通过、2失败、0忽略**；两条旧聚合断言漏计208B设备uniform，仍记失败，未执行尾部断言不补算通过。后续ordinary03/test04只清退离屏单次失败编排，改为原配额内有界推进；4项检查通过，原失败541Tick和543Tick均实际出图，已有完整战斗帧与旧图逐字节一致。第一轮work配额耗尽、环境反射准备顺延，第二轮完成；不是普通帧率优化。九轮普通性能仍属于ordinary02，当前Rust/schema普通路径未变不代替新二进制实跑；Studio TS身份沿用各轮实际绑定。

实际全效果呈现P95：研究站17.215/17.296ms、商路20.477/20.458ms、炮堡18.489/18.449ms（Player/Studio，各场景统计范围不同）。商路相较关闭组18.067ms及输入最大18.824ms退步至约20.47ms和27.692/27.204ms；研究站load决策至首次恢复66.293ms较关闭组36.863ms更慢；炮堡重开决策至首回绕252.954→269.414/284.446ms，不能用相邻间隔缩短掩盖。独立曝光compute P95约0.179–0.242ms，已含于颜色跨度，不能重复相加或相减归因等待。

三场景按各自玩法验证输入、移动/战斗/跨区、存读档或重开与退出；场景资源分别87,533,020／489,993,488／201,064,888B退休至0。设备兜底与物理显存分开。Beach暂停仅有输入与普通曲线记录，状态冻结未捕获；其存读档/分区为不适用。固定EV研究站flow仍暗，实际两时点炮火照明不证明独立光度或全程画质。

C04指定同源恢复复验此前已完成21项检查及普通双端，无新增C04优化；约113–114ms首次恢复相邻间隔、Studio保存wall748.7807ms未消除。原44B frame-target、辅助player-save-probe编译、11项旧曝光推断和其他历史失败均保留。C10-A3仅限定实施验证PASS，C10/GAP-04仍PARTIAL；稳定60Hz、完整资源恢复帧、受控I/O输入、物理输入到光子、听音、设备耐久及动态GI均未获资格。

来源：[限定报告](../../artifacts/c10-three-scene-20261106/REPORT.md)、[验收边界](../../artifacts/c10-three-scene-20261106/acceptance-final.json)、[离屏修复复验](../../artifacts/c10-three-scene-20261106/offscreen-repair-analysis-02.json)。下一步C11-A1，先完成可选音频的库闭包、预览、不可变发布与项目副本，再扩动画/复合效果；不以单音频子范围完成整个A1。

## 上一交付：C10-A2 局部反射、曝光与室内外过渡（2026-11-06，限定通过）

已完成显式版本选择、catalog/5 依赖闭包、普通源线性 HDR 六面捕获与七级粗糙度预滤波、表面盒投影及混合、共享配额下的局部反射 atlas、GPU 自动曝光和变换区域。全局与局部镜面归同一 owner，清退原单镜面专属存储；没有新运行时、游戏分支或普通帧 CPU 读回。预算、源/内容版本、失效拒绝、失败会话及回收边界保留。

ordinary04/test04 来源绑定构建完成。当前闭包检查 **28通过、0失败、0忽略**；先前 **31通过、0失败、0忽略** 按未变来源复用，两组有重叠，不相加为59项新检查。最终背景签名绑定的研究站捕获包含两个体积、12面 HDR；四张固定 EV0 同镜头图与此前诊断画面逐字节一致。盒投影、重叠混合、全局回退、暖帧、曝光时序/HUD、预算和退休另有实际 GPU 检查。原20通过/6失败、错误接受时间材质、背景遗漏与中间修复记录均保留。

普通研究站 Player/Studio 各38秒、各24条匹配输入，内外移动、存读档、暂停恢复、音频控制与退出通过。活跃呈现 P95 为17.277/17.325ms，P99为17.745/18.312ms，最大64.300/31.046ms；接受到权威应用最大17.394/16.496ms。读档接受到首个恢复呈现57.979/57.866ms，不等于完整画面恢复或扫描输出。Player 的56.824832ms GPU异常属于64.3ms间隔的前一帧，不能混作同帧成本或直接相减归因等待。

《荒野商路》双端各80秒，原12输入、3次保存/1次读取、进入3区/离开1区、暂停检查点保持、恢复移动及静态分区依赖复用通过；实际观察夜间提灯、桥面河水和雨天。P95为18.201/18.268ms、P99为19.553/19.650ms，最大116.965/117.575ms包含读档；研究站统计则排除了关联读档窗口，两种口径不直接比较。商路 Player 恢复运行后仍有约47–51ms连续长帧，未隐藏或排除。

研究站跟踪场景载荷87,532,108B、商路489,993,488B均回收至0。研究站每端局部反射上传524,256B、发布1次、退休计数增加1；曝光1088B缓冲退出清空。普通观察没有逐项导出 active/pending atlas 库存，该项保持 **NOT_RECORDED**；计数、场景归零与专项 GPU owner 回收分别作证，不冒充普通逐纹理盘点或物理显存归零。

普通 Workbench 验证了真实资源ID展示、曝光/区域语义修改与撤销、非法零尺寸不落盘、背景改变引发明确反射版本错误并清图、显式重试恢复相同基线图。113项源最终恢复；原生会话和已记录临时目录退休。发现并修复非法草稿首次取消会失焦重复提交的问题：原真实事件检查2通过/2失败保留，最终5通过/0失败/0忽略；新版 bundle02 实际一次取消成功，随后合法编辑仍可提交和撤销。资源下拉只有一个合法项，未声称完成多候选替换。

C10-A2 按[合同](contracts/C10-A2-LOCAL-REFLECTION-EXPOSURE.md)的核心纵切限定通过，C10/GAP-04仍 **PARTIAL**；下一步 C10-A3 做炮堡、研究站和商路三场景统一同镜头画质、GPU成本、失效回收与普通过渡时序。当前固定 EV0 图片、瞬时观察和提交计数不等于普通自动曝光曲线。性能/稳定60Hz **NOT_QUALIFIED**，受控读档I/O输入、物理输入到显示、听音、设备/耐久、C04 Studio保存wall748.7807ms、原研究站加载不利结果及旧44B断言继续保留。

[完整实测与范围](../../artifacts/c10-local-reflections-20261106/REPORT.md) · [普通双端研究站](../../artifacts/c10-local-reflections-20261106/research-windows-analysis-02.json) · [商路兼容](../../artifacts/c10-local-reflections-20261106/frontier-replay-behavior-01.json) · [验收边界审查](../../artifacts/c10-local-reflections-20261106/a2-exit-scope-review-01/review.json)

## 上一交付：C10-A1 静态场景光照探针与普通游戏路径（2026-11-06，build03 独立来源范围）

以下保留 build03 当时记录；其 Editor 阻塞已由上节闭环，旧游戏实测未被改写为当前整体验收。

C10-A1 静态光照探针已完成真实离线烘焙、版本化资源与依赖闭包准入、有界异步读取、GPU空间采样及旧新驻留预算。研究站168探针/149有效，同镜头实渲染和普通Player/Studio各20条输入、一次存读档、暂停恢复及回收通过；探针112960B只上传一次、退出活动数据归零，736B禁用缓冲单列。荒野商路双端各80秒无探针昼夜/天气、跨区及存读档兼容通过。Workbench编辑视图仍因不同源投影拒绝探针，C10/C10-A1/GAP-04保持PARTIAL。

研究站无探针Player/探针Player/探针Studio活跃帧P95为17.251/17.197/17.314ms、P99为17.799/17.607/18.071ms；加载指令到首次恢复呈现34.853/51.503/47.597ms，Player增加16.650ms，保留不利结果，不把稳定性或输入最大值改善作全面性能收益。普通商路P95为18.130/18.162ms，读档间隔110.651/112.824ms。性能与稳定60Hz仍NOT_QUALIFIED。

下一步：按同源Editor合同 C10-A1-EDITOR-NATIVE-SOURCE.md 补齐Workbench编辑态的权威视觉源投影，保留对象/灯光/资源版本和失效检查；验证编辑视口实际探针渲染、资源重建、修改拒绝及退出。后续Editor候选源码与build03证据分开绑定。C04-A2/GAP-03、原44B frame-target断言及未测设备/耐久/物理输入欠账不因本轮推进而关闭。

[合同](contracts/C10-A1-LIGHT-PROBES.md) · [实测与完整失败记录](../../artifacts/c10-light-probes-20261106/REPORT.md)

## 补充验收：C04-A2 后续源码限定复验（2026-11-06）

2026-11-06后续源码限定复验：普通与测试构建成功，21项定向通过/0失败/0忽略，固定GPU PNG及权威/展示数据一致；无新生产优化。普通Player/Studio程序准入0.9561/0.6324ms，诊断0.6454ms且旧typed/metadata扫描未重现。接受读档到首次恢复呈现133.889/146.142ms，相邻旧帧到恢复帧115.013/117.702ms，不能混称完整恢复画面。双端各80秒、12输入、3存1读、跨区进入3/离开1、暂停恢复及跟踪payload489993488B→0通过。活跃P95 18.095/17.926ms、P99 19.348/19.126ms，输入接受到应用最大21.683/31.452ms。保存wall最大60.5342/76.2020ms；历史Studio748.7807ms仍未归因，本轮未复现不作已修复。诊断后台50.1336ms、owner58.3063ms，主要余量为solver解码、视觉转换和空间索引；不将本轮和历史全树差异归为C04收益。普通完整恢复端到端、受控物理输入与稳定60Hz保持未资格。当前C11计划及全部原失败/证据保留。

同源恢复限定交付已在当前源码复验，不再把旧任务当作未构建。C04后续按实测处理checkpoint解码/规范化和独立会话输出准备；预算计数的完整payload/envelope临时序列化在本轮诊断为4.2956ms，可作为下一项小范围研究，保留双层转义后的精确上限。另补普通完整恢复画面与逐次保存分段，不能用当前小于约1ms程序准入掩盖剩余整体成本。没有新增游戏专用分支、线程、缓存或提高预算；历史B13收益仅按原同源A/B引用。

[本轮报告](../../artifacts/c04-current-source-verification-20261106/REPORT.md) · [当前来源与测量](../../artifacts/c04-current-source-verification-20261106/verification-summary.json)

## 补充验收：C04-A2 同源恢复复验（2026-11-06）

本轮按明确请求复验已交付的后台程序准入与metadata去重，没有生产代码改动，不重记历史优化收益。当前普通及测试构建完成，21项定向检查通过、0失败/0忽略；固定镜头权威/视觉输出与GPU PNG一致。诊断程序准入0.5623ms，原typed程序转换、metadata捕获/比较阶段未重现；普通Player/Studio为0.6828/0.7048ms。B13同轮程序准入17.912→0.863ms与后台54.236→42.680ms仍是其来源绑定的历史结果，不能把当前与历史版本之间的全部变化归给本轮。

普通Player/Studio各80秒，旧帧→首次恢复帧的相邻间隔113.070/114.186ms，接受读档决策→首次恢复呈现132.796/134.690ms，活跃P95为17.911/17.973ms、P99为18.886/19.018ms；各12条回放输入接受→应用最大21.470/22.254ms。跨区进入3次/离开1次、三次保存/一次读档、暂停恢复和跟踪驻留489993488B→0通过，无审计丢失、截断或过载。诊断旧帧→首次恢复帧的相邻间隔为119.744ms，接受读档决策→首次恢复呈现为149.674ms，后台45.8588ms、所有者54.6412ms；首次呈现帧16.3031ms，第二次尝试才完成全部对象，完整帧8.4893ms。后两值是渲染帧边界，不是读档指令到完整画面的时延；普通首完整帧未采集。

保存I/O wall最大Player61.5468ms、Studio748.7807ms，合计177.1817/875.4573ms。Studio长尾为本轮新异常，当前只有聚合计时，无法指定是哪次保存或归因于I/O/调度；该wall包含排队、执行和完成通知消费。活跃成功呈现最大114.186ms为读档，没有748ms成功呈现间隔；这不等同实际显示、UI交互或物理输入资格。pending-save期间接受输入计数为0/1，不能据此宣称受控读档I/O输入已验收。C04-A2仍PARTIAL，性能与稳定60Hz NOT_QUALIFIED；原未选失败、设备/耐久等边界继续开放。C10当前交付和下一步保持，后续不得将本轮有限复验当作C04整体完成。

口径补充：113.070/114.186ms是旧帧到恢复帧的间隔，按同钟读档接受决策记录计算则为132.796/134.690ms，普通完整恢复画面与启动完整首屏仍未捕获，详见[时间口径附录](../../artifacts/c04-same-source-verification-20261106/interval-scope-addendum.md)。本次仅同步既有证据口径，不代表新执行或新优化收益。

[本轮实测](../../artifacts/c04-same-source-verification-20261106/REPORT.md) · [来源绑定汇总](../../artifacts/c04-same-source-verification-20261106/verification-summary.json) · [保存长尾边界](../../artifacts/c04-same-source-verification-20261106/save-wall-review.json)

## 上一交付：C04-A2 恢复时UI Sprite输出缓冲交接（2026-11-06）

同设备代恢复暂留已计账的裸Sprite缓冲并隔离旧槽位，完整新需求通过校验后才重新可绘制；原完整集合替换仍立即裁减，纹理/UI租约、失败及退出照常回收。本轮Player实际17通过/0失败/0忽略，其中GPU用例均显式执行；固定镜头GPU输出一致。普通Player读档首次呈现间隔126.110→113.066ms（-13.044ms），Studio122.896→114.787ms（-8.109ms）。对应活跃P95为17.982/18.006ms、P99为19.111/19.180ms；Player P99比原19.097ms略高，不能声称所有帧指标改善。12条回放输入接受到应用最大29.500→22.926ms、24.090→19.783ms。诊断单列读档132.344→122.019ms；后台47.4045ms与所有者56.0676ms仍占主要恢复成本。三轮各3次保存/1次载入、跨区折返、暂停恢复和退出通过，跟踪驻留489993488B→0，无审计丢失、截断或过载。后台保存I/O最大Player64.1929→92.2760ms、Studio62.1732→102.5815ms，合计181.3196→227.4209ms、178.0012→263.1059ms，未归因、保留不利结果；这不是读档间隔，也不以源码未改证明无回退。稳定60Hz仍未达标。 保存指标为io_started到主线程消费完成通知的wall，包含排队、执行与调度，不能等同纯文件写入。Player前两次保存无序耗时从{57.3214,64.1929}ms变为{66.8035,92.2760}ms，首次保存发生在恢复前，至少增加2.6106ms；第三次59.8053→68.3414ms。Studio没有逐次计时，不能排序或据此确定原因。 C04-A2仍PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步：本次恢复边界实现与有限验收已完成；依据mainline-exit-review.json中的原合同及AGENTS.md规则，C04-A2没有要求无限优化到未冻结的读档毫秒数，性能NOT_QUALIFIED不阻塞后续能力实施。按接受顺序将capabilityConsolidation.currentStep转C10、gapClosure.currentSlice转C10-A1：版本化光照探针/烘焙数据与动态对象采样。先盘点现有环境图、空间遮蔽、场景版本及资源管线，冻结缺失的数据与失效合同，再做普通Studio/Player和Demo纵切；不新增第二运行时或游戏分支。C04、C04-A2、GAP-03及N08/N09性能/最低配置/耐久/设备资格维持原开放状态，保存I/O波动和物理输入覆盖缺口留在性能欠账，不因推进C10勾选完成。

[合同](contracts/C04-A2-UI-SPRITE-RESTORE.md) · [实测](../../artifacts/c04-ui-sprite-restore-20261106/REPORT.md)

## 上一交付：C04-A2 分组输出快照与恢复帧准备（2026-11-06）

World直接生成独立分组组件表，Runtime按原完整容量计账交付，Player直接安装所有权，删除普通冷输出的平铺中间Vec与二次分组。保留禁用、未知和缺失类型、图/metadata/affine、原显式完整导出及失败语义。诊断快照捕获＋组件分组6.1246→5.4698ms；world 16通过/0失败/0忽略；runtime 10通过/0失败/0忽略；player 16通过/1失败/0忽略。固定GPU图一致，普通Player/Studio跨区、存读档、暂停、输入和退出回收通过。普通 Player / Studio 的读档呈现间隔为126.110 / 122.896ms，对B21的122.221 / 124.126ms分别+3.889 / -1.230ms，未获得一致整帧收益。普通活跃间隔P95为18.053 / 18.032ms、P99为19.097 / 19.359ms；12条回放输入接受到应用最大29.500 / 24.090ms。诊断capture+group从6.1246降到5.4698ms，净减少0.6548ms（10.7%），不是Player grouping marker减少1.0348ms全算净收益。后台程序准入普通为0.7073 / 0.7445ms，诊断metadata安装0.7985ms；复用仍生效，但不能把之前的优化收益再归给B22。三轮各3次保存、1次载入、跨区与折返、暂停/恢复、12条输入及退出通过；跟踪驻留489993488B→0，未丢审计或截断。稳定60Hz未达标。 C04-A2仍PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步：优先修复普通恢复中‘新UI尚未交付’被当作空Sprite集合的清退边界。保留现有完整绘制集retain_draws立即裁减与原测试；在同设备代、旧帧已禁用的恢复期间，显式区分UI待交付与确认空UI，仅暂留计入预算的裸输出缓冲，收到匹配新身份的完整scene+UI需求后复用并立即收敛数量。旧资源引用和异步任务仍清退，旧身份不可绘制，失效/取消/设备重建/关闭必须回收。先冻结合同，覆盖空UI、失败预算、版本拒绝、暂停和回收，再做普通双端回放确认实际整帧收益；不增加游戏分支、线程或长期缓存。C04-A2保持PARTIAL，未测项目不补勾。

[合同](contracts/C04-A2-GROUPED-OUTPUT-OBSERVATION.md) · [实测](../../artifacts/c04-grouped-output-observation-20261106/REPORT.md)

## 上一交付：C04-A2 视觉组件准入去重（2026-11-06）

单次局部类型分类替代视觉扩展缺席时的重复扫描，burst同次准入结果仅解析一次；无新旧灯光变化的对象跳过重复目录校验。保留禁用组件、3D/2D主校验、LOD/分区清退、预算与失败锁存。诊断视觉转换12.7866→9.6316ms；本轮Player定向45通过/0失败/0忽略，固定GPU图逐字节一致。普通Player/Studio各80秒跨区、存读档、暂停、12条输入和退出回收通过。普通Player读档122.912→122.221ms、Studio125.187→124.126ms，仅减少0.691/1.061ms；owner54.3115→51.9749ms、54.6424→53.4728ms，但后台分别增加1.0775/0.9849ms。诊断视觉12.7866→9.6316ms，灯光准入2.0200→0.4434ms、材质/相机/动画0.8964→0.4011ms，新分类0.2540ms；未改阶段也有波动，不能把诊断整帧139.589→129.010ms的全部差异归因于本轮。两端活跃P95为17.879/18.125ms，仍不满足稳定60Hz；12条匹配输入接受到应用最大22.844/21.781ms，不宣称输入延迟改善。 C04-A2仍PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步：C04-A2继续按实际消费者收敛约5.09ms运行时输出快照捕获和1.04ms组件分组中的无关复制；先明确独立版本化读模型与消费字段，保留预算、未知类型错误次序和失败处理，不能借用活动世界跨线程。后续单列恢复首帧约10.59ms sprite准备及资源等待；空间索引约7.01ms只构建一次不盲目重构。普通读档仍122–124ms，稳定60Hz、读档期间普通物理输入与跨设备资格保持待验。

[合同](contracts/C04-A2-VISUAL-COMPONENT-ADMISSION.md) · [实测](../../artifacts/c04-visual-component-admission-20261106/REPORT.md)

## 上一交付：C04-A2 独立求解器准备与恢复中转去重（2026-11-06）

独立求解器准备进入已有存储任务，清退Runtime外部恢复的中间checkpoint编码/再次解码；完整外部安全canonical、源权限、版本、容量与失败边界保留。普通Player/Studio读档由127.062/125.900ms到122.912/125.187ms；诊断solver后台与owner合计11.6252→10.5139ms，搬迁成本单列。Runtime 49通过/1本轮计数边界失败，Player 33通过/1失败/0忽略，原断言不改；新增独立生命周期检查通过。读档BeforeRead/AfterRead控制门检查通过，证明旧动作拒绝、控制不等待门释放和恢复无泄漏，仅宿主功能资格。双端跨区/存读档/12条轨迹输入与退出归零通过，固定GPU图一致。普通整帧收益有限：Player减少4.150ms，Studio减少0.713ms；所有者减少约10–11.5ms主要是工作搬迁，后台增加约8ms。诊断总读档127.540→139.589ms反而上升，非solver恢复与Sprite冷准备同时波动，不能把诊断或单轮局部节省当作稳定整体改善。 C04-A2 PARTIAL，性能及稳定60Hz NOT_QUALIFIED。

下一步：C04-A2 下一步按已测依赖减少视觉初始化约12–13ms中的重复组件分类/灯光准入，以及约5ms输出观察的无关数据复制；保留独立版本化输出、预算和错误次序。空间索引约7–8ms当前只构建一次，不盲目重构。完整读档仍约123–125ms，继续区分背景、所有者与呈现范围；普通窗口读档期间物理输入延迟、长时/跨设备60Hz资格仍待验证，不扩成无关功能门禁。

[合同](contracts/C04-A2-DETACHED-SOLVER-RESTORE.md) · [实测](../../artifacts/c04-detached-solver-restore-20261106/REPORT.md)

## 上一交付：C04-A2 恢复首帧实例上传准备（2026-11-06）

冷启动与增长帧集中上传 Sprite 实例，纯热更新保留直接队列写入；全批热提交候选已撤回并保留证据，原校验、预算、版本及回收边界不变。

冷启动与增长帧复用实例上传批次，将新 Sprite 缓冲及同帧已存在实例的变化集中上传；纯热更新保留直接队列写入，撤回候选一全批热更新路径并归档。恢复后Sprite准备P95（含过渡帧）为基线0.0487ms、候选一0.1196ms、最终0.0498ms。普通 Player/Studio 读档127.062/125.900ms，恢复首帧 render execution 25.2035/25.5032ms；历史B18 Player读档130.474/127.881ms、render 26.7732/26.6086ms，Studio 126.042ms、render 25.8727ms。普通收益小且未稳定；诊断 render 27.0775→18.9112ms未在普通路径复现，不能当作实质整帧收益。14项定向检查通过、0失败、0忽略，固定镜头GPU图片逐字节一致；双端各12条匹配输入最大值19.873/22.399ms，仅覆盖回放轨迹内输入，非物理输入或读档I/O内输入。跨区进入3/离开1、3次保存/1次读档、暂停与退出资源归零通过。保留画质、预算、版本与失败处理；C04-A2 PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步：C04-A2 回到剩余约65ms恢复所有者工作，细分视觉转换、求解器解码与空间索引重建的实际依赖和重复成本，同时定位Sprite冷准备尚未归因的成本；补齐读档I/O内输入的独立验证。区分wall、CPU cycles与GPU区间，不把残差直接称为等待；保持画质、版本校验、预算及失败与资源回收边界。

[合同](contracts/C04-A2-RESTORE-FRAME-PREPARATION.md) · [实测](../../artifacts/c04-restore-frame-preparation-20261106/REPORT.md)

## 上一交付：C04-A2 恢复展示上下文发布（2026-11-06）

恢复完整安装后复用普通UI发布，保留退休、预算、版本与失败边界。

恢复安装完成后复用普通UI发布端口，提交匹配的新context；保留渲染退休、UI/动作/输入安装及完整身份校验。诊断identity→context排队0.3926→0.0202ms有局部收益。普通Player读档129.183→130.474/127.881ms，Studio 126.042ms，未证明实质整帧改善；诊断149.985→134.264ms主要是读取/所有者耗时波动，不能归因于publisher。12条匹配输入最大值18.807→22.384/21.367ms，Studio 24.630ms，未改善且不归因于截图。当前Player 133通过/3原失败/2原忽略，Runtime224通过/1原失败及World112通过仅源绑定复用。GPU一致、跨区/存读档/轨迹内输入及退出回收通过；读档I/O输入未覆盖，C04-A2 PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步：C04-A2 细分恢复后约27ms的render execution边界：分别测量资源准备/上传、命令编码、GPU提交执行与呈现等待，再按实际依赖减少重复工作；保留计算与等待的独立口径，不再预设context需等待下一Tick。保持画质、预算、版本、独立DTO和失败隔离；读档内部输入边界仍须另行实际验证。

[合同](contracts/C04-A2-RESTORE-CONTEXT-PUBLICATION.md) · [实测](../../artifacts/c04-restore-context-publication-20261106/REPORT.md)

## 上一交付：C04-A2 后台准入复用与源会话分段（2026-11-05）

已清退音频/主准入的重复程序反序列化、JSON整包中间副本，以及场景元数据的组件深拷贝后销毁路径。音频预检结果与类型化程序在同次准入共享，全部版本、资源闭包、权限与失败检查保留。源会话进一步拆开世界/层级/空间、物理实体/绑定/驻留与动画；这些必要校验未删减。

程序准入59.722→18.563ms；普通旧版Player读档316.870ms，新版Player两轮288.756/283.314ms、Studio 289.358ms。同镜头高档GPU逐字节一致；63项定向通过、1项旧断言失败保留。双端12项自动输入、跨区、存读档、暂停与退出回收通过。C04-A2 PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步检查完整检查点解码/分区合并、源会话物理绑定和驻留重建的重复工作，并继续分离发布/消费边界。线程CPU与cycles仅支持本轮CPU成本归因，不等于具体OS锁/抢占证据。

[后台与源会话合同](contracts/C04-A2-ADMISSION-SOURCE-RESTORE.md) · [实测与失败记录](../../artifacts/c04-restore-admission-20261105/REPORT.md)

## 上一交付：C04-A2 求解器分段与视觉分区准备（2026-11-05）

已按实际依赖拆开求解器字节准入、内部编解码、绑定/权威、组件/层级/空间索引、音频/动画和视觉初始化。重复内部编解码约1.9ms，完整校验继续保留；主要冗余为视觉分区的逐对象全成员扫描与绘制数据二次复制，已改为共享定义、成员计数、增量计账和一次封存，删除旧路径。

分区准入14.952→1.088ms，视觉对象准备35.430→18.243ms；诊断读档333.940→318.831ms。普通Player两轮352.740/318.511ms、Studio 318.386ms，旧版Player 329.917ms；未证明普通总延迟稳定改善。53项通过、1项旧失败、1项显式ignore；架构门禁保留旧依赖违规。画面与12项输入/跨区/存读档/退出回收通过，C04-A2 PARTIAL，稳定60Hz NOT_QUALIFIED。

下一步优先后台准入与源会话重建，并核实未修改阶段的波动；没有把局部CPU节省当成稳定60Hz。真实项目362文件未改，资源预算和版本/失败边界保留。

[恢复细分合同](contracts/C04-A2-SOLVER-VISUAL-RESTORE.md) · [本轮实测与限制](../../artifacts/c04-restore-solver-20261105/REPORT.md)

## 上一交付：C04-A2 同次读档重复准入（2026-11-05）

已分开测量后台和模拟安装的wall/线程CPU成本；单次规范化后的不可变源交给后续准备，删除重复规范化与版本摘要，没有跨会话跳过校验。同轮前后旧版对照读档387.089–396.197ms，候选诊断333.743ms，普通Player/Studio329.121/330.048ms；后台约198→138ms，模拟安装仍158–166ms。

普通两端跨区、存读档、暂停/恢复、12项输入与退出回收通过，同镜头高档GPU图片逐字节一致。35项边界及1项诊断检查通过；3项旧断言失败以优化前实现复现并保留，1个导出辅助用例仍ignore，不声称全绿。真实362文件未改。**C04-A2和C04整体仍PARTIAL，稳定60Hz NOT_QUALIFIED。** 下一步继续源世界/物理初始化、完整求解器恢复和视觉初始化；C05编辑接续与C09首屏欠账保留。

[读档合同](contracts/C04-A2-RESTORE-COST.md) · [实测及失败报告](../../artifacts/c04-restore-cost-20261105/REPORT.md)

## 上一交付：C04-A1 原生会话画质（2026-11-05）

普通Player/Studio已支持低、中、高会话画质，原生确认实际档位；修改选项在下次启动/重启生效。严格源校验、原预算、主画面/UI分辨率和存档身份保持。两款Demo高档与旧默认GPU截图逐字节一致，低档设备重建保持画质，Studio选择/非法参数/重启/退出通过。六轮跨区存读档与抢滩连发回放均完成，资源退休；失败与合法终态音频取消全部保留。

商路低档辅助目标减少75%，但活跃P95高/低24.664/25.035ms，读档693/686ms；Studio读档768ms。抢滩连发P95高/低31.900/33.717ms，不能用降画质解决CPU长尾。**A1限定功能通过，C04整体PARTIAL，稳定60Hz与设备资格NOT_QUALIFIED。** 当前继续C04-A2，细分读档后台约367ms与所有者安装约295ms；C05接续和C09首屏欠账保留。

[画质合同](contracts/C04-A1-RENDER-QUALITY.md) · [实测报告](../../artifacts/c04-render-quality-20261105/REPORT.md) · [读档成本合同](contracts/C04-A2-RESTORE-COST.md)

## 上一交付：C05-A6.4.3.2.3 原生源接续（2026-11-05）

变换提交/撤销不再卸载原生视图；资源身份和固定渲染载荷一致才复用已有资源。私有观察视角持续保留，Home采用新作者相机；固定投影变化真正退休并重新准入，失败不自动重试。普通Studio三轴提交、撤销、相机、取消/退出通过，普通Player/Studio同源PNG字节一致，真实362文件未动。

移动同回放19.681秒→5.953秒（最终小修4.991秒，含预览）；单独提交3.271–4.634秒、撤销3.407–4.776秒仍是性能欠账。16项拥有者、6项窗口并发及2项原生检查通过。A1–A6限定功能闭环通过，**C05整体仍PARTIAL/NOT_QUALIFIED**；下一主线C04-A1质量档位与成本归属，不继续把功能门禁扩大到未测60Hz。动态编辑、完整文本/组件库、设备等原边界保留。

[合同](contracts/C05-A6-NATIVE-HANDOFF.md) · [实测报告](../../artifacts/c05-native-handoff-20261105/REPORT.md)


## 上一交付：C05-A6.4.3.2.2 原生变换预览（2026-11-05）

普通Studio引擎画面支持移动、旋转、缩放；拖动只准备临时状态，释放时复用语义事务并校验捕获源版本。父子TRS共享实现，保留私有观察相机；Escape、失焦、工具切换、撤销和退出验证通过。方向光/作者相机边界及普通Player同源GPU图片通过，真实游戏文件未改。

14项拥有者、9项数学与源检查、2项原生检查通过，退出无原生进程/临时目录。**父项C05仍PARTIAL**：语义提交后仍冷刷新19.7–21.2秒，下一项.2.3处理资源接续及观察视角连续性；不声称流畅编辑或60Hz。

[合同](contracts/C05-A6-NATIVE-TRANSFORM.md) · [报告](../../artifacts/c05-native-transform-20261105/REPORT.md)


## 上一交付：C09-A3.2（2026-11-04）

跨区稳定引用、3D静态物理区域驻留和远端查询可用性已限定验收并接入《荒野商路》。534个逻辑物理体保留，回放保存时仅21个驻留；未驻留查询明确报错，不视为无碰撞。移动扫掠先恢复依赖，动态接触链保守全驻留；权威经营继续。完整求解器存档校验驻留集合、固定姿态和版本，逻辑容量预算不因卸载放宽。

61项物理源检查与1项容量/同ID重生补充、2954 Tick经营对照、普通Player/Studio各80秒、同镜头GPU字节一致及退出回收通过。两端52/52输入应用，存档约3.98MB→2.50MB；P99为18.95/18.80ms，读档长尾仍约375/367ms，不能声称稳定60Hz。C09-A3仍部分完成，下一项**A3.3导航驻留/跨区路径**，A4权威分区存储未开始；A2欠账保留。下方早轮“当前/下一项”为当轮记录，以本节及唯一计划为准。

[物理驻留合同](contracts/C09-A3-PHYSICS-RESIDENCY.md) · [实测、失败与范围](../../artifacts/c09-physics-residency-20261104/REPORT.md)


2026-11-04 C09-A2跨资源纹理续轮：完整纹理由模型强持有、设备弱索引共享，清退静态模型独占上传；构建产物携带已固定哈希的完整像素指纹，原预算/版本/错误边界保持。42项CPU/GPU检查、普通双端80秒跨区/存读档/输入/退出回收及同镜头GPU字节一致通过。净减少135.93MiB上传，有工作轮次87→74；三组完整首屏中位2.720→2.694秒，改善有限，末组略退化，历史2.568秒未恢复。资源准备提前185ms而材质仅提前31ms，下一步处理材质需求迟到及默认管线初始化；构建期计算成本单列，未宣称编辑器点击到画面整体加快。稳定60Hz和读档长尾仍开放，当前继续C09-A2。见[实测报告](../../artifacts/c09-texture-sharing-20261104/REPORT.md)。

2026-11-04 C09-A2共享执行器续轮：材质按模块/缺失变体有限步骤交还原2线程池，清退整项编译独占；版本、取消、错误作用域和原配额保持。33项CPU/GPU检查、普通双端80秒跨区/存读档/输入/回收及同镜头GPU字节一致通过。资源最长排队117–151→17–25ms，三组完整首屏中位2.875→2.806秒，仍未恢复历史2.568秒；首组缓存波动全部保留。上传字节利用率95.06%，没有未触及配额却闲置的待上传轮次。启动最长Player30.74ms/Studio29.53ms，读档/恢复与稳定60Hz仍开放；当前继续C09-A2。见[实测报告](../../artifacts/c09-cooperative-20261104/REPORT.md)。

2026-11-04 C09-A2准备/上传重叠续轮：清退读取/上传共槽、哈希顺序消费及复用绑定误占GPU配额；有界结果观察、跨阶段材质复用和双任务准备接入普通路径。28项CPU/GPU检查、双端80秒跨区/存读档/输入/回收及同镜头GPU字节一致通过。完整首屏同轮3.305–3.306→2.799–2.840秒，仍慢于历史2.568秒，当前继续C09-A2，A3尚未开始。每轮仍8MiB/16项GPU工作，CPU装配另限64part；线程仍2、图程序16、GPU768MiB不变。启动最长Player30.11ms/Studio32.24ms，读档476–488ms与恢复45–52ms保留，稳定60Hz不提升。见[本轮报告](../../artifacts/c09-overlap-20261104/REPORT.md)。

2026-11-04 C09-A2（上一轮）：后台材质图编译、有界静态上传及退出显式回收已通过限定验收，清退普通渲染线程中的同步图准备和整模型上传。24项CPU/GPU定向检查、普通双端各80秒跨区/折返/存读档/输入/退出通过，同镜头GPU图片逐字节一致。启动最长间隔Player286.03→27.14ms，Studio25.27ms；P99仍约19ms，读档476–488ms、恢复后约50ms保留。8MiB/16工作项配额下完整首屏就绪2.57→3.22秒，后续须优化准备/上传重叠，不能声称完整加载提速。见[报告](../../artifacts/c09-background-upload-20261104/REPORT.md)。下一项C09-A3；C09整体、C01及N08/N09和稳定60Hz仍未完成。

2026-11-04：用户要求将与成熟引擎的剩余差距逐项补齐并在 Demo 验证。当前执行 [差距闭环序列](ENGINE-GAP-CLOSURE.md)，C09-A1/A2 已通过各自限定实现验收，当前继续 C09-A2 首屏回退闭环；C09-A3 权威活动与物理导航驻留尚未开始；后续世界活动/物理导航驻留、分区持久化及其他六组差距保持未完成。已有 C06–C08 限定交付不重写，N08/N09 资格不自动提升。

2026-11-03 C08：昼夜、天气和夜灯已成为可复用环境预设，独立库发布/版本管理、跨项目选中引入、四时相原生预览和参数应用通过限定验收。库副本与场景参数独立；原生运行不依赖素材库。修复了静态场景跳过时间环境更新导致旧版本天空被拒绝的问题，静态几何仍共享。普通 Player/Studio、暂停恢复与回收通过；本地库新增三套 r1。见[合同](contracts/C08-ENVIRONMENT-PRESETS.md)和[报告](../../artifacts/c08-environment-presets-20261103/REPORT.md)。中性场景样本不提升稳定60Hz，既有类型检查负例错误与性能缺口保留。

2026-11-02 V13：可复用的已提交Tick昼夜、太阳轨道、晨昏天空/环境反射和夜间点光已接入《荒野商路》。普通双端跨区、输入、暂停、前后向读档与回收通过，保留16个分区及原预算。p99约19.9/20.5ms，首次呈现175–183ms长尾保留，稳定60Hz资格不提升。见[昼夜合同](contracts/DAY-NIGHT.md)与[验证报告](../../artifacts/frontier-day-night-20261102/REPORT.md)。

2026-11-02 G10环境候选：聚落铺面、本地道路、三种树冠与分枝灌木已通过标准模型发布接入。可编辑源码快照扩为64MiB，小快照分类阈值、资产预算与哈希/版本/失败边界保留，14项定向检查通过。普通双端实景、输入、东桥折返与回收验证完成；p99约20.3/20.1ms，仍不提升G10、N08-09或稳定60Hz状态。见[结果与覆盖范围](../../artifacts/frontier-settlement-20261102/REPORT.md)。

2026-11-01 C07：独立素材库管理器已完成限定验收。启动页无需游戏项目即可接入多个库、导入静态模型/材质/贴图、修改信息、发布版本及回收恢复；移除连接与系统回收站删除库明确区分。库与项目各自管理版本，仅选中素材及依赖交付完整项目副本。人工引入改为资源级确认和既有项目事务，AI ChangeSet 审批与预算保持；旧单库、项目必需和人工逐文件 ChangeSet 编排已清退。18项新边界、20项既有回归、7项真实素材交付、15项实际界面交互及小窗口布局通过。岩石/锯木棚在移走库与暂存后通过普通双端独立运行及回收，普通构建与候选151个前端/主进程产物逐字节一致。见[合同与入口](contracts/C07-INDEPENDENT-ASSET-MANAGER.md)和[报告](../../artifacts/independent-asset-manager-20261101/REPORT.md)。C06原范围证据保留；G10、N08-09/G07和稳定60Hz资格不变。

2026-11-01 C06：共享静态素材库已完成限定验收。静态模型、材质、PNG/JPEG 使用不可变版本与完整项目副本，复用导入、发布和完整 ChangeSet 审阅；Studio 支持预览、入库、引入、升级回退、本地冲突与取消。岩石/锯木棚跨项目、离库重新发布/构建和普通双端运行已验证，原生源与运行产物审阅边界明确分开。见[规格与使用入口](contracts/C06-SHARED-ASSET-LIBRARY.md)和[验收报告](../../artifacts/shared-asset-library-20261101/REPORT.md)。原 G10、N08-09/G07 性能缺口和历史失败保留，不以静态负载提升稳定60Hz资格。

2026-11-01 G10追加（货车/聚落）：用户选定的Tripo货车和独立轮组、3处货栈、3处工坊已接入，其余10处保留商行。普通Player西部往返与Studio经营/新进程读档、实景和回收通过；32MiB源码预算误计入导入二进制的问题已按通用资源规则修复，13项定向检查通过。运行程序未变；稳定60Hz不提升，G10仍IMPLEMENTING。见[本批接入报告](../../artifacts/frontier-models-20261101/INTEGRATION-REPORT.md)。

2026-11-01 G10追加：用户选定的Tripo单层商行已按标准可编辑资源流程接入16处；引擎、碰撞和玩法未改，普通Player跨区往返与Studio经营回放、资源回收通过。候选为静态外观，不含内室；G10仍IMPLEMENTING，稳定60Hz等资格不提升。见[商行接入报告](../../artifacts/frontier-tripo-20261101/INTEGRATION-REPORT.md)。

计划：`engine-product-development/1`，文档修订25，2026-10-25。负责人已授权 N10-01–08 实施重构；运行会话、输入与可见交互、控制规则与权威计算、版本化输出、增量视觉准备与音频/资源/存储服务纵切已接入普通路径并验收，普通入口与宿主装配亦已收敛；N10-08 已依据测量保留独立职责所有者，清退重复准备工作并优化普通构建的命令重放；当前入口为 N08-09。没有因此获得新性能资格，也未启动持续Goal。继续建设自建引擎，清空引擎与Godot替换已撤回。

## 阅读入口与权威

2026-11-01 当前显式交付为 [G10 荒野商路](../history/ENGINE-WORKLOAD-EVIDENCE.md)。最终源版本已完成约2×2公里地图、用户选定地表/木纹材质、贸易—订单—建设—生产闭环、普通 Player/Studio 输入与新进程恢复，以及东向跨河长路线的保存续行抵达。F02进一步完成商行/货车与HUD改进、16分区36静态成员的视觉/资源按需加载；普通Player同会话东向往返、Studio远端读档返程和Player经营存档恢复通过。权威世界、碰撞与源描述仍常驻，实体/物理/导航分页尚未实现，其余远区覆盖、内容密度和经营平衡继续开放。当前范围与失败见[本轮报告](../../artifacts/frontier-partitions-20261101/REPORT.md)，首版证据保留在 `artifacts/frontier-trade-20261101/final-acceptance.json`。原 [G09 研究站](../history/ENGINE-WORKLOAD-EVIDENCE.md) 与海滩工程、证据和未完成项保留，不自动提升 C01/G07/N08-09 或稳定60Hz资格。

2026-10-31：V10已交付可复用的屏幕空间局部遮蔽与单次漫反射补光，相机显式选择、模块自有资源及依赖编排接入普通Studio/Player。真实GPU、同镜头炮堡及双端输入/生命周期验证见[空间照明规格](SPATIAL-LIGHTING.md)。这是有限范围的局部照明能力；首兵约189–198ms长尾、完整GI、稳定60Hz与人工听音仍未验收，不改变N08-09/G07状态。

当前角色资产纵切已接入严格的 Tripo 派生任务、版本化 PBR 动画导入和普通场景资源；相关预算、字节移动与引用校验修复见[角色资产合同](contracts/CHARACTER-ASSET-IMPORT.md)。开发图像解码与精确 Mip 输入转换已按同负载测量优化，替换旧重复工作；[交付证据](../../artifacts/tripo-soldier-20261029/REPORT.md)仍保留约0.23秒角色冷出场及稳定60Hz未通过项，不改变 N08-09/G07 或生成 checklist 的完成状态。

| 文档 | 唯一用途 |
| --- | --- |
| [目标架构](ENGINE-MAINLINE-ARCHITECTURE.md) | 按业务主线定义职责、状态与依赖；不从旧代码倒推目标 |
| [代码组织与结构收敛](ENGINE-CODE-ORGANIZATION.md) | 整体目录、目标库边界、唯一状态所有者、实际代码迁移与清退顺序 |
| [实现规格](ENGINE-IMPLEMENTATION.md) | 模块端口、阶段语义、版本交付、资源与生命周期协议 |
| [ADR 0033](../architecture/0033-responsibility-first-runtime-framework.md) | 本次架构决策、重写边界及与既有ADR的关系 |
| [机器计划](ENGINE-PLAN.json) | 唯一任务、顺序、状态与验收来源 |
| [生成Checklist](ENGINE-CHECKLIST.md) | 按新架构施工和核验；不得手工标记完成 |
| [验收与测量](ENGINE-VALIDATION.md) | 纵向场景、测量边界、既有预算与失败处理 |
| [当前基线](ENGINE-BASELINE.md) / [来源登记](ENGINE-BASELINE.json) | 已有资产、限定证据、已知失败和未完成资格 |
| [工作流](../ENGINE-FRAMEWORK-WORKFLOW.md) | 修改顺序、当前入口与定向检查 |
| [归档记录](RESET-RECORD.md) | 原文快照、哈希、历史隔离与恢复方式 |

产品范围由MVP、后续已接受ADR及[能力范围v2](../design/ENGINE-CAPABILITY-SCOPE.md)共同约束；2026-11-12用户已移除Windows桌面单机限制。跨平台2D/3D/mixed按能力档案分阶段交付；基础N12包含Linux/macOS、触摸/手柄与文字等补齐，联网、移动/Web及主机进入N13。目标不等于已实现，旧Windows验收按原来源保留。

## 建设目标

主线为：输入与交互 → 控制规则与权威计算推进Runtime → 版本化提交 → 各输出管线 → 设备。

Game IR、脚本与资源源文件是持久创作权威。运行会话拥有游戏运行态；视觉、音频与UI各自维护其派生状态和设备生命周期。窗口负责平台输入输出，Tick是逻辑推进周期。规则执行、权威计算与状态修改在明确阶段内协作，不强行增加消息转发或复制。

模块先按职责、输入输出、状态所有权和完成条件设计。现有执行位置在职责迁移期间继续遵守已接受约束，线程数量、任务图和新调度策略到N10-08才按证据决定。

代码分为产品工具、引擎领域、基础计算和平台实现。Player收缩为装配与生命周期宿主；运行、交互、视觉、音频、资源、存储分别拥有状态。目标库边界及具体旧文件的拆解见代码组织方案；新增生产依赖须在N10-01冻结并修订ADR0029/实际门禁后实施。可复用底层能力不意味着保留现有包办对象。

## 重写范围

| 范围 | 策略 |
| --- | --- |
| 输入准入、运行会话编排、阶段执行、提交与输出交付、生命周期协调 | 按目标契约重建运行框架；适用模块允许实质重写 |
| ECS、脚本VM、物理/导航/动画算法、渲染/音频后端、资源解析 | 优先复用；不符合新所有权、增量或生命周期契约时定向替换 |
| IR、唯一Game SDK、隔离要求、测试原断言、预算、失败 | 保持权威和可追溯性；公开语义变化须版本化并验证真实安装合同 |
| Studio创作、AI审批与审计 | 通过工具和会话接口连接；不进入普通游戏每Tick主线 |

唯一运行库仍为`ai-game-runtime`，world与QuickJS保持独立。新框架在现有产品体系中替换旧流程，不创建第二套永久运行库、玩法世界或历史SDK回退。候选路径用于隔离验证；普通入口完成替换后删除被取代的调用和临时适配。

## 实施路线

新增N10“按职责重建运行框架”，是唯一计划的一部分：

1. N10-01：冻结契约与失败基线，完成可执行的输入→规则→世界提交纵切。
2. N10-02：接通键鼠/UI动作、输入取消与按可见版本交互。
3. N10-03：落地控制规则、权威系统、阶段可见性和失败边界。
4. N10-04：落地版本化提交及分类型输出，分清可靠事件与可合并状态。
5. N10-05：完成视觉场景、姿态、UI布局和增量失效的真实显示纵切。
6. N10-06：接通音频、资源、存储与会话生命周期，完成真实输出和退休。
7. N10-07：普通Studio/Player运行新主线，验证受影响行为并清退旧流程。
8. N10-08：依据已测依赖和成本决定执行模型；需要时优化并复验，不预先承诺加线程。

随后继续N08平台/内存/性能/长时资格及N09完整交付；外部暂缓不阻塞无关结构实施，但仍限制最终资格。原33项任务、99条验收与证据保持原身份、原状态；它们不自动证明新框架。N10-01–08 纵切与执行模型已验收；当前入口为 N08-09，完整性能资格尚未完成。任何文档、接口或目录完成都不等于运行交付。

## 推进与完成规则

每步应有可运行纵切，实施、定向检查、普通入口及必要修复连续推进。失败基线可以指导施工，无需先通过最终60Hz资格。必要校验、容量、取消、失败会话和真实设备退休不能以低延迟为由删除。

每步登记“原文件/对象→新所有者→保留接口→删除字段/调用/适配”。已迁移职责在本步清退，不全部拖到N10-07；新门面、改名或把大文件搬到另一个文件不算结构完成。检查中心对象职责、跨域内部引用、重复转换和临时适配是否实际减少。

先运行与变更风险匹配的检查。改变共享行为再扩到普通双端；测量同时报告CPU执行、等待、GPU、呈现、帧龄和输入因果，不以平均频率或窗口回调变短证明稳定60Hz。

状态只改机器计划，再生成Checklist和下载副本。原始成功、失败、忽略和负责人暂缓记录留在证据位置；旧推进日志只作查证材料，不再提供下一步。安装、发布和客户端替换不在本次授权内。

N08-09 已完成本轮平台边界、版本化UI/画面合并及普通双端生命周期验证；A1/A2 通过，A3 的完整60Hz档案仍开放。当前任务不跳转，详情见[平台与画面就绪合同](contracts/N08-09-PLATFORM-CADENCE.md)。

N08-09 A3已细分角色碰撞查询/运动计算/写回，以及渲染需求解析/控制器输出安装。普通路径清退静态绘制结果完整复制和控制器冷材质反复重装。当前软件输入P95为55.01/49.27ms、完整呈现CPU墙钟P95为11.73/11.09ms、呈现间隔P95为18.67/18.48ms（Player/Studio），输入回调P95为0.07/0.06ms。短窗呈现间隔仍未稳定在16.7ms内，A3完整持续60Hz资格未完成。 下一步细分形状投射的候选筛选与窄相位成本，结合查询次数和同线程周期定位可复用准备；继续对照控制器必要更新的编码结束/提交与帧启动长尾。只替换有测量依据的重复工作，保留版本栅栏、完整准入、容量、取消与失败处理，再做既定持续60Hz资格。 53个不同相关Rust用例通过，保留原身份与断言；其中32项physics/runtime依据未改变的完整非Player及vendor源码复用，只有Player借用适配继续修改。实际GPU生命周期8场景、依赖边界4场景、普通Studio/Player及裸Player12场景通过。双端各120次软件输入、音频五阶段WASAPI回录、暂停/单步/恢复、同槽存读及坏档失败、Studio重启/停止/准备中取消、关闭退休均有原始断言。 见[当前验收](../../artifacts/engine-product/N08/character-demand-20261024/acceptance.json)。

## N08-09 A3 提交与就绪长窗进展（2026-10-24）

[本轮源码绑定验收](../../artifacts/engine-product/N08/submit-readiness-20261024/acceptance.json)。对齐模拟期限/执行/提交、视觉准备、窗口UI快照、上下文排队与渲染消费；分开控制器矩阵/权重上传、计算编码、状态复制及主编码结束。实测迟到含上游执行增长和前一渲染帧尚未结束，UI paint本身不是主要成本。

普通dev路径优化既有物理适配器/Rapier3D/Parry3D，保留调试断言及enhanced-determinism；视觉准备清退整行复制后覆盖旧动态字段，只复制保留字段并构造当前变换/动画，原Part版本、字节预算及失败处理不变。无新线程、依赖或呈现模式。

当前长窗软件输入P95为48.69/49.42ms，完整呈现CPU墙钟P95为10.64/10.65ms，提交间隔P95为17.39/17.35ms，呈现间隔P95为18.65/18.58ms（Player/Studio）。稳定60Hz及完整产品资格仍未通过，A3保持开放。

## N08-09 A3 当前进展：呈现长尾分段与重复解析清退（2026-10-25）

[源码绑定报告](../../artifacts/engine-product/N08/presentation-boundaries-20261025/REPORT.md)。

同帧对齐复现Player 20.9759ms呈现间隔：启动间隔16.3478ms，加上本帧较前帧多4.6281ms的启动到呈现耗时。该帧视觉准备5.2541ms但提前6.4472ms就绪；渲染启动仅迟0.0745ms。GPU主通道1.4592ms，surface acquire 0.0386ms、present调用0.2116ms。Studio 20.2904ms同样主要来自渲染CPU墙钟增长（3.2367ms）。最长尾集中在姿态更新轮次，控制器提交、资源和命令准备共同增长；CPU墙钟含抢占/驱动调用，不能全称纯计算。

在platform/renderer内将阴影与主通道需求合为一次帧内收集，保留资源与语义实例的借用直至编码；删除两次独立遍历及主通道编码阶段的重复资源查找。本负载每帧实例查询2304→1152，两通道候选/实际提交数量不变。没有跨帧缓存、新线程、绑核或优先级改动，保留各通道可见性、透明/覆盖排序、姿态发布、版本和失败边界。

A3完整稳定60Hz资格保持NOT_RUN，roadmap不提升。

分开跟踪新出现的渲染启动迟到/窗口唤醒长尾与渲染CPU墙钟波动：Player Tick1699迟启动8.8852ms，Studio Tick1696则在需求、资源和命令阶段增长。继续减少姿态更新轮次的重复工作，需同轮OS证据才能区分抢占、中断、锁和实际执行；不得直接归为计算或外部噪声。

本轮GPU时间戳仅覆盖同帧主render pass，不含阴影、姿态compute、上传、GPU排队、DWM或物理扫描显示；surface acquire/present为CPU调用边界，不能当物理输入到光子。保留版本、失败及设备处理，不把诊断绑核并入普通路径。

完整预设/长期/设备60Hz资格仍开放；历史效率核17–28ms Tick尚未复现归因，原始失败/INVALID账本/忽略及人工听音、管理员堆、第二设备暂缓均保留。

## 当前画质纵切

V01–V04 画质纵切均已按限定范围验收。V04 通过显式版本化组件提供静态破损网格三态预加载，以及按已提交 Tick 捕获、扩展和过期的水面法线/泡沫扰动；共享展示数据直接读取，没有新增线程、纹理目标或游戏专用分支。海滩四艘艇和水面命中已接入，整船变色代码、材质覆盖、旧平面水圈发射器及对应写权限已删除。11 组回放保持玩法状态一致（仅扣除已删除水圈的发射记账），普通 Studio/Player 输入与生命周期通过。多目标同机位 GPU 场景跨度 P95 为 2.520→2.574 ms，CPU 提交 3.154→3.275 ms；三态预加载额外驻留约 16.2 MiB，切换不重复加载。详见[破损几何与水面交互规格](DESTRUCTION-WATER.md)。本次不包含运行时断裂/流体求解，不代替 N08-09、完整稳定 60Hz 或人工听音验收。

V05 公共场景绑定与效果通道组合已按限定范围验收。公共绑定所有权从水面迁至独立管理器，各效果声明自身资源、依赖与通道；中央执行器只解释通用命令。旧布局文件、水面完整场景绑定、中央效果枚举/分发和附件/依赖硬编码已清退，阴影以实际纹理身份处理同尺寸替换。11 项定向检查通过，保留 3 项未运行的 opt-in 用例；5 个固定视角逐像素一致，普通 Studio/Player 开战、开火及关闭回收通过。交错同负载采样的 CPU 提交 P95 为 3.224→3.052 ms，GPU 场景跨度为 2.676→2.458 ms；批次波动明显，不据此宣称提速。纹理目标与资源驻留计数不增加。显式内置模块装配、私有着色器槽位和两阶段执行约束仍保留，没有引入动态插件图或游戏专用分支。详见[组合规格与验收范围](RENDER-PIPELINE-COMPOSITION.md)，不提升完整稳定 60Hz、物理输入延迟或人工听音资格。

V06 已按资源依赖收敛执行编排，替代 V05 当时保留的固定两阶段约束。删除 Phase、compile_phased、ReadyFrame 和两套分发循环；公共帧资源目录承接成像模块发布的 HDR 目标，消费者自行解析资源与绑定用途，中央模块不再索引成像纹理或读取粒子深度绑定。当前离屏捕获、HDR 与透明通道在需要窗口输出前编码，成功获取输出后才完成成像/UI 并统一提交；失败帧不能重试或完成。12 项定向检查通过、3 项 opt-in 明确保留未运行，5 视角逐像素一致，普通 Studio/Player 开战、暂停恢复、开火、重开和关闭回收通过。交错同负载 CPU 提交 P95 3.309→3.247 ms，GPU 场景跨度 2.482→1.786 ms；GPU 批次波动明显，不宣称因果提速。资源目标及静态工作量不增加，静态内置所有者装配继续保留。详见[资源依赖调度规格](RENDER-DEPENDENCY-SCHEDULING.md)；完整稳定 60Hz、物理输入延迟和人工听音资格不提升。

V07 已收敛效果资源准备、生命周期与统计所有权。水面统一管理捕获目标和交互历史，成像管理 HDR 目标与参数，环境自行按资源版本解析源纹理，阴影准备自己的方向/投影输入，粒子深度释放自己的借用绑定；中央字段重置、嵌套回收、源纹理查找、逐效果统计和旧辅助查询均已清退。公共层广播生命周期意图并汇总有重复/容量校验的冷资源清单，导入深度不重复统计。11 项定向检查全部实际运行通过（0 失败/0 忽略），5 个普通机位逐像素一致；普通 Studio 预览服务与 Player 开战、暂停恢复、开火、重开和正常关闭通过。交错同负载 CPU 提交 P95 3.787→3.319 ms，GPU 场景跨度 2.566→2.099 ms；批次波动不支持因果提速结论。资源载荷和静态读取/上传/烘焙计数一致，静态构造和借用帧准备保留。详见[效果资源所有权规格](RENDER-RESOURCE-OWNERSHIP.md)；不提升完整稳定 60Hz、物理输入延迟、人工听音或打包壳 UI 资格。

V08 已进一步收敛静态模块装配和帧准备：单一登记生成构造与所有者访问；效果模块准备资源、发布借用来源/目标并贡献通道，共享网格绘制器自行解析命名布局依赖。中央逐效果准备/声明、阴影临时结果传递、布局与来源名单、重复所有者列表已清退；通用解析在全部贡献完成后处理命名绑定和使用依赖，再按资源调度编码。16 项定向检查实际通过（0 失败/0 忽略），5 个普通机位逐像素一致，普通 Studio 预览服务/Player 输入、重开和关闭回收通过。首轮 CPU 提交/GPU 场景 P95 为 3.336/2.050→3.173/2.631 ms；因 GPU 增长做一次相邻复核，结果为 2.776/2.464→2.715/1.769 ms，未见一致退化，不能宣称因果提速。十二个渲染器静态工作及载荷一致，无新增 GPU 纹理；小型帧元数据分配计入成本。详见[模块装配与帧准备规格](RENDER-MODULE-PREPARATION.md)，不扩大 N08-09、稳定 60Hz、物理输入延迟或人工听音资格。

前轮完整OS与观察器修复见[原报告](../../artifacts/engine-product/N08/full-scheduling-20261025/REPORT.md)。

## 当前玩法纵切

2026-10-28 G01 登陆战斗纵切：一艘活动艇完成靠岸、铰接开舱、三人下船、真实导航绕障、攻击、受击倒地与有界回收。复用物理、导航、动画和音频，修复高度栅格误差导致中间导航拐点卡死；终点距离、碰撞与失败校验保留，内部执行修订版本更新。旧敌军直线运动、部件摆动、定时扣血和自动波次已删除。导航 30 项与 10 项行为断言实际通过，普通 Studio 原生预览/独立 Player 输入、重开与关闭回收已验证。30 秒活跃样本模拟 P95 为 3.15/2.92ms（Player/Studio），呈现间隔 P95 为 32.70/30.26ms，最大 109.23/108.33ms，稳定 60Hz 不通过。首名蒙皮士兵可见时共同出现最大停顿，继续分段归因；原始 STATE_REPLACED/关闭 STEP_FAILED 账本和人工听音限制保留。详见[登陆战斗合同与结果](../history/ENGINE-WORKLOAD-EVIDENCE.md)。

2026-10-28 G02 首名士兵长尾已按限定范围优化：普通 dev 构建为既有 SHA-256 库启用 opt-level 3，保留完整摘要、路径、版本、预算及失败处理；无预热分支或新线程。源/模型校验合计 48.35→1.72ms；同轮 Player 首帧呈现间隔 100.04→58.12ms，Studio 复核 57.56–60.91ms。两端各 1800 Tick 完整活跃样本的间隔 P95 27.28/27.50ms，稳定 60Hz 仍未通过。两项原资源校验测试通过，110 个游戏文件未变，攻击快照字节一致，普通双端输入/受击退出绘制/关闭回收通过；Player 重开 INVALID/STATE_REPLACED 和有限观察器溢出保留。后续优先减少冷解析/解码及每帧约 15–19ms 语义绑定重复工作。详见[登陆战斗 G02](../history/ENGINE-WORKLOAD-EVIDENCE.md)与[源码绑定证据](../../artifacts/landing-stall-20261028/acceptance.json)。


2026-10-28 G03：不可变蒙皮权重/骨骼索引/切线与动态姿态分离；选定慢帧语义绑定由15–19ms降至0.14–0.55ms，保留版本/预算/失败/回收。普通Player/Studio CPU呈现P95为8.62/10.02ms，呈现间隔P95为20.68/22.49ms；首名士兵间隔为51.26/43.39ms。两端功能/输入/退出、像素一致性及21项定向断言通过；未改原2项ignore。Player仍有64.55ms孤立长尾，稳定60资格不提升。详见 [G03建设与证据](../history/ENGINE-WORKLOAD-EVIDENCE.md)。


2026-10-28 G04：定位资源未齐的未呈现尝试错误消耗显示周期；以类型化结果保留机会，资源通知或新状态到达才重试，无新线程/游戏分支。通知消费后重试由7.08–13.28ms降为0.003–0.013ms；普通Player/Studio 30秒平均59.96/60.00Hz，间隔P95 20.32/21.27ms，最大46.28/43.49ms。22项定向断言、双端实际输入/重开/关闭/回收及同快照像素一致性通过。旧预算夹具失败和校正记录保留；稳定60资格不提升。详见[G04](../history/ENGINE-WORKLOAD-EVIDENCE.md)。


2026-10-28 G05：炮台从整块模型改为底座、支架、俯仰与炮管后坐四组，复用共享PBR图像，修正船只靠岸/舱门和士兵转向的基本动作衔接。游戏层9个原生用例、7组行为断言与普通双端画面/生命周期完成；完整步态、战术及战场声景未完成，性能资格不提升。详见 [G05](../history/ENGINE-WORKLOAD-EVIDENCE.md)。


2026-10-28 G06：完成有效射击驱动供弹与世界空间抛壳，24槽共享网格、有限接触/接触音和生命周期回收；13个原生场景、6组断言与普通双端画面/关闭验证通过。复用既有引擎能力，未新增后端分支；原型美术、人工听感及稳定60Hz仍未完成。详见 [G06](../history/ENGINE-WORKLOAD-EVIDENCE.md)。


2026-10-29 G06漏段修复：从侧链经供弹箱到机匣的连续37链节路径，离线生成相位并按变化安装，删除直条整体平移；9个原生用例与同机位画面检查通过。参见 [G06修正](../history/ENGINE-WORKLOAD-EVIDENCE.md)。不提升性能或写实资格。

2026-10-29 G07：静态版本/不可变动画资源不再因普通隐藏立即丢弃，冷解析/解码/打包移到既有有界CPU池；实例分配归对象/部件并校验资源版本，弹链改为一个展示对象及四个完整离线相位，清退37子对象逐节写入。通用、默认关闭的有界动作回放已自动完成普通Player/Studio各30秒连发；26项定向回归通过，两端无输入截断/账本失败，暂停后关闭释放全部所有者。冷长尾未通过：首名士兵52.615/57.569ms、首次开火78.481/80.140ms；G07保持IMPLEMENTING，稳定60Hz与物理输入/听音资格不提升。详见[G07合同](contracts/G07-RESOURCE-AND-FEED.md)和[分段证据与未通过项](../../artifacts/game-stutter-fix-20261029/REPORT.md)。

2026-10-29 G07冷准备续项：增加有界后台分段；通用GLB索引导出保持属性/语义等价，弹链相位1.12MB降至0.348MB；静态依赖就绪后才做动态姿态，清退等待轮的重复采样/蒙皮。普通Player/Studio自动连发30秒、输入和暂停关闭回收通过，52项Rust定向用例通过。Player本轮候选首发63.061→37.967ms，最终连发P95 24.293/23.834ms；Studio士兵出场64.400ms仍失败，Player24.186ms为Tick0暖缓存，不能证明冷加载改善。G07保持IMPLEMENTING，稳定60Hz/物理输入/听音资格不提升。见[本轮报告](../../artifacts/g07-cold-20261029/REPORT.md)。


2026-10-29 G07 Studio冷分段续项：显式观察保存128MiB有界原生日志，补齐同轮冷/暖身份与帧依赖边界；GLB移交已验证语义ID、等价ASCII归约及权重哈希查找清退对应旧分配/分支/树查找。最终22项Rust、5项TS与严格类型检查通过，两个历史外部映射夹具保持NOT_RUN。普通Player/Studio均是真实运行时冷准备，批次18.365/20.372ms，出场39.129/40.485ms；Studio同轮冷基线47.709ms，原64.400ms无后台原始日志不能回填。首发窗口68.204/30.056ms、连发P95 23.695/23.959ms仍未通过：Player曳光弹路径检查/读取12.842ms及变化帧依赖串行等待待继续细分。双端30秒自动连发、输入与暂停关闭回收通过；Studio计划释放后额外窗口输入单列，不混入性能窗口。G07保持IMPLEMENTING，稳定60Hz/物理输入/听音/耐久资格不提升。见[本轮报告](../../artifacts/g07-studio-cold-20261029/REPORT.md)与[来源绑定证据](../../artifacts/g07-studio-cold-20261029/acceptance.json)。


2026-10-29 G07首发读取续项：新增默认关闭的路径/打开/读取/解码与串行依赖分段；Player本轮首发基线30.705ms，修改后49.771ms，不能用历史68.204ms宣称优化收益。新长尾中的曳光弹读取13.830ms、路径0.208ms、解码0.110ms；读取期间新增弹链相位，放大串行依赖。删除无描边材质每相位0.879–0.952ms无效法线焊接，保持原预算/身份/失败；32项Rust通过、2项GLB未执行。Player出场35.044ms（冷批次12.019ms）；Studio两轮20.221/21.796ms均为启动已准备的暖缓存。双端完整自动连发30秒与正常暂停关闭回收通过，首发及稳定60仍未通过；OS读取等待来源、动态姿态和有预算的串行依赖边界继续开放。见[本轮报告](../../artifacts/g07-first-fire-20261029/REPORT.md)与[来源绑定证据](../../artifacts/g07-first-fire-20261029/acceptance.json)。

2026-10-29 G07读取等待续项：四份完整OS跟踪区分了文件读取内的运行/ready/blocked。Player相位读取5.172ms中阻塞4.498ms，4.389ms与同FileKey磁盘响应重合，ready仅0.200ms；旧13.830ms未复现。按已知长度有界read_exact及同文件长度复查替换增长读取，弹链顶层请求7→1，19项定向Rust通过；候选OS缓存命中，不宣称冷盘等待收益。已定位新Tick相位插入、结果消费及渲染线程上传串行放大（相位消费后3.399ms才请求弹壳）。无WPR双端首发26.919/27.314ms、连发P95 22.647/22.411ms仍未过预算；出场21.338/20.640ms为启动已准备，冷收益未取得。六轮完整自动连发及暂停关闭回收通过，保留1微秒非读取未知调度区间和历史失败。G07继续IMPLEMENTING，不提升稳定60/物理输入/听音资格。见[本轮报告](../../artifacts/g07-io-wait-20261029/REPORT.md)及[来源绑定证据](../../artifacts/g07-io-wait-20261029/acceptance.json)。

2026-10-29 G07顶点与节拍续项：静态顶点分配74→1，同模型部件保留精确范围/材质/排序，清退逐部件创建与全缓冲假设；最终冷安装1.013–1.063ms（同轮基线1.601–2.016ms）。几何合并单独未改善暖帧；实测演员同步刷新使动画0.087→6.142ms，现由原Cadence分配稳定相位，保留1/2/4新鲜度及即时失效/commit/abort。普通Player/Studio连发P95 22.186/22.382→19.248/19.809ms，但首发45.061/24.606ms仍有等待；Player读取13.765ms未作本轮OS归因。士兵33.900ms为运行时冷、20.563ms为启动已准备，不混作冷优化。六轮主对照及一轮画面/生命周期补充完成自动连发与正常回收，28个唯一Rust用例实际通过；初始重叠基线、两次编译失败、几何单独54.992/51.180ms长尾均保留。预算/版本/失败保持，无新线程或游戏预热；稳定60Hz、物理输入、听音和普通重开/设备故障/耐久未取得资格，G07保持IMPLEMENTING。见[本轮报告](../../artifacts/g07-geometry-batch-20261029/REPORT.md)及[来源绑定证据](../../artifacts/g07-geometry-batch-20261029/acceptance.json)。

2026-10-31 V12-C1补充：显式`native-burst3d/6`实现爆炸同步冲击、快速序列帧展开、慢扩散淡出，以及满额保留现有余效的有界策略；旧版语义不变。场景采用45秒扬尘/24秒烟雾，总预留243/256。源回放未到期移除归零，普通双端输入/暂停重开/资源回收通过；稳定60Hz不提升。见[合同与结果](DUST-IMPULSE-CONTINUITY.md)。


2026-10-30 细节与性能：版本化蒙皮源包围盒与模型容量复用、精确2×2 Mip采样已接入普通开发二进制；删除对应重复遍历，无新线程/游戏预热/降画质。原生画面和1600 Tick行为通过，9项Rust定向用例通过、另1匹配忽略保留。经授权结束旧局后，旧/新Player及新Studio各60秒、20条回放全部应用，无过载/截断；暂停恢复、重开、关闭与四域回收通过。相同Player包连发帧间隔P95 48.87→39.33ms，新Studio 37.94ms；首兵最长 246.62→223.38ms，新Studio 227.38ms。首发决策到呈现提交 66.59→38.34ms，新Studio 38.41ms，仅本轮软件边界单次样本。堡内暖光及混凝土近弹反馈复用原资源。首兵约0.22秒和连发约100ms最大长尾仍未消除，稳定60Hz/物理输入/听音/耐久资格不提升，G07继续IMPLEMENTING。见[战斗细节与性能候选](../../artifacts/battle-polish-20261030/REPORT.md)。


## 2026-10-31 渲染命令与动画提交优化

V11-P1已完成共享深度命令复用和帧内有界动画提交，清退逐视图重复编码与逐对象立即提交。普通双端22条回放输入、暂停恢复/重开、音频排空和正常回收通过；精确边界覆盖不对齐的提前回读，保留版本、预算、设备和失败处理。最终Player两轮呈现间隔P95为65.13/56.25ms，旧版两轮60.74/65.96ms，整帧收益仍有波动；提交端保留长帧中位数复测8.54→4.81ms。首兵约0.23秒冷停顿仍在，N08-09 A3/G07/稳定60Hz及完整FPG资格不提升。见[实现、范围与后续](WORLD-VISIBILITY-PERFORMANCE.md)及[全部轮次](../../artifacts/world-visibility-perf-20261031/REPORT.md)。


## 2026-10-31 持续烟尘

V12完成显式版本化长寿命粒子及场景接入：18秒残烟、28秒低层扬尘，保留原数量预算、捕获/版本及回收边界，清退重复补发短烟。普通双端串行回放、输入、生命周期与增量GPU检查通过；保留旧空绘制即时清缓存断言失败，现行会话内有界复用/退出清理单独验证。稳定60Hz与长期过载不提升。见[合同与结果](LINGERING-BATTLE-DUST.md)。


2026-10-31 C01-A3补充：按[准备与读取成本合同](contracts/C01-PREPARATION-WORK.md)收敛跨帧静态蒙皮输入、精灵缓冲和粒子解析的状态所有权，清退对应重复路径。普通双端和同画面验证通过，持续帧间隔改善；冷资源等待和稳定60Hz仍未通过。当前实现/性能范围与原始异常以[本轮证据](../../artifacts/g07-work-cost-20261031/verification.json)为准，不提升父任务资格，不添加游戏预热名单。


## C01-A4 当前结果（2026-10-31）

按[动态准备与就绪合同](contracts/C01-FRAME-DEPENDENCIES.md)共享帧内姿态和骨骼矩阵，合并普通GPU蒙皮与顶点打包，并按对象隔离资源就绪等待；完整需求、预算、版本和失败处理保留，角色部件原子等待。15项定向检查通过、1项原显式夹具未运行，同镜头GPU图片逐字节一致。普通旧/新Player、新Studio及候选诊断四轮各60秒通过48项检查，每轮22个动作按序接受和应用，暂停/恢复/重启/回收通过。新增功能为普通路径默认行为。

Player连发P50/P95由17.71/29.78变为17.55/27.66ms；新Studio为17.66/26.56ms。按实际首兵冷准备事件校准的对应时段最大帧间隔为76.41→22.96ms，Studio 25.10ms。首次开火决策至呈现提交为66.56→31.11ms，Studio 32.09ms；均非物理输入到光子延迟。

诊断首兵冷作业仍54.85ms，结果消费另12.15ms，其间已有场景连续提交4个不同Tick的画面；没有把加载延迟消除或演员首个可见像素作为已证明结论。尾帧样本动态动画14.09ms（合并编码5.36ms），实例准备3.46ms，嵌套阶段不能相加。连发仍未稳定60Hz，C01/G07/N08-09性能资格不提升。旧脚本6–7秒“首兵窗口”对当前场景过早，已保留原值并校准；一次额外鼠标输入样本和一次不兼容诊断参数拒绝均保留，前者补测、后者改用现有时间线，未放宽生产校验。见[本轮证据](../../artifacts/g07-frame-dependencies-20261031/verification.json)及[实测报告](../../artifacts/g07-frame-dependencies-20261031/REPORT.md)。

## C01-A5 当前结果（2026-10-31）

按[蒙皮与实例合同](contracts/C01-SKIN-INSTANCE-WORK.md)删除无消费者的中间输出，缓存绑定布局，按实际新增GPU数据计算原64部件/64MiB命令批次；变化实例集中上传，单项直接写入和未变化零上传保留。对应旧估算与逐项多次上传已清退，版本、预算、完整预校验、在用输出寿命和失败处理保持，无游戏专用分支。8项定向检查通过、0失败/0忽略，同镜头实际GPU图片逐字节一致。

同轮旧/新Player、新Studio及旧/新诊断五轮各60秒通过60项检查，每轮22个动作按序应用，暂停/重启/音频排空/资源与进程回收通过。普通Player连发P50/P95由23.36/38.99降到19.95/33.55ms，新Studio19.54/32.02ms；首兵对应时段最大26.82→30.23ms，Studio28.52ms，首兵未证明稳定改善。首次开火软件决策至提交29.54/36.77ms，非物理输入到光子；暂停转场仍约93/110ms，不能声称全部输入改善。

75/76个保留尾帧动态动画20.39→14.09ms，实例4.73→3.19ms（含新增批量上传1.33ms）；动画提交约2.12→1次/保留帧，支持保留本轮实现。GPU API墙钟不等于GPU等待；CPU账户粗粒度、依赖等待细节截断保留，绑定组计时实际包含计算通道录制。首兵冷作业仍65.29ms，消费0.40ms，其间已有场景提交4帧。

C01-A5实现VERIFIED、性能NOT_QUALIFIED；C01/G07/N08-09与稳定60Hz资格不提升。下一步继续帧级调色板准备和已验证绑定复用、冷资源与输入转场等待。旧版长时间留置菜单出现无诊断过载，独立保留，有限回放不覆盖长期稳定性。见[本轮证据](../../artifacts/g07-skin-instance-20261031/verification.json)及[报告](../../artifacts/g07-skin-instance-20261031/REPORT.md)。


## C01-A6 当前结果（2026-10-31）

按[矩阵批次合同](contracts/C01-PALETTE-BATCH.md)将普通蒙皮的矩阵缓冲交给现有命令批次集中上传，删除逐姿态创建路径；精确范围、容量、版本、在途寿命和失败处理保持。六项定向检查、同镜头GPU图片一致及普通双端五轮60秒/60项检查通过。初次基线额外输入已保留并仅补该轮，旧观察断言失败仍保留，不声明全套通过。

慢帧样本矩阵准备上传2.921→0.219ms、动态动画17.00→13.29ms；有效对照Player连发P50/P95为23.76/40.94→19.06/31.10ms，新Studio21.18/34.44ms，仍有约53ms长帧。首兵冷准备84.89ms、完成后消费14.95ms及长期试玩过载未解决。实现VERIFIED、性能NOT_QUALIFIED；继续CPU姿态/绑定重复工作与资源消费边界。完整范围、初始失败、CPU量化与采样限制见[报告](../../artifacts/g07-palette-batch-20261031/REPORT.md)和[证据](../../artifacts/g07-palette-batch-20261031/verification.json)。


## C01-A7 当前结果（2026-10-31）

按[姿态与绑定合同](contracts/C01-POSE-BINDING-WORK.md)复用已解析播放状态及帧内不可变骨架结果，并删除演员修订的中间JSON树。对应旧重复路径已清退，保留原预算、版本、失败与释放边界，无新线程、画质改变或游戏分支。17项定向用例通过、2项原显式夹具未运行；同镜头GPU图片一致，普通双端七轮60秒/84项检查通过，原失败保留。

相邻诊断保留慢帧动态动画13.502→11.990ms，演员修订1.508→0.982ms；初诊反向父区间已保留；普通Player连发P50/P95 22.207/36.567→21.284/34.062ms，新Studio 21.574/34.075ms。实现VERIFIED、性能NOT_QUALIFIED，稳定60Hz及长期过载不提升。嵌套时间、计算/等待限制、首兵校准和全部输入见[实测报告](../../artifacts/g07-pose-binding-20261031/REPORT.md)及[证据](../../artifacts/g07-pose-binding-20261031/verification.json)。


## C01-A8 当前结果（2026-10-31）

按[绘制需求、实例与命令合同](contracts/C01-DRAW-INSTANCE-COMMAND.md)删除粒子整份JSON复制/重复解码、实例逐键查找与通道内重复wgpu API调用，旧实现已清退；保留预算、版本、排序、失败与回收边界，无游戏分支。17项定向用例及同镜头/中性混合GPU逐字节一致检查通过，1项原外部夹具未运行；新GPU夹具的初次量化断言失败和修正记录均保留。

普通Player连发P50/P95为22.274/34.370→21.017/32.115ms，Studio为21.023/33.788ms；最大49.808/57.571ms未解决。相邻慢帧样本需求5.483→4.327ms、命令准备6.339→5.582ms。八轮回放七轮完整通过，一轮Studio诊断在Tick1898触发原100ms积欠保护：资源47.257ms内动态动画38.360ms，其中队列提交28.355ms，仍需区分驱动/锁/调度等待。不能用普通通过掩盖该失败，也不能把API调用减少当成GPU绘制等比例减少。首次开局122.724/227.094ms等响应长尾仍保留。

实现限定于已列普通路径VERIFIED，性能NOT_QUALIFIED，N08-09/G07和稳定60Hz不提升。原失败、来源、CPU计时量化、等待细节遗漏及冷准备范围见[实测报告](../../artifacts/g07-draw-instance-20261031/REPORT.md)、[证据](../../artifacts/g07-draw-instance-20261031/verification.json)及[过载分析](../../artifacts/g07-draw-instance-20261031/overload-analysis.json)。


## 当前执行重点：整帧等待（2026-10-31）

负责人要求调整推进方式。按[C01-A9](contracts/C01-SUBMISSION-WAIT.md)集中归因整帧提交等待和模拟积欠；暂停无整帧证据支持的逐对象微优化。先用低频连续边界与完整OS调度跟踪确认关键等待，才选择提交或依赖修复。C01-A8已有普通49.808/57.571ms长帧和Studio过载仍开放；不增加线程、不放宽预算、不降画质，不以工作量减少或用例数量代替帧率改善。诊断与性能候选分开，普通采样未运行不能写成通过。

2026-10-31 C01-A9本轮结果：完整双端OS记录将轰炸异常Tick定位到导航重建实际在核运行，未复现旧28ms动画提交。已进入普通路径的有界局部栅格复用通过45项导航检查和同镜头GPU一致性；首版容量计费过于保守、未获收益的记录保留，修正后8MiB上限不变。普通对照轰炸呈现P95为Player42.03→31.62ms、Studio43.54→31.21ms；连发仍31.77–32.63ms，首兵窗口未改善，Player暂停到呈现提交109.326ms仍开放。22项输入应用、暂停重开、音频排空与资源回收通过，不能据此登记延迟或稳定60Hz达标。下一步按剩余全场导航过滤/构网和渲染CPU/阻塞边界推进，保留历史过载。见[本轮报告](../../artifacts/g07-submit-wait-20261031/REPORT.md)。

### C01-A10 导航派生与连发渲染分段（2026-10-31，性能仍未达标）

2026-10-31 C01-A10：局部过滤与compact复用进入普通路径，46项套件及新增64修订对照用例通过，同镜头GPU图片逐字节一致。局部分段4.420→1.880ms，但完整导航分段中位18.853→18.754ms近乎不变；普通轰炸呈现P95 Player32.194→27.640、Studio31.396→28.307ms，连发P95仍32.7–33.0ms。首兵最大值及部分输入时延未改善；6轮回放输入/生命周期/回收通过不等于稳定60Hz或全面低延迟达标。下一步按已测长尾收敛动画输出预算重复扫描及剩余全图导航成本。见[报告](../../artifacts/g07-navigation-render-20261031/REPORT.md)。


### C01-A11 动画输出增量计账（2026-10-31）

已清退选中动画输出的重复全量预算扫描，设备网格所有者按Buffer引用变化维护精确字节计账，保留峰值预算、版本与失败处理。6项定向检查、同镜头GPU一致性和7轮普通路径回放通过（其中4轮普通轻量对照、3轮分段诊断）；无新增线程或游戏特例。

详细长帧样本计账维护中位1.569→0.081ms，普通连发P95改善有限，首兵和Studio中位间隔未改善。实例预算扫描仅约0.235ms，未继续增加缓存。下一步按分配/上传与重复绘制的实际依赖处理实例、姿态和编码；具体驱动锁等待及抢占未完成OS归因。稳定60Hz仍NOT_QUALIFIED，历史失败不清零。[完整测量与限制](../../artifacts/g07-animation-accounting-20261031/REPORT.md)。

### 《荒野商路》货摊与水井接入（2026-11-01）

G10-F03-3A已完成：用户选定货摊/水井通过标准资源链进入普通双端，清退17个旧部件，经营回放、同源恢复与退出回收通过。松树继续暂缓，F03-3完整范围和G10不完成。运行程序、分区和碰撞未变；双端p99为20.103/20.185ms，稳定60Hz未达标。证据见[当前接入报告](../../artifacts/frontier-environment-models-20261101/INTEGRATION-REPORT.md)。


2026-11-01 G10-F03-4A：岩石/锯木棚标准接入，14个岩石组替换28个旧部件，两处锯木设施复用新资源并清退旧运行条目。普通Player75秒、Studio300秒西部往返及新进程恢复/实景检查通过；输入50/50、62/62，p99 19.149/19.936ms。分区进入10/退出6次、释放9个网格，最终4/16分区、8/36成员驻留。两处独立512MiB限制导致的真实失败已保留；统一GPU载荷与离线纹理产物总量分别调至768MiB，单资源、精确计账、版本、损坏和失败检查保留，贴图不降质。稳定60Hz/最低配置未资格化；ZIP验证仍有独立512MiB展开上限，发布包未验收。木桥暂缓，完整F03-4及G10不完成。详见[接入报告](../../artifacts/frontier-infrastructure-models-20261101/INTEGRATION-REPORT.md)。


## C09-A3.1 权威活动范围（2026-11-04）

按负责人指令向后推进，C09-A2 的首屏、读档长帧和稳定60Hz欠账保留，不再作为下一功能的前置。Project10 新增显式 `native-activity/1`：Runtime 依据已提交世界位置选择局部固定更新，事件与未声明系统继续全局执行；无新线程，不受镜头或视觉分区影响。

《荒野商路》八处聚落已采用，旧全局市场文字计算已清退；远处生产、输入和保存仍全局运行。中性运行时5项、编译准入、真实进程恢复、2954 Tick经营对照和普通双端80秒回放通过。同镜头GPU图像一致；每端52次输入全部应用，三次保存/一次恢复及退出回收通过。A3.1是局部固定更新选择，不是物理/导航分页；A3整体仍IMPLEMENTING，下一项A3.2跨区引用与物理驻留，之后A3.3导航、A4分区持久化。

[合同](contracts/C09-A3-ACTIVITY.md) · [证据与未通过项](../../artifacts/c09-activity-20261104/REPORT.md)。

## N11-09 实际迁移验收（2026-11-12）

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

[合同](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)；[机器验收](../../artifacts/engine-product/N11/views-acceptance-01/acceptance.json)。

## Server／Platform能力补齐（2026-11-12，待实施）

N12为12项基础必补，N13为11项后续扩展；五类范围外能力不包含游戏联网或移动/Web目标。所有新增任务NOT_STARTED、验收NOT_RUN；原N08/N09/C11状态与失败不改判。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。
