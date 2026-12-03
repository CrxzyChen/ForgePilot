# N13-02：Android／iOS 平台端口

当前范围复核（2026-11-15）：见[N12/N13能力审计](../N12-N13-CAPABILITY-AUDIT.md)。以下阶段结论/计数/下一项属于原来源；未实现代码、已实现但环境NOT_RUN及独立性能/设备资格分开登记，原验收条件与失败不改判。

状态：IMPLEMENTING；A2/A3来源限定验收通过，A1尚未整项验收。2026-11-14 用户授权移动端口、模拟器优先及显式受限渲染合同；本文件记录实际支持子集，性能与设备资格独立。原 N13-02-A1/A2/A3 条件文字不改。开工快照：`artifacts/engine-product/N13/mobile-before-01`；原 Rust 基线：`artifacts/r10-architecture/rust-regression/run-O064RP/result.json`。

## 有界合同与准入

首片 `mobile-host/1` 面向 Android arm64（API 30 起）和 iOS arm64（iOS 15 起），单应用、单原生窗口，复用唯一 Player、Application、Runtime 和各 Server。Android 模拟器及 iOS Simulator 只建立实际目标功能证据；真机、正式签名、安装分发、商店发布、性能和设备矩阵各自记录，不由模拟器通过提升。

`mobile-player-package/1` 是 Host 的移动交付合同；游戏仍使用现有 Game SDK 和源版本。移动导出复用 Studio 的项目编译、资源验证与 Player 包，不增加移动专用玩法、VM 或 World。可信工具链给出目标 ABI、SDK、构建来源、资源闭合与签名方式；项目代码不能指定系统路径、库加载器或执行命令。错误目标、未知版本、缺少 SDK/工具、无效包、能力不足均显式拒绝；不把桌面 Player 改名为移动产品。

内容只读、存档只写应用私有沙箱。Android 包内资源可在冷启动按索引有界暂存到私有内容目录，随后使用原只读 Resources 端口；iOS 使用应用包内容与私有数据目录。索引路径必须为相对文件名，拒绝穿越、符号链接、重复、数量/字节超限和内容校验失败。Storage 继续拥有存档名称、版本、原子写入与恢复准入。首片不请求相机、麦克风、定位、共享外部存储等敏感权限；越过已声明能力与沙箱的访问明确拒绝，不能把此拒绝称为实测系统权限弹窗。系统权限弹窗及受保护资源扩展另列未执行。

输入复用 `device-input/1` 和现有文字会话：物理触摸归一化、IME 提交与组合、旋转后的尺寸/比例/显示代际。触摸不伪装鼠标，也不绕过 Interaction。每个移动事件队列最多 64 项，一次最多消费 32 项；IME 文本最多 4096 UTF-8 字节，超限失败，不截断为另一段输入。单一文字焦点、有限触点和原输入预算保持有效。移动系统回调不执行脚本、不写 World。

## 职责、状态归属和依赖

| 所有者 | 唯一职责与状态 | 禁止越界 |
| --- | --- | --- |
| Platform API | 中立移动事件、权限/可用性结果、沙箱根和表面代际合同 | 不含 Activity、UIKit、VM 或 World 对象 |
| Platform Drivers/mobile | Android/iOS 入口所需 OS 适配、输入/虚拟键盘、沙箱路径、音频中断事实、有界事件队列 | 不决定玩法、存档内容或模拟时钟；必要 FFI 只在明确适配边界 |
| Player 启动与 Host | 冷启动配置、实际窗口与端口注入、生命周期通知转交、原有工作线程退休 | 复用同一普通装配，不另起移动 Runtime；不进入 Renderer 内部字段 |
| Application | 前后台/挂起/中断的组合策略、手动暂停意图、恢复准入及保存请求协调 | 不持原生表面或音频流；不从 OS 回调修改 World |
| Rendering Server | 暂停呈现、表面释放/重建、GPU 与资源代际 | 表面代际不等同设备代际；恢复不能让旧表面消息重新安装 |
| Audio Server | 播放、混音、声音资源与逻辑游标 | Platform 持实际设备流和中断事实；中断不能清空领域状态或偷偷切设备 |
| Resources／Storage | 原 CPU 资源/缓存、存档信封/版本/原子提交 | 不认识 Activity/UIKit，不替 Host 选系统目录 |
| Interaction／Presentation／上层 | 输入权限、文字焦点/编辑文档、视图布局和玩法 | 不持 OS 权限、平台流或设备回调；仍只消费既有受控 SDK |
| Studio／交付工具 | 现有源编译、目标配置、构建/签名证据及普通启动交付 | 桌面 Studio 是创作宿主；不声明移动版 Electron Studio |

调用方向：OS → Platform 归一化事实 → Host → Application 生命周期策略 → 原 Schedule/Runtime；已提交帧 → Presentation → Rendering/Audio → Platform。资源路径由 Platform/Host 冷注入，资源与存档仍走既有 Server。

## 生命周期、取消和失败

挂起先阻止新的交互与呈现并保持手动暂停意图；Android 的 `Suspended` 返回前必须已释放原生表面，不能只排一个未来执行的异步删除。恢复使用新的表面代际，旧代际请求拒绝；Runtime、CPU 资源和已提交状态保留。真正设备丢失继续走原设备恢复合同，不能把表面重建当作设备恢复成功。初始化中挂起、重复挂起、关闭后恢复和队列耗尽都有显式终态。

音频中断是 Platform 事实；Application 协调暂停，Audio Server 保留混音/播放状态，Platform 退休实际流。恢复只在生命周期允许且原选择仍有效时进行，不能恢复用户手动暂停。设备失败、队列失败和退休失败保留首个错误，仍尝试关闭其余所有者和 join。

保存、退出、重新启动与加载复用原 Storage/Runtime 合同。只有已收到成功回执的存档才承诺可恢复；操作系统可直接终止后台进程，未提交的 Tick 或未完成写入不保证保存。联网项目保留 N13-01 对在线保存/加载/场景替换的显式拒绝；本项不自动获得移动联网资格。

## 实施与实际落点

1. 冻结源、原测试/断言与失败；核查 Android/iOS 工具链、许可、模拟器、签名和真机可用性。
2. `crates/platform/api/src/mobile.rs` 与 `crates/platform/drivers/src/mobile/`：中立合同、实际 OS 端口及有界沙箱/事件；窄入口适配复用 Player 装配。
3. `crates/player/src/entry/`、Application 生命周期、Rendering 表面协议与 Audio 中断接入；按真实旧路径逐项替换并验证，保留桌面入口原行为。
4. `studio/workspace/` 与 `packaging/mobile/`：普通项目编译/导出、目标资源/构建闭合和实际移动启动；原桌面 Studio/Player 保持回归。
5. 各目标验证触摸/文字、旋转、前后台、拒绝路径、音频中断、保存退出/恢复与退休；分别记录已执行、失败和 NOT_RUN，最后才更新完成状态。

## 原基线与验收原则

N13-01 已完成的有界联网实现和证据保持来源范围。开工 Rust 1763 PASS／0 FAIL／223 ignored；原 Player 51＋Studio 51、ADR0029 八组 28 项、分层 355 负控及隐私 88 项保留。原 TypeScript 4 诊断、GPU 7 PASS／1 shadow 顺序 FAIL 保留。不得修改原断言来适配新入口，不得将缺少目标构建/运行条件记作 PASS。

当前环境：Windows 与 Ubuntu 未发现移动 SDK；Mac 已有 Xcode 26.2、iOS 26.2 Simulator、Android SDK 与已有 SDK 许可证。Android NDK 30.0.16248370与API36 ARM64模拟器镜像已安装，未发现连接的手机，Apple 签名身份为 0。环境事实与证据见 `artifacts/engine-product/N13/mobile-*-environment-01.json` 和 `mobile-macos-tools-01.json`，不等于产品验收。

参照：[Godot 平台移植](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)、[winit 应用生命周期](https://docs.rs/winit/latest/winit/application/trait.ApplicationHandler.html)、[winit iOS 入口](https://docs.rs/winit/latest/winit/platform/ios/index.html)、[Android NDK](https://developer.android.com/ndk/downloads)。实现同时以仓库固定 winit 0.30.13 和 Rust 1.91.1 的实际源码/API 为准。

## 首片开发交付与控制补充

用户已选择先完成模拟器功能验证。真实设备、正式签名、分发和性能继续独立。Studio 的开发构建服务先生成原编译器及资源闭包，移动导出复用该闭包并装配实际目标二进制；开发命令 `scripts/build-mobile.ts` 选目标和主机工具链，不增加 Game SDK 命名空间，也不宣称新的 Studio GUI 导出面板。Android 为临时开发密钥，iOS Simulator 为 ad-hoc；iOS 真机签名仍 NOT_RUN。

移动首片仅接入 audio2；无音频项目不创建音频输出。旧音频合同与 TCP 联网在移动准入中明确不可用，桌面原路径保留。Android 的有界内容暂存最多保留 4 个不可变代际（包含中断的 staging）；耗尽或中断残留明确失败，不自动删除用户数据。

可显式选入 `mobile-development-host/1`，经应用私有目录中单个 4 KiB 请求和 8 KiB 回复传递原 `native-game-host/1` 控制合同；Platform 只处理字节、原子文件交换和等待，Host 保留原序列/owner 校验及业务路由。只在控制线程等待，未选入时不启动控制线程或轮询。它用于开发观察和已有内部文字焦点操作，不代表实测 OS 输入；触摸、IME、旋转和生命周期的目标验收仍须使用真实模拟器事件。Runtime 状态和保存/恢复仍走原提交路径。iOS 不自行退出进程；完成所有权退休后报告 CLOSED，系统终止进程单独记录。

## 2026-11-14 来源限定验收（修订100）

显式 [rendering-mobile2d/1](N13-02-MOBILE-RENDERING.md) 已在 Android API36 ARM64/Vulkan 与 iOS26.2 Simulator ARM64/Metal 实际呈现2D/UI及多语言图集。iOS的cubeArrays=false保持实测原值；原桌面合同及其拒绝断言不变。共享Player的app.rs由桌面main include，Android窄入口消费同一实现，不新增VM/World。受限Rendering不构造3D所有者，共享原文字和二维绘制；被替换的重复执行/退休读取已清退。

| 范围 | 实测结论 | 前提及未覆盖 |
| --- | --- | --- |
| Windows普通Player/Studio | 最终源码51/51＋51/51 PASS，输入未变、进程退休 | 不代表性能/设备资格 |
| Ubuntu24.04.2 GNU/X11、macOS26.2 M4普通Player/Studio | 最终源码mixed双Host PASS；32-voice原SDK、真实字体图集、2D/3D/base、文件存读档、暂停和退休 | macOS锁屏首次零帧FAIL保留，解锁复验PASS；Studio指普通NativePreviewService路径，不是移动Electron |
| Android触摸/IME/旋转/前后台 | OS触摸接触/释放，中文组合/提交/退格，显示代际，后台停Tick、前台恢复并保留手动暂停PASS | 未注入Host输入冒充设备；后台WindowControl超时的旧试验保留，稳定Tick使用原atomic read-state |
| Android音频/存储/退出 | 真正OS瞬时音频焦点抢占及输出恢复；同包保存→CLOSED→重启→触摸触发SDK读档PASS，存档哈希不变 | 不代表实体设备、听感或性能 |
| iOS触摸/IME/旋转/前后台 | 实际XCUITest接触/释放、系统拼音preedit及中文候选提交/退格、横竖屏、后台阻塞及手动暂停保留PASS | 旋转尺寸使用固定winit的safe-area inner_size；不扩写为完整safe-area布局/命中区域资格 |
| iOS保存退出/重启 | 同包旧文件在新进程首次写入前由真实触摸→SDK恢复，全部所有者CLOSED | 重启验收曾触发原HOST_SCHEDULE_OVERLOAD_DEBT；原手动step处理已接受输入后恢复。失败保留，不计连续调度/性能通过 |
| iOS系统音频中断 | NOT_RUN/未验收 | 两次真实竞争AVAudioSession试验未收到中断，失败留档；不以注入通知替代 |
| 权限 | 未声明敏感能力及沙箱越界拒绝已检查 | 首片不请求相机/麦克风/定位等权限；系统弹窗拒绝NOT_RUN |

Apple的[Audio Session官方归档指南](https://developer.apple.com/library/archive/documentation/Audio/Conceptual/AudioSessionProgrammingGuide/OptimizingForDeviceHardware/OptimizingForDeviceHardware.html)明确说明Simulator不能触发会话中断且不模拟多数跨进程音频行为。该环境限制与本次两次观察一致；实现监听实际系统通知，真实中断/恢复仍须真机补证。

职责修正已经关闭：Platform接收OS尺寸、实际焦点启停IME；Android私有文件租约使用OS flock，Storage独占/原子合同不变；Rendering对不存在的canvas 3D quality target返回None；iOS关闭阶段通过既有事件循环的有界最终唤醒完成join。CPU字形、GPU图集、文档编辑、设备流及模拟暂停仍归原所有者。

最终Rust1774 PASS/0 FAIL/223原ignored；原2958个测试声明与17478条断言token、72个TS测试文件及495条旧路径保持。ADR0029当前8组28项、355原＋66移动分层负控、普通release的88个可见性编译控制、SDK安装90及完整flow11通过。原TypeScript4诊断、显式GPU7PASS/1shadow-orderFAIL原样保留。历史P65-01迁移检查仍断言过时SDK哈希及79项：本次原始FAIL保留，已采用的SDK哈希与开工相同，当前安装90项通过；不冒充当前8门禁失败或修改其原断言。一次错误选择桌面空lib目标的GPU调用执行0项，不计通过；随后原bin入口完整执行8项。

新验收脚本的全屏像素尺寸假设、无动作映射时强求lastReceipt，以及数值输入误判pressed均已分别更正并保留失败；原产品断言未放宽。漏libc++、Android debug Vulkan崩溃、原base全屏预算/iOS cube-array拒绝、首次窗口音频identity、std锁Unsupported、曾误影响桌面的启动屏障回归等旧失败继续留档，不从记录删除。

汇总：`artifacts/engine-product/N13/mobile-final-evidence-01.json`；门禁：`mobile-gates-final-01.json`；保全：`mobile-preservation-final-01.json`。目标构建、二进制、输入清单和实际模拟器记录均按各自来源绑定，旧输入验证仅在相关实现哈希未变时复用。

原N13-02-A2/A3通过，A1保持NOT_RUN（尚未整项验收），任务IMPLEMENTING。其他79项任务、原80项/240条件文字不变。下一步需真机补齐iOS中断/恢复及明确选入的权限能力，再独立进行正式签名/分发、实体设备/音频路由/听感和N08/N09/C11性能验收；不自动推进N13-03，也不声明移动联网或新增SDK文字控件已支持。
