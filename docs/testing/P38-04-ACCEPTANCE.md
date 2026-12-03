# P38-04 — Goal/Plan 建模编排验收

2026-09-08：P38-04 通过，R6 本地计数 24/40。P38-05–10、P39/P40、A–F 独立观察仍未验收；线上看板未发布本次增量。

## 要求与证据

- Goal/Plan 归属：真实 stdio MCP 提案竞争复现并修复完成时查询新 Goal 的问题。调用入口捕获原 Goal/Plan；重排步骤、替换 Goal、延迟结果均不挪用证据。源码与打包 MCP 均验证模型任务绑定和线程隔离。
- 停止与恢复：停止中拒绝新提案、运行、测试、构建和发布；查询与停止仍可用。真实隔离子进程取消等待 worker 退出，保留无关任务；进程退出恢复为 interrupted，可明确重试。恢复不把原任务转挂到其他 Goal。
- 幂等：相同构建 key 复用原 job 和步骤归属，跨 Goal 复用拒绝；缓存损坏、源变更、恢复及并发持久化有负例。此条不承诺任意无幂等参数的工具自动去重。
- 权限：MCP 不提供自我审批或移除 Goal；未批准的 ChangeSet 无法应用。建模提交重新核验审批内容哈希，拒绝过期源、越界路径与竞争写入，精确回滚且保留外部修改。
- 审计：并发测试核验 60 条链接审计无丢失；建模回滚审计存在。CompletionRunService 保存 run/goal/project ID、时间、checkpoint 序号、事件和详情。

## 执行记录

- `check:p38:orchestration-core` 与 `check:p38:orchestration-bundled`：88891 exit 0，`artifacts/r6-p38-proposal-identity-core.log`。
- 提案与停止负例增量：95643 exit 0，`artifacts/p38-proposal-identity-wDpkVm`；见 [归属修复记录](P38-PROPOSAL-GOAL-IDENTITY.md)。
- `check:p38:observation-ownership`：exit 0，`artifacts/r6-p38-observation-ownership-final.log`。真实子进程取消与 owner 退出恢复，不调用供应商。
- 当前源码和打包版 `check-p35-model-authoring.ts`：均 exit 0，`artifacts/r6-p38-authoring-security-source.log`、`artifacts/r6-p38-authoring-security-bundled.log`；12 项负例、审批哈希、精确撤销和恢复通过。
- 修改后冻结源码的 `npm run check`：38627 **exit 0**，`artifacts/r6-p38-orchestration-full-frozen.log`。含格式、静态检查、Studio UI、脚本、编辑/运行、三游戏各 100 次确定性回归、Windows 打包和解压安装检查。
- 本轮回归 ZIP SHA256：`9288f2bce13e849fb34341e2140c4628ccbf18836032234ac922a6cc0aee61ca`；494 文件，内置 Codex 0.153.4，隔离启动、项目会话、语义编辑、沙箱运行与独立 Player 均通过。

这是编排验收，不是 P39 内置 Copilot 游戏交付或 P40 干净源码正式发布。没有将夹具调用冒充内置 Copilot 独立创作，没有代替负责人或独立观察者验收。
