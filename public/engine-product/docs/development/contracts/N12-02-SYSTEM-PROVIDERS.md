# N12-02：系统端口、资源与存储提供者

状态：DONE（来源限定功能验收）。用户已明确授权本项实施；N12-03及后续能力、性能和设备资格不在本步范围。

## 冻结与边界

修改前完整源码、检查器、Host与修订76计划归档在 `artifacts/engine-product/N12/providers-before-01/`。逐输入核对后冻结同源码Rust报告 `artifacts/r10-architecture/rust-regression/run-q9AmDC/result.json`：1674通过、0失败、220原ignored；原TS四处类型检查失败及N12-01各次失败均保留。修改后重跑完整Rust、原门禁及普通Player/Studio，不继承旧性能资格。

- Platform API定义提供者地址、可读/可寻址字节流、租约、权限与原子提交能力；Drivers独占OS文件、锁、目录、系统路径与实际I/O。地址可以是本机Path，也可以是持有受限存储命名空间的地址，不能以原生File作为上层合同。
- Resources负责CPU内容身份、读取/内容大小预算、取消、校验及原有租约/作业。资源包提供者只读，不拥有GPU、存档格式或运行世界；领域解析仍在相应Server。
- Storage保留容器、校验、分区、同槽租约、作业顺序、回执及原错误优先级。所有字节操作经选定提供者，不持OS句柄；原子替换不支持时明确拒绝写入，不模拟提交成功。
- Application只捕获/准备/安装候选；拥有选定存储地址的引用，不读取文件或解释提供者内部状态。带地址的后台作业仍静态绑定，不新增每Tick动态派发、复制或线程。
- Host选择原生只读运行包和可写用户存储，继续使用原普通流程。受限流提供者有独立有界字节存储与能力，不使用进程全局挂载表；其验收不冒充移动/Web平台已交付。
- 原子可见性、文件同步与目录持久化分别声明。失败注入只证明所注入边界；没有真实断电试验，不宣称任意设备的断电持久化。

## 实施顺序与验收

1. 文件/系统端口与后端私有句柄、提供者地址 → 资源读取与存档共用提供者 → Application地址传播 → 普通Host接入及旧I/O分支清退。
2. 同一Resources/Storage上层消费本机与受限流，覆盖Unicode/大小写、只读/权限拒绝、损坏、限长、取消、原子不可用、同槽顺序与租约退休。
3. 在Application实际候选安装边界证明失败不部分安装World；原断言/ignored/错误合同保留。原Player/Studio各51项、ADR0029、分层及Rendering普通API控制验证后更新唯一计划。

## 实际调用与状态归属

```mermaid
flowchart TD
  Host[Player / Studio NativePreviewService] --> Select[Host选择提供者与地址]
  Select --> App[Application 捕获 / 候选准备与安装]
  App --> Store[Storage 容器 / 分区 / 有序作业]
  Host --> CPU[Resources CPU读取 / 身份 / 预算 / 取消]
  Render[Rendering领域解析与图集] --> CPU
  Audio[Audio领域解码与混音] --> CPU
  UI[Presentation UI资源准入] --> CPU
  Store --> Files[Platform Files 地址 / Reader / Lease / 能力]
  CPU --> Files
  Files --> Native[NativeFiles / NativePackageFiles]
  Files --> Stream[StreamFiles 有界命名空间]
  Host --> System[Platform System 可执行位置 / 用户数据位置]
```

| 位置 | 本次迁移和保留的责任 | 状态唯一所有者 |
| --- | --- | --- |
| `platform/api/src/files.rs`、`system.rs` | 地址、只读流、元数据、租约、能力与系统位置合同；不返回原生File | 无运行状态；关联类型由提供者绑定 |
| `platform/drivers/src/files.rs`、`system.rs` | NativeRead/NativeWrite/NativeLease封装OS句柄；保留原子替换、同步、锁和原错误路径；保留本机read_exact/read_to_end/read_to_string实现 | Drivers持有File/锁，Drop释放；实际路径权限仍在访问时检查 |
| `platform/api/src/read_only.rs` | 只读能力投影，写入、删除、写租约和目标写校验均直接拒绝 | 不持缓存，不回退到可写后端 |
| `platform/drivers/src/stream_files.rs` | Host显式创建独立受限命名空间；Unicode键、显式大小写策略、限长分块读取、原子可见替换 | Arc命名空间拥有字节版本、占用计数和租约集合；无全局挂载表、无网络或OS I/O |
| `servers/resources/src/source.rs` | 通用open/read/read_stream/verify，64KiB读取块与调用者既有大小上限，块间取消，失败释放Reader与部分结果 | CPU读取结果交既有资源所有者；内容身份/CPU缓存/池仍只在Resources |
| `servers/storage/src/context.rs`、`file_port.rs`、`container*` | Root/OwnedRoot由Context确定；同一容器/分区/回执/错误顺序经Files调用；存档版本和4MiB容器上限不变 | Storage拥有格式、分区引用、槽顺序和作业回执；Driver只实现字节存储 |
| `engine-application/src/persistence/*`、`execution/{save,dispatch,install}.rs`、`operations.rs` | 原生Path限制改为Storage地址别名；捕获作业拥有地址、后台静态绑定Context；完整候选验证后安装 | 活世界仍由WorldRuntime持有；Application决定候选替换，不持文件句柄 |
| `player/src/package.rs`、`ui_files.rs`、`audio/assembly.rs` | Host选择NativePackageFiles只读入口；可执行位置改走System；原生存档选NativeFiles | Host只组合提供者/产品布局，未新增第二套存档算法 |
| `rendering/content/{static_texture_source,animation_snapshot,texture_delivery*}.rs`、`gpu_wgpu/static_mesh_gpu.rs` | 实际读取经Resources/不透明流；原领域预算、快路径、路径/链接/哈希拒绝、解码和观测仍保留 | Rendering拥有格式解码与GPU；字节句柄已移到Driver |
| `rendering/animation_event_resource.rs`、`audio/wave.rs`、`presentation/ui/{files,bundle_v3}.rs` | 事件文件路径检查归内容读取模块；Audio/UI使用Resources读取，UI端口不再返回File | 各自保留语义/格式准入和原错误；UI不新增Platform依赖 |

系统时钟、单调截止时间和唤醒继续使用已落地的 `platform/drivers/wait` 与 `platform/api/wait`。本次不复制计时器、调度线程或应用生命周期；N12-03承担下一阶段窗口/应用生命周期。Application仍不直接依赖Platform API/Drivers；Resources仅新增Platform API包依赖，未引入Driver依赖。

## 提供者合同与失败语义

- NativePackageFiles是只读能力投影，不是操作系统沙箱。项目根约束、原快照ASCII路径规则、链接/reparse拒绝和领域哈希规则保持各自原合同，Unicode提供者地址不放宽动画资源已有路径规则。原包JSON的读取/版本/预算准入保持原行为，不新增全局包大小政策。
- StreamFiles最大256MiB活字节、4096文件、64同时Reader和64租约；单次读取块不超过64KiB。活字节包括仍被Reader引用的旧版本和待发布候选，替换不能靠先扣旧缓存绕开预算。领域上限继续由Resources/Storage约束；两者不是同一个计数或权威缓存。
- StreamFiles大小写敏感性是显式配置，非敏感模式使用Unicode小写键；不宣称复制NTFS/APFS规则。拒绝绝对地址、父目录、空/点段、冒号、控制字符与跨命名空间目标。NativeFiles报告case_sensitive=None，不凭平台名称猜测单目录语义。
- 写入只读提供者返回 `SAVE_PERMISSION_DENIED`，无原子替换能力返回 `SAVE_ATOMIC_UNAVAILABLE`；提供者活字节/文件数量容量不足返回 `SAVE_PROVIDER_LIMIT`。原容器超限仍为 `SAVE_SIZE_LIMIT`，原生已有权限/文件错误映射不改写。
- StreamFiles是易失的受限字节提供者，原子可见不代表磁盘持久化；file_sync和directory_sync均false。NativeFiles保留现有文件同步，directory_sync仍false；原子提交失败返回原错误。没有真实断电/重启/设备掉电证据，不能承诺断电持久性。
- Resources取消在读取前后与块边界检查，不能抢占尚未返回的OS read。已排队作业仍使用原池/Storage单所有者与原关闭协议；新地址只在捕获/后台作业边界拥有或借用，不增加每Tick JSON、虚调用、全世界复制或线程。
- 受限提供者已进入同一Resources、Storage及Application算法的真实测试组合；普通Player/Studio仍选择本机提供者。本次不宣称Web/移动文件系统、Linux/macOS宿主或任意归档格式已接入。

## 替换路径清退与检查

原Files返回File、Storage固定Path/文件锁句柄、Application作业固定原生地址、UI ImageFiles返回File、Player直接读取包/查询可执行位置，以及本次替换的Rendering/Audio资源读取分支均已由上述唯一入口替换。原生无需求项目、存档容器版本、回执顺序、候选安装规则和领域原错误保留；测试用原生文件造数保留，不能将其误报为普通路径第二实现。贴图离线生成仍由Rendering定义产物格式，但写句柄与目录/写入/重命名调用经Driver；它不进入只读运行包能力。

新增 `scripts/engine-product/providers/boundaries.ts` 纳入原分层门禁，补充9个变异负例；原187个负例及Rendering检查接口属性校验保留。`providers/privacy.py` 对普通release库编译6个原生字段/类型泄露负例与3个正例，证明同一Resources/Storage/Application能消费受限提供者。`provider_tests.rs` 通过原Player测试入口运行功能场景；原测试断言不以新断言代替。

## 验收结果与原失败保留

总报告：`artifacts/engine-product/N12/providers-acceptance-01/acceptance.json`。原A1/A2/A3文本未改，三条均PASS。唯一计划修订77只将N12-02置DONE，下一规划项N12-03；其余79个任务对象、全部原验收条件、C11/N08/N09及设备暂缓不变。

| 验证 | 实际结果／证据 |
| --- | --- |
| 完整Rust | `artifacts/r10-architecture/rust-regression/run-zMX1tN/result.json`：1902项，1682通过、0失败、220原ignored；原1894项逐执行身份/状态保留，仅新增8项提供者场景 |
| 原断言与来源 | `N12/providers-audit-03/result.json`：2821个原Rust测试声明、16645条断言及ignored标记保留，63个原TS测试文件逐字节不变；最终构建来源摘要独立复算一致 |
| 原Storage与新提供者 | 原17项容器/分区/失败测试全部保留并通过；8项新中立场景覆盖双提供者字节与容器等价、Unicode/大小写、只读/权限/原子/容量拒绝、损坏、取消、活版本预算、槽顺序、候选安装及分区失败后清理；均列于完整Rust报告 |
| 原TS准入与预算 | `N12/providers-ts-01.log`：10/10；原缓存修订、能力准入、项目容量与安全上限不变 |
| ADR0029与分层 | `N12/providers-acceptance-01/gates.json`：八组原28项、29包/196负例通过，原187个控制完整保留，新增加9个提供者边界控制 |
| 普通编译接口 | `N12/providers-privacy-01/result.json`：6反例+3正例全部通过；`N11/api-privacy-n12-providers-01/result.json`：原51/51，普通库不启用inspection；17检查入口/85属性变异继续由原门禁执行 |
| 普通Player／Studio | `N12/providers-original-ordinary-01.json`：同一普通release、原Frontier负载、high、1920×1080、实际Vulkan，各79.5秒、51/51；暂停/恢复/保存/读档、受跟踪资源与进程退休均保留 |
| 原能力模板 | `N12/capabilities-ordinary-n12-providers-01/result.json`：4种能力请求各跑普通Player与Studio，共8/8，来源/实际后端/二进制绑定且进程退休 |

表中 `N12/`、`N11/` 位于 `artifacts/engine-product/`。普通构建为 `N11/build-ordinary-n12-providers-01/binding.json`；源码摘要 `754bbf5b8476d84118813897315f67dba7eee1121dae01cc0577e6826b4d3017`，二进制摘要 `cf30acd063d285bf5ecd05a49bb80fcc4b5cdefdd24582ba696b0d96f8bf5498`。不是Git HEAD或仅编译成功的推断。

全仓TypeScript检查仍保留4处失败，不标PASS：N11-04旧implementation字符串类型、CargoDependency.req旧负例类型、SDK示例模块解析、native-weather原测试boolean类型。报告 `N12/providers-acceptance-01/typecheck.json` 逐条比对原错误；三个相关文件字节不变，分层检查器新增提供者检查，但原失败表达式字节相同，仅行号移动。N11-04任务原样保留。

初期编译失败暴露了File返回值、固定Path与关联类型借用的残留调用点；已在实际调用者修正。首次门禁拒绝动画事件语义模块直接使用Driver，随后将文件策略归入内容读取模块，并仅登记明确的文件类型与Resources→Platform API依赖；没有放宽World、设备或具体Driver反向依赖。各失败日志仍在总报告中保留，原断言不变。

本次只完成提供者职责与功能验收。普通Studio指NativePreviewService路径，不等于Workbench人工验收；受限流不是持久沙箱。真实性能、稳定帧率、长期内存、物理输入/听音、真实断电、其他操作系统和设备矩阵继续独立，不由本项提升资格。

最终一致性记录：`artifacts/engine-product/N12/providers-final-validation-01.json` 再核对源码/Host/二进制/ADR输入、80任务/240条件、其余79任务与性能/设备约束不变，以及138份文档镜像一致。计划门禁 `N12/providers-planning-02.log` 通过；首次文档同步把生成清单换行为CRLF，原检查如实失败，随后用原生成器恢复并保留 `N12/providers-planning-01.log`，没有修改断言。
