# 双观察器 CPU 上界方法复核

2026-09-30 当前状态：唯一 Game SDK 变更已使方法锁回到 REVIEW_REQUIRED。下列 METHOD_REVIEWED 和生命周期结果只覆盖变更前修订；预算保持原值，正式资格仍 NOT_RUN。

2026-09-30：[当前 guard 审阅与 v10 生命周期](ROUND-10-NATIVE-LIFECYCLE-v10.md)
已确认旧锁缺少冷服务守护 crate 与实际 Debug 二进制。v10 三轮各 100 次
生命周期及独立复核完成，增长 8.68/8.44/8.52 MiB。
`run-QrME9T` 三进程配置选择通过，27 条时序记录与完整检查点独立复核。
变更前锁为 METHOD_REVIEWED，绑定 1,135 个输入；旧锁字节、审阅记录和
独立 `guard-review-5ydn8d/verified-summary.json` 保留。原生世界 Release、
冷守护 Debug 的混合身份明确，不宣称全 Release 独立包。
新环境预检 `run-tOAdK6` 的 20/20 窗口超限（聚合 16.0579418258%），
未开展正式 CPU 计时，性能资格仍 NOT_RUN。以下记录为此前修订。

此前状态更新：安装版准入规则配方引入共享元数据及 Worker 依赖变化，方法锁
已置为 REVIEW_REQUIRED，原输入哈希及证据保留。变更前锁保存在
`artifacts/r10-installed-admission-contract-v1/previous-cpu-method-lock.json`。
须复核冷路径依赖影响及生命周期适用性后才能恢复方法准入；以下
METHOD_REVIEWED 属于变更前修订，未据此启动当前修订正式 CPU 测量。

窗口测试与构建均结束后，再次检查环境（`run-hU6Ezu`）：20 个窗口中 10 个
超过 10%，整体未归属 CPU 为 10.537684%，AC 正常。21 个原始样本、逐窗口
计算、整体计算及源哈希已由同目录 `verify.mjs` 复核，结果保存在
`artifacts/r10-performance-preflight-v1/run-hU6Ezu/verified-summary.json`。
仍为 INVALID_ENVIRONMENT，未启动正式 CPU 采样，也未改变预算或系统配置。
只读的短进程采样用于确认当时没有本任务的构建/测试负载，不能替代此正式预检。

2026-09-29：当前方法锁已重新审阅为 METHOD_REVIEWED，性能资格仍 NOT_RUN。
新增项目/安装配方后的审阅位于
`artifacts/r10-native-cpu-method-review-v3/review-E71ivE`；保留旧锁和审阅过程，
未引入历史生命周期输入豁免。当前 v9 `run-eWCIc1` 三轮各 100 次全部通过。

原 `check-r10-native-cpu-selection.mjs` 随后完成
`artifacts/r10-native-cpu-selection-v3/run-FAzIgo`：三个 Release 进程、27 条
已提交时序记录、完整检查点一致、恢复后新 session 及两组计数均已独立复核，
1,124 个当次输入一致。短测不是性能采样，不计算资格 P95。

最终锁绑定 1,116 个输入及六份复核证据，`verified-summary.json` 再次核对。
选择验证后仅更新 CPU 上界说明文档以记载已完成的复测，旧/新文档哈希和
原因在锁的 provenance 中明确列出；无实现、测量程序、依赖或预算变化。

本次 20 窗口环境预检 `artifacts/r10-performance-preflight-v1/run-2mJzih`
仍为 INVALID_ENVIRONMENT：12/20 窗口超出 10%，整体 11.438802%，AC 正常。
原始 21 个样本、逐窗口计算和源哈希已复核。未启动正式 CPU 计时，未改变
系统配置或重复同条件预检。

## 此前方法与环境记录

生命周期完成后的三窗口环境探测
`artifacts/r10-environment-recheck/run-1tY3up/result.json` 仍有三个超限窗口：
17.6294%、16.5850%、12.0690%（上限 10%，AC=true）。这不是冻结的二十窗口
正式预检，因此没有启动新的正式 CPU 测量，也不重复同条件探测。

## 当前选择与边界

当前 Studio 同时选择 SDK 组件和空间观察器，旧 duration v4 仅选择组件。
`R10-NATIVE-DURATION-v5.json` 与 `R10-NATIVE-CPU-BOUND-v3.json` 对齐两者，
逐回执验证空间计数并保存 finalSdkSpatial。仍使用原 /5 自定义组件夹具，
空间调用为零；不据此证明空间查询性能。512/256、8 读/1 写、种子、
10 秒热身、60 秒采样、三轮、4ms 单侧 CPU 预算及每窗口背景 CPU/中位数
波动门槛全部保留。

源码复核位于 `artifacts/r10-native-cpu-method-review-v3/review-3xPjmA`。
review.json 保留初步 CODE_REVIEWED_SELECTION_PENDING 阶段结论，按 Rust
计时边界、Cell 计数、进程/宿主传输、公开消费者、测量政策和仅测试变更
六组记录审阅范围；相对 v2 锁的 16 个变化输入均列出。v2 锁未被覆盖。

NativeSession 的 Instant 包围输入复制、同步 QuickJS 调用、事务提交和
上下文清理。固定 Cell 更新在回调内同步完成，计数快照及序列化在 Rust
step 区间外、宿主 RTT 内。选定夹具没有物理/导航/动画/音频或异步任务，
VM pending jobs 拒绝。因此 CPU≤elapsed 仅作为此调用线程的单侧上界，
不扩展到其他驱动、IPC、渲染或整帧。

## Release 配置组合验证

生命周期长测结束后执行：
`node scripts/check-r10-native-cpu-selection.mjs artifacts/r10-native-cpu-method-review-v3/review-3xPjmA artifacts/r10-native-lifecycle-v9/run-53ZKun`。

`artifacts/r10-native-cpu-selection-v3/run-0We4To/result.json` 为 SELECTION_PASS，
同目录 verified-summary.json 独立核对三个不同原生 PID、27 个连续时序记录、
三份完整检查点、恢复后的新会话身份及全部 1113 个列出输入哈希。
每个进程选择 presentation/4、timing 和双观察器：8 Tick 的字段读写计数
为 16384/2048，空间计数为零；恢复后一个 Tick 为 2048/256、空间仍零。
检查点等价，关闭后原生进程退出。短测未达到正式热身/采样窗口，不计算资格 P95。

随后正式 v3 锁写入 METHOD_REVIEWED，保留全部候选输入并加入配置检查程序，
共 1105 个输入，包含 Release 二进制。复核目录保存 previous-v3-lock.json、
reviewed-lock.json 和最终 result.json，引用配置检查报告及其 SHA256。

## 拒绝规则与未完成项

测量入口要求正确锁版本、METHOD_REVIEWED 状态、必需依赖覆盖及全部哈希匹配；
空锁不能因 every() 空集为真而授权测量。最初未审阅锁的实际拒绝记录为
`artifacts/r10-native-cpu-bound-v3/run-XGUNaG/result.json`：INVALID_METHOD、
空测量日志、未产生机器计时身份文件。该报告的旧锁指纹保留为历史拒绝证据。
类型检查、lint 和上界判定的保守阈值、环境、时钟及样本拒绝检查通过。

本轮未启动正式 CPU 计时或重复环境预检，未更改系统配置。
当前方法复核不能替代合格环境下三轮 60 秒的 CPU 上界证据；也不代表
P59-02 或 R10 全部验收完成。
