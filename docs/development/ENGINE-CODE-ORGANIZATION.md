# 引擎代码组织、实际迁移清单与实施顺序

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

N14-02实际落点、职责及清退见[完整角色合同](contracts/N14-02-CHARACTER-AUTHORING.md)，证据为`artifacts/engine-product/N14/02-character-authoring/acceptance.json`。Host按核验来源选择既有有界制作profile；Studio修正完整资源审阅、大文档读取与原始动画GLB分类，保持旧格式/预算/来源与批准门禁。完整9部件、10图片、4clips及普通Player/Studio、存读档/重开/回退/退休通过；2669项原生源码未改，不新增Servers/Platform状态或推导性能资格。

N14-01实际落点与清退：[交接合同](contracts/N14-01-SOURCE-HANDOFF.md)。DocumentSession持草稿/代际/回执，协调器持单次操作，Host核验路径/hash并沿原Compiler准备；普通按钮直发分支已清退，运行独占不再误拦截制作保存。Windows Electron10、普通新建2D/3D双Host4及导出Player2通过；TS4与Control夹具预算失败保持，后者恢复旧registry亦复现。目标环境、性能和设备资格独立。

## N14 运行侧原规划位置（历史；现状见文首与各项合同）

| 任务 | 复用与调整位置 | 责任拆分及退休 |
| --- | --- | --- |
| 08 场景状态交接 | application execution/install、persistence/candidate、replacement；runtime scene/persistence；SDK/Compiler | 票据与候选归Application，玩法初值/交接结果归World；统一实际重复的协调路径，不重建Storage/World |
| 09 行为生命周期 | runtime behavior/calls/binding、scene/execution；world scene/native_components；script-quickjs；SDK/Compiler | 共享代码与实例状态分开，生命周期在Runtime调度；替换的临时绑定/重复调度逐项登记清退，旧Behavior/1保持 |
| 10 暂停输入 | application lifecycle/schedule；runtime execution/systems；interaction；presentation ui/views；player host | 控制暂停、玩法暂停和路由各归原owner；只清退被新合同实际替换的重复分支，Host保留端口接线 |

完整仓库路径与合同见[N14运行侧合同](contracts/N14-RUNTIME-GAMEPLAY.md)。以上记录实施前目标位置；各项实际迁移和验收见唯一计划及合同。实施时依据实际调用登记迁移/清退并验证普通路径。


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
历史N11实施指令（2026-11-11，仅适用于已登记N11范围）：用户已授权从 N11-01 冻结实际职责/依赖/行为基线并按计划逐步重构，普通路径验证后清退旧实现。当前施工与验收状态以唯一计划的 architectureRevision.currentTask 和各项证据为准。原 C11-A1 交付和 N08-09 性能资格保留独立归属，验收只按新证据更新。

更新：2026-11-11。依据 [ADR 0035](../architecture/0035-layered-engine-composition-servers-platform.md) 与[完整目标架构](ENGINE-MAINLINE-ARCHITECTURE.md)。N11 已获实施授权；以下目录和类型为目标，实际迁移与验收逐步登记到唯一计划。已有 N10/C 系列能力和证据按原来源保留，不能把历史搬迁重复登记为新工作。

规划审计复核了下列 21 个模块的 73 个实际源码锚点，路径/内容 SHA-256 登记在唯一计划的 architectureRevision.layeredTarget.sourceAudit；这是规划时的源码定位。N11-01 的实际字段、消费者、容量、原断言和同源运行基线另见[冻结合同](contracts/N11-01-LAYERED-BASELINE.md)及其证据，不将本清单误作穷尽的逐符号清退报告。

## 目标目录和命名

```text
sdk/game-sdk/                          唯一公开 SDK；内部后端句柄不外露
studio/{compiler,runtime-host,...}/     内容准入、创作工具、原生启动/外部控制
crates/
  engine-core/                        稳定 ID、数值、错误和预算
  engine-world/                       唯一世界存储、索引、关系和实例成员
  engine-script-quickjs/               VM、沙箱、基础受控绑定
  engine-runtime/                     唯一 ai-game-runtime
    src/{admission,scene,behavior,systems,execution,commit,persistence}/
  engine-application/                 GameSession：装配/生命周期/替换控制
  engine-presentation/                提交投影、View、派生 UI/音频绑定
  engine-interaction/                 输入、动作、焦点、可见 UI 命中
  ui/                                 纯 UI 布局/几何算法
  ui-host/                            独立 UI 协议进程，组合 UI 与 Text
  servers/
    physics/                          保留原包身份，迁入真实求解器实现
    navigation/                       地图/路径查询，运行集成不在此
    animation/                        CPU 评估/采样与内容解释
    rendering/                        RenderScene/通道/材质/GPU 资源策略
      src/gpu_wgpu/                   私有图形实现，不向 SDK/runtime 暴露
    audio/                            播放/混音/游标
    text/                             字体/排版/CPU 字形
    resources/                        通用读取/内容版本/CPU 租约
    storage/                          存档容器、I/O 作业及结果
  platform/
    api/                              中立设备/OS 契约
    drivers/
      src/{window,input,graphics,audio,files}/
      wait/                           现有 ai-game-platform-wait 迁入
  player/
    src/{entry,bootstrap,host,diagnostics}/  程序入口、OS 执行适配和报告
```

这是最终归属，不要求一次创建全部 crate，也不与线程一一对应。现有 ai-game-physics/navigation/animation/platform-wait 等包优先保持身份，先移动真实实现再调整 workspace 路径。新领域库第一次提取时必须含真实状态和普通消费者，登记 ADR 0029 与实际门禁；禁止空库、包办转发 facade 和永久旧路径重导出。

统一使用 `servers`（领域服务）与 `platform/drivers`（设备适配）。运行域的 Driver 改称 System；运行权威已迁为 runtime::execution::WorldRuntime，应用层才使用 GameSession。测试身份、错误码、存档标签不会因内部改名自动改变；公开语义变化另行版本化。

## 目标生产依赖

| 模块 | 允许依赖与端口定义 |
| --- | --- |
| core / world / guest | core 不依赖产品域；world 仅 core；guest 为 core/world，后端 SDK 绑定仍由 runtime 实现 |
| runtime | world、guest、模拟 Server API、core；自己的 admission/input/commit/persistence 契约 |
| physics / navigation / animation | core 和登记的第三方/纯计算；不依赖 world/runtime/platform/应用；资源获取通过自有输入/租约 |
| platform/api | core 与中立设备类型；不依赖任何 Server、应用或实际 Driver |
| platform/drivers | platform/api 与已登记 OS/设备库；不知道游戏对象、提交或领域服务 |
| resources | core、platform/api；不反向依赖所有解析消费者 |
| rendering | core、resources、animation、text（旧 HUD CPU 扫描线）、platform/api；私有 wgpu 图形依赖单列登记 |
| text | core、只读资源契约/数据；不依赖 GPU、OS、ui、runtime |
| audio | core、resources、platform/api；私有第三方音频算法适配单列登记 |
| storage | core、platform/api、必要通用资源契约；只接受自有载荷/容器，不解释 World 或 Presentation 内部 |
| ui | core；文字度量作为明确输入，不反向依赖 TextServer/Rendering |
| ui-host | ui、text；仅独立进程协议/装配，二进制名与协议不变 |
| interaction | core、runtime 输入 DTO、ui；可见命中端口在本域，不依赖具体 Presentation 实现 |
| presentation | runtime 提交 DTO、输出 Server API、animation、resources、ui、interaction 可见视图 DTO；无 world/guest 实时引用 |
| application | runtime、presentation、interaction、服务 API 与构造端口；无需导入 world/VM 内部存储 |
| player | application、具体 drivers、必要配置/观察 DTO；bootstrap 注入实现 |
| Studio | 编译/创作/外部控制适配；保持当前 TS 领域边界，不持 Rust 运行世界 |

接口定义区分两层：Server API 由领域拥有；设备/OS API 归中立 platform/api，由 Driver 实现。应用通过具体构造连接端口；不是平台反向导入 rendering/audio 的业务端口。生命周期所有权与执行所有权分开，控制句柄不授予可变内部访问。

依赖图为目标，不自动修改现有 ADR 0029/Cargo guard。模块内同时检查可见性、显式导入和类型穿透，禁止用 `use crate::*` 或扩大 `pub(crate)` 隐藏边界。JSON 留在不可信准入/进程传输/诊断边界，普通内部热路径使用类型化数据。

## 逐模块实际起点、迁移位置及职责拆分

路径从仓库根起算。已迁移项的当前路径随实现更新；规划时原路径及 SHA-256 留在 sourceAudit，目标路径不作已实现声明。每项“清退”必须在实际消费者改接后执行，并在验收中保存旧字段/调用的删除证据。已退休的 native_display_preparation 等历史文件不重新列为起点；仍存在的 native_* 按生产、测试、诊断逐项判断。

### M01 应用 GameSession · N11-11（已迁移）

- **实际位置**：`engine-application/src/{session,replacement,schedule}.rs` 拥有应用控制；`execution/`、`source/`、`output.rs`、`persistence/` 拥有执行/准入/输出/恢复组合。
- **职责拆分**：GameSession 只协调控制，ExecutionOwner 组合一个 WorldRuntime 与 Presentation；领域算法和资源仍属于 Runtime/Presentation/Servers。具体 OS/线程/Files 留 Player。
- **状态**：应用持冷替换阶段/票据、终态和回执；执行 owner 持唯一运行实例、已准入来源及派生投影，不复制玩法权威。冷修复 DTO 有原预算约束；普通 Tick 不经过 GameSession。
- **清退/验收**：原 NativePlayer、session_replacement、native_schedule、源准入和 output 实现删除，GameHost 的已接管字段删除。31 个旧文件逐项映射见 [N11-11 合同](contracts/N11-11-APPLICATION-SESSION.md)。

### M02 WorldRuntime · N11-08

- **实际实现**：`execution::WorldRuntime` 接替原 GameSession，`execution/plan.rs` 持原阶段/许可；`admission/` 持 NativeProgram 准入，`commit/` 持身份值和连续性校验。`native_execution` 保留共享事务内核，`native_session` 保留原进程协议适配器；没有新增会话或逐 Tick 转发层。
- **状态**：WorldRuntime 管理身份、输入顺序、待消费外部结果、失败及恢复候选；其内核持唯一 World、TickState、Behavior 执行器与 Systems。逻辑 RNG/事件/每系统状态仍在原 TickState。
- **清退**：旧 `session/`、`native_program.rs`、`native_program/`、`commit_identity.rs` 已移除；所有 Rust GameSession 消费者迁移，无同义类型/重导出。
- **验证**：原阶段、事务与失败断言保留；本轮逐步证据见 [N11-08 合同](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)，唯一计划记录最终资格。

### M03 World / Scene Composition · N11-08

- **实际实现**：不可变 SceneDefinition/SceneObjectDefinition 位于 `world::scene::definition`，沿原准入 registry 共享；实例成员、代际、派生 owner 索引与变更日志在同一 World。原 Prefab 克隆算法仍是一份实现。
- **接口与准入**：Runtime `scene/` 提供版本化 source 与 scoped `ctx.scene`；编译器加载原 Prefab 文件并独立校验选定定义。实例化/卸载经原 World 结构队列和回调安全点，Host 不持成员表。
- **关系**：成员决定卸载范围，ObjectGraph 继续决定 transform/enabled/visible/order，业务弱引用只持实例/代际/局部对象 ID。卸载后 resolve=null，同 ID 重建不复活旧引用；跨实例子树阻止越界卸载。
- **边界**：whole-World 存读档保留成员；不准入分区成员保存、受引擎保护组件或同 ID 物理 Prefab 的 CPU 场景实例。CPU 实例可与物理 World 共存；不能省略 Physics 生命周期。
- **清退/验收**：不创建 SceneTree、第二 World 或逐 Tick 全量副本；原 instantiatePrefab 与未选择项目保持原语义。

### M04 Behavior / RuleExecutor · N11-08

- **实际实现**：`behavior/{mod,calls,system_cost,binding}.rs` 持原 RuleExecutor 和唯一回调调度；VM/基础组件绑定继续归 Guest，后端 SDK 绑定仍在 Runtime Systems。
- **版本化绑定**：`native-object-behavior/1` 将已有 schedule entry 绑定对象；缺失/有效 disabled 的对象跳过模块实例化与回调，事件之间重新检查。visible=false 不停止逻辑，未绑定系统保留全局行为。
- **状态/权限**：不可变绑定表只读共享；事件和 FixedUpdate 共用 VM、顺序、超时、writable、namespace 及结构预算。绑定不增加写权限。getState 按 schedule entry 保存，目标暂时不存在也不清空；实例状态放 World 组件，模块局部量每 Tick 重建。
- **清退/验收**：旧 `native_execution/{control,calls,system_cost}.rs` 已删除；defineBehavior 工厂仍为纯声明，只有显式版本选择才赋予对象语义，SDK/编译器/模板和普通调用一起验收。

### M05 World Systems · N11-03

- **当前**：N11-03 已将 SimulationSystems、PhysicsSystem、NavigationSystem、AnimationSystem、AudioSystem 及领域绑定迁到 Runtime 的真实同级模块，本步验收通过；导航经物理意图衔接。代码：[crates/engine-runtime/src/systems/mod.rs](../../crates/engine-runtime/src/systems/mod.rs)、[crates/engine-runtime/src/systems/physics.rs](../../crates/engine-runtime/src/systems/physics.rs)、[crates/engine-runtime/src/systems/navigation.rs](../../crates/engine-runtime/src/systems/navigation.rs)、[crates/engine-runtime/src/systems/animation.rs](../../crates/engine-runtime/src/systems/animation.rs)、[crates/engine-runtime/src/systems/audio.rs](../../crates/engine-runtime/src/systems/audio.rs)。
- **迁往**：`crates/engine-runtime/src/systems/`。
- **拆分**：运行域 Driver 改为 System；ECS 同步/映射/阶段写回留此，通用求解/评估归 Server。
- **状态**：对象到后端绑定、待执行命令、权威动画/音频控制时钟；后端私有状态由 Server 持有。
- **清退/验收焦点**：Server 不导入 world/runtime；导航不反向依赖物理服务实现；删除旧重复写回。

### M06 Presentation / Views / UI 投影 · N11-09

- **实际实现**：`engine-presentation/src/read_model.rs`、`projection/{mod,cache,packet,animation,sprites,components3d,camera2d,prepare,pose}.rs`、`frame.rs`、`snapshot.rs`、`delivery.rs`、`views/mod.rs`、`ui/`、`audio/`。原 Player visual、UI/音频投影、3D/相机转换和输出值实现已迁出，旧文件清退；对应映射在本步合同。
- **拆分**：`ProjectionCache` 是组件到显示行的派生转换缓存；Rendering 的 RenderScene 是绘制领域/GPU owner。N11-11 已将 Publisher 迁入 Application，可靠通道/线程适配仍在 Host，跨边界只传已提交自有数据、不可变租约和冷观察/读取能力。
- **状态**：共享读模型/投影绑定/可见最新值游标属于 Presentation；View 独占标识、视口、DPI/UI、本地显示提交，多个 View 可共享同一个捕获对象，不推进 World。
- **当前验收**：两个切片普通双端各 51/51；原断言/测试/失败完整保留，新增双 View 实际 GPU 纵切通过，41 个旧文件清退；本步迁移已限定验收，性能资格独立。

### M07 Interaction / UI 基础 · N11-09

- **实际实现**：`engine-interaction/src/ui.rs` 保留实际显示的命中几何版本/焦点/捕获；`ui` 保持纯布局与状态算法；Presentation `ui::{layout,legacy,styled,context}` 接管显示准备/Painter/派生行，普通 Host 经 View 调用。
- **拆分**：Platform 提供标准事件、窗口和文件能力；Host `ui_host.rs` 留窗口查询、可靠动作交付、安装/退休。字体/排版/CPU 字形归 Text Server，图集与 GPU 上传归 Rendering；无 live World/VM 进入投影。
- **状态/顺序**：准备结果不授予命中；只有实际呈现完成才安装 Interaction 的 owner/version，跨 View 或过期显示版本仍按原错误拒绝，玩法 UI 权威状态仍由 Runtime 复核。
- **验收焦点**：独立视口、焦点/捕获和实际显示版本；冻结全量 oracle、可靠 UI/声音/释放、失败会话和旧实现清退。

### M08 PhysicsServer · N11-03

- **当前**：N11-03 已将实际 Rapier 2D/3D 常驻世界、查询、角色运动与检查点迁入 Server，本步验收通过，原失败单独保留。 代码：[crates/servers/physics/src/lib.rs](../../crates/servers/physics/src/lib.rs)、[crates/servers/physics/src/queries.rs](../../crates/servers/physics/src/queries.rs)、[crates/servers/physics/src/character.rs](../../crates/servers/physics/src/character.rs)。
- **迁往**：`crates/servers/physics/`。
- **拆分**：保留算法/包身份，移动真实实现；World/ECS 绑定留 M05。
- **状态**：刚体、形状、求解器、接触缓存与实际后端 checkpoint。
- **清退/验收焦点**：旧 crate 路径/模块转发删除；求解阶段权威写回、回放和原失败语义保持。

### M09 NavigationServer · N11-03

- **当前**：N11-03 已迁入实际 Recast/Detour、常驻地图/请求/follow，本步验收通过；不由源码存在推导动态障碍完整支持。 代码：[crates/servers/navigation/src/lib.rs](../../crates/servers/navigation/src/lib.rs)、[crates/servers/navigation/src/follow.rs](../../crates/servers/navigation/src/follow.rs)。
- **迁往**：`crates/servers/navigation/`。
- **拆分**：路径/地图版本与查询留服务；Physics CharacterCommand 的编排留 M05。
- **状态**：地图、请求 token、路径状态及结果版本。
- **清退/验收焦点**：生产依赖不新增 navigation→physics/runtime；原静态来源限制继续拒绝。

### M10 AnimationServer · N11-03

- **当前**：N11-03 已将采样/混合/控制器等算法迁入 Animation Server；N11-04 已将通用 CPU 源/模型缓存实现迁入 Resources，领域内容适配现由 Rendering content/CpuContent 持有、GPU 缓存由私有 DeviceResources 持有；本次不改变 Animation Server 的权威时钟或算法边界。 代码：[crates/servers/animation/src/lib.rs](../../crates/servers/animation/src/lib.rs)、[crates/servers/resources/src/source_cache.rs](../../crates/servers/resources/src/source_cache.rs)、[crates/servers/resources/src/model_cache.rs](../../crates/servers/resources/src/model_cache.rs)。
- **迁往**：`crates/servers/animation/`、`crates/servers/resources/src/{source_cache,model_cache}.rs`、`crates/servers/rendering/src/content/animation_resource.rs` 与私有 `gpu_wgpu/animation_*`。
- **拆分**：通用采样/控制器与只读资源解释归 Animation；视觉 GPU 蒙皮/绑定归 Rendering；权威时钟归 Runtime。
- **状态**：分别属于权威/显示上下文的评估缓存；共享不可变源，不共享可变推进时钟。
- **清退/验收焦点**：算法存在不等于 SDK 可用；按内容版本复用，不能设备换代清空所有 CPU 内容。

### M11 RenderingServer · N11-05

N12-10更新：`features.rs`独占冷功能选择、降级和视口预算；`feature_guard.rs`只在冷构造/目标重建收集GPU错误。Platform新增中立Facts；Application/Compiler验证目录同档案；原Imaging/Spatial继续独占历史/目标。RenderOwner只缓存冷语义报告用于窗口状态，恢复时清空并重新发布，无每帧适配器查询或JSON档案复制。原HDR/cube条件收敛到唯一合同验证，旧未选择内容仍走同一原管线。详见[N12-10合同](contracts/N12-10-RENDERING-TIERS.md)。


- **当前**：完整 RenderingServer/RenderScene/ScenePipeline、资源策略、角色 GPU 生命周期已迁入实际 Rendering crate，旧 Player 算法和所有者删除。
- **位置**：`servers/rendering/src/gpu_wgpu/{service,renderer,render_pipeline,render_resources,device_recovery}`；领域 CPU 内容在 `servers/rendering/src/content`；上层由 `engine-presentation/src/projection/` 持场景/准备/姿态投影，Player 保留 `render_service_owner.rs` / `render_output.rs` 的线程/设备消费适配。
- **职责边界**：Server 接受已提交绘制数据，持绘制缓存/材质/LOD/通道/上传/退休；Resources 持通用 CPU 任务/租约；Platform 持设备和实际完成；Presentation 持 View/提交匹配/UI 准入/调度。
- **调用**：`install_shared` → `replace_scene`/`render_frame` → `poll_recovery`/`retire`，同 owner 直接借用。Renderer 字段、25个后端模块别名、visual render/resources 与 raw 构造均私有；公开 data 只提供逐项登记的数据/CPU操作，工具走 diagnostics，测试检查接口仅 dev inspection 启用。源码声明/条件属性负例与51项真实release编译正反例共同验收（保留原35项，新增16个方法负例）。
- **验收**：保留原断言/失败/ignored；普通双端、GPU 像素/生命周期、依赖与私有访问验证见 N11-05 合同。N08-09 与 C11-A1 资格独立。

### M12 TextServer · N11-06

- **当前实现**：`ai-game-text` 的真实 TextServer 持 CPU alpha8 LRU；字体验证、断行/省略和字形定位已迁入同一 Text crate。旧 HUD 的 Noto 扫描线缓存是另一个明确的旧行为策略，同属 Text。
- **位置**：`servers/text/src/{font,flow,run,server,legacy,project,shaping,project_flow}.rs`；中立数据/度量端口在 `engine-core/src/{text,text_project}.rs`，字节租约在 `servers/resources/src/bytes.rs`；UI 保留 `ui/src/document_v2`；独立协议进程在 `ui-host/src/bin`；Rendering 图元适配在 `servers/rendering/src/text/legacy_draw.rs`，纹理/上传在私有 `gpu_wgpu/ui_raster_v2.rs`。
- **调用**：Presentation / UI Host 在冷创建时注入 `ai_game_text::select_metrics`，由 Text 选择字体及 Metrics；UI 只在原节点失效路径获取 DisplayLayout/高度值并保留 Arc。Painter 持每实例 TextServer 与文本绘制租约；Rendering 只消费不可变 Glyph 和弱来源。
- **状态**：Text 持字体 OnceLock、UI2 字形/字号/DPI/generation 键和 2048 项/32 MiB alpha8 预算；UI 持布局/命中及逐节点测量结果；Rendering 独立持 256 MiB GPU 纹理预算和设备代际。旧 HUD 继续 512 项整体清除策略，不能假称与 UI2 合并或获得同等预算保证。
- **依赖**：UI 生产只有 Core，Text 只有 Core 与登记的 CPU 库；UI 仅 dev 整合测试引用真实 Text。UI Host 组合两者，Rendering 的旧 HUD 适配单向依赖 Text；Text 不依赖 UI/Rendering/Platform/World/Host。
- **N12-04更新/限制**：项目UI由catalog6/bundle4明确选择Fonts，布局和Painter共享Metrics上下文与定位字形；Text持不可变face/variation、显式回退、基础水平OpenType/BiDi和簇映射，CPU键不依赖GPU代际。旧版本仍按上文N11-06策略运行。N12-05已接入atlas packing/字形范围/批量上传与完成租约；192 DPI实机及高级排版未验收。见 [N11-06合同](contracts/N11-06-TEXT-SERVER.md) 与 [N12-04合同](contracts/N12-04-PROJECT-FONTS.md)。

### M13 AudioServer · N11-07

N12-09更新：显式audio/3在同一Audio Server新增`buses/effects/graph`，独占有界路由、滤波历史、立体声像和PCM游标；`stream`选中图流，`output`协调许可/参数/退休。Runtime新增`systems/audio/graph`只做意图准入，不依赖Audio；Presentation向Audio交付提交行，Platform端口未改。下列原N11算法说明继续适用于旧版本，新选择已替换逐声部合成总线增益。详细状态、预算和清退见[N12-09合同](contracts/N12-09-AUDIO-ROUTING.md)。

- **实际所有者**：`servers/audio/src/output.rs` 的 `AudioServer<D,C>` 持已接纳播放状态、声部启动/停止/增益、播放尝试账本与 `AudioResidency<C>`；`state/state_v2/source` 保留原校验、空间增益和声部时钟算法；`device::Controller` 持选中设备代际、取消/恢复与真实退休规则。
- **CPU 资源**：`decode/master/wave/residency` 管解码、PCM 内容与共享预算租约，保留 64 MiB 单 PCM、256 MiB 总租约和同内容去重。CPU 作业经 Resources 原池调度，冷文件操作经 `AudioContext::Files` 注入 Platform API；设备重建不能替代内容失效。
- **混音**：`stream.rs` 持 V2 批量声音或旧版 Sink 控制，私有 `backend/rodio_cpu` / `backend/mixer` 适配原 Rodio 算法；公共端口只使用中立 PCM。混音器发布源前由所有者分配 current/scratch 存储，回调不扩展混音容器；声道/采样率转换和旧版 5 ms 控制采样不改写。
- **World / Host 保留**：Runtime AudioSystem 继续持权威 Tick/组件/检查点；`engine-presentation/src/audio/` 已拥有提交投影，`engine-application/src/source/audio.rs` 拥有源格式准入；Player `audio/{direct,port,port_direct,device_session,service,assembly}` 保留可靠次序、原线程/邮箱/5 秒期限与设备装配。这些是装配/交付职责，不能整体迁入 Server。
- **依赖**：Audio 生产仅依赖 Core、Resources、Platform API 和登记的 CPU 库，不依赖 Runtime/World/Player/Rendering/具体 Drivers。仅原 CPU 文件测试允许 dev NativeFiles。原内容作业观测由 Host 注入，保留统计上下文和完成通知。
- **验收**：全部原断言/测试身份与失败必须保留；精确迁移清单在 `artifacts/engine-product/N11/audio-migration-map-01.json`，最终证据与未验证范围见 [N11-07 合同](contracts/N11-07-AUDIO-SERVER.md)。

### M14 ResourceServer / CPU 内容 · N11-04

- **当前**：`ai-game-resources` 已有真实共享 Pool、ReadLane、精确字节 SourceCache 与 hash/容量 ModelCache；Player 的全部原读取消费者使用这一个实现。状态合同与最终验收见 [N11-04](contracts/N11-04-CPU-RESOURCE-LIFETIMES.md)。
- **位置**：`crates/servers/resources/src/{pool,read,context,source_cache,model_cache}.rs`；Rendering 内容适配在 `crates/servers/rendering/src/content/`，独立 GPU owner 和上传编排在 `crates/servers/rendering/src/gpu_wgpu/render_resources/`。
- **已拆分**：`CpuContent` 持有动画源/模型/selected 内容、mesh/texture ReadLane、内容会话版本、UI 弱源与探针 CPU 准备；`DeviceResources` 只持 GPU 绑定、预算、驻留、上传及依赖旧 GPU 的请求描述。领域解析/计费/诊断上下文通过静态类型适配，Resources 不依赖具体 Animation/Rendering/Audio 实现。
- **失效**：设备恢复保留整个 CpuContent；先取消旧 GPU 模板/上传请求，取消未完成的读取仍占槽；下一代 GPU 重新上传。内容版本、容量逐出和最终 release 保持原语义，静态上传后原本未保留的 CPU payload 不新增永久缓存。
- **清退**：原 `player/src/resources/`、`platform/resources.rs` 与子目录、根 source/model cache 和已迁移的 CPU 内容源文件删除；不保留旧模块转发。实际文件打开使用唯一 NativeFiles 端口。原缓存身份、断言、错误和设备失败按源绑定记录保留。

### M15 StorageServer / 恢复 · N11-10

- **实际位置**：`crates/servers/storage/src/{container,file_port,receipts,server}.rs` 与 `container/partitions.rs` 拥有容器/pack/顺序作业；`crates/engine-runtime/src/persistence/mod.rs` 拥有自有 SaveCapture/RestorePoint 和语义编码解码；`execution/persistence.rs` 保留会话捕获与提交输入。
- **组合位置（N11-11 更新）**：`crates/engine-application/src/persistence/{capture,candidate,jobs,delivery}.rs` 组合自有数据、来源准入、候选准备和可靠回执；`execution/{save,install,receipts,dispatch}.rs` 负责执行会话安装。Player `persistence/mod.rs` 只绑定具体 Storage Context/Files；Storage 的容器、作业及同槽顺序不变。普通字段保持私有，原测试仅经 inspection 观察。
- **附件**：Presentation 的 `visual/detached_history.rs` 继续持 `native-detached-history/1`；Host 组合原 version 6 包装，空历史仍使用旧版本。Storage 只作容器与 opaque pack 传输，不读取 visual/Runtime 类型。
- **状态/调用**：Runtime 持权威 World/solver/邮箱；Host 持捕获 Tick/来源、候选/安装控制、待交付结果；Storage 持有界作业通道与完成回执账本、槽租约和容器载荷；Platform 持真实 Files 操作。Host 注入 Context::Files 和默认关闭的原观测回调。
- **清退**：18 个旧文件已迁移删除，含整个旧 `player/src/storage` 实现及四个平铺会话文件，无转发。精确拆分见 `artifacts/engine-product/N11/storage-moves-01.json`；保留全部原断言和错误/预算/同槽顺序，验收见 [Storage 合同](contracts/N11-10-STORAGE-SERVER.md)。
- **顺序修订**：本次用户称 N11-08 的 Storage 对应原 N11-10。依托已有 GameSession 自有检查点和版本化 History，可在 N11-08/09 前独立完成；依赖 N11-02、N11-04，N11-08 的 Scene/Behavior 目标和 N11-09 的多 View 目标不改变。

### M16 Window / Input Driver · N11-02

- **当前**：N11-02 已将 winit 创建、设备事件标准化和坐标换算迁入实际 Driver；host 消费标准事件，保留 UI/动作/会话路由。代码：`crates/platform/drivers/src/window/mod.rs`、`crates/platform/api/src/input.rs`、`crates/player/src/host/mod.rs`。原 `player/src/platform/window.rs` 已删除；验收以 N11-02 证据为准。
- **迁往**：`crates/platform/api/src/window.rs`、`crates/platform/api/src/input.rs`、`crates/platform/drivers/src/window/`。
- **拆分**：原生窗口生命周期/标准设备事件映射归 Driver；焦点业务/动作路由与会话控制分别交 Interaction/应用。
- **状态**：窗口句柄、尺寸/DPI 与 OS 事件；不持 UI 树、玩法动作表。
- **清退/验收焦点**：host 不再解析原生输入细节；失焦释放/resize/close 的结果仍明确。

### M17 Graphics Driver · N11-02

- **当前**：N11-02 已将实际 wgpu device/queue/surface、健康状态和代际迁入 `crates/platform/drivers/src/graphics/mod.rs`；渲染格式/能力要求归 `crates/servers/rendering/src/gpu_wgpu/renderer.rs`，Host 注入诊断端口。原 `player/src/platform/graphics.rs` 已删除；M11 的场景渲染所有者也已迁入 Server。
- **迁往**：`crates/platform/api/src/graphics.rs`、`crates/platform/drivers/src/graphics/`。
- **拆分**：只提取设备创建、能力、取图/提交/呈现与真实完成；场景 Renderer 算法已在 M11 迁入 Rendering。
- **状态**：设备/Surface/在途提交/代际；不持 mesh/material/角色/LOD 语义。
- **清退/验收焦点**：保留必要 fence/同步和当前 third-party/wgpu-hal 修补；不把设备重建等同世界恢复。

### M18 Audio device stream · N11-07

- **实际位置**：`platform/api/src/audio.rs` 定义 EndpointInfo、Signal、StreamFormat、PcmStream、OutputStream 与 Backend；`platform/drivers/src/audio/{mod,wasapi,capture}.rs` 持默认流、选中 WASAPI 端点和独立回环采集能力。
- **责任**：枚举/端点识别、协商格式、原 CPAL/Rodio OutputStream 激活、错误唤醒、PCM 消费和实际流关闭。设备流每次只接收 Audio 组织好的持续 PCM，Platform 不保存声部 ID、Sink、播放计划、总线或 PCM 解码缓存。
- **状态与退休**：设备对象和原回调线程归 Driver；代际、恢复决策及取消许可归 Audio；进程期限监督归 Host。`retire` 只在原 WASAPI 流 worker 实际退出后返回；取消通知不能当作退休完成。
- **诊断**：Player 获得不暴露 CPAL 对象的 CaptureEndpoint，Platform 执行原回环与零样本测量流，Host 保留 32 声部/暂停/恢复/关闭实验和报告。人工听音、第二实体设备切换均不由回环结果推断。
- **清退**：旧 `player/src/platform/{audio,wasapi}.rs` 已删除，无转发文件；精确边界和证据见 [N11-07 合同](contracts/N11-07-AUDIO-SERVER.md)。

### M19 Files Driver · N11-02

- **当前**：N11-02 已将实际锁/限长读/同步替换/回收迁入 `platform/drivers/src/files.rs`；存档由 `servers/storage/src/file_port.rs` 保留错误码、原故障注入和观测，纹理普通读取经同一 NativeFiles 端口。原 `player/src/platform/files.rs` 已删除。
- **迁往**：`crates/platform/api/src/files.rs`、`crates/platform/drivers/src/files.rs`。
- **拆分**：OS 句柄/锁/读取/替换归 Driver；包内路径授权、内容语义、存档 envelope/哈希归调用领域。
- **状态**：文件/锁/实际 I/O 在途状态；不持游戏存档槽或资源目录。
- **清退/验收焦点**：所有受影响普通读取都经窄端口；坏档、越界路径、部分写、取消仍按原契约终结。

### M20 Wait / Wake Driver · N11-02

- **当前**：N11-02 已将原包逐字节迁入 `crates/platform/drivers/wait/`，保留 Windows Event/WaitableTimer 和有界通道；通知类型迁入 `platform/api/src/wait.rs`。旧 `crates/platform-wait/` 与 `player/src/platform/wake.rs` 已删除，无转发层。
- **迁往**：`crates/platform/drivers/wait/`、`crates/platform/api/src/wait.rs`。
- **拆分**：保留既有 ai-game-platform-wait 包身份并迁目录；只封装唤醒/期限等待，调度决策留执行所有者。
- **状态**：OS 等待句柄和通知机制；不拥有 Tick、游戏时间或线程拓扑。
- **清退/验收焦点**：runtime/world/guest 不新增等待后端依赖；无新线程、忙轮询或无界 FIFO。

### M21 产品入口 / 诊断 · N11-11（已迁移）

- **实际位置**：`player/src/{entry,bootstrap}.rs`；`host/{execution,dispatch,simulation_owner,preparation,persistence,application_ports}.rs`；`diagnostics/{execution,process}.rs`；既有 `studio/runtime-host/`。
- **职责拆分**：Host 保留 OS 事件、窗口、线程/传输、实际 join 和设备装配，类型化端口将控制注入 Application；环境选择/CPU/cycles 注入观察。Studio 不增加第二实现。
- **状态**：Host 持平台句柄、worker/control 句柄、消费者水位/首次呈现观察；应用终态和替换票据归 GameSession。未安装观察端口使用禁用值但允许后续 Host 安装。
- **清退/验收**：原根 native_player_worker/dispatch、native_simulation_owner、native_presentation_worker、native_persistence_window 和 native_player_process 已归位并删除旧文件。两切片普通双端各 51/51，真实控制生命周期与无头调用通过。

## 实施顺序与逐步验收

所有步骤都在唯一 ENGINE-PLAN.json 的 N11 milestone 中，三条验收分别为 `任务号-A1/A2/A3`。下面列推荐实施顺序；分支只表示依赖可独立，不预设并行开发或新增线程。

| 顺序 | 交付 | 前置 | 模块 |
| --- | --- | --- | --- |
| N11-01 | 冻结分层合同、依赖与迁移基线 | 无；先冻结本轮基线 | 全范围 |
| N11-02 | 中立 Platform API 与实际 Drivers | N11-01 | M16、M17、M19、M20 |
| N11-03 | 模拟 Servers 与 World Systems 分离 | N11-01 | M05、M08、M09、M10 |
| N11-04 | CPU 资源与 GPU 代际解耦 | N11-02、N11-03 | M14 |
| N11-05 | RenderingServer 接管场景与绘制算法 | N11-02、N11-04 | M11 |
| N11-06 | TextServer 与 UI / 字形 GPU 边界 | N11-04、N11-05 | M12 |
| N11-07 | AudioServer 与设备流解耦 | N11-02、N11-04 | M13、M18 |
| N11-08 | WorldRuntime、Scene 与 Behavior 组织 | N11-03 | M02、M03、M04 |
| N11-09 | Presentation 与 Interaction 收敛 | N11-05、N11-06、N11-07、N11-08 | M06、M07 |
| N11-10 | Storage、捕获与候选恢复拆分 | N11-02、N11-04（依已有自有捕获/附件提前） | M15 |
| N11-11 | 共享应用 GameSession 与薄 Player | N11-09、N11-10 | M01、M21 |
| N11-12 | 普通路径总验收与成本核对 | N11-11 | 全范围 |

N11-02 的图形提取仅分离设备上下文/完成边界，场景算法到 N11-05 才迁；若需要短期适配，N11-01 必须记录具体符号、消费者和由哪一步删除，不能把完整旧 Renderer 包在新服务里验收。每步普通入口仍只有一条有效主线。

### 任务验收标准

**N11-01 冻结分层合同、依赖与迁移基线**

- `N11-01-A1`：实际 Cargo/TS/模块依赖检查拒绝 runtime→设备、server→world/host、platform→领域语义；目标包的命名/路径在首次提取真实实现时登记，不给未知包整体放行。
- `N11-01-A2`：冻结普通入口的同源基线、失败/忽略身份、图像/事件/存档输出及阶段性能；记录 NOT_RUN 的设备条件，不能抹掉原断言或用历史 PASS 代替当前来源。
- `N11-01-A3`：选定现有输入→世界提交→实际输出纵切，逐字段记录 owner/版本/容量/退休；后续每步验收绑定旧字段/调用删除证据，禁止空 crate 或转发 facade。

**N11-02 中立 Platform API 与实际 Drivers**

- `N11-02-A1`：普通入口的窗口/DPI/失焦/resize/关闭、文件限长/锁/替换和等待唤醒使用新端口；host 不再解释原生输入细节，端口不存在 Scene/World/角色/Tick 语义。
- `N11-02-A2`：graphics 只拥有 device/queue/surface/代际/实际完成；保留当前 wgpu-hal 修补及提交复用同步；旧代设备结果被拒绝，CPU 内容不因 device generation 自动失效。
- `N11-02-A3`：新增依赖全部登记并通过针对性检查；普通双端适用生命周期及无头隔离通过；未具备的非 Windows/设备能力保持拒绝或 NOT_RUN，不以 stub 完成。

**N11-03 模拟 Servers 与 World Systems 分离**

- `N11-03-A1`：同一输入/种子/检查点下，权威组件、碰撞/导航/动画事件、阶段顺序和失败边界与冻结基线一致；求解器恢复按原实际范围验证，不以组件回滚替代。
- `N11-03-A2`：Physics/Nav/Animation Server 不导入 ECS/world/runtime/host；对象映射和物理导航衔接只在 Systems；动态姿态只有求解阶段权威与提交前写回。
- `N11-03-A3`：实际实现迁入 servers 路径，旧模块/转发删除；无重复权威动画时钟、逐 Tick 序列化或全世界复制；普通 SDK 的适用调用及无头运行保持。

**N11-04 CPU 资源与 GPU 代际解耦**

- `N11-04-A1`：相同内容版本在稳定暖态不重复读/解码；设备重建或兼容恢复可以复用有效 CPU 租约；变版本/最后租约释放/预算压力有准确失效和回收证据。
- `N11-04-A2`：取消/迟到读取/错误内容/包内越界/中途失败均终结且不发布半成品；资源请求与实际在途计费不丢失，不能将取消请求当已回收。
- `N11-04-A3`：Resources 不依赖 Rendering/Audio/Animation 的具体解析实现，GPU 语义缓存与 CPU 缓存分别有 owner/key/capacity/retire；旧重复缓存或设备代际清空 CPU 路径删除。

**N11-05 RenderingServer 接管场景与绘制算法**

- `N11-05-A1`：实际普通主画面/阴影/辅助视图/多材质角色的同镜头输出通过原图像与数值断言；材质/资源失败检查顺序、保守动画边界、预算保持。
- `N11-05-A2`：platform 不再包含场景选择/透明排序/材质/角色策略，Presentation 不穿透整个 Renderer；Rendering 独占 RenderScene/语义 GPU 缓存和退休，旧算法/缓存删除。
- `N11-05-A3`：冻结暖态中未变内容零重复静态上传/冷管线创建，局部变化只更新依赖；记录 CPU/GPU/分配/复制/P99/max 与取消/设备失效/实际完成后回收，不以减少画质抵消层开销。

**N11-06 TextServer 与 UI / 字形 GPU 边界**

- `N11-06-A1`：原断行、截断、缺字、字体版本、缩放和 UI 命中断言保持；真实普通入口文本/布局与冻结基线一致，192 DPI 未实测仍保持原暂缓。
- `N11-06-A2`：字体/文字不变暖态复用测量及 CPU 字形；只改变 DPI/字体/文本会准确失效相关项；图集换设备不丢有效 CPU 内容且无过期纹理租约。
- `N11-06-A3`：Text 无 OS/GPU/world/host 依赖，ui 与 text 无循环；原算法文件清退，新复杂 shaping/字体回退能力未实现时明确不可用。

**N11-07 AudioServer 与设备流解耦**

- `N11-07-A1`：可靠 play/stop/pause/一次性事件不重不漏，同身份回放与声音时钟/PCM 或既有游标断言一致；音频不以视觉完成为前置，普通双端确实走新服务。
- `N11-07-A2`：设备切换/断开、取消、旧代结果和关闭按实际后端终结；第二设备或人工听音未执行则明确 NOT_RUN，自动 PCM 校验不冒充听音资格。
- `N11-07-A3`：公共契约不泄漏 rodio Source/Sink 或世界类型；设备回调无文件解码/世界访问/无界分配；声部/解码租约/流各自回收，旧 owner/重复混音路径删除。

**N11-08 WorldRuntime、Scene 与 Behavior 组织**

- `N11-08-A1`：真实纵切验证至少两个实例的创建/引用/卸载、可保存状态和恢复；实例成员只在 World，原层级 enabled/visible/顺序语义保持或按明确版本迁移，跨实例引用释放可判定。
- `N11-08-A2`：对象 Behavior 与已有系统复用同一 VM/阶段/预算/权限；重放、结构变更安全点、隐藏持久状态与失败恢复有断言；若需 SDK 新语义必须同步版本、编译准入、模板和普通调用，不能声明类型即完成。
- `N11-08-A3`：所有 runtime GameSession 消费者改用 WorldRuntime；world 只依赖 core，guest 无后端 SDK 适配，Runtime 无设备依赖；删除旧同义入口且旧 SDK 不静默 fallback。

**N11-09 Presentation 与 Interaction 收敛**

- `N11-09-A1`：同一 World 的两个 View 使用各自视口/UI 上下文但不复制或再次推进世界；输入命中只用实际显示版本，旧 View/旧提交动作被按原规则拒绝或重校验。
- `N11-09-A2`：增量与冻结全量 oracle 在字段、顺序和适用字节上等价；可靠 UI/声音/释放不被视觉合并覆盖；Projection 无 live World/VM 引用，后续世界变化不污染已捕获输出。
- `N11-09-A3`：删除旧 visual/NativePlayer 转换与重复 RenderScene 缓存；普通路径无新增全场景转换/JSON/无条件等待；局部变化的 CPU/分配/拷贝和视觉结果年龄可测。

**N11-10 Storage、捕获与候选恢复拆分**

- `N11-10-A1`：保存捕获 Tick/来源明确；保存期间只传自有数据，同槽顺序/幂等/部分写/取消/损坏/迟到结果按原断言通过，实际 I/O 完成才报告成功。
- `N11-10-A2`：候选 World/必要求解器及输出准备后在规定边界安装；组件与求解器恢复分别核对；失败后禁止不安全续跑，不能把部分安装或外部写入说成已回滚。
- `N11-10-A3`：Storage 不导入实时 VM/world 或 visual 内部；可选显示历史以版本化自有附件组合且不作为玩法权威；旧捕获/恢复编排删除，普通双端存读档/替换/退出适用路径通过。

**N11-11 共享应用 GameSession 与薄 Player**

- `N11-11-A1`：Studio、独立 Player、适用 headless/工具调用同一引擎能力，无第二运行库或旧主线回退；启动/暂停/单步/恢复/换场景/关闭通过实际普通入口。
- `N11-11-A2`：替换票据只由一个应用协调者推进，所有实际资源由所属域退休；旧回调不复活终态，准备中取消/join 失败/输出失败有明确结果，设备回调不写世界。
- `N11-11-A3`：原 NativePlayer/GameHost 中已接管字段/算法/转发删除；GameSession 不含 RenderScene/混音器/World 副本或每 Tick 中转；lib/roadmap 仅在证据完成后更新。

**N11-12 普通路径总验收与成本核对**

- `N11-12-A1`：21 项迁移均有实际 owner/API/依赖/清退证据，受影响原用例与新增纵切通过；未完成能力、失败/忽略与设备暂缓逐项保留，不能靠新门面或测试专用路径完成。
- `N11-12-A2`：同硬件/构建/负载/画质/预算下分开报告冷启动、暖态、暂停恢复、存读档：CPU/GPU、分配/复制、解码/上传、P95/P99/max、输入因果、队列/退休；每个回退修复或按冻结规则明确判失败，不以平均 FPS 掩盖。
- `N11-12-A3`：普通 Studio/Player 与无头输出语义满足原断言；执行拓扑仅在实测支持时调整。N08 稳定60Hz/内存/60分钟、现行240FPS目标及设备/听音等各按原资格单独判断，未测仍 NOT_RUN/NOT_QUALIFIED。


## 状态、效率与退出条件

每步完成都需要“真实所有者 + 实际普通消费者 + 依赖检查 + 行为证据 + 旧路径清退”，不是文件数量或类型名称变化。缓存迁移同步 owner/key/version/capacity/invalidation/retirement/error；检查冷/暖态读取、解码、静态上传、分配和复制，不允许用逐层等价 DTO 转换抵消常驻优势。

N11-01 固定当前源码/二进制/负载/画质与原失败，后续变更按涉及范围复验。性能比较保留 P95/P99/max、启动/恢复/读档长尾及无法归因的部分；普通 Studio 与 Player 的完整语义和适用图像/声音输出必须覆盖。未变且来源/工具/覆盖仍有效的证据可以明确复用，不重跑无关全套。

对象 Behavior、多实例和多 View 是目标中需要实际纵切的新增组织能力，不能全部当成搬迁。原导航静态来源限制、动画SDK可用范围和非Windows/第二音频设备/192 DPI等未验收项保持原状态；基础复杂文字缺口由N12-04在明确版本内关闭，完整高级排版仍待N13-09。N11分层阶段未包含XR或摄像头接入；N13-08现已另行实施Windows采集与有界Media纵切，其他摄像头后端及XR运行实现仍未完成，见本页N13-08边界。

N11-01–04 已按各自来源证据完成；N11-04 的普通双端、CPU/GPU 生命周期和旧实现清退见 resources-acceptance-01。N11-05 完整 Rendering owner 已验收，下一项 N11-06 尚未开始。施工游标见唯一计划，currentDelivery=C11-A1 与性能游标 N08-09 独立保留。本文的目录说明不替代运行验收，也不清除原失败或设备欠账。

## 历史落地记录（保留原来源，不代表 ADR 0035 已实现）

以下记录原有验收及实际位置。出现 platform::renderer、visual、runtime::GameSession 等旧名称时，表示当时源码事实，不能覆盖上文的新目标边界。

2026-10-26 材质图首个纵切：图是 recipe/shared material 中的版本化创作数据，由 `studio/resource-validation/material-graph` 校验，模型发布原样保留其 GLB 元数据。`player/visual/material_graph` 在资源解码时独立验证并生成 WGSL；场景管线的 `mesh` 持有有界、按内容标识的设备管线缓存，复用已有网格编码与主视图／辅助视图。图不进入模拟或窗口输入处理，也不成为 Renderer 新分支。首版只覆盖不透明 PBR 的颜色、自发光和粗糙度；可视化节点编辑器、采样新资源、水面图与后处理图仍为后续范围。合同与验证见[材质图](contracts/MATERIAL-GRAPH.md)。

2026-10-26 原生渲染职责收敛：`player/platform/render_pipeline` 接管场景资源需求、绘制选择及普通主画面／阴影／辅助视图的通道依赖和编码。`preparation::SceneResources` 持有设备驻留资源、实例／材质绑定、动画准备状态及其预算与生命周期；资源服务继续负责读取、解码和准入。`selection` 借用已解析的网格与实例，执行逐子网格裁剪、透明排序和最终矩形分批，裁剪缓存归版本化实例所有。`shadow` 持有配置、投射物筛选与深度资源，`water` 持有水面识别、光学资源与通道声明。准备资源后仍先发布已验证姿态，再执行裁剪和编码；完整通道依赖经校验后跨窗口获取边界分阶段执行。

主 Renderer 保留设备接口装配、公共 GPU 对象、窗口目标、获取／提交、读回与诊断边界；不再持有独立的场景缓存字段，也不再展开资源需求遍历、裁剪排序、水面或阴影规则。场景准备只借用设备／队列／布局，动画和 UI 上传不再接收整个 Renderer。旧根 `water_scene.rs`、`shadow_depth.rs`、Renderer 资源方法与对应编排已清退。历史边界见[场景管线组合合同](contracts/RENDER-PIPELINE-COMPOSITION.md)、[阴影管线合同](contracts/SHADOW-PIPELINE-COMPOSITION.md)，本轮边界与验证见[场景准备状态归属合同](contracts/SCENE-PREPARATION-OWNERSHIP.md)。这是有界原生场景管线，不宣称完整通用图、插件系统或稳定 60Hz 资格。


### C11-A6 当前投影所有权（2026-11-07）

`visual::Projection`拥有视觉/姿态准备与快照；`ui::projection::Projection`拥有UI绑定、派生行与可靠待交付状态；`AudioProjection`拥有音频源、失效及失败终态。共享ReadModel只应用一次提交，NativePlayer保留装配、阶段与生命周期。

删除`native_ui_projection.rs`和`native_player_upload_source.rs`，实现分别进入`ui/projection.rs`与`visual/upload_source.rs`。NativePlayer的UI/audio更新、快照、控制器刷新和姿态准备转发已删除，消费者通过领域端口获取结果；不再由宿主修改领域内部字段。未新增库、线程或游戏专用分支。原断言、预算、版本和失败边界保留，运行证据及限定范围见[本轮报告](../../artifacts/projection-ownership-20261107/REPORT.md)。

### C11-A5 当前源码清退映射（2026-11-07）

以下记录实际代码归属与删除的旧路径，运行验收单独记录；不改变上方目标依赖与后续历史验收的来源范围。

| 原责任或耦合 | 当前所有者与清退 |
| --- | --- |
| `native_player_preparation.rs`、`native_player_restore_preparation.rs`、`native_player_scenes.rs`、`native_player_source_index.rs` | 算法和不可变状态迁入 `session_source.rs`、`session_source_restore.rs`、`session_source_catalog.rs`、`session_source_index.rs`；四个旧实现文件删除，存储直接消费新准入模块 |
| `NativePlayer` 内部 `Bundle`、场景 metadata 准入、保存源修订及来源地址计算 | 分别归源准入、catalog 和 index；运行对象仅提供当前选择和实时会话安装，不保留第二套算法 |
| 存储依赖 `native_player::diagnostic` | 共享错误映射归 `execution_error`；旧定义与反向内部依赖删除 |
| `render_replacement_pending/ready`、`render_refresh_resume` 与渲染回调重入安装 | `Replacement` 互斥阶段、版本票据和单槽延后投影；开始、完成验证与安装分开，旧字段和重入路径删除 |
| `storage::recovery` 的失败、恢复槽、请求尝试和恢复后继续策略 | 归 `Replacement`；存储只持有界请求/回执，在呈现修改前校验来源、安装时消费请求 |
| 只调用视觉 `close`，诊断控制句柄继续持有最后完整场景 | `close` 保留已提交结果排空语义；两个生产者 join 后最终 `retire` 取走载荷，后续发布/安装拒绝；可靠帧独立租约不被提前销毁 |
| 命令注册器与 Electron 桥接重复全量快照、所有结果驱动全量刷新 | `WorkspaceCommandResult` 声明刷新范围；注册器生成所需结果一次，桥接直接消费，Workbench 按范围更新；写入/历史与显式全量查询仍取新鲜结果 |

本次没有新增运行库、后台线程或游戏专用路径。预算、版本、取消、失败与实际退休边界见 [C11-A5 合同](contracts/C11-A5-SESSION-COMMAND-OWNERSHIP.md)。

## 8. 对应 N10 的实施顺序

| 任务 | 本步结构交付 | 本步清退对象 |
| --- | --- | --- |
| N10-01 | 冻结目标依赖与接口；实际运行会话掌握执行/提交，完成最小可执行纵切 | 新会话对全功能 NativePlayer 的转调依赖；已迁移权威状态的重复持有 |
| N10-02 | interaction 独立承担绑定、UI 交互、取消，runtime 保留准入与逻辑输入 | 窗口中的动作解释和重复输入状态；已替换输入桥 |
| N10-03 | control/systems 通过明确阶段访问运行态 | 脚本、运动、物理之间散落的协调与越域状态访问 |
| N10-04 | 一次提交形成类型化出口，各消费者独立交付 | 普通提交的窗口解析/广播、等价 DTO 和重复校验/转换 |
| N10-05 | visual 持续场景、姿态/UI/可见性与绘制；对应图形后端实际迁入 platform | NativePlayer 视觉字段、旧准备层、渲染对 GameHost 字段的依赖 |
| N10-06 | audio/resources/storage 及对应平台实现；按域完成生命周期 | NativePlayer/宿主剩余音频、资源、保存内部状态和已替代路径 |
| N10-07 | 两个普通入口统一装配，检查剩余调用，完成整体收敛 | 旧包办对象、临时适配、失效入口和重复普通运行路径 |
| N10-08 | 在以上代码边界内选择执行模型 | 被替代的执行适配；不得再因调度把领域状态集中回宿主 |

表中的库按实际迁移进度建立：图形后端可以在 N10-05 进入 platform，其他设备适配在 N10-06 继续迁入；不要求等全部平台能力完成才能交付某个领域。

过渡适配只接收明确的自有数据/已提交增量，必须登记所属任务、实际调用方和清退条件；不能持有旧包办对象并转发所有业务，不能新增每 Tick 全世界复制。已完成迁移的职责在该步就删除旧实现，N10-07 只收尾尚未切换的普通入口与剩余适配。

## 9. 如何判断代码确实简化

每项结构提交提供一份短的变更映射：`原文件/对象 → 新所有者 → 保留的接口 → 删除的旧字段/调用/适配 → 定向验证`。合入前核对：

- 一个可变状态只有一个修改边界，外部消费者只得到约定数据。
- 入口不包含解析、玩法、姿态、混音或渲染算法；宿主不再逐领域了解内部字段。
- 变更没有留下两份等价实现、永久兼容转发或第二套默认运行路径。
- 新功能有唯一归属；跨域依赖可由实际导入和 Cargo 关系检查，而非目录命名推断。
- 必要失败/容量/版本/退休处理仍存在，精简不以删除语义和行为为代价。

中心对象承担的领域数、跨域内部引用、重复转换与临时适配的减少是直接证据。代码行数只辅助说明，不能靠压缩格式或移动文件制造下降。拆库本身不证明性能提高。

本次文档维护只运行文档/计划一致性检查。实施时复用适用的既有基线，按实际改变的依赖、行为和预期收益做定向验证；没有新变更或待决问题，不重复运行性能矩阵。输入延迟、生命周期和稳定 60Hz 的产品义务继续保留，不能用结构检查替代其最终验收。


## N10-02 已验收的清退映射（2026-10-24）

| 原所有者/代码 | 当前所有者 | 本步清退 |
|---|---|---|
| GameHost 的声明、绑定解释、按下状态、指针动作、释放栅栏 | `interaction::actions::Actions` | 9 个分散字段及动作解释、释放补偿、恢复重采样循环 |
| `player/native_input_audit.rs` | `interaction::audit` | 原文件与 Player 内部模块依赖 |
| UI1/UI2 的 retained model、文档绑定、状态限制、焦点/捕获、交互统计 | `interaction::ui::Model`，复用 `ai-game-ui` 算法 | Player 的相应字段和输入/布局状态处理实现 |
| 最新布局直接改变命中目标 | 呈现成功返回的 `View`，由 Model 安装 | 普通原生路径的准备即命中行为 |
| 动作包无最终 UI 目标复核 | `GameSession` UI 输入准入 | 不带目标/版本的普通 UI 激活动作；重复序号的重复应用 |

Player 的 UI 适配仍负责已验证资源、字体诊断及 Painter 装配；渲染完成携带原视图凭据。已有 JSON 队列保持传输/诊断合同，设备输入端口使用 owned `DeviceAction`；这不宣称后续提交、服务和执行策略已经完成；控制与权威系统的独立验收见下节。

[验收及完整清退记录](../../artifacts/engine-product/N10/interaction-20261024/acceptance.json)包含源码、二进制、原用例与失败修复记录。普通 Player/Studio 各 7 项通过，168 个不同 Rust 用例通过（170 次成功执行），1 项原显式工程夹具忽略保持原状。原矩形快照命中只留在非原生隔离渲染夹具；普通原生 UI 已无此回退。


## N10-03 已验收的清退映射（2026-10-24）

| 原所有者/实现 | 新所有者 | 已清退内容 |
|---|---|---|
| NativeExecution 的 guest、systems、work、system_cost | `native_execution::control::RuleExecutor` | 原 VM/规则字段、规则校验与脚本遍历；原 root 不再逐个调用脚本 |
| NativeExecution 的 physics、navigation、animation、audio | `native_execution::systems::SimulationSystems` | 4 个后端字段、五个系统推进方法及根对象中的后端队列清理 |
| 根推进函数展开的各系统顺序与重复截止判断 | 冷构建 `plan::Plan`、消费式阶段许可；事务协调统一截止处理 | 5 段重复编排；每个系统接收阶段限定的世界/状态借用，不接收整个运行对象 |
| 失败收尾先尝试世界回滚再标失败 | 事务边界先置失败并回滚规则状态，再处理世界恢复 | 回滚自身报错后仍可能保持可推进状态的路径 |

这些模块位于唯一运行库的 `native_execution/` 内；未新增库、进程、数据序列化或逐 Tick 世界副本。冷启动/候选恢复与已提交观察继续经原运行库端口访问唯一所有者。Player 仍使用 GameSession，不取得 world/VM。N10-04–07 再迁移提交和输出职责，不能由这次权威推进重构宣称完成整个 NativePlayer 的拆解。

[验收与清退记录](../../artifacts/engine-product/N10/control-20261024/acceptance.json)：264 个 runtime 用例、57 个 Player 用例通过，2 项原工程夹具忽略保留；普通 Player 4 项、Studio 7 项、CLI 3 项和架构 4 项通过。迁移仅改变 runtime 的 15 个既有文件并新增 control/systems/plan 三个实现模块，Player 生产源码及 Cargo 依赖未改变。阶段计划为现行 SDK 内部合同，不新增公开系统图 API。

## N10-04 已验收的清退映射（2026-10-24）

| 原所有者/代码 | 当前所有者 | 本步清退 |
|---|---|---|
| Worker 闭包的 identity、projection_identity、output_failed | `output::Publisher` | 三个旧状态、逐分支版本推进/盖章与预算失败构造 |
| Worker 的平铺 Tick 帧与可选存储 session | `CommittedFrame` / `ReliableOutput` | 重复 tick/session 字段、缺 session 分支和冗余校验 |
| Worker/dispatch 的输出 DTO、交付模块的 stamp | `output` 类型与盖章实现 | 旧定义、旧导入路径；未留下转发导出或二套 DTO |
| 世界提交后投影失败沿用输入取消 | Publisher 结构化提交后失败 | 已生效输入被误取消、已提交 Tick 被误报旧值的路径 |

类型移动伴随实际状态与规则迁移；消费者直接依赖输出类型，无每 Tick 新转换。视觉/UI/音频/存储的派生和设备状态仍有各自所有者，后续 N10-05/06 继续拆解这些职责。[清退和源码记录](../../artifacts/engine-product/N10/output-20261024/retirement.json)列出逐文件哈希变化；运行库、交互/UI 库与 Cargo 依赖保持原样。

[验收记录](../../artifacts/engine-product/N10/output-20261024/acceptance.json)：104 个不同 Rust 用例通过、2 项原忽略保留，普通 Player 4 项、Studio 7 项、CLI 3 项和架构 4 项通过。

## N10-05 已验收的状态与清退映射（2026-10-24）

| 原实现 | 当前所有者 | 本步清退 |
|---|---|---|
| NativePlayer 的源映射和视觉缓存/转换 | output::ReadModel；visual::Projection/Scene | 根对象的字段、增量安装、初始化转换与相机/LOD 编排 |
| 同步与后台两套场景准备状态/循环 | 同一 Scene::apply/finish，版本化 Job/Owner | native_display_preparation.rs、native_display_conversion.rs；资源目录深拷贝 |
| 根对象临时切换准备标志、旧姿态模块 | 单次 Mode 参数；visual::pose | defer_display/defer_pose 状态和 native_pose_preparation.rs 生产源 |
| interaction::Model<L> 的布局与准备节点 | visual::ui::Preparation<L> | 交互层的布局/patch/视口/DPI/节点缓存；焦点读取改为输入所有者 |
| 合并的渲染服务文件、State 搬取/还原整个 GameHost | visual::render/Output；platform::renderer；host/render | native_render_service.rs、20 项逐字段交接、渲染域的 impl GameHost 和重复诊断分支 |

场景转换是共享实现，旧生产文件没有留下兼容转发。原姿态测试名通过测试专用文件保留，不构成旧运行路径。运行库和 Cargo 依赖未变；图形实现与设备对象已迁入 platform 模块，其他支撑服务和更窄的领域依赖继续由 N10-06 收敛。

[源码与清退记录](../../artifacts/engine-product/N10/visual-20261024/retirement.json)及[验收](../../artifacts/engine-product/N10/visual-20261024/acceptance.json)：173 个不同 Rust 用例通过、2 项原显式夹具忽略保留，普通 Player 两条旅程共 11 项、Studio 7 项、CLI 3 项、实际架构门禁 4 项通过。

## N10-06 服务所有权与清退（2026-10-24）

| 原责任 | 当前唯一实现 | 实际清退 |
| --- | --- | --- |
| 窗口音频游标/失败/资源过滤 | audio::Session | main 的交付算法和三个独立状态字段 |
| 平铺音频服务、投影、混音/设备控制 | audio；platform::audio/wasapi | 旧 native_audio 服务生产源，不保留转发 |
| 混合 CPU 解释与 GPU 分配 | visual::resources / platform::resources；通用读取归 resources | native_resource_service.rs 与平铺 pool/read 源 |
| NativePlayer 存档编码和离线替换 | storage::capture/candidate/io/files | 旧替换准备文件、捕获编码和重复回执缓存循环 |
| 窗口存储排队/准入/恢复决定 | storage::recovery | 原 Controller 与窗口内对应规则 |

[清退记录](../../artifacts/engine-product/N10/services-20261024/retirement.json)绑定 27 个退休生产路径及其实际消费者；目录变化伴随状态与规则迁移。仍使用同一 Player crate 的职责模块，未新增空库或运行时。NativePlayer 仍装配输出和源准入，宿主仍保留显示初始化/替换所需的 staging lease；N10-07 将继续收敛这些入口组合，不能把本次模块分离说成全引擎拆包完成。

## N10-07 普通入口与宿主收敛（2026-10-24）

Studio 的原生预览适配器与独立 Player 使用同一 `entry → package → bootstrap → host`。entry 选择命令和进程退出策略，package 准入内容，bootstrap 装配端口，host 处理窗口/控制与跨域生命周期；离线工具由 diagnostics 显式选择。没有新增转发库。

| 删除的责任或状态 | 当前所有者 |
| --- | --- |
| 窗口内 NativePlayer、同步 step/save 分支和追赶循环 | 唯一 SimulationRunner / GameSession |
| 第二个空 RenderService、缓存中转、重复场景 | RenderOwner 独占 Output；host 仅持版本化只读输入 DTO |
| 缺失提交快照时绘制原始场景 | 明确失败 VISUAL_COMMITTED_SNAPSHOT_REQUIRED；历史对照仅 cfg(test) |
| main 的包/解码/快照/绘制/GPU/诊断算法 | package、resources/image、visual、platform/drawing、diagnostics 的真实实现 |

[清退记录](../../artifacts/engine-product/N10/composition-20261024/retirement.json)逐项绑定实际符号与消费者。main 从4785行收至302行，但验收依据是上述重复状态与路径删除。模块仍位于既有crate，NativePlayer保留会话/输出组合端口；没有把目录拆分说成全部独立库完成。执行模型和进一步等待优化留到 N10-08。

## N10-08 已落地执行决定（2026-10-24）

见[执行模型合同](contracts/N10-08-EXECUTION-MODEL.md)及[实测/清退](../../artifacts/engine-product/N10/execution-20261024/acceptance.json)。模拟提交只等待权威系统和有界输出准入；准备者顺序应用增量并发布完整状态，下一Tick不等待窗口或GPU。渲染独立消费最新完整状态，可靠音频与存储结果另行按序交付。窗口继续只处理交互、可见UI和生命周期。

测量不支持把准备并入窗口或渲染，也未要求增加线程。现有所有者拓扑保留，删除准备完成后重复容量遍历，优化普通开发构建的图形命令重放。裸字节核算只在同一调用内、帧再次变动之前消费，不建立跨版本可变缓存。旧inline取消判定改为输出原因统一判定与宿主前沿校验；控制状态不再将已请求取消误报为新会话故障，真实故障和原回执不丢失。完整稳定60Hz与产品资格仍由N08/N09判定。

## N08-09 平台与就绪归属（2026-10-24）

`platform/graphics`、`platform/window` 是实际后端，原根模块已删除。完成通知通过无游戏状态的 `platform::wake` 直达渲染所有者。视觉邮箱拥有最后UI提交依赖，窗口即时发布已准备的UI上下文，渲染拥有不可变场景绘制项及退休。未改UI的Tick不依赖窗口回执；具体边界、旧路径清退与局限见[当前合同](contracts/N08-09-PLATFORM-CADENCE.md)。

## N08-09 A3 共享视觉数据落地（2026-10-24）

| 原重复责任 | 当前所有者与清退 |
| --- | --- |
| 准备包全行Value复制、渲染深快照退休 | native_shared_presentation::Drawables持有不可变Part；Snapshot保留共享行，普通包不再完整展开 |
| Snapshot隐式充当完整Value | 显式header、DrawSource行迭代和observe/序列化；旧隐式解引用删除，冷同步消费者显式展开 |
| 移动物体重复材质/网格转换 | visual::Scene持有有界输入缓存与最新矩阵；native_render3d共用原仿射校验，静态改变仍完整转换 |
| 未变画面更新Tick时深拷贝 | Snapshot::stamp只更新头部并共享原行 |

缓存随Scene/资源版本清理，帧租约独立存活至渲染退休；公开协议继续使用语义ID，排序索引仅内部使用。没有新增线程、转发库或第二运行路径。展示Scene拥有成功转换的输入缓存，最多2048项/2MiB，计入原8MiB准备预算，压力时先退可选缓存。完整输入相等可复用；仅网格输出且静态元数据/组件相等时，移动只更新变换与动画，仿射使用原完整转换共用的有限值校验。相机、灯光、LOD及静态内容变化执行原转换。每次成功更新缓存的最新矩阵，往返运动、动画移除、资源/场景替换和取消均按原版本退休；失败不缓存、不继续失效会话。

[逐项清退](../../artifacts/engine-product/N08/shared-drawables-20261024/retirement.json)。

## N08-09 A3 分段观测与重复查询清退（2026-10-24）

| 责任 | 唯一所有者与清退 |
| --- | --- |
| 驻留实例与GPU缓冲 | native_mesh_instances原驻留树借用复合键；删逐查询String构建及未获益的连续Row候选，保留完整候选验证 |
| 权威提交投影 | ResidentComponents一次遍历生成三个有序DTO向量；删重复记录查询/选择判断 |
| 可选线程周期观测 | platform-wait封装Windows调用；失败None，不传权威世界或公开句柄 |
| 分段记录 | Player观测器记录运行时标记与渲染跨度；world只发布边界，不依赖平台 |

渲染所有者保留原BTreeMap驻留实例；私有复合借用键与自有键使用相同的对象/资源/部件排序，候选及主视图/阴影查询不再复制语义字符串，只在新建驻留行时持有键。删除普通路径逐查询字符串构建。第一候选的连续完整Row表没有一致收益，已删除其二分查询/插入路径，原测量与二进制单独留存。全批有限值、重复、资源与预算检查仍先于状态修改，GPU值未变仍零上传；私有无ID对象保留原槽位语义，资源/设备释放同时退休缓冲、键、节点和缓存行。

[逐项清退](../../artifacts/engine-product/N08/deep-stages-20261024/retirement.json)。

## N08-09 A3 绘制数据与GPU绑定所有权（2026-10-24）

| 责任 | 所有者与旧路径清退 |
| --- | --- |
| 精确版本绘制结果 | native_mesh_parse_cache与当前RenderItem共享不可变Arc；删每次缓存命中的完整结构复制 |
| GPU材质与动态几何 | Presentation保留冷资源身份；先准入全批、后更新动态字段，删逐发布冷绑定重建 |
| 角色物理观测 | 已内置Rapier/physics发布无时钟边界；Player持有可选计时，算法及权威状态不变 |

RenderItem与精确版本解析缓存共享不可变Arc<MeshDraw>，删除每个命中项每帧完整结构/String/Vec复制。缓存保留原Weak<Part>版本准入、2MiB/2048项上限、失败清空及退休；新计费包含Arc堆上结构和控制块。动画结果不进入静态缓存，私有绑定标记及需要修改的独立帧使用copy-on-write，原帧不受污染。渲染器仍是唯一GPU资源所有者。

控制器安装先完整取得并校验所有候选缓冲、身份和包围盒，再修改缓存。匹配冷资源allocation身份的MeshBinding只替换动态几何缓冲、包围盒及排序中心；缺失或资源所有者不同时才复制冷材质。删除逐prepare/publication复制完整材质/纹理数组再替换缓存的旧路径，保持detach、过期、错误版本和失败会话边界。

[来源](../../artifacts/engine-product/N08/character-demand-20261024/retirement.json)。

## N11-05 完整 Rendering 迁移位置

| 原位置 | 实际位置 | 清退与上层保留 |
| --- | --- | --- |
| player/platform/renderer、render_pipeline、drawing、mesh_resources、offscreen_* | servers/rendering/src/gpu_wgpu/ | 原源文件/编译入口删除；Renderer 内部字段私有 |
| player/content | servers/rendering/src/content | 通用服务仍为 Resources；领域 CPU 租约不随设备重建清空 |
| player/render_resources、device_recovery、根 GPU 动画/材质模块 | servers/rendering/src/gpu_wgpu/ | GPU generation、上传、预算和退休由 Server 持有 |
| player/visual/render 与 render_output 中 GPU 字段、RenderOwner 绘制/恢复分支 | Rendering visual/render 与 gpu_wgpu/service | RenderOwner 仅保留原宿主调度/窗口/提交/帧统计 |
| output::ControllerFrame、native_shared_presentation 的绘制数据 | Rendering controller_frame、draw_source | Packet preparation job、提交身份/准入仍归上层 |
| UI Glyph 像素和图像绘制载荷 | Core text::Glyph、Rendering gpu_wgpu/ui_raster_v2 | N11-06 已迁入 Text 字体/CPU 字形；UI 布局和上层图像准入保留 |
| 显式环境/反射 GPU 诊断 | gpu_wgpu/diagnostics | 场景准入和输出写入经原上层函数注入 |
| 原 GPU 测试与混合宿主测试 | Server 原逻辑模块；Player rendering_integration | 原断言不删；跨层检查仅启用 inspection 特性 |

Rendering 已迁入完整领域所有者：`RenderingServer` 位于 `servers/rendering/src/gpu_wgpu/service.rs`，独占 Renderer、RenderScene、ScenePipeline、角色绘制、内容适配、设备代际资源和恢复/退休。原 Player 的对应实现已经删除，不保留转发模块。Presentation 的 `render_service_owner` 保留已有线程、窗口、提交匹配和呈现时机，`visual/render_output::Output` 只组合 Server 与宿主帧统计；普通路径使用 `install_shared`、`replace_scene`、`render_frame`、`poll_recovery`、`retire` 等操作，不能取得 Renderer 内部字段。

Resources 仍独占通用 ReadLane/Pool/不可变内容缓存；Rendering 的 `content::CpuContent` 持有领域租约和解析结果，私有后端的 `render_resources::DeviceResources` 持有 GPU 分配/上传/预算。设备恢复先取消旧代请求、移交 CPU owner，再释放旧 GPU 并接入新 wake。Platform 持设备/Surface/队列和实际完成依据，不解释场景、材质、角色或资源选择。固定 Tick 单位移到 Core；Rendering 没有 Runtime、World、Player、UI 或 VM 依赖。

共享输入为借用 DrawSource、不可变 Arc Drawables/Versions/ControllerFrame 和 Glyph 像素，不新建线程、邮箱、全场景副本或逐帧 JSON。此处为N11-05当时边界；N11-06已将字体/CPU字形迁入Text，N12-05已将逐字形GPU分配替换为Rendering图集。UI文档/图像准入仍在上层。Renderer 字段包内私有，GPU 后端模块私有；跨包旧测试通过仅 dev 依赖启用的 inspection 观察真实 owner。该特性不进入普通发行构建。完整源/断言/测试/普通路径及 GPU 配对证据见 N11-05 合同和唯一计划；性能与交付资格分别仍属 N08-09、C11-A1。

逐文件与断言目标见 `artifacts/engine-product/N11/rendering-owner-audit-05/files.json`；275 个旧 Player 源/着色器路径已删除。第一切片证据仍保留在 `rendering-slice-acceptance-01`，不覆盖历史失败。


N11-05 完整 owner 迁移已按 `rendering-owner-acceptance-01/acceptance.json` 验收：原 1,080 个测试与 14,399 条断言保留；30 个 GPU 用例前后同结果、122 组 PNG 字节一致；普通双端原 51 项各通过。275 个旧 Player 文件清退，42 个依赖反例和 4 个真实编译隐私反例通过。原失败与第一次数值特性/运行配置问题记录均保留；N11-06 尚未开始，N08-09/C11-A1 不改判。

## N11-10 实施验收摘要（2026-11-12）

N11-10 Storage 已完成来源绑定的迁移验收；用户续办标签 N11-08 按原计划纠正为 N11-10/M15。Storage 拥有真实容器/pack/完整性/预算、16 项回执账本与原单线程有界顺序 owner；Runtime 拥有自有检查点 DTO/编码/语义解码，Host persistence 组合来源/显示附件并准备安装候选，Platform 负责原生 Files。18 个旧文件已删除，无实现转发；没有新增线程、逐 Tick JSON、World 副本或 SDK/存档格式。

14,421 条原 Rust 断言全部保留，38 个迁移生产函数的规范化函数体与冻结版本一致。受影响测试为 913 PASS、3 原 FAIL、25 原 ignored；958 个原测试目标身份全部映射，17 项容器测试原来同时编入 Player 主程序与文件探针，现在在 Storage 执行一次，实际共 941 项，并非删除逻辑测试或断言。三个原失败的断言输出逐项一致。

完整 Rust 的 1,623 项原测试身份一一保留，仍为原 4 个失败：execution observation、restore definition、selected motion 21/17、缺少 static-resource 环境。guard 3/4、composition 0/4、world 1/3，与原缺文件、streaming 差异和 Rust 前置阻塞一致，不能称全绿门禁。实际依赖/源码检查为 27 包、69 个禁止边反例通过；普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休为 0。

本步基于现有 GameSession 自有捕获/恢复与版本化 History 提前完成，不声称实现 Scene/Behavior、多 View 或公共 Application 包。下一项仍为 N11-08 WorldRuntime/Scene/Behavior，N11-09 保持未开始，N11-11 才提取共享应用。N08-09 性能与 C11-A1 交付资格不变。

完整迁移位置见上文 M15 和 [Storage 合同](contracts/N11-10-STORAGE-SERVER.md)。

## N11-08 实施验收摘要（2026-11-12）

N11-08 已完成 M02/M03/M04 的来源绑定迁移验收。唯一运行权威更名为 `execution::WorldRuntime`；准入、阶段计划、Behavior 回调和 Commit 身份分别迁入实际模块，46 个旧文件及旧运行 GameSession 类型已清退，无别名/转发或第二套 World/VM。51 处 Player 消费代码只作机械名称迁移。

World 独占 SceneDefinition/SceneInstance 成员与代际，ObjectGraph 继续独占变换父子和有效 enabled/visible/order；Runtime scene 提供准入及 scoped 操作，Behavior 在原 VM/阶段/预算/权限内调度对象绑定。实例成员、父子关系和业务弱引用各有明确职责；同 ID 重建不会复活旧代引用。新能力通过 `native-scene-composition/1`、`native-object-behavior/1` 显式选择，编译准入、唯一 SDK、发现描述和新项目模板同步，未选择项目的 revision/存档字段保持原样。

原 14,421 条 Rust 断言和 1,027 个受影响测试身份全部保留，新增 34 条断言及 8 个场景/行为测试。受影响回归为 1,008 PASS、3 原 FAIL、24 ignored；完整 Rust 为 1,631 项，原 1,623 项身份和状态一一对应，仍为原 4 个失败。原三项失败断言载荷逐字一致。guard 3/4、composition 0/4、world 1/3；compiler 2/3 保留原 resourceBudget/sceneSource 差异，Guest 0/4 保留施工前已失配的固定 SDK 哈希和 Rust 前置阻塞，均不改判为全绿。补跑 Host 3/4，C4 同样被施工前已缺失的 process-profile.ts 阻塞；Contracts 1/3 保留原 TextEncoder/TextDecoder 类型环境和 capability-descriptor schema 登记问题。新增的两项 SDK 能力枚举单独完成精确哈希与结构演进校验，原演进链完整保留。

两个实施阶段均完成普通 Player/Studio 各 51 项检查；最终各 79.5 秒，跟踪载荷退休为 0。新建项目实际安装共享 SDK/技能引用，并经编译、独立 Studio 进程保存恢复重放、导出 Player 精确检查点对照与实际 GPU smoke 共 11 项纵切检查。实际依赖门禁为 27 包、72 个禁止边反例通过，无 Player 平台旧债。

本步新 Scene 是 CPU 对象实例组合；物理模板同 ID 选择在编译器和 Runtime 均拒绝，继续走原物理生命周期。普通 CPU 实例与物理 World 共存及物理保存恢复已有测试；分区持久化与新 Scene 组合显式拒绝，尚未扩展。Behavior state 仍按声明的 schedule entry 保存，实例状态存入组件；模块局部量仍逐 Tick 重建。未新增线程、逐 Tick JSON 或全 World 副本，实例化只复制一次组件数据。上述是代码及行为边界，不是性能资格；N08-09 和 C11-A1 不改判。下一项为 N11-09 Presentation/View/Interaction，公共 Application GameSession 仍待 N11-11。

逐文件迁移与验收见 [合同](contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)，实际职责位置见 M02/M03/M04。

## N11-09 完成范围（2026-11-12）

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

逐文件迁移、原断言和证据见 [N11-09 合同](contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)。

## N11-11 完成范围（2026-11-12）

N11-11 已完成 M01/M21 的来源绑定迁移验收。`ai-game-application` 的 `execution::ExecutionOwner<C>` 组合唯一 WorldRuntime、不可变准入来源及 Presentation 已提交读模型/投影；`session::GameSession<C>` 单独拥有生命周期、替换票据、调度控制与有界回执。Player 的 GameHost 改持应用控制对象，产品侧保留入口、OS/窗口、线程与设备适配、具体 Storage Context 和可选诊断。普通 Player、Studio 及适用无头观察调用同一实现。

31 个旧文件已清退，原 NativePlayer、session_replacement、native_schedule、源准入、可靠 Publisher 和持久化组合均迁入实际所有者；线程/传输适配归 `player/src/host/`，进程诊断归 `player/src/diagnostics/`。没有第二套 Runtime、新增线程或普通 Tick 转发、JSON 编解码或全世界拷贝。Runtime/World/Guest、各 Server/Platform 实现与 1,502 个 Host 来源文件（studio/lib/sdk/schemas 及包清单）未变，外部依赖版本未变。

原 14,481 条断言、1,506 个相关测试及完整 Rust 的 1,632 个原执行身份/状态/忽略原因全部保留。新增两个取消、退休和 join 失败测试通过；当前相关测试 1,508 项、完整 Rust 1,634 项。相关回归保留原 3 个失败，完整 Rust 保留原 4 个失败；本次迁移未新增最终失败。两次实施切片各完成普通 Player/Studio 51/51、每端 79.5 秒；真实入口的暂停/单步/恢复/换场景/关闭和无头观察也通过，受跟踪资源退休为 0，测试进程全部退出。

`GameSession` 不持 WorldRuntime、RenderScene 或 mixer；其 Replacement 可在冷替换期间暂存一个已有预算约束的修复 DTO，不参与普通 Tick 数据中转。GameHost 的 tick、提交水位和首帧标记是消费者观察，不是运行权威。`closed` 表示终态准入已关闭，即使 join 失败也不能重开；成功退休以返回结果/回执为准。所有域先尝试各自退休，再始终 join，保留原首错优先级。

Storage Context 与控制端口静态绑定，BoundWork 仅增加 PhantomData；观察时钟和启用开关由 Host 注入，未安装观察端口使用禁用值且不封死后续安装。普通 release 不启用 inspection。现有预算、缓存、转换计账和失败 oracle 保留；未采样全局 allocator 调用数。普通单次前后成本既有升也有降，不能证明因果提速或稳定帧率。N08-09 / C11-A1 状态不变，该阶段记录时 N11-12 普通路径总验收与成本核对尚未开始；现已完成来源限定验收，性能资格仍独立。

[逐文件迁移与验收](contracts/N11-11-APPLICATION-SESSION.md)。

## N11-12 全模块复核（2026-11-12）

N11-12 已完成完整分层的来源绑定总审计。M01–M21 均核对实际声明/字段、生产消费者和 Cargo 依赖：29 个登记包、93 个既有依赖负例，500 条已登记旧路径（含目录和中间迁移位置）不再存在；原 N11 基线中的 578 个 native 文件已离开旧路径。修正唯一计划中 M11/M14/M17/M19 的 16 处滞后位置。N11-12 没有改变运行实现、线程拓扑、公开 SDK、画质、预算或外部依赖版本。

在当前同一 Iris Xe/Vulkan 设备、1920×1080、DPI 1.5、实际 Immediate surface/latency 1、high 和原 Frontier 负载下，重跑 N11-01 冻结 release 与 N11-11 最终 release。两者均使用当前同一 Host/编译器，因此该对照只隔离原生版本，不代表整个历史 Host 的前后比较。两端各两组 AB/BA，共 8 个普通样本，每个 79.5 秒且原 51/51 通过；另 4 个 tails 诊断样本也逐个通过原业务检查。冷启动/前 5 秒、5–30 秒暖态、暂停、恢复、三次保存及读档分别报告；实际进程与受跟踪资源全部退休。真实生命周期控制/场景替换/关闭通过；同一 Frontier 包的无头 180 Tick、两次语义输入在新旧二进制中按原断言验证：独立会话 ID 合法且不同，其余输出 JSON 完全一致。

| 模块 | 实际状态与职责 | 生产调用 | 边界 |
| --- | --- | --- | --- |
| M01 应用 GameSession | 生命周期/替换阶段/终态/控制回执；ExecutionOwner 组合单 Runtime 与投影 | GameHost.application → GameSession；SimulationRunner → ExecutionOwner | 不持 RenderScene/mixer；GameSession 不逐 Tick 搬运 |
| M02 WorldRuntime | 唯一权威时钟/输入/事务/提交/失败与恢复 | Application execution → WorldRuntime → NativeExecution | 不持 OS/GPU；只有一个 World/VM |
| M03 World / Scene Composition | World 的 SceneInstance 成员/组件/关系；Runtime 安全点实例化 | SDK → Runtime scene/admission → World scene | 源定义不可变；没有第二 SceneTree；物理模板/分区组合仍拒绝 |
| M04 Behavior / RuleExecutor | Behavior 绑定、回调/阶段权限；Guest VM 隔离 | WorldRuntime 阶段 → Behavior → Guest 受控绑定 | 持久玩法状态进组件；不新增 VM 调度 |
| M05 World Systems | 语义对象到服务句柄绑定、输入转换、阶段写回 | NativeExecution → Systems → 模拟 Servers | System 知道 World；Server 不知道 ECS/玩法对象 |
| M06 Presentation / Views / UI 投影 | 已提交读模型/增量投影/快照；View 的视口/UI/显示版本 | Application Commit → Presentation → Rendering/Audio | 只读已提交数据；Publisher 在 Application；不持 GPU owner |
| M07 Interaction / UI 基础 | 已显示命中、焦点、捕获、动作路由；UI 纯布局 | Host 显示回执 → Interaction → Runtime 再准入 | 准备就绪不授权命中；不直接改 World |
| M08 PhysicsServer | 2D/3D 物理世界、查询、角色与检查点 | runtime systems::physics → ai_game_physics | 仅领域 DTO；服务句柄内部使用 |
| M09 NavigationServer | 导航网格/区域/障碍/路径跟随 | runtime systems::navigation → ai_game_navigation | 导航请求/结果由 Systems 写回 |
| M10 AnimationServer | 控制器/播放/采样/骨架状态；CPU 版本缓存外置 Resources | Runtime 权威采样；Presentation 独立显示采样 | 显示采样不推进权威动画时间 |
| M11 RenderingServer | RenderScene、pass、裁剪、材质、GPU 资源代际与退休 | Presentation + player render_output → Renderer 服务操作 | GPU 后端私有；CPU 内容不随 device generation 清空 |
| M12 TextServer | 字体选择、排版、CPU 字形缓存/租约 | UI 度量注入；Presentation 文本 → Rendering atlas | 不含 UI 布局状态或 GPU 上传 |
| M13 AudioServer | PCM/播放/声部/混音/音频设备代际策略 | Presentation audio → Host port → AudioServer | 原生流归 Driver；设备回调不读 World/文件或解码 |
| M14 ResourceServer / CPU 内容 | 通用 CPU 读取、内容版本、任务/缓存/租约与预算 | 领域 Context → Resources → Files 能力 | 领域解析留消费者；不持 GPU/device generation |
| M15 StorageServer / 恢复 | 存档容器/作业/同槽顺序/结果；捕获和候选归应用/Runtime | Application persistence → Storage → 注入 Files | 不拥有活动 World 或候选安装；I/O 不等于权威恢复 |
| M16 Window / Input Driver | 窗口和标准设备事件适配 | Host OS event → neutral Platform DTO → Interaction | 不做 UI/玩法路由 |
| M17 Graphics Driver | 设备/surface/提交/完成/健康与设备代 | Host device assembly / Rendering → Graphics | 不拥有 RenderScene/资源策略 |
| M18 Audio Device Driver | 默认端点/原生音频流/回调与实际停止 | AudioServer Device 端口 → Host assembly → native stream | 不持播放策略/声部/混音 owner |
| M19 Files Driver | 文件读写/锁/sync/rename/remove 原语 | Storage/领域内容通过 Context 调用 NativeFiles | 不解释存档槽位/游戏来源/快照 |
| M20 Wait / Wake Driver | 单调时钟、事件等待、计时器、唤醒 | Host owners → bounded wait/wake | 不依赖 Runtime/World/领域包 |
| M21 产品入口 / 诊断 | 产品入口、设备/线程装配与可选诊断 | Studio NativePreviewService / Player → 同一 Application | 无第二运行库；环境/进程采样归 Host |

成本核对完成不等于无退化或性能通过。四组普通配对中有 402 个分项上升，均逐项标 `FAIL_OBSERVED_INCREASE`；两组诊断另有 253 个分项上升，未与普通结果混算。这是同条件短窗观察，不能据两次配对认定因果或显著性。每阶段 CPU/GPU 的 p50/p95/p99/max、输入因果、队列、解码/上传及计数在机器报告中保留，未用平均 FPS 抵消尾部。

CPU 帧执行时长含等待，GPU color-pass span 不等于完整提交或 active time；诊断的分配/复制调用数只覆盖实际命名计数点和保留尾部，资源读取有界记录按同一 recorder epoch 归窗。全局 allocator、总堆峰值、驱动总 VRAM、完整资源首屏、物理输入到光子未测，不能填零；每阶段未保留细节明确列出。冷启动是新进程而非清空 OS 缓存。N08 稳定 60Hz、240FPS、60 分钟/长期内存、最低设备矩阵、192 DPI、人工听音和第二实体音频设备资格均不由本轮建立。

原源码未变，复用的完整 Rust 和 ADR 0029 门禁逐输入哈希复核：Rust 1,634 项为 1,411 PASS、4 原 FAIL、219 原 ignored；当前 14,499 条断言及历次迁移映射保留。原架构门禁失败、音频既有非确定性记录和设备暂缓仍独立开放。下一项由唯一计划指向 N08-09，未在本步启动其余性能施工。

[实际路径修正与成本证据](contracts/N11-12-OVERALL-ACCEPTANCE.md)。

## N11-15 本次清退映射

| 原职责/位置 | 最终归属 | 清退与边界 |
| --- | --- | --- |
| Rendering 根 pub mod GPU 别名 | gpu_wgpu 内部实现，data/服务操作/diagnostics 明确出口 | 25模块 crate-private，visual内部owner及raw构造不公开；原测试使用inspection |
| Player controller delivery/residency GPU实现 | Rendering gpu_wgpu/diagnostics | Player保留准入、SimulationRunner和关闭；不持GPU Resident |
| Player window-gpu-profile-probe GPU函数体 | Rendering diagnostics/window_capacity | 二进制只调用工具操作，修正旧文件引用；实际设备容量未验收 |
| Player animation_socket_resource | player/src/test_support/animation_socket_resource.rs | cfg(test)，原三个ignored用例和文件体保留，旧生产路径已删 |

实施顺序为Rendering边界→第一轮普通双端→Socket隔离→第二轮普通双端/生命周期→文档计划。证据与限定范围见N11-15，原500条退休记录继续有效；本次新旧Socket路径单独登记。

## N11-16 条件编译门禁收尾

检查职责仍在scripts/engine-product/layered/rendering-api.ts和rendering-api-privacy.py；N11-RENDERING-PUBLIC-API.json逐项登记17个测试检查入口及编译用例映射。源码门禁绑定声明与直接cfg、拒绝移除/放宽/无效cfg_attr/注释伪装/邻近错挂；rustc按无inspection普通release验证全部16个方法和模块出口。原公开声明清单、35编译控制及102分层负例保留。运行所有者与模块迁移位置不变，无新转发层或旧运行实现恢复。

## Server／Platform能力补齐（2026-11-14）

N11的M01–M21是已迁移实际位置；N12-01至12已完成来源限定的基础功能验收。下表保留N13-01的实际位置；N13-02至11的当前代码落点、部分完成范围及未实现分支统一见[能力审计](N12-N13-CAPABILITY-AUDIT.md)。proposedPaths仅是历史规划，不能替代当前entryPoints/实际源码或据路径宣称支持。每项替换仍需旧路径清退表，禁止为对齐Godot命名新增空crate。

| N13-01实际位置 | 状态与职责 | 调用边界 |
| --- | --- | --- |
| `platform/api/src/network.rs`、`platform/drivers/src/network.rs` | 中立字节端口、TCP连接与有界队列、I/O worker及join | 不理解游戏消息，不依赖Server/Runtime |
| `servers/networking` | 唯一帧、握手、epoch、序号和协议预算所有者 | 依赖Core与Platform API；不直接调用socket或World |
| `engine-runtime/src/network.rs`、`execution/network.rs` | SDK权限、复制值/意图、Tick提交和失败丢弃 | 收取已准入DTO，不持端口、协议和墙钟 |
| `engine-application/src/network.rs`、`execution/network.rs` | 源/能力准入、固定角色会话组合、Tick前输入和提交后输出 | 注入中立端口；不创建具体Driver，不复制World |
| `player/src/network_host.rs` | 显式Host配置、实际TCP端口选型与关闭回执 | 离线不创建网络；凭据不进入SDK/创作包 |
| Compiler、Schema、唯一Game SDK、NativeProjectSession准入 | 版本与支持子集一致；无头联网明确拒绝 | Studio编辑器IPC保留原职责 |

上表Rust路径均相对`crates/`。本项新增游戏联网能力，开工时不存在可替换网络实现，因而没有为了改名而删除的旧owner。既有495个已清退路径继续审计；原离线存读档与Studio IPC继续保留。完整合同、当前验收与后续范围见[N13-01](contracts/N13-01-NETWORKING.md)。

详见[能力差距、职责、状态、实际起点、拟落点与验收](SERVER-PLATFORM-CAPABILITY-PLAN.md)。

## N13-08 媒体与设备实际边界

新增 `servers/media`，仅依赖 Core、Platform API 和 CPU JPEG 库。Platform 的 `camera` 端口及 Windows Media Foundation 适配器持设备身份、格式、原生线程/流和实际退休；Media 持有界视频容器、CPU帧、代际/序号和独立时钟。Rendering 的私有 `gpu_wgpu/media` 持单纹理、上传/绘制和GPU退休，公开接口只接受中立不可变帧或返回计数。可信Host `media_session` 通过原 RenderOwner 控制通道交付帧，单个未确认命令提供背压；普通关闭及load/recover先撤销许可，再退休媒体与GPU，并继续其他服务退休。

当前是一主视图内固定不超过320像素宽的媒体显示区，无通用视频UI布局、项目视频组件或guest采集入口。内容可以声明版本要求，不能声明隐私许可。Studio NativePreviewService构造选项是可信Host配置；项目命令不能授予摄像头许可或文件根。视频路径由Host验证根内地址，经Platform Files有界读取，Media只解码字节，不访问文件/网络。Resources仍持原内容与CPU租约，不持设备帧、媒体时钟或GPU纹理；外部帧不进入World、存档、复制和权威Tick。

Windows采集、跨桌面AGMJPEG1视频、XR拒绝边界分别验收。Linux/macOS采集适配器与XR运行实现尚未完成，不能把后端缺口写成仅缺设备；用户的XR头显本轮不在现场，XR实机条件继续NOT_RUN。详见 [N13-08合同](contracts/N13-08-MEDIA-DEVICES.md)，不得据此提升N13-02、Web、性能或设备资格。
