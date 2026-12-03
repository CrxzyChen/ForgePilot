# 引擎建设工作流

构建缓存、测试工作副本和长期验收文件的目录及清理命令见[工作区文件存放说明](development/WORKSPACE-STORAGE.md)。

当前主线（2026-11-17，计划修订162）：N17-01新增3条验收通过。4个TypeScript、188条标准lint及Guest C1／Composition C4已逐项修复；旧失败日志保留。三桌面实际制作、普通Player／Studio和独立包通过。原101任务303验收保持；9431原检查中9400逐字节不变，31份原断言与身份保留。外围暂停，性能/设备/SDK/发行独立；Ubuntu使用更宽等待的功能回放，原固定时序三次失败保留。下一项待选择，N08-09仅资格游标。下文N16及更早结论为对应时点历史。

N17-01见[工程收敛合同](development/contracts/N17-01-ENGINEERING-QUALITY.md)和[验收](../artifacts/engine-product/N17/01-engineering-quality/acceptance.json)。UI的SourceHandoffUI按项目持提示/等待/退休token，旧chooser和迟到结果不能影响新项目；DocumentSession与原Coordinator继续持源及保存准入。Validation沿原schema生成静态JS和类型facade，无动态编译或CSP变化。SDK声明本体不改，精确登记N15已交付差异并保留原声明断言，发现/准入对齐显式pause/2。Runtime、Servers和Platform的2719份原生输入逐字节未改，Rust1930通过/0失败/225ignored及绑定构建仅在身份一致时复用，本轮未重跑Rust。原26文件50测试、7组语义回归、106项安装SDK、8组ADR0029门禁、33包695负例通过；三桌面Electron39组/9次预览和72条普通路径（独立包48、Studio24）通过；Ubuntu功能回放增加恢复等待，原固定时序失败不改判。

历史 N16-04 验收（2026-11-17，计划修订160）：N16-04新增3条验收通过。调试会话可显式完成当前Tick，在提交边界保存完整World，并以同源新会话恢复原Tick/状态。旧/7、纯进度/8、load/1和/2、默认拒绝及原断言/失败保持。三桌面实际制作、普通Player/Studio与独立Development/Release通过。原100任务300条、9419检查保持；暂停栈/VM堆、跨场景续栈和通用runtime.start持久化另列。外围暂停，性能/设备/SDK/签名独立，下一制作项待选择；N08-09仅资格游标。下文N16-03及更早为历史范围。

N16-04见[完整World调试合同](development/contracts/N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](../artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

N16-03见[调试保存合同](development/contracts/N16-03-DEBUG-PROGRESS-SAVE.md)与[验收](../artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)。Runtime唯一持有玩法进度，在原成功提交点发布只读观察；Application校验新纯进度封套，Host捕获当前session/revision/stop后准备可信写入进程，ready后再次核对来源与停止身份，再发一次commit。准备可取消；commit后停止必须等待真实结果，断链/超时报告未确认，不自动重试或伪造回滚。UI仅持写入意图/回执；Storage复用原锁/容量/原子替换，Platform不解释玩法。新进度通道256KiB与旧调试快照32KiB分离；普通Runtime无调试进度复制。三桌面完整Electron33组/9次普通预览、新Host18组、原组合/加载Host30组、72条普通路径（独立包48、Studio24）通过，包括/8同版本、跨版本、迁移拒绝重试及旧/7恢复。当前完整Rust1924通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4旧失败保持。未增加第二套迁移器、VM、World或文件后端。

N16-02见[调试进度交接合同](development/contracts/N16-02-DEBUG-PROGRESS-LOAD.md)与[验收](../artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)。`runtime.script_debug.load_progress`明确选择`native-save-evolution-debug-load/1`及当前session/revision/stop和普通预览槽位。Application复用完整原存档封套、精确兼容表、资源、schema和迁移校验，Host只传一次性候选并复核来源/代际，Runtime在未运行候选安装进度；候选成功后才取消旧未提交Tick、退休旧栈并接入新会话。准备失败保留旧停止；停止取消并等待候选退休；候选不入闲置worker池。UI只展示回执和真实局部变量，Storage/Platform原I/O不变。旧入口、原精确修订与旧格式拒绝保持；新入口不恢复或保存旧暂停栈，加载不改写存档字节，原Storage空锁侧文件沿用。三桌面完整Electron27组/9次普通预览、新Host15组、旧组合Host15组、普通交付36条（独立包24、Studio12）通过。当前源码完整Rust重跑1919通过/0失败/225ignored；原TS4、标准lint188及两项SDK旧失败保持，性能与设备资格独立。

历史 N16-01 记录（2026-11-17，计划修订154）：N16-01新增3条验收通过，已接通选入存档演进项目的当前保存源调试。三桌面实际Electron制作/调试、普通Player/Studio及独立Development/Release均有当前来源证据；原97任务291条及N15/N14记录保持。调试中的存读档/迁移、暂停栈保存和跨场景继续仍未实现。下一制作项待用户选择；外围暂停，性能/设备/SDK/签名发行独立。N08-09仅为独立资格游标，不代表启动授权。下文N15及更早结论是对应时点记录。

N16-01见[组合合同](development/contracts/N16-01-SAVE-EVOLUTION-DEBUG.md)与[验收](../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)。Studio显式选择`native-save-evolution-source-debug/1`，复用原`native-script-debug/1`真实VM和停止身份；已声明项目从当前场景初态/Tick调试，无需删除release/兼容表。Host只持选择、会话与只读回执；Compiler仍准入完整保存源，Application独占普通存档迁移，Runtime独占真实事务/调用栈，Servers/Platform无新增玩法或调试状态。原默认Host拒绝保持；新组合在读写槽位或场景替换前拒绝。源/release更改要求重编译重启。三桌面完整Electron21组/9次普通预览、Host15组、普通交付36条（独立包24、Studio12）及实际玩法保存/加载/场景操作3项拒绝通过。原9398检查未改，2704 native/2507测试输入及工具身份未变时复用Rust1914通过/0失败/225ignored；本轮未重跑Rust。原SDK摘要/操作表两项失败、TS4和项目标准`npm run lint`范围188条保持。

当前声明门禁执行 `node scripts/check-n15-current-architecture-declarations.ts`，实际源码守卫执行 `node scripts/check-r10-architecture-guard.ts`；原P64-02历史对照仍保留2/3，不将新检查冒称原检查转绿。原Control执行 `node scripts/check-r10-architecture-control.ts`，本轮3/3已实际命中取消/退休阶段。


2026-11-15 当前结论：N13-11受限平台预检与拒绝子集已验收，任务仍IMPLEMENTING：Platform持中立合同和不可用事实，Host/导出工具执行有界准入，Servers/Runtime无厂商状态；显式受限目标不再被忽略后生成桌面包。三桌面普通Player/Studio各28项、真实MCP及拒绝后普通导出通过；Mac标准输出管道适配已修复。用户确认无SDK/设备，原A1保持NOT_RUN，厂商端口/目标运行未交付。N13-02、08、09、Web、原失败、性能与设备资格继续独立。 详见[N13-11合同](development/contracts/N13-11-RESTRICTED-PLATFORM-PORTS.md)。

N12-10实际实现与验收见[渲染功能档位合同](development/contracts/N12-10-RENDERING-TIERS.md)：Platform报告设备事实，Rendering持base/enhanced选择、可选效果/预算及代际历史，Application验证项目目录闭包；上层只提交参数及读取语义结果。两档与low/medium/high独立，降级必须显式声明，required不可降级。复用原曝光/空间光照和通道所有者，普通双Host/双View与真实离屏像素通过；仍不代表低端兼容后端、性能或设备矩阵通过。

N12-09实际实现与验收见[音频路由与空间声像合同](development/contracts/N12-09-AUDIO-ROUTING.md)：Audio Server持有界总线图、低通历史、PCM游标/租约和立体声像；World Systems持有权限的意图、逻辑时钟与提交校验，Presentation只交付提交行，Platform仅持设备/格式/代际。显式audio/3接普通双Host，新选择清退原逐声部总线增益分支，原版本保持。固定PCM/模拟端点证据与人工听音、实体设备和性能资格分开。

N12-08实际迁移与验收见[二维导航与有界避障合同](development/contracts/N12-08-NAVIGATION-2D-AVOIDANCE.md)：Navigation Server持XY多边形/洞、路径及有界避障/表面查询；World Systems持语义绑定、权限和统一物理意图；Physics持最终碰撞/pose，Runtime持Tick/暂停/存档安装，Platform无导航状态。新版本接入普通2D/3D双Host，旧3D专用Systems与2D空提交路径已替换，原版本入口和断言保持；规模性能与设备资格独立。

N12-07实际迁移与验收见[复合碰撞体与关节合同](development/contracts/N12-07-COMPOUND-JOINTS.md)：Physics Server独占几何/关节连接/求解器与检查点，World Systems持语义绑定/两端权限/待提交意图，Runtime持Tick与失败隔离及存档组合，Platform无物理状态。2D/3D固定、铰链、定距与1–16子形状已接普通双Host。旧重复Collider构造清退；新旧源/检查点显式分版，关节预制体/流式端点等明确拒绝；性能和设备资格独立。

N12-06实际迁移与验收见[设备输入合同](development/contracts/N12-06-DEVICE-INPUT.md)：Platform持原生设备/连接代际/振动与触摸身份，Interaction持死区/动作映射修订/按下态及语义记录，UI/Presentation持可见导航与布局，Host组合，Runtime/World只接收语义输入。Interaction新增对Platform API的单向依赖，不依赖Driver；原release已统一为多来源恢复及有序fence。普通双Host通过；实体手柄/触摸/振动NOT_RUN，虚拟键盘Unsupported，性能/设备资格独立。

N12-05实际落点与验收见[Rendering字形图集合同](development/contracts/N12-05-GLYPH-ATLAS.md)：Text保留不可变alpha/字体与CPU租约，Presentation/UI保留布局/裁剪与View状态，Rendering独占设备页/槽/范围缓冲/批量上传/完成租约，Platform仅提供设备/队列事实。原独立字形GPU分配已清退；六幅原路径画面零差异，普通双Host文字/输入通过。性能、物理显存和设备矩阵仍独立。

N12-04实际迁移与验收见[项目字体与基础复杂文字合同](development/contracts/N12-04-PROJECT-FONTS.md)：Resources持不透明校验字节，Text持不可变字体/回退、OpenType/BiDi排版与CPU字形，UI持布局/选择，Rendering消费定位字形。普通Player及Studio项目预览已验证；独立UI编辑器仍用旧版本。N12-05已接入图集；扩展排版和性能/设备资格单列。

N12-03实际代码、迁移及验收见[窗口与输入生命周期合同](development/contracts/N12-03-WINDOW-INPUT-LIFECYCLE.md)：Platform提供OS事实与设备操作，Interaction持输入会话，UI/Presentation持文档/选择和View状态，Application持暂停/恢复策略，Host按窗口身份路由和退休。普通双Host单/双窗口已验证；物理IME、混合显示器DPI、其他平台与性能/设备资格不由本轮功能测试推出。

N12-02实际迁移、状态和调用见[系统与提供者实施合同](development/contracts/N12-02-SYSTEM-PROVIDERS.md)：Platform独占文件/流/锁与系统位置，Resources负责CPU读取/身份/预算，Storage负责容器与顺序，Application负责捕获与候选安装；同一上层已验证本机和有界流，普通Host保持本机选型。

N12-01当前证据与调用边界见[能力档案实施合同](development/contracts/N12-01-CAPABILITY-PROFILES.md)。Platform只报端口/设备事实，Servers声明有限领域合同，Compiler只验证并携带需求，Application依据可信安装档案做最终准入；原SDK、领域验证和预算仍有效。

N11-16来源结论：N11-16已关闭AR04 Rendering inspection门禁覆盖缺口：17入口绑定条件属性、85种移除/放宽/伪装变异拒绝、51项普通release编译正反例通过，原35项控制与全部原断言保留。实际29包/187负例、八组原28领域用例及新跑普通Player/Studio各51/51通过。完整Rust经源码/输入/二进制哈希一致后复用1668成功/0失败/220原ignored；N11-16未改运行实现。详见[N11-16验收](development/contracts/N11-16-RENDERING-INSPECTION-GUARDS.md)。N11-01–16已完成限定架构验收；性能、设备和完整产品资格独立，当时下一项N08-09。

阅读范围：以下N11各阶段计数、失败和“下一项”均属于当时来源；当前规划以本页首段、能力补齐方案及唯一计划为准，既有架构验收以N11-16合同为准，原N11-15三项关闭记录及AR04漏检证据保留。
历史N11实施指令（2026-11-11，仅适用于已登记N11范围）：用户已授权从 N11-01 冻结实际职责/依赖/行为基线并按计划逐步重构，普通路径验证后清退旧实现。当前施工与验收状态以唯一计划的 architectureRevision.currentTask 和各项证据为准。原 C11-A1 交付和 N08-09 性能资格保留独立归属，验收只按新证据更新。

2026-11-11 文档入口更新：[ADR 0035](architecture/0035-layered-engine-composition-servers-platform.md) → [完整目标架构](development/ENGINE-MAINLINE-ARCHITECTURE.md) → [实际迁移/拆分/顺序/验收清单](development/ENGINE-CODE-ORGANIZATION.md)。唯一 ENGINE-PLAN.json 的 N11-01–07 已按各自来源限定验收；完整 Rendering owner 与 Text 字体/排版/CPU 字形服务已迁入，N11-07 Audio 与 N11-10 Storage 已完成各自限定验收，N11-08 WorldRuntime/Scene/Behavior 已完成限定验收，N11-09 已完成限定迁移验收，N11-11 共享应用已完成限定迁移，N11-12 总审计已完成，下一项 N08-09。C11-A1 / N08-09 和原证据不改判，后续代码实施按用户指令推进。

唯一计划：[ENGINE-PLAN.json](development/ENGINE-PLAN.json)。先读[建设总纲](development/ENGINE-DEVELOPMENT.md)、[目标架构](development/ENGINE-MAINLINE-ARCHITECTURE.md)、[实现规格](development/ENGINE-IMPLEMENTATION.md)和[验收规格](development/ENGINE-VALIDATION.md)。N10-01–08 职责迁移、支撑服务、普通入口和执行模型已验收，N11-08 与 N11-10 Storage 已完成；历史游标 N08-09 仅表示独立性能资格，当前施工以首段为准；执行模型实测与清退见 N10-08 合同，完整性能资格仍开放。旧R/D推进已取消，旧N阶段日志只供查证。

## 工作顺序

1. 读取机器计划的architectureRevision.currentTask及任务前置。明确用户本次交付范围；显式请求优先。
2. 读取[代码组织方案](development/ENGINE-CODE-ORGANIZATION.md)，明确本步状态所有者、端口、依赖及清退对象。从基线提取适用原契约、失败和断言；新增库边界先更新ADR0029/实际门禁，不做全工程重复审计。
3. 在唯一运行库和既有依赖上限内实现可跑纵切。逻辑模块不自动增加进程、序列化或全世界复制。
4. 运行与风险匹配的定向检查，查看实际用例、失败和忽略；共享行为变化后验证普通Studio/Player。
5. 删除本步被替代的字段、调用和临时适配，登记原对象到新所有者的映射及来源绑定证据。只更新有证据的验收，再生成文档/清单；产品资格和发布权限分开。

## 实际入口参考

此表用于定位实现，不决定目标职责，也不代表新框架已经接入。

| 修改域 | 当前实际入口与 owner | 边界 |
| --- | --- | --- |
| 应用与普通入口 | engine-application::GameSession/execution；player::entry/bootstrap/host；studio/workspace/native-preview-service | 薄 Player 执行 OS 适配；两端共用应用组合 |
| 权威世界、场景与行为 | engine-runtime::execution::WorldRuntime、scene、behavior、systems；engine-world、engine-script-quickjs | 顺序 Tick、事务、提交/恢复；World/VM 不向呈现外露 |
| 呈现与输入 | engine-presentation::projection/view/frame/audio；engine-interaction | 消费已提交状态，拥有 View/派生绑定；输入返回权威准入 |
| 模拟 Servers | servers/physics、navigation、animation | 通用算法及后端状态；世界映射/权威写回在 World Systems |
| 渲染 | servers/rendering::{RenderingServer,Renderer,data,diagnostics}；内部gpu_wgpu | 独占 RenderScene/GPU generation/退休；上层通过服务端口 |
| 文字与 UI | servers/text；ui；ui-host | 字体/排版/CPU 字形、布局/命中、协议进程分开；GPU 图集归 Rendering |
| 音频 | servers/audio；engine-presentation/audio；platform/drivers/src/audio | Server 播放/混音，Presentation 交付意图，Driver 执行设备流 |
| CPU 资源 | servers/resources；Rendering/Audio 私有内容适配 | CPU 内容版本/租约与 GPU generation 分离 |
| 存储 | servers/storage；runtime/persistence；application/persistence | 容器 I/O、玩法捕获、候选安装分开；Platform 仅文件操作 |
| 平台 | platform/api、platform/drivers、platform/drivers/wait | 中立契约/实际设备完成；不拥有玩法、服务算法或调度 |
| 创作与宿主 | contracts、sdk/game-sdk、compiler、runtime-host；workspace/commands/external-art | 纯契约、准入、进程和冷创作各自归属；无每 Tick 编辑工具调用 |

依赖上限见[ADR0029](architecture/0029-engine-architecture-layout.md)，本次方向见[ADR0035](architecture/0035-layered-engine-composition-servers-platform.md)。既有线程与平台约束见[ADR0032](architecture/0032-asynchronous-game-host-services.md)；不依据新名称擅自改变执行方式。

## 定向验证

文档：`npm run sync:engine:board-docs`、`npm run check:engine:planning`。运行实现：按实际模块选择原Rust/TS检查、普通入口纵切和生命周期；具体用例身份从当前测试与合同查找，不编造命令或用零退出码代替覆盖。共享依赖改变时运行ADR0029实际依赖门禁。完整矩阵、设备和长时测量按N08/N09适用标准执行。

默认不启动/替换用户客户端，不安装、打包或发布。需要交互输入测量时明确焦点要求并遵守现有授权，失焦则停止注入。文档维护不需要重跑游戏性能。

## 记录规则

活动规格只保留当前设计和决策；逐轮诊断/实验进入artifacts并以结构化记录绑定来源。失败不覆盖、忽略不改成功、设备暂缓不伪报完成。旧推进全文与恢复方法见[归档记录](development/RESET-RECORD.md)。新Goal需显式请求，本轮实施不创建或恢复Goal。

N11-02 后实际平台入口为 `crates/platform/api`、`crates/platform/drivers` 与 `drivers/wait`；旧 Player graphics/window/wake 路径已删除。A1/A2本轮验证已通过，性能资格仍开放，见[平台合同](development/contracts/N08-09-PLATFORM-CADENCE.md)。

## N11-06 文字服务入口

字体/度量/CPU 字形：`crates/servers/text/src/{font,flow,run,server,legacy}.rs`；中立数据：`crates/engine-core/src/text.rs`；节点布局/命中：`crates/ui/src/document_v2`；独立协议进程：`crates/ui-host/src/bin`；GPU 字形纹理与上传：Rendering 私有 `gpu_wgpu/ui_raster_v2.rs`。UI 使用显式 Metrics，不能重新加入字体算法。两个 UI 可执行文件使用 `cargo build --locked --offline -p ai-game-ui-host --bins` 构建，二进制名/协议不变。

迁移检查：`scripts/engine-product/layered/text-audit.py`、`text-integration-gpu.py`、`text-raster.py` 和 `text-device-probe.rs`；原失败/忽略及普通双端必须与冻结基线对照。

## N11-07 音频服务入口

播放/解码/PCM/设备代际策略：`crates/servers/audio/src/`；World 权威意图：`engine-runtime/src/systems/audio*`；提交投影：`engine-presentation/src/audio/`；可靠交付和线程装配：`player/src/audio/`；中立流契约：`platform/api/src/audio.rs`；原设备及回环实现：`platform/drivers/src/audio/`。禁止把 Sink/声音缓存放回 Driver，或把 Runtime/World 放入 Audio Server。

验证入口为 `scripts/engine-product/layered/{audio-audit,audio-device,test,build,run,analyze}.py` 与原 R10 / N11 分层门禁。必须保留真实失败/ignored、普通双端和实际设备关闭证据。

## N11-10 Storage 服务入口

- Server：`crates/servers/storage/src/{container,file_port,server,receipts}.rs`，仅 Platform API 生产依赖；实际 NativeFiles 在 Host Context 注入。
- Runtime：`persistence/mod.rs` 自有 DTO/编码/语义解码，`execution/persistence.rs` 会话捕获与 commit 输入。
- Application：`engine-application/src/persistence/{capture,candidate,jobs,delivery}.rs` 组合附件、来源和候选，`replacement.rs` 协调安装；Player 只保留外部I/O/消息适配，不保留旧 storage 算法转发。
- 验证：受影响 Storage/Player/Runtime/Platform 原测试 → 全 Rust → guard/composition/world → `npm run check:engine:layers` → 绑定 release 普通双宿主；每项失败保留实际身份与来源。

任务编号修正、现有接口足以提前拆分的依据、冻结与验收见 [N11-10 合同](development/contracts/N11-10-STORAGE-SERVER.md)。

### N11-09 实际入口

`crates/engine-presentation` 持已提交投影与 View/UI 上下文；Interaction 持已显示命中状态，Host 的 `ui_host`/`host::render` 处理动作提交和真实呈现回执。`scripts/engine-product/layered/views-audit.py` 维护原断言/测试映射，`accept-views.py` 校验来源、双阶段普通路径及旧失败，`npm run check:engine:layers` 校验 28 包/82 反例。迁移完成范围见 [合同](development/contracts/N11-09-PRESENTATION-VIEWS-INTERACTION.md)，该28包/82反例是N11-09当时证据；共享Application已在N11-11完成。

### N11-11 当前入口与验证

`crates/engine-application` 是实际共享应用；`GameSession` 控制生命周期，`ExecutionOwner` 组合唯一 Runtime 和投影，`player/src/host` 适配线程/设备。运行 `application-audit.py` 保留原断言/测试，`application-lifecycle.py` 验证普通进程控制与无头路径，`accept-application.py` 核对迁移/两阶段普通路径/原失败；`npm run check:engine:layers` 在N11-11验收时校验29包/93个负例。最终来源绑定和范围见 [合同](development/contracts/N11-11-APPLICATION-SESSION.md)。N11-12总审计及N11-13/14/15遗留修复已完成限定验收，N08/C11资格不继承。

### N11-12 总审计入口

`final-ownership.py` 核对 21 个实际模块与迁移链；`final-run.py` / `final-run-tails.py` 分别运行同条件普通/诊断配对，`final-analyze.py` 保留 51 项原业务断言；`final-cost.py` / `final-diagnostic.py` 分项核对成本；`final-headless.py` 对照同包 180 Tick；`accept-final.py` 验收来源与失败/资格隔离。运行记录只在绑定来源和冻结方法上成立。完整结果见 [N11-12](development/contracts/N11-12-OVERALL-ACCEPTANCE.md)，性能失败与 N08/C11 原状态保留。

## ADR 0029 当前领域检查（N11-13）

八组入口为 `node scripts/check-r10-architecture-{contracts,compiler,world,guest,host,presentation,composition,guard}.ts`（花括号表示逐个名称，不是 PowerShell 命令展开）。分层检查仍用 `npm run check:engine:layers`；定向修复检查为 `node scripts/check-adr0029-repairs.ts` 与 `node scripts/check-adr0029-preview-deadline.ts`。后者核对来源绑定的真实预览/取消原用例和期限负例；产品来源变化时先重跑实际预览用例并更新其证据指针，不能继承旧 PASS。

精确演进登记在 `docs/design/ADR0029-CURRENT-EVOLUTION.json`；旧快照在 ADR0029/evolution-01 保留。新增 schema/DTO/SDK 演进必须单独冻结、验证精确旧值/新值/类型和负例，不能再简单重置期望摘要。未登记变更应失败。

Rust 完整检查仍通过 `node scripts/check-r10-architecture-rust-regression.ts` 执行，使用隔离静态资源目录和 --no-fail-fast。领域证据允许报告“相关用例通过 / 完整回归 FAIL”；严格完整回归仍必须零失败，三个原失败在 N11-14 已按合同修复；严格总门禁仍要求零失败，禁止吞掉以后出现的失败。旧 1,634 是当时实际执行数，其中提前终止漏掉后续目标；当前 1,884 补齐 250 个未执行用例。N11-13 不复活历史 R10 最终资格或取消的 R17 计划。

## N11-14 修复后检查

当前完整 Rust 门禁已通过：`node scripts/check-r10-architecture-rust-regression.ts`，1,888 实际用例、0 失败、220 原 ignored。前文 N11-13 的 1,884/3 失败属于修复前记录。生产修改后的实际完整验证和普通 release 来源必须重新绑定，不能复用旧通过。源码保留审计为 `scripts/engine-product/layered/audit-rust-observation-repair.py`；它保留原断言/ignore 身份，不能代替 Rust 执行。

恢复计数对照先验证真实规范化捕获 1，再在测试局部比较旧起点 0。不得据原断言仍是 0 推断实际恢复没有捕获工作。完整修复证据和普通双端见 N11-14 合同；原 N08/N09/设备资格仍独立。

## N11-15 当前 API 与测试隔离门禁

`npm run check:engine:layers` 校验实际29包依赖、Rendering公开声明清单及别名/类型/嵌套重导出负例、Socket测试隔离和旧路径退休。60条moduleDebt仅是冻结记录，实际存活旧债为0。`rendering-api-privacy.py <attempt> --binding <release binding>` 使用同源无inspection库运行51项真实rustc正反例（原35项加16方法负例）；未执行真实编译不能用声明扫描替代。对公开服务/data/diagnostics的扩展必须审查并显式更新N11-RENDERING-PUBLIC-API.json，不可自动接受新导出。

`api-cleanup-audit.py` 保留2815原测试声明/16614断言及Socket字节/身份/ignore；`accept-api-cleanup.py` 核对两个切片完整Rust、原28领域用例、四次普通运行及生命周期来源。历史脚本绑定当时来源，不要求旧验收在新来源上重写PASS；新的实现仍需新的同源证据。性能与设备独立按N08/N09推进。

## N11-16 inspection门禁维护

新增或修改测试检查API时，审查N11-RENDERING-PUBLIC-API.json的inspectionEntries，保留原surfaces声明断言。每个入口必须有直接附着的inspection cfg、真实普通构建编译用例和属性变异控制；源码扫描不执行任意cfg/cfg_attr的Rust语义求值，条件表达式改写必须显式审查。运行check:engine:layers及rendering-api-privacy.py，两者分别验证源码合同与rustc实际可见性。当前17入口、85新增属性变异、51编译正反例；原失败保留，普通双端51项与性能设备资格分开。完整Rust的来源一致复用规则见N11-16。

## Server／Platform能力补齐（2026-11-13，N12-01–10已验收，其余待实施）

2026-11-13最新用户已明确授权N12-11实施，并提供Ubuntu目标；Linux/macOS实际运行仍须证据，覆盖此前仅文档限制；不自动续跑后续实现、历史Goal、安装或发布。性能N08-09与设备验收独立，本次未启动。

详见[能力差距、职责、状态、实际起点、拟落点与验收](development/SERVER-PLATFORM-CAPABILITY-PLAN.md)。
