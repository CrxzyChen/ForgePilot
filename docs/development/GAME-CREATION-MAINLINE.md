# 游戏制作与运行主线：实际能力、阻塞与实施计划

2026-11-18，N18-01 已完成所选的跨区同行角色玩法。制作源使用游戏项目 /10、活动区 /2 和行为模板 /3。已保存的源项目、独立 Player 和 Windows 双端跨进程回放见[制作合同](contracts/N18-01-CROSS-REGION-ACTORS.md)。后续事项仍由用户选择。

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

N14-02实际落点、职责及清退见[完整角色合同](contracts/N14-02-CHARACTER-AUTHORING.md)，证据为`artifacts/engine-product/N14/02-character-authoring/acceptance.json`。Host按核验来源选择既有有界制作profile；Studio修正完整资源审阅、大文档读取与原始动画GLB分类，保持旧格式/预算/来源与批准门禁。完整9部件、10图片、4clips及普通Player/Studio、存读档/重开/回退/退休通过；2669项原生源码未改，不新增Servers/Platform状态或推导性能资格。

## 结论与范围

现有引擎具备制作有界2D／3D游戏的底座。场景、资源、动画、玩法、UI、保存与导出都有实际实现；N14已接通所选制作入口及同源闭环；当前问题转为固定容量依据、常用组合、动态实例、结构化进度、调试与版本演进缺口，详见新核查。不能再以新增一个Server、一个平台枚举或更多底层特性作为主线完成指标。

N14分为制作轨01–07（7项/21条）与运行轨08–10（3项/9条）。制作轨承接C05、C13-A1、C04、C11-A2及C12的实际剩余工作；运行轨补充游戏语义合同。修订123已有87项/261条验收的原文及历史证据保留，新增运行3项/9条后为90项/270条；N14共10项/30条，N14十项共30条原验收均已完成有界合同；完整产品/性能/设备资格仍独立。没有开启持续Goal。

外围N13-02/08/09/11及CA02–10暂停调度，任务原IMPLEMENTING／OPEN和原NOT_RUN仍保留。CA01只读辅助一致性已完成。CA11–13及原N08/N09/C11的设备、性能、发行资格独立；无手柄、无相机、无XR/厂商SDK不阻塞现有桌面制作主线。未来仅在具体制作场景被阻塞时选择最小底层补充，不自动恢复外围清单。移动/Web已有子集保持，不把本次桌面闭环扩大为其完整支持。

## 核查口径

- **已实现**：追踪到创作入口、校验/编译、实际消费者及状态所有者；仅有命令注册、类型或目录不算接通。
- **历史限定通过**：引用原来源和实际场景，不将其改写为本轮全链路通过。CA01当前2669项native／1604项host、三桌面各28+2项普通Player／Studio NativePreview证据仍成立于其范围；不覆盖完整Electron创作流程。
- **代码/接入缺口**：当前分支直接拒绝或入口缺少交接。静态调用链推导的用户后果标注为推断，实施时先用普通入口重现。
- **验收缺口**：已有实现但指定场景未跑通、未捕获或旧证据已超出适用范围。与缺SDK/权限/设备的环境NOT_RUN分开。
- 不降低画质、模型质量、原预算或旧版本断言通过验收；不把旧失败删除，不用减少用例或空场景替代完整资源运行。

## 完整流程逐段核查

| 流程 | 实际实现与调用链 | 当前缺口／实际影响 | 分类与承接 |
| --- | --- | --- | --- |
| 新建／打开项目与能力选择 | `studio/project/project-manager.ts`临时目录创建、rename、项目锁和重开；`template-composer.ts`安装Game SDK并组合空2D/3D模板；`game-sdk-contract.ts`拒绝历史SDK；编译器按manifest显式准入 | 模板仍分别选择game-project/6、/7，mixed为/8；独立UI2创作显式接受/10 + catalog/5固定字体或catalog/6项目字体。基础空项目可以运行，但新增UI/动画等能力须显式同步manifest、目录、资源及绑定。不能只建一个UI文件就假称整条制作链可用；未发现覆盖这些步骤的一体化创建流程 | N14-01已记录并验证普通新建项目所选版本、目录/registry/SDK hash、绑定与准入拒绝；N14-04已接通项目字体/catalog源编辑与预览，选择仍显式。保留原模板，不自动升级 |
| 场景搭建与复用 | Workbench场景树/Inspector/`SceneRenderPreview.tsx` → `scene-authoring-service.ts`的对象、父子关系、transform、组件、场景和prefab操作 → `WorkspaceTransactions` → `native-prefab-loader.ts`／`native-scene-composition.ts` → World/Runtime。场景预览是派生输出 | 子树创建、实例化、参数、撤销重做与重开已有C05限定通过；不等于嵌套继承/整树override合并。大型工程曾出现7795条传递引用及刷新超时、64MiB ChangeSet拒绝；后续有大制作数据分类，不能直接宣称旧失败仍是当前故障，也不能抹去。须在完整普通工程重新定位 | N14-03已完成真实制作及同源复核；原引用2/4与1,261,017字节源格式/审批/恢复通过，历史刷新超时未独立归因、预算拒绝保留；本轮额外复现P66-03-C3夹具在16操作预算处失败（恢复旧registry仍同样失败），不降低预算/取消断言。完整World分页不作为基础场景编辑前置 |
| 资源导入、发布、引用 | 普通ChangeSet完整审阅/批准、导入/发布/绑定闭包；N14-02补齐有界大制作任务、20文件审阅与大源读取 | 冻结完整人物已通过本机Studio实际审阅安装及普通事务绑定；其他格式/跨项目复用不由此泛化 | N14-02有界完成；外围扩展暂停 |
| 动画与完整角色 | 既有snapshot2.0、模型源1.2、sampler、项目预算和原生消费者保持；9部件/47,214三角形/10图片/4clips沿单一时钟交付 | N14-02从原512MiB故障逐项修复，完整流程、普通Player/Studio、存读档/重开/取消/回退已通过；性能与设备矩阵未因此通过 | 原完整人物功能阻塞已关闭，当前证据见N14-02合同 |
| 玩法逻辑与游戏循环 | `sdk/game-sdk/game-sdk.d.ts`的defineSystem/GameContext、输入/状态/组件写入、物理/导航、UI、场景与持久化；`native-project-loader.ts`编译；QuickJS执行；Runtime保持固定Tick和权限。Scene/Behavior显式选择，Systems写回唯一World | SDK与底层行为已有测试/普通纵切，不等于创作者从空工程完成任务目标、胜负、重开、UI反馈与存档。Scene composition和regions组合被编译器明确拒绝，是当前合同限制；不得为样板暗加第二World或绕过准入 | N14-03建立受支持组合的可玩闭环；大世界/预测回滚等按具体游戏需求再选，不机械补全 |
| 游戏UI制作 | `NativeUiDocumentEditor.tsx`编辑草稿，含层级、复制、布局、响应式、字体样式、主题、组件和撤销；`NativeUiAuthoringService`用独立原生UI owner校验预览；项目catalog绑定动作和状态，普通Player实际呈现 | N14-04已让独立创作显式接受catalog/6项目字体，沿原Text共享排版/字形；catalog字体、动作/状态绑定可从编辑器打开源编辑。三桌面同保存源核对字体/换行/布局及按钮→玩法→HUD；草稿仍无World。字体变更须保存并重新预览，完整图形化字体管理不在本合同 | **N14-04有界接入已完成**；普通路径与导出资源闭包通过。不在此引入TTS/高级排版/辅助编辑外围能力 |
| 预览、迭代与调试 | `use-native-preview.ts` → `NativePreviewService` → 普通Player进程；暂停、单Tick、重启、关闭和失败退休已实现。编辑器有TS/JSON诊断导航、trace、输入记录/回放、项目测试和结构化观察 | N14-01已替换普通按钮直接请求分支，统一保存后继续/已保存版本/取消，有界等待校验/保存并核对hash和projectRevision；实际Electron覆盖off/delay、模型校验及两种构建。N14-05已分开hostDebug与SDK能力；五个未实现命令明确UNAVAILABLE且不分配owner。普通编译诊断保留位置，受控记录/回放接入实际UI，关闭/切换等待两种owner；原生帧Profiler仍未实现 | **来源交接已关闭**N14-01；**N14-05有界调试接入已关闭**。当前工具栏实际“重编译并重启”应保持，不冒称保状态热更新；性能测量另列 |
| 创作保存／游戏存读档 | 创作文件：DocumentSession草稿→`project.file.write`→WorkspaceTransactions，原子文件替换、待提交恢复、历史撤销重做和冲突检查。游戏存档：SDK意图→Application安全点捕获/候选安装→Storage容器/有界I/O→Platform。两者是不同持久化链 | saveAll原有排队/早退行为保留；N14-01交接现在等待实际DocumentSession保存/校验，按保存回执确认，已修复原运行中保存被所有权检查误拦截的问题。存读档主体及solver/UI恢复已有实现，N14-06已补完整角色+UI+场景资源画面同源恢复闭环及真实制作重开证据；保存长尾归性能。项目修订冲突拒绝保持，不能擅自跨修订加载 | N14-01制作来源已完成；N14-06完整游戏恢复、失败退休与制作重开已完成有界验收。不是重新设计Storage |
| 构建／导出／独立运行 | Workbench构建→Electron IPC→`StudioGameBuildService`，真实目标选择、资源/动画/字体闭包、纹理准备、portable ZIP及最后发布报告；`game-package-verification.ts`验证解包、哈希、可达性及独立执行 | N14-07已完成同一实际制作保存源在三桌面的重建与无源目录独立运行有界验收，完整非Windows Electron制作操作仍独立。失败目录即时清理已有`selectedOutput.retire`及限定成功证据，不能继续列为完全未实现。N14-06已在Linux命中真实blob未写完取消及成功重试；Windows/macOS本轮观察未命中仍各记NOT_CAPTURED，C11旧失败证据不改；签名/认证另列。历史SDK哈希/静态矩阵失败不被当前局部PASS覆盖 | N14-06已补取消命中与退休，N14-07完成离线交付闭环。继续复用既有构建服务 |

## 职责与状态约束

| 所有者 | 本主线必须保持的边界 |
| --- | --- |
| 项目源／创作事务 | 已保存Game IR、脚本和资源描述为持久权威；草稿有独立版本，提交/撤销/回退走原事务。大制作数据不豁免任意脚本安全限制 |
| Studio文档与命令层 | 持草稿、选中对象、编辑历史和任务进度；编译前交接已确认版本。未保存、冲突、校验失败必须显式处理，不偷偷运行旧源或覆盖新草稿 |
| Compiler／Resources | Compiler准入所选合同、生成可追溯闭包；Resources持运行时CPU内容/身份/租约。编辑器登记不是运行支持 |
| Runtime／World／Systems | 唯一玩法世界和固定Tick；运行输入、场景切换与存档安装在既有安全点发生。调试观察不能形成第二执行世界 |
| Presentation／UI／Interaction | 显示投影、UI布局/文档、已呈现交互身份各归原owner；编辑预览与游戏绑定明确区分，实际游戏动作回到Runtime |
| Servers／Platform | 沿现有API提供领域计算和设备事实；为制作接入复用既有能力，不将草稿、玩法或工具任务搬入Driver/Server |
| Application／Host／Build | 负责准备、会话替换、进程/候选退休和包输出身份；失败必须可观察，未完成不发布成功报告 |

## N14 制作轨：优先级与普通路径验收

统一小型可玩样板覆盖：新建项目→两个场景/可复用对象→输入与一个明确游戏目标/结束重开→HUD/菜单→保存重开→独立包。2D与3D使用各自显式受支持合同，不强行将互斥能力拼成一个包；完整人物另设保持原质量的3D纵切。复用已有源码、模板和样板基础，不修改用户当前工程来充当夹具。

| 顺序／任务 | 优先级与实际工作 | 验收要点与承接 |
| --- | --- | --- |
| N14-01 制作来源与运行交接 | **DONE，有界验收通过**。P0。定义草稿/落盘/编译版本，统一运行、重启和构建前的保存/拒绝/显式旧版本选择；明确新项目能力配置入口 | 普通Electron中autosave off/delay、异步校验、保存失败/外部冲突及期间继续编辑，确认取消不启动、失败不构建、成功执行对应hash；原只读命令和Player路径保持。承接C05及版本交付 |
| N14-02 完整资源与角色动画 | **DONE，有界验收通过**。已沿原预算/大源/sampler/profile完成审阅批准、发布、绑定及四动作；原失败保留为来源限定证据 | 原完整9部件/贴图/骨骼保持，普通Studio/Player实画面、输入、动作、暂停/存读档/退出；源变化/预算不足/取消和事务回退通过。原失败保留，当前失败原因以新证据判定。承接C13-A1 |
| N14-03 场景与玩法组装 | **DONE，有界验收通过**。P1。把现有对象、prefab、参数、脚本、输入、场景切换组合成可编辑游戏循环；核查大型工程引用/刷新历史问题 | 从普通创建入口完成搭建、参数修改、撤销重做、重开、第二场景复用；输入→目标变化→结束/重开及无头/Player语义一致；禁止编译器不支持组合。承接C05、C03基础玩法验收 |
| N14-04 游戏UI与项目资源一致 | **DONE，有界验收通过**。P1。接通实际选用的catalog/字体合同与独立编辑器，完善动作/状态绑定到游戏的交接 | 相同字体/换行/布局在编辑预览、普通Studio/Player和导出包一致；按钮驱动玩法再更新HUD，组件复用、响应式、草稿撤销保存和重开；旧catalog/5和固定字体行为不改判。承接C05与N12文字能力消费 |
| N14-05 预览调试真实能力 | **DONE，有界验收通过**。P1。收敛MCP/UI/SDK描述与实际原生支持；交付有界Tick调试、失败定位和回放路径。未实现的断点/watch/保状态热更不得继续宣称可用 | 普通项目触发编译错误、玩法错误、暂停/步进、重启和输入回放；位置不可得时明确标记。声明支持的命令必须有消费者与负例；不支持项明确拒绝/不误导。保留单一owner和失败退休。承接C12-A1功能部分 |
| N14-06 保存恢复与失败退休 | **DONE，有界验收通过**。P1。完整游戏状态和资源恢复、事务重开、真实取消中间态补证；复用已实现失败构建清理 | 保存后退出进程并重开，恢复场景/玩法/动画/UI及完整资源画面；损坏/修订冲突不安装半成品；必须观察blob未写完再取消、确认child close及临时输出清退；未命中仍NOT_CAPTURED。承接C04-A2、C11-A2，长尾归性能 |
| N14-07 完整游戏离线交付 | **DONE，有界验收通过**。P1，汇总其余九项。同一制作样板由保存源构建Development/Release，在无项目源目录运行和重建 | 包内依赖/资源闭包、目标/版本/来源hash真实；独立启动、输入、游戏目标、切场景、存读档与退出，并覆盖新运行合同的状态/实例/暂停；构建失败后重试无污染，三桌面普通路径按目标绑定，完整GUI证据另记。签名/安装/认证不从portable成功推导。承接C12-A2、N09功能部分 |

制作轨保持原任务身份及21条验收，不将运行语义实现塞入制作命令层。03／06最终集成增加08／09／10前置，04／05增加10前置，07汇合其余九项；没有新合同依赖的编辑/资源准备可先行。每次实施前冻结对应失败与断言，替换后清退实际被替换的旧入口，验证普通Player／Studio路径。完整Electron制作证据与运行服务证据分别记录。

## N14 运行轨：合同、状态与验收

完整版本、预算、顺序、失败处理和实施位置见[运行侧合同](contracts/N14-RUNTIME-GAMEPLAY.md)，该文及各实施合同记录ADR 0035的运行语义补充；08/09/10原合同完成，N14制作集成已有独立证据；未实现组合由N15承接。

| 任务 | 有界工作与主要状态所有者 | 独立验收 |
| --- | --- | --- |
| N14-08 场景与状态交接 | P0；新游戏/继续/重开/读档分明，单个在途替换、共用16条邮箱、显式schema声明1–256个标量，定义/值/交接各≤64KiB且服从更小预算；嵌套schema和资源引用交接未实现。Application持票据，Runtime/World持唯一玩法状态；原无载荷切换、精确存档版本、在线/regions拒绝保持 | 两场景携带指定进度，重开/新游戏初值，退出后读档；超限、旧代、重复完成、取消、来源冲突和安装失败；新旧普通Player/Studio路径与退出退休 |
| N14-09 行为实例生命周期 | P1，依赖08；共享定义/VM，实例状态和代际在World；定义≤原256，实例≤256且服从更小预算，待生命周期记录≤256并共享原字节/结构预算。初始化、启停、退休和恢复有确定顺序；Behavior/1与getState旧义保持 | 多个同类动态实例独立；父子次序、禁用/卸载/同ID重建/旧引用；预算和权限失败；读档不重复初始化/效果，Guest不配合退出也能退休 |
| N14-10 游戏暂停与输入路由 | P1，依赖09；Application保留调试/OS控制暂停，Runtime TickState持游戏暂停与gameplayTick；仅control/gameplay两域、速率0/1。Interaction持派生路由/按下态/显示身份，Systems冻结声明的玩法领域推进 | 菜单继续交互，玩法物理/导航/动画/音频时钟冻结；多来源释放、失焦、旧帧点击、场景替换、暂停读档、事件饱和和重放；调试/OS恢复不误解除游戏暂停，恢复无穿透/粘键/追赶 |

运行轨顺序08→09→10；08基于已完成N12底座即可开始，不依赖完整人物02或真实制作入口修改。默认总顺序01→02→08→09→10→03→04→05→06→07，N14十项已完成原合同验收；N15-03是下一计划项，N09-01保持未启动；运行与完整制作仍分别判定。运行纵切采用来源冻结的普通项目，不能替代制作轨从实际界面完成创作；制作界面成功也不能代验运行合同。

三项均按A1合同/准入、A2语义/失败/恢复、A3普通路径/兼容/退休分别验收。覆盖Windows、Ubuntu、macOS受支持Player与Studio NativePreview及适用无头；无法运行的目标独立NOT_RUN。移动/Web已有子集及不支持断言保持，新合同未接入时明确拒绝，不自动扩展平台。原来源、测试身份、断言和失败保持，性能与设备不得由功能PASS提升。

## 独立账目与过时状态修正

1. **保留代码缺口但暂停外围施工**：非Windows剪贴板/手柄/相机、Web/移动新增域、XR、厂商端口、完整辅助编辑等。用户明确没有可用手柄；不将无设备写成代码完成，不自动等待设备再推进游戏主线。
2. **环境NOT_RUN**：iOS系统中断、Mac外部AX、XR/厂商SDK/设备等保持原归属；它们不能掩盖未实现代码，也不是本轮文档检查失败。
3. **性能与设备资格**：N08-09稳定60Hz/输入延迟、N08-01/03内存长时、C11启动/恢复/保存长尾、GPU原7 PASS/1 FAIL、真实DPI/输入/听音/第二设备及发行矩阵继续独立。可玩闭环PASS不提升这些资格。
4. **原检查失败**：CA01记录的TS4、225 ignored及历史SDK哈希/静态矩阵失败均保留，TS4与Control失败已复验并保留，其余未重新资格验收；功能通过不代表它们通过。
5. **修正文档而非倒改证据**：C13预算/大源已实现，完整人物功能由N14-02新证据验收；原C13历史登记保留且不再作为当前功能阻塞；C11失败构建清理已有限定PASS、blob取消未命中。C05小型UI/prefab真实编辑证据保留，同时不扩写为当前大型完整游戏资格。

原计划、旧验收及完整冻结证据保持可追溯。N14-07已完成原合同验收，后续为N15正常制作限制清理；不自动继续CA02或任何外围扩展。
