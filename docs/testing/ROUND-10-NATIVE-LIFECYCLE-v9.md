# 当前双观察器配置生命周期 v9

2026-09-29：新增项目/安装配方后的当前修订已重跑相同 v9 合同，目录
`artifacts/r10-native-lifecycle-v9/run-eWCIc1`，三轮各 100 次全部 PASS。
独立 `verified-summary.json` 复算原始窗口并核对 1,125 个输入哈希、300 次
关闭记录和双观察器计数；notRunTrials=0、hashesVerified=true、changed=[]。

| 轮次 | 基线 MiB | 最终稳态 MiB | 增长 MiB | 合计采样峰值 MiB |
| --- | ---: | ---: | ---: | ---: |
| 1 | 39.6953125 | 51.41796875 | 11.72265625 | 138.421875 |
| 2 | 40.3671875 | 47.44140625 | 7.07421875 | 141.11328125 |
| 3 | 40.1875 | 48.8125 | 8.625 | 129.73046875 |

三轮均满足增长 16 MiB、稳态 768 MiB、峰值 1024 MiB 的原预算。这只证明
本合同的宿主/世界/观察器生命周期，不代表 CPU、Player/GPU 或 P63 通过。

复测原因：固定配方目录与能力合同进入 Worker 的传递依赖图，可能影响
冷加载分配；Tick 实现和 Release 程序未变并不能单独证明内存结果可复用。
未改变 100 次、三轮、首尾窗口、自然回收或预算。

## 此前修订的 v9 证据

冻结合同 `R10-NATIVE-LIFECYCLE-v9.json`。继承 v8 的 /5 组件工作负载、
512 对象/256 活跃对象、三个独立 Node 进程各 100 次、每次关闭后五秒、
自然 Worker 回收、首尾各 60 秒窗口、保留关闭包装器、不强制 GC，所有预算不变。
新增选择 observeSdkSpatial=true，与 Studio 当前默认观察器组合一致。
恢复前后同时核对原有组件计数及空间 DTO；该 /5 夹具不调用空间查询，
空间计数应为零，非零调用及自动/物理恢复由
[恢复矩阵](ROUND-10-NATIVE-SDK-SPATIAL-RESTORE.md)单独验证。

运行目录：`artifacts/r10-native-lifecycle-v9/run-53ZKun`。
源输入在启动时冻结于 source-hashes.json；各 trial 保存原始内存采样。
result.json 的 notRunTrials=0、hashesVerified=true、changed=[]。
verified-summary.json 核对全部 300 次计数和进程退出、首尾采样中位数、
合计峰值、逐轮/总报告一致性与 1114 个当前输入哈希。

首轮已完成：trial-0.json 为 PASS，100 次循环；父进程 PID 32400。
独立 verified-trial-0.json 复算首尾各 117 个采样的中位数：
40.171875 → 50.21875 MiB，增长 10.046875 MiB；合计采样峰值
139.0234375 MiB。100 个原生进程关闭、组件与空间计数、恢复前后 DTO、
关闭资源状态及 1114 个冻结输入哈希均核对通过。
第二轮也已完成：trial-1.json 为 PASS，100 次循环，父进程 PID 59160。
verified-trial-1.json 独立复算首尾各 117 个采样：41.07421875 →
48.328125 MiB，增长 7.25390625 MiB，合计采样峰值 138.6875 MiB；
本轮关闭、计数与全部输入哈希复核通过。
第三轮 trial-2.json 为 PASS，100 次循环，父进程 PID 61596。
首尾各 117 个采样：39.9609375 → 48.87890625 MiB，增长
8.91796875 MiB，合计采样峰值 136.83203125 MiB。
三轮增长均低于 16 MiB；全组采样合计峰值最大 139.0234375 MiB，
最终稳态均低于 768 MiB，峰值低于 1024 MiB。未强制 GC 或降低工作负载。
verified-trial-0/1.json 保留当时的部分复核状态，最终结论以 verified-summary.json 为准。

执行器类型检查与 lint 已通过，Release 原生程序已重建。
该测试只覆盖宿主/常驻世界/观察器生命周期，不包含窗口、GPU、Player、
空间索引规模或 P63 长时间综合运行。
