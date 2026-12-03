# R9 五类命令权限与事务矩阵

2026-09-20 · P55-03。汇总证据：`artifacts/r9-p55-command-parity.json`。

一致性指相同用例使用同一校验、领域服务与事务保护；不要求人工操作和工具拥有相同权限。原生审批、候选选择、history undo/redo 继续是宿主操作，不因统一注册表而开放给 MCP。

| 命令族                  | 正式入口和允许的差异                                                                                                             | 已验证的关键行为                                                                                                                                                                      | 证据                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| history（2）            | 原生 IPC → workspace → history domain → transactions；MCP 不开放                                                                 | 非法参数不执行；双实例刷新游标；文本/二进制/增删/多文件冲突保留外部修改；撤销和重做崩溃恢复；MCP 拒绝 history.undo                                                                    | `r9-history-conflicts-KM95V5/result.json`、`r9-transaction-domain-aHg1Gl/result.json`、`r9-command-errors-rEvANs/result.json`，均位于 artifacts        |
| ChangeSet（5）          | UI 与 MCP 共享领域入口；UI 调用 approveAsync 后 apply；工具 apply 使用宿主注入能力和精确 proposalHash；MCP 列表/提案保留摘要投影 | 预览不写项目；未知权限字段拒绝；缺少工具能力拒绝；原生未审批拒绝；错误提案哈希拒绝；授权后提交；重放不增加事务；逆事务恢复；已有提案不重新关联 Goal                                   | `artifacts/r9-changeset-domain-ObGAeu/result.json`；Goal 竞争与中断恢复见汇总证据                                                                      |
| model jobs（5）         | UI 与 MCP 使用 modelJobCommands；MCP 捕获工具开始时的 Goal，人工操作不伪造 Goal                                                  | 归属注入拒绝；重试保留归属；跨 Goal 复用拒绝；并发绑定线程隔离；过期提交/恢复拒绝；错误码与模型诊断跨入口保留                                                                         | `artifacts/r9-p55-host-authority.json` 的真实 MCP 检查记录、`artifacts/r9-command-errors-rEvANs/result.json`                                           |
| animation queries（46） | UI/workspace、真实 worker、MCP 使用 animationQueries；预览产生操作，不直接提交                                                   | 字段诊断、路径拒绝、源/依赖哈希守卫；无效输入在计算前拒绝；查询/预览不写源；同步/后台结果一致；取消和迟到结果隔离；多文件提案和精确回滚                                               | `artifacts/p47-animation-mcp-wF6xrc/report.json`、`artifacts/p52-animation-query-wxm0Hf/result.json`、`artifacts/r9-command-errors-rEvANs/result.json` |
| asset jobs（14）        | 领域共享；安全 broker 只开放原有 12 条工具；原生运行/重试注入 human，工具注入 codex；凭据不来自公共参数                          | 无授权能力不分配任务；归属/凭据/批准者注入拒绝；两种宿主记录正确授权者；生成后仍 awaitingReview；禁止工具选择/批准候选；外部输出幂等且不请求供应商；业务层 mock 审批→审查→导入→逆事务 | `artifacts/r9-asset-domain-3qUPBu/result.json`、`artifacts/p43-generated-material-JPc6aZ/summary.json`                                                 |

## 传输边界

- `electron/command-handler.ts` 是正式 IPC 包装：先检查 renderer URL，再执行操作，保留原 microtask 边界。隔离 Electron 的真实可信/非可信页面测试证明拒绝发生在业务调用之前。
- `electron/asset-broker-http.ts` 是正式 HTTP 边界：临时令牌、方法、路径、当前活动项目、请求体大小检查均在分派前执行；项目关闭时拒绝。
- `commands/host-contexts.ts` 是正式上下文构造与 broker 分派：原生和工具授权者由宿主闭包选择，不能通过参数指定。拒绝宿主专属工具时不访问业务服务。
- `commands/command-result.ts` 保留领域错误码与完整诊断；IPC 和 MCP 包装格式不同，但领域错误内容相同。四类公共工具的 null/数组/字符串输入共 12 个真实 MCP 拒绝用例通过，避免转换成空对象后误接受。

## 验收边界

采用组合证据：真实 Electron/HTTP 传输适配器、正式宿主上下文与真实领域服务、真实 stdio MCP、事务及 Goal 回归。不是 72 条命令各一次鼠标点击，也不声称全 Studio 用户旅程或每种算法输入组合已穷尽。UI 视觉/状态拆分留在 P57；调度性能留在 P56；旧打包 P32 协议测试仍按已登记失败在 P58 收口，不由本项豁免。没有真实付费供应商、安装或用户 Studio 重启。
