# 当前 SDK 诊断配置的生命周期检查

冻结合同：[R10-NATIVE-LIFECYCLE-v8.json](R10-NATIVE-LIFECYCLE-v8.json)。
v7 历史结果保留；v8 采用当前 presentation-components/4 和
observeSdkAccess=true，检查每次恢复前后的 8 Tick 均为 16384 次字段读取、
2048 次字段写入，其余入口为零且无溢出。

维持原 512/256 规模、三轮各 100 次、10 秒完整链路热身、每次关闭后等待
5 秒、保留 100 个关闭包装对象、自然 Worker 空闲退休及首尾 60 秒窗口。
峰值 1024MiB、最终稳态 768MiB、稳态增长 16MiB 的预算不变；不强制 GC，
不为转绿提前清缓存。范围仍是原生世界/宿主/观察器，不是窗口、GPU 或 P63 长测。

## 当前执行状态

2026-09-29，补齐 [Worker 传递依赖清单](ROUND-10-NATIVE-EVIDENCE-SOURCES.md)
后重测已完成：`artifacts/r10-native-lifecycle-v8/run-UqV2Lk/result.json`，
runner 退出码 0，三轮各 100 次 PASS、notRunTrials=0。同目录
`verified-summary.json` 独立核对 1113 个输入哈希、全部 300 次 SDK 计数与
子进程退出，并重算首尾中位数和合计采样峰值。

| 轮次 | 基线 MiB | 最终稳态 MiB | 增长 MiB | 合计采样峰值 MiB |
| --- | ---: | ---: | ---: | ---: |
| 1 | 39.94140625 | 50.86328125 | 10.921875 | 138.8984375 |
| 2 | 40.65234375 | 49.7265625 | 9.07421875 | 135.76171875 |
| 3 | 39.01953125 | 48.87890625 | 9.859375 | 140.2421875 |

各首尾窗口均 117 个样本，采样跨度 59.632–59.895 秒，完整 60 秒窗口与
自然退休断言由哈希绑定的运行器保证。维持全部冻结预算、规模和配置，
未强制 GC。当前结果只证明所列本地依赖覆盖下的宿主/世界/观察器生命周期；
CPU、Player/GPU、所有外部进程依赖及 P63 资格不由此证明。
P59-02 保持 IN_PROGRESS、R10 保持 1/15。

## 补齐依赖清单前的历史结果

2026-09-29 `node scripts/check-r10-native-idle-memory.ts` 退出码 0。
三轮各 100 次全部完成，lifecycleMemory=PASS、notRunTrials=0。
证据：[原始报告](../../artifacts/r10-native-lifecycle-v8/run-Aao40N/result.json)、
[独立复核](../../artifacts/r10-native-lifecycle-v8/run-Aao40N/verified-summary.json)。

| 轮次 | 基线 MiB | 最终稳态 MiB | 增长 MiB | 合计采样峰值 MiB |
| --- | ---: | ---: | ---: | ---: |
| 1 | 39.6953125 | 48.97265625 | 9.27734375 | 142.05078125 |
| 2 | 39.62109375 | 49.76171875 | 10.140625 | 132.09765625 |
| 3 | 39.12890625 | 50.73828125 | 11.609375 | 139.08203125 |

独立验证器重新计算首尾中位数与峰值，核对全部 300 次 SDK 计数、资源释放、
子进程退出记录，以及 1065 个当前输入哈希。三轮首尾窗口各有 117 个样本；
采样跨度为 59.608–59.857 秒，完整窗口时长和实时池状态断言由锁定运行器保证。
本结果是当前配置的宿主/世界/观察器生命周期通过，不是 CPU、Player/GPU、
全部进程依赖或 P63 资格；总报告 qualification 仍为 NOT_RUN。

更新运行器的严格 TypeScript、定向 lint 通过；验证器已支持 /7 与 /8，
对 /8 增加逐周期诊断断言，仍独立重算内存中位数和逐进程退出证据。
验证命令：`node scripts/verify-r10-native-lifecycle.mjs artifacts/r10-native-lifecycle-v8/run-Aao40N artifacts/r10-native-lifecycle-v8/run-Aao40N/verified-summary.json`。
P59-02 仍 IN_PROGRESS，R10 仍 1/15。
