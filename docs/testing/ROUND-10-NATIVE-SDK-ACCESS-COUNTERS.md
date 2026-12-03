# 原生组件 SDK 访问计数

冻结合同：[R10-NATIVE-SDK-ACCESS-COUNTERS-v1.json](R10-NATIVE-SDK-ACCESS-COUNTERS-v1.json)。

原生组件绑定现为 `readField`、`writeField`、`readBatch`、`writeBatch`、
`readView` 和 `view.read` 提供真实入口计数。宿主通过
`NativeExecution::sdk_access_work()` 取得固定大小的只读副本，版本为
`native-sdk-access-counters/1`；脚本没有读取或修改该诊断的接口。

每次进入 Rust 绑定后、权限/作用域/值检查前计数一次，包含拒绝与 getter
重入。QuickJS 参数转换或参数数量检查在绑定入口之前失败时不计数。
批量调用只计一次入口，不代表元素个数、成功写入数、字节量或耗时。
计数使用六个固定大小 Cell，无逐调用映射分配、锁或 JSON 文本转换；
达到 JSON 安全整数上限后饱和，并设置 `overflowed`，不改变游戏行为。

计数归属当前 resident world，不随 Tick 回滚，关闭后保留最终值。
新建世界、检查点重建的候选世界从零开始；计数不进入权威检查点，不能把
恢复后的数值直接当作整个进程从启动开始的累计量。宿主直接访问存储不计入
脚本绑定调用。现有作用域检查、数据复制、权限、事务和重入语义保留。

## 验证

运行 `node scripts/check-r10-native-sdk-access-counters.ts`，证据：
`artifacts/r10-native-sdk-access-counters-v1/run-Bv2LWD/result.json`。
脚本宿主库 276 项通过、0 失败、6 忽略。必需的四项断言覆盖溢出、六种
入口精确计数、参数拒绝/权限拒绝/空批次/重入/过期作用域、Tick 回滚、
关闭、新世界、真实执行器批量失败与检查点恢复后的独立计数。
源码清单执行前后哈希一致；检查脚本严格 TypeScript 和 lint 通过。

6 项忽略测试分别是 layer root、layer root rebase、machine root consumption、
machine root rebase、root crossfade、root motion QuickJS 的跨语言夹具验证；
本次未提供它们所需的外部夹具，不计这些场景通过。
首轮失败来自新增测试恢复状态构造错误（`seed` 字段及缺失 `inputs`）；
已使用类型化 `StateSnapshot` 修正，最终报告与早期失败日志分开保留。

## 剩余范围

后续增量：[宿主通信](ROUND-10-NATIVE-SDK-ACCESS-WIRE.md)已显式接通直接和
Worker 回执及严格消费者校验。以下描述保留本次 Rust 基础交付的范围，
当前跨层进展以该后续证据为准。

本次未将诊断发布到 session wire、Studio/MCP 或能力描述符；这些入口仍
保持 `NOT_IMPLEMENTED`，不得因 Rust 内部计数存在而宣布可用。下一步需
版本化接通宿主回执与消费者校验，并验证失败回执、重试、恢复和跨进程
普通 SDK 工作量。尚未取得计数器开销的 Release 测量、CPU 或 Player
性能资格，也未覆盖空间查询等其他 SDK。P59-02 保持 IN_PROGRESS，R10 为 1/15。
