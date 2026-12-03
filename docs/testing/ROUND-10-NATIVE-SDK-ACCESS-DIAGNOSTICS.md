# Studio/MCP 原生 SDK 访问诊断

冻结合同：[R10-NATIVE-SDK-ACCESS-DIAGNOSTICS-v1.json](R10-NATIVE-SDK-ACCESS-DIAGNOSTICS-v1.json)。

普通 Studio 原生会话现在显式开启宿主 SDK 访问观察。
`runtime.read_trace` 的 `sdkAccess` 使用 `native-sdk-access-diagnostics/1`：

- `NO_SESSION`：没有活动会话。
- `NOT_SAMPLED`：当前世界尚无已验证推进回执；不伪造零计数。
- `OBSERVED`：携带 `sample.session/revision/sequence/sampledTick/failedTick`
  以及 `sample.counters`。只保留最近一次回执的固定大小诊断；按世界累计，
  失败 Tick 也计数。换场景/恢复后的新会话不会显示旧世界样本。

MCP 完整和摘要视图保留相同诊断，工具描述说明计数语义。计数是 ABI 参数
转换后进入绑定的次数，包含拒绝调用，批次只计一次；不是元素数、成功写入
数或耗时。`qualification` 固定为 `NOT_EVALUATED`。读诊断不触发推进；
状态轮询仍通过原来的 Worker 本地观察，不增加原生进程请求。
当前交付是 Studio 命令/真实 MCP 读取能力，没有新增可视化面板。

能力成本描述采用冻结增量
[R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v2.json](R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v2.json)：
四种字段/批量访问的 `AVAILABLE` 指向
`runtime.read_trace.sdkAccess.sample.counters.*`，限定 Studio owner 且状态
为 OBSERVED。空间查询仍 `NOT_IMPLEMENTED`。所有 implementation 仍 partial；
安装测试配方未解析的注册入口仍 INCOMPLETE，不能把已知计数当作完整准入。

## 当前证据

- `artifacts/r10-live-runtime-bridge-v1/run-ypF54Y/result.json`：真实 stdio MCP
  → HTTP broker → Studio owner，共 13 组通过。包含人工/MCP 完整/摘要一致、
  精确批量调用数、返回值隔离、轮询原生传输计数不增加、失败 Tick 计数、
  重启归零、停止清空及场景替换后 NOT_SAMPLED → OBSERVED；原有身份认证、
  活动项目切换和断线不降级检查保留。首轮扩展测试停止会话后仍沿用旧 Tick
  断言，已调整测试顺序，未改变生产拒绝策略。
- `artifacts/r10-native-partial-capability-contracts-apmfJM/result.json`：
  四组能力描述人工/MCP 一致；真实计数映射、剩余计数缺口、引用独立性、
  缺计数的完整声明拒绝、legacy/无效选择隔离通过。
- `artifacts/r10-bundled-component-discovery-OIeSAb/result.json`：仓库外隔离
  打包 MCP/人工发现通过，实际计数名称保留。最小发现夹具不运行缺失的
  Worker，构建提示不被解释成已安装 Studio/Player 验收。
- `artifacts/r10-native-studio-control-dg42Xo/result.json`：启动、输入、暂停、
  单步、推进、继续、重启、停止、定时器、并发和慢脚本取消回归通过。
  其 9 个显式源哈希范围有限，不宣称完整传递依赖覆盖。
- `artifacts/r10-native-studio-input-audit-v2/run-2pAfEV/result.json`：普通和
  存档推进的输入终态审计回归通过。定向严格 TypeScript 与 lint 通过。

没有测量开启诊断后的 Release CPU/时间开销，没有渲染面板、物理 OS 输入
延迟或完整 AI 自主开发验收。后续仍需当前修订的代表负载计量与性能资格，
以及缺失 SDK 计数、安装测试配方和其他 R10 工作包。P59-02/P59-04 保持
IN_PROGRESS，R10 仍 1/15。
