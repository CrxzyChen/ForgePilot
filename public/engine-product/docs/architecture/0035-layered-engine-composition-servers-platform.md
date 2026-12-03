# ADR 0035：上层组合、Servers 与 Platform 的完整分层

当前主线（2026-11-17，计划修订162）：N17-01新增3条验收通过。4个TypeScript、188条标准lint及Guest C1／Composition C4已逐项修复；旧失败日志保留。三桌面实际制作、普通Player／Studio和独立包通过。原101任务303验收保持；9431原检查中9400逐字节不变，31份原断言与身份保留。外围暂停，性能/设备/SDK/发行独立；Ubuntu使用更宽等待的功能回放，原固定时序三次失败保留。下一项待选择，N08-09仅资格游标。下文N16及更早结论为对应时点历史。

N17-01见[工程收敛合同](../development/contracts/N17-01-ENGINEERING-QUALITY.md)和[验收](../../artifacts/engine-product/N17/01-engineering-quality/acceptance.json)。UI的SourceHandoffUI按项目持提示/等待/退休token，旧chooser和迟到结果不能影响新项目；DocumentSession与原Coordinator继续持源及保存准入。Validation沿原schema生成静态JS和类型facade，无动态编译或CSP变化。SDK声明本体不改，精确登记N15已交付差异并保留原声明断言，发现/准入对齐显式pause/2。Runtime、Servers和Platform的2719份原生输入逐字节未改，Rust1930通过/0失败/225ignored及绑定构建仅在身份一致时复用，本轮未重跑Rust。原26文件50测试、7组语义回归、106项安装SDK、8组ADR0029门禁、33包695负例通过；三桌面Electron39组/9次预览和72条普通路径（独立包48、Studio24）通过；Ubuntu功能回放增加恢复等待，原固定时序失败不改判。

历史 N16-04 验收（2026-11-17，计划修订160）：N16-04新增3条验收通过。调试会话可显式完成当前Tick，在提交边界保存完整World，并以同源新会话恢复原Tick/状态。旧/7、纯进度/8、load/1和/2、默认拒绝及原断言/失败保持。三桌面实际制作、普通Player/Studio与独立Development/Release通过。原100任务300条、9419检查保持；暂停栈/VM堆、跨场景续栈和通用runtime.start持久化另列。外围暂停，性能/设备/SDK/签名独立，下一制作项待选择；N08-09仅资格游标。下文N16-03及更早为历史范围。

N16-04见[完整World调试合同](../development/contracts/N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](../../artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

N16-03见[调试保存合同](../development/contracts/N16-03-DEBUG-PROGRESS-SAVE.md)与[验收](../../artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)。Runtime唯一持有玩法进度，在原成功提交点发布只读观察；Application校验新纯进度封套，Host捕获当前session/revision/stop后准备可信写入进程，ready后再次核对来源与停止身份，再发一次commit。准备可取消；commit后停止必须等待真实结果，断链/超时报告未确认，不自动重试或伪造回滚。UI仅持写入意图/回执；Storage复用原锁/容量/原子替换，Platform不解释玩法。新进度通道256KiB与旧调试快照32KiB分离；普通Runtime无调试进度复制。三桌面完整Electron33组/9次普通预览、新Host18组、原组合/加载Host30组、72条普通路径（独立包48、Studio24）通过，包括/8同版本、跨版本、迁移拒绝重试及旧/7恢复。当前完整Rust1924通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4旧失败保持。未增加第二套迁移器、VM、World或文件后端。

N16-02见[调试进度交接合同](../development/contracts/N16-02-DEBUG-PROGRESS-LOAD.md)与[验收](../../artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)。`runtime.script_debug.load_progress`明确选择`native-save-evolution-debug-load/1`及当前session/revision/stop和普通预览槽位。Application复用完整原存档封套、精确兼容表、资源、schema和迁移校验，Host只传一次性候选并复核来源/代际，Runtime在未运行候选安装进度；候选成功后才取消旧未提交Tick、退休旧栈并接入新会话。准备失败保留旧停止；停止取消并等待候选退休；候选不入闲置worker池。UI只展示回执和真实局部变量，Storage/Platform原I/O不变。旧入口、原精确修订与旧格式拒绝保持；新入口不恢复或保存旧暂停栈，加载不改写存档字节，原Storage空锁侧文件沿用。三桌面完整Electron27组/9次普通预览、新Host15组、旧组合Host15组、普通交付36条（独立包24、Studio12）通过。当前源码完整Rust重跑1919通过/0失败/225ignored；原TS4、标准lint188及两项SDK旧失败保持，性能与设备资格独立。

历史 N16-01 记录（2026-11-17，计划修订154）：N16-01新增3条验收通过，已接通选入存档演进项目的当前保存源调试。三桌面实际Electron制作/调试、普通Player/Studio及独立Development/Release均有当前来源证据；原97任务291条及N15/N14记录保持。调试中的存读档/迁移、暂停栈保存和跨场景继续仍未实现。下一制作项待用户选择；外围暂停，性能/设备/SDK/签名发行独立。N08-09仅为独立资格游标，不代表启动授权。下文N15及更早结论是对应时点记录。

N16-01见[组合合同](../development/contracts/N16-01-SAVE-EVOLUTION-DEBUG.md)与[验收](../../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)。Studio显式选择`native-save-evolution-source-debug/1`，复用原`native-script-debug/1`真实VM和停止身份；已声明项目从当前场景初态/Tick调试，无需删除release/兼容表。Host只持选择、会话与只读回执；Compiler仍准入完整保存源，Application独占普通存档迁移，Runtime独占真实事务/调用栈，Servers/Platform无新增玩法或调试状态。原默认Host拒绝保持；新组合在读写槽位或场景替换前拒绝。源/release更改要求重编译重启。三桌面完整Electron21组/9次普通预览、Host15组、普通交付36条（独立包24、Studio12）及实际玩法保存/加载/场景操作3项拒绝通过。原9398检查未改，2704 native/2507测试输入及工具身份未变时复用Rust1914通过/0失败/225ignored；本轮未重跑Rust。原SDK摘要/操作表两项失败、TS4和项目标准`npm run lint`范围188条保持。

N14-08实现与验收完成：`native-game-flow/1` 的默认值、唯一system权限和标量schema来自项目定义；进度归Runtime的`TickState.persistence.game_flow`，随Tick/检查点提交。Application只持不可变Transfer与原session/revision/tick/request/target票据，在现有Source::scene与install_replacement链校验目标和替换，不新增World副本。新游戏/重开/继续与精确读档分开；旧无载荷请求、失败回滚及域退休保持。三桌面普通新旧双Host与无头均通过，实际证据见[实施合同](../development/contracts/N14-08-SCENE-STATE-HANDOFF.md)，性能和设备独立。

N14-09按[行为生命周期合同](../development/contracts/N14-09-BEHAVIOR-LIFECYCLE.md)实施：共享定义和VM，冷路径生成实例调用计划；World仅产出有界对象事实，Runtime处理下一Tick的初始化/启停/父变更/退休/恢复。实例数据仍由自身schema组件持有，旧版本与getState语义保留。同源Windows/Ubuntu/macOS普通Player、Studio NativePreview和无头验收已通过，原断言及225ignored保持；证据见[验收报告](../../artifacts/engine-product/N14/09-behavior-lifecycle/acceptance.json)。新版本替换单对象/当前enabled的调度假设，原System与Behavior/1合同继续有效；不新增VM或Host生命周期权威。

N14-10按[游戏暂停合同](../development/contracts/N14-10-GAME-PAUSE.md)实现显式control/gameplay域。Runtime事务持时钟和事件，Physics步序与恢复使用玩法Tick；Presentation通过Animation/Audio纯重锚运算映射既有输出，只处理失效项。Interaction和Runtime分别执行释放/路由复验；Host恢复元数据采用内部DTO，不改变SDK持久化回执。三桌面新旧普通双Host/无头通过，源码、门禁与清退证据见[验收](../../artifacts/engine-product/N14/10-game-pause/acceptance.json)。高级动画、活动/驻留/网络及移动/Web混用仍是明确拒绝的代码缺口。

## N14 运行语义补充（08/09/10有界完成）

采用[运行侧有界合同](../development/contracts/N14-RUNTIME-GAMEPLAY.md)，任务N14-08／09／10与制作01–07分别验收。分层和唯一WorldRuntime继续保留；新增版本必须贯通Compiler、SDK、Runtime、Host和能力档案，不能从文档规划推导已支持。

Application协调来源绑定的场景候选及安装，交接载荷只作不可变输入；目标Runtime TickState拥有安装后的进度，World仍持组件和结构。行为定义/VM共享，实例组件、对象代际/事实归World，生命周期阶段和受限调度归Runtime Behavior。OS与调试控制暂停归Application，玩法暂停/玩法时钟归Runtime TickState，输入路由/焦点/按下态归Interaction，呈现投影归Presentation。Servers执行已提交的领域政策，Platform只提供设备/OS事实。

不得增加全局玩法状态副本、每对象VM、逐Tick全World复制、Host直写World或Server反向依赖Runtime。新游戏/重开/读档、旧行为绑定、调试暂停的原合同和失败断言保持；新语义显式选入。新合同的完整预算、失败边界、普通路径和独立资格见上述合同；这不重开已完成N11迁移，也不恢复外围扩展。


更新：2026-11-15。唯一计划修订122。CA01已按只读辅助合同关闭系统元数据与动作支持不一致：UI持文档/选择，Interaction持焦点/IME，Platform持只读系统投影及原生拒绝；原键盘/IME编辑保持。三桌面同源普通Player／Studio服务路径通过，完整辅助编辑仍未实现，Mac外部AX仍NOT_RUN。N12十二项、N13七项原有界完成状态不变，N13-02/08/09/11仍IMPLEMENTING且A1 NOT_RUN；其他代码缺口、环境NOT_RUN、性能/设备资格分别保留。 见[CA01合同与验收](../development/contracts/CA01-ACCESSIBLE-TEXT-CONTRACT.md)及[能力审计](../development/N12-N13-CAPABILITY-AUDIT.md)。

N12-10实际实现与验收见[渲染功能档位合同](../development/contracts/N12-10-RENDERING-TIERS.md)：Platform报告设备事实，Rendering持base/enhanced选择、可选效果/预算及代际历史，Application验证项目目录闭包；上层只提交参数及读取语义结果。两档与low/medium/high独立，降级必须显式声明，required不可降级。复用原曝光/空间光照和通道所有者，普通双Host/双View与真实离屏像素通过；仍不代表低端兼容后端、性能或设备矩阵通过。

N12-09实际实现与验收见[音频路由与空间声像合同](../development/contracts/N12-09-AUDIO-ROUTING.md)：Audio Server持有界总线图、低通历史、PCM游标/租约和立体声像；World Systems持有权限的意图、逻辑时钟与提交校验，Presentation只交付提交行，Platform仅持设备/格式/代际。显式audio/3接普通双Host，新选择清退原逐声部总线增益分支，原版本保持。固定PCM/模拟端点证据与人工听音、实体设备和性能资格分开。

N12-08实际迁移与验收见[二维导航与有界避障合同](../development/contracts/N12-08-NAVIGATION-2D-AVOIDANCE.md)：Navigation Server持XY多边形/洞、路径及有界避障/表面查询；World Systems持语义绑定、权限和统一物理意图；Physics持最终碰撞/pose，Runtime持Tick/暂停/存档安装，Platform无导航状态。新版本接入普通2D/3D双Host，旧3D专用Systems与2D空提交路径已替换，原版本入口和断言保持；规模性能与设备资格独立。

N12-07实际迁移与验收见[复合碰撞体与关节合同](../development/contracts/N12-07-COMPOUND-JOINTS.md)：Physics Server独占几何/关节连接/求解器与检查点，World Systems持语义绑定/两端权限/待提交意图，Runtime持Tick与失败隔离及存档组合，Platform无物理状态。2D/3D固定、铰链、定距与1–16子形状已接普通双Host。旧重复Collider构造清退；新旧源/检查点显式分版，关节预制体/流式端点等明确拒绝；性能和设备资格独立。

N12-06实际迁移与验收见[设备输入合同](../development/contracts/N12-06-DEVICE-INPUT.md)：Platform持原生设备/连接代际/振动与触摸身份，Interaction持死区/动作映射修订/按下态及语义记录，UI/Presentation持可见导航与布局，Host组合，Runtime/World只接收语义输入。Interaction新增对Platform API的单向依赖，不依赖Driver；原release已统一为多来源恢复及有序fence。普通双Host通过；实体手柄/触摸/振动NOT_RUN，虚拟键盘Unsupported，性能/设备资格独立。

N12-05实际落点与验收见[Rendering字形图集合同](../development/contracts/N12-05-GLYPH-ATLAS.md)：Text保留不可变alpha/字体与CPU租约，Presentation/UI保留布局/裁剪与View状态，Rendering独占设备页/槽/范围缓冲/批量上传/完成租约，Platform仅提供设备/队列事实。原独立字形GPU分配已清退；六幅原路径画面零差异，普通双Host文字/输入通过。性能、物理显存和设备矩阵仍独立。

N12-04实际迁移与验收见[项目字体与基础复杂文字合同](../development/contracts/N12-04-PROJECT-FONTS.md)：Resources持不透明校验字节，Text持不可变字体/回退、OpenType/BiDi排版与CPU字形，UI持布局/选择，Rendering消费定位字形。普通Player及Studio项目预览已验证；独立UI编辑器仍用旧版本。N12-05已接入图集；扩展排版和性能/设备资格单列。

N12-03实际代码、迁移及验收见[窗口与输入生命周期合同](../development/contracts/N12-03-WINDOW-INPUT-LIFECYCLE.md)：Platform提供OS事实与设备操作，Interaction持输入会话，UI/Presentation持文档/选择和View状态，Application持暂停/恢复策略，Host按窗口身份路由和退休。普通双Host单/双窗口已验证；物理IME、混合显示器DPI、其他平台与性能/设备资格不由本轮功能测试推出。

N12-02实际迁移、状态和调用见[系统与提供者实施合同](../development/contracts/N12-02-SYSTEM-PROVIDERS.md)：Platform独占文件/流/锁与系统位置，Resources负责CPU读取/身份/预算，Storage负责容器与顺序，Application负责捕获与候选安装；同一上层已验证本机和有界流，普通Host保持本机选型。

N12-01当前证据与调用边界见[能力档案实施合同](../development/contracts/N12-01-CAPABILITY-PROFILES.md)。Platform只报端口/设备事实，Servers声明有限领域合同，Compiler只验证并携带需求，Application依据可信安装档案做最终准入；原SDK、领域验证和预算仍有效。

N11-16来源结论：N11-16已关闭AR04 Rendering inspection门禁覆盖缺口：17入口绑定条件属性、85种移除/放宽/伪装变异拒绝、51项普通release编译正反例通过，原35项控制与全部原断言保留。实际29包/187负例、八组原28领域用例及新跑普通Player/Studio各51/51通过。完整Rust经源码/输入/二进制哈希一致后复用1668成功/0失败/220原ignored；N11-16未改运行实现。详见[N11-16验收](../development/contracts/N11-16-RENDERING-INSPECTION-GUARDS.md)。N11-01–16已完成限定架构验收；性能、设备和完整产品资格独立，当时下一项N08-09。

阅读范围：以下N11各阶段计数、失败和“下一项”均属于当时来源；当前规划以本页首段、能力补齐方案及唯一计划为准，既有架构验收以N11-16合同为准，原N11-15三项关闭记录及AR04漏检证据保留。
历史N11实施指令（2026-11-11，仅适用于已登记N11范围）：用户已授权从 N11-01 冻结实际职责/依赖/行为基线并按计划逐步重构，普通路径验证后清退旧实现。当前施工与验收状态以唯一计划的 architectureRevision.currentTask 和各项证据为准。原 C11-A1 交付和 N08-09 性能资格保留独立归属，验收只按新证据更新。

日期：2026-11-11。状态：目标架构已确认；N11 已获实施授权，从 N11-01 基线冻结开始。运行验收逐项记录，性能仍 NOT_QUALIFIED；公开 SDK 的语义变更需版本化合同，不启动连续 Goal。

## 决策与适用范围

引擎按产品入口、上层组合、领域 Servers、Platform API / Drivers 组织。Core 是横向基础，world 是受 runtime 控制的存储，guest 是隔离 VM；三者不能变成包办所有业务的公共库。继续使用唯一 ai-game-runtime 和 Game SDK。

上层由应用 GameSession、Scene Composition、WorldRuntime、World、Behavior / World Systems、Presentation、Interaction 组成。它提供场景、对象和行为的组合能力；Servers 提供常驻领域计算及资源生命周期；Platform 负责设备、OS 操作及实际完成。

目标命名严格区分：
- GameSession：共享应用的生命周期协调者，连接各执行所有者的控制端口，不成为逐 Tick 数据转发中心。
- WorldRuntime：唯一权威推进、输入准入、事务、提交和恢复边界。原 runtime::session::GameSession 已在 N11-08 改为此名称；N11-11 应用控制与执行组合分开，不保留两个等价运行会话。
- SceneDefinition / Prefab：不可变内容；SceneInstance：World 内的实例成员和生命周期；RenderScene：RenderingServer 内可重建的绘制状态；View：Presentation 内视口和显示上下文。
- World Systems：把世界组件/语义意图映射到领域服务，并按阶段写回；PhysicsDriver / NavigationDriver 等现有运行域名字迁为 System。Driver 专指设备或 OS 适配。

## 状态与调用边界

Game IR、脚本和资源源是持久创作权威；WorldRuntime 管理会话内玩法权威。World 持有组件、关系和可保存玩法状态，求解器内部状态由相应 Server 持有、受 WorldRuntime 阶段许可控制。动态物理物体在求解阶段由 PhysicsServer 决定姿态，World Systems 在提交前写回；不能让两边无条件相互覆盖。

Presentation 只消费已提交、自有或只读共享的数据，维护投影绑定与视图；RenderingServer 拥有实例、材质、裁剪/LOD、渲染通道、GPU 资源策略及退休。音频播放/混音归 AudioServer，设备流归 Driver。CPU 内容版本与 GPU device generation 独立管理。

资源服务管理通用加载、版本、租约与容量，领域解析在消费者中；存储服务管理容器与 I/O 作业，WorldRuntime 负责检查点捕获和候选恢复，应用协调安装与退休。组件恢复不代表求解器或外部 I/O 回滚。

平台接口定义在中立 platform/api，具体实现放 platform/drivers。领域服务 API 仍由领域定义，两类 API 不混淆。平台 API 不接受世界、场景、角色、游戏提交或 Studio 语义；仅提供设备能力、缓冲/流、文件和 OS 事件。渲染私有 gpu_wgpu 实现可以直接使用 wgpu；不为分层逐调用重造一套 RHI，也不向 runtime/SDK 暴露后端对象。

## 效率与依赖

逻辑模块不等于线程、进程或 crate。默认同所有者直接调用、类型化借用、批量处理与常驻数据；只在实际跨所有者处有界交接。禁止为分层增加逐 Tick JSON、完整世界副本、重复准入或全局服务定位器。

资源/缓存逐项声明 owner、key、version、capacity、invalidation、retirement 和 error。可靠事件保序，视觉增量先应用完整基线，只有完整且兼容的画面可合并。公开使用语义 ID，私有代际槽位不外泄。优化必须来自同来源、同负载、同画质测量；不以降低画质/预算、隐藏长尾或删失败断言过关。

## 与旧决策及计划的关系

- ADR 0027/0028/0034 的性能、唯一 SDK、权威与预算规则继续有效。
- ADR 0029 仍约束当前实际 Cargo/TS 依赖；N11 每次提取真实实现时登记包名、路径、第三方依赖和门禁。本文不自动放行未知库。
- ADR 0031/0033 的职责优先、复用既有能力和共享普通入口原则保留；其旧目标目录、平台反向依赖领域端口、GameSession/visual 包办命名，由本文及新目标文档细化替代。
- 已验收 N10 和后续 C 系列结果保留原来源范围。N11 只补充新的边界缺口，不能把已清退路径重新当待实施任务，也不能继承旧 PASS。
- 唯一计划仍为 engine-product-development/1。新增 N11-01–12 的计划顺序与验收；框架施工游标从 N11-01 开始；C11-A1 交付与 N08-09 性能资格独立保留。按用户授权逐步实施，不恢复历史 R/D Goal。

详细设计见[完整目标架构](../development/ENGINE-MAINLINE-ARCHITECTURE.md)，逐模块实际起点、迁移位置、拆分与顺序见[代码组织和迁移清单](../development/ENGINE-CODE-ORGANIZATION.md)，证据要求见[验证规格](../development/ENGINE-VALIDATION.md)。

## 参考

借鉴 [Godot Scene / Servers / Drivers 分层](https://docs.godotengine.org/en/stable/engine_details/architecture/godot_architecture_diagram.html)及[渲染方法与 RenderingDevice 的边界](https://docs.godotengine.org/en/stable/engine_details/architecture/internal_rendering_architecture.html)。本项目保留数据导向的 World / Systems 和隔离 SDK，不照搬 Godot 的节点继承、公开 RID 或线程配置。

## N11-04 实施落点（2026-11-11）

Resources 已以实际 `ai-game-resources` crate 提供共享有界读取与不可变内容缓存。Rendering 当前以 `CpuContent` 和 `DeviceResources` 分别持有 CPU 内容和设备分配，`RenderResources` 只在同一所有者内直接编排；恢复保留 CPU 租约并遵守新消费者的同步/异步读取策略。领域解析/计费/作业上下文经静态类型注入，未建立 Resources → Rendering/Animation/Player 依赖。该步的 Rendering 内容与 GPU 编排暂驻路径现已由 N11-05 清退并迁入完整服务；本步限定验收和保留失败见 [N11-04 合同](../development/contracts/N11-04-CPU-RESOURCE-LIFETIMES.md)。

## N11-05 完整 Rendering 所有者

Rendering 已迁入完整领域所有者：`RenderingServer` 位于 `servers/rendering/src/gpu_wgpu/service.rs`，独占 Renderer、RenderScene、ScenePipeline、角色绘制、内容适配、设备代际资源和恢复/退休。原 Player 的对应实现已经删除，不保留转发模块。Presentation 的 `render_service_owner` 保留已有线程、窗口、提交匹配和呈现时机，`visual/render_output::Output` 只组合 Server 与宿主帧统计；普通路径使用 `install_shared`、`replace_scene`、`render_frame`、`poll_recovery`、`retire` 等操作，不能取得 Renderer 内部字段。

Resources 仍独占通用 ReadLane/Pool/不可变内容缓存；Rendering 的 `content::CpuContent` 持有领域租约和解析结果，私有后端的 `render_resources::DeviceResources` 持有 GPU 分配/上传/预算。设备恢复先取消旧代请求、移交 CPU owner，再释放旧 GPU 并接入新 wake。Platform 持设备/Surface/队列和实际完成依据，不解释场景、材质、角色或资源选择。固定 Tick 单位移到 Core；Rendering 没有 Runtime、World、Player、UI 或 VM 依赖。

共享输入为借用 DrawSource、不可变 Arc Drawables/Versions/ControllerFrame 和 Glyph 像素，不新建线程、邮箱、全场景副本或逐帧 JSON。UI 文档/图像准入仍在上层；N11-06 已将字体和 CPU 字形缓存移入 Text，Painter 只持服务及绘制租约。Renderer 字段包内私有，GPU 后端模块私有；跨包旧测试通过仅 dev 依赖启用的 inspection 观察真实 owner。该特性不进入普通发行构建。完整源/断言/测试/普通路径及 GPU 配对证据见 N11-05 合同和唯一计划；性能与交付资格分别仍属 N08-09、C11-A1。


N11-05 完整 owner 迁移已按 `rendering-owner-acceptance-01/acceptance.json` 验收：原 1,080 个测试与 14,399 条断言保留；30 个 GPU 用例前后同结果、122 组 PNG 字节一致；普通双端原 51 项各通过。275 个旧 Player 文件清退，42 个依赖反例和 4 个真实编译隐私反例通过。原失败与第一次数值特性/运行配置问题记录均保留；该 N11-05 记录的 N11-06 当时尚未开始；本轮 Text 结果见后续 N11-06 章节，N08-09/C11-A1 不改判。

## N11-06 实施落点（2026-11-11）

Text 是纯 CPU 服务：`servers/text` 实际持字体、分行/省略、定位和 CPU glyph 缓存。Core 只定义 Flow/MissingGlyph/DisplayLayout/Glyph 与 Metrics 函数端口。UI 的构造显式接收字体/度量选择函数，Text 决定字体可用性和显式回退；UI 保存 Metrics 选择结果并在原 flow 测量时机映射布局错误，保留原 retained layout 的节点缓存和精确重排；不持字体或光栅器。`ui-host` 接管两个原 UI 协议进程入口，组合 UI 与 Text；UI 库生产只依赖 Core，原整合测试的 Text dev 边单独登记。

UI2 Glyph 的 Arc 是 CPU 内容租约，纹理 key 保留原字体 hash/字形/字号/DPI/generation 编码；其中 generation 是内容键，不能用 GPU device generation 替换。Presentation 负责 Painter 的 TextServer 生命周期；Rendering 持弱来源和独立纹理，换设备只重建 GPU 资源、冷上传时临时扩展 RGBA，不能抛弃仍有效的 CPU alpha8。

旧 HUD 的扫描线定位由 Text `legacy` 生成，Rendering `text/legacy_draw` 逐个转绘制图元并保持原容量拒绝时机。原 UI2 与旧 HUD 两种算法保留；N11-06当时后端仍为逐glyph纹理；N12-05已用Rendering字形图集替换这一分配路径，Text的CPU租约归属不变。N11-06当时未实现复杂shaping/bidi/回退链，也没有192 DPI实机资格；原验收及失败范围见 [N11-06合同](../development/contracts/N11-06-TEXT-SERVER.md)。N12-04另以显式新版本接入基础水平OpenType/BiDi和项目字体回退，未扩大历史证据或设备资格。

## N11-07 实施落点（2026-11-11）

`AudioServer` 是真实播放/PCM 所有者，`device::Controller` 是设备代际策略所有者，`stream::{SelectedStream,LegacyStream}` 持实际声音/旧 Sink 与 CPU 混音。Platform API 使用中立 PCM 流；原 CPAL/WASAPI 及 OutputStream 的枚举、激活、错误和退休由 Drivers 实现。原 Host 线程、可靠提交通道、期限和诊断协议仍在 Presentation 装配，不新增线程或逐 Tick 数据拷贝。

声音、PCM 内容租约和设备流分别退休：停声不隐式清空共享 PCM；设备丢失先撤销许可，再由原 owner 执行真实关闭；关闭失败保留所有者以便重试，过期/取消请求不能晚发布 ready。文件/解码仅在原 CPU 工作线程，回调不访问 World、文件或解码器。混音容器存储在所有者发布源前预分配；保留原 Rodio 重采样的有界声道/跨度缓冲，未宣称整个第三方回调绝对零分配。

详细迁移、原失败和限定验收见 [N11-07 合同](../development/contracts/N11-07-AUDIO-SERVER.md)。

## N11-10 Storage 实施落点（2026-11-12）

Storage 接管真实容器、分区 pack、文件错误/完整性策略、回执账本与单线程有界顺序 owner；Platform 保持原 Files 操作。Runtime 接管自有检查点编码/语义解码，Host 组合来源与可选 Presentation History、准备并安装候选。调用链为 Host → Storage → 注入 Files；Storage 完成 → Host 准入 → Runtime 提交/候选安装，不存在 Storage → Runtime 编译依赖。

用户续办中的 N11-08 Storage 是上一轮描述误标；按原 N11-10/M15 实施，利用现有捕获/恢复/附件接口提前，原 N11-08/09 仍开放，公共应用在 N11-11 提取。完整边界与证据见 [Storage 合同](../development/contracts/N11-10-STORAGE-SERVER.md)。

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

Scene 新接口显式选择 `native-scene-composition/1`，对象行为选择 `native-object-behavior/1`。未选择时原执行 revision 算法和存档字段不变；新实例快照使用内层版本并加入来源校验。未知版本、缺失模板、伪造成员、重复代际和源模型不匹配均拒绝。新增 SDK、编译准入、发现描述、模板引用与普通调用一致推进，最终验收与限制见 [N11-08 合同](../development/contracts/N11-08-WORLD-RUNTIME-SCENE-BEHAVIOR.md)。

N11-08 上述职责已完成来源绑定迁移验收：原断言/测试/失败保留，两阶段普通双端验证与新能力纵切通过。新 Scene 仅选择 CPU 模板及整世界保存；物理模板和分区组合明确拒绝。完整 Rust 与架构门禁仍有原失败，N08/C11 资格不继承。下一项 N11-09；Application 提取仍待 N11-11。

## N11-09 已实施并限定验收：Presentation / View / Interaction（2026-11-12）

已建立实际 `ai-game-presentation`：`read_model` 消费已提交 observation/delta；`projection` 拥有增量绑定、`ProjectionCache`、排序/准备和不可变共享片段；`frame`/`snapshot`/`delivery` 拥有 detached 输出与视觉最新值游标；UI/音频投影共享同一读模型。`views::View` 拥有独立标识、视口/DPI、UI 上下文、快照租约和实际显示提交，普通 Host 已直接消费。玩法 Scene 成员仍只在 World，Rendering Server 仍唯一拥有 RenderScene/GPU。

`ui::{legacy,styled,context}` 接管原 UI 显示、布局准备和 Painter，`ui::layout` 调用 UI 纯算法，Text Server 持字体/排版/CPU 字形，Rendering 持图集/纹理上传。Interaction 原有 Model 持实际显示命中版本、焦点与捕获；准备完成不安装命中。Host 在真实呈现回执中携带对应提交身份，才调用 View/Interaction。原始窗口事件、标准设备输入和文件能力由 Platform 提供；Host 的 `ui_files` 装配现有 Files 实现，Presentation 通过冷读取能力做原图片路径/长度/hash/格式准入，不依赖原生驱动。

Host 保留 Publisher、可靠队列、模拟/显示线程和候选安装；`render_service_owner` 只持已消费的不可变快照租约、设备/窗口装配与呈现时机，`render_output` 组合 Rendering Server 和宿主统计。没有新 World/VM、线程、逐 Tick JSON 或全场景拷贝。应用 GameSession 的提取仍属于 N11-11。

两个切片已完成来源绑定验证：14,455 条原 Rust 断言、1,106 个相关测试与 1,631 个原完整 Rust 执行身份及状态一一保留，新增双 View GPU 纵切通过；每个切片普通 Player/Studio 均 51/51。原 4 个 Rust 失败及相关架构门禁失败单独保留，N11-09 只标记本步迁移完成；见[本步合同](../development/contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)。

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

## N11-11 共享应用的实际边界（2026-11-12）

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

`GameSession` 不持 WorldRuntime、RenderScene 或 mixer；其 Replacement 可在冷替换期间暂存一个已有预算约束的修复 DTO，不参与普通 Tick 数据中转。GameHost 的 tick、提交水位和首帧标记是消费者观察，不是运行权威。`closed` 表示终态准入已关闭，即使 join 失败也不能重开；成功退休以返回结果/回执为准。所有域先尝试各自退休，再始终 join，保留原首错优先级。

Storage Context 与控制端口静态绑定，BoundWork 仅增加 PhantomData；观察时钟和启用开关由 Host 注入，未安装观察端口使用禁用值且不封死后续安装。普通 release 不启用 inspection。现有预算、缓存、转换计账和失败 oracle 保留；未采样全局 allocator 调用数。普通单次前后成本既有升也有降，不能证明因果提速或稳定帧率。N08-09 / C11-A1 状态不变，该阶段记录时 N11-12 普通路径总验收与成本核对尚未开始；现已完成来源限定验收，性能资格仍独立。

[合同](../development/contracts/N11-11-APPLICATION-SESSION.md)。此前“应用待提取”的记录仅对应原步骤；当前实现以本节为准。

## N11-12 分层总验收（2026-11-12）

N11-12 已完成完整分层的来源绑定总审计。M01–M21 均核对实际声明/字段、生产消费者和 Cargo 依赖：29 个登记包、93 个既有依赖负例，500 条已登记旧路径（含目录和中间迁移位置）不再存在；原 N11 基线中的 578 个 native 文件已离开旧路径。修正唯一计划中 M11/M14/M17/M19 的 16 处滞后位置。N11-12 没有改变运行实现、线程拓扑、公开 SDK、画质、预算或外部依赖版本。

在当前同一 Iris Xe/Vulkan 设备、1920×1080、DPI 1.5、实际 Immediate surface/latency 1、high 和原 Frontier 负载下，重跑 N11-01 冻结 release 与 N11-11 最终 release。两者均使用当前同一 Host/编译器，因此该对照只隔离原生版本，不代表整个历史 Host 的前后比较。两端各两组 AB/BA，共 8 个普通样本，每个 79.5 秒且原 51/51 通过；另 4 个 tails 诊断样本也逐个通过原业务检查。冷启动/前 5 秒、5–30 秒暖态、暂停、恢复、三次保存及读档分别报告；实际进程与受跟踪资源全部退休。真实生命周期控制/场景替换/关闭通过；同一 Frontier 包的无头 180 Tick、两次语义输入在新旧二进制中按原断言验证：独立会话 ID 合法且不同，其余输出 JSON 完全一致。

成本核对完成不等于无退化或性能通过。四组普通配对中有 402 个分项上升，均逐项标 `FAIL_OBSERVED_INCREASE`；两组诊断另有 253 个分项上升，未与普通结果混算。这是同条件短窗观察，不能据两次配对认定因果或显著性。每阶段 CPU/GPU 的 p50/p95/p99/max、输入因果、队列、解码/上传及计数在机器报告中保留，未用平均 FPS 抵消尾部。

CPU 帧执行时长含等待，GPU color-pass span 不等于完整提交或 active time；诊断的分配/复制调用数只覆盖实际命名计数点和保留尾部，资源读取有界记录按同一 recorder epoch 归窗。全局 allocator、总堆峰值、驱动总 VRAM、完整资源首屏、物理输入到光子未测，不能填零；每阶段未保留细节明确列出。冷启动是新进程而非清空 OS 缓存。N08 稳定 60Hz、240FPS、60 分钟/长期内存、最低设备矩阵、192 DPI、人工听音和第二实体音频设备资格均不由本轮建立。

原源码未变，复用的完整 Rust 和 ADR 0029 门禁逐输入哈希复核：Rust 1,634 项为 1,411 PASS、4 原 FAIL、219 原 ignored；当前 14,499 条断言及历次迁移映射保留。原架构门禁失败、音频既有非确定性记录和设备暂缓仍独立开放。下一项由唯一计划指向 N08-09，未在本步启动其余性能施工。

[完整边界与限定验收](../development/contracts/N11-12-OVERALL-ACCEPTANCE.md)。

## 观察合同的落位（N11-14）

World Systems/Servers 保留真实工作计数；WorldRuntime 报告实际选中的执行阶段；Application 的显式诊断入口按版本投影固定字段。诊断不决定权威 Tick 或恢复语义。native-player-motion-work/1 的 Physics 17 字段与内部 PhysicsTickWork 的 21 字段分别维护，4 个驻留计数继续通过内部/普通观察提供；默认未选择运动观察时不增加计时、记录或 DTO。完整旧断言及失败归因见 N11-14。

## N11-15 公开 API 和夹具归属

Rendering的私有目录不自动形成公开边界：根别名、类型别名、重导出及raw构造也须受控。普通消费者只使用明确服务操作、detached data及工具diagnostics；25个GPU后端模块与visual所有者不公开，跨包测试仅显式inspection。无inspection release编译负例是实际可见性证据，源码声明门禁用于防止未审查的新增出口。Player SocketResource没有生产消费者，现只在test_support经cfg(test)编译；不把其夹具解析/采样职责登记成Host或新的运行Server。

## N11-16 检查API的条件边界

inspection属于显式测试能力，不进入普通构建。公开声明的条件属性是边界合同的一部分：每个登记入口须绑定直接附着的inspection cfg，cfg/cfg_attr的移除或放宽不能被声明签名清单掩盖。17入口均有属性变异和无inspection真实rustc覆盖，原声明/编译控制保留。GPU与RenderScene所有者、CPU/GPU代际及Platform设备边界不变。本次只修复AR04防回归门禁，性能和设备资格独立。

## Server／Platform能力补齐（2026-11-12，待实施）

本补充扩大产品能力目标，不改已验收的职责方向：Platform提供中立端口/设备事实，Server持领域状态，上层持玩法与组合。多平台、联网和XR均在同一Runtime/服务边界内扩展，不复制第二运行世界。

详见[能力差距、职责、状态、实际起点、拟落点与验收](../development/SERVER-PLATFORM-CAPABILITY-PLAN.md)。

## N13-08 媒体与设备实际边界

新增 `servers/media`，仅依赖 Core、Platform API 和 CPU JPEG 库。Platform 的 `camera` 端口及 Windows Media Foundation 适配器持设备身份、格式、原生线程/流和实际退休；Media 持有界视频容器、CPU帧、代际/序号和独立时钟。Rendering 的私有 `gpu_wgpu/media` 持单纹理、上传/绘制和GPU退休，公开接口只接受中立不可变帧或返回计数。可信Host `media_session` 通过原 RenderOwner 控制通道交付帧，单个未确认命令提供背压；普通关闭及load/recover先撤销许可，再退休媒体与GPU，并继续其他服务退休。

当前是一主视图内固定不超过320像素宽的媒体显示区，无通用视频UI布局、项目视频组件或guest采集入口。内容可以声明版本要求，不能声明隐私许可。Studio NativePreviewService构造选项是可信Host配置；项目命令不能授予摄像头许可或文件根。视频路径由Host验证根内地址，经Platform Files有界读取，Media只解码字节，不访问文件/网络。Resources仍持原内容与CPU租约，不持设备帧、媒体时钟或GPU纹理；外部帧不进入World、存档、复制和权威Tick。

Windows采集、跨桌面AGMJPEG1视频、XR拒绝边界分别验收。Linux/macOS采集适配器与XR运行实现尚未完成，不能把后端缺口写成仅缺设备；用户的XR头显本轮不在现场，XR实机条件继续NOT_RUN。详见 [N13-08合同](../development/contracts/N13-08-MEDIA-DEVICES.md)，不得据此提升N13-02、Web、性能或设备资格。
