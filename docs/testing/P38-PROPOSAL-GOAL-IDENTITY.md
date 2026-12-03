# P38-04 提案结果归属修复增量

2026-09-08，尚未验收 P38-04；本地进度仍为 23/40。

发现：通用 MCP linkCompletion 在结果返回时重新查询 Goal。即使 registry 调用同步执行，其他进程也可能在本次原生工作期间替换 Goal；提案、运行、测试或构建结果可能挂到替代者。

新增 `check-p38-proposal-goal-identity.ts` 通过真实 stdio MCP 和真实 ChangeSet 提案复现。在独立 Node 测试预加载器中，提案完成后、MCP 挂接前停止原 Goal 并同步替代 Goal。不是实际用户并发操作，也没有加入生产测试开关。初始测试使用旧时间戳导致替代 Goal 不被选为最新，调整测试时间后，原代码在“提案应归属原 Goal”断言处失败。

修复：会挂接结果的工具在 callTool 入口捕获 Goal/Plan 身份；完成后只使用捕获值。调用时无 Goal 的结果不会被后来的 Goal 接收。查询、停止和恢复入口没有被普遍套上新任务禁止规则。已有包验证单独捕获逻辑保留。

修复后实际 MCP 复现通过，证据 `artifacts/p38-proposal-identity-CLlu2i`。新提案只链接原 Goal/原 Plan，替代 Goal 无该链接；providerCalls=0。测试已纳入核心编排门禁。仍须完整核心／打包编排、负例以及全量回归；本记录不代表这些已通过。

后续 **88891 exit 0**：核心与打包编排门禁通过，日志 `artifacts/r6-p38-proposal-identity-core.log`。实际打包 MCP 保留原模型构建归属、重试幂等、恢复链接、绑定线程隔离及过期提交拒绝；Completion bridge 原有安全边界通过。

补充实际源 MCP 负例通过，证据 `artifacts/p38-proposal-identity-wDpkVm`：停止中拒绝提案、运行、测试、构建和打包，不产生额外提案；查询与 runtime.stop 仍可用；没有活动 Goal 的提案不挂到已停止 Goal。model.create 不是直接 MCP 工具，仍正确拒绝未知能力，模型创建通过 change.propose 使用语义命令。初版测试误将其当直接工具，失败保留，未扩大生产协议来迁就测试。

完整回归尚需针对此次引擎改动执行；旧 52759 的回归不覆盖该修复。后续冻结源码，避免候选包期间修改测试导致源码不一致。
