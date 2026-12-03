# 共享计算服务启动者退出修复

2026-09-29；P59-04 定向正确性证据，不构成该复合项完成。

## 缺陷与修复

2D、层级与 3D 人工/MCP 事务并发检查曾出现
`TASK_TRANSPORT_CLOSED`。独立服务提前启动并保持连接时三组通过；
生产冷启动在独立目录中仍复现。诊断记录显示仅一个服务取得端点，
其余启动者以 EADDRINUSE 正常退出，排除了本次运行中的多服务占用。

最小用例进一步复现：首个客户端通过生产 `startSharedComputation`
完成真实模型任务，第二个客户端连接并 ping 成功；首个客户端正常退出后，
第二个客户端连接关闭。旧实现仅 `unref()`，没有将共享服务与启动者的
进程/控制台生命周期分离。在当前 Windows 主机设置 `detached: true`
后，同一用例可在启动者退出后 ping 并完成下一次模型计算，结果与直接
构建完全相等。保留私有 IPC、认证、任务取消和服务自身的空闲退出策略。

失败基线：`artifacts/r10-compute-starter-lifetime-vAWfCe/result.json`；
同目录 `compute-client-before.ts` 保存修复前实现。该基线由最初的最小
复现脚本产生，尚无后来补充的输入指纹断言，不冒充完整指纹门禁基线。

## 当前验证

- 冻结合同：`R10-COMPUTE-STARTER-LIFETIME-v1.json`。
- 最小回归：`artifacts/r10-compute-starter-lifetime-ZsOUMm/result.json`，
  通过启动者退出、既有连接继续计算、结果一致及显式输入前后指纹检查。
- 无诊断注入的生产冷启动并发：
  `artifacts/r10-write-parity-concurrency-UjWotB/result.json`，三组通过。
  2D、层级、3D 的实际事务报告依次为
  `artifacts/r10-native-write-parity-v1/run-gs3Bbh/result.json`、
  `artifacts/r10-native-write-parity-v3/run-7Ww7j8/result.json`、
  `artifacts/r10-native-write-parity-v4/run-dQ1uZw/result.json`。
- 三组事务均使用 `R10-NATIVE-WRITE-PARITY-IDENTITY-v1.json` 约束，
  在创建项目之前记录 1041 个显式输入，PASS 前复核同一清单；保留
  原有人工/MCP、审批字节、重试、撤销、过期源码和运行时断言。
- 既有服务启动/独占/空闲退出检查：
  `artifacts/r9-compute-service-host-vTTVEv/result.json`。
- 既有 Windows Job Object 守护树检查：
  `artifacts/r9-compute-process-guard-HFBQvJ/result.json`。
  这是新回归记录，不改写 R9 的历史验收。
- 受影响文件 lint 与定向严格 TypeScript 检查通过。

诊断轨迹保存在 `artifacts/r10-write-parity-concurrency-` 前缀目录：
eKtL9s（预启动通过）、KDck6F（生产冷启动失败）、NVVCSJ/WK9gK7
（记录服务启动的失败）、B4Vlho（采样时启动者最后退出，三组通过）。
单次并发通过不能否定生命周期缺陷，最小用例用于确定退出边界。

## 边界

本次验证当前 Windows 源码入口，没有完成安装包、其他操作系统、
CPU 性能或模型自主开发旅程验收。显式输入清单不是完整传递依赖证明。
P59-04 与 R10 仍未完成；后续正式性能测试须重新核对输入锁，不能
将旧修订的哈希一致性解释为本次改动后的完整运行证据。
