# 默认原生项目音频与 UI 准入缺口

最新 UI 进展：Rust [布局与交互基础](../design/R10-UI-KERNEL.md)已有锚点、
裁剪、列表范围、焦点、键盘激活、输入所有权、单控件增量、内部源文档入口及常驻呈现会话，
并已支持文本/启用/可见性源字段局部更新，当前 23 项单元测试及
严格 Clippy 通过；控件关闭不会将 UI 接收的释放误传给游戏侧路由。
尚未接入原生项目 SDK、Studio/Player 或文本消费链，下面的 UI 准入缺口
仍未收口，P62-02 不计完成。以下各节为各自修订时的历史证据。

2026-09-28，P62-01/P62-02 开发输入，能力状态 NOT_IMPLEMENTED，非通过证据。

使用普通 ProjectManager 创建 empty-2d、empty-3d、empty（mixed）项目，
原始清单分别可通过 prepareNativeProject。只向 builtin_components 添加
audio:source 或 ui:text，六种组合均返回 NATIVE_BUILTIN_UNSUPPORTED。
每次恢复清单原始字节，不修改用户项目。证据：
`artifacts/r10-native-audio-ui-admission-v1/run-qY9CRp/result.json`。

冻结基线为 `R10-NATIVE-AUDIO-UI-ADMISSION-v1.json`，命令
`node scripts/check-r10-native-audio-ui-admission.ts`。执行器退出 0 仅表示
如实验证了当前缺口，报告为 BASELINE_RECORDED，六项均为 NOT_IMPLEMENTED，
不是六项功能通过。定向 strict TypeScript 通过。首次执行器复用同一个
ProjectManager 而未关闭已创建项目，第二次创建被正确拒绝；现逐次关闭
隔离测试项目，未修改生产项目生命周期规则。

ED-12 原先标为“补齐验证”不足以描述当前工作。后续必须先补原生清单准入、
源资源闭包与执行修订、具备权限/可见性/回滚/成本约束的 SDK，以及 Studio
和 Player 的消费链；ED-13 同样适用。不能只放开组件白名单或添加类型声明
就宣布可用。现有解码、播放和 UI 组件可以复用，但不证明这些新链路存在。

保持原 P62 验收要求：音频需要真实输出、并发/总线/空间及退出检查；UI
需要规定分辨率与真实 DPI、中文/滚动/命中/焦点及增量更新。此基线不冻结
尚未设计的具体音频信号与 UI 操作矩阵，acceptanceReadiness 仍 NOT_FROZEN。
依赖阶段和 15 项分母不变，默认 2D/3D AI 旅程仍不得视为完成。

## 音频资源前置实现

2026-09-28：[目录与交付合同](../design/R10-NATIVE-AUDIO-RESOURCES.md)
已接入 catalog `/2` 的 WAV 内容哈希引用、native-project `/6`–`/8`
准入、单场景 Player `/5` 和场景目录 `/6`；保留旧目录和包的拒绝规则。
冻结预期：`R10-NATIVE-AUDIO-RESOURCES-v1.json`。

普通 ProjectManager 创建 2D、3D、mixed 三组项目检查通过，包括哈希
变化、相同长度/mtime 失效、定义复用、路径与重复拒绝、缺失文件和
交付闭包。2D 当前新建仍为 `/3`，测试显式升级 `/6`；首次未升级时
按合同拒绝，随后修正夹具，未放宽旧版本。证据：
`artifacts/r10-native-audio-resources-v1/run-282dNU/result.json`。
旧目录回归：`artifacts/r10-native-resource-catalog-v2/run-7Pz1Ul/result.json`。

当前 Rust Player 测试二进制读取上述三份实际导出包并逐个 step，通过
资源元数据、旧包拒绝、新场景目录、切换/存档恢复和引用退出检查；连同
场景与存档回归，共 14 项通过。源码和二进制哈希已核对：
`artifacts/r10-native-audio-resources-v1/run-282dNU/player-result.json`。
首次汇总在 6 项场景通过、1 项专用导出夹具测试 ignored 时拒绝报全绿，
保留于 `run-yuOwBA/player-result.json`；最终报告显式列出该排除项，
未将它记为通过。本次没有声卡、真实窗口、听音或编解码验收。

定向 strict TypeScript 与 lint 通过。组件准入缺口复核仍为六项
NOT_IMPLEMENTED：`artifacts/r10-native-audio-ui-admission-v1/run-34Btte/result.json`。
音频组件、版本化播放 SDK、解码与缓存、Studio/Player 消费和信号测量
仍待实现。P62-01 完整判据尚未冻结，本次不增加 R10 完成分子。

## 原生 Player 音频内容验证

2026-09-28 后续：原生包 verify 原先固定返回 validatedAudioCount=0，
未验证所声明音频的实际内容。现已调用有界的完整 PCM 解码检查，涵盖
非活动场景资源、跨场景同路径/哈希去重、哈希冲突和真实路径越界。
容器大小、RIFF 分块、帧对齐、实际样本数、声道/采样率与有限值均检查；
输入 25 MiB、单资源输出 64 MiB、累计输出 256 MiB，预算溢出在交付
样本给访问者前拒绝。详细合同见上面的音频资源设计文档。

冻结预期 `R10-NATIVE-AUDIO-DECODE-v1.json`；执行命令：

```text
python -X utf8 scripts/check-r10-native-audio-decode.py artifacts/r10-native-audio-resources-v1/run-282dNU
```

证据：`artifacts/r10-native-audio-decode-v1/run-dljc6o3w/result.json`。
六项原生边界/信号检查、一项遍历三个实际普通导出包的生产 verify 检查、
两项既有音频检查及一项裁剪/重采样检查，共 10 项通过，失败/忽略均 0。
实际 Windows junction 越界已运行并拒绝；私有预算注入检查 31/32 字节
单音源和 63/64 字节双音源边界，生产预算未更改。重复引用的解码调用
计数为 1。当前源码、包输入和测试二进制哈希复核通过；输入清单明确
仅覆盖所列直接源文件，不声称完整传递依赖资格。

没有打开声卡、播放声音或验证窗口调度，亦未实现播放缓存。本次只补齐
实际包验证与后续资源驻留所需的解码边界，不计 P62-01 或 R10 完成项。

## 原生音频控制意图与事务

2026-09-28 后续：[控制合同](../design/R10-NATIVE-AUDIO-CONTROL.md)接入
native-audio-controls/1 编译源、controlAudio/readAudio、受保护音频组件、
Tick 末提交、失败回滚及组件/物理检查点恢复。固定 Tick 计算采样位置，
无控制时不改写声部组件；不在仿真中解码或接触设备。

冻结夹具 `R10-NATIVE-AUDIO-CONTROL-v1.json`。7 项音频控制测试通过；
库回归 266 通过、6 个既有动画外部夹具测试 ignored，未计为通过。
完整日志 `artifacts/r10-native-audio-control-v1/library-final.log`；此前
物理伪造夹具使用错误信封摘要域导致的失败保留在同目录 `unit.log`，
修正夹具按实际 AIGEXEC1/2 域计算后，确认进入语义拒绝路径。第一轮
还发现无参数命令接受多余字段，已将其改为严格的空结构命令并验证拒绝。

已重建 debug native-runtime：`node scripts/check-r10-native-audio-control.ts`
三轮 × Tick 批次 1/8 共 6 组、12 个真实进程通过；Tick16 检查点在新
进程恢复，续跑到 Tick24 后完整状态一致，模块编译始终 1 次，各进程
退出已检查。证据：`artifacts/r10-native-audio-control-v1/run-gzAq47/result.json`，
独立复核 `verified-summary.json` 及同目录输入哈希清单。Player 类型检查、
定向 TypeScript 和 lint 通过。

这是编译程序入口，不是普通项目或 AI 创建游戏的成功旅程。模板声明、
项目准入、发现、音频呈现增量和实际输出均待接通，不计声音可播放或
P62-01 完成；不改变 R10 的 1/15。

## 普通项目音频准入与恢复

2026-09-28：`native-scene-audio/1` 接入普通项目 /6、/7、/8 加载器，
从哈希验证后的 WAV 提取时长，安装受保护声音组件 Schema。SDK 声明、
能力选择发现、普通组件检查点恢复及导出闭包已接入。
冻结预期：`R10-NATIVE-AUDIO-PROJECT-v1.json`。

`node scripts/check-r10-native-audio-project.ts` 通过三个普通 ProjectManager
项目：empty-2d 显式升级 /6、empty-3d /7、empty /8。每项真实宿主运行
至 Tick8 保存、至 Tick16 记录，再恢复 Tick8 续跑到 Tick16，完整检查点
一致；普通导出保留编译音频与 WAV 资源。每项缺少选择、重复绑定和资源
哈希变化均拒绝。另检查 PCM/扩展 PCM 元数据一致、截断、伪造 GUID、
字节率/对齐/数据长度不一致拒绝。没有跳过项目或把静态检查称为播放。
证据：`artifacts/r10-native-audio-project-v1/run-BWam5e/result.json`，
同目录 inputs.json 在运行前后复核源文件与执行二进制哈希。

`node scripts/check-r10-native-sdk-description.ts` 的原操作清单遗漏新方法，
首次失败后补齐可选类型与选择状态预期；46 方法、MCP 一致性和隔离打包
发现通过：`artifacts/r10-native-sdk-description-v2/run-yn2zyW`。
定向 TypeScript 与 lint 通过。普通加载器不执行 PCM 样本解码；设备输出、
编辑器组件工具、AI 创作旅程、驻留、增量呈现与完整生命周期仍未验收。
本轮不改变 P62-01 或 R10 1/15 的完成状态。

## PCM 驻留与独立声音回执

2026-09-28：实现[CPU PCM 驻留](../design/R10-NATIVE-AUDIO-RESIDENCY.md)，
复用有界、哈希验证的 WAV 解码入口，在资源线程池执行读取/解码。
同路径/哈希引用共享不可变样本，Rodio 游标只持有 Arc 和独立采样位置。
租约跨缓存淘汰继续计量活跃声部内存，取消任务退出前不能重占槽位；
修订替换和显式失效控制重新读取，损坏资源失败不逐帧重复尝试。

[声音呈现回执](../design/R10-NATIVE-AUDIO-PRESENTATION.md)已接入原生
Player 及 Worker 的初始、Tick 和恢复通道。每次仅投影改变的绑定声音；
无变化不复制声音列表。恢复用新会话发送完整重置，无音频场景发送空
重置；这些数据与渲染快照分开传递。默认窗口和 Studio 还没有消费者。

冻结预期：`R10-NATIVE-AUDIO-RESIDENCY-v1.json`、
`R10-NATIVE-AUDIO-PROJECTION-v1.json`。执行：

```text
python -X utf8 scripts/check-r10-native-audio-residency.py artifacts/r10-native-audio-resources-v1/run-282dNU
```

当前证据 `artifacts/r10-native-audio-residency-v1/run-88wau9fn/result.json`：
3 项投影/Worker、6 项驻留、6 项既有原生解码、1 项遍历三个实际普通导出包
的验证、2 项音频检查及 1 项裁剪/重采样，共 19 项通过，失败/忽略均 0。
100 次稳定别名请求保持一次后台提交/解码；通过删除源文件确认命中不再
读取。循环/seek/结束、仍被游标持有的样本预算、失败缓存、目录原子替换、
请求换序及已阻塞旧任务取消均实际运行。控制增量不产生渲染快照，128 个
空闲 Tick 的音频与渲染 payload 均为空；存档恢复检查新会话和原时钟状态。

同目录 `worker-regressions.json` 记录两项既有有序 Worker/非阻塞窗口调度
回归通过，逐项日志已保留。`cargo check --locked --offline -p ai-game-player
--bin ai-game-player` 通过。源码/执行文件输入哈希在运行后复核；清单只覆盖
列出的直接源、锁文件及包，不声称完整传递源或 Release 性能资格。

首轮新增投影夹具误删必需的 op 字段，三项都在加载时失败，未进入运行；
日志保留在 `run-chosxlpp/projection.log`。修正夹具后才取得上述结果。
更早的 `run-sf7eo7kh` 仅覆盖 PCM/解码 16 项，不替代后续投影证据。

仍欠缺：默认窗口和 Studio 消费、编译时长与实际驻留样本交叉校验、
宿主暂停/恢复/场景退出、总线、空间衰减、设备恢复与真实听音。
这些定向结果不代表游戏已能播放，不改变 P62-01 或 R10 的 1/15。

## Player 默认播放消费者

2026-09-28 后续：[默认播放合同](../design/R10-NATIVE-AUDIO-OUTPUT.md)接入
Player 初始/提交/存档恢复/暂停/恢复/退出路径。受验证的投影进入容量 1
加一个待送状态的信箱，独立音频线程拥有真实 Rodio 设备与 Sink；PCM
仍后台解码并共享。资源就绪后核对实际采样率/帧数，增益或总线选择的
等价时钟变化不重启声音；初始化延迟后重查最新状态，过期意图不播放。
配置总线 gain/mute 已作用于输出，动态总线配置与空间衰减仍未补齐。

冻结预期：`R10-NATIVE-AUDIO-OUTPUT-v1.json`。
`python -X utf8 scripts/check-r10-native-audio-output.py artifacts/r10-native-audio-resources-v1/run-282dNU`
当前证据：`artifacts/r10-native-audio-output-v1/run-9qh4q6bp/result.json`。
7 项消费者/生产 PlayerApp 方法测试加 19 项投影、驻留、解码回归，共
26 项通过，失败/忽略均 0。设备注入案例覆盖 512 条控制合并、初始化
阻塞时退出请求不等待、暂停定位续播、等价增益更新、元数据不一致拒绝、
单次结束、清场景，以及真实 Worker→PlayerApp 提交/存档恢复/关闭方法。
它没有打开 Winit 窗口，也不冒充硬件输出测试。

首轮 `run-20me71ks/output.log` 记录 2 项真实失败：设备调用内部等待可能
消耗 thread::unpark 信号，导致新的状态或关闭请求等到 60 秒兜底计时器。
已用通知计数和休眠前状态复查修复，控制、资源完成、Tick/暂停及关闭均
保留唤醒意图；测试不依靠缩短兜底轮询转绿。关闭期间迟到的已提交模拟
回执继续收尾，但不会重新打开音频或提前丢弃音频线程所有权。

同目录 `device-and-worker-checks.json`：真实默认音频设备探测 1 项通过，
8kHz、1000 帧、gain 0.01 的 PCM 经生产 RodioDevice 提交，解码 1 次，
结束后声音移除。该案例单独用 --ignored 显式执行，未将默认忽略算作
通过。冻结预期 `R10-NATIVE-AUDIO-DEVICE-PROBE-v1.json`；日志
`native_audio_output_device_probe.log` 明确 signalCaptured=false、
listeningQualified=false。另 3 项既有 Worker 顺序/窗口轮询/取消回归通过。
总计 30 项，Player 生产 cargo check 及辅助 TypeScript/lint 通过。

真实窗口另行冻结 `R10-NATIVE-AUDIO-WINDOW-v1.json`，使用此前已通过的
普通 2D/3D/mixed 项目复制夹具，经普通导出器生成包，WAV 更新为低音量
440Hz 信号并更新资源哈希。命令：

```text
node scripts/prepare-r10-native-audio-window.ts artifacts/r10-native-audio-project-v1/run-BWam5e
python -X utf8 scripts/check-r10-native-audio-window.py artifacts/r10-native-audio-window-v1/run-KyZwPN
```

`artifacts/r10-native-audio-window-v1/run-KyZwPN/result.json` 三个真实 Winit
窗口均到 Tick24、呈现至少 2 帧、成功退出，无 native-audio-output 失败
诊断；执行文件在该目录 build.log 中重建，源、包、WAV 和二进制哈希
前后复核。这证明普通包窗口接线/退出路径，不能凭无错误推断每个样本
实际到达扬声器；该检查未回录、未测音频延迟、也不是干净安装包资格。

剩余：Studio 消费链、组件创作工具、动态总线、空间衰减、自动设备恢复、
回录/听音和完整音频生命周期/性能资格。P62-01 与 R10 1/15 保持未变。

## Studio 声音选择与进程内投影

新增 `presentation-components/3` 与 `NativeAudioProjection`，保留旧版本
筛选语义和权威状态。普通 2D/3D/mixed × 三个选择版本共 9 组通过，
恢复后声音意图一致；每组 128 空闲 Tick 无组件增量，`/3` 的声音数据
身份与转换计数保持不变。另 3 项 Rust 过滤器测试及既有增量/初始化
回归通过。范围与证据见 [Studio 声音投影](../design/R10-STUDIO-AUDIO-PROJECTION.md)。
默认 Studio 仍选 `/2`；Worker 发布、前端播放与完整生命周期未验收，
本次不是声音输出或性能资格通过，不改变 P62-01 或 1/15 状态。

后续接通 Worker 音频槽位与 `runtime-publication/2` 声音发布：三类普通
项目各两轮共 6 组通过，控制只传变化行、128 空闲 Tick 无声音比较/发送，
恢复和关闭清理、错误基线拒绝、订阅刷新恢复通过。范围与证据见
[Studio 声音增量传输](../design/R10-STUDIO-AUDIO-BRIDGE.md)。发布检查尚未
经过真实 Electron IPC；默认 `/3` 切换与前端播放消费者仍待完成。

## Studio 默认播放消费者

后续已接通默认 `/3`、Workbench hook、有界异步资源读取和共享 Web Audio
PCM。14 项定向检查通过；完整隔离 Studio 的实际 Workbench 启动、暂停、
恢复、停止通过，解码 1 次、播放/停止各 2 次。另默认输入发布三轮各
128 条保持零画面复制。见 [Studio 默认播放](../design/R10-STUDIO-AUDIO-OUTPUT.md)
的当前证据与限制。未回录硬件信号，未取得格式全矩阵、设备恢复、音频
时延或完整性能资格；P62-01 和 R10 1/15 不变。

## 普通组件创作与 MCP

后续信号证据见[Studio 输出图测量](ROUND-10-STUDIO-AUDIO-SIGNAL.md)：
真实 Electron 三轮 27 段 PCM 通过冻结频率/音量/静音判据，未采集硬件
回环或执行人工听音，其他音频缺口与复合项状态不变。

`audio:voice` 后续已接入共享注册表与语义创作服务，字段复用引擎描述符。
普通 2D/3D/mixed 三组真实 MCP 创作、授权、绑定、执行与恢复通过；非法
初始数据、错误内建选择、自定义覆盖与旧后端支持边界已检查。详见
[原生音频创作入口](../design/R10-NATIVE-AUDIO-AUTHORING.md)。这不是
真实 AI 模型任务或信号输出验收，剩余空间/总线/并发及资格缺口保持。
