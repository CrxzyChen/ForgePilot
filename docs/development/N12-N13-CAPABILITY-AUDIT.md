# N12／N13 能力与分层复核

当前主线（2026-11-17，计划修订162）：N17-01新增3条验收通过。4个TypeScript、188条标准lint及Guest C1／Composition C4已逐项修复；旧失败日志保留。三桌面实际制作、普通Player／Studio和独立包通过。原101任务303验收保持；9431原检查中9400逐字节不变，31份原断言与身份保留。外围暂停，性能/设备/SDK/发行独立；Ubuntu使用更宽等待的功能回放，原固定时序三次失败保留。下一项待选择，N08-09仅资格游标。下文N16及更早结论为对应时点历史。

N17-01见[工程收敛合同](contracts/N17-01-ENGINEERING-QUALITY.md)和[验收](../../artifacts/engine-product/N17/01-engineering-quality/acceptance.json)。UI的SourceHandoffUI按项目持提示/等待/退休token，旧chooser和迟到结果不能影响新项目；DocumentSession与原Coordinator继续持源及保存准入。Validation沿原schema生成静态JS和类型facade，无动态编译或CSP变化。SDK声明本体不改，精确登记N15已交付差异并保留原声明断言，发现/准入对齐显式pause/2。Runtime、Servers和Platform的2719份原生输入逐字节未改，Rust1930通过/0失败/225ignored及绑定构建仅在身份一致时复用，本轮未重跑Rust。原26文件50测试、7组语义回归、106项安装SDK、8组ADR0029门禁、33包695负例通过；三桌面Electron39组/9次预览和72条普通路径（独立包48、Studio24）通过；Ubuntu功能回放增加恢复等待，原固定时序失败不改判。

历史 N16-04 验收（2026-11-17，计划修订160）：N16-04新增3条验收通过。调试会话可显式完成当前Tick，在提交边界保存完整World，并以同源新会话恢复原Tick/状态。旧/7、纯进度/8、load/1和/2、默认拒绝及原断言/失败保持。三桌面实际制作、普通Player/Studio与独立Development/Release通过。原100任务300条、9419检查保持；暂停栈/VM堆、跨场景续栈和通用runtime.start持久化另列。外围暂停，性能/设备/SDK/签名独立，下一制作项待选择；N08-09仅资格游标。下文N16-03及更早为历史范围。

N16-04见[完整World调试合同](contracts/N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](../../artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

N16-03见[调试保存合同](contracts/N16-03-DEBUG-PROGRESS-SAVE.md)与[验收](../../artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)。Runtime唯一持有玩法进度，在原成功提交点发布只读观察；Application校验新纯进度封套，Host捕获当前session/revision/stop后准备可信写入进程，ready后再次核对来源与停止身份，再发一次commit。准备可取消；commit后停止必须等待真实结果，断链/超时报告未确认，不自动重试或伪造回滚。UI仅持写入意图/回执；Storage复用原锁/容量/原子替换，Platform不解释玩法。新进度通道256KiB与旧调试快照32KiB分离；普通Runtime无调试进度复制。三桌面完整Electron33组/9次普通预览、新Host18组、原组合/加载Host30组、72条普通路径（独立包48、Studio24）通过，包括/8同版本、跨版本、迁移拒绝重试及旧/7恢复。当前完整Rust1924通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4旧失败保持。未增加第二套迁移器、VM、World或文件后端。

N16-02见[调试进度交接合同](contracts/N16-02-DEBUG-PROGRESS-LOAD.md)与[验收](../../artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)。`runtime.script_debug.load_progress`明确选择`native-save-evolution-debug-load/1`及当前session/revision/stop和普通预览槽位。Application复用完整原存档封套、精确兼容表、资源、schema和迁移校验，Host只传一次性候选并复核来源/代际，Runtime在未运行候选安装进度；候选成功后才取消旧未提交Tick、退休旧栈并接入新会话。准备失败保留旧停止；停止取消并等待候选退休；候选不入闲置worker池。UI只展示回执和真实局部变量，Storage/Platform原I/O不变。旧入口、原精确修订与旧格式拒绝保持；新入口不恢复或保存旧暂停栈，加载不改写存档字节，原Storage空锁侧文件沿用。三桌面完整Electron27组/9次普通预览、新Host15组、旧组合Host15组、普通交付36条（独立包24、Studio12）通过。当前源码完整Rust重跑1919通过/0失败/225ignored；原TS4、标准lint188及两项SDK旧失败保持，性能与设备资格独立。

N16-01见[组合合同](contracts/N16-01-SAVE-EVOLUTION-DEBUG.md)与[验收](../../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)。Studio显式选择`native-save-evolution-source-debug/1`，复用原`native-script-debug/1`真实VM和停止身份；已声明项目从当前场景初态/Tick调试，无需删除release/兼容表。Host只持选择、会话与只读回执；Compiler仍准入完整保存源，Application独占普通存档迁移，Runtime独占真实事务/调用栈，Servers/Platform无新增玩法或调试状态。原默认Host拒绝保持；新组合在读写槽位或场景替换前拒绝。源/release更改要求重编译重启。三桌面完整Electron21组/9次普通预览、Host15组、普通交付36条（独立包24、Studio12）及实际玩法保存/加载/场景操作3项拒绝通过。原9398检查未改，2704 native/2507测试输入及工具身份未变时复用Rust1914通过/0失败/225ignored；本轮未重跑Rust。原SDK摘要/操作表两项失败、TS4和项目标准`npm run lint`范围188条保持。

N15-07见[端到端合同](contracts/N15-07-END-TO-END-DELIVERY.md)与[验收](../../artifacts/engine-product/N15/07-e2e-delivery/acceptance.json)。同一项目串联64操作/32文件事务、完整9部件/4clips角色、八关卡及入口/目标场景、动态prefab、暂停与既有动画音频、64格背包/32任务、源码断点和两版显式进度迁移。源码调试在未选入演进时运行，之后通过实际审阅选入；不宣称两种模式可同时组合。SourceEditor重复声明已清退，规范SDK文本成为语言服务唯一源。三桌面各自保存源、普通运行和独立包身份逐项对应；失败输出清理、原档保留、重建、冷恢复和退休均有证据。原9393检查未改，Rust1914通过/0失败/225ignored仅在2704 native和2507原测试输入、工具完全相同时复用，未冒称本轮重跑。原SDK摘要/操作表两项失败、TS4及全仓lint188（Workbench3为其子集）保持。


原审计：2026-11-15，计划修订120。CA01实施补充：计划修订122，见下节及[合同](contracts/CA01-ACCESSIBLE-TEXT-CONTRACT.md)。以下原审计计数和来源保持。原审计范围：对照 Godot 官方 stable 文档、ADR 0029／0035、实际源码与来源绑定证据；该原始审计只更新文档和计划，不改生产实现、原断言或失败记录。机器结果：`artifacts/engine-product/N13/capability-audit-20261115-01/audit.json`。后续缺口的唯一调度记录为 `ENGINE-PLAN.json → capabilityExpansion.audit.followUps`，CA 编号不是替换原任务的新验收树。

## 原审计结论与证据边界（修订120）

**N12 的12项、N13 的7项完成了各自明确的有界合同；N13-02／08／09／11仍为IMPLEMENTING，各自A1保持NOT_RUN，A2/A3仅在已记录子集PASS。** 不能把“大项名称”理解成同名 Godot 子系统全部能力，也不能把所有未完成项都归因于缺设备。

已登记的分层主干、状态归属和依赖方向到位；本轮未发现新的 Server→World/Runtime 反向依赖或已登记旧 owner 回流。495条已登记退休路径仍全部不存在。CA01后续已关闭辅助文本只读元数据/动作一致性；完整辅助编辑仍为代码缺口；跨平台驱动和领域能力的缺项也须保留。因而可说“既定职责迁移及已登记旧实现清退完成”，不能说“引擎能力全部齐备、无任何架构或产品问题”。

| 原审计核查 | 结论及使用范围 |
| --- | --- |
| 修订120生产输入 | native 2606、host 1604项内容哈希与N13-11最终来源一致；本轮不改实现或原测试 |
| 新跑依赖/结构检查 | 分层679项通过；ADR0029八组28项通过；核对实际Cargo/TS规则而非仅看目录 |
| 原普通路径证据 | 哈希复核后复用三桌面各28项普通Player／Studio NativePreviewService及受限目标拒绝后正常导出；预检/真实MCP各20/19/19项。没有宣称本轮重新启动三台机器或重验完整Electron UI |
| 原Rust/SDK | 同一源码来源的Rust 1831 PASS／0 FAIL／225 ignored、安装SDK96项及11条完整flow；本轮不重复执行、不消除ignored |
| 其他目标证据 | Android/iOS模拟器、Edge13项及历史完整Studio GUI仍限其记录源码、构建与场景；没有重绑定为本轮全源/所有目标资格 |
| 失败保留 | TypeScript原4诊断、GPU原7 PASS／1 FAIL、历史SDK哈希/静态矩阵失败及各目标历史失败均留档；不因新的结构门禁通过而改判 |
| 产品资格 | 性能、规模、长时、设备/系统/驱动矩阵、签名/安装/发行继续独立，不能从容量上限、构建成功或功能PASS推导 |

所有N12/N13已登记entryPoints与证据路径均存在。当前审计不替历史结果重新定义PASS；详细文件身份、原始结果与计数见机器审计。普通Studio服务、完整Electron壳、Player、编译准入、SDK可达性和实机资格是不同的证据范围。

## CA01实施补充（修订122）

本次改动仅收紧HostText辅助投影：读取/聚焦可用，写值、光标和选择写入不受支持，原键盘/IME编辑仍走原UI/Interaction。没有第二份文档、World状态或新Server。三个AccessKit适配库维持原版本，登记原始哈希/许可证及附加补丁；Cargo真实选用补丁，源清单和门禁覆盖。旧可编辑声明和未支持操作假成功路径已替换。

当前来源2669 native／1604 host。各桌面重新构建并跑普通Player／Studio服务；Windows原生COM测试独立验证HRESULT/只读/选择元数据和支持动作正例，普通窗口实际系统树及Sky输入另外记录；Linux直接检查AT-SPI元数据、写值/光标/选择返回和内容不变；Mac普通功能通过，外部AX仍NOT_RUN。详细实际计数、构建SHA和原始结果见`artifacts/engine-product/CA01/acceptance-01.json`，不能把COM夹具或内部报告写成Mac外部辅助技术验收。

原80任务/240条件与状态不改，495登记退休路径仍不存在；原驱动测试块、普通路径41条原断言和原失败留档。完整辅助编辑/选择归CA08/N13-09；CA02–08其余代码缺口、CA09/10环境证据、CA11–13设备/性能/发行资格不由本项关闭。移动/Web/受限目标没有新增辅助桥接；Web原不支持准入拒绝再次通过，移动与浏览器历史普通运行仍限原来源。

## 与 Godot 对照的方法

沿用“上层场景/应用组织→领域服务→设备适配”的职责分离，但不复制 Godot 的全局单例、RID、场景树或插件ABI。项目的 Resources、Storage、Animation、Application 可以保持自己的领域命名；名称不相同不构成缺失。Godot 的 Servers、Drivers、Platform 关系见[官方架构图](https://docs.godotengine.org/en/stable/engine_details/architecture/godot_architecture_diagram.html)，新增端口需要实际OS、显示/输入等适配，见[平台移植说明](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。

Godot 本身也按目标和后端提供不同能力：[Forward+／Mobile／Compatibility](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)不是同一个全功能档位；[CameraServer](https://docs.godotengine.org/en/stable/classes/class_cameraserver.html)当前官方支持列表也未给Windows提供相机feeds。因此本项目Windows先行的相机实现不能简单按“Godot在全部平台都有”判定；应比较真实端口覆盖、准入和拒绝行为。以下链接为2026-11-15查阅的stable文档，不冻结其未来内容。

## 实际职责、状态与调用

| owner／实际位置（相对仓库根） | 拥有的状态 | 允许交接与禁止越界 |
| --- | --- | --- |
| Core `crates/engine-core`；Platform API `crates/platform/api` | 语义ID、版本/预算/结果值；中立端口 | 无World、GPU、OS句柄或运行单例；能力可用不等于已经实测设备 |
| Platform Drivers `crates/platform/drivers` | 窗口/显示、输入/设备端点、OS流/权限、socket、设备完成 | 报事实和事件；不选玩法/画质，不持solver、媒体播放策略或World |
| Resources `crates/servers/resources` | CPU内容字节、版本、读取预算、缓存/租约 | 使用Files端口；字体/音频/媒体等领域解释归各服务；设备代际不使CPU租约失效 |
| Text／Rendering `crates/servers/{text,rendering}` | Text持字体/shaping/CPU字形；Rendering持RenderScene、GPU资源/图集、View效果和退休 | 上层给布局/绘制描述；Rendering私有wgpu后端使用登记的Drivers边。该受控边是实际设计，不是新发现的反向依赖 |
| Physics／Navigation／Animation `crates/servers/*` | solver、约束组、路径/区域图、采样/混合上下文 | 不依赖World/Runtime；Systems提交输入、做权限/预算/安全点写回；不因“世界驻留”命名把完整World所有权移到Navigation |
| Audio／Media `crates/servers/{audio,media}` | Audio持播放/混音/固定DSP和录音会话；Media持解码CPU帧、时钟、会话/帧代际 | Platform持设备流，Rendering持媒体GPU纹理，Host持授权/生命周期。退出退休沿现有owner链；不把设备流或GPU放入World |
| Storage `crates/servers/storage` | 容器校验、有界作业顺序、提交回执 | Application捕获/准备/安装候选；Runtime/Presentation各捕获自有状态。Storage无活World指针，Driver只做字节I/O |
| Networking `crates/servers/networking` | 帧、握手、epoch、顺序/超时、协议队列 | Platform持TCP；Application泵送；Runtime执行权威/复制准入。协议库不直接持socket/World/VM |
| WorldRuntime／Systems `crates/engine-runtime`；World／Guest | 会话玩法权威、固定Tick、提交/恢复；World存组件，Guest存VM | 唯一运行世界；Server结果经Systems写回；无头不依赖窗口/GPU。上层不反向读取live ECS |
| Presentation／UI／Interaction `crates/engine-{presentation,interaction}`、`crates/ui` | 只读投影/View、布局、已呈现命中/焦点/捕获/语义树、编辑文档 | 准备完不等于呈现完；真实回执安装输入身份。系统辅助动作经Interaction再准入，不直接改World |
| Application／Player／Host `crates/engine-application`、`crates/player`、`studio/runtime-host`等 | GameSession装配/替换、生命周期、任务和可靠回执；Host装配具体端口 | 以内部值合同组合各owner；Android窄入口调用同一Player库，WASM入口调用同一Application/WorldRuntime。浏览器ReadModel/View是派生状态，不是第二世界 |
| 内容扩展 `studio/compiler/{content-extensions,builtin-content-extensions}.ts` | 冷导入注册、预算和退休；内置QOI解码调用 | 受信任内部值ABI；最终PNG走原Resources链。没有运行时第三方动态代码或Server插件状态 |

运行交接为 Platform事件→Interaction语义输入→Runtime/System→Server结果→Runtime提交→Presentation投影→Rendering/Audio→Platform；Storage/Networking/Media由Application/Host在各自安全点组合。该交接不授予新的Cargo依赖边。ADR0029表已补齐实际33域中的`player-entry`、`web-entry`、`media`及既有Media依赖，机器白名单未修改。

## N12 逐项核对

以下“完成”均指原三条条件在既有合同/来源内PASS；完整输入、合同和证据仍在唯一计划。路径列给出实际owner的代表入口，不能据该列推定整个平台能力一致。

| 项目 | 已实现及实际代码锚点 | 仍欠缺或独立范围 |
| --- | --- | --- |
| N12-01 能力档案 | Core `capabilities.rs`、Application `capabilities.rs`、Drivers `capabilities.rs`、Compiler `engine-capabilities.ts`；版本需求、安装档案、拒绝/显式降级 | `supported/installed`不等于SDK可达、普通运行或设备qualified；新增后端须重新提供事实/验收 |
| N12-02 系统/资源/存储 | `platform/api/src/files.rs`、Drivers `files.rs/stream_files.rs`、Resources `source.rs`、Storage `server.rs`、Application `persistence/jobs.rs` | 内存受限流不是通用沙箱；移动私有目录和Web IndexedDB已有后续独立实现，其他提供者/断电资格不自动成立 |
| N12-03 窗口/文字输入/生命周期 | Drivers `window/`、Player `window_router.rs`、Interaction `text.rs`、UI `edit.rs`、Application `lifecycle.rs` | **剪贴板仅Windows**；非Windows返回Unsupported。真实混合DPI/IME/多显示器资格另列，不用事件注入替代 |
| N12-04 字体/排版 | Text `project.rs/shaping.rs/project_flow.rs/server.rs`、Resources `bytes.rs`；显式字体回退、基础水平OpenType/BiDi、簇映射和CPU缓存 | 不等于Godot完整字体格式、彩色字形、竖排/高级断行等；独立UI编辑器旧session/catalog合同不自动升级 |
| N12-05 GPU文字 | Rendering `gpu_wgpu/glyph_atlas.rs/ui_raster_v2.rs`；有界页/slot、批量上传、在途租约/代际；替换逐glyph GPU分配 | Text仍持CPU alpha；多View共享限同Renderer/device；显存/长时/吞吐资格独立 |
| N12-06 手柄/触摸/动作 | Drivers `input/mod.rs`与XInput、Interaction `devices.rs/recording.rs`、Player `host/devices.rs`；断连/失焦释放及记录 | **手柄仅Windows四槽XInput**；其他目标未实现。触摸接触/首指针子集，非通用手势/拖移；振动内部端口不等于guest API。移动虚拟键盘已在N13-02接入，桌面Unsupported |
| N12-07 复合体/关节 | Physics `shapes.rs/joints.rs/checkpoint_extended.rs`、Systems `physics_joints.rs`；复合形状/基础关节及恢复 | 高级骨段/软体见N13-05；不推导任意关节/车辆/软体算法 |
| N12-08 2D导航/避障 | Navigation `map2d.rs/avoidance.rs/steering.rs`；2D/XY复用导航域，有界邻域/代理避障 | 不是任意导航几何或大规模人群资格；区域驻留扩展见N13-06 |
| N12-09 音频总线/效果 | Audio `buses.rs/effects.rs/graph.rs/backend/mixer.rs`、Systems `audio/graph.rs` | 显式固定总线/效果及空间声像；高级DSP/输入另见N13-07，听音/第二设备独立 |
| N12-10 渲染档位 | Rendering `features.rs/quality.rs/gpu_wgpu/feature_guard.rs`、Application `source/rendering_features.rs` | base/enhanced与明确降级不等于低端兼容renderer；桌面原HDR/MSAA4/cube-array/compute要求保持。mobile2d为另选合同 |
| N12-11 桌面/无头 | Drivers `target.rs`、Runtime `bin/game-runtime.rs`、桌面Host/导出链；Ubuntu GNU/X11、macOS aarch64和Windows实际构建/运行证据 | 不是全部OS/架构/发行/设备；非Windows输入/剪贴板缺口不能被桌面启动PASS掩盖 |
| N12-12 基础纵切 | 唯一Application/Runtime/Presentation的普通mixed及各领域纵切、旧路径清退和来源清单 | 有界基础完成；不把后续N13部分项或N08/N09/C11资格标成完成 |

## N13 逐项核对与 Godot 能力差距

| 项目／状态 | 当前实际能力与owner入口 | 未实现能力及未验范围 |
| --- | --- | --- |
| N13-01 DONE | Platform `network.rs`持TCP，Networking `lib.rs`持有界会话，Application/Runtime各自`network.rs`接权威与基础复制 | TLS/UDP/WebRTC、多peer、专用无头联网Host、成熟高层RPC/预测回滚/NAT等不在当前合同；云账号/匹配托管范围外。参照[Godot多人网络层级](https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html)，不能把本地Studio IPC当游戏联网 |
| N13-02 IMPLEMENTING | `platform/drivers/src/mobile/{android.rs,ios.rs,ios.m}`、`player/mobile-entry`和原Player，显式`rendering-mobile2d/1`；Android/iOS模拟器触摸/IME/旋转/前后台/存储退出恢复已验 | iOS真实AVAudioSession中断未验，监听代码已存在；未选敏感权限/移动新领域仍缺代码。首片仅audio2和2D/UI/文字，拒绝移动TCP和未支持3D。真机/签名独立，原过载保护及恢复前提保留 |
| N13-03 DONE | `engine-application/src/browser.rs`、`player/web-entry/src/lib.rs`、Rendering `browser.rs`、`packaging/web/worker.mjs`和浏览器Drivers；同一World/QuickJS、Worker/WASI、键鼠、IndexedDB与离线包 | 只有`canvas-rectangles/1`（128矩形），无Text/UI、游戏音频、纹理/3D、物理/导航/动画、联网、Scene/Behavior等。Web AudioContext存在但`gamePlayback=unsupported`；不是Audio Server。普通tick用typed ABI和有界Float64帧包，控制JSON不能误判成每Tick复制World。其他浏览器/配额/性能独立 |
| N13-04 DONE | Rendering `features.rs`、私有`render_pipeline/post_processing.rs/imaging.rs`等；`rendering-features/2`有界SSR/HDR Bloom，每View独占GPU | 保留既有PBR/toon/探针/粒子/天气/曝光；完整GI、体积雾、任意后处理图和低端兼容后端仍未交付。项目明确选择效果/降级，Driver不静默改画质 |
| N13-05 DONE | Physics `assemblies.rs/checkpoint_advanced.rs`、Systems `physics_assemblies.rs`；3D球铰/阻尼弹簧、Driven/Simulated骨段和节点弹簧软体，16组/512体/1024约束 | 非蒙皮重定向完整流水线、布料表面/FEM/体积守恒/车辆。参照[PhysicsServer3D](https://docs.godotengine.org/en/stable/classes/class_physicsserver3d.html)的领域边界，不把“支持软体节点”写成任意软体求解 |
| N13-06 DONE | Navigation `residency.rs/residency/{topology,checkpoint}.rs`、Systems `navigation_regions.rs`；256冷区域/1024共享入口/最多8驻留网格、拓扑版本与重规划 | 非完整权威World分页/原点重定位、任意新区域/动态几何、跳跃/传送/移动平台off-mesh穿越；有界避障不证明大人群性能。对照[NavigationServer](https://docs.godotengine.org/en/stable/classes/class_navigationserver2d.html)的地图/区域/代理职责 |
| N13-07 DONE | Audio `input.rs/advanced.rs/graph.rs`，Drivers `audio/input.rs`，Player `audio/input_session.rs`；Host输入1–8声道、Mac六声道与默认端点修复、普通退出退休；audio4固定混响/压缩/解析双耳 | 非移动/Web录音、guest录音UI、测量HRTF/HRIR、任意DSP/卷积图、多监听者/遮挡；当前双声道混音不等于环绕（设备其他声道静音）。[AudioServer](https://docs.godotengine.org/en/stable/classes/class_audioserver.html)能力广度另选；实际短采集通过不等于听感/设备矩阵 |
| N13-08 IMPLEMENTING | Drivers `camera.rs/camera_windows.cpp`；Media `lib.rs/video.rs`；Rendering `gpu_wgpu/media.rs`；Player `media_session.rs`。Windows采集代码、有界AGMJPEG1文件视频/seek/时钟/最新CPU帧/代际退休 | Linux/macOS相机后端未实现且当前无设备；Windows一次640×480/30fps真实采集、绘制与退休PASS保留（来源3，后续仅收紧解析，未重复采集）。视频非通用容器/音轨同步/网络流/guest视频控件。`platform/api/src/xr.rs`只返回unsupported并拒绝session：XR实现缺失与头显不可用必须分别登记。对照[XRServer](https://docs.godotengine.org/en/stable/classes/class_xrserver.html) |
| N13-09 IMPLEMENTING | Core/UI语义、Interaction已呈现身份、Drivers `accessibility.rs`、Player `accessibility_host.rs`；AccessKit桌面桥、4096节点/32动作、Focus/Activate；Windows UIA与Linux AT-SPI限定证据 | HostText提供TextInput/value/TextRun；CA01已明确只读并拒绝SetValue/Selection，完整辅助编辑未实现；Mac外部AX缺权限另列。层级列表/高级字体/TTS、Web/移动桥接未交付。参照[DisplayServer](https://docs.godotengine.org/en/stable/classes/class_displayserver.html)、[TextServer](https://docs.godotengine.org/en/stable/classes/class_textserver.html)与[字体格式](https://docs.godotengine.org/en/stable/tutorials/ui/gui_using_fonts.html) |
| N13-10 DONE | `studio/compiler/content-extensions.ts/builtin-content-extensions.ts`、`resource-validation/qoi.ts`、素材导入Worker；受信任内部清单/值ABI，sRGB QOI→PNG，原资源链消费 | 无动态原生第三方代码/沙箱/签名/市场、运行时后端替换或其他新增格式；与Godot可载入原生共享库的[GDExtension](https://docs.godotengine.org/en/stable/engine_details/engine_api/gdextension/what_is_gdextension.html)不是等价交付 |
| N13-11 IMPLEMENTING | Platform API/Drivers `restricted.rs`；`studio/workspace/restricted-platform-preflight.ts`、`studio/compiler/restricted-platform.ts`、`packaging/restricted/preflight.mjs`；版本合同/固定事实、明确拒绝，不误导出桌面包 | 厂商端口代码未实现；同时没有获许可SDK/工具链/设备。目标构建/运行/签名/认证NOT_RUN；三桌面普通导出、MCP及拒绝通过只证明原入口不退化 |

## 目标覆盖：不要把缺代码归为缺设备

| 目标 | 有来源的普通功能 | 明确代码缺口 | 环境／资格独立 |
| --- | --- | --- | --- |
| Windows x86_64 | 原生Player/Studio服务、XInput/剪贴板、图形/音频/文件等有界合同；相机代码 | 通用媒体/XR、完整辅助编辑等领域扩展 | 一次真实相机功能PASS不等于设备/格式/热插拔矩阵；输入/多DPI/第二音频/听感及性能未qualified |
| Ubuntu x86_64 GNU/X11 | 原生图形/音频/文件、Player/Studio服务、AT-SPI基础动作 | 剪贴板、手柄、相机后端；XR | 其他发行/Wayland/架构、物理设备及性能另验 |
| macOS aarch64 | 原生Player/Studio服务、六声道输入/端点、窗口/图形/文件 | 剪贴板、手柄、相机后端；XR | 外部AX缺授权NOT_RUN；其他设备/架构、签名/性能另验 |
| Android/iOS | 模拟器共享Player首片、显式mobile2d、私有目录、触摸/IME/生命周期 | 移动联网/新音频/录音/媒体/辅助树等未接入；未选权限不能只等待设备 | iOS真实系统中断未验；实体设备、正式签名、发行和性能独立 |
| Web/WASM | Edge来源限定矩形/键鼠/保存恢复/离线包 | 大部分原生领域服务尚未接入，详见N13-03 | Firefox/Safari/移动浏览器、物理配额与性能另验 |
| 主机/受限目标 | 桌面上严格预检和拒绝 | 厂商驱动、目标构建/导出链未实现 | 获许可SDK/工具链/开发设备未提供，目标所有运行/认证NOT_RUN |

## 旧实现清退与保留路径

495条登记的旧路径逐一检查均不存在，涵盖原Player集中GPU owner、模拟服务旧位置和旧平台聚合；字形图集另有实际后端及替换检查，不把原文件内算法替换虚算为删除路径。原MCP可靠输出owner、资源/音频/存档状态及旧断言保持；N13新增域没有旧owner时，不为了凑“清退”而删除无关实现。

`legacy`或旧版本标签不自动等于架构债务：旧HUD/UI绘制、原字体/音频合同、离线存档、Studio进程IPC与有界Web/mobile2d后端仍承担明确版本行为。它们留在当前对应owner内，并有准入/拒绝边界；不能把删除兼容行为作为此次审计的“完成”。本轮结论只覆盖登记路径、实际依赖和已核对owner，不声称穷尽未来所有潜在设计问题。

## 后续实施顺序与验收

| 缺口身份 | 分类／顺序 | 责任与完成条件 |
| --- | --- | --- |
| CA01 | DONE：只读一致性 | UI/Interaction保留原文本/选择与焦点/IME；Platform明确只读并拒绝未支持写入。三桌面普通路径、Windows原生COM返回、Linux AT-SPI实际返回及16个新增变异通过；完整辅助编辑归CA08，Mac外部AX归CA10 |
| CA02 | P1基础端口代码缺口 | Linux/macOS剪贴板与手柄由Drivers实现，Interaction保留映射/释放；真实事件/失败/断连及普通Player/Studio验证，设备质量另验 |
| CA03 | P1采集后端代码缺口 | Linux/macOS相机由Drivers实现，Media/Rendering沿现有CPU/GPU边界；权限、格式、最新帧、停止/拔出/退休均真实验证 |
| CA04／CA05 | P2按目标选入代码 | Web与移动逐领域选入新合同，保留原受限子集拒绝和唯一World；普通包交互/持久化/退出纵切，不以构建替代运行 |
| CA06 | P2代码＋条件缺失 | XR先选择运行时并实现跟踪/预测/多视图/会话合同，再用头显验收；头显不在现场和代码未实现分列 |
| CA07 | 条件性代码＋SDK/设备缺失 | 获许可目标后实现厂商适配/导出，真实目标构建/输入/存档/退出；此前只承认预检，不推进目标A1 |
| CA08 | 后续领域广度 | Networking/Rendering/Physics/Navigation/Audio/Media/Text/Compiler各选有界能力；先合同再普通纵切与清退，不能把完整Godot作为一个不可验证验收项 |
| CA09／CA10 | 已实现、环境NOT_RUN | 分别补iOS系统中断、Mac外部AX证据；与未实现权限/编辑/其他相机/XR分开。可在具备条件时并行 |
| CA11 | 独立相机设备资格 | Windows一次真实相机功能PASS保留；多端点/格式/物理热插拔及长期矩阵未验，不能把软件端口模拟或视频功能当物理资格 |
| CA12 | 独立性能资格 | 原N08/N09/C11负载、输入延迟、帧时间、内存/回收、长时和规模预算；保留原失败/延期，不由架构门禁推定 |
| CA13 | 独立设备/发行资格 | 实体输入、混合DPI/192DPI、听音/路由/第二设备、系统/后端/浏览器矩阵、真机/签名/认证等；逐目标真实证据，保持未验状态 |

这是建议实施顺序，不启动新的实现、设备访问或连续Goal。当前计划游标仍为N13-11，lastCompleted仍N13-10；四项原A1不改判。Godot/Unity项目/API/插件ABI直接兼容、完整DCC替代、云运营SaaS、固化玩法及任意设备无限规模保证继续范围外。

## 本轮修正的文档漂移

ADR0029旧首段停在N13-02、域数称29且实际表缺3域，现已按机器规则同步为33域（此处统计域，Cargo包数单独核对）。Checklist移除已DONE的N13-03/04/05/06，把移动“全未开始/三条NOT_RUN”改为实际模拟器子集与A1缺口；原任务/240条条件及证据不变。N12-11“下一项N12-12尚未开始／A2/A3待复验”、N13-01“均未执行”、通用能力表的移动/Web沙箱与虚拟键盘表述、N11历史逐glyph纹理现状与N13代码位置说明均已标明当前范围。历史验收计数、失败、下一项和旧合同内容不被改写为新的运行证据。
