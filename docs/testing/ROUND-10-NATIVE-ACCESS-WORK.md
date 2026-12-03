# 原生 SDK 代表负载工作量

当前冻结合同为 [R10-NATIVE-ACCESS-WORK-v5.json](R10-NATIVE-ACCESS-WORK-v5.json)。
沿用 v4 的 512 对象、256 活跃、每对象每 Tick 8 次根读取和一次字段写入，
三个重复、无观察/完整观察/呈现观察以及 1/8 Tick 分批。v5 增加诊断开关
对照和 Tick 32 检查点恢复后续跑至 Tick 40；每个构建配置共 36 个新进程。
v4 历史预算与证据保留，不重写为包含真实访问计数的报告。

运行 `node scripts/check-r10-native-access-consumers.ts`；Release 加
`--release`，此前执行
`cargo build --locked --release -p ai-game-script-host --bin native-runtime`。

## 当前结果

- Debug：`artifacts/r10-native-access-work-v5/run-2vDNBY/result.json`。
- Release：`artifacts/r10-native-access-work-v5/run-1PsSnH/result.json`。

两组各 36 个进程全部通过。所有 Tick 32 完整检查点一致；所有恢复后
Tick 40 完整检查点一致，Debug 与 Release 的对应哈希也一致。每份报告
的 1038 个输入哈希独立复核，结果在各自 `verified-summary.json`。

开启诊断时每执行一个 Tick 精确记录 2048 次 readField 和 256 次 writeField，
其他四种访问计数为零且无溢出。关闭诊断时回执不带计数字段。1/8 Tick
分批、不同观察模式不改变累计调用数；恢复后创建新会话并从零计数，续跑
8 Tick 累计 16384/2048 次。两种开关均保持相同权威状态与选定增量。

保留 v4 的逐请求 UTF-8 字节对照：普通推进只传会话身份和输入，无项目或
世界 payload。模块只编译一次；完整回执每 Tick 256 个变化组件，呈现模式
对全自定义组件夹具返回零组件值；对象/矩阵无变化。观察器驻留与复制工作量、
有界原生查询、恢复身份和所有原生进程关闭检查均通过。

## 尚未证明

本次验证工作量及正确性，不测 CPU、端到端时长、内存稳态或 Player/GPU。
后续诊断改动已使旧 CPU 方法锁不再覆盖当前源码，正式计时前必须重新审阅，
不能拿历史墙钟数据或旧 Release 生命周期报告作为当前完整资格。
最近环境预检仍 INVALID_ENVIRONMENT，本次没有在相同背景负载条件下重启
计时长测，也没有修改噪声门槛。P59-02 保持 IN_PROGRESS，R10 仍 1/15。
