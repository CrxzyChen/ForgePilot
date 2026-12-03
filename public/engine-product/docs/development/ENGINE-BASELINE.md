# 运行框架重建基线

2026-11-19 的 N18-02 复测沿用原 101 区地图。Windows 两个入口从西营、离区、东营招募、重新读档到返西的活节点数均为 256 → 2 → 4 → 4 → 256，原 Activity/2 东营存档沿原路径恢复。完整 Rust 回归通过 1,942 项，失败 0 项，忽略 225 项。帧时和内存规模资格独立。[验收与原始证据](../../artifacts/engine-product/N18/02-regional-residents/acceptance.json)

2026-11-18 的 N18-01 基线覆盖 Windows 普通 Studio 和独立 Player，在包含 101 个活动区的地图上实际往返并恢复完整 World。本轮完整 Rust 回归 1,935 通过、0 失败、225 忽略。其余桌面、设备与规模性能资格仍独立。[验收与原始证据](../../artifacts/engine-product/N18/01-cross-region-actors/acceptance.json)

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


## N11-09：Presentation / View / Interaction（2026-11-12）

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

[合同与限定证据](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)

## N11-08：WorldRuntime / Scene / Behavior（2026-11-12）

N11-08 已完成 M02/M03/M04 的来源绑定迁移验收。唯一运行权威更名为 `execution::WorldRuntime`；准入、阶段计划、Behavior 回调和 Commit 身份分别迁入实际模块，46 个旧文件及旧运行 GameSession 类型已清退，无别名/转发或第二套 World/VM。51 处 Player 消费代码只作机械名称迁移。

World 独占 SceneDefinition/SceneInstance 成员与代际，ObjectGraph 继续独占变换父子和有效 enabled/visible/order；Runtime scene 提供准入及 scoped 操作，Behavior 在原 VM/阶段/预算/权限内调度对象绑定。实例成员、父子关系和业务弱引用各有明确职责；同 ID 重建不会复活旧代引用。新能力通过 `native-scene-composition/1`、`native-object-behavior/1` 显式选择，编译准入、唯一 SDK、发现描述和新项目模板同步，未选择项目的 revision/存档字段保持原样。

原 14,421 条 Rust 断言和 1,027 个受影响测试身份全部保留，新增 34 条断言及 8 个场景/行为测试。受影响回归为 1,008 PASS、3 原 FAIL、24 ignored；完整 Rust 为 1,631 项，原 1,623 项身份和状态一一对应，仍为原 4 个失败。原三项失败断言载荷逐字一致。guard 3/4、composition 0/4、world 1/3；compiler 2/3 保留原 resourceBudget/sceneSource 差异，Guest 0/4 保留施工前已失配的固定 SDK 哈希和 Rust 前置阻塞，均不改判为全绿。补跑 Host 3/4，C4 同样被施工前已缺失的 process-profile.ts 阻塞；Contracts 1/3 保留原 TextEncoder/TextDecoder 类型环境和 capability-descriptor schema 登记问题。新增的两项 SDK 能力枚举单独完成精确哈希与结构演进校验，原演进链完整保留。

两个实施阶段均完成普通 Player/Studio 各 51 项检查；最终各 79.5 秒，跟踪载荷退休为 0。新建项目实际安装共享 SDK/技能引用，并经编译、独立 Studio 进程保存恢复重放、导出 Player 精确检查点对照与实际 GPU smoke 共 11 项纵切检查。实际依赖门禁为 27 包、72 个禁止边反例通过，无 Player 平台旧债。

本步新 Scene 是 CPU 对象实例组合；物理模板同 ID 选择在编译器和 Runtime 均拒绝，继续走原物理生命周期。普通 CPU 实例与物理 World 共存及物理保存恢复已有测试；分区持久化与新 Scene 组合显式拒绝，尚未扩展。Behavior state 仍按声明的 schedule entry 保存，实例状态存入组件；模块局部量仍逐 Tick 重建。未新增线程、逐 Tick JSON 或全 World 副本，实例化只复制一次组件数据。上述是代码及行为边界，不是性能资格；N08-09 和 C11-A1 不改判。下一项为 N11-09 Presentation/View/Interaction，公共 Application GameSession 仍待 N11-11。

[合同与限定证据](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)

## N11-10：Storage / Runtime / Host / Files（2026-11-12）

N11-10 Storage 已完成来源绑定的迁移验收；用户续办标签 N11-08 按原计划纠正为 N11-10/M15。Storage 拥有真实容器/pack/完整性/预算、16 项回执账本与原单线程有界顺序 owner；Runtime 拥有自有检查点 DTO/编码/语义解码，Host persistence 组合来源/显示附件并准备安装候选，Platform 负责原生 Files。18 个旧文件已删除，无实现转发；没有新增线程、逐 Tick JSON、World 副本或 SDK/存档格式。

14,421 条原 Rust 断言全部保留，38 个迁移生产函数的规范化函数体与冻结版本一致。受影响测试为 913 PASS、3 原 FAIL、25 原 ignored；958 个原测试目标身份全部映射，17 项容器测试原来同时编入 Player 主程序与文件探针，现在在 Storage 执行一次，实际共 941 项，并非删除逻辑测试或断言。三个原失败的断言输出逐项一致。

完整 Rust 的 1,623 项原测试身份一一保留，仍为原 4 个失败：execution observation、restore definition、selected motion 21/17、缺少 static-resource 环境。guard 3/4、composition 0/4、world 1/3，与原缺文件、streaming 差异和 Rust 前置阻塞一致，不能称全绿门禁。实际依赖/源码检查为 27 包、69 个禁止边反例通过；普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休为 0。

本步基于现有 GameSession 自有捕获/恢复与版本化 History 提前完成，不声称实现 Scene/Behavior、多 View 或公共 Application 包。下一项仍为 N11-08 WorldRuntime/Scene/Behavior，N11-09 保持未开始，N11-11 才提取共享应用。N08-09 性能与 C11-A1 交付资格不变。

[Storage 合同](contracts/N11-10-STORAGE-SERVER.md)

## N11-07：Audio 与 Platform 设备流（2026-11-11）

N11-07 已完成限定迁移验收。Audio Server 实际持播放/混音/PCM 与设备代际策略，World Systems、Host 可靠交付、Resources 通用作业和 Platform 原生流分别所有；19 个旧文件删除，无空壳转发。26 个实际包、62 个分层反例通过，Player 平台冻结模块债务归零。

14,409 条原 Rust 断言全部保留，1,092 个受影响测试逐项映射完成，新增 3 项逐样本 PCM/旧 Sink 控制/回调存储回归通过。首个完整受影响测试集为 875 PASS、2 FAIL、218 ignored：一项为原 selected-motion 21/17；另一项是原游标 trace 冷启动顺序的既有不稳定断言。固定 64 组配对中冻结旧二进制 63 PASS / 1 FAIL，新服务 64 PASS；失败仅在最初 32 个冷启动记录顺序，PCM/声音数量、后续启动及停止列表完全一致。首个失败及全部配对保留，未排序掩盖、删断言或重试替换结果。

真实 WASAPI 直接 owner、邮箱端口、应用 Host 三路径前后均通过原 32 声部回环、暂停、同端点恢复、4 次解码及 1,536,000 → 0 字节退休检查；原默认设备 ignored 探针显式执行前后通过，未改历史 ignored 台账。普通 Player/Studio 各 79.5 秒、原 51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍保留原 4 个失败，guard/composition/world 保留原失败和前置阻塞；它们不是全绿门禁。新增回调结构不做文件/解码/World 访问，混音容器扩容在所有者侧；原 Rodio 转换仍有有界跨度/声道缓冲，并非第三方回调绝对零分配。人工听音、第二实体设备切换和完整设备矩阵仍 NOT_RUN，N08-09 性能与 C11-A1 交付资格不变。下一项 N11-08，尚未开始。

[Audio 合同](contracts/N11-07-AUDIO-SERVER.md)

以下保留历史源码和当时资格范围。

## N11-06：Text 与 UI / GPU 边界（2026-11-11）

N11-06 已完成限定迁移验收：Text/CPU 缓存、Core 文字数据/度量端口、UI 布局和 UI Host、Rendering 字形纹理边界均接通；11 个旧算法/进程文件删除，25 个实际包与 52 项边界反例通过。原 1,169 个受影响测试逐项同结果（951 PASS / 1 原失败 / 217 ignored），新增度量注入、字体选择/延迟错误映射两项回归通过；14,399 条原断言保留。

真实 UI 协议进程 131 条回复逐条相同；三尺度文字冷/暖输出与 UI 恢复共 15 组跨构建 PNG 字节一致。换设备检查在 1×/1.5×/2× 离屏尺度保持 CPU alpha Arc、120 暖帧零新增上传，重新上传后像素一致、最终纹理/弱来源归零。GPU 上传测试保留原 shadow-matrix / shadow-fallback-instance 失败，未删断言。普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍有原 4 个失败；source guard 3/4、composition 0/4，World 的 C1/C2 仍被全 Rust 前置失败阻断、C3 依赖通过。它们不是完整绿色门禁。新 shaping/bidi/回退链、atlas packing、192 DPI 实机、稳定 60Hz/240FPS、N08-09 与 C11-A1 资格均未建立。下一施工项 N11-07，尚未开始。

[Text 合同](contracts/N11-06-TEXT-SERVER.md) · [机器验收](../../artifacts/engine-product/N11/text-acceptance-01/acceptance.json)

以下保留历史源码和当时资格范围。

## N11-05：完整 Rendering 所有者（2026-11-11）

完整 RenderScene/ScenePipeline、CPU 内容适配、设备代际资源与恢复/退休已迁入 RenderingServer；Presentation 只通过明确操作访问。275 个旧 Player 源/着色器路径删除；42 个依赖反例与 4 个真实发行库私有访问反例通过。原 1,080 个测试结果、14,399 条断言保留；30 个 GPU 用例前后同结果，122 组 PNG 字节一致。独立 Server 原隐含 libm/scalar-math 策略已显式登记，初次差异及修正保留。

普通 Player/Studio 各 79.5 秒、原 51 项全部通过，跟踪载荷 583,648,264 B → 0。完整 Rust 的 4 个原失败、源/组合门禁原失败保持；World C1/C2 被完整 Rust 前置失败阻断，依赖检查 C3 通过。施工游标为 N11-06（未开始），性能和交付资格不变。

[Rendering 合同](contracts/N11-05-RENDERING-SERVER.md) · [机器验收](../../artifacts/engine-product/N11/rendering-owner-acceptance-01/acceptance.json)

下列历史结果保留当时源码、游标与资格范围。

## N11-04：CPU 资源与 GPU 代际（2026-11-11）

N11-04 已完成本步验收：真实 Resources crate 接管原共享读取池、ReadLane 和通用 CPU 源/模型缓存；Rendering 的 CpuContent 与 GPU DeviceResources 分离，普通消费者已切换，旧实现路径已删除。具体解析、纹理诊断上下文及 CPU 堆容量计算仍由领域适配注入，未增加线程、逐帧序列化或世界副本。

最终受影响测试 862 通过、1 个原失败、217 原/新增 ignored；原 1,078 个测试身份及其结果逐项保持，新增两个回归。原 14,370 条断言保留。8 个实际设备/缓存用例中 6 通过，两个原有 GPU 动画失败在冻结二进制和最终二进制同样复现；13 组跨构建设备/动画 PNG 逐字节一致。CPU 源/模型 Arc 跨 GPU 重建复用、内容变化/错误 hash/容量/释放与取消在途均有证据。中途离屏读取模式回归已修正，原四代重建、晚到拒绝和像素断言全部通过，失败尝试未删除。

最终绑定构建的普通 Player / Studio 各运行 79.5 秒，原 51 条条件各自全部通过，跟踪载荷 583,648,264 B → 0。完整 Rust 仍为冻结的四个失败；源守卫 3/4、组合门禁 0/4 保留原 process-profile 缺失、streaming 观察差异和 Rust 前置失败。稳定 60Hz/240FPS、完整设备矩阵和 C11-A1 交付不在本步完成范围内。下一项为 N11-05，尚未开始。

[资源合同](contracts/N11-04-CPU-RESOURCE-LIFETIMES.md) · [机器验收](../../artifacts/engine-product/N11/resources-acceptance-01/acceptance.json)

## 分层实施：N11-01 / N11-02（2026-11-11）

职责/依赖/原断言/普通双端的同源基线已冻结；随后实际提取 `platform/api`、`platform/drivers` 与原包身份不变的 `platform/drivers/wait`。四个旧平台文件与旧 wait 目录已删除，普通 Player/Studio 各 51 项检查通过，设备失效/旧代拒绝和 CPU 内容保留专项通过。详见[本次施工与验收](contracts/N11-02-PLATFORM-EXTRACTION.md)，证据为 `artifacts/engine-product/N11/platform-acceptance-01/acceptance.json`。

完整回归仍有三项既有 Rust 失败、两个新显式复现的既有 ignored 动画专项失败，以及旧源门禁缺少 process-profile.ts；未改断言或假报全绿。单轮成本有升有降，输入尾延迟仍需资格验证。下一施工项为 N11-03；下文历史结果保持其原源码和资格范围。

## 驻留实例增量准备：C11-A9（2026-11-09，PARTIAL）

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

## 指定补充验收：C04-A2 同源恢复（2026-11-07）

2026-11-07指定同源恢复验收：复用完整当前源码匹配的已成功普通/测试构建，实际21项定向通过、0失败/0忽略；固定564Tick高档GPU PNG及权威/展示数据逐字节一致。无本轮新增生产优化，B13收益仅按原A/B引用。普通Player/Studio程序准入0.6294/0.7404ms，接受读档→首次恢复呈现128.398/143.185ms；相邻旧帧→恢复帧110.907/114.565ms。各80秒12输入、3存1读、跨区3进1出、暂停恢复及489993488B→0通过；活跃P95 18.187/18.087ms，输入接受→应用最大20.295/31.543ms。诊断旧typed/metadata准入未重现；后台45.7239ms、owner55.4692ms仍是主要成本。保存wall最大69.7255/79.5746ms，历史748.7807ms仍未归因。离线Sprite分析曾因复用构建路径失败，修正来源解析后只重分析原数据，原失败保留，无游戏重跑或断言放宽。普通完整资源恢复帧、物理输入到显示和稳定60仍未资格，C04-A2 PARTIAL；全局C11计划不变。

这一限定交付已经完成验证，不再把同源恢复当作待构建候选。接下来若继续C04，应细分独立求解器恢复、空间索引与视觉初始化，并评估预算计数和规范字节比较中临时序列化的重复分配；保留精确上限及全部外部存档校验，不预报整段时间均可节省。首次恢复呈现不等于完整资源画面。

[本轮报告](../../artifacts/c04-host-restore-followup-20261107/REPORT.md) · [来源与实测](../../artifacts/c04-host-restore-followup-20261107/verification-summary.json)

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

口径同步：上述两种间隔来自已封存记录，普通完整恢复画面与启动完整首屏仍未捕获；本次不代表新执行或新优化收益，详见[时间口径附录](../../artifacts/c04-same-source-verification-20261106/interval-scope-addendum.md)。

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


## 上一交付：C05-A6.4.3.2.1 原生几何选择（2026-11-05）

引擎画面已支持点击、多选、边界轮廓及Inspector语义修改/撤销。实际三角形查询替代误选合批空白体积的包围盒算法；固定源只准备一次查询几何。快速切换的租约占满错误已修复，复用原双并发/十六排队额度，原生最多两会话、等待最多45秒；取消和关闭覆盖等待状态。

16项拥有权/租约、6项窗口几何、2项原生检查及普通Studio实景通过，旧/新Player截图逐字节一致，退出无原生进程或临时目录。查询约0.27–0.82ms、一次准备60.7–80.8ms；首图15.060秒。固定Tick0且非性能资格验证。**C05-A6.4.3.2仍PARTIAL；下一项.2.2为原生变换工具和临时预览。**

[合同](contracts/C05-A6-NATIVE-SELECTION.md) · [报告](../../artifacts/c05-native-selection-20261105/REPORT.md)


## 上一交付：C05-A6.4.3.1 原生观察视角（2026-11-05）

普通Studio引擎画面支持旋转/平移/缩放/复位，固定场景复用原生Renderer；源变更重新准入，旧单帧worker路径已删除。30次拖动合并4帧；广场与河流两视角的旧/新Player原生PNG和复位图片逐字节一致。9项定向检查及实际Studio版本/取消/退出通过，退出无原生进程和临时目录。

首次画面14.482秒，原生热帧90–106ms含绘制/等待/读回；固定Tick0，不代表60Hz或动画播放。真实游戏文件未改，Player截图实现有变更。**C05-A6.4.3仍PARTIAL；下一项A6.4.3.2对齐选择与编辑覆盖层，严格浏览器导入失败保持。**

[合同](contracts/C05-A6-NATIVE-EDITOR-VIEW.md) · [报告](../../artifacts/c05-native-editor-view-20261105/REPORT.md)


## 上一交付：C05-A6.4.2.2 按需驻留（2026-11-05）

普通Scene按真实相机、几何、阴影与选择加载；38种受支持模型初始19种就绪，转向后3种，实际纹理34→4、位图32→2。预算内私有源缓存将折返10.433秒缩短到3.250秒，仍有解码/上传等待。退出视图0纹理/缓冲/位图。

8项需求/预算/取消/版本检查、13项贴图检查、相机矩阵一致性与7项实际UI操作通过。原图/1K各自GPU图片逐字节相同，Scene最大像素差1/255；离屏投影阴影保留。真实游戏与原生Runtime未变，未宣称新帧率。

**C05-A6.4.2范围内完成，A6.4与整体C05仍PARTIAL。下一项A6.4.3处理8类扩展地表/水面交互支持；折返非即时、全仓既有类型与旧loader失败仍明确保留。**

[合同](contracts/C05-A6-EDITOR-RESIDENCY.md) · [报告](../../artifacts/c05-editor-visibility-20261105/REPORT.md)


## 上一交付：C05-A6.4.2.2 显式预览分级（2026-11-05）

普通Scene编辑器已提供1K预览/选中原图与原图模式。38种受支持模型全部就绪，保守模型GPU计账约980→269MiB；保持原载荷计账和既有预算，并计入缩图临时源位图。8种材质图/水面错误仍明确显示，不能视作完整交互效果。原生游戏与引擎画面画质不变。

实际GPU原图与旧版逐字节一致，1K预览有细微差异；原图↔1K、缓存失效、分配失败恢复及退出0纹理/缓冲通过。13项定向检查、变更源码闭包类型/lint、8项普通Scene操作和3项Inspector名称归属检查通过；名称跨对象残留也已修复。全仓类型检查与旧loader检查的实际失败见报告，没有改断言或伪报全绿。

**A6.4.2.2仍PARTIAL：自动屏幕需求驻留、效果支持边界继续推进。整体C05与稳定60Hz未完成。**

[合同](contracts/C05-A6-EDITOR-PREVIEW-TIERS.md) · [报告](../../artifacts/c05-editor-demand-20261105/REPORT.md)


## 上一交付：C05-A6.4.2.1（2026-11-05）

编辑模型按材质角色统一贴图上传和预算；清退数据贴图的多余sRGB上传与三段重复线性上传。真实水井模型5份2048²上传降为3份，保守贴图分配160MiB降到96MiB；旧预算漏计线性MR的问题同时修正。GPU图片逐字节一致，普通Scene编辑、热帧、失败恢复及退出回收通过。

6项定向检查与原组合预算边界、类型/lint通过。真实游戏源及原生Runtime未变，未宣称新的游戏帧率。完整初始Editor视图仍需868,620,900字节GPU估计和421,512,240字节解码，不能仅靠视锥筛选满足384/256MiB。

**下一项C05-A6.4.2.2：测量屏幕需求并落实有界分级驻留，保留选择、阴影、版本和未知几何边界。整体C05和稳定60Hz未完成。**

[合同](contracts/C05-A6-EDITOR-RESIDENCY.md) · [报告](../../artifacts/c05-editor-residency-20261105/REPORT.md)


## 上一交付：C05-A6.4.1（2026-11-05）

普通Studio的“引擎画面”复用唯一原生Renderer；同源960×540 PNG与独立Player逐字节一致。保存后编辑、撤销重做、取消、窄窗口和正常退出回收通过。修复无挂点场景不启动、撤销后旧Scene缓存、退出先于临时回收三项实际问题。

8项源/预算/失败、2项拥有者退休、9项实际交互及正常关项目/应用回收通过。真实游戏源与Runtime不变；不重复未变游戏回放，不宣称帧率提升。首次完整静态画面14.754秒，明确不是实时编辑。

**下一项C05-A6.4.2：交互编辑视图按实际相机与选择按需加载；原384MiB预算保留。C05与稳定60Hz未完成。**

[合同](contracts/C05-A6-SCENE-RENDER-PREVIEW.md) · [报告与失败](../../artifacts/c05-scene-preview-20261105/REPORT.md)


## 上一交付：C05-A6.3（2026-11-05）

既有Scene/Prefab沿用源格式，清退小编辑一律展开整个场景。完整Frontier单对象修改不再额外增加1,122,263字节；源文件前后均1,261,017字节，原64MiB快照预算不变。完整ChangeSet预览/审核/应用、精确撤销重做及过期拒绝通过。

12项源检查、14项预算检查、4项实际Editor检查与原生包语义/版本一致性通过。普通双端限定复用A6.1未变Runtime功能证据，稳定60Hz未提升。真实游戏源未改。

**下一项C05-A6.4：实际完整场景Editor预览触及384MiB资源预算，扩展地表/水面转换未覆盖；保留实图和错误，先核对资源选择与普通原生路径差异。整体C05仍开放。**

[合同](contracts/C05-A6-SOURCE-FORMAT.md) · [报告与失败](../../artifacts/c05-source-format-20261105/REPORT.md)


## 上一交付：C05-A6.2（2026-11-05）

Scene/Prefab同ID声明按源文件分开；Inspector与公共查询共用有向关系图，消除共享类型反向扩散。单对象链接7807→2，完整构图一次实测4.51→1.52秒，切换对象不再扫描全项目。

5项源检查、5项实际Editor检查通过，参数/撤销/跳转/960px150%可达；旧刷新超时本轮未复现，根因不扩大认领。普通双端复用未变Runtime与原生编译源的A6.1证据，稳定60Hz仍未通过。

**下一项C05-A6.3：完整Frontier ChangeSet源快照64MiB超限。保留预算与审批一致性，整体C05继续开放。**

[合同](contracts/C05-A6-INSPECTOR-REFERENCES.md) · [画面、测量与范围](../../artifacts/c05-inspector-references-20261105/REPORT.md)


## 上一交付：C05-A6.1（2026-11-05）

嵌套场景子树可形成封闭Prefab，实际根列表、内部父引用及局部参数由源决定；Studio与原生编译共用层级准入。清退重复全图扫描与未验证实例化。

7项源检查、3项当前10契约ChangeSet、6项实际Editor流程及最终Electron输入守卫通过。普通Player/Studio各40秒，2/2输入和退出回收通过；P99为30.257/28.797ms，稳定60Hz未通过。

**下一项C05-A6.2：Inspector错误扩散到全项目引用；随后处理A6.3完整Frontier源快照64MiB超限。两项实际失败保留，整体C05仍未完成。真实游戏项目未修改。**

[合同](contracts/C05-A6-PREFAB-SUBTREE.md) · [证据与失败](../../artifacts/c05-scene-prefab-20261105/REPORT.md)


## 上一交付：C05-A5.3（2026-11-05）

原生容器支持显式视口断点，完整规则按逻辑宽度选择，未选分支也校验；Layout持有当前设置，文字局部更新不重选。Studio规则增删改沿草稿、预览、撤销与保存，组件携带源规则。旧源不变，旧程序拒绝新字段。

92项UI库、7项协议、13项唯一TS源、6项实际原生和6项实际Editor通过。实际960纵排/1280横排可往返；普通Player/Studio各40秒验证同源横排、真实状态、2/2输入和退出回收。帧间隔P99为30.630/31.120ms，稳定60Hz仍不通过。

**A5布局限定范围通过；下一项C05-A6场景参数与对象复用闭环，先检查已有能力，避免重复实现。整体C05/设备与性能资格仍开放。**

[合同](contracts/C05-A5-VIEWPORT-ADAPTATION.md) · [画面、范围与失败记录](../../artifacts/c05-ui-viewport-adaptation-20261105/REPORT.md)

## 上一交付：C05-A5.2.2（2026-11-05）

纵向内容高度按宽度分行，参与伸展分配；文字变高只重排所属容器及其实际依赖，更新裁剪、列表滚动与焦点。同高文字不重排兄弟。冷/局部几何规则合并，清退导航重复推导；缓存、源、矩形和输入继续原事务失败回滚。

86项UI库、7项协议、9项TS源、6项实际原生和5项实际Editor通过。普通Player/Studio各40秒验证原status绑定带动相邻分隔线、2/2输入、真实画面与退出资源归零。帧间隔P99为30.400/31.440ms，仍不满足稳定60Hz。真实项目未修改。

**A5.2内容高度限定范围通过；下一项C05-A5.3视口适配。整体A5/C05和性能资格继续开放。**

[合同](contracts/C05-A5-COLUMN-DEPENDENCIES.md) · [画面、范围和失败记录](../../artifacts/c05-ui-column-layout-20261105/REPORT.md)

## 上一交付：C05-A5.2.1（2026-11-05）

横向容器的文字叶节点可按原生分行调整高度；基准为最小值，文字/宽度决定失效，显示结果、矩形、命中与导航同源。文字补丁只更新自己的依赖，继续原有事务回滚与精确计账。受约束的组件导出明确要求保留父容器，不默默丢失尺寸依赖。

79项UI库、7项协议、17项TS源、6项真实原生和6项实际Editor通过。隔离普通Player/Studio各40秒验证真实status绑定、2/2输入与退出回收；P99为29.336/29.871ms，仍不提升稳定60Hz。Studio截图另轮补拍，未混算性能。真实游戏工程未改动。

**下一项C05-A5.2.2：纵向内容高度的局部依赖重排。A5.2、C05与性能资格继续开放。**

[合同](contracts/C05-A5-CONTENT-HEIGHT.md) · [画面、真实绑定与限制](../../artifacts/c05-ui-content-height-20261105/REPORT.md)

## 上一交付：C05-A5.1（2026-11-05）

原生行列容器、基准尺寸与权重伸展已接入共享布局；嵌套、裁剪和输入同源。Studio 将当前原生矩形迁入容器，受管子项清退坐标编辑/拖动/复制偏移；转回自由布局删除 item 并固化矩形，保留源撤销、保存、组件和版本边界。

72项UI库、7项协议、12项TS源、7项真实原生和7项实际Editor通过，普通Player/Studio各40秒实际画面、2/2输入及退出回收通过。性能仍 NOT_QUALIFIED。**C05-A5.2内容尺寸继续开放，C05未完成。**真实游戏工程未改动。

[合同](contracts/C05-A5-CONTAINER-LAYOUT.md) · [画面、测量与限制](../../artifacts/c05-ui-container-layout-20261105/REPORT.md)

## 上一交付：C05-A4.2（2026-11-05）

文本节点显式选择版本化换行、省略与行数；共享原生字体度量产生派生显示文字，Studio/Player消费同一分行结果，完整原文保持。删除Player重复字体实现和独立patch_text更新分支；保留源预算、派生精确计账、版本与事务回滚，滚动/状态/纯平移不重排。

65项UI库、7项协议、Player UI41通过/1原有忽略、7项字形、4项TS、9项真实原生及6项实际Electron通过。普通Player30秒/Studio40秒均2/2输入、退出负载和队列归零；P99为30.830/31.526ms，不提升稳定60Hz。另有Player正常/最大化实图，真实游戏项目未修改。

**C05-A4限定范围通过，下一项C05-A5布局约束与尺寸适配**。完整Unicode排版、内容驱动尺寸、场景创作、完整C05及性能资格仍开放。

[合同](contracts/C05-A4-TEXT-LAYOUT.md) · [范围、实际画面与失败](../../artifacts/c05-ui-text-flow-20261105/REPORT.md)

## 上一交付：C05-A4.1（2026-11-05）

原生UI创作支持多行文本、8–96字号与左/中/右对齐，清退单行输入；非文本节点不再提供无效编辑。继续使用现有document2、源码事务、原生准入和预算，未增加运行时协议。2项源与6项实际Electron检查通过，保存后的两行中英文及小数字号在普通双端实际显示正确。

双端各20秒、2/2输入、退出资源与队列归零；P99约29.15/29.62ms，不证明稳定60Hz。本轮只验收文字创作，不重复认领完整跨区或存读档。真实游戏项目未改。

**下一项C05-A4.2自动换行与省略**；显式换行不是自动排版，A4/C05仍实施中。

[合同](contracts/C05-A4-TEXT-LAYOUT.md) · [实际画面、范围与失败](../../artifacts/c05-ui-typography-20261105/REPORT.md)

## 上一交付：C05-A3.5（2026-11-05）

文档2创作预览改为有界线性合成，图片按资源共享GPU纹理，文字按变化上传。清退该路径的逐图片CPU画布、逐节点浏览器颜色合成与presenter复制；源alpha、原生布局/输入、版本、256MiB绘制负载和失败回收保持。资源解码保留直通RGB，修正半透明彩色边缘。

7项实际GPU与8项实际Electron检查通过，包含颜色、共享/增量、预算拒绝、原生点击、DPI与context loss恢复。黑底半透明白图187灰，与普通双端原生参考187.05对齐。262图层960×540的CPU提交P95约2.3ms，不能当作GPU耗时或稳定60Hz资格。普通运行时未修改，源绑定复用A3.4双端证据。

**C05-A3限定范围通过；下一项C05-A4文本排版与溢出。** 字形像素差异、未知游戏背景、组件库目录/自动升级及完整C05资格未涵盖。

[实现、实际图片与限制](../../artifacts/c05-ui-compositing-20261105/REPORT.md)

## 上一交付：C05-A3.4（2026-11-05）

原生UI编辑器支持文档主题四组RGBA与恢复默认，原生准入结果提供默认值；显式皮肤不受影响，继续使用原源码事务与版本校验。主题纯校验迁入共享resource-validation，删除compiler旧实现。3项源、7项实际原生与9项实际Electron检查通过，包含透明图片、文字裁剪和保存重开。

普通双端各48/48输入、1保存/1读档，记录的资源和退出队列归零。P99为30.21/30.81ms，含读档最大688.00/612.33ms；不证明稳定60Hz。真实游戏未修改。

实际截图暴露禁用图片混合差异：黑底半透明白色原生约188灰，浏览器约128灰。**C05-A3.5继续修复预览合成一致性**；不得把透明度语义通过写成像素一致性通过。C05/A3仍实施中。

[范围与失败](../../artifacts/c05-ui-theme-20261105/REPORT.md) · [混合差异](../../artifacts/c05-ui-theme-20261105/blend-baseline.json)

## 上一交付：C05-A3.3（2026-11-05）

原生UI编辑器支持子树另存组件、独立原生准入、按实例名/父节点引入。只带入所需皮肤，动作/状态绑定留在目标项目；字体与图片依赖明确校验，不隐式导入。原文件事务与源码撤销/保存继续独占持久化；取消、源hash变化与目标草稿变化均防止过期安装。组件文件移走后已引入实例独立运行。

4项源检查、12项原生服务检查、原18项服务断言和12项实际Electron检查通过；研究站隔离副本显式迁移后复用同一组件。商路普通双端各48/48输入及1保存/1读档，研究站双端各6/6输入，四轮记录的资源及队列归零。商路P99为34.85/30.63ms，含读档最大646.74/580.78ms；研究站约19.8ms，最大约42.3ms。本段不认领性能提升或稳定60Hz。实际画面与失败保留，真实游戏项目未改。

下一项**C05-A3.4文档主题与剩余视觉校验**；组件库目录、自动升级与完整C05尚未交付。

[合同](contracts/C05-A3-UI-SKINS.md) · [范围、实际画面与失败](../../artifacts/c05-ui-components-20261105/REPORT.md)

## 上一交付：C05-A3.2（2026-11-05）

原生UI文档增加共享样式创建/复制/编辑/删除、节点选择、交互状态颜色、边框与文字留白。显示引用数并拒绝删除引用项；参数进入原源码撤销/保存事务，切换节点清退旧未应用表单。纯样式校验迁入resource-validation并删除旧compiler实现，编译与编辑共用。6项源检查、实际Electron12项、模板交付与普通双端短回放通过，48/48输入、各1保存/1读档及退出回收正常。

本段只验收皮肤编辑交付。30秒样本P99为32.42/29.71ms，含恢复最大680.40/630.85ms；不与80秒不同路线作性能因果比较，不声称稳定60Hz。保存关闭的测试等待错误及完整失败记录保留。下一项**C05-A3.3可复用UI组件**；全局主题仍可通过源码调整，C05整体继续开放。

[合同](contracts/C05-A3-UI-SKINS.md) · [范围、实际画面与失败](../../artifacts/c05-ui-skins-20261105/REPORT.md)

## 上一交付：C05-A3.1（2026-11-05）

修复独立原生UI预览忽略项目皮肤的缺口。显式绘制状态版本从原生传递主题和pressed，浏览器按项目色、各交互状态、边框与文字内边距绘制；状态-only回执仅补画受影响节点。版本、源、预算、交付失败和回收保持。原生7项、真实host7项、创作服务18项、既有协议回归及实际Electron状态/DPI检查通过，普通双端各80秒输入52/52、存读档/跨区/退出通过。

实际同源Player对照发现文本节点边框遗漏，已修复并复验。双端P99为26.90/27.88ms，读档最大705.80/688.32ms；不宣称性能优化或稳定60Hz。下一项**C05-A3.2皮肤参数编辑**，之后组件复用。C05整体继续开放。A1/A2不追认皮肤视觉一致性。

[实施合同](contracts/C05-A3-UI-SKINS.md) · [范围、实测与失败](../../artifacts/c05-ui-paint-20261105/REPORT.md)

## 上一交付：C05-A2（2026-11-05）

UI2节点新增/复制/删除、原生矩形选择与拖动已限定验收，修改进入原源码撤销/保存事务。动作与状态绑定校验共用普通编译器；被引用节点删除拒绝，复制不自动复制玩法。虚拟列表结构/行位移明确限制。实际Electron交互、5项源树与18项原生检查通过，普通双端各80秒52/52输入、跨区/存读档和退休回收通过；新增节点在两个真实游戏窗口可见。真实项目未改。

本轮新增UI的Player/Studio P99为26.73/27.38ms，读档最大640.80/671.08ms；同二进制原HUD对照也为26.54/694.44ms。波动原因未测，不归咎新增节点或OS，也不删除慢样本。性能NOT_QUALIFIED，C09分页/读档与稳定60Hz欠账继续开放。下一项**C05-A3皮肤与可复用UI组件**，Goal继续。

[结构与画布合同](contracts/C05-A2-UI-STRUCTURE.md) · [实测、失败与范围](../../artifacts/c05-ui-structure-20261105/REPORT.md)

## 上一交付：C05-A1（2026-11-05）

原生UI2文档的节点属性编辑、独立草稿预览及原源码保存/撤销已限定验收。无需启动游戏；创作预览与游戏分别拥有生命周期，原生校验、资源版本和原预算保持。document2不再依赖旧游戏预览编排，document1历史合同不自动迁移。真实研究站和Frontier UI未改；两类项目的隔离副本通过实际Electron检查，研究站明确迁移后使用新工具。

13项实际原生检查、Electron冲突/撤销/重开/多尺寸、普通Player/Studio各80秒跨区/存读档与52/52输入通过；退出资源/队列和进程回收。P99为18.83/19.00ms，读档最大385.37/388.56ms保留，不提升稳定60Hz资格。下一项**C05-A2节点结构与画布编辑**；C05整体、C09完整权威分页与性能欠账仍开放，Goal继续。

[创作合同](contracts/C05-A1-NATIVE-UI-AUTHORING.md) · [验证、失败和范围](../../artifacts/c05-native-ui-authoring-20261105/REPORT.md)

## 上一交付：C09-A4（2026-11-05）

显式分区归属、完整代存取和有界不可变数据包已限定验收，并经ChangeSet接入《荒野商路》。190个区用一个包，未变内容复用，跨区物理/导航与远端经营状态保持完整；原4MiB预算、版本与失败隔离保留。逐区文件的隔离原型因IO回退被清退，原始失败证据保留。

普通Player/Studio各80秒完成跨区折返、3保存/1读取、52/52输入及退休回收；2954 Tick远端经营对照与同镜头GPU字节一致通过。最终P99为19.09/18.80ms；读档最大391.04/392.92ms接近旧Player390.57ms。异步保存最大仍139.09/97.54ms，高于旧版49.13ms，不声称存档提速或稳定60Hz。完整权威世界分页仍未实现。

下一项 **C05-A1 原生UI创作**。C09整体、C01与N08/N09资格继续开放；下方历史“当前/下一项”只代表当轮。Goal保持运行。

[分区持久化合同](contracts/C09-A4-PARTITION-PERSISTENCE.md) · [当前实测、失败和范围](../../artifacts/c09-partition-persistence-20261104/REPORT.md)

## 上一交付：C09-A3.3（2026-11-04）

静态导航区域、共享连接点、1–8张派生网格驻留、逐段跨区路径与完整恢复已限定验收。单张驻留网格可完成三区往返；已完成路径不持有网格，查询先释放才回收。保留原64推进单位、4096迭代/128路点、源/文件预算及失败边界；每轮最多一次冷准备。保存恢复包括语义LRU顺序，避免暖冷状态改变推进节奏。

导航核心54项、Runtime物理/导航源64项、编译/边界/初始化检查通过；普通中立Player/Studio各26秒完成跨区、取消、2保存/1读取、暂停与退休。普通《荒野商路》旧/新Player、新Studio各80秒通过，52/52输入应用，资源归零；2954 Tick经营对照保持远处生产。旧/新二进制同镜头GPU图片逐字节一致。游戏Player P99 19.03→18.95ms，Studio19.36ms；读档仍378–382ms，不提升稳定60Hz资格。

该能力限于静态导航源：动态障碍写入/可变地表组合明确拒绝，选中路线失败不代表穷举所有替代连接。权威组件与源几何仍常驻。《荒野商路》保留箱形货车及原道路驾驶，新导航由真正选择source2的普通中立项目验证，不声称车辆已采用人物导航。下一项 **C09-A4分区持久化、版本一致性与恢复**；Goal仍运行，C09整体和产品资格未完成。

[导航合同](contracts/C09-A3-NAVIGATION-RESIDENCY.md) · [当前实测、失败与边界](../../artifacts/c09-navigation-residency-20261104/REPORT.md)

## 上一交付：C09-A3.2（2026-11-04）

跨区稳定引用、3D静态物理区域驻留和远端查询可用性已限定验收并接入《荒野商路》。534个逻辑物理体保留，回放保存时仅21个驻留；未驻留查询明确报错，不视为无碰撞。移动扫掠先恢复依赖，动态接触链保守全驻留；权威经营继续。完整求解器存档校验驻留集合、固定姿态和版本，逻辑容量预算不因卸载放宽。

61项物理源检查与1项容量/同ID重生补充、2954 Tick经营对照、普通Player/Studio各80秒、同镜头GPU字节一致及退出回收通过。两端52/52输入应用，存档约3.98MB→2.50MB；P99为18.95/18.80ms，读档长尾仍约375/367ms，不能声称稳定60Hz。C09-A3仍部分完成，下一项**A3.3导航驻留/跨区路径**，A4权威分区存储未开始；A2欠账保留。下方早轮“当前/下一项”为当轮记录，以本节及唯一计划为准。

[物理驻留合同](contracts/C09-A3-PHYSICS-RESIDENCY.md) · [实测、失败与范围](../../artifacts/c09-physics-residency-20261104/REPORT.md)


2026-11-04 C09-A2跨资源纹理续轮：完整纹理由模型强持有、设备弱索引共享，清退静态模型独占上传；构建产物携带已固定哈希的完整像素指纹，原预算/版本/错误边界保持。42项CPU/GPU检查、普通双端80秒跨区/存读档/输入/退出回收及同镜头GPU字节一致通过。净减少135.93MiB上传，有工作轮次87→74；三组完整首屏中位2.720→2.694秒，改善有限，末组略退化，历史2.568秒未恢复。资源准备提前185ms而材质仅提前31ms，下一步处理材质需求迟到及默认管线初始化；构建期计算成本单列，未宣称编辑器点击到画面整体加快。稳定60Hz和读档长尾仍开放，当前继续C09-A2。见[实测报告](../../artifacts/c09-texture-sharing-20261104/REPORT.md)。

2026-11-04 C09-A2共享执行器续轮：材质按模块/缺失变体有限步骤交还原2线程池，清退整项编译独占；版本、取消、错误作用域和原配额保持。33项CPU/GPU检查、普通双端80秒跨区/存读档/输入/回收及同镜头GPU字节一致通过。资源最长排队117–151→17–25ms，三组完整首屏中位2.875→2.806秒，仍未恢复历史2.568秒；首组缓存波动全部保留。上传字节利用率95.06%，没有未触及配额却闲置的待上传轮次。启动最长Player30.74ms/Studio29.53ms，读档/恢复与稳定60Hz仍开放；当前继续C09-A2。见[实测报告](../../artifacts/c09-cooperative-20261104/REPORT.md)。

2026-11-04 C09-A2准备/上传重叠续轮：清退读取/上传共槽、哈希顺序消费及复用绑定误占GPU配额；有界结果观察、跨阶段材质复用和双任务准备接入普通路径。28项CPU/GPU检查、双端80秒跨区/存读档/输入/回收及同镜头GPU字节一致通过。完整首屏同轮3.305–3.306→2.799–2.840秒，仍慢于历史2.568秒，当前继续C09-A2，A3尚未开始。每轮仍8MiB/16项GPU工作，CPU装配另限64part；线程仍2、图程序16、GPU768MiB不变。启动最长Player30.11ms/Studio32.24ms，读档476–488ms与恢复45–52ms保留，稳定60Hz不提升。见[本轮报告](../../artifacts/c09-overlap-20261104/REPORT.md)。

2026-11-04 C09-A2（上一轮）：后台材质图编译、有界静态上传及退出显式回收已通过限定验收，清退普通渲染线程中的同步图准备和整模型上传。24项CPU/GPU定向检查、普通双端各80秒跨区/折返/存读档/输入/退出通过，同镜头GPU图片逐字节一致。启动最长间隔Player286.03→27.14ms，Studio25.27ms；P99仍约19ms，读档476–488ms、恢复后约50ms保留。8MiB/16工作项配额下完整首屏就绪2.57→3.22秒，后续须优化准备/上传重叠，不能声称完整加载提速。见[报告](../../artifacts/c09-background-upload-20261104/REPORT.md)。下一项C09-A3；C09整体、C01及N08/N09和稳定60Hz仍未完成。

2026-11-04 C09-A1：静态版本资源最多两个在途请求、按需材质图管线已通过限定实现验收。旧单请求安装槽和图材质14变体全量创建已清退。普通双端各80秒、保存读回、回收及同镜头GPU一致通过；启动长帧缩短，持续P99及读档长尾仍未达稳定60Hz。当前差距计划下一项C09-A2后台管线准备/有界上传；权威世界分页等仍未实现。[差距计划](ENGINE-GAP-CLOSURE.md) · [测量与覆盖](../../artifacts/c09-resource-residency-20261104/REPORT.md) · [当前增量源码绑定](../../artifacts/c09-resource-residency-20261104/source-manifest.json)。原重建基线JSON及历史证据保持来源范围。

2026-11-03 C08：昼夜、天气和夜灯已成为可复用环境预设，独立库发布/版本管理、跨项目选中引入、四时相原生预览和参数应用通过限定验收。库副本与场景参数独立；原生运行不依赖素材库。修复了静态场景跳过时间环境更新导致旧版本天空被拒绝的问题，静态几何仍共享。普通 Player/Studio、暂停恢复与回收通过；本地库新增三套 r1。见[合同](contracts/C08-ENVIRONMENT-PRESETS.md)和[报告](../../artifacts/c08-environment-presets-20261103/REPORT.md)。中性场景样本不提升稳定60Hz，既有类型检查负例错误与性能缺口保留。

2026-11-01 C07：独立素材库管理器已完成限定验收。启动页无需游戏项目即可接入多个库、导入静态模型/材质/贴图、修改信息、发布版本及回收恢复；移除连接与系统回收站删除库明确区分。库与项目各自管理版本，仅选中素材及依赖交付完整项目副本。人工引入改为资源级确认和既有项目事务，AI ChangeSet 审批与预算保持；旧单库、项目必需和人工逐文件 ChangeSet 编排已清退。18项新边界、20项既有回归、7项真实素材交付、15项实际界面交互及小窗口布局通过。岩石/锯木棚在移走库与暂存后通过普通双端独立运行及回收，普通构建与候选151个前端/主进程产物逐字节一致。见[合同与入口](contracts/C07-INDEPENDENT-ASSET-MANAGER.md)和[报告](../../artifacts/independent-asset-manager-20261101/REPORT.md)。C06原范围证据保留；G10、N08-09/G07和稳定60Hz资格不变。

2026-11-01 C06：共享静态素材库已完成限定验收。静态模型、材质、PNG/JPEG 使用不可变版本与完整项目副本，复用导入、发布和完整 ChangeSet 审阅；Studio 支持预览、入库、引入、升级回退、本地冲突与取消。岩石/锯木棚跨项目、离库重新发布/构建和普通双端运行已验证，原生源与运行产物审阅边界明确分开。见[规格与使用入口](contracts/C06-SHARED-ASSET-LIBRARY.md)和[验收报告](../../artifacts/shared-asset-library-20261101/REPORT.md)。原 G10、N08-09/G07 性能缺口和历史失败保留，不以静态负载提升稳定60Hz资格。

2026-10-31 G09/R01：废弃研究站首个灰盒流程已实现，普通 Player/Studio 验证移动、钥匙、物理门、保存和新进程恢复；五组原生断言31/32，保留贴墙0.09毫米微漂移失败。平台功能键映射及共享测试的嵌套字段读取已修复，真实Studio测试按钮8/8。五个有界窗口样本无会话失败/过载，四项宿主资源释放；不提升自然角色运动、美术、耐久、输入到出光或稳定60Hz资格。G09/C03/C05仍在推进，海滩历史失败不变。见[范围与结果](../history/ENGINE-WORKLOAD-EVIDENCE.md)及[当前证据](../../artifacts/research-station-20261031/validation.json)。


2026-10-31 C01-A9本轮结果：完整双端OS记录将轰炸异常Tick定位到导航重建实际在核运行，未复现旧28ms动画提交。已进入普通路径的有界局部栅格复用通过45项导航检查和同镜头GPU一致性；首版容量计费过于保守、未获收益的记录保留，修正后8MiB上限不变。普通对照轰炸呈现P95为Player42.03→31.62ms、Studio43.54→31.21ms；连发仍31.77–32.63ms，首兵窗口未改善，Player暂停到呈现提交109.326ms仍开放。22项输入应用、暂停重开、音频排空与资源回收通过，不能据此登记延迟或稳定60Hz达标。下一步按剩余全场导航过滤/构网和渲染CPU/阻塞边界推进，保留历史过载。见[本轮报告](../../artifacts/g07-submit-wait-20261031/REPORT.md)。

2026-10-31 V12补充：`render:burst3d`新增显式`native-burst3d/5`，延迟加寿命最多1800 Tick，`/4`源与运行时语义约束仍为120；新描述符需重新编译包。复用有界捕获/采样与会话资源缓存，无游戏分支。抢滩场景采用18秒残烟、28秒低层扬尘，清退四层重复短烟补发。普通双端串行回放、版本/数量/取消/到期及退出回收通过；同镜头烟尘开关GPU中位增量约0.11ms。旧GPU“空绘制立即清缓存”断言失败保留，新增当前会话边界测试通过。稳定60Hz和长期过载不提升，见[合同与结果](LINGERING-BATTLE-DUST.md)。

2026-10-31 V10补充：可选的`render:spatial-lighting` / `native-spatial-lighting/1`已进入普通Project10/rendering1。模块拥有半分辨率直射捕获、局部遮蔽/单次漫反射、绑定和资源回收，按依赖接入通用管线；无游戏条件、新线程或重复网格解码。720p活动纹理有效载荷约4.39MiB，版本/尺寸预算明确拒绝非法输入。中立真实GPU与炮堡同镜头对照、普通Player/Studio各60秒回放的输入/暂停重开/音频排空/回收通过。Player关闭/开启、Studio开启的连发P95为33.930/34.278/32.265ms，首兵195.054/188.554/197.703ms；未达到稳定60Hz，不代表完整GI、物理输入到出光或耐久验收。全量架构检查的既有SDK导入失败保留。见[规格](SPATIAL-LIGHTING.md)和[本轮范围证据](../../artifacts/spatial-lighting-20261030/verification.json)。

2026-10-28 模块装配补充：V08 以单一静态登记生成构造和所有者访问，各模块自行准备资源并发布绑定来源、目标和通道；共享网格绘制器解析自己的命名布局依赖。中央逐效果准备/声明、阴影临时结果交接、绑定来源/布局名单及重复所有者列表已清退，帧不再借用整个 ScenePipeline。16 项定向检查实际通过（4 项单元、12 项 GPU，所选范围 0 失败/0 忽略），5 个普通机位逐像素一致，普通 Studio 预览服务/Player 的输入和生命周期通过。首轮 CPU/GPU P95 为 3.336/2.050→3.173/2.631 ms，保留 GPU 增长；相邻复核为 2.776/2.464→2.715/1.769 ms，未重现一致退化。批次与频率波动不支持因果提速结论；十二个渲染器资源载荷与静态工作计数一致，无新增 GPU 纹理。保留静态构造与私有着色器 ABI、准备失败和设备回收边界。见[验收](../../artifacts/render-module-preparation-20261028/acceptance.json)、[成本复核](../../artifacts/render-module-preparation-20261028/cost-review.json)与[规格](RENDER-MODULE-PREPARATION.md)。完整稳定 60Hz、物理输入延迟和人工听音等资格不提升。

2026-10-28 资源所有权收敛补充：V07 已把效果资源准备策略、生命周期与统计归回水面、阴影、环境、成像和粒子深度模块，删除中央字段清空、嵌套水面回收、环境源查找和逐效果统计拼接。公共层只广播生命周期意图、先释放共享绑定，再汇总经重复/容量校验的冷资源清单；设备级兜底资源按原合同保留，导入的深度不重复记账。11 项定向检查实际通过（2 项单元、9 项 GPU，所选范围 0 失败/0 忽略），5 个普通机位逐像素一致，普通 Studio 预览服务/Player 输入和关闭回收通过。交错同负载 CPU 提交/GPU 场景 P95 为 3.319/2.099 ms，对照为 3.787/2.566 ms；批次波动不支持因果提速结论，资源载荷和静态工作计数完全一致。静态构造与借用帧准备继续显式装配，无游戏内容或线程变更。见[验收](../../artifacts/render-resource-ownership-20261028/acceptance.json)与[规格](RENDER-RESOURCE-OWNERSHIP.md)。完整稳定 60Hz、物理输入延迟、人工听音及设备暂缓保持原范围。

2026-10-28 结构收敛补充：V06 以资源依赖和输出可用性替代固定命令阶段，清退 Phase/compile_phased/ReadyFrame、双执行循环及中央 HDR 目标/粒子深度绑定接线。当前离屏画面编码提前到获取窗口图像前，GPU 仍在成功获取后统一提交；失败、缺失/重复资源、容量与退休处理保留。12 项定向检查通过，3 项 opt-in 保持未运行；5 个普通机位逐像素一致，普通 Studio/Player 开战、暂停恢复、开火、重开和关闭回收通过。交错同负载 CPU 提交/GPU 场景 P95 为 3.247/1.786 ms，对照为 3.309/2.482 ms，批次波动不能证明因果提速。无新增纹理目标或静态资源工作；静态内置模块构造保留。源码、失败和成本范围见[验收](../../artifacts/render-dependency-scheduling-20261028/acceptance.json)与[规格](RENDER-DEPENDENCY-SCHEDULING.md)。下列 V05 的两阶段描述属于其原版本；完整稳定 60Hz 与人工听音等既有缺口继续保留。

2026-10-27 结构收敛补充：V05 已将公共场景绑定从水面移出，由各效果声明资源依赖与通道，删除旧布局文件、水面跨效果绑定和中央效果分发/附件编排。实际纹理身份覆盖同尺寸阴影替换；版本、失败、容量与退休边界保留。最终版本 11 项定向检查通过、3 项 opt-in 保留未运行，5 个固定视角逐像素一致；普通 Studio/Player 输入与关闭回收已复核。交错同负载 CPU 提交/GPU 场景 P95 为 3.052/2.458 ms，对照为 3.224/2.676 ms，批次波动不支持宣称因果提速；无新增纹理目标或静态资源工作。内置装配和两阶段执行仍明确保留。完整稳定 60Hz、输入到光子及人工听音不在本次资格内；源码、二进制和实际覆盖见[验收](../../artifacts/render-pipeline-composition-20261027/acceptance.json)与[规格](RENDER-PIPELINE-COMPOSITION.md)。

2026-10-27 画质补充：V04 破损几何与水面交互已按限定范围通过普通 Studio/Player 验证并接入海滩。新增三态静态网格驻留与固定容量水面扰动，清退整船变色与重复平面水圈；11 组回放、版本/失败校验和资源回收通过。多目标 GPU 场景 P95 2.520→2.574 ms，额外驻留约 16.2 MiB；完整稳定 60Hz 与人工听音不在本次结论内。来源绑定、失败记录和成本边界见 `artifacts/destruction-water-20261027/acceptance.json` 及[规格](DESTRUCTION-WATER.md)。

2026-10-27 画质补充：V03 粒子介质已在普通 Studio/Player 验证并接入海滩。
新增版本化软深度/受光/尺度能力，清退旧混合主通道编排，无新增运行时或线程。
源码与测量绑定见[粒子介质验收](../../artifacts/particle-medium-20261027/acceptance.json)；
下列 N08-09 时间线、失败及完整 60Hz 限制保持原范围，不能用画质通道测量覆盖。

日期：2026-10-23。此文件记录施工起点和证据限制；目标设计单列，不对照现有代码组织架构。来源、哈希和原验收登记见[基线JSON](ENGINE-BASELINE.json)。

## 短时特效 v4：捕获发射变换与独立残烟（2026-10-27）

当前采用显式 `native-burst3d/4`，见[合同](contracts/NATIVE-BURST3D-V4.json)与[验收](../../artifacts/burst3d-v4-20261027/acceptance.json)。`detachOnTrigger` 在有序视觉准备阶段捕获发射时的世界矩阵及参数，渲染只按已提交 Tick 采样；窗口跳帧不改变发射位置。`maxBursts` 限制重叠数量，count×maxBursts≤16/发射器，总预留256，容量满时回收最旧实例。旧 /3 解析已清退，显式迁移增加两个字段；附着火焰与显式世界原点模式仍保留各自用途，无游戏名称分支、无新线程、无逐粒子玩法循环。

14个中立状态点覆盖父级平移/旋转、独立世界变换、多次触发、容量回收、取消、隐藏再显示、禁用再启用和删除，Studio源会话与Player输出一致；16类Player非法输入拒绝，9个定向Rust用例实际执行（含两项显式GPU用例）。资源在预热后无额外读取/解码/静态上传，移除后释放。宿主暂停/恢复/重启/停止及普通游戏窗口12次输入均通过；人工听音未扩大验收。

抢滩预览副本通过ChangeSet迁移为最多4次独立残烟，维持16 Tick淡出，加入世界向上的轻微加速度；单发、单发后转向、六连发、边连发边转向和到期5种普通720p视角已实际GPU捕获，转动后的旧烟矩阵与不转动对照一致。原用户工程未改写。

同场景、同镜头离屏顺序对照，每档预热30/采样180帧：原附着模式CPU提交P95 2.193ms、GPU场景通道P95 2.065ms；独立双烟团分别2.447ms、2.036ms。原始GPU报告保留INCOMPLETE，因为离屏不发生窗口呈现；630对时间戳完整有效，不将其伪标为窗口资格。CPU不含诊断性的帧后GPU等待，GPU范围见原始报告（不含阴影/上传/呈现等），不是整帧或输入延迟。临时烟团历史在恢复/新会话时不从后来的炮口位置重建；无体积散射。N08-09与稳定60Hz资格仍开放。

## 短时特效 v3：方向喷焰、帧混合与受光残烟（2026-10-27，历史范围）

该轮合同为显式 `native-burst3d/3`，见[职责和边界](contracts/NATIVE-BURST3D-V3.json)与[源码绑定验收](../../artifacts/burst3d-v3-20261027/acceptance.json)。新增方向约束贴片、延迟层、透明度正确的相邻帧混合、可选场景受光；替换旧单帧精灵提交结构，普通网格不增加实例属性或缓冲。版本2须显式迁移，没有静默适配。亮核、火舌、残烟以普通场景对象组合，同步触发，模拟不增加粒子循环；仍为同发射器再次触发替换、16发射器/256实例上限。

6项Rust含实际GPU资源驻留、2项原网格GPU回归、11类Player拒绝、GPU帧混合/透明边缘/三类光照与普通Studio源码预览/Player投影均通过。实际游戏窗口验证开火、玩法暂停/重开，以及宿主暂停/恢复/重启/停止；两次本轮游戏账本均MEASURED、failure=null且四类owner退休。历史关闭时STEP_FAILED失败不因本轮未复现而销账；本轮不声称Electron打包壳UI验收。

ChangeSet管理的抢滩登陆预览副本已迁移并清退单层枪口配置和旧枪口网格运行引用，原游戏工程保留。修正首版亮核被炮管遮挡的位置；普通1280×720视角分段捕获并验证炮身22001个像素确实被枪口点光照亮。六连发仍为6发/344余弹/1击杀。素材为内置image_gen输出，保留真实alpha、原图、提示词和来源；没有把具体模型名推断为已知。

同轮三贴片中立负载，预热后各313样本，渲染执行P95分别为离散帧1.5420ms、混合1.5923ms、混合且受光1.8155ms；这是短时顺序对照，不能推出稳定收益。实际游戏窗口混合战斗/暂停采样排除前60次呈现后1592样本，渲染执行P95为6.0854ms、最大28.9398ms，截图交互可能干扰调度。它们均不是纯GPU耗时、完整输入到光子或稳定60Hz资格；N08-09、人工听音和设备暂缓仍开放。受光烟雾是近似双面漫反射，不含体积散射、阴影接收或PBR。

## 短时特效 v2：火焰与命中烟尘（2026-10-26，历史范围）

该轮 `render:burst3d` 使用显式 `native-burst3d/2` 合同，见[职责与验证](contracts/NATIVE-BURST3D-V2.json)及[来源绑定](../../artifacts/burst3d-v2-20261026/acceptance.json)。v1 是下节的历史能力；已替换其 `endScale` / `fadeStart` 解析路径，旧配置必须迁移。v2 增加三关键点大小/透明度曲线、颜色渐变、旋转、朝向相机/世界Y轴约束贴片与最多64帧图集。通用非光照精灵表面负责透明/加法混合，复用场景管线排序和资源所有者，未扩展普通网格的GPU顶点属性要求或新增线程。

5项定向Rust用例、2项原网格GPU回归及6类Player拒绝用例通过；普通双端投影/绘制、Studio打包编译器与预览服务、实际原生窗口按键及生命周期有本轮证据。六连发回放得到6次射击、344发余弹、1次击杀和到期效果；预览副本清退旧枪口几何资源的运行引用和命中爆片脚本分支。首次烟尘在普通视角过小的失败保留，调整预设后同阈值对照有297个变化像素。原游戏未修改，人工听音仍待验收。

三粒子短测渲染执行P95为1.7151ms、窗口宿主CPU最大0.0263ms，重复触发只解码/上传一次网格；它不是性能改善对照或稳定60Hz资格。当前同一发射器再次触发仍替换旧实例；有界触发流、多发射器资源组合、实例批处理和编辑器在合同中保持后续事项。N08-09等原资格不提升。

关闭限制：本轮重启后的游戏预览在Tick1189退休时仍有 `INVALID/STEP_FAILED` 提交账本，宿主failure=null且音频、渲染、窗口、模拟四类owner已释放。保留原记录，只通过限定的资源退休检查，不宣称整份交付账本成功。

## 定向能力补充：短时视觉特效（2026-10-26）

用户要求完善开火效果的引擎能力，本轮新增选入式 `render:burst3d`（`native-burst3d/1`），范围见[合同与验证](contracts/NATIVE-BURST3D.json)。游戏通过既有受权限校验的写入触发一次，视觉模块按提交 Tick 采样运动、缩放、淡出及同对象点光；没有新增运行时、线程或游戏粒子循环。过期效果保留受预算约束的静态资源引用，不绘制、不保留实例缓冲，再次触发复用资源，移除依赖后回收。

[本轮证据](../../artifacts/native-burst3d-u8id0Z/acceptance.json)覆盖4项定向Rust用例（含实际GPU资源复用，0忽略）、编译器与独立Player拒绝非法合同、普通预览暂停/恢复/重启/停止、单次写入后的GPU淡出/到期及Studio编译产物入口。抢滩登陆仅在ChangeSet管理的预览副本接入，并清退旧枪口闪光倒计时与逐Tick显隐写入；原游戏未修改。三粒子短测渲染执行P95为1.7763ms、窗口宿主CPU最大0.0741ms，不是同轮前后性能比较，也不授予稳定60Hz或物理输入延迟资格。当前美术为基础枪口闪光；完整粒子编辑器、加法混合、序列帧和GPU粒子模拟不在本轮范围。N08-09及既有设备、听音和性能缺口保持开放。

## 可以复用的基础

IR/编译准入、唯一Game SDK、ECS/world、QuickJS、运行库及物理/导航/动画/UI已有实现。普通Studio和独立Player共享原生运行路径；视觉、音频、资源、存储与平台边界已有部分拆分。是否适合新接口须按职责核验，存在实现不等于新框架完成。

## 最近普通入口证据

[7zivz9gs服务拆分证据](../../artifacts/engine-product/N08/host-services-verification-7zivz9gs/background-replacement-preparation-acceptance.json)是本次前的限定结果，不是本轮重新执行：

| 范围 | 已记录结果 | 限制 |
| --- | --- | --- |
| 定向检查 | 112个不同Rust用例、122次执行；混合角色等价另行验证 | 原忽略和适用范围保留，不自动覆盖新框架 |
| 普通行为 | 1440软件输入、32生命周期、4加载/换场景旅程、12音频设备/回录检查 | 人工听音仍待验收；不能换算为物理输入到光子 |
| 姿态输入 | 各轮P95约54.72–60.88ms | 原100ms软件预算内不代表延迟已最优 |
| 新状态呈现 | Player/Studio约59.9335/59.7675次每秒，重复Tick为4/12 | 平均接近60不等于稳定60Hz |
| 呈现间隔 | P95约18.093/18.381ms，最大22.570/36.891ms | 长尾仍存在 |
| CPU/GPU | 窗口+渲染CPU P95约10.186/10.872ms；GPU主通道约2.299/3.985ms | CPU不含模拟和展示准备；GPU主通道不等于全部设备等待 |

## 必须继续保留的未完成项

- N06-01：人工听音、第二设备等适用项目仍限制结论。
- N08-01：内存峰值/增长失败未关闭。限定测试进程的Windows堆采样曾被0xd0000061拒绝；负责人同意提供管理员终端不等于当前进程已提升。
- N08-09：本轮平台边界和生命周期 A1/A2 已通过；同负载mixed输入/CPU/呈现已测，完整60Hz档案 A3 保留未完成，历史失败按原范围保留。
- N08-02：完整性能档案、若干呈现/GPU/驱动长尾归因未完成；稳定60Hz为NOT_QUALIFIED。
- N08-03：两宿主三预设60分钟及资源增长完整资格未完成。
- N09：能力矩阵、可复现候选和完整交付结论仍未完成。发布授权独立。

原122.267635ms、Tick3305等过载/存档失败、TYLMIN输入失败、失焦中断、内存数值失败和忽略的原记录仍保留；当前健康样本不能追溯关闭其他候选的问题。旧逐轮详细记录见[归档说明](RESET-RECORD.md)，不再提供施工顺序。

## 新框架起点

N10-01 运行会话纵切已验收；新增源码为 `crates/engine-runtime/src/session/`。运行身份、输入准入、外部结果与检查点邮箱规则已从 NativePlayer 移出，相关旧字段/循环已删除。当前合同见[运行会话所有权](contracts/N10-01-RUNNING-SESSION.md)。[本次验收](../../artifacts/engine-product/N10/session-ownership-20261024/acceptance.json)：79 项相关 Rust 通过、3 项原忽略；独立 Player 4 项提交/一致性检查、1 项普通窗口检查与普通 Studio 6 项入口/生命周期检查通过。新源码与构建绑定在该报告，原基线 JSON 继续记录重建起点。N10-02 输入/可见交互、N10-03 控制/权威系统和 N10-04 版本化输出迁移亦已验收，N10-05 增量视觉准备亦已验收，N10-06 音频/资源/存储服务亦已验收，N10-07 普通入口收敛亦已验收，N10-08 执行模型与定向优化亦已验收，当前入口为 N08-09。原33项任务中25项DONE及99条验收的状态原样保留，表示原证据范围；新框架受影响功能必须重新验证。2026-10-23 文档重建本身没有改变运行代码；2026-10-24 从 N10-01 开始实际重构，未据此关闭新的产品性能资格。


## N10-02 输入与可见交互纵切（2026-10-24）

[验收记录](../../artifacts/engine-product/N10/interaction-20261024/acceptance.json)：168 个不同 Rust 用例通过、170 次成功执行，1 项原工程夹具忽略保留；普通 Player 和 Studio 各 7 项实际输入/生命周期检查及 4 项架构检查通过。GameHost 的 9 个输入字段与旧输入规则已迁出，UI1/UI2 共用交互状态所有者；GameSession 复核当前目标并返回取消回执。两端同一工程得到 Activations 4 / Held 0，可见版本由真实呈现确认。既有失败、预检零匹配和中途改源的无效报告均保留，不计入本次通过。

当前验收涵盖键盘、鼠标按钮与 UI 键盘动作，相关滚轮算法由定向 UI 测试覆盖。设备断开是取消边界的合成验证，未做物理拔插；未新增输入延迟、稳定60Hz或人工听音资格。

## N10-03 控制规则与权威计算纵切（2026-10-24）

[验收记录](../../artifacts/engine-product/N10/control-20261024/acceptance.json)：321 个不同 Rust 用例通过（runtime 264、Player 57），2 项原显式工程夹具忽略保留；普通 Player 4 项、Studio 7 项、CLI 3 项和架构 4 项通过。原运行库 262 项均保留并通过。新增故障测试首次漏开状态事务导致夹具失败，补齐后定向复验通过；其余断言与生产代码不变，报告记录了精确源码哈希等价。

NativeExecution 的 VM/规则与四类后端共 8 个字段、脚本遍历、重复阶段编排和驱动命令清理已移交实际所有者并清退旧实现。普通双端均使用当前 SDK 中立工程，以软件键盘输入推进物理和导航，HUD 显示权威结果；40 Tick 前后组件、可用检查点字段、版本及渲染快照等价，不冒充完整求解器检查点。Studio 首次附加断言错误地要求运行中关闭时最后一个准备帧已呈现；改为暂停后捕获，保留原等式断言与原生命周期套件，生产代码未修改。失败报告保留。

未重新测量输入延迟，稳定60Hz仍 NOT_QUALIFIED；人工听音、设备和既有性能失败未关闭。执行模型留到 N10-08。

## N10-04 版本化提交与类型化输出纵切（2026-10-24）

[验收记录](../../artifacts/engine-product/N10/output-20261024/acceptance.json)：104 个不同相关 Rust 用例通过、2 项原显式夹具忽略保留；迁移前 59 项通过与原忽略保持。普通 Player 4 项、Studio 7 项、CLI 3 项和架构 4 项通过。Publisher 接管输出流状态，可靠 Tick 结果与可合并视觉分开，旧身份字段、DTO 定义与盖章逻辑已删除。运行库、交互/UI 库及 Cargo 依赖未改变。

新增真实故障用例证明：相机转换失败时世界已提交 Tick 1，旧派发器却报告 Tick 0 并取消已生效输入。修复后保留 Tick 1、输入 applied 与结构化输出失败，拒绝继续推进；原始失败报告保留。增量链接故障发生在零用例阶段，本轮以命令级关闭增量编译完成重建，项目构建配置未改。

双端仍以同一安装工程验证软件键盘输入推动 8 Tick 物理结果并到达可见 UI；CLI 40 Tick 前后结果等价。关闭/重启/准备中取消/项目关闭经过普通路径，源与产物绑定见报告。未新增输入延迟、稳定60Hz、人工听音或完整求解器检查点资格。

## N10-05 增量视觉准备纵切（2026-10-24）

[验收](../../artifacts/engine-product/N10/visual-20261024/acceptance.json)：173 个不同相关 Rust 用例通过、2 项原显式夹具忽略保留；原 57 个基线通过全部覆盖。32 角色的延后捕获、精确快照/姿态、资源版本和世界释放通过；普通 Player 11 项、Studio 7 项、CLI 3 项与架构 4 项通过。焦点测试和诊断中的旧读取口已迁到交互所有者，原断言保留并新增报告断言。

[画面和工作/成本对照](../../artifacts/engine-product/N10/visual-20261024/visual-comparison.json)包含 2D、3D、mixed 在 Tick 12/24 的 6 组前后逐像素相同图像，且检查 HUD 外确有游戏像素与跨 Tick 变化。首次 2D 对象走出镜头的场景不计通过，已保留并用镜头内运动重新验证。准备输入与布局工作相同；实际 UI 绘制次数随独立显示消费变化，报告保留差额而不强制相等。混合场景 24 Tick 的完整后台准备累计约 277.51→278.04ms，基本持平；此短测不证明加速、输入延迟或稳定60Hz。

普通构建和定向测试分别绑定源码。原 117 个仅行尾变化已撤回并逐文件验证正规化字节相同；通过后的唯一行为调整是 UI2 诊断焦点读取，已定向回归、重建并重验普通双端。未新增运行库、SDK/传输版本、线程或全量世界副本。

## N10-06 支撑服务纵切（2026-10-24）

[验收](../../artifacts/engine-product/N10/services-20261024/acceptance.json)：183 个不同相关 Rust 用例通过；11 个原显式忽略中7个 GPU 用例已限定运行通过，其余4个仍保留。普通 Player 2组、Studio 7组、实际音频端点/回录12项、架构4项通过。共享资源取消、损坏、容量和实际 GPU 代际重建有原断言；SDK 保存使用物理格式4、同槽两次写入、读档、坏档结果和可见 UI 均在两端验证。

旧普通二进制可复现单步读档已成功却返回超时，当前修复已通过双端旅程。初始夹具权限拒绝、零匹配过滤和音频报告缺少源码元数据的包装失败均保留；音频12项实际检查已通过，最终独立哈希审核补齐报告，不重复跑设备。人工试听仍为负责人明确暂缓；本次不新增物理输入延迟、稳定60Hz或驱动内存资格。

## N10-07 普通入口收敛（2026-10-24）

[验收](../../artifacts/engine-product/N10/composition-20261024/acceptance.json)：551个不同Rust用例通过，118个原显式忽略保持；普通Player2组及裸入口1项、Studio7组、双端实际音频各五阶段及TS/Cargo四项通过。原测试函数全部保留，旧空快照夹具修复并增加缺失快照明确失败断言。

各120次软件输入到组合像素：Player P95 77.43ms，Studio 79.06ms，原100ms预算均通过；完整呈现CPU墙钟P95分别26.76/26.78ms，16.7ms预算仍失败。 GPU主渲染P95为4.48/4.25ms；完整分段见[测量](../../artifacts/engine-product/N10/composition-20261024/measurements.json)。这是短时、带观察器的软件输入测量，稳定60Hz仍未获资格。

初次双端GPU读回截止失败已保留并修复诊断收尾顺序，最终捕获数据完整。全局项目卫生检查仍被既有collect-room-3d安装SDK声明漂移阻断；相关入口清退断言及实际依赖检查通过，不在本任务迁移旧工程。人工听音仍按负责人决定待验收。

## N10-08 执行模型与实测优化（2026-10-24）

[N10-08 验收报告](../../artifacts/engine-product/N10/execution-20261024/acceptance.json)覆盖 A1–A3 的限定实施范围。固定 1198 对象/32 角色/128 输出、720p/96DPI；普通双端各120次输入。原二进制同轮对照和最终构建均绑定源码/资源/工具，不减载、不放宽预算。

| 指标 | 同轮原 Player | 最终 Player | 最终 Studio |
| --- | ---: | ---: | ---: |
| 输入到组合像素 P95(ms) | 78.278 | 54.945 | 66.715 |
| 完整呈现 CPU 墙钟 P95(ms) | 26.387 | 13.756 | 14.242 |
| 命令结束 P95(ms) | 9.120 | 1.302 | 1.129 |
| 展示准备 P95(ms) | 11.075 | 9.748 | 9.851 |
| GPU 主 pass P95(ms) | 4.558 | 3.898 | 2.403 |
| 模拟平均 Hz | 59.985 | 59.987 | 59.985 |
| 呈现平均 Hz | 42.226 | 60.002 | 60.014 |
| 呈现间隔 P95(ms) | 27.289 | 18.713 | 18.782 |
| 窗口输入回调 P95(ms) | 0.064 | 0.054 | 0.061 |

完整呈现 CPU 墙钟包含渲染侧本地等待，不等于纯CPU指令时间；GPU仅主pass，队列、驱动、合成器和扫描仍有未拆分部分。Player共361次呈现、350个不同Tick，重复11次；Studio共365次呈现、338个不同Tick，重复27次。60次present不等于60个新状态，短窗口不替代 N08/N09 的长时与设备资格。原始账本在请求关闭时保留STEP_FAILED，未冒充全账本无失败；成功提交测量窗口与终结数据分开记录。

隔离细分确认展开/复制和命令重放为主要成本：快照展开P95 5.05ms，其中复制3.60ms；重复两次最终容量遍历各约0.9ms。wgpu延迟重放/校验包含HAL调用，`vkEndCommandBuffer`本身P95仅0.006ms；当前线程记账有量化偏差，未把所有重放时间称作纯Rust或纯驱动。隔离探针退出/GPU截止失败保留，仅采用运行中CPU窗口。最终普通双端GPU采样、输入因果和退休另行通过。

保留模拟、准备、渲染、音频的既有独立所有者与有界服务，不增加线程。准备完成的最终核算直接用于发布，原重复全帧遍历已删除；中间姿态预留、深度/节点/字节限制、版本和失败检查不变。普通dev的wgpu/core/hal优化至3，保留符号、debug断言、特性与验证；生产未引入修改版wgpu。完整JSON展开/复制仍是后续准备成本，不能称为已消除。

真实退出复验揭示已提交后取消的两层误分类：窗口未识别嵌套拒绝、控制状态将正常取消报告为新故障。统一输出原因判定，窗口复核提交前沿；仅已请求取消可正常终止，保留原提交回执和已应用输入，既有/其他故障不清除。Studio代码未改，普通工具栏退出必须真正回到停止。

96个相关Rust用例通过，原混合展示/姿态夹具显式运行，1项需要独立导出GPU工程的原忽略未运行。双端真实音频端点验证播放/暂停/恢复/关闭，同槽保存、坏档结果、暂停单步恢复、重启停止、准备中取消、窗口和项目关闭均验收；仅`--package`的独立Player也执行120次可见输入和正常关闭。人工听音仍待验收。失败、零匹配过滤、编译错误和修复前结果均保留，不计作通过。

## N08-09 平台边界与重复呈现（2026-10-24）

见[当前合同](contracts/N08-09-PLATFORM-CADENCE.md)及[源码绑定证据](../../artifacts/engine-product/N08/platform-cadence-20261024/acceptance.json)。实际UI版本与场景就绪合并，UI上下文立即交付，平台通知直达渲染，旧根模块及窗口绕行已删除。

| 指标 | 同轮原Player | 当前Player | 同轮原Studio | 当前Studio |
| --- | ---: | ---: | ---: | ---: |
| 输入P95（ms） | 66.520 | 54.755 | 64.891 | 54.302 |
| 完整呈现CPU墙钟P95（ms） | 13.904 | 14.659 | 13.991 | 14.238 |
| 呈现间隔P95（ms） | 18.545 | 18.904 | 18.471 | 19.090 |
| 展示排队P95（ms） | 15.611 | 2.518 | 14.344 | 2.640 |
| 平均新画面/秒（有重复时此项为全部present） | 60.004 | 59.992 | 60.002 | 59.992 |
| 重复Tick / 呈现数 | 24 / 366 | 0 / 351 | 0 / 388 | 0 / 357 |

平均值与短窗不构成稳定60Hz资格；完整档案、持续运行和原设备暂缓仍未关闭。

## N08-09 A3 分段优化基线（2026-10-24）

[本轮验收](../../artifacts/engine-product/N08/frame-stages-20261024/acceptance.json)。

| P95（ms） | 对照 Player | 优化 Player | 对照 Studio | 优化 Studio |
| --- | ---: | ---: | ---: | ---: |
| 输入到合成画面 | 54.631 | 49.142 | 54.749 | 53.474 |
| 完整呈现 CPU 墙钟 | 14.256 | 12.174 | 14.265 | 12.747 |
| 命令准备 | 2.967 | 1.502 | 2.770 | 1.506 |
| 资源准备 | 2.662 | 2.232 | 2.568 | 2.299 |
| 呈现间隔 | 18.662 | 18.728 | 18.755 | 18.985 |

同一mixed夹具与普通双端入口，均先720Tick预热再采120次软件输入。38项定向验证通过；原失败、未测设备和完整资格保留。详见[合同](contracts/N08-09-PLATFORM-CADENCE.md)。

## N08-09 A3 唤醒与就绪前轮基线（2026-10-24）

[当前验收](../../artifacts/engine-product/N08/wake-readiness-20261024/acceptance.json)。

| P95（ms） | 同轮对照 Player | 当前 Player | 同轮对照 Studio | 当前 Studio |
| --- | ---: | ---: | ---: | ---: |
| 定时等待返回超期 | 1.288 | 0.634 | 1.395 | 0.543 |
| 条件全部就绪至开帧 | 1.179 | 0.587 | 1.330 | 0.538 |
| 软件输入至合成像素 | 54.360 | 48.655 | 54.431 | 48.522 |
| 完整呈现CPU墙钟 | 12.621 | 12.302 | 12.644 | 12.541 |
| 呈现间隔 | 18.481 | 18.552 | 18.686 | 18.460 |

当前输入P95为48.65/48.52ms，完整呈现CPU P95为12.30/12.54ms，呈现间隔P95为18.55/18.46ms（Player/Studio）。定时超期双端改善，呈现间隔P95未双端一致改善；稳定60Hz仍未达标。准备排队很短，准备执行约10ms及权威提交间隔变化仍决定视觉到达时机。详见[合同](contracts/N08-09-PLATFORM-CADENCE.md)。

## N08-09 A3 前轮基线：视觉准备与提交（2026-10-24）

[来源](../../artifacts/engine-product/N08/prepare-cadence-20261024/acceptance.json)。

| P95（ms） | 对照 Player | 当前 Player | 对照 Studio | 当前 Studio |
| --- | ---: | ---: | ---: | ---: |
| 模拟到期至准入 | 1.086 | 0.601 | 1.242 | 0.546 |
| 模拟提交间隔 | 17.722 | 17.481 | 17.806 | 17.271 |
| 视觉准备执行 | 9.668 | 9.326 | 9.859 | 9.441 |
| 版本索引构建 | 0.905 | 0.670 | 0.991 | 0.707 |
| 软件输入至组合像素 | 54.612 | 48.859 | 54.369 | 48.904 |
| 完整呈现CPU墙钟 | 12.688 | 12.702 | 12.428 | 12.490 |
| 呈现间隔 | 18.535 | 18.366 | 18.419 | 18.340 |

当前输入P95为48.86/48.90ms，完整呈现CPU P95为12.70/12.49ms，呈现间隔P95为18.37/18.34ms（Player/Studio）。完整drawable JSON复制、动态对象转换和姿态仍占准备主体；模拟执行时长变化仍会改变提交间隔。下一步应收敛不可变视觉数据的消费者所有权以减少全帧复制，并继续拆分runtimeExecution长尾；保留可靠UI版本栅栏、输入和失败边界。不能将定时改善、平均60Hz或局部P95通过当成稳定60Hz。

本轮为同负载mixed短窗：1198对象、32角色、128输出、1280×720、96DPI，720Tick预热后每端120次软件按键。不是物理输入到光子或完整持续档案；CPU墙钟包含等待，GPU主pass不包括完整上传、计算、驱动、合成器和扫描。嵌套跨度不能累加P95。人工听音、第二设备及管理员堆采样仍按原暂缓。

当前窗口输入回调P95为0.058/0.057ms；呈现最大间隔仍为22.839/18.883ms（Player/Studio），Player长尾由17.841ms启动间隔加4.999ms帧执行时长增长构成。输入端到端差值受相位影响，不能全部归为本轮亚毫秒级阶段改进，详见[当前合同](contracts/N08-09-PLATFORM-CADENCE.md)。

## N08-09 A3 前轮基线：共享drawable与动态转换（2026-10-24）

[来源](../../artifacts/engine-product/N08/shared-drawables-20261024/acceptance.json)。

| P95（ms） | 同轮对照 Player | 当前 Player | 同轮对照 Studio | 当前 Studio |
| --- | ---: | ---: | ---: | ---: |
| 视觉准备执行 | 9.470 | 5.691 | 9.862 | 5.580 |
| 动态对象转换（含复用检查/更新） | 2.708 | 2.356 | 2.656 | 2.362 |
| drawable全量复制→共享行装配 | 2.893 | 0.285 | 3.098 | 0.251 |
| 旧快照退休 | 1.640 | 0.434 | 1.956 | 0.373 |
| 软件输入至组合像素 | 55.040 | 48.700 | 49.188 | 49.228 |
| 完整呈现CPU墙钟 | 12.432 | 11.874 | 12.670 | 11.671 |
| 模拟提交间隔 | 17.501 | 17.494 | 17.337 | 17.317 |
| 呈现间隔 | 18.355 | 18.683 | 18.418 | 18.525 |

当前输入P95为48.70/49.23ms，完整呈现CPU墙钟P95为11.87/11.67ms，呈现间隔P95为18.68/18.53ms（Player/Studio）。准备P95由9.47/9.86降至5.69/5.58ms，动态转换由2.71/2.66降至2.36/2.36ms。呈现P95未改善，稳定60Hz仍未达标；输入差值受相位影响，不能全部归于准备优化。

当前窗口输入回调P95为0.057/0.064ms，302/302与322/322个不同Tick呈现，短窗无重复Tick、最大提交帧龄0；GPU主pass P95为0.820/2.369ms。合成消息探针全生命周期P95为0.327/0.348ms，最大17.969/54.404ms分别位于预热前Tick643/42附近，原始长尾保留，不能以输入回调很短宣称所有事件始终低延迟。

同一mixed负载1198对象、32角色、128输出，1280×720/96DPI，720Tick预热后每端120次软件按键。指标是带相同测点的普通入口短窗，不是物理输入到光子或完整持续档案；CPU墙钟含等待，GPU主pass不覆盖上传/计算、驱动、合成器与扫描。嵌套分段不可累加P95。人工听音、第二设备、管理员堆采样及完整既定档案保持未完成。

## N08-09 A3 前轮基线：模拟与渲染子阶段（2026-10-24）

[来源](../../artifacts/engine-product/N08/deep-stages-20261024/acceptance.json)。

| P95（ms） | 同轮对照 Player | 当前 Player | 同轮对照 Studio | 当前 Studio |
| --- | ---: | ---: | ---: | ---: |
| 提交投影 | 0.313 | 0.283 | 0.303 | 0.260 |
| 实例候选验证 | 0.461 | 0.353 | 0.454 | 0.374 |
| 实例比较与上传 | 0.677 | 0.642 | 0.679 | 0.690 |
| 阴影绘制收集 | 0.604 | 0.537 | 0.613 | 0.556 |
| 主视图绘制收集 | 0.522 | 0.432 | 0.539 | 0.468 |
| 软件输入到组合像素 | 48.906 | 49.236 | 49.649 | 48.883 |
| 完整呈现CPU墙钟 | 11.558 | 11.472 | 11.542 | 11.193 |
| 模拟提交间隔 | 17.331 | 17.336 | 17.262 | 17.452 |
| 呈现间隔 | 18.561 | 18.401 | 18.518 | 18.337 |

当前软件输入P95为49.24/48.88ms，完整呈现CPU墙钟P95为11.47/11.19ms，呈现间隔P95为18.40/18.34ms（Player/Studio）。呈现间隔仍超过16.7ms，完整稳定60Hz资格未完成。输入差值受模拟、显示和采样相位影响，不能全部归因于本轮去重。

当前物理命令应用/角色移动/求解器P95分别为0.004/3.310/0.379ms（Player），0.004/3.216/0.383ms（Studio）。动画控制器、动作和写回，以及提交变换和投影各自报告，不将整个物理阶段归于求解器。

同一mixed负载1198对象、32角色、128输出，1280×720/96DPI，720Tick预热后各120次软件按键。对照与当前使用相同父阶段及周期采样；当前额外拆开两个模拟子阶段，不将其当作完全相同子段A/B。墙钟跨度含等待，线程周期数受频率/调度影响，不能换算为精确等待毫秒；嵌套分段及异步姿态完成跨度不可累加。GPU主pass不覆盖完整上传/计算、驱动、合成器和扫描。人工听音、第二设备、管理员堆采样及完整持续档案保留原暂缓。

## N08-09 A3 当前基线：角色查询与渲染需求（2026-10-24）

[来源](../../artifacts/engine-product/N08/character-demand-20261024/acceptance.json)。

| P95（ms） | 对照 Player | 当前 Player | 对照 Studio | 当前 Studio |
| --- | ---: | ---: | ---: | ---: |
| 角色形状投射 | 2.474 | 2.568 | 2.466 | 2.469 |
| 角色地面查询 | 0.350 | 0.368 | 0.333 | 0.333 |
| 角色运动修正 | 0.049 | 0.050 | 0.048 | 0.050 |
| 角色位置写回 | 0.132 | 0.155 | 0.123 | 0.126 |
| 渲染需求解析 | 2.989 | 2.806 | 3.144 | 2.458 |
| 控制器需求 | 0.391 | 0.415 | 0.357 | 0.393 |
| 控制器推进 | 1.278 | 1.191 | 1.206 | 1.198 |
| 控制器输出安装 | 0.242 | 0.215 | 0.214 | 0.197 |
| 完整呈现CPU墙钟 | 12.013 | 11.732 | 12.120 | 11.091 |
| 软件输入到组合像素 | 52.796 | 55.011 | 53.827 | 49.267 |
| 模拟提交间隔 | 17.483 | 17.474 | 17.312 | 17.355 |
| 呈现间隔 | 18.609 | 18.667 | 18.494 | 18.483 |

当前软件输入P95为55.01/49.27ms、完整呈现CPU墙钟P95为11.73/11.09ms、呈现间隔P95为18.67/18.48ms（Player/Studio），输入回调P95为0.07/0.06ms。短窗呈现间隔仍未稳定在16.7ms内，A3完整持续60Hz资格未完成。

同轮对照两端形状投射P95为2.474/2.466ms，地面查询0.350/0.333ms，运动修正0.049/0.048ms，位置写回0.132/0.123ms。Player最慢投射Tick1018为3.073ms，墙钟/线程周期分别为中位的2.19/2.20倍，查询次数89对中位70；主要是执行工作增长。位置写回Tick905为0.259ms，墙钟2.53倍、周期1.18倍，提示另有非执行时间增长，不能称为精确驱动等待。渲染需求解析原P95为2.989/3.144ms；其静态缓存命中仍复制完整绘制数据，是本轮实际清退的重复工作。控制器Held与必要新姿态上传/编码仍分开测量，不把必要GPU更新当作重复提交。当前Player解析最长Tick952为3.924ms，墙钟/周期均约1.86/1.87倍，属于工作增长；控制器提交Tick745为0.321ms，墙钟2.34倍但周期0.99倍，提示非执行等待。Studio控制器编码结束Tick1019为0.575ms，墙钟1.65倍、周期1.08倍，仍不能区分具体驱动调用或OS抢占。 当前Player最长呈现23.143ms（Tick960）=开帧间隔18.510ms+本帧到present增长4.633ms；视觉/UI分别晚于期限3.818/4.350ms，就绪到开帧仅0.0044ms，不能归为窗口线程同步阻塞。本帧新增必要姿态GPU更新，控制器、需求和资源准备分别增长1.543/1.214/1.208ms。Studio最长19.180ms=开帧16.890ms+执行增长2.290ms，视觉/UI已提前就绪，开帧晚0.510ms。两端前帧都有选择但无GPU上传/编码，是Held，后帧是必要更新。当前Player输入P95比对照高2.22ms，Studio低4.56ms；只能确认局部去重成本下降，不能宣称输入延迟在双端一致改善。

普通对照及当前均为同一1198对象/32角色/128输出负载，1280×720、96DPI，720Tick预热后120次按键，采用相同新增分段观测。额外完整快照GPU诊断仅禁用1024个无关静态绘制，保留组件写入、32角色/128控制器输出，并使用当前game-project/10及native-player/15正常编译；它只验证GPU结果和生命周期，不替代完整普通性能负载。线程周期不换算成精确等待毫秒；嵌套跨度不能累加，聚合样本没有连续因果位置。GPU主pass不覆盖完整上传/计算、驱动、合成器和扫描；人工听音、第二设备、管理员堆采样及完整持续资格沿用原暂缓。

## N08-09 A3 提交与就绪当前基线（2026-10-24）

[本轮源码绑定验收](../../artifacts/engine-product/N08/submit-readiness-20261024/acceptance.json)。普通dev路径优化既有物理适配器/Rapier3D/Parry3D，保留调试断言及enhanced-determinism；视觉准备清退整行复制后覆盖旧动态字段，只复制保留字段并构造当前变换/动画，原Part版本、字节预算及失败处理不变。无新线程、依赖或呈现模式。

131项不同相关Rust用例、4项实际依赖、8项实际GPU生命周期及12项普通入口场景通过；普通双端长窗有效采样52.57/52.79秒，详细分段与低开销长窗分组报告。 当前长窗软件输入P95为48.69/49.42ms，完整呈现CPU墙钟P95为10.64/10.65ms，提交间隔P95为17.39/17.35ms，呈现间隔P95为18.65/18.58ms（Player/Studio）。稳定60Hz及完整产品资格仍未通过，A3保持开放。

## N08-09 A3 当前基线：呈现分段与帧内收集对照（2026-10-25）

[源码绑定报告](../../artifacts/engine-product/N08/presentation-boundaries-20261025/REPORT.md)。

| 详细同负载，Tick721–3600，每端2880帧 | Player 前→后 | Studio 前→后 |
|---|---:|---:|
| 启动到呈现P95 ms | 10.0441→9.6840 | 10.2321→9.7273 |
| 完整CPU帧P95 ms | 10.5119→10.1617 | 10.7419→10.2019 |
| 呈现间隔P95 ms | 18.2728→18.2631 | 18.3005→18.1140 |
| 呈现间隔最大 ms | 20.9759→23.3884 | 20.2904→22.3349 |
| GPU主通道P95 ms | 2.3071→1.6517 | 2.2149→3.8932 |

| 修改后90秒，去前720 Tick，4680个Tick | Player | Studio |
|---|---:|---:|
| Tick P95 ms | 5.3175 | 5.5135 |
| 呈现间隔P95 ms | 18.2637 | 18.1592 |
| 呈现间隔最大 ms | 20.2699 | 25.6376 |
| 平均呈现Hz | 59.9983 | 59.9870 |
| 软件输入P95 ms | 48.3733 | 49.3417 |
| 正常关闭 ms | 1202.2220 | 1216.0475 |
| 前3600有效样本完整CPU帧P95 ms | 9.2754 | 9.2857 |


A3完整稳定60Hz资格保持NOT_RUN，roadmap不提升。

分开跟踪新出现的渲染启动迟到/窗口唤醒长尾与渲染CPU墙钟波动：Player Tick1699迟启动8.8852ms，Studio Tick1696则在需求、资源和命令阶段增长。继续减少姿态更新轮次的重复工作，需同轮OS证据才能区分抢占、中断、锁和实际执行；不得直接归为计算或外部噪声。

本轮GPU时间戳仅覆盖同帧主render pass，不含阴影、姿态compute、上传、GPU排队、DWM或物理扫描显示；surface acquire/present为CPU调用边界，不能当物理输入到光子。保留版本、失败及设备处理，不把诊断绑核并入普通路径。

完整预设/长期/设备60Hz资格仍开放；历史效率核17–28ms Tick尚未复现归因，原始失败/INVALID账本/忽略及人工听音、管理员堆、第二设备暂缓均保留。

前轮完整OS与观察器修复见[原报告](../../artifacts/engine-product/N08/full-scheduling-20261025/REPORT.md)。

补充长窗异常：Studio最大25.6376ms间隔对应Tick1974→1975，处于Tick1965–1977连续慢帧簇。Tick1972/1976渲染执行墙钟18.5637/19.7996ms，GPU主通道仅1.5043/0.8991ms；Tick1975 GPU主通道0.8970ms、完整CPU帧11.5635ms。主通道GPU执行不是这些慢帧的主要增长项，但无同轮OS证据不能区分CPU阶段内抢占、驱动或实际计算。下一轮优先覆盖这类连续异常的渲染线程完整分段与OS调度，避免只跟踪模拟线程。

账本限制：详细基线Player关闭时STEP_FAILED、Studio关闭时WORKER_REPLY_FAILED（deliveryBudget.failed=true），长窗Player关闭时STEP_FAILED，共3份原始INVALID账本保留。对应宿主均已取消/结束、host.failed=false且所有owner正常回收；这只通过输入和退休检查，不能称整份交付账本成功。性能分析只取更早且完成的指定Tick范围。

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


2026-10-30 场景氛围与预算续项：普通原生资源载荷384→512MiB，经用户授权；6项Rust与双端60秒回放通过，保留首轮GPU预算退出。预算服务最低配置验收，当前RTX3060 6GiB不代表最低配置已通过；自动分档未实现。连发P95 47.33/45.47ms、首兵约0.24秒仍未改善，G07与稳定60Hz保持开放。证据 artifacts/battle-atmosphere-20261030/acceptance.json。


2026-10-30 G08：炮击命中后形成可占领物理弹坑，清退八处固定掩体与旧固定目的地/探头状态。48人八小队按版本申请阵地，实际到达后部署机枪；普通回放22次突击均记录实际掩护，空地停射/导航失败为0。枪手阵亡停止，副手移动到原枪位接替，两人失能后枪架留置且停止机枪；堡体遮挡衰减爆炸，Ctrl压低身位且停止开火。长期隐蔽的重复瞄准死等已修复，1800Tick内9次继续突击、6次突破，无伪造压制。通用导航补齐内部孔洞轮廓连接，烘焙指纹/3→/4，32项导航回归通过。双端各60秒22条回放、暂停恢复、重开与正常关闭回收通过。连发呈现P95 37.70/41.90ms，首兵窗口最大235.23/222.49ms，稳定60Hz保持开放。 证据 artifacts/crater-beachhead-20261030/acceptance.json；物理容量96/持久弹坑12，GPU预算512MiB不变，最低配置未资格化。


2026-10-30 地形续项：版本化地表实际下陷，画面/碰撞/导航同步；48人登陆、24人抵达、8次突击、0导航失败。普通Player/Studio各30秒短程22条输入、暂停恢复、重开和资源回收通过。原60秒长回放双端仍过载，后续输入/重开未执行；同机重测改地形前旧版也过载。短程不替代长程验收，不宣称没有性能回归。首次地形阶段120.01→40.76ms（含导航格距0.4→0.5m），导航仍整片重建。事件批处理保留同Tick顺序/容量/失败，1394个原有组件回放值一致，但未消除持续负载过载。G07/稳定60Hz未通过，首兵约0.25秒停顿、听感、最低配置及地形存档仍开放。见 artifacts/terrain-impact-20261030/verification.json 和 REPORT.md。


2026-10-30 持续战斗过载归因：已完成普通Player原60秒单实例22输入诊断，第2000Tick过载，成本记录无遗漏。最后30Tick整步17.50ms，控制8.06ms中固定更新5.35、模块1.03、SDK绑定0.62、事件0.37ms；提交2.88ms。随着士兵运动，展示捕获170.52→258.33对象/Tick，1.80→2.83ms，变换提交0.83→1.22ms；同输入无头记录约78次变换写入级联251个矩阵更新。下一步区分仅矩阵变化与静态展示输入、细分回调内读写/校验，不放宽过载门限。接受22/应用13，晚到输入与重开未执行；正常关闭后各域回收归零。没有实施性能修复，不提升G07/稳定60Hz资格。详见 artifacts/overload-20261030/verification.json。

2026-10-30 展示捕获复用：已将移动对象的不可变组件载荷与矩阵分离，捕获端使用有界弱引用索引，准备端在既有预算内共享载荷；清退无条件深复制和重复计费遍历，保留失效、版本、容量及失败处理。16项定向检查通过，1项原显式mixed夹具忽略。按实际开局相对Tick对齐，258.33对象/Tick的展示捕获2.83→1.55ms（约-45%），Step16.63→15.19ms；普通Player/Studio各60秒轻量回放均22/22输入应用，无过载，暂停/恢复/重开及回收通过。但诊断回放仍在2025Tick过载，连发呈现中位31–33ms、P95 56.56/57.04ms，首名士兵235–242ms停顿保留。下一步细分固定更新回调内部SDK读写/校验与规则计算；不放宽过载门限，不提升稳定60Hz资格。候选已重新打开供试玩。详见 artifacts/display-capture-20261030/verification.json。


## 2026-10-31 渲染命令与动画提交优化

V11-P1已完成共享深度命令复用和帧内有界动画提交，清退逐视图重复编码与逐对象立即提交。普通双端22条回放输入、暂停恢复/重开、音频排空和正常回收通过；精确边界覆盖不对齐的提前回读，保留版本、预算、设备和失败处理。最终Player两轮呈现间隔P95为65.13/56.25ms，旧版两轮60.74/65.96ms，整帧收益仍有波动；提交端保留长帧中位数复测8.54→4.81ms。首兵约0.23秒冷停顿仍在，N08-09 A3/G07/稳定60Hz及完整FPG资格不提升。见[实现、范围与后续](WORLD-VISIBILITY-PERFORMANCE.md)及[全部轮次](../../artifacts/world-visibility-perf-20261031/REPORT.md)。


2026-10-31 C01-A3：设备场景缓存不可变蒙皮输入，动态输出逐帧校验/清空；GPU预算与失败/场景退休完整保留。2D精灵输出池脱离无关场景槽，粒子参数删除二次解析。16项定向检查和普通双端回放通过，同镜头图片一致；Player连发P50/P95由37.51/58.72降到28.63/49.54ms，Studio28.15/52.67ms。首兵仍109–115ms；诊断292.33ms异常定位到首次机枪资源打开/元数据等待，未解决。C01/G07/N08-09与稳定60Hz不提升，见[报告](../../artifacts/g07-work-cost-20261031/REPORT.md)及[合同](contracts/C01-PREPARATION-WORK.md)。


## C01-A4 当前结果（2026-10-31）

按[动态准备与就绪合同](contracts/C01-FRAME-DEPENDENCIES.md)共享帧内姿态和骨骼矩阵，合并普通GPU蒙皮与顶点打包，并按对象隔离资源就绪等待；完整需求、预算、版本和失败处理保留，角色部件原子等待。15项定向检查通过、1项原显式夹具未运行，同镜头GPU图片逐字节一致。普通旧/新Player、新Studio及候选诊断四轮各60秒通过48项检查，每轮22个动作按序接受和应用，暂停/恢复/重启/回收通过。新增功能为普通路径默认行为。

Player连发P50/P95由17.71/29.78变为17.55/27.66ms；新Studio为17.66/26.56ms。按实际首兵冷准备事件校准的对应时段最大帧间隔为76.41→22.96ms，Studio 25.10ms。首次开火决策至呈现提交为66.56→31.11ms，Studio 32.09ms；均非物理输入到光子延迟。

诊断首兵冷作业仍54.85ms，结果消费另12.15ms，其间已有场景连续提交4个不同Tick的画面；没有把加载延迟消除或演员首个可见像素作为已证明结论。尾帧样本动态动画14.09ms（合并编码5.36ms），实例准备3.46ms，嵌套阶段不能相加。连发仍未稳定60Hz，C01/G07/N08-09性能资格不提升。旧脚本6–7秒“首兵窗口”对当前场景过早，已保留原值并校准；一次额外鼠标输入样本和一次不兼容诊断参数拒绝均保留，前者补测、后者改用现有时间线，未放宽生产校验。见[本轮证据](../../artifacts/g07-frame-dependencies-20261031/verification.json)及[实测报告](../../artifacts/g07-frame-dependencies-20261031/REPORT.md)。

## C01-A5 当前结果（2026-10-31）

按[蒙皮与实例合同](contracts/C01-SKIN-INSTANCE-WORK.md)删除无消费者的中间输出，缓存绑定布局，按实际新增GPU数据计算原64部件/64MiB命令批次；变化实例集中上传，单项直接写入和未变化零上传保留。对应旧估算与逐项多次上传已清退，版本、预算、完整预校验、在用输出寿命和失败处理保持，无游戏专用分支。8项定向检查通过、0失败/0忽略，同镜头实际GPU图片逐字节一致。

同轮旧/新Player、新Studio及旧/新诊断五轮各60秒通过60项检查，每轮22个动作按序应用，暂停/重启/音频排空/资源与进程回收通过。普通Player连发P50/P95由23.36/38.99降到19.95/33.55ms，新Studio19.54/32.02ms；首兵对应时段最大26.82→30.23ms，Studio28.52ms，首兵未证明稳定改善。首次开火软件决策至提交29.54/36.77ms，非物理输入到光子；暂停转场仍约93/110ms，不能声称全部输入改善。

75/76个保留尾帧动态动画20.39→14.09ms，实例4.73→3.19ms（含新增批量上传1.33ms）；动画提交约2.12→1次/保留帧，支持保留本轮实现。GPU API墙钟不等于GPU等待；CPU账户粗粒度、依赖等待细节截断保留，绑定组计时实际包含计算通道录制。首兵冷作业仍65.29ms，消费0.40ms，其间已有场景提交4帧。

C01-A5实现VERIFIED、性能NOT_QUALIFIED；C01/G07/N08-09与稳定60Hz资格不提升。下一步继续帧级调色板准备和已验证绑定复用、冷资源与输入转场等待。旧版长时间留置菜单出现无诊断过载，独立保留，有限回放不覆盖长期稳定性。见[本轮证据](../../artifacts/g07-skin-instance-20261031/verification.json)及[报告](../../artifacts/g07-skin-instance-20261031/REPORT.md)。


## C01-A6 基线补充（2026-10-31）

普通蒙皮矩阵集中上传及GPU寿命检查已落实，旧逐姿态缓冲创建清退。候选SHA256为`feac806518581c39fb4a95624b4c699b745f31f0b0cc21ef3bfd17a1a3904cc0`。六项定向检查和五轮普通双端回放通过，原失败保留；实现验证不等于稳定60Hz或长期可靠性。当前结果见[能力收敛记录](ENGINE-CAPABILITY-CONSOLIDATION.md#c01-a6-当前结果2026-10-31)及[本轮证据](../../artifacts/g07-palette-batch-20261031/verification.json)。


## C01-A7 基线补充（2026-10-31）

普通播放状态、骨架层级与演员修订重复准备已清退；候选SHA256为`45169ec93b9e52dacd34ac8ece27cabbbc2fff6cbf4ee3a6800ea47ff373fc77`。17项定向用例及七轮普通双端回放通过，保留2项原夹具未运行及历史失败；实现验证不等于稳定60Hz、物理输入延迟或长期可靠性。见[本轮证据](../../artifacts/g07-pose-binding-20261031/verification.json)和[报告](../../artifacts/g07-pose-binding-20261031/REPORT.md)。


## C01-A8 基线补充（2026-10-31）

绘制需求、实例查询与通道API重复工作已按限定普通路径验证；候选SHA256为`55aea1bd10944a02000ea7f2ebbfd15ee00b9f3a2fb6d1bcade601620b8c12c9`。17项定向用例通过，1项原夹具未运行；八轮回放七轮完整通过，一次Studio诊断过载仍未解决。普通连发最大49.808/57.571ms，稳定60Hz、长期可靠性及全部动作低延迟均不升级。见[证据](../../artifacts/g07-draw-instance-20261031/verification.json)、[报告](../../artifacts/g07-draw-instance-20261031/REPORT.md)和[原始失败分析](../../artifacts/g07-draw-instance-20261031/overload-analysis.json)。

## C01-A10 局部导航派生与连发长尾

2026-10-31 C01-A10：局部过滤与compact复用进入普通路径，46项套件及新增64修订对照用例通过，同镜头GPU图片逐字节一致。局部分段4.420→1.880ms，但完整导航分段中位18.853→18.754ms近乎不变；普通轰炸呈现P95 Player32.194→27.640、Studio31.396→28.307ms，连发P95仍32.7–33.0ms。首兵最大值及部分输入时延未改善；6轮回放输入/生命周期/回收通过不等于稳定60Hz或全面低延迟达标。下一步按已测长尾收敛动画输出预算重复扫描及剩余全图导航成本。见[报告](../../artifacts/g07-navigation-render-20261031/REPORT.md)。


### C01-A11 动画输出增量计账（2026-10-31）

单实例、相同48人配置与22项输入，每轮60秒；分段诊断和普通性能分开。普通呈现间隔：

| 入口/版本 | 连发P50 ms | 连发P95 / 最大 ms | 首兵窗口最大 ms | 输入接受→应用最大 ms |
| --- | ---: | ---: | ---: | ---: |
| before-player | 18.568 | 27.102 / 35.727 | 26.290 | 31.313 |
| candidate-player | 18.507 | 26.613 / 33.272 | 27.475 | 24.495 |
| before-studio | 18.883 | 31.301 / 42.608 | 27.407 | 32.484 |
| candidate-studio | 21.048 | 30.375 / 38.564 | 30.264 | 24.472 |

首兵窗口及Studio连发中位未改善，不能宣称全面提速或稳定60Hz。候选首次开火决策→呈现提交32.789/25.626ms；暂停88.953/76.214ms，重开68.943/89.188ms。GPU颜色跨度P95为6.686/7.387ms，未覆盖全GPU管线；不是输入到光子测量。

全部7轮按序应用22项输入，暂停/恢复/重开/退出、渲染退休及队列/租约排空通过；6项主实现检查通过，最终GPU同镜头逐字节一致。旧版菜单试玩过载仍未归因，人耳听音、长期稳定和外部GPU驱动内存回收未由短测验收。[完整测量与限制](../../artifacts/g07-animation-accounting-20261031/REPORT.md)；相关源文件与二进制映射见同目录source-manifests.json。


2026-11-01 G10-F03-4A：岩石/锯木棚标准接入，14个岩石组替换28个旧部件，两处锯木设施复用新资源并清退旧运行条目。普通Player75秒、Studio300秒西部往返及新进程恢复/实景检查通过；输入50/50、62/62，p99 19.149/19.936ms。分区进入10/退出6次、释放9个网格，最终4/16分区、8/36成员驻留。两处独立512MiB限制导致的真实失败已保留；统一GPU载荷与离线纹理产物总量分别调至768MiB，单资源、精确计账、版本、损坏和失败检查保留，贴图不降质。稳定60Hz/最低配置未资格化；ZIP验证仍有独立512MiB展开上限，发布包未验收。木桥暂缓，完整F03-4及G10不完成。详见[接入报告](../../artifacts/frontier-infrastructure-models-20261101/INTEGRATION-REPORT.md)。

## Server／Platform能力补齐（2026-11-12，待实施）

本次基线只增补规划：原源码、57项任务、171条条件及失败/证据已冻结；新增23项任务和69条条件均未执行。现有跨平台依赖不等于跨平台产品证据。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。
