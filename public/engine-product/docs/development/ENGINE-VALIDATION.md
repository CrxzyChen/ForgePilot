# 新运行框架验收与测量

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

## N14 运行验收与制作验收分离

[运行08–10合同](contracts/N14-RUNTIME-GAMEPLAY.md)各有A1合同/准入、A2语义/失败/恢复、A3普通路径/兼容/退休三项条件，现各自有界合同均PASS。08检查两场景指定状态、重开/读档和旧代/失败安装；09检查多实例隔离、生命周期顺序/代际、恢复不重复初始化；10检查玩法冻结/控制UI继续、持键释放、显示身份与调试/OS暂停交错。来源、状态快照、事件序、错误码、资源退休和目标证据均可复核。

运行纵切须覆盖Windows/Ubuntu/macOS受支持Player和Studio NativePreview、适用无头；不可用目标明确NOT_RUN。移动/Web保留原子集/拒绝，未接入新版本不得报支持。制作01–07另验完整Electron创作、保存源与离线包，不能以服务测试替代。90任务/270条件原文和失败保持；08/09/10的9条仅在各自源码和有界合同范围PASS；文档检查、功能运行、性能、真实设备及发行资格分别记账。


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

N11-06 历史迁移结果：Text 字体/排版/CPU 字形所有者、UI 度量注入、Rendering 纹理边界与普通双端限定验收通过；原测试和完整门禁失败保留。见[Text 验收合同](contracts/N11-06-TEXT-SERVER.md)，不从迁移 PASS 推导完整性能或设备资格。

## 2026-11-11 分层迁移验收（N11，逐项取证）

[目标架构](ENGINE-MAINLINE-ARCHITECTURE.md)和[21 项迁移清单](ENGINE-CODE-ORGANIZATION.md)由唯一计划的 N11-01–12、36 条验收约束。文档规划不算代码实施，不继承 N10/C 的 PASS；原来源、失败、忽略和设备暂缓保留。

| 验收面 | 必须提交的证据 | 判定限制 |
| --- | --- | --- |
| 所有权/命名/位置 | 当前→目标字段、符号和消费者映射；真实实现路径；可变状态唯一修改边界；旧调用/文件删除 | 仅移动目录、类型改名、转发门面不通过 |
| 依赖/API | 实际 Cargo/TS 和模块导入图；窄 API；禁止方向的拒绝检查 | 文档允许图不自动更新现行 guard；空 crate 不通过 |
| 运行语义 | 同输入/种子/来源的权威组件、事件顺序、图像/PCM 或原声音断言、存档内容；新增 Scene/Behavior/View 纵切 | 原 SDK/坏数据拒绝/失败会话保持；新 API 需版本化完整准入 |
| 生命周期 | 加载/取消/替换/恢复/设备失效/关闭，旧代拒绝、可靠结果与真实在途退休 | 组件恢复不代表求解器；取消请求不代表已释放；自动 PCM 不代表听音 |
| 普通入口 | 涉及行为的真实 Studio、独立 Player 和适用 headless；消费者来源/二进制绑定 | 测试专用入口或纯函数通过不能代表普通路径 |
| 成本 | 冷/暖读取解码上传、分配/复制、各阶段 CPU/GPU、P95/P99/max、输入/队列/退休 | 同硬件/构建/负载/画质/预算；无法归因保留；不隐藏回退或降低负载 |
| 状态登记 | 对应 N11-A 条件、实际通过/失败/忽略/未运行、原证据适用范围 | 只有真实证据才能改 PASS/DONE 或 lib/roadmap.ts |

N11-01 冻结来源、负载、原断言、失败和可比较测量方法。N11-02–11 每步按改动范围证明新 owner/消费者已接管并清退旧实现；N11-12 再检查完整边界和同负载成本。具体每条条件完整登记在 ENGINE-PLAN.json，并呈现在代码组织文档任务段，不能以本表替代遗漏的任务断言。

本次文档检查范围：JSON 可解析、N11 身份唯一/依赖无环/入口存在、73 个源码锚点 SHA-256、36 条验收均 NOT_RUN、旧 milestone/验收/证据和当前游标未变、内部链接有效、Checklist 与下载副本同步。使用现有 `sync:engine:board-docs` / `check:engine:planning`；它们不覆盖新增所有权和性能运行证据。新 ADR 与源码迁移表从现有架构/代码组织文档入口可达，不改应用文档目录实现。

稳定 60Hz、原 240FPS 优化目标、长期内存/60 分钟、完整资源首屏/恢复、物理输入到光子、设备/192 DPI/第二音频设备/人工听音，继续按原合同分别判定。迁移基线有既存失败不阻止责任拆分，但适用必需行为失败不得标完成。

以下保留原验证设计与来源绑定的历史结果。

日期：2026-10-23。本文是验证设计，不是通过报告。唯一结果登记在[机器计划](ENGINE-PLAN.json)；原断言、失败、忽略和设备暂缓不得因重建文档而清零。

## 按业务主线组织用例

| 场景 | 必须证明 | 新任务 / 既有资格 |
| --- | --- | --- |
| 相同动作来自键盘和UI；同周期按下/释放 | 语义一致、边沿完整、可见UI命中、当前世界复核；失焦/关闭/满队列有终结 | N10-01/02；N01/N06相关断言 |
| 控制规则与物理/导航/动画推进 | 权限、阶段可见性、事件顺序、RNG、写后读、根运动及失败会话 | N10-03；N03/N04 |
| 世界提交产生视觉/UI/音频/存储输出 | 身份一致、可靠事件不重不漏、增量基线正确、音频不等待视觉 | N10-04；N02 |
| 局部变化、后续世界变化、迟到结果 | 捕获独立、增量与全算等价、角色时钟只推进一次、版本失效正确 | N10-05；N04/N05 |
| 资源加载、保存读取、换场景、取消和设备重建 | 自有数据、同槽顺序、完整候选安装、旧代际不复活、真实退休 | N10-06；N06/N07/N08-09 |
| 普通Studio/Player运行新主线 | 同源同负载、无隐藏旧路径回退、输入/生命周期、实际图像和音频 | N10-07；原普通入口旅程 |
| 等待关系或执行方式变化 | 完整分段、相同负载、原失败复现/修复、队列与资源受控 | N10-08；N08-01/02/03 |
| 完整交付声明 | 当前来源下B01–B13的能力、设备与性能矩阵闭环 | N09；外部暂缓仍限制结论 |

首个纵切必须可执行，不能停在接口和纯函数测试。新设备或新SDK能力须另立纵切，文档类型不证明交付。每步仅运行覆盖影响的定向检查；共享运行行为改变再扩到普通双端。未变化且来源/工具/覆盖仍适用的证据可明确复用，历史PASS不能自动覆盖新实现。

## 因果时间与成本

统一关联输入接受 → 实际应用 → 世界提交 → 各输出准备完成 → 设备提交 → 实际呈现。CPU执行、队列等待、驱动/GPU完成、显示等待分别报告；无法细分的部分保持未归因。

软件输入到合成像素与物理输入到光子不同。CPU求和不可重复计入重叠段，也不可漏掉模拟、姿态与展示准备；墙钟关键路径与总CPU成本分开。报告样本数、P95、P99/最大值、错过期限、结果年龄、新状态频率和重复呈现；平均接近60不等于稳定60Hz。

## 保留的资格与预算

- N08-02：既定60Hz档案、完整帧P95≤16.7ms、输入到可见P95≤100ms；具体边界/方法使用已冻结合同，修改前先明确版本和对照。
- N08-01：20%峰值余量及规定窗口2%私有提交增长额度；保留实际负载、进程身份、失败窗口及缺样拒绝。
- N08-03：两宿主、三预设、适用方案下60分钟交错生命周期与队列/资源/内存同时验证。
- ADR0027及[框架性能合同](../testing/FRAMEWORK-PERFORMANCE-CONTRACT.json)的相关成本、失效和普通SDK要求继续适用。
- 声明新框架完成需N10证据；完整产品交付还需适用的原资格完成。没有放宽预算、强制GC、有利重采样或减载例外。

失败基线无需通过后续性能资格才能实施结构替换。必要验证失败须记录并修复，不能用后续一次健康窗口追溯抹除。每项结果记录来源修订、二进制/资源哈希、工具/后端版本、负载、设备、实际用例和跳过原因。

## 文档检查与当前实施验证

只验证归档哈希、原33项/99条验收保留、新任务依赖、当前入口、Checklist/下载同步和活动导入隔离。以上为 2026-10-23 文档重建检查范围。2026-10-24 的 N10-01 实施按[运行会话合同](contracts/N10-01-RUNNING-SESSION.md)执行真实脚本、Player/Studio 普通入口与定向生命周期验证；其结果单列，不能据此声称稳定60Hz。检查命令为`npm run sync:engine:board-docs`和`npm run check:engine:planning`。


## N10-02 本次验证范围（2026-10-24）

按[输入与可见交互合同](contracts/N10-02-INPUT-INTERACTION.md)验证普通两端：相同动作来自键盘、鼠标和 UI 键盘操作，失焦释放与满队列完整拒绝，暂停/单步/恢复、重启/停止、准备中取消、原生窗口关闭和项目关闭。当前源码与二进制绑定、168 个不同 Rust 用例及原忽略、清退差异和失败修复记录见[验收报告](../../artifacts/engine-product/N10/interaction-20261024/acceptance.json)。无渲染器的两项原 UI 夹具改为显式确认捕获视图，原命中/换场景断言保持；普通路径由真实渲染完成确认。

原始输入通过测试进程专属 HWND/PID 投递 OS 消息，不代表物理设备到光子；断开语义仅合成验证。原听音、设备和性能资格继续保留，不运行无关完整性能矩阵。

## N10-03 本次验证范围（2026-10-24）

按[控制与权威系统合同](contracts/N10-03-CONTROL-SYSTEMS.md)验证阶段依赖/循环/非法访问、事件和写后读、结构安全点、物理/导航/根运动、独立姿态采样、超时/取消、组件与完整物理检查点，以及失败会话不可续跑。264 个 runtime 用例与 57 个 Player 用例通过；未运行的两项显式工程夹具保持 ignored。[验收报告](../../artifacts/engine-product/N10/control-20261024/acceptance.json)逐项列出 A1–A3 的对应用例，不以进程退出码代替实际覆盖。

普通独立 Player 与 Studio 使用同一个现行 SDK 编译工程，两个脚本分别产生运动意图和观察前序写入/上一 Tick 事件，实际导航、动画控制、物理回写和 HUD 交付参与运行。专属窗口按键使物体前进 8×2/60，释放后不再运动；暂停稳定后核对准备/可见版本。Studio 另由普通工具栏验证暂停/单步/恢复、运行中重启/停止、准备中取消、窗口关闭和项目关闭。迁移前后 CLI 使用已保存旧二进制和新二进制做 40 Tick 等价对照，另有未声明输入负控。

本轮没有新增性能、物理输入到光子或设备资格；原失败及测试采样修正均留在报告，禁止由本次结构验收推导稳定60Hz。

## N10-04 本次验证范围（2026-10-24）

按[版本化输出合同](contracts/N10-04-COMMIT-OUTPUT.md)冻结身份、状态归属和失败语义，再迁移并清退旧代码。[验收报告](../../artifacts/engine-product/N10/output-20261024/acceptance.json)逐项绑定 A1–A3、实际用例、构建源码和二进制。104 个不同相关 Rust 用例通过、2 项原显式工程夹具忽略保留；迁移前原 59 项通过全部保留。未重跑未改动运行库的整套算法或完整性能矩阵。

定向检查覆盖捕获隔离、提交/控制/替换身份、视觉增量基线、可靠结果不随视觉合并消失、独立音频顺序、容量/背压、释放/取消、陈旧代际及关闭。新增相机投影故障来自真实已提交世界，先复现 Tick/输入误报，再验证结构化提交后失败和必须重开；原预算失败与提交前失败恢复用例继续通过。编译/链接失败、被后续修复取代的部分运行和首次故障均单列保留，不计入最终通过。

普通 Player 4 项、Studio 7 项使用同一现行 SDK 工程，专属 HWND/PID 软件按键驱动 8 Tick 物理结果至可见 UI，并验证暂停/单步、重启、停止、准备中取消、窗口/项目关闭。CLI 3 项包含 40 Tick 前后等价和未声明输入拒绝。此处验证输入与输出正确性及生命周期，未测输入延迟，不宣称稳定60Hz或实际物理输入到光子。

## N10-05 本次验证范围（2026-10-24）

先按[视觉合同](contracts/N10-05-VISUAL-PREPARATION.md)冻结状态、失效与激活边界，再迁移和清退。[验收报告](../../artifacts/engine-product/N10/visual-20261024/acceptance.json)列出 173 个不同相关 Rust 通过、2 项原忽略、原始失败及当前源码。局部/全量对照、相机驱动 LOD、未变资源引用、世界退出后的捕获、身份/序号拒绝、最后持有者释放、可见 UI 几何、未来焦点和 Blur 取消均有实际断言。普通 Studio/Player 继续使用既有入口；专属 HWND/PID 的输入旅程不是物理输入延迟测试。

真实 2D/3D/mixed 图像在两个 Tick 与已接受的 N10-04 二进制精确对照；32 角色姿态另经完整采样/调色板对照。记录完整后台 materialize/admission/publication、Worker 捕获阶段、窗口 UI 准备根跨度和实际布局/绘制工作；不累加嵌套跨度，也不把 GPU 回读或短窗口当稳定60Hz资格。显示消费次数可因独立节奏不同，实际差异如实记录；暖缓存复用由独立确定性回归保护。

初次采样参数冲突、2D 出镜、异步绘制次数等值的错误分析假设和编译错误均保留，不作为通过证据。原任务/验收与设备暂缓继续有效。

## N10-06 本次验证范围（2026-10-24）

[报告](../../artifacts/engine-product/N10/services-20261024/acceptance.json)逐例列出183个不同 Rust 通过及原忽略。原 GPU 忽略按限定目录显式执行7项，覆盖后台读取、哈希拒绝、预算、代际恢复、资源释放和相同键迟到错误。资源池和取消原断言保留，不将逻辑取消当作后台任务退休。

普通 Player 与实际 Electron Studio 共用 SDK2/Project10 混合场景，真实同槽保存、读档回退、坏档不改写、SDK失败进入可见HUD、暂停单步恢复与关闭均通过。Studio另验证重启、准备中停止、原生窗口关闭及项目关闭。实际默认Windows音频端点执行原12项设备/回录检查，close和EOF两轮分别384次启动/停止，128个声部全部退休；仍未进行人工试听。

单步读档控制超时先在旧已验收二进制复现后修复；受影响控制/异步保存回归及双端重新验证。仅此控制修复之前的领域测试按源码差异复用，最终二进制与各普通旅程均精确绑定。测试启动、记录和元数据失败没有删去，也没有以零退出码代替实际用例覆盖。

## N10-07 本次验证范围（2026-10-24）

普通双端使用同一最终构建与现行SDK混合夹具：键盘驱动两次同槽保存、物理检查点恢复、坏档失败可见HUD；真实端点回录确认初始/暂停/关闭静音，播放/恢复440Hz信号与幅度。Studio普通工具栏另验证暂停/单步/恢复、重启/停止、准备中取消、原生窗口关闭和项目关闭，所有相关进程实际退休。另以仅 `--package`、无控制/诊断参数启动独立Player，120次可见输入反馈及窗口关闭通过，进程关闭206ms；该附加功能检查不代替成对预热测量。

延迟夹具保持1198对象/32动画角色/128输出、1280×720和96DPI，每端预热720Tick后各120次软件按键。各120次软件输入到组合像素：Player P95 77.43ms，Studio 79.06ms，原100ms预算均通过；完整呈现CPU墙钟P95分别26.76/26.78ms，16.7ms预算仍失败。 模拟、准备、排队、窗口回调、GPU主渲染、提交/姿态发布与实际present间隔分别报告，嵌套墙钟不能相加；驱动/OS未拆分等待保持未归因。GPU主pass不代表全GPU成本，合成像素不代表物理光子。

[验收报告](../../artifacts/engine-product/N10/composition-20261024/acceptance.json)保留首次空快照测试失败、观察器UI竞态、GPU截止缺测、编译失败与零匹配过滤。最终相关回归与双端旅程覆盖修复；未变化领域断言逐例按源码差异复用。全局卫生失败不冒充通过；当前依赖门禁独立通过。没有重跑无关长时、设备或产品完整矩阵。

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

## N08-09 当前验证（2026-10-24）

[报告](../../artifacts/engine-product/N08/platform-cadence-20261024/acceptance.json)列出86个不同相关Rust用例、原失败和最终来源。普通双端各120次输入、实际音频回录、存储/坏档/替换及生命周期通过；实际GPU四代重建与像素对照通过。完整帧CPU、提交、呈现、GPU、重复Tick及窗口事件延迟分列，未将平均60Hz作为稳定资格。A1/A2通过，A3完整档案仍待完成；诊断关闭失败修复后按原5秒标准复验，原始失败和取消账本终态保留。

## N08-09 A3 本轮验证（2026-10-24）

[本轮证据](../../artifacts/engine-product/N08/frame-stages-20261024/acceptance.json)：35项边界用例、3项真实GPU预算/资源/设备重建用例全部通过；原695个身份保留，新增1项缓存失效回归。普通双端每端120次输入、实际音频5阶段回录和生命周期通过；人工听音仍待验收。当前输入P95为49.14/53.47ms，完整CPU P95为12.17/12.75ms，呈现间隔P95为18.73/18.98ms（Player/Studio）。均为短窗软件输入/CPU/GPU/呈现分项记录，完整60Hz档案保持未完成。

## N08-09 A3 唤醒后端验证（2026-10-24）

[当前证据](../../artifacts/engine-product/N08/wake-readiness-20261024/acceptance.json)：6项平台等待和32项原边界全部通过；原696个Player测试身份与断言保持，4项实际依赖门禁含新平台反向依赖/序列化拒绝。普通双端各120次输入、5阶段实际音频回录与生命周期通过；Studio9个拥有进程全部退休，裸Player关闭213.83ms。计时与UI/视觉就绪分段和CPU/GPU/呈现分别保存。当前输入P95为48.65/48.52ms，完整呈现CPU P95为12.30/12.54ms，呈现间隔P95为18.55/18.46ms（Player/Studio）。窗口输入回调P95为0.059/0.068ms，平均模拟59.980/59.987Hz，短窗呈现321/321与291/291个新Tick。完整稳定60Hz资格仍未通过，人工听音与原设备暂缓保持。派生审计首次误匹配测试同步等待后已修正范围，原失败记录保留，未修改原测试或重采样。

## N08-09 A3 视觉准备与模拟节奏验证（2026-10-24）

[来源](../../artifacts/engine-product/N08/prepare-cadence-20261024/acceptance.json)。91项相关Rust用例通过（本轮Player相关检查与显式混合工程；平台等待6、纯调度3按未变领域源码复用）。原696个Player测试身份及断言保留，增加5项；原混合工程忽略标记保留，本轮显式运行通过；另1项需要独立导出场景与GPU的原测试仍忽略，不计通过。普通双端各120次输入、实际音频5阶段回录、同槽存读/坏档、暂停单步恢复、重启停止和关闭通过；裸Player入口亦通过。Studio服务旅程9个拥有进程全部退休。

当前输入P95为48.86/48.90ms，完整呈现CPU P95为12.70/12.49ms，呈现间隔P95为18.37/18.34ms（Player/Studio）。本轮为同负载mixed短窗：1198对象、32角色、128输出、1280×720、96DPI，720Tick预热后每端120次软件按键。不是物理输入到光子或完整持续档案；CPU墙钟包含等待，GPU主pass不包括完整上传、计算、驱动、合成器和扫描。嵌套跨度不能累加P95。人工听音、第二设备及管理员堆采样仍按原暂缓。

满队列等待故障先复现9条超过8条，随后修复为单终结包并验证预算、输入取消、原帧顺序和宿主错误传播；最终双端重新运行。首次精确过滤缺少完整测试名而零匹配，未计覆盖；随后原身份显式通过。最初普通路径验收脚本因原忽略而在测量前拒绝，补齐显式混合验证后运行；没有修改原断言或覆盖失败记录。Cargo依赖和平台实现未变，未重复无关架构门禁。

当前窗口输入回调P95为0.058/0.057ms；呈现最大间隔仍为22.839/18.883ms（Player/Studio），Player长尾由17.841ms启动间隔加4.999ms帧执行时长增长构成。输入端到端差值受相位影响，不能全部归为本轮亚毫秒级阶段改进，详见[当前合同](contracts/N08-09-PLATFORM-CADENCE.md)。

## N08-09 A3 共享视觉数据当前验证（2026-10-24）

[当前验收](../../artifacts/engine-product/N08/shared-drawables-20261024/acceptance.json)。最终变换候选通过32项Player相关检查（含显式运行原mixed完整对照）及27项源码未变的runtime检查，共59项；前一共享所有权候选的175项边界验证按原来源保留，不改称最终版本全量复验。原701个Player测试身份保留，新增6项；runtime新增1项观测等价/取消回归。普通双端及裸Player共12个验收场景通过，涵盖每端120次输入、真实音频五阶段回录、存读/坏档、暂停单步恢复、重启停止、准备中取消和关闭。三个需要独立导出工程/GPU条件的原忽略仍列出、不计通过；原mixed忽略标记保留但本轮已显式运行。

首次共享快照迁移有4项真实失败：无视觉通道消费者保留了准备包，隐式Value读取拿到不完整drawable。修复为冷消费者显式展开及显式头部/行/完整观察接口后，原内容和FIFO断言通过，失败源码与结果保留。随后根据精确缓存仅命中8/12项的实测，进一步替换移动网格重复转换；前一候选、后续冻结合同和最终二进制分开绑定，没有覆盖原测量。

当前输入P95为48.70/49.23ms，完整呈现CPU墙钟P95为11.87/11.67ms，呈现间隔P95为18.68/18.53ms（Player/Studio）。准备P95由9.47/9.86降至5.69/5.58ms，动态转换由2.71/2.66降至2.36/2.36ms。呈现P95未改善，稳定60Hz仍未达标；输入差值受相位影响，不能全部归于准备优化。 当前窗口输入回调P95为0.057/0.064ms，302/302与322/322个不同Tick呈现，短窗无重复Tick、最大提交帧龄0；GPU主pass P95为0.820/2.369ms。合成消息探针全生命周期P95为0.327/0.348ms，最大17.969/54.404ms分别位于预热前Tick643/42附近，原始长尾保留，不能以输入回调很短宣称所有事件始终低延迟。

同一mixed负载1198对象、32角色、128输出，1280×720/96DPI，720Tick预热后每端120次软件按键。指标是带相同测点的普通入口短窗，不是物理输入到光子或完整持续档案；CPU墙钟含等待，GPU主pass不覆盖上传/计算、驱动、合成器与扫描。嵌套分段不可累加P95。人工听音、第二设备、管理员堆采样及完整既定档案保持未完成。

## N08-09 A3 模拟与渲染子阶段当前验证（2026-10-24）

[当前验收](../../artifacts/engine-product/N08/deep-stages-20261024/acceptance.json)。最终候选13项Player定向检查通过，含显式执行原实例GPU检查、原mixed完整姿态/快照对照和新增晚到无效候选原子性检查；另90项world/runtime/platform检查按完整非Player领域源码及Cargo未变复用，共103个不同相关Rust用例。原测试身份及断言保留。普通Studio/Player及裸Player共12个场景通过，包括双端各120次输入、端点音频五阶段回录、存读/坏档、暂停单步恢复、重启停止、准备中取消和关闭；拥有进程按原断言退休。原未执行的3项独立夹具忽略不计通过。

初始测点插入导致的编译失败、Studio缺少观察脚本、Cargo过滤参数位置错误、mixed检查漏传夹具环境变量及服务脚本缺少回录辅助模块均保留原失败记录。缺失夹具补齐后原用例通过，两个已通过GPU用例与双端输入未因辅助脚本修复而重跑；测试通过数按不同身份计。

当前软件输入P95为49.24/48.88ms，完整呈现CPU墙钟P95为11.47/11.19ms，呈现间隔P95为18.40/18.34ms（Player/Studio）。呈现间隔仍超过16.7ms，完整稳定60Hz资格未完成。输入差值受模拟、显示和采样相位影响，不能全部归因于本轮去重。

同一mixed负载1198对象、32角色、128输出，1280×720/96DPI，720Tick预热后各120次软件按键。对照与当前使用相同父阶段及周期采样；当前额外拆开两个模拟子阶段，不将其当作完全相同子段A/B。墙钟跨度含等待，线程周期数受频率/调度影响，不能换算为精确等待毫秒；嵌套分段及异步姿态完成跨度不可累加。GPU主pass不覆盖完整上传/计算、驱动、合成器和扫描。人工听音、第二设备、管理员堆采样及完整持续档案保留原暂缓。

## N08-09 A3 角色查询与渲染需求验证（2026-10-24）

[当前验收](../../artifacts/engine-product/N08/character-demand-20261024/acceptance.json)。53个不同相关Rust用例通过，保留原身份与断言；其中32项physics/runtime依据未改变的完整非Player及vendor源码复用，只有Player借用适配继续修改。实际GPU生命周期8场景、依赖边界4场景、普通Studio/Player及裸Player12场景通过。双端各120次软件输入、音频五阶段WASAPI回录、暂停/单步/恢复、同槽存读及坏档失败、Studio重启/停止/准备中取消、关闭退休均有原始断言。

首次输入采集与构建尾段重叠，主动关闭并完全排除；共享类型迁移的两处借用编译失败、完整快照诊断预算拒绝及夹具缩减时的缺失组件/蒙皮准入拒绝均保留记录。边界检查封装调用超时，直接运行原脚本4项通过。修正后只重跑未通过项，原GPU用例断言不改、预算不放宽。三个原独立夹具忽略仍不计通过。

当前软件输入P95为55.01/49.27ms、完整呈现CPU墙钟P95为11.73/11.09ms、呈现间隔P95为18.67/18.48ms（Player/Studio），输入回调P95为0.07/0.06ms。短窗呈现间隔仍未稳定在16.7ms内，A3完整持续60Hz资格未完成。

普通对照及当前均为同一1198对象/32角色/128输出负载，1280×720、96DPI，720Tick预热后120次按键，采用相同新增分段观测。额外完整快照GPU诊断仅禁用1024个无关静态绘制，保留组件写入、32角色/128控制器输出，并使用当前game-project/10及native-player/15正常编译；它只验证GPU结果和生命周期，不替代完整普通性能负载。线程周期不换算成精确等待毫秒；嵌套跨度不能累加，聚合样本没有连续因果位置。GPU主pass不覆盖完整上传/计算、驱动、合成器和扫描；人工听音、第二设备、管理员堆采样及完整持续资格沿用原暂缓。

## N08-09 A3 提交、就绪与延长采样（2026-10-24）

[本轮源码绑定验收](../../artifacts/engine-product/N08/submit-readiness-20261024/acceptance.json)。131项不同相关Rust用例、4项实际依赖、8项实际GPU生命周期及12项普通入口场景通过；普通双端长窗有效采样52.57/52.79秒，详细分段与低开销长窗分组报告。

当前长窗软件输入P95为48.69/49.42ms，完整呈现CPU墙钟P95为10.64/10.65ms，提交间隔P95为17.39/17.35ms，呈现间隔P95为18.65/18.58ms（Player/Studio）。稳定60Hz及完整产品资格仍未通过，A3保持开放。

同一1198对象/32角色/128输出负载，1280×720/96DPI，720Tick预热、每端120次软件输入；长窗关闭详细阶段时间线，保留原始慢帧与10秒窗口，不与详细短窗混用。音频有五阶段实际端点回录，人工听音仍待验收；软件输入不是物理输入到光子，present调用间隔不是扫描丢帧率。其他未执行的独立GPU夹具不计本轮通过；全部预设、设备和长期产品资格未完成。

## N08-09 A3 当前验证：同帧GPU关联与普通双端长窗（2026-10-25）

[源码绑定报告](../../artifacts/engine-product/N08/presentation-boundaries-20261025/REPORT.md)。

28项相关Rust用例通过、0失败/忽略，其中4项原有实际GPU用例显式执行，覆盖网格复用/晚失败、阴影顺序、像素、取消、resize及设备重建；原测试源码和断言未改。修改前后四组详细普通入口与修改后两组90秒普通入口合计720次软件输入和正常关闭。完整60Hz资格仍NOT_RUN。

详细组每端先运行至Tick3600再输入120次；逐帧GPU observation与CPU observation、session/revision/device/scope/tick严格相等后归因。tails保留最慢64帧和前帧，细分阶段的分布只属于被保留样本；整体帧间隔覆盖全部2880帧。simulation时间线在输入期达到131072行并TRUNCATED，分析Tick721–3600完整，不使用截断后推测值。90秒组scheduling时间线与long worker profile完整，无OS采集、无渲染逐对象诊断；帧/GPU记录上限及溢出原样报告。各组仍有有界诊断开销，先后单轮对照不能证明所有机器或所有长尾改善。

A3完整稳定60Hz资格保持NOT_RUN，roadmap不提升。

分开跟踪新出现的渲染启动迟到/窗口唤醒长尾与渲染CPU墙钟波动：Player Tick1699迟启动8.8852ms，Studio Tick1696则在需求、资源和命令阶段增长。继续减少姿态更新轮次的重复工作，需同轮OS证据才能区分抢占、中断、锁和实际执行；不得直接归为计算或外部噪声。

本轮GPU时间戳仅覆盖同帧主render pass，不含阴影、姿态compute、上传、GPU排队、DWM或物理扫描显示；surface acquire/present为CPU调用边界，不能当物理输入到光子。保留版本、失败及设备处理，不把诊断绑核并入普通路径。

完整预设/长期/设备60Hz资格仍开放；历史效率核17–28ms Tick尚未复现归因，原始失败/INVALID账本/忽略及人工听音、管理员堆、第二设备暂缓均保留。

前轮完整OS与观察器修复见[原报告](../../artifacts/engine-product/N08/full-scheduling-20261025/REPORT.md)。

补充长窗异常：Studio最大25.6376ms间隔对应Tick1974→1975，处于Tick1965–1977连续慢帧簇。Tick1972/1976渲染执行墙钟18.5637/19.7996ms，GPU主通道仅1.5043/0.8991ms；Tick1975 GPU主通道0.8970ms、完整CPU帧11.5635ms。主通道GPU执行不是这些慢帧的主要增长项，但无同轮OS证据不能区分CPU阶段内抢占、驱动或实际计算。下一轮优先覆盖这类连续异常的渲染线程完整分段与OS调度，避免只跟踪模拟线程。

账本限制：详细基线Player关闭时STEP_FAILED、Studio关闭时WORKER_REPLY_FAILED（deliveryBudget.failed=true），长窗Player关闭时STEP_FAILED，共3份原始INVALID账本保留。对应宿主均已取消/结束、host.failed=false且所有owner正常回收；这只通过输入和退休检查，不能称整份交付账本成功。性能分析只取更早且完成的指定Tick范围。

## C11-A8：Windows图像获取等待的验证范围（2026-11-08）

本轮限定结果登记在机器计划C11-A8，实际用例、来源、后端与失败记录见[报告](../../artifacts/resume-acquire-20261108/REPORT.md)。同GPU、画质、资源配额和回放比较acquire、GPU区间、帧间隔及输入接受→应用，同时核对画面、跨区、存读档、暂停恢复和资源退休；acquire降低不能单独证明整帧或输入延迟改善。物理输入到光子、FIFO设备矩阵、完整恢复和稳定60Hz仍需各自验收，不从本机Mailbox结果外推。

## N11-05 分步验证边界

首个 Rendering 切片必须对 `rendering-before-01/source.zip` 中全部 Rust 断言做逐文件/显式拆分映射，原 1080 个 Player/Resources 测试身份及结果跨新 Rendering crate 对照。明确执行原主/阴影/辅助视图、逐部件透明排序、材质/水面、MSAA、驻留、取消和设备恢复用例；冻结二进制与当前绑定二进制的原失败和生成 PNG 分别比对。原 ignored 资格不因定向执行改变。

普通 Player/Studio 使用同一个当前 release 绑定，原负载、画质、预算、79.5 秒和每端 51 条检查保持。CPU/GPU/上传/分配/退休观察只按实际覆盖陈述，不推断 N08 性能通过。首个切片的结果单独记录为迁移切片证据；完整 RenderScene 所有权及 Presentation 接口清理未结束时，N11-05-A1–A3 不标整体验收通过。

首个 Rendering 切片证据已完成：`artifacts/engine-product/N11/rendering-slice-acceptance-01/acceptance.json`。原 1,080 个测试身份/结果、14,399 条断言保持；21 项 GPU 前后同结果（18 通过、3 原失败），102 组 PNG 字节一致；最终绑定普通双端原 51 项各通过。首次 Studio 因额外窗口输入失败的记录保留，重跑未改实现/运行器/断言。完整门禁原失败不改判；N11-05 仍 IMPLEMENTING，后续 05.2–05.4 的代码起点、职责和退出条件见 N11-05 合同与唯一计划。


完整 owner 迁移新增基线 `rendering-owner-before-01` 和独立 `rendering-owner-audit.py`：原断言按源文件和序号一对一映射，记录 DTO/私有检查访问/准入闭包的等价适配。原 GPU 用例迁入 Server 的真实测试二进制；需要 Runtime 的驱动保留在 Player，通过仅测试特性调用原断言主体。补做角色多材质/上传和 UI 替换/恢复的冻结二进制配对。普通 release 构建需额外证明无法访问 Renderer 字段、GPU 模块或 inspection 方法；任何编译/运行失败均保留，不能当作通过。


N11-05 完整 owner 迁移已按 `rendering-owner-acceptance-01/acceptance.json` 验收：原 1,080 个测试与 14,399 条断言保留；30 个 GPU 用例前后同结果、122 组 PNG 字节一致；普通双端原 51 项各通过。275 个旧 Player 文件清退，42 个依赖反例和 4 个真实编译隐私反例通过。原失败与第一次数值特性/运行配置问题记录均保留；该 N11-05 记录的 N11-06 当时尚未开始；本轮 Text 结果见后续 N11-06 章节，N08-09/C11-A1 不改判。

N11-05 的本轮普通样本 P99、语义输入最大值和读档延迟较上一切片上升，最大帧间隔下降，见 `artifacts/engine-product/N11/rendering-owner-cost-observation-01.json`；不得把功能/所有权验收解释为性能提升或稳定帧率资格。

## N11-06 Text 实际迁移验收

N11-06 已完成限定迁移验收：Text/CPU 缓存、Core 文字数据/度量端口、UI 布局和 UI Host、Rendering 字形纹理边界均接通；11 个旧算法/进程文件删除，25 个实际包与 52 项边界反例通过。原 1,169 个受影响测试逐项同结果（951 PASS / 1 原失败 / 217 ignored），新增度量注入、字体选择/延迟错误映射两项回归通过；14,399 条原断言保留。

真实 UI 协议进程 131 条回复逐条相同；三尺度文字冷/暖输出与 UI 恢复共 15 组跨构建 PNG 字节一致。换设备检查在 1×/1.5×/2× 离屏尺度保持 CPU alpha Arc、120 暖帧零新增上传，重新上传后像素一致、最终纹理/弱来源归零。GPU 上传测试保留原 shadow-matrix / shadow-fallback-instance 失败，未删断言。普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍有原 4 个失败；source guard 3/4、composition 0/4，World 的 C1/C2 仍被全 Rust 前置失败阻断、C3 依赖通过。它们不是完整绿色门禁。新 shaping/bidi/回退链、atlas packing、192 DPI 实机、稳定 60Hz/240FPS、N08-09 与 C11-A1 资格均未建立。下一施工项 N11-07，尚未开始。

详见 [Text 合同](contracts/N11-06-TEXT-SERVER.md)。

## 普通路径成本观察

| 路径 | 样本 | 活跃间隔 P50/P95/P99/max (ms) | 输入接受→应用 max (ms) | 读档决策→首个恢复呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-05 冻结 | 2.794 / 5.94 / 7.267 / 19.444 | 31.133 | 119.641 |
| player | N11-06 最终 | 2.463 / 5.359 / 6.587 / 45.328 | 32.247 | 122.114 |
| studio | N11-05 冻结 | 2.824 / 5.719 / 6.833 / 20.78 | 32.852 | 127.761 |
| studio | N11-06 最终 | 2.522 / 5.52 / 6.732 / 17.643 | 21.521 | 120.51 |

每种路径各一次同负载样本；不能由单次差值归因到分层、宣称性能提升或判定 N08-09 通过。读档指标不代表资源完整画面或物理屏幕可见时刻；完整分布、匹配回放输入及原始指针保存在验收目录 cost.json。

## N11-07 Audio 实际迁移验收

N11-07 已完成限定迁移验收。Audio Server 实际持播放/混音/PCM 与设备代际策略，World Systems、Host 可靠交付、Resources 通用作业和 Platform 原生流分别所有；19 个旧文件删除，无空壳转发。26 个实际包、62 个分层反例通过，Player 平台冻结模块债务归零。

14,409 条原 Rust 断言全部保留，1,092 个受影响测试逐项映射完成，新增 3 项逐样本 PCM/旧 Sink 控制/回调存储回归通过。首个完整受影响测试集为 875 PASS、2 FAIL、218 ignored：一项为原 selected-motion 21/17；另一项是原游标 trace 冷启动顺序的既有不稳定断言。固定 64 组配对中冻结旧二进制 63 PASS / 1 FAIL，新服务 64 PASS；失败仅在最初 32 个冷启动记录顺序，PCM/声音数量、后续启动及停止列表完全一致。首个失败及全部配对保留，未排序掩盖、删断言或重试替换结果。

真实 WASAPI 直接 owner、邮箱端口、应用 Host 三路径前后均通过原 32 声部回环、暂停、同端点恢复、4 次解码及 1,536,000 → 0 字节退休检查；原默认设备 ignored 探针显式执行前后通过，未改历史 ignored 台账。普通 Player/Studio 各 79.5 秒、原 51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍保留原 4 个失败，guard/composition/world 保留原失败和前置阻塞；它们不是全绿门禁。新增回调结构不做文件/解码/World 访问，混音容器扩容在所有者侧；原 Rodio 转换仍有有界跨度/声道缓冲，并非第三方回调绝对零分配。人工听音、第二实体设备切换和完整设备矩阵仍 NOT_RUN，N08-09 性能与 C11-A1 交付资格不变。下一项 N11-08，尚未开始。

详见 [Audio 合同](contracts/N11-07-AUDIO-SERVER.md)。

## N11-10 Storage 实际迁移验收（2026-11-12）

N11-10 Storage 已完成来源绑定的迁移验收；用户续办标签 N11-08 按原计划纠正为 N11-10/M15。Storage 拥有真实容器/pack/完整性/预算、16 项回执账本与原单线程有界顺序 owner；Runtime 拥有自有检查点 DTO/编码/语义解码，Host persistence 组合来源/显示附件并准备安装候选，Platform 负责原生 Files。18 个旧文件已删除，无实现转发；没有新增线程、逐 Tick JSON、World 副本或 SDK/存档格式。

14,421 条原 Rust 断言全部保留，38 个迁移生产函数的规范化函数体与冻结版本一致。受影响测试为 913 PASS、3 原 FAIL、25 原 ignored；958 个原测试目标身份全部映射，17 项容器测试原来同时编入 Player 主程序与文件探针，现在在 Storage 执行一次，实际共 941 项，并非删除逻辑测试或断言。三个原失败的断言输出逐项一致。

完整 Rust 的 1,623 项原测试身份一一保留，仍为原 4 个失败：execution observation、restore definition、selected motion 21/17、缺少 static-resource 环境。guard 3/4、composition 0/4、world 1/3，与原缺文件、streaming 差异和 Rust 前置阻塞一致，不能称全绿门禁。实际依赖/源码检查为 27 包、69 个禁止边反例通过；普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休为 0。

本步基于现有 GameSession 自有捕获/恢复与版本化 History 提前完成，不声称实现 Scene/Behavior、多 View 或公共 Application 包。下一项仍为 N11-08 WorldRuntime/Scene/Behavior，N11-09 保持未开始，N11-11 才提取共享应用。N08-09 性能与 C11-A1 交付资格不变。

[Storage 合同](contracts/N11-10-STORAGE-SERVER.md)；[机器验收](../../artifacts/engine-product/N11/storage-acceptance-01/acceptance.json)。

## N11-08 上层组织实际验收（2026-11-12）

N11-08 已完成 M02/M03/M04 的来源绑定迁移验收。唯一运行权威更名为 `execution::WorldRuntime`；准入、阶段计划、Behavior 回调和 Commit 身份分别迁入实际模块，46 个旧文件及旧运行 GameSession 类型已清退，无别名/转发或第二套 World/VM。51 处 Player 消费代码只作机械名称迁移。

World 独占 SceneDefinition/SceneInstance 成员与代际，ObjectGraph 继续独占变换父子和有效 enabled/visible/order；Runtime scene 提供准入及 scoped 操作，Behavior 在原 VM/阶段/预算/权限内调度对象绑定。实例成员、父子关系和业务弱引用各有明确职责；同 ID 重建不会复活旧代引用。新能力通过 `native-scene-composition/1`、`native-object-behavior/1` 显式选择，编译准入、唯一 SDK、发现描述和新项目模板同步，未选择项目的 revision/存档字段保持原样。

原 14,421 条 Rust 断言和 1,027 个受影响测试身份全部保留，新增 34 条断言及 8 个场景/行为测试。受影响回归为 1,008 PASS、3 原 FAIL、24 ignored；完整 Rust 为 1,631 项，原 1,623 项身份和状态一一对应，仍为原 4 个失败。原三项失败断言载荷逐字一致。guard 3/4、composition 0/4、world 1/3；compiler 2/3 保留原 resourceBudget/sceneSource 差异，Guest 0/4 保留施工前已失配的固定 SDK 哈希和 Rust 前置阻塞，均不改判为全绿。补跑 Host 3/4，C4 同样被施工前已缺失的 process-profile.ts 阻塞；Contracts 1/3 保留原 TextEncoder/TextDecoder 类型环境和 capability-descriptor schema 登记问题。新增的两项 SDK 能力枚举单独完成精确哈希与结构演进校验，原演进链完整保留。

两个实施阶段均完成普通 Player/Studio 各 51 项检查；最终各 79.5 秒，跟踪载荷退休为 0。新建项目实际安装共享 SDK/技能引用，并经编译、独立 Studio 进程保存恢复重放、导出 Player 精确检查点对照与实际 GPU smoke 共 11 项纵切检查。实际依赖门禁为 27 包、72 个禁止边反例通过，无 Player 平台旧债。

本步新 Scene 是 CPU 对象实例组合；物理模板同 ID 选择在编译器和 Runtime 均拒绝，继续走原物理生命周期。普通 CPU 实例与物理 World 共存及物理保存恢复已有测试；分区持久化与新 Scene 组合显式拒绝，尚未扩展。Behavior state 仍按声明的 schedule entry 保存，实例状态存入组件；模块局部量仍逐 Tick 重建。未新增线程、逐 Tick JSON 或全 World 副本，实例化只复制一次组件数据。上述是代码及行为边界，不是性能资格；N08-09 和 C11-A1 不改判。下一项为 N11-09 Presentation/View/Interaction，公共 Application GameSession 仍待 N11-11。

[合同](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)；[机器验收](../../artifacts/engine-product/N11/upper-acceptance-02/acceptance.json)。

### 普通路径设备条件

最终普通路径与前阶段的设备条件不同：N11-10 冻结及 N11-08 机械迁移使用 RTX 3060 Laptop、1280×720、DPI 1.0；最终两端使用 Intel Iris Xe、1920×1080、DPI 1.5。相同玩法回放的 51 项行为检查通过，但帧间隔不能作同条件性能对比，也不能据此归因于重构。设备、尺寸与全部原样数值见 `artifacts/engine-product/N11/upper-ordinary-context-01.json`；任务未修改用户显示设置，N08-09 性能资格不变。

## N11-09 实际迁移验收（2026-11-12）

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

[合同](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)；[机器验收](../../artifacts/engine-product/N11/views-acceptance-01/acceptance.json)。

## N11-16 AR04 验收范围

条件属性源码检查、逐入口属性变异、真实普通编译三者共同约束inspection边界；不能仅检查pub签名或仅测试RenderingServer::inspect_renderer。保留原35编译控制，新增16方法负例，总51项；17入口各五种属性变异，总85项；相同声明仍须拒绝非法条件变化。N11-16普通双端各51项是本轮新运行，完整Rust仅在全部源码/输入/二进制身份一致时复用。原失败和ignored保持，设备/性能/完整产品验收不由门禁通过推导。

## Server／Platform能力补齐（2026-11-12，待实施）

五类状态分开：实现、编译/SDK准入、普通入口、性能、设备。每个新目标必须有真实构建和运行证据；模拟端口、交叉编译及普通smoke均不能替代最低设备、长期内存、人工听音或稳定帧率资格。原51项普通检查及所有门禁/失败断言保留，增量补充。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。
