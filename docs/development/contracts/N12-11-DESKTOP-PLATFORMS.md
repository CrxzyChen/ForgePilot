# N12-11：Linux/macOS 平台与无头运行

状态：DONE（当前来源限定功能）。N12-11已完成当前来源限定功能验收：Windows x86_64 MSVC、Ubuntu24.04.2 x86_64 GNU/X11和macOS26.2 Apple M4/aarch64已真实构建并运行普通Player、Studio服务、完整Workbench及唯一Runtime无头路径。Retina初始窗口预算问题已按Rendering/Host/Platform边界修复；三目标2489个native和1547个host输入一致。当前Rust1748 PASS/223 ignored、原Player/Studio各51项、ADR0029八组28项、分层330负控和普通构建隐私88项通过；TypeScript原4诊断及原GPU shadow顺序失败保留。Ubuntu临时沙箱权限已恢复，Mac远程通道已释放且自动锁屏保留。N12-12现已完成来源限定总验收（见其合同）；N08性能、实体设备/焦点、其他架构/发行环境、签名/安装/发布继续独立。 原冻结为`desktop-platforms-before-01`；本次HiDPI前冻结为`desktop-platforms-hidpi-before-01`。原验收文字不改。

## 职责和状态

Platform Drivers持目标OS/ABI事实、原生音频端点身份与流、窗口/输入/显示、文件与系统路径、等待原语。Rendering/Text/Audio/Storage继续持各自领域资源、版本、预算和历史。Application和Runtime保持唯一会话/权威状态实现，不引入Linux/macOS版World或模拟分支。Host只持进程、传输、退出和启动布局；构建/导出只在工具冷路径处理目标文件和权限。

无头使用现有 `game-runtime` 进程适配器和同一个 `ai-game-runtime`，显式入口不得创建窗口、GPU或音频设备；不能用Player离屏渲染冒充无头。兼容比较必须固定源码、项目/协议、seed、输入、tick、求解器版本、架构和浮点合同；不因两个OS均通过smoke就承诺所有物理模拟跨架构逐位相同。

## 实施顺序与边界

1. 冻结目标环境与现有来源；核对实际依赖，登记Windows、Linux GNU、macOS目标的编译/运行/设备状态。
2. 清退WASAPI专属的通用端点所有者命名和非Windows恒拒绝分支；Windows身份语义保持，Linux使用实际ALSA PCM地址而非显示名称，macOS使用CoreAudio原生身份。端点仍为进程内不透明ID；不自动切换默认设备或放宽音频图预算。
3. 修正OS数据目录和启动布局，接入明确的无头入口与现有宿主传输；复用已有winit/wgpu/CPAL和标准库等待能力。检查未实现的剪贴板、手柄、进程监护和导出路径，逐项记录，不能以空枚举或Unsupported桩宣称平台完成。
4. 验证当前普通Player/Studio、无头状态/输入/保存恢复/退出，保留原断言与失败；提供可在目标环境执行的构建和功能验收入口，最后更新架构文档与唯一计划。

## 验收纪律

原N12-11-A1/A2/A3文字不修改。A1要求Linux、macOS各自真实构建和运行（包括QuickJS/native依赖）；A2要求各目标普通Player及适用Studio完整功能旅程，无头独立验证。当前Windows上的CPU测试、目标配置或交叉编译不能代替这两项。目标执行环境缺失时保持未验收，明确已实现、待实现和未运行的区别；不得把功能smoke等同于性能/设备/耐久/发行资格。

初始环境探测：Windows x86_64 MSVC可用；WSL无已安装发行版；Docker Linux端点查询失败/超时；未提供macOS执行入口。原始探测记录在冻结目录 `environment.json`。

## 实际迁移与调用

| 原位置/问题 | 当前唯一所有者 | 状态和依赖边界 |
| --- | --- | --- |
| `drivers/audio/wasapi.rs`的通用端点类及非Windows恒拒绝 | `drivers/audio/endpoint.rs`的NativeEndpoints/SelectedEndpoint | 原文件删除并纳入retiredPaths；Windows仍按原WASAPI身份，ALSA按逻辑PCM地址，CoreAudio按原生设备身份。地址不是物理序列号，热插拔/默认路由变动需实际设备资格；Audio Server继续持播放、图、相位和切换合同。 |
| 跨OS共用LOCALAPPDATA/XDG/HOME优先级 | `drivers/system.rs` | Windows旧优先级不变；Linux绝对XDG或HOME/.local/share；macOS HOME/Library/Application Support。Storage持槽位、容器、提交和失败，不持OS目录判断。 |
| 上层根据OS名称推断已经支持 | `drivers/target.rs`的native-target/1 | 仅编译事实、OS/arch/ABI和已编译能力，不创建设备。Application/Compiler仍按版本与需求准入；不把COMPILED_NOT_DEVICE_PROBED升级为功能/设备资格。 |
| 只有隐式JSON-lines运行方式 | `engine-runtime/src/bin/game-runtime.rs`的--headless/--headless-profile | 同一个ai-game-runtime、native-session/6与权威状态；冲突参数拒绝，EOF退出。真实生产Cargo闭包不得包含wgpu/wgpu-core/wgpu-hal、winit、CPAL、rodio、Rendering或Presentation；wgpu-types纯CPU数据不等于GPU依赖。 |
| 启动器硬编码Runtime.exe | `studio/electron/native-launcher` | Windows原布局不变；Unix读取同目录无.exe的Runtime。进程/管道/退出归Host；复用已有非Windows标准管道路径。Windows JobObject保证不扩写为Unix同等进程树监护保证。 |
| 构建/模板/命令仅Windows | `desktop-target.ts`、StudioGameBuildService、native-desktop模板与build.native | Windows build.windows与命名保持；非Windows校验可信Player目标、选本机目标并保存执行权限。构建与传输只在工具冷路径，不进入Runtime Tick。OS绑定的npm工具二进制改为可选，包版本不变。 |
| 空工程settings仍写死Windows，与非Windows清单不一致 | `template-composer.ts`的PROJECT_BUILD_TARGET与empty模板占位符 | 项目初始化时由同一个desktopTarget合同生成manifest和settings；不在Runtime修补目标，不保存第二套平台判定。Windows生成工程的全部交付文件在修复前后字节相同。 |
| 非Windows依赖PowerShell ZIP | `portable-package-archive.ts` | 仅原生导出用的有界stored/UTF-8/regular-file子集；拒绝越界、CRC错、同名/前缀冲突、符号链接和不支持压缩。先验证全部目录/本地记录再写入新目录，可信入口独占755，其余644。Windows原ZIP适配保持。 |
| 音频v3资源准入在renderer内运行Ajv编译，违反既有CSP | `native-audio-v3.ts`消费静态`native-audio-v3-schema.ts` | 固定schema在开发期生成验证器；严格数字、附加字段、路由等原准入语义不变。`audio-schema.mjs --check`校验生成来源和字节，renderer不动态生成代码，不放宽CSP。 |

CPAL固定0.16.0，`third-party/cpal/UPSTREAM.json`登记51个原文件哈希；唯一后端源码扩展是ALSA已存在pcm_id的只读借用getter，不改回调/混音/Windows/CoreAudio实现。Platform的回环采集仍是Windows诊断能力；非Windows明确拒绝，不能误把麦克风当回环。

## 目标矩阵与未完成范围

| 目标 | 实现状态 | 实际构建/普通运行 | 资格 |
| --- | --- | --- | --- |
| Windows x86_64 MSVC | 保留原入口，新增显式无头及目标事实；音频owner已统一 | 当前来源普通Player/Studio与回归见本轮证据索引；完整Electron Workbench完成运行/暂停/精确单步/继续/退出与本机构建（当前来源debug开发布局） | 性能/实体设备矩阵未通过，不继承功能PASS |
| Linux x86_64 GNU | ALSA身份、XDG目录、原生导出与Host入口已实现 | Ubuntu24.04.2/X11（验收时未发现EWMH窗口管理器）实际构建Player、Runtime、launcher及QuickJS/native依赖；Player/Studio原生预览服务的文字、音频、渲染档位、导出和无头场景PASS。完整Electron Workbench在经授权临时配置的正常沙箱下启动PASS，随后恢复helper原权限 | 当前目标功能场景通过；源码运行需要正常Electron沙箱配置，未完成发行安装/硬件加速资格。不能推广到其他发行版、Wayland、设备或架构 |
| Linux aarch64 GNU | 目标身份/同一适配代码 | NOT_RUN | NOT_QUALIFIED |
| macOS aarch64 | CoreAudio、应用数据目录、无.exe启动/导出与Retina初始预算接入 | macOS26.2 / Darwin25.2.0 / Apple M4真实构建；Player/Studio服务、完整Workbench、无头和导出PASS | 来源限定功能；性能/设备/签名/安装未验收 |
| macOS x86_64 | 同一适配代码 | NOT_RUN | NOT_QUALIFIED |

Linux/macOS剪贴板、XInput手柄路径、虚拟键盘和Windows诊断回环未被伪装为支持。按真实能力档案拒绝相应必需需求；普通键鼠/IME、窗口、渲染、音频、存读功能仍必须在各目标执行。macOS默认auto选择Metal，原显式后端字符串合同和拒绝断言保留。移动/Web/Console仍归N13。

目标机器入口：`python3 scripts/engine-product/desktop-platforms/target.py <unique-attempt>`。该入口构建固定Rust依赖、运行同一无头Runtime，再复用原文字图集、音频存读和渲染档位双Host场景及原生导出验证；每个场景仍保留原断言。它只证明实际当前目标场景；最终还需固定源码/项目/协议/seed/输入/tick/架构的跨目标checkpoint比较，以及独立物理输入/设备资格。初次Ubuntu构建暴露归档漏带既有workspace示例和npm强制Windows绑定，原失败日志保留；归档补齐，绑定改为平台可选，不删除能力/验收。

## 本轮发现与失败处理

完整Electron检查暴露的音频v3 Ajv动态编译是冻结前已存在的问题，`desktop-platforms-ui-original-failure-01.json`记录原文件字节相同。修复后Windows真实Workbench通过；原schema、原测试、CSP限制均保留。LinuxElectron首轮停止在Chromium启动之前：其官方`chrome-sandbox` helper缺少root所有者和4755权限，同时该机AppArmor限制非特权用户命名空间。原始失败为`desktop-platforms-ubuntu-ui-execution-01.json`。用户另行授权后，仅临时配置官方helper为root/4755，以<local-account>运行完整Workbench并通过可见性/控件检查；finally恢复<local-account>:<local-account>/0755，见`desktop-platforms-ubuntu-sandbox-validation-03.json`。未关闭沙箱或改全局AppArmor；该配置是源码开发运行的明确前提，不等于授权持久安装。Chromium ANGLE/EGL初始化与GPU进程退出警告保留，UI呈现通过不证明Chromium硬件加速资格，原生Rendering Vulkan另有实际设备证据。

原生来源采集显式加入vendored CPAL的`Cargo.lock`：Windows工作树忽略规则曾漏收它，Linux无Git导出目录却会收录。同一锁文件字节一直相同；修复的是证据清单，不是依赖版本或运行实现。早期Ubuntu场景虽通过业务断言，但Workbench标签在运行中变化，来源校验按原规则失败；`ubuntu-04`是在包含模板目标修复、尚未加入后续HiDPI修复的稳定来源重新运行的历史证据，早期失败不覆盖。

Rust首次运行的新测试出现闭包参数生命周期编译错误，修正仅限新增测试。一次并发回归中原音频轨迹等值断言也出现顺序/时序失败；保留`run-gUPZjR`原始记录，未改原断言。HiDPI修复前的复验`run-eFGxln`全部通过；该一次通过不证明长期时序稳定或性能资格。

补查初始化链路发现empty模板的settings.buildTargets仍为Windows常量。`desktop-platforms-ubuntu-template-baseline-01.json`保留Linux清单/设置不一致的实际失败；修复为目标参数后，用`templates.mjs`分别新建mixed/2D/3D工程，核对清单、设置、构建配置、交付Skills与Project Doctor原生编译准入。MCP握手和Git初始化仍是显式warning，不将其改写为已验证。该检查已加入真实目标执行入口；Windows修复前后全部生成项目文件逐字节相同。

后续状态：本项原A1/A2/A3已满足；[N12-12总验收](N12-12-BASE-CAPABILITY-ACCEPTANCE.md)已完成，唯一计划的推荐能力游标为尚未开始的N13-01。本合同其余记录保留N12-11当时来源。N08性能、设备和发行继续独立，不由本轮自动启动。

## 修订89的历史来源证据（不覆盖HiDPI后的新来源）

机器汇总为`artifacts/engine-product/N12/desktop-platforms-validation-03/assessment.json`；A3通过，A1/A2保持NOT_RUN并附部分目标证据，表示完整跨目标验收尚未执行完毕，不表示Linux没有执行。唯一计划修订89、80项/240条验收、59项DONE不变；其余79项任务的状态、验收和历史证据未修改；仅N10-06/N11-07当前入口及模块迁移表从已删除的wasapi.rs更新为endpoint.rs。原三条N12-11验收文字保留。

| 范围 | 结果与证据 |
| --- | --- |
| 冻结原断言与可执行文件来源 | `desktop-platforms-audit-final-02/result.json`：2907个冻结Rust测试声明、17273条原断言、72份原TS测试保留；Player内嵌sourceSha256与2642个实际输入文件重算一致。当前跨目标清单2489个native、1547个host文件一致。 |
| Windows普通运行 | `N11/ordinary/n12-desktop-platforms-03-analysis.json`：原Player/Studio各51项通过，退出清退、诊断关闭和来源校验保留。另有本轮文字2、音频2、渲染档位4场景及可信导出包解压启动通过。 |
| Rust与架构门禁 | `artifacts/r10-architecture/rust-regression/run-eFGxln/result.json`：1747 PASS/0 FAIL/223 ignored；ADR0029八组28项、分层329个负控、普通构建隐私88项、Interaction23项通过。 |
| Linux真实目标 | `desktop-platforms-target-ubuntu-04/result.json`：8段实际执行通过，含原生构建、源级9项、mixed/2D/3D新工程与Doctor、无头、文字双Host、音频双Host、渲染四场景及原生导出。二进制和日志均归档，不能用其替代完整Electron或macOS验收。 |
| 无头跨目标 | `desktop-platforms-cross-target-02.json`：Windows/Linux x86_64在同源码、项目清单、executionRevision、协议、seed1337、6ticks、无物理求解器元组下checkpoint字节一致。各自显式/默认入口及Studio Worker输入、存读、重放、EOF退出通过。 |
| Electron普通界面 | `desktop-platforms-ui-04/result.json`及`workbench.png`：Windows真实Workbench可见，既有构建控件启用。Linux完整Workbench同样可见并通过控件检查，见`desktop-platforms-ui-linux-02/result.json`与截图；沙箱临时权限已恢复。 |
| 保留失败 | TypeScript仍为原4个诊断；原GPU8项仍为7 PASS/1原shadow顺序失败，`atlas-original-gpu-classification-n12-desktop-platforms-02.json`仅分类，原始结果仍FAIL。223项忽略未删除或伪报通过。 |

表内以`desktop-platforms-`开头的路径相对`artifacts/engine-product/N12/`；`N11/`相对`artifacts/engine-product/`。运行退出、像素/资源观察和图状态并不证明声音可听质量、实体IME/触摸/手柄、热插拔、跨显示器DPI或驱动矩阵通过。最低硬件、耐久、稳定帧率及内存/功耗目标仍由独立资格任务验收。

## 当前实机与HiDPI职责补充

早期SSH超时/拒绝随后解决；Mac已核实macOS26.2、Apple M4/aarch64、Rust1.91.1、Node24.13与Xcode原生构建。当前Windows/Linux/macOS的2489个native和1547个host文件逐项一致，Player内嵌sourceSha256均为`98055c9208aa8c416b5ad3870b867aec9d8d5e1481df187b9279e12b79687924`。证据为`desktop-platforms-source-parity-04.json`，原断言复核为`desktop-platforms-audit-final-04/result.json`。

Mac实际base窗口曾因1280×720逻辑尺寸在2x Retina上成为2560×1440物理尺寸，触发原`RENDER_FEATURE_VIEWPORT_BUDGET`。修复不放宽base/enhanced预算，不改变效果选择或运行中超预算resize的失败合同：Rendering Request纯CPU冷路径计算允许范围，RenderingServer只公开语义尺寸操作；Host读取Platform startup_scale后选择默认物理尺寸及最小尺寸；Drivers接受中立WindowRequest并创建winit窗口。未声明档位的旧项目仍保留原逻辑尺寸路径，不增加GPU/World/平台政策副本。

`features_tests.rs`新增一个高DPI/可选降级预算回归，覆盖不增大请求、原尺寸不变和超限resize继续拒绝；原测试断言不改。Rendering普通脚本只把resize输入换算为当前缩放下可表示且预算内的尺寸，尺寸相等和原业务断言保留。macOS曾将1773物理像素按2x逻辑像素网格取整为1774，原超时记录保留。分层冷选择变异检查改为分别锚定select_features与initial_window_extent，防止重复条件掩盖删除；新增负控后330项通过。

当前Linux证据为`desktop-platforms-target-ubuntu-05/result.json`；Mac `desktop-platforms-target-macos-06/result.json`保留其resize检查FAIL，不能改写PASS。其通过的build/source/templates/headless/atlas/audio段，与同源`rendering-tiers-ordinary-macos-08/result.json`、`desktop-platforms-export-macos-08/result.json`共同构成当前目标覆盖。二者完整Workbench见`desktop-platforms-workbench-{linux,macos}-02/result.json`；实际按钮完成运行、暂停、精确单步、继续、正常退出和本机构建。

`desktop-platforms-input-{ubuntu-04,macos-03}/result.json`验证实际窗口中的注入文字组合/UTF-8边界拒绝、挂起/恢复、触摸语义记录/重放和清退。新增脚本初次误用window 0、误把观察sidecar算为第二报告及假定OS授予焦点的失败均保留；修正的是新检查方法，未改生产输入合同或原N12-06断言。Ubuntu X11会话没有EWMH窗口管理器，实际osFocused=false被记录；注入合同通过不证明实体焦点/键鼠/IME/触摸资格。

Mac早期零呈现帧与ToDesk断连后锁屏有实测关联；LaunchAgent诊断未解决且已bootout，插入等待的诊断脚本不计验收。最终保持解锁连接、有限caffeinate进程下运行原场景，未关闭系统锁屏政策。Ubuntu普通Electron继续使用经授权的临时root/4755官方helper，结束恢复1000:1000/0755；DBus与ANGLE/EGL警告保留，不把UI功能PASS写成桌面集成或硬件加速资格。

三目标无头比较必须分别列Windows/Linux x86_64同架构元组与Mac aarch64元组；当前无物理中立fixture出现相同checkpoint只证明该fixture观察一致，不承诺一般跨ISA物理逐位一致。Windows当前来源复验已完成，N12-11原A1/A2/A3均PASS；唯一计划修订91、80项/240条、60项DONE，其余79项任务和原240条验收文字不变。

## 当前最终验收（修订91）

机器汇总：`artifacts/engine-product/N12/desktop-platforms-validation-04/assessment.json`。当前三平台Player的内嵌来源相同；各OS二进制分别构建，不能互换。Windows完整Workbench使用当前回归构建的debug开发入口，Linux/Mac使用同源release二进制放入普通开发布局；这一区别在绑定与报告中明确。

| 当前范围 | 实际证据 |
| --- | --- |
| 原Windows普通业务与回归 | `N11/ordinary/n12-desktop-platforms-04-analysis.json`原51+51 PASS；`rust-regression/run-CCnKME/result.json`1748 PASS/0 FAIL/223 ignored；八组ADR0029共28项通过。 |
| 职责/公开API门禁 | `N11/boundaries-tKGwO9/result.json`29包/330负控PASS；`*-privacy-n12-desktop-platforms-04`共88项PASS，含AR04属性删除、普通构建编译负例及Inspection边界。 |
| 三目标相同普通功能 | 各目标文字双Host2、音频/存读双Host2、渲染双档位双Host4、注入输入/组合/生命周期双Host2、无头5、模板3、源合同9及原生导出通过。完整路径与绑定见汇总，不把Mac原组合脚本FAIL改成PASS。 |
| 完整Studio | `desktop-platforms-workbench-windows-01`、`desktop-platforms-workbench-linux-02`、`desktop-platforms-workbench-macos-02`完成实际按钮运行、暂停、精确单步、继续、正常退出及本机构建，并保留截图。 |
| 无头兼容比较 | `desktop-platforms-cross-target-04.json`固定source/manifest/executionRevision/native-session/6/seed1337/6ticks/无物理fixture，Windows/Linux x86_64同ISA checkpoint一致；macOS aarch64单列且此fixture观察相同，不扩大跨ISA求解器合同。 |
| 清退与环境恢复 | 通用端点只保留endpoint.rs；wasapi.rs、旧Runtime转发入口均不存在。两目标进程与临时LaunchAgent清退；Ubuntu helper恢复1000:1000/0755，Mac关闭本次ToDesk后保持系统自动锁屏。 |
| 原失败与忽略 | 最新TypeScript复验仍为原4诊断；GPU原7 PASS/1 shadow顺序FAIL保持其原来源范围。Rust旧时序失败与wrapper设置RUST_TEST_THREADS=1导致的native_process_replay解析失败均保留；去掉wrapper覆盖后原测试/断言通过，不改测试合同。 |

`desktop-platforms-layers-07.log`曾显示旧冷选择变异控制被重复条件掩盖；修正检查锚点并增加独立冷尺寸控制，原业务断言保留，`desktop-platforms-layers-08.log`通过。当前源码和断言冻结核对见`desktop-platforms-audit-final-04/result.json`；远端原始证据分别按SHA256下载校验，未覆盖原失败。

完成范围是本项已列目标和普通路径的功能与边界。N11架构重构范围、N12-11目标接入功能、待做N12-12整体纵切，以及N08/N09性能/设备资格分别判定；本轮没有证明最低硬件、稳定帧率、耐久、实体输入/焦点/热插拔、可听音频质量、跨显示器DPI、Wayland或其他架构/发行版，也未执行产品安装、签名、公证或发布。
