# R9 施工结项审阅

2026-09-21 · 规范 1.3 · **30/30（100%），负责人已验收结项**。

固定范围为 P53–P58 六阶段、30 项。没有增加业务能力、完整物理引擎、通用插件系统或发布任务。负责人已明确确认 R9；后续业务施工与 Studio 增量由独立 Goal 承接。下述机器证据对应已归档验收版本，不表示后续新增代码也已执行同一完整门禁。

## 验证结果

当前完整报告：`artifacts/r9-check-hIc444/result.json`；命令 `node scripts/check-r9.mjs --verify`，退出码 0。Windows x64、Node v24.11.1，**85/85 个必需检查通过**，测试前后源码哈希一致。报告中的两个 NOT_RUN 是仅用于迁移前基线的检查，不是漏跑结项检查；两项当时缺失的验收登记是尚未登记的 P58-04 与等待负责人确认的 P58-05。

首轮报告 `artifacts/r9-check-UG6c1c/result.json` 保留 80/85 的真实结果。修复旧本地缓存夹具、过时 bundle、测试进程退出清理，以及旧 Goal 迟到活动可覆盖新 Goal 查询的缺陷后，完整重跑通过，没有删除失败项或放宽门槛。当前登记的范围内缺陷均已关闭；范围外历史格式检查记录仍保留，不声称全仓技术债清零。

| 验收面                                             | 当前证据                                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 五个一致性缺陷、事务冲突、补偿、恢复、资产 attempt | 完整报告中的 defects-fixed、history-conflicts、transaction-compensation、changeset-recovery、asset-attempts                                  |
| 五类 72 条命令、宿主权限、MCP、Goal 归属           | 完整报告及 `artifacts/r9-check-hIc444/command-parity.json`                                                                                   |
| 四切片状态、保存重开、项目切换、附件及订阅释放     | `artifacts/r9-check-hIc444/ui-lifecycle.json`，包括真实 Electron 与本地 AI 端口夹具                                                          |
| 四条慢链路、取消/切换/关闭、共享预算               | `artifacts/r9-electron-scheduling-TT2gCD/result.json`、`artifacts/r9-electron-lifecycle-tkyoDk/result.json`，以及完整报告内冻结调度/饱和门禁 |
| 新源码副本构建、生成一致性                         | `artifacts/r9-clean-workspace-iNsvjj/result.json`；用户 dist、Studio 与项目不作为构建或清理目标                                              |
| 格式、lint、类型和退役入口                         | `artifacts/r9-changed-quality-Pf10cW/result.json`、`artifacts/r9-cleanup-g8RaKl/result.json`、完整报告 types/dependency 检查                 |

真实 Electron 快查询 P95：runtime 88.0ms、ChangeSet 85.2ms、模型 87.1ms、动画 80.9ms，均低于冻结的 100ms 门槛。使用原定 200 部件模型、128 轨动画及 128×64KiB ChangeSet 夹具；不代表任意大场景性能保证。完整样本、最大值和取消耗时保存在上述报告中。

## 后续开发入口与改动预算

| 职责                         | 正式入口                                                                                   | 变更约束                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| DTO 和语义协议               | `studio/contracts/commands/`、`studio/contracts/runtime/`                                  | 只含契约和稳定语义 ID，不暴露后端句柄                      |
| 五类命令                     | `studio/commands/domains/`；`registry.ts`、`host-contexts.ts`                              | 领域拥有校验/语义，宿主注入权限，传输层不复制业务规则      |
| 事务、历史、提案、资产任务   | `studio/workspace/{transactions,history,changesets,asset-jobs}/index.ts`                   | 各自独占状态，复用锁、审批、审计和恢复                     |
| 调度和运行时                 | `studio/tasks/index.ts`、`studio/runtime/session/index.ts`、运行时适配器与模型/动画 worker | 统一预算与取消，固定 tick 和生命周期归会话，运算归计算组件 |
| 文档、Copilot、资产、设置 UI | `studio/electron/renderer/features/{documents,copilot,asset-jobs,settings}/index.ts`       | 切片持有草稿/订阅/请求，Workbench 组合入口                 |

三次演练都在隔离副本执行，演练能力未进入生产项目：

| 演练               | 实际预算                                               | 当前报告                                            |
| ------------------ | ------------------------------------------------------ | --------------------------------------------------- |
| 新增查询命令       | 1 个领域、1 个注册点、3 个文件；0 UI/MCP 桥修改        | `artifacts/r9-command-extension-5DhGAd/result.json` |
| 新增设置工具面板   | 1 个切片、1 个注册点、2 个文件；0 壳层/持久化/计算修改 | `artifacts/r9-panel-extension-spsBUQ/result.json`   |
| 同语义计算后端替换 | 1 个适配器、1 个文件；0 领域/UI/调度/持久化修改        | `artifacts/r9-backend-extension-ZmwIEg/result.json` |

扩展操作说明见 `docs/refactoring/ROUND-09-COMMAND-EXTENSION.md`、`ROUND-09-PANEL-EXTENSION.md`、`ROUND-09-COMPUTE-EXTENSION.md`。这些证据证明已演练的扩展可局部修改，不承诺新增跨领域业务或新物理语义完全无需改动契约。

## 清理与保留边界

11 个冻结退役文件已删除，名单由 `ROUND-09-DEPENDENCY-RULES.json` 和 cleanup 报告逐项核对。旧命令分派、旧同步执行/重复预算和四切片重复状态由对应边界、行为及扩展门禁覆盖。冻结基线和历史迁移测试中保留的旧路径已分类说明，不是运行时兼容入口。

资产任务移除旧 audio 能力别名、旧路由键、自动补字段/合成 attempt/候选迁移。当前本地任务存储为 2.0.0；旧版本明确拒绝并保留文件。audio 媒体类型、当前审批、审计、undo/redo、崩溃恢复、作者显式迁移与回滚仍是有效功能。没有转换或删除用户工程、资产或凭据。

生成的 animation-root JS 由精确产物一致性、语法、全部手写输入 lint 及语义回归共同检查；只对这一精确产物路径免除手写格式规则。生成的 TypeScript DTO 正常接受格式/lint，空输入采用 `Record<string, never>`。没有广泛忽略 generated 文件。

## 已知限制与回退

- 完整物理求解器、独立 PhysicsWorld 提取及后端身份/回放升级属于后续功能轮次；现状和影响表已明确。
- Workbench 四切片以外的功能、冻结范围以外的依赖循环和历史格式债不计本轮完成。
- AI/供应商相关门禁使用明确的本地端口或 HTTP 夹具；不声称真实账号重连、付费供应商效果或所有用户旅程均已穷尽。
- 未发布、安装或重启用户 Studio。回退按 `docs/refactoring/ROUND-09-ROLLBACK.md` 逐文件及匹配数据版本执行，禁止整仓覆盖用户工作。

## 负责人确认与结项

2026-09-21，负责人明确表示：“同意验收r9，同时建立新goal盯住游戏施工，逐步在实际案例里完善studio”。确认登记于 `docs/rounds/ROUND-09-ACCEPTANCE.json`，P58-05 完成，R9 固定 30/30 结项。既有实现证据、限制和回退说明不改写；后续游戏施工中发现的问题独立登记、验证和收口。
