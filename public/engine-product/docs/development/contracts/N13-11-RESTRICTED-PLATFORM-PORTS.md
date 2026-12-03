# N13-11 主机与其他受限平台端口

当前范围复核（2026-11-15）：见[N12/N13能力审计](../N12-N13-CAPABILITY-AUDIT.md)。以下阶段结论/计数/下一项属于原来源；未实现代码、已实现但环境NOT_RUN及独立性能/设备资格分开登记，原验收条件与失败不改判。

状态：IMPLEMENTING，2026-11-15。用户确认目前没有可用的获许可 SDK、工具链或目标设备。原 A1 保持 NOT_RUN，不能将本轮拒绝路径验收写成实际主机端口完成。

## 本轮有界合同

实现 `restricted-platform-request/1` 与 `restricted-platform-report/1`：只接受 console / embedded 类别、最多 64 个 ASCII 字符的端口标识、interactive / headless 模式。请求 JSON 最多 4 KiB；原生查询最多 5 秒、64 KiB 输出。请求不接受 SDK 路径、许可证、命令、动态库、回调、环境变量或“已支持”标记。

当前没有厂商端口注册、SDK 许可材料、目标工具链和设备。Platform 报告这些事实；Host 将其解释为明确拒绝。报告始终区分 NOT_IMPLEMENTED、NOT_PROVIDED、NOT_RUN 和 NOT_QUALIFIED。合法请求得到可检查的拒绝报告，格式/版本/身份错误失败；不得以桌面包、Web、无头或 mobile2d 自动替代受限目标。检查完成不等于构建或运行成功。

现有 `native-target/1`、Game SDK、World/Scene/Behavior、Server 合同与原桌面默认构建保持不变。新增独立 Player 查询入口供工具调用；Studio 构建入口收到显式 `target` 请求时，先执行准入，拒绝后不创建输出、不编译内容、不启动游戏。冷导出预检命令消费同一入口，拒绝用退出码 2 表示，不生成可交付包。

## 职责、状态与调用

| 所有者 | 本轮职责及状态 | 禁止越界 |
| --- | --- | --- |
| Platform API | 中立版本化请求、事实回执、容量及类型校验 | 不拥有厂商 SDK、项目策略、World 或 Server 状态 |
| Platform Drivers | 报告当前编译宿主与受限端口未实现事实 | 无模拟厂商适配，不凭项目声明认定许可或设备可用 |
| Player | 精确选择一次查询、限制输入并序列化回执 | 不启动 Application、GPU、音频或输入会话来证明端口可用 |
| Studio Contracts / Compiler | 对齐线协议，严格验证版本、字段、身份及拒绝状态 | 不打开设备，不执行请求提供的代码 |
| Host / 导出工具 | 调用固定可信 Player，控制查询期限与输出容量，拒绝不可用目标 | 不把桌面产物标记为主机包；不把 SDK 私有内容写入公共资源 |
| Application / Runtime / Servers | 原有会话、权威状态、算法、资源版本与退休责任保持 | 不引入厂商分支，不吸收厂商存储/账户/显示规则 |

调用：构建请求 → 冷工具准入 → 固定 Player 查询 → Platform 事实 → 编译层校验 → 明确拒绝。查询无持久状态、无缓存许可；子进程退出即结束。拒绝发生在构建锁和输出目录创建前，随后普通桌面构建仍可执行。未创建内容版本、设备代际、会话或资源租约，因此不存在虚构的“设备退休成功”。实际目标未来接入时必须用既有设备代际/取消/退休合同重新验收。

## 实施与验收顺序

1. 冻结 N13-10 完成后的源码、计划、原断言和失败；只授权 N13-11，保留其他任务。
2. 接入中立合同、Platform 事实与 Player 查询；无厂商依赖或空实现 crate。
3. 接入现有 Studio 构建入口和冷预检工具，清退显式目标被忽略后回落桌面的路径。
4. 验证版本/字段/容量/身份/虚假支持/进程失败，拒绝无副作用且后续普通构建不受污染。
5. 运行原有 Player／Studio 普通路径、ADR0029、分层门禁和相关原 Rust 检查，绑定来源。原失败不改成功。
6. A2/A3 仅按取得的合同、拒绝和普通路径证据判定；A1 目标功能、存储、输入、挂起/退出与导出继续 NOT_RUN，任务保持 IMPLEMENTING。

## 独立未完成

厂商适配器、合法 SDK 接入、目标工具链/二进制、交互与无头目标运行、目标存储/输入/生命周期、签名/包格式/认证/发行均未交付。目标许可和设备缺失不能靠本机模拟关闭。

N13-02、N13-08、N13-09 原 A1 与任务状态保持；Web 原贴图、音频、Text/UI、物理、网络等能力缺口保持。N08/N09/C11 性能、目标设备矩阵、移动真机/签名和所有原失败继续独立。

参考：[Godot 自定义平台端口](https://docs.godotengine.org/en/stable/engine_details/engine_api/custom_platform_ports.html)。借鉴平台适配及导出工具的归属，不声称兼容 Godot ABI 或已获得厂商 SDK。

## 普通 MCP 的平台 I/O 前提

本轮实际 Mac `tools/list` 出现 `MCP_OUTPUT_WRITE_FAILED`，回执在约 128 KiB 截断。原 `fs.WriteStream(fd=1)` 对非阻塞管道 EAGAIN 只有有限次立即重试；据此将管道输出改为等待可写就绪，实际路径复验通过。失败记录保留，合成暂停案例未复现旧 writer 故障；此项属于 Host 输出适配，不证明受限端口可用性。

`studio/server/mcp-output-stream.ts` 为 POSIX 管道/socket 使用固定 fd 1 的 Node Socket 可写就绪机制；Windows和文件输出保留原异步 fs writer。该适配仅处理既有标准输出，不连接网络地址，不属于引擎 Networking Server。`McpOutput` 的 16 帧／16 MiB 队列、单大帧规则、确认后记收据、错误码、取消和终止看门狗保持原实现与断言。用原所有权/媒体帧检查、暂停读取后逐字节回读和实际 MCP 工具列表/构建拒绝验证，原性能失败不据此提升。

接口依据：[Node net.Socket](https://nodejs.org/api/net.html#new-netsocketoptions)、[进程 I/O 差异](https://nodejs.org/api/process.html#a-note-on-process-io)。

## 当前验收、旧路径与独立失败

唯一计划修订119，N13-11仍IMPLEMENTING；原A1 NOT_RUN，A2/A3只在本轮预检、拒绝和原桌面路径范围PASS。原80项/240条验收文字及其他79项任务逐项不变。总证据：`artifacts/engine-product/N13/restricted-final-evidence-01.json`，来源2606 native／1604 host。

| 实施阶段 | 实际位置与验收 | 结果 |
| --- | --- | --- |
| 中立合同与不可用事实 | Platform API/Drivers `restricted.rs`；原生3项新测试、TS5项合同检查，精确版本/字段/容量/身份与禁止伪造支持 | PASS；没有厂商SDK或设备探测 |
| 普通工具准入 | 原Player查询、StudioGameBuildService、MCP `build.native`、冷导出预检；拒绝无输出，退出后同一Service普通导出并验证5帧原生窗口 | Windows20／Linux19／Mac19例PASS |
| 原功能回归 | 每目标原音频/导航/物理/mixed/高级光照22例，加字体2、媒体2、扩展2；实际Player与Studio NativePreviewService，观察到呈现与退休 | 三桌面各28例PASS；不代表三端完整Electron UI旅程 |
| 依赖与原断言 | ADR0029八组28例，原653+新增26=679条边界控制，SDK96合同/11流程 | PASS |
| 原生回归与原失败 | 当前源码完整Rust1831通过/0失败/225忽略，原261基线与既有用例状态保留；旧2248 Rust文件原内容保留（3文件只增入口/模块），74原TS测试字节不变 | PASS；TypeScript原4诊断仍失败，GPU原7通过/1失败、历史SDK/矩阵失败保留 |
| Host输出适配 | 实际Mac MCP原失败保留，修复后工具列表/构建拒绝通过；原McpOutput所有者5例/媒体帧8例，三端2MiB暂停读取后精确回读 | PASS；合成暂停案例旧writer也通过，不将其声称为原故障复现 |
| 清退 | 显式受限target被忽略后构建桌面的行为已替换为准入拒绝；POSIX管道旧fs writer路径已替换，可复用的McpOutput唯一队列所有者不改；原495条退休路径仍不存在 | PASS；没有厂商旧实现或空Server可清退 |
| 真实受限目标 | 厂商驱动、SDK/工具链/二进制、目标功能/存储/输入/挂起/退出/导出、签名/认证/发行 | NOT_IMPLEMENTED／NOT_RUN；用户确认没有SDK或设备 |

Windows首次准入被并行Rust构建进程拦截，音频首次回归被并行门禁Player进程拦截，均发生在场景执行前；保留进程隔离原断言，串行重跑未执行案例后通过。早期ADR World因全量Rust尚未结束而拒绝旧源码证据，完成前置回归后原门禁通过。Mac原MCP管道失败为实际Host问题，已保存失败及修复前源码。汇总器的换行、Node报告格式、旧SDK证据选择和归档路径差异单独记录，不改原业务断言。原Rust忽略、TypeScript4、GPU1、历史SDK/矩阵失败不改成功。

本轮不重跑Rendering隐私92项或专项GPU基线，不把历史来源证据写成当前源码的新资格。Web/WASM、移动及受限设备没有本轮新运行资格；N13-02、N13-08、N13-09原A1与任务状态保持。N08/N09/C11性能、移动真机/签名、摄像头/XR、无障碍系统矩阵、Web能力缺口和完整Electron/发行旅程继续独立。
