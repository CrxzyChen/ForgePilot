# 原生 SDK 计数的宿主通信

后续 [Studio/MCP 公共诊断](ROUND-10-NATIVE-SDK-ACCESS-DIAGNOSTICS.md)已接通；
本文记录宿主通信阶段的证据与当时范围。

冻结合同：[R10-NATIVE-SDK-ACCESS-WIRE-v1.json](R10-NATIVE-SDK-ACCESS-WIRE-v1.json)。

`native-session/6` 的 open、restore、restore_physics、replace_scene 增加
可选 `observe_sdk_access` 布尔选择。默认 false，旧回执形状不变；true 时
advance 回执附带 `sdk_access_work`，遵循 `native-sdk-access-counters/1`。
这是显式选择的附加诊断，不改变 Tick/事务或权威检查点语义。旧宿主不支持
该选择时会拒绝命令，不能静默忽略选择后宣称已有计数。

`NativeProjectSession.open` 和 `NativeSessionHost.open` 暴露
`observeSdkAccess: true`，通过原有 Worker 通信传递。普通 advance、Worker
原始帧和摘要均保留诊断；恢复、物理恢复及场景替换继续传递选择。
客户端验证精确字段集、版本、安全非负整数和 overflow 标记；请求的诊断
缺失或格式错误时，以 `NATIVE_LIFECYCLE_RESPONSE` 拒绝并释放连接。
关闭观察时不接受意外返回的计数。计数含义见
[绑定计数合同](ROUND-10-NATIVE-SDK-ACCESS-COUNTERS.md)。

## 验证与边界

- 新建 debug 宿主后运行 `node scripts/check-r10-native-sdk-access-wire.ts`：
  `artifacts/r10-native-sdk-access-wire-v1/run-SDOrhK/result.json`，27 组通过。
  三轮 × 直接/Worker × 正常/失败 × 关闭/开启诊断，共 24 个会话场景；
  512 对象、256 活跃，每个执行 Tick 精确 2048 次 readField、256 次
  writeField。失败批次提交 3 Tick，但计入第 4 个失败 Tick 的调用。
  普通与观察模式检查点一致；恢复后的下一 Tick 从 2048/256 重新累计；
  Worker 摘要也保留计数。另有实际 JSON-lines 重试/冲突场景，以及两项
  在真实进程解码回复后注入缺失/负数诊断的拒绝测试。
- Rust `cargo test --locked -p ai-game-script-host --lib native_session`：
  14 项通过、无忽略，覆盖相同请求共享原回执和失败后再调用不新增计数。
- Rust `cargo test --locked -p ai-game-script-host --bin native-runtime`：
  7 项通过、无忽略。场景替换用例对两种物理配置各执行 120 Tick，确认
  替换后的诊断选择生效，且拒绝的引擎所有组件写入每 Tick 计数一次；
  与关闭诊断的独立原生世界保持相同 Tick 状态。
- 预编译打开帧回归通过：`artifacts/r10-native-prepared-open-v1/run-aC7KSD/result.json`。
- 数据所有权回归通过：`artifacts/r10-native-advance-ownership-v1/run-yIgdsK/result.json`。
  旧测试对 close-winning restore 的成功预期与已冻结的
  `R10-NATIVE-RESTORE-CLOSE-v1.json` 冲突，现改为明确断言
  `NATIVE_LIFECYCLE_CLOSED`；资源释放及后续调用拒绝断言保留。
  现行恢复关闭检查同时通过：`artifacts/r10-native-restore-close-v1/run-VdrvBD/result.json`。
- 新通信检查与消费者的严格 TypeScript、定向 lint 通过；通信证据保留执行
  前后源码、宿主二进制、夹具哈希。

这次尚未把诊断接到 Studio 用户界面或 MCP 能力发现，所以描述符中的
计数状态仍保持 NOT_IMPLEMENTED。物理恢复的计数重置尚需端到端专门验证；
不能以场景替换检查替代它。没有 Release 时间/CPU、Player 或完整 AI 开发
验收；P59-02 仍 IN_PROGRESS，R10 仍 1/15。
