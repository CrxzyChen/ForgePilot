# 运行框架实现规格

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

## N14 双轨实施约束

制作01–07与[运行08–10](contracts/N14-RUNTIME-GAMEPLAY.md)分开施工与验收。运行顺序08场景状态交接→09行为实例→10游戏暂停/输入；默认总顺序01→02→08→09→10→03→04→05→06→07。08依赖既有N12底座，不等待完整人物02；03/06最终集成依赖三项运行任务，04/05依赖10，07汇合其余九项。N14-01/02已按显式授权完成有界验收，08/09/10已完成各自三桌面有界合同，制作03已完成有界集成，当前转入04。

每个切片先冻结源身份、原断言/失败/忽略，再接通显式版本与普通消费者，验证目标Player/Studio并清退实际被替换分支。已有普通版本不自动升级；旧requestScene、Behavior/1/getState、调试暂停/单步、OS恢复及失败范围保持。不得用新的泛化Manager、第二World、每对象VM或逐Tick序列化代替现有owner。制作入口准备可独立进行，最终集成依赖不能省略。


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

日期：2026-10-24。状态：N10-01–08 职责纵切、支撑服务、普通入口与执行模型已验收；下述完整端口仍是分步建设规格。名称是内部概念，不代表已发布SDK或线程。目录、目标库边界和现有对象清退见[代码组织方案](ENGINE-CODE-ORGANIZATION.md)；新增依赖先冻结再实施。任务见[机器计划](ENGINE-PLAN.json)，验证见[验收规格](ENGINE-VALIDATION.md)。

## 2026-11-11 目标边界修订（分步实施）

[ADR 0035](../architecture/0035-layered-engine-composition-servers-platform.md)与[迁移清单](ENGINE-CODE-ORGANIZATION.md)细化本文目标端口；现有 N10/C 实现说明仍按原源码名称保留。N11-01 已完成基线冻结，N11-02 已完成 M16/M17/M19/M20 平台提取、普通双端验证和旧实现清退，范围及失败见[平台施工与验收记录](contracts/N11-02-PLATFORM-EXTRACTION.md)。N11-03 已按[本步合同](contracts/N11-03-SIMULATION-SYSTEMS.md)完成真实模拟 Servers / Runtime Systems 迁移、旧路径清退、原测试对照、跨构建回放与普通双端验证。N11-04 已按[资源生命周期合同](contracts/N11-04-CPU-RESOURCE-LIFETIMES.md)完成 Resources 实现、CPU/GPU owner 分离、旧路径清退和普通双端验收，N11-05 已完成完整 Rendering owner、Presentation 服务操作及普通双端验收，N11-06 已完成 Text/CPU 字形与 UI/Rendering 边界迁移和普通双端验收，N11-07 已完成 Audio/PCM/混音与 Platform 原生流分离和普通双端验收，N11-10 Storage 已按显式请求提前完成限定迁移验收，N11-08 WorldRuntime/Scene/Behavior 已完成限定迁移验收，N11-09/11 已完成 Presentation 与共享 Application 的限定迁移，N11-12 总审计及 N11-13/14/15 遗留修复已完成限定验收；当前完整 Rust 和领域门禁通过，原失败记录保留，性能资格仍独立。

- 当前运行权威已迁为 runtime::execution::WorldRuntime；N11-11 已提取的应用 GameSession 只拥有生命周期/替换票据和控制端口。ExecutionOwner 单独组合运行与投影，旧 NativePlayer 已删除。
- Scene Composition 通过 Runtime 的安全点实例化/卸载，SceneInstance 成员表属于 World；Behavior 与 Systems 共用阶段许可，不生成第二世界或第二 VM 调度。
- 模拟 Server 接受领域数据，World Systems 才知道 ECS/语义对象绑定。导航衔接物理、动态姿态写回、权威动画时钟均由 Runtime 明确排序。
- Presentation 拥有提交读模型、View/投影绑定和派生 UI，RenderingServer 拥有裁剪/LOD/通道/RenderScene。音频投影在 Presentation；播放/混音在 AudioServer；TextServer 负责字体/排版/CPU 字形。
- platform/api 定义中立设备契约，drivers 实现；Server API 仍属领域。Rendering 私有 gpu_wgpu 可直接用 wgpu，设备能力/代际/真实完成经平台提供。不能因为出现 wgpu 就把算法归平台。
- CPU 内容版本/租约、会话代际、GPU device generation 分别管理。Storage 管自有容器载荷/作业；Runtime 捕获玩法状态，Presentation 捕获可选显示历史，应用组合并协调候选安装。Storage 不导入 visual 内部。
- 同所有者直接调用、类型化批量借用；只在真实跨所有者处有界交接。新增边界不能引入逐 Tick JSON、全场景副本、重复解码或无条件等待。

下文“已落地/当前实现”段及历史章节是现状证据，不表示新边界已实现。逐模块的迁移位置、拆分和清退以 M01–M21 为准；原断言/预算/失败语义不因新名称改变。

## 1. 模块端口

| 模块 | 主要操作 | 状态与限制 |
| --- | --- | --- |
| InputSystem | route_event / take_batch / cancel_source | 设备状态与动作流；不写world |
| UiInteraction | hit_test / dispatch / install_visible_view | 焦点/捕获/本地反馈；命中所用视图版本明确 |
| WorldRuntime | advance / capture / prepare_restore / install | 唯一运行态与提交边界；不执行设备或文件I/O |
| RuleExecutor | run_phase | 受权限、作用域和预算约束；持久玩法状态纳管 |
| SimulationSystems | 各阶段的运动、物理、导航、权威动画接口 | 系统状态与可恢复范围显式；不依赖视觉质量 |
| Presentation | apply_commit / bind / prepare_view / activate | 已提交投影、View 和派生 UI；无实时 world 引用 |
| RenderingServer | apply_instances / prepare / render / retire | RenderScene、裁剪/通道和 GPU 资源策略；设备由中立端口提供 |
| AudioSystem | apply_events / update_scene / retire_epoch | 可靠播放事件及设备连续输出，不等待视觉准备 |
| ResourceService / StorageService | request / cancel / release / complete | 自有数据、内容版本、实际结果；无实时VM/world |
| 应用 GameSession | start / pause / step / replace / close | 生命周期与端口组合，不成为每Tick数据中转中心 |
| PlatformBackends | 输入、窗口、图形、音频、文件端口 | 平台约束与实际设备使用；不包含玩法 |

接口可以用本地调用和受控借用实现。只有真正跨隔离边界的契约需要序列化；不把逻辑模块拆分变成逐Tick内部命令/回执。

## 2. 输入协议

```text
ActionInput { session, source_id, sequence, action_id, phase, value }
phase = started | changed | ended | cancelled
StepInput { next_tick, fixed_dt, ordered_inputs, admitted_external_results }
```

持续动作维护当前值，瞬时动作保留边沿；同周期按下后释放不能只保留最终false。合并模拟量必须保持边沿、上下文与顺序。失焦、设备断开、绑定/上下文替换产生明确取消；可靠释放保留容量，无法保障时终结输入流并在声明边界重置逻辑输入，不能悄悄丢弃。

每条输入有接受、应用或拒绝/取消终结；接受不等于应用。UI携带稳定动作/目标ID及所见视图身份，运行时复核当前可用性。采集时间用于诊断，不能变成无头玩法的墙钟依赖。键鼠是基础范围；向量输入类型存在不代表手柄或触摸设备已交付。

## 3. 权威推进与阶段可见性

默认逻辑流程：输入/外部结果准入 → 更新逻辑输入 → 控制规则/AI/物理前脚本 → 运动意图与权威动画 → 需要本步完成的导航/物理 → 结果事件与物理后规则 → 校验/配额 → 提交。

```text
SystemSpec { phase, reads, writes, before, after, failure_policy }
```

逻辑依赖计划在系统定义变化时构建，检查循环、权限和冲突，不每Tick重复排序。阶段内写后读、结构变更安全点和事件送达阶段必须冻结。物理后新增的力默认下一步参与求解；如允许同一步再次求解，必须另设阶段、可见性与迭代上限。导航等外部计算结果只能在显式准入点应用，结果到达快慢不得隐式改变同一输入回放的规则。

规则执行通过受控GameContext访问状态，不能获得VM/world/物理/渲染句柄；宿主通过runtime端口调用。公开语义改变必须升级相关内容/SDK契约、模板与准入，禁止旧版本静默回退。

执行失败只有在所有受影响状态均具备真实恢复保证时才允许恢复。组件回滚不代表求解器、VM隐藏状态或外部I/O回滚；不能保证一致性时进入失败会话。控制请求和诊断请求不伪装为普通玩法输入。

## 4. 提交与输出端口

```text
CommitId { session, epoch, revision, tick }
ResourceKey { semantic_id, content_version }
OutputIdentity { commit, view_version?, resource_versions, device_generation? }
```

epoch在世界替换/恢复等改变运行身份时推进；revision是代际内提交版本，tick是逻辑周期。具体字段编码、容量和兼容版本在相应任务实施前冻结，不凭文档新增公共协议。

| 类型化出口 | 数据 | 交付语义 |
| --- | --- | --- |
| VisualChanges | 创建/删除、变换、材质、动画控制、相机 | 按基线版本应用，不能任意跳增量 |
| UiModelChanges | 文本、列表、数值、可用性 | 保持模型版本，准备后安装可用视图 |
| AudioEvents | 播放、停止、暂停、一次性声音 | 顺序、事件ID、去重与明确终结 |
| AudioSceneChanges | 声源、监听者、总线参数 | 仅按冻结规则合并，不越过关联事件 |
| StorageRequests | 保存/读取请求、捕获来源 | 实际I/O完成后，结果再次准入 |

提交记录同时绑定世界变更与必要事件；在边界检查有界配额。不同消费者推进自己的游标，不能因为视觉未准备好而人为阻塞独立音频；必要背压仍保留。输出准备失败发生在世界提交之后，不能声称回滚了已提交世界或已播放声音。

独立输入捕获后不得引用后续可变世界。小字段复制、大资源只读共享、必要时使用不可变分块；别名与生命周期必须能证明。可靠事件不可被最新值覆盖；完整视觉结果可合并，丢弃必须退休资源租约并记账。

## 5. 视觉与交互

VisualChanges → Presentation 投影与 View → RenderingServer::RenderScene / Text / Animation → PreparedView → 图形设备提交。

Presentation 的投影模型只维护提交到输出服务的绑定；RenderScene 是 RenderingServer 的常驻绘制状态，两者不能重复维护同一套实例/材质缓存。ViewState拥有视口/显示缩放等上下文。PreparedView绑定输入、视图和资源版本；准备中结果与活动结果分开，新结果完整可用后激活。必需资源未就绪采用明确的旧结果/占位/等待策略，不能混用不兼容代际。

变换改变使相关变换、包围体和可见性失效；材质改变只更新对应绑定；姿态依赖角色状态、采样时间和骨架版本；文本改变使受影响文本测量/布局失效；视口改变使相关视图结果失效。层级传播和资源依赖需正确闭包，不用深比较每帧遍历整个世界。增量结果必须与完整重算等价。

视觉骨骼采样与权威根运动/命中计算明确划界；共享可复用结果，不能重复推进同一角色时钟。UI交互与UI布局/绘制分开，命中使用已显示版本；未来准备版本不提前成为命中依据。本地悬停/滚动可以直接更新视图，玩法动作仍进入控制。

C11-A4实装：AnimationDraw内部准入结果只读共享，消费者不再重复解析同一绑定；控制器标记为内部状态。DeviceResources持资源需求元数据，按成员/版本精确失效；姿态、相机、实例和异步分配保护仍按自身依赖推进。错误未通过前不确认需求缓存，恢复及设备退休清退旧状态。

C11-A6当前实现：`visual::Projection`拥有场景、版本、控制器、捕获姿态、准备结果与画面载荷；`ui::projection::Projection`拥有UI源租约、绑定、行状态与可靠更新；`audio::projection::AudioProjection`拥有声源绑定、播放投影与终结失败。各域先从同一提交提取失效，`output::ReadModel`仅消费一次权威增量，再按只读状态准备。宿主只保留会话组合、推进顺序和替换；姿态经显式捕获端口交回视觉，域不借用实时world/VM。`ProjectionPorts`是临时分离借用，不是新增状态层或逐Tick交接。

UI可见命中仍归interaction，布局/绘制使用原通用UI与图形实现；派生UI模型不归visual。预算、版本、取消和候选完整准备后安装保持；已提交投影失败终结共享读模型及相应域，不声称回滚求解器或外部I/O。旧UI/upload实现文件与NativePlayer投影转发已删除，见[C11-A6合同](contracts/C11-A6-PROJECTION-OWNERSHIP.md)。

C11-A7当前快照契约：完整与已完成共享快照在同一提交、观察细节和驻留历史下全部字段及字节相等。Scene统一输出驻留成员、顺序、灯光、资源目录与精确streaming报告，无分区也保留零值字段；resources不冒称GPU驻留，streaming不表示物理/导航可用性。旧捕获自有报告与Parts，不向live Scene补字段。

prepared模式显式refresh由已有Scene的准备owner按可靠顺序完成，保留滞回与entered/left，删除最后驻留成员累计left；新会话才从冷驻留开始。缺少owner不得静默切回立即模式，须在权威Tick前拒绝。deferred输入不是完成快照；完成后重新按全部字段计费，保留版本、取消、失败及退休。三处输出分叉与模拟侧冷观察重建已清退，见[C11-A7合同](contracts/C11-A7-SNAPSHOT-STREAMING.md)。

## 6. 音频、资源与存储

音频：可靠事件及场景参数 → 播放实例/空间处理 → 混音 → 设备。实例ID、事件序号、去重和epoch退休必须明确。音画同步使用共同时间信息和声明策略，不要求每Tick所有设备原子完成。

资源：已声明 → 加载中 → CPU就绪 → 目标设备就绪 → 使用中 → 退休；失败/取消有终结结果。内容版本与设备代际分开，共享CPU数据不等于共享设备对象。逻辑释放后，等真实使用与租约结束再销毁；容量、取消、损坏和迟到结果按版本拒绝。

存储：在运行边界捕获自有检查点 → 编码/写入 → 实际结果 → 会话准入回执。读取/换场景先准备完整候选，再校验来源/版本并安装；后台不能持实时VM/world。保持同槽顺序、原子写入与坏档拒绝。恢复保证按各后端声明，不夸大组件恢复。

C11-A4实装：GPU动画冷管线归设备Slot，既有单槽执行器分九步创建，普通帧只请求/消费；Pending时读取与上传继续，完整角色才发布。Device身份、代号和epoch共同校验；错误粘滞、取消保留实际占位。恢复取消未完成任务并复用同设备Ready，完整退休释放；显式离屏排空同一builder。步骤数量有界不等于驱动调用毫秒有界。

## 7. 会话与失败

创建 → 加载 → 就绪 → 运行/暂停；替换有准备、校验、边界安装和旧代际退休。任意活动状态可进入关闭中，只有实际资源和设备工作退休后才能已关闭。不可恢复错误进入失败；失败仍应能执行受控关闭。

暂停、单步、恢复、替换、取消、关闭采用单独操作ID、来源身份与状态机。取消请求、已准入、已安装、实际退休是不同完成点。超时不能伪报已释放；旧回调和旧输出不能复活终态。可恢复设备错误与世界执行失败分别处理。

C11-A5 当前实现（运行验收另记）：`player::session_source` 拥有不可变源、场景目录/索引及恢复定义准入，存储候选直接消费；实时 `GameSession` 和候选的最终安装仍由原运行所有者执行。同源复用保留不可伪造的源身份，外部输入仍完整准入；后台不取得实时 VM/world。

`session_replacement::Replacement` 独占窗口安装阶段、票据、单槽延后投影及失败会话恢复意图。票据绑定递增序号、`CommitIdentity` 和来源请求；请求来源先非消费式校验，真正安装时才消费。渲染完成再次验证票据、提交与请求，再确认绘制和替换 UI。删除原独立 pending/ready 标志与重入式持久化安装；窗口和各输出所有者执行自己的平台操作，不新增线程或逐 Tick 回执。

取消前已提交的合法替换必须按序排空，不能恢复 Tick、输入重采样或新的展示上下文。等待渲染时先消费已有替换结果，再判断模拟终结回执是否排空；渲染生产者退出后再次排空有限队列，随后 join。视觉通道的 `close` 仅封闭展示消费，保留已提交帧所需基线；模拟与准备所有者均 join 后由 `NativePlayerDispatch::close` 最终 `retire`，释放通道持有的视觉载荷并保留身份/统计。可靠帧自身的租约继续独立存活，退休后发布/安装不得复活载荷；任一 join 失败仍保留原错误。替换失败或退休同时释放延后投影，不能把输出部分安装解释为求解器或外部 I/O 回滚。

Studio 命令返回明确的 `none/runtime/files/authoring` 刷新范围及相应领域结果。命令注册器仅为 `authoring` 结果生成一次完整新鲜快照，Electron 桥接复用已有结果；Workbench 只更新收到的范围，未收到的字段不表示清空。只读预览参数校验、写入完整准入、历史/外部修改检查与跨项目迟到拒绝保留，不建立长期全项目快照缓存。上述内部边界见 [C11-A5 合同](contracts/C11-A5-SESSION-COMMAND-OWNERSHIP.md)，不扩展历史验收或性能资格。

## 8. 落地与后置执行模型

先在同一运行库实现可跑纵切，复用底层能力但重建责任接口。适配器有清退条件；普通入口一次使用一条完整主线，不以新门面转调全部旧编排作为完成，也不保留自动回退掩盖错误。

运行、交互、视觉、音频、资源、存储的可变状态分别归本域；应用 GameSession 负责跨所有者生命周期，Player 只负责产品入口、平台装配和外部控制。构造领域服务时传入明确配置/端口，不传整个GameHost；不能仅把NativePlayer拆成多个impl或将其原封不动包进GameSession。领域内可按阶段受控借用，跨域不借实时world/VM。

模块调用顺序和执行位置可先保持。原 N10-08 执行拓扑保持；N11-12 才依据实测必等依赖、成本、队列深度、帧龄和输入因果决定是否调整任务/线程/调度；可以保留当前执行方案，但必须有比较证据。每Tick同步完成设备输出、无界并行和无限积压都不是默认设计。

## N10-01 已落地边界（2026-10-24）

`ai-game-runtime::session::GameSession` 已接管 NativePlayer 的输入声明/准入、执行器、会话身份、待消费外部结果、提交消费、保存捕获和恢复取消规则。普通 Player 与 Studio 原生预览均经此会话推进，旧字段和处理循环已删除；结果见[验收记录](../../artifacts/engine-product/N10/session-ownership-20261024/acceptance.json)。

此首个纵切保留的 Player 动作包已在 N10-02 收敛输入端口和所有权，传输仍遵守既有 JSON 合同。该N10-01历史时点NativePlayer仍拥有展示/音频投影及宿主编排，`native_session`承担进程传输适配；本步验收不代表后续完整端口交付。当前投影所有权已在C11-A6归还visual、ui和audio，见第5节；原历史证据范围不扩展。执行位置、调度和性能资格未改变。


## N10-02 输入与可见交互边界（已验收）

`DeviceAction` 是当前键鼠/UI 子集的内部输入端口，携带语义 action、标量值和可选 UI 目标。交互域合并同动作的物理来源，保留真实按下/释放顺序；UI 激活成组准入，不留下悬挂按下状态。已有逻辑输入 DTO 继续承载声明中的其他值形状，不据此证明摇杆/触摸驱动已实现。取消由来源状态和有界释放栅栏处理，已进入模拟的输入由提交/取消回执终结。

可见 `View` 带所有者与单调版本，命中几何来自实际呈现的 UI 捕获；待绘制、丢弃和合并掉的布局不会提前获得点击权限。滚轮按可见节点选择目标，布局计算使用保留的文档。GameSession 再检查会话、动作绑定、目标及祖先的当前状态；过期操作作为输入取消回执返回，其余有效动作仍可提交。复用原顺序号拒绝重复提交，不把诊断时间引入游戏时间。

此状态不改变固定 Tick、展示或窗口的调度策略，不表示稳定60Hz。实际范围见 [N10-02 合同](contracts/N10-02-INPUT-INTERACTION.md)，结果见[验收记录](../../artifacts/engine-product/N10/interaction-20261024/acceptance.json)。普通路径验证键盘、鼠标按钮、UI 键盘激活及失焦；滚轮算法由相关 UI 用例覆盖。设备移除使用同一取消入口，断开语义经过合成验证，不声明完成物理拔插测试。


## N10-03 控制与权威系统边界（已验收）

当前普通路径为 `GameSession → NativeExecution` 事务协调 → `RuleExecutor` / `SimulationSystems` → 世界与规则状态提交。RuleExecutor 拥有 VM、规则声明和调用成本，事件回调与固定更新仍共享一次 guest Tick 的模块实例；每个回调的组件写集合、对象命名空间和过期上下文校验由原 world 授权执行。

Plan 在冷启动编译输入、控制、音频控制、权威动画、导航、物理、校验、提交八个阶段。控制内部依次执行上一 Tick 事件与固定更新，保持现有 SDK2 时序。声明记录访问类别、依赖和唯一阶段；执行时消费不可伪造的内部阶段许可，系统借用世界/状态完成自己的计算。具体组件权限仍由受控 world 检查，不把访问类别误称为任意脚本的新增读权限声明。

SimulationSystems 拥有后端命令和运行状态：动画根运动与导航产生物理意图，物理阶段统一求解并回写；权威动画不依赖视觉采样/LOD。音频阶段只提交玩法音频状态，设备输出另行消费。失败时终结当前执行，组件/规则回滚与完整物理检查点保证明确分开；回滚自身失败也不能恢复推进。实际冻结范围见 [N10-03 合同](contracts/N10-03-CONTROL-SYSTEMS.md)。

[本轮证据](../../artifacts/engine-product/N10/control-20261024/acceptance.json)绑定普通双端当前二进制、运行库源码、原用例与清退差异；同一安装工程的 40 Tick 迁移前后结果等价，输入驱动的 8 Tick 物理结果到达可见 UI。提交身份与输出的后续迁移见下节，不扩大线程/调度或性能资格。

## N10-04 提交与输出边界（已验收）

`player::output::Publisher` 持有输出流的当前 CommitIdentity、视觉基线和失败终态；GameSession 持有权威提交。会话操作成功后只推进一次输出身份，再绑定捕获并有界准入。Tick 帧不再重复携带 tick 或可选 session；消费者直接取同一身份。投影刷新不增加提交序号，控制回执不推进 Tick，替换增加代际。

`CommittedFrame` 的 `ReliableOutput` 包含输入拒绝、UI 模型增量、存储请求和已提交外部结果，按连续结果消费；它不进入可合并的视觉邮箱。视觉域只合并完整且验证过的 Visual，资源共享和增量基线校验保持。`AudioCommit` 由原独立有界通道先于视觉准备消费，空包仍推进游标，播放/停止事件不跨序合并。存储请求可能在完成前携同一稳定 ID 重复出现，实际操作由存储所有者去重，不解释为每 Tick 新事件。

输出域仅接收自有 DTO 和版本事实，不接收 NativePlayer、world 或 VM。UI/视觉/音频算法与设备状态仍由原领域所有者持有，存储 I/O 完成仍需重新准入。提交后转换或准入失败保留已生效世界与输入的真实结果，同时终结输出流；提交前失败维持原恢复边界。合同见 [N10-04](contracts/N10-04-COMMIT-OUTPUT.md)，[证据](../../artifacts/engine-product/N10/output-20261024/acceptance.json)覆盖实际双端。视觉投影和输出服务进一步收敛分别属于 N10-05/06，本步未新增序列化、世界副本或调度层。

## N10-05 视觉场景、姿态与 UI 准备（已验收）

`output::ReadModel` 只接收已提交增量，持有原有派生组件/元数据/变换。`visual::Projection` 持视觉状态；`Scene` 唯一实现对象转换、相机验证和 LOD 失效。普通捕获与同步观察使用相同的 apply/finish，后台 `prepare::Owner` 持移交后的 Scene。只捕获脏对象，内容资源目录以不可变 Arc 共享；未变几何片段保持原引用。这里没有再造世界或每 Tick 全量复制。

`Version`/`CommitIdentity` 是来源事实，`Job` 是拥有数据的准备输入；现有 Packet/ControllerFrame/Visual 是带来源、资源与序号的准备结果。准备和激活保持原验证边界；相机/LOD、可见性和动画绑定都在视觉域内。姿态只采样已捕获输入，不推进游戏时钟；Immediate、CapturedPose、Prepared 是单次调用方式，替代原可变模式标志，不引入新调度。

基础动画 binding1.9 的展示降频同时考虑距离和已准入的播放倍率：在既有 1／2／4 帧档位中，选择不超过原距离档位时间跨度的最大档位（档位 × max(1, 倍率) ≤ 原距离档位，最低为 1）。高速播放不能再因相机距离叠加两次欠采样；不反转动作、不改权威动画时间，不为个别游戏识别车轮。状态／资源版本变化仍立即失效，同一实例的材质部件共享决策，失败呈现不提交缓存。控制器提交姿态保留原单位 Tick 策略；此项不是任意动画频率分析或运动模糊。具体修正及验证范围见[记录](../../artifacts/frontier-wheel-roll-20261103/REPORT.md)。

`visual::ui::Preparation<L>` 拥有文档布局、增量 patch、视口/DPI、派生节点缓存和准备版本。`interaction::ui::Model` 只拥有焦点/捕获/按键、语义动作以及已显示 View。新布局完成不安装命中；焦点 reveal 的请求也需等对应版本实际呈现。窗口输入只组合两端操作，UI1/UI2 共享准备逻辑；底层独立 UI 算法保留原 standalone 行为。

`visual::render` 持绘制组织，`platform::renderer` 持实际 GPU 资源与执行。渲染 State 用自有 Start 和整体 Output 构造，结束返回 Retired；它不接收或扩展 GameHost。`host/render.rs` 是窗口组合和回执消费；运行期间 GPU 状态只在渲染所有者，宿主保留不可变输入租约/待提交内容，结束后收取退休状态用于诊断。它们是当前 Player 内真实状态模块，尚未宣称新领域库全部完成。

[冻结合同](contracts/N10-05-VISUAL-PREPARATION.md)与[验收](../../artifacts/engine-product/N10/visual-20261024/acceptance.json)记录版本、失败、容量及真实退休。音频/资源/存储进一步归位仍属 N10-06；线程与调度选择仍属 N10-08。

## N10-06 支撑服务落地（2026-10-24）

音频域 `Session` 持有声音交付身份、失败和设备所有者，接收生命周期意图和已提交音频 DTO；设备通道保持可靠事件顺序。WASAPI/Rodio 位于 platform。关闭失败保留实际所有者供观察与重试，实际退休后才释放。

资源通用有界任务/取消归 resources；视觉解释归 visual/resources，GPU 分配/上传/预算归 platform/resources。原混合服务源被删除；CPU 内容版本与设备代际仍独立。未改变任务数量或调度方式。

Storage 持有容器编码、完整性/pack/预算、实际 I/O 回执和有界顺序作业，Platform Files 执行文件操作。Runtime persistence 持自有检查点 DTO/编码/语义解码，session/persistence 保留会话捕获和结果准入。Host persistence 持来源/显示附件组合、离线候选准备、安装和可靠交付；后台只携自有数据，活 World/VM 在会话所有者创建。N11-10 依据现有接口提前实施，N11-11 才将 Host 组合提取到公共 Application；见 Storage 合同。

普通 SDK 读档暴露旧控制接口把单步完成等同于旧 Tick+1：世界已恢复却超时。现以不会被替换重置的成功推进计数确认操作，并等交付清空及替换实际安装。该计数是内部状态，不扩展 SDK/传输协议。[合同](contracts/N10-06-DOMAIN-SERVICES.md)和[验收](../../artifacts/engine-product/N10/services-20261024/acceptance.json)记录真实边界；入口组合与 staging lease 收敛继续属于 N10-07。

## N10-07 普通装配与退休落地（2026-10-24）

按[普通装配合同](contracts/N10-07-ORDINARY-COMPOSITION.md)，启动前/实际退休后 host 持有 `Some(Output)`；RenderOwner 活跃时为 None。输入交接对象只持控制器帧、资源版本租约和失效计数，不再持第二个渲染资源服务。RenderOwner只接收项目身份及已提交快照，不持完整源场景包；缺失快照不允许降级回原场景。

运行世界与权威阶段仍由唯一runtime会话持有；窗口缺失模拟所有者明确失败，不自建同步模拟。恢复/刷新沿用版本屏障及实际安装确认。音频 join 失败也会执行其余域退休，失败保留。诊断在事件循环结束时先捕获自有数据，待GPU回读和资源退休后输出，未放宽原500/1500ms读回期限；最终状态通过已有控制端口读取。

普通双端通过相同原生二进制与SDK合同运行；[本次验收](../../artifacts/engine-product/N10/composition-20261024/acceptance.json)记录实际输入、音画、保存/错误和生命周期，不自动授予稳定60Hz资格。

## N10-08 已落地执行决定（2026-10-24）

见[执行模型合同](contracts/N10-08-EXECUTION-MODEL.md)及[实测/清退](../../artifacts/engine-product/N10/execution-20261024/acceptance.json)。模拟提交只等待权威系统和有界输出准入；准备者顺序应用增量并发布完整状态，下一Tick不等待窗口或GPU。渲染独立消费最新完整状态，可靠音频与存储结果另行按序交付。窗口继续只处理交互、可见UI和生命周期。

测量不支持把准备并入窗口或渲染，也未要求增加线程。现有所有者拓扑保留，删除准备完成后重复容量遍历，优化普通开发构建的图形命令重放。裸字节核算只在同一调用内、帧再次变动之前消费，不建立跨版本可变缓存。旧inline取消判定改为输出原因统一判定与宿主前沿校验；控制状态不再将已请求取消误报为新会话故障，真实故障和原回执不丢失。完整稳定60Hz与产品资格仍由N08/N09判定。

## N08-09 A3 视觉状态所有权与转换复用（2026-10-24）

普通准备包保留不可变Part的有界共享所有权；渲染直接遍历共享drawable，Tick标记只复制小头部。删除普通路径的全drawable JSON展开/深拷贝及Snapshot到Value的隐式解引用。相机/身份显式读header，完整观察显式序列化或observe；只有诊断/无视觉通道的同步消费者展开完整Value，不能把空drawable头部冒充完整快照。附件先全量验证目标，只复制被修改的Part；排序、语义ID、版本索引及字节/节点/深度限制保留。

展示Scene拥有成功转换的输入缓存，最多2048项/2MiB，计入原8MiB准备预算，压力时先退可选缓存。完整输入相等可复用；仅网格输出且静态元数据/组件相等时，移动只更新变换与动画，仿射使用原完整转换共用的有限值校验。相机、灯光、LOD及静态内容变化执行原转换。每次成功更新缓存的最新矩阵，往返运动、动画移除、资源/场景替换和取消均按原版本退休；失败不缓存、不继续失效会话。

模拟观测回调只标记现有阶段，不增加权威时钟、回执或等待，不改变执行次序。准备、渲染、窗口、音频所有者及Cargo依赖保持；[清退与证据](../../artifacts/engine-product/N08/shared-drawables-20261024/retirement.json)绑定实际调用。

## N08-09 A3 实例查询与提交投影去重（2026-10-24）

渲染所有者保留原BTreeMap驻留实例；私有复合借用键与自有键使用相同的对象/资源/部件排序，候选及主视图/阴影查询不再复制语义字符串，只在新建驻留行时持有键。删除普通路径逐查询字符串构建。第一候选的连续完整Row表没有一致收益，已删除其二分查询/插入路径，原测量与二进制单独留存。全批有限值、重复、资源与预算检查仍先于状态修改，GPU值未变仍零上传；私有无ID对象保留原槽位语义，资源/设备释放同时退休缓冲、键、节点和缓存行。

world提交将enabled/types/components三个投影向量在一次有序遍历中生成，删除三次重复记录查询和选择判断；必要的自有Value复制、移除标记、原顺序、投影字节计费及事务失败语义保持。

模拟细分物理命令应用/角色移动/求解器/写回，动画控制器/动作/事件/根运动/写回，以及提交变换/空间索引/日志/投影。渲染细分控制器上传/编码结束/提交、实例准备和阴影/主视图收集。Windows平台库提供可缺省的当前线程周期数，失败返回None，默认关闭；world不读平台时钟，不新增线程、回执或队列。仅启用既有windows-sys的平台API feature，Cargo.lock和依赖边保持，实际4项依赖门禁通过。

[来源与清退](../../artifacts/engine-product/N08/deep-stages-20261024/retirement.json)。

## N08-09 A3 不可变绘制结果与控制器动态发布（2026-10-24）

RenderItem与精确版本解析缓存共享不可变Arc<MeshDraw>，删除每个命中项每帧完整结构/String/Vec复制。缓存保留原Weak<Part>版本准入、2MiB/2048项上限、失败清空及退休；新计费包含Arc堆上结构和控制块。动画结果不进入静态缓存，私有绑定标记及需要修改的独立帧使用copy-on-write，原帧不受污染。渲染器仍是唯一GPU资源所有者。

控制器安装先完整取得并校验所有候选缓冲、身份和包围盒，再修改缓存。匹配冷资源allocation身份的MeshBinding只替换动态几何缓冲、包围盒及排序中心；缺失或资源所有者不同时才复制冷材质。删除逐prepare/publication复制完整材质/纹理数组再替换缓存的旧路径，保持detach、过期、错误版本和失败会话边界。

在已内置Rapier中增加无时钟的嵌套观测回调，区分角色准入、查询准备、运动形状投射、地面广/窄相位查询、接触响应、运动修正、姿态写回和结果发布；原物理算法、迭代、顺序不变。Player持有默认关闭的墙钟/线程周期计时，不给权威状态引入平台依赖。渲染逐对象成本按Tick聚合并标记samples，不能作为连续因果时间线使用；父段计时不被子段重置。

[改动与旧路径清退](../../artifacts/engine-product/N08/character-demand-20261024/retirement.json)。

## N08-09 A3 普通构建与动态字段准备（2026-10-24）

普通dev路径优化既有物理适配器/Rapier3D/Parry3D，保留调试断言及enhanced-determinism；视觉准备清退整行复制后覆盖旧动态字段，只复制保留字段并构造当前变换/动画，原Part版本、字节预算及失败处理不变。无新线程、依赖或呈现模式。

对齐模拟期限/执行/提交、视觉准备、窗口UI快照、上下文排队与渲染消费；分开控制器矩阵/权重上传、计算编码、状态复制及主编码结束。实测迟到含上游执行增长和前一渲染帧尚未结束，UI paint本身不是主要成本。 聚合样本仅代表元素工作量，不能作为连续因果跨度；所有新增墙钟/周期测点默认关闭，不进入权威物理。[本轮源码绑定验收](../../artifacts/engine-product/N08/submit-readiness-20261024/acceptance.json)。

## N08-09 A3 当前实现：帧内共用通道需求（2026-10-25）

[源码绑定报告](../../artifacts/engine-product/N08/presentation-boundaries-20261025/REPORT.md)。

在platform/renderer内将阴影与主通道需求合为一次帧内收集，保留资源与语义实例的借用直至编码；删除两次独立遍历及主通道编码阶段的重复资源查找。本负载每帧实例查询2304→1152，两通道候选/实际提交数量不变。没有跨帧缓存、新线程、绑核或优先级改动，保留各通道可见性、透明/覆盖排序、姿态发布、版本和失败边界。

A3完整稳定60Hz资格保持NOT_RUN，roadmap不提升。

分开跟踪新出现的渲染启动迟到/窗口唤醒长尾与渲染CPU墙钟波动：Player Tick1699迟启动8.8852ms，Studio Tick1696则在需求、资源和命令阶段增长。继续减少姿态更新轮次的重复工作，需同轮OS证据才能区分抢占、中断、锁和实际执行；不得直接归为计算或外部噪声。

本轮GPU时间戳仅覆盖同帧主render pass，不含阴影、姿态compute、上传、GPU排队、DWM或物理扫描显示；surface acquire/present为CPU调用边界，不能当物理输入到光子。保留版本、失败及设备处理，不把诊断绑核并入普通路径。

完整预设/长期/设备60Hz资格仍开放；历史效率核17–28ms Tick尚未复现归因，原始失败/INVALID账本/忽略及人工听音、管理员堆、第二设备暂缓均保留。

前轮完整OS与观察器修复见[原报告](../../artifacts/engine-product/N08/full-scheduling-20261025/REPORT.md)。

## C11-A8：Windows图形后端限定修复（2026-11-08）

wgpu-hal继续拥有swapchain/semaphore/fence；仅按上游#10714限制Windows acquire fence创建于Fifo/FifoRelaxed，保留前次提交复用保护及全部失败/退休路径。third-party/wgpu-hal记录原包及精确补丁；正式依赖包含等价修复并完成验证后清退本地覆盖。宿主仅在既有私有native-host观察文件中记录实际后端、呈现模式和最大帧延迟请求值；请求1不证明实际始终只有1帧在途。不扩展严格renderer DTO，不引入每帧日志或新调度链路。见[冻结契约](contracts/C11-A8-WINDOWS-ACQUIRE-FENCE.md)。

## C11-A9：平台后端准入与原生诊断策略（2026-11-08，PARTIAL）

Graphics拥有私有AIGAME_GRAPHICS_BACKEND冷选择，默认auto不变；新增AIGAME_BACKEND_VALIDATION严格on/off、缺省off，只控制VALIDATION位。window/offscreen统一准入，未知/非UTF-8或GPU_BASED_VALIDATION与off冲突明确拒绝，沿原Result传播；只在冷启动stderr记录descriptor，不扩公共DTO或每帧链路。保留DEBUG、VALIDATION_INDIRECT_CALL、core/Naga/shader检查、预算/版本/取消、device-lost和退休。off减少原生API层诊断，显式on用于重诊断；安全fence、帧延迟请求、shader优化和默认后端未改。已有DX12 CPU采样及同EXE on/off普通对照支持限定采用，五轮各51条件、11项定向检查和3组同镜头exact通过；clock失败、首帧/完整首屏缺口及Vulkan Studio非恢复长帧保留，整体性能未达标。[补充契约](contracts/C11-A9-BACKEND-VALIDATION-POLICY.md) · [当前证据](../../artifacts/backend-validation-policy-20261108/REPORT.md) · [初始对照](../../artifacts/resume-backend-ab-20261108/REPORT.md)。

后续同源诊断不改生产实现：Vulkan恢复定位取图前必要提交复用栅栏，DX12恢复定位帧延迟对象，初期另有ExecuteCommandLists阻塞；Ready等待很短。独立NVML轮显示恢复初期低频读数与GPU elapsed长尾同现，绘制数量/完整静态上传记录未见恢复工作突增，但未证明GPUactive或频率因果。保留必要同步与原策略，不以新CPU转发层或后台保活处理外部完成等待。[范围与失败](../../artifacts/resume-off-tails-20261108/REPORT.md)。

C11-A9驻留所有权补充：RenderOwner持有ResidentDraws的场景及UI尾部，UI只在安装/退休时更新；DrawInput身份绑定不可变集合，不是公开协议句柄。ResourceDemand维护待准入与动态索引，成功完成后移除已就绪静态项；新输入仍按槽位检查，只有同不可变静态Arc且先前已真实准入才跨Tick复用。错误/放弃、根目录、环境及设备失效仍重新准入；预算选择、动态姿态、相机/LOD及资源就绪继续运行。FrameSkinCache在scene restore只discard_frame，按精确模型/顶点/版本和完成管线Weak身份保留静态GPU输入及实际字节计账；terminal retire仍clear，失败/取消及设备边界不放宽。原逐帧UI拼接、已准入静态深比较/加载和读档全清skin缓存的旧路径已清退。

渲染节奏私有参数AIGAME_PRESENTATION_PACING接受monitor或uncapped，默认monitor；只作用RenderOwner，窗口节奏与60Hz模拟不变，背压、隐藏、空闲及无资源需求不忙转。高频诊断容量有界为32768帧/128MiB并保留显式超限；不改变游戏预算。release同负载对照及所有未改善项见[结果](../../artifacts/resident-render-240-20261108/REPORT.md)，稳定240FPS未资格，不把呈现次数等同模拟更新或物理扫描。

## N11-08 已实施的状态组织（验收另记）

46 个原 Runtime 文件迁至 execution/admission/behavior/commit，旧路径删除。World scene 的成员变更与原组件结构队列共享回调安全点，Tick 只记录触及的实例和代际撤销信息；实例化计划一次准备后移入队列，不再次克隆组件。只在显式保存时构造 SceneSnapshot，恢复从不可变来源检查成员并重建派生索引。

新的 Scene/Behavior source 块只在显式 /1 选择时改变执行 revision。SDK 保留 Game SDK2，安装模板增加了实际能力说明；未知版本拒绝，旧项目不获得隐式对象语义。完整范围、实施次序和新旧基线见 N11-08 合同，是否完成由唯一计划的原 A1/A2/A3 决定。

## N11-08 完成范围

N11-08 已完成 M02/M03/M04 的来源绑定迁移验收。唯一运行权威更名为 `execution::WorldRuntime`；准入、阶段计划、Behavior 回调和 Commit 身份分别迁入实际模块，46 个旧文件及旧运行 GameSession 类型已清退，无别名/转发或第二套 World/VM。51 处 Player 消费代码只作机械名称迁移。

World 独占 SceneDefinition/SceneInstance 成员与代际，ObjectGraph 继续独占变换父子和有效 enabled/visible/order；Runtime scene 提供准入及 scoped 操作，Behavior 在原 VM/阶段/预算/权限内调度对象绑定。实例成员、父子关系和业务弱引用各有明确职责；同 ID 重建不会复活旧代引用。新能力通过 `native-scene-composition/1`、`native-object-behavior/1` 显式选择，编译准入、唯一 SDK、发现描述和新项目模板同步，未选择项目的 revision/存档字段保持原样。

原 14,421 条 Rust 断言和 1,027 个受影响测试身份全部保留，新增 34 条断言及 8 个场景/行为测试。受影响回归为 1,008 PASS、3 原 FAIL、24 ignored；完整 Rust 为 1,631 项，原 1,623 项身份和状态一一对应，仍为原 4 个失败。原三项失败断言载荷逐字一致。guard 3/4、composition 0/4、world 1/3；compiler 2/3 保留原 resourceBudget/sceneSource 差异，Guest 0/4 保留施工前已失配的固定 SDK 哈希和 Rust 前置阻塞，均不改判为全绿。补跑 Host 3/4，C4 同样被施工前已缺失的 process-profile.ts 阻塞；Contracts 1/3 保留原 TextEncoder/TextDecoder 类型环境和 capability-descriptor schema 登记问题。新增的两项 SDK 能力枚举单独完成精确哈希与结构演进校验，原演进链完整保留。

两个实施阶段均完成普通 Player/Studio 各 51 项检查；最终各 79.5 秒，跟踪载荷退休为 0。新建项目实际安装共享 SDK/技能引用，并经编译、独立 Studio 进程保存恢复重放、导出 Player 精确检查点对照与实际 GPU smoke 共 11 项纵切检查。实际依赖门禁为 27 包、72 个禁止边反例通过，无 Player 平台旧债。

本步新 Scene 是 CPU 对象实例组合；物理模板同 ID 选择在编译器和 Runtime 均拒绝，继续走原物理生命周期。普通 CPU 实例与物理 World 共存及物理保存恢复已有测试；分区持久化与新 Scene 组合显式拒绝，尚未扩展。Behavior state 仍按声明的 schedule entry 保存，实例状态存入组件；模块局部量仍逐 Tick 重建。未新增线程、逐 Tick JSON 或全 World 副本，实例化只复制一次组件数据。上述是代码及行为边界，不是性能资格；N08-09 和 C11-A1 不改判。下一项为 N11-09 Presentation/View/Interaction，公共 Application GameSession 仍待 N11-11。

职责与实际路径见 [代码组织](ENGINE-CODE-ORGANIZATION.md) M02/M03/M04，版本和验收见 [N11-08 合同](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)。

## N11-09 实际迁移验收（2026-11-12）

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

[合同](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)；[机器验收](../../artifacts/engine-product/N11/views-acceptance-01/acceptance.json)。

## Server／Platform能力补齐（2026-11-12，待实施）

先N12-01能力档案，再系统提供者/窗口输入、Text与图集、领域能力、实际Linux/macOS接入和总纵切。N13按功能需要选择，强制依赖以机器计划为准。N12-01、N12-02已获明确授权并完成限定实施；后续扩展仍按各自授权与验收推进。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。
