# 冷启动守护程序身份与生命周期 v10

2026-09-30。状态：PASS（宿主/世界/双观察器生命周期范围）。执行目录为
`artifacts/r10-native-lifecycle-v10/run-Guj3WH`；三个不同 PID 各 100 次循环、
原始样本及 `verified-summary.json` 独立复核通过，1,139 个输入无变化。
稳态增长分别为 8.6796875/8.4375/8.5234375 MiB，均低于 16 MiB；
合计采样峰值最高 137.55078125 MiB。不是 CPU、Player/GPU 或 P63 资格。

冻结 [v10 合同](R10-NATIVE-LIFECYCLE-v10.json) 保留 v9 的 /5 512 对象、256 活跃、
双观察器、三轮各 100 次、每次关闭后五秒、首尾 60 秒窗口、自然空闲回收、
关闭包装器保留以及 16/768/1024 MiB 增长/稳态/峰值预算。
合同 `report.artifactBase` 遗留 v9 目录名；实际冻结 runner 写入本文列出的
v10 目录。此报告位置元数据差异明示保留，不改写已测合同及历史哈希。
本次加强身份范围：记录 compute-guard crate 源码和冷服务实际选用的
`target/debug/studio-compute-guard.exe`，原生世界仍执行 Release native-runtime。
这是明确的混合构建依赖，不宣称整个宿主或独立交付均为 Release。

旧 CPU 方法锁遗漏上述守护源码和二进制，证据为
`artifacts/r10-native-cpu-method-review-v3/guard-review-5ydn8d/baseline-guard-coverage.json`。
此前生命周期记录保留其修订和输入范围，不补写历史哈希。
守护等待处于冷启动/进程生命周期路径；不计入同步 QuickJS step 的 CPU 时长，
也不以身份补齐代替守护进程自己的资源或整个 Player 生命周期验收。

源覆盖独立检查已经通过：[sources/2](R10-NATIVE-EVIDENCE-SOURCES-v2.json)
从脚本宿主与 compute guard 两个 Cargo 根遍历 Windows 的非 dev 依赖，
910 个本地文件无缺项，两次清单枚举一致；报告
`artifacts/r10-native-evidence-sources-v2/verified/result.json` 与
`verified-summary.json` 核对 1,104 个输入。严格定向 TypeScript 与 lint 通过。

CPU 候选审阅在 `artifacts/r10-native-cpu-method-review-v3/guard-review-5ydn8d`：
保存旧锁、八个变化输入、十九个新增输入和 1,135 个候选哈希。原生 Rust
计时/执行/绑定、Release 世界二进制及冻结性能预算均与旧锁一致；能力测试
目录与 Worker 为冷路径，当前中立 CPU 夹具不调用测试配方。
完整 v10 之后，`artifacts/r10-native-cpu-selection-v3/run-QrME9T` 三进程
选择检查和独立复核通过：27 条已提交时序记录、三份完整检查点一致，恢复后
会话身份变化、SDK 计数重置正确，1,143 个当次输入无变化。
方法锁已恢复 METHOD_REVIEWED，绑定 1,135 个输入，保留字节完全一致的旧锁
`previous-lock-bytes.json`；初始格式归一化快照也保留并核对语义一致。
`guard-review-5ydn8d/verified-summary.json` 再次核对当前锁、全部输入、
九份审阅证据及历史锁指纹。不修改或豁免旧生命周期输入。

当日正式环境预检 `artifacts/r10-performance-preflight-v1/run-tOAdK6` 为
INVALID_ENVIRONMENT：20/20 窗口超过原 10% 门槛，聚合 16.0579418258%，AC 正常。
21 个原始样本、逐窗口计算及源哈希独立复核通过。未开展正式 CPU 采样。
以上不计 P59-02 或 R10 复合验收通过。
