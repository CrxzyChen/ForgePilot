# 统一开发权限

> Historical design, superseded by [Codex native permissions](codex-native-permissions.md). The old requirement to wait for a separate Studio approval does not describe the current implementation.

状态：用户确认方向；接线与交互验收尚未完成。属于 P39 连续开发的阻塞修复，不新增或替代 Round 06 验收项。

## 产品约定

用户只设置一份“开发权限”，不需要分别批准 Codex 执行和 Studio ChangeSet。
预设包含逐次确认、项目内自动和自定义；只读是明确禁止写入的选项。
同一份策略由各执行层分别检查，不把两个检查变成两次用户授权。
Goal 卡片只显示有效权限摘要及进入统一设置的按钮，不再单独发放开发授权。
默认没有时间期限。资源生成费用、外部访问、依赖安装、对外发布是策略内的独立维度，项目内自动不能隐式开放这些能力。

## 当前代码事实

- Composer 更多设置调用 `codex.setPermission`，目前仅有 read-only/on-request。
- Goal 卡片另调用 `codex.authorizeGoalChanges`，仅创建主进程内存中的 Goal 授权。
- `applyAgentSettings` 还会从旧 approvalPolicy 设置覆盖 Codex permission。
- Codex turn/start 与 thread/resume 分别组装审批及沙箱参数，需由同一策略投影，避免恢复时退回旧行为。
- 原 Agent/Goal 指令强制等待人工审批，与 host policy 已批准状态冲突；此次改为读取批准状态，尚需真实 Copilot 验证。
- 去掉 24 小时时限不等于完成上述统一；现有暂停/重启撤权机制也不应被包装成持久项目策略。

## 实施边界

1. 主进程拥有版本化、带稳定 policyId/revision 的项目权限记录；不从 Agent 可修改的项目控制文件授予权限。项目内只能声明所需能力，不能自授能力。
2. 统一设置 IPC 校验、保存、审计一次，随后投影到 Codex 执行约束、ChangeSet 授权和资源生成策略。失败时不能显示为已成功授权。
3. Codex 保留官方协议和沙箱；只读必须在实际执行参数中生效，不能仅用提示词约束。项目内自动不是 danger-full-access。
4. 每份提案及执行记录关联策略版本、项目和操作范围。已获批准且哈希一致时直接允许应用；范围外或策略不满足时说明具体原因。权限不足与预览冲突、测试失败、付费额度不足分别显示。
5. 预览、校验、原子写入、审计和精确撤销不变。撤权禁止后续操作，不删除已有成果，也不伪造历史人工批准。
6. 明确显示当前轮次使用的策略与下一轮设置。运行中收紧策略应阻止尚未开始的越界写入；扩大权限不能悄悄改变已经提交的请求。
7. 将旧 Codex 权限和 Goal 开发授权迁移到统一入口；不把旧临时授权静默扩大为持久项目授权。费用授权保持原有明确范围。

## 交付检查清单

- [ ] 单一策略模型、可信存储、查询与变更审计。
- [ ] Codex 新轮次、重试、恢复及 Goal 续跑的实际参数一致。
- [ ] ChangeSet 提案/批准/应用使用同一策略；删除旧 Goal 发放入口。
- [ ] 生成费用及外部访问等自定义维度接入；不展示未实现的开关。
- [ ] 暂停/继续、重启、切换项目、撤权、并发与旧设置迁移测试。
- [ ] 真实 Electron 单入口、权限摘要、失败反馈、键盘及最小窗口检查。
- [ ] 内置 Copilot 从提案到应用连续执行，范围内不重复询问，范围外正确拦截。
- [ ] 相关门禁和完整 npm run check 通过；更新安装包后再记录真实 P39 证据。

测试夹具通过不能代替最后一项真实 Copilot 旅程，也不能作为 P40 独立验收。

## 接线前修复证据（2026-09-08）

已将 turn/start 和 Goal thread/resume 的审批/沙箱选择集中到
`studio/electron/development-execution-policy.ts`。此前 read-only 选择仍可能
在 Agent/Goal 中发送 workspaceWrite；现已改为实际 readOnly，缺少项目根目录也不发放空路径写权限。
这是统一策略投影的基础修复，不代表单入口或项目内自动模式已经交付。

已执行通过：

- `node scripts/check-p38-copilot-input-turn.ts`：实际 manager 请求中 Ask/Plan/Agent/Goal 四模式只读约束，以及 Agent/Goal 不重复询问已批准 ChangeSet。
- `node scripts/check-p38-idle-goal-resume.ts`：14 个恢复场景，包含只读恢复的 sandbox/approvalPolicy 参数断言。
- `node scripts/check-goal-change-authorization.ts`：执行策略组合、无项目降级、授权范围及真实 ChangeSet 事务。

这些检查使用隔离夹具，没有更改用户实际项目权限，也没有启动实际账号游戏开发。
旧完整回归在这些源码修订前开始，其候选包不能代替本修订的完整回归。
该回归最终在打包源码一致性门禁失败（构建期间源码变化，退出码 1）；未交付该候选。
类型检查已通过。固定修订的完整 `npm run check` 已结束，退出码 0；日志为
`artifacts/r6-development-policy-full.log`。

候选包 `artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-development-policy-win-x64.zip`，
536 个文件，SHA-256 `755b614f343db397576ad39aae339b6b188896c92c26e50027e1c7a0220f1b52`，
已用 Get-FileHash 独立核对。内置 Codex 0.153.4、语义编辑、沙箱运行、独立 Player、
ZIP 解压安装、portable uninstall、用户数据保留均通过。
这是固定工作区修订的回归候选，不是 P40 干净源码交付；也未替换用户正在运行的 Studio。

后续接线还须覆盖 `#ensureProjectThread`、`#newConversationSettings` 与项目启动时的
`applyAgentSettings` 顺序：目前普通恢复/新会话可能落到客户端默认权限，不能只修 Goal 恢复。
设置页 approvalPolicy、Composer setPermission、Goal authorizeGoalChanges 三处须统一，不能仅改显示文案。

## 项目权限存储与启动接线（进行中）

新增 `studio/settings/development-policy-service.ts`：按真实项目路径隔离，记录稳定 policyId、
递增 revision 和同事务审计；主进程用户配置保存，不设固定期限。写入使用独占锁及原子替换，
拒绝过期版本覆盖、损坏记录及项目目录内的权限存储。
已有 Composer 权限选择开始写入当前项目记录，切换权限会撤销旧临时 Goal 授权。
项目记录存在时，旧全局 approvalPolicy 不再覆盖其值。

主进程在 Codex 启动前提供项目执行权限；普通会话恢复及新建会话均显式投影审批和沙箱参数，
不再依赖客户端默认值。请求夹具验证了重连及新会话的实际只读参数，14 个 Goal 恢复场景仍通过。

`node scripts/check-development-policy-store.ts` 已通过，证据目录
`artifacts/development-policy-yyieRZ`；已加入 P17 门禁。类型检查通过。
项目内自动模式的 ChangeSet 接线、统一 UI、费用等自定义维度尚未完成；
存储层支持该模式不等于产品已经可用。用户实际配置未由外层 Agent 改动。

## 项目策略 ChangeSet 接线（进行中）

ChangeSet 服务现支持 `project-policy` 批准身份，包含 policyId/revision 对应的 grantId
以及精确 proposalHash。批准、应用和审计复用原事务；应用时重新查询当前策略。
撤权后重新授权也不能复活旧 revision 的批准，普通独立 MCP 没有主进程权限回调不能应用它。
旧人工及 `goal-policy` 记录保持兼容，不伪造旧历史。

主进程 change.authorize 已接入项目策略分支；仅当前项目匹配、可写开发轮次或活动 Goal
可进入该分支，Ask/Plan 运行时不自动授权。Completion Run 与 Schema 增加 project-policy
状态，MCP 说明同步指向策略批准结果。

实事务测试已通过：`artifacts/goal-authorization-vcye6w`，覆盖人工兼容、重启、
哈希错误、缺少主进程权限、撤权与重新授权的旧版本拒绝。
P17 重跑日志 `artifacts/r6-project-policy-transactions.log`。
当前仍未提供统一 UI 来选择 project-auto，完整新界面和实际 Copilot 旅程待执行，不能据此验收 P39。

## 统一入口接线与界面回归（2026-09-08）

以上为分步实施历史。当前源码已提供一个正式权限表单：设置 → Agent → 开发权限。
Composer 更多设置及 Goal 卡片的权限按钮均跳转到该表单；Goal 不再独立授权，
旧 Goal 授权 IPC 明确拒绝新授权并引导统一入口。
预设为只读、逐次确认、项目内自动；费用、发布及外部访问等自定义维度尚未统一，未展示虚假开关。

表单通过同一 IPC 提交项目根路径、模式及预期 revision。运行中的 turn/Goal 要先停止后再修改，
避免已提交请求和新策略混用；这是当前明确限制。保存后更新 Codex 状态及项目策略。
切换到自动模式时重新检查当前会话 Completion Run 中已有的待审提案；冲突和越界提案保留审核，
不会直接应用。项目策略可在 Goal 受阻时保存，不再要求先恢复 Goal 才能授权。

界面先尝试在 Copilot 内展开表单，真实回归发现挤压进度卡片，已改为中央设置表单。
`npm run check:studio-ui-contract`、类型检查及最终 `npm run check:p15:quality` 已通过。
最终 UI 日志 `artifacts/r6-unified-permission-ui-central.log`；截图及计算样式证据
`artifacts/p32-plan-status-ui-kz4g5X/goal-authorization.png`。已实际查看截图。
断言覆盖单一表单、策略摘要、三个操作按钮可见、权限入口跳转、字号/边界、最小窗口和 150% 比例。
前两次失败日志保留，不计通过。

完整固定源码 `npm run check` 已通过（进程退出码 0），日志为
`artifacts/r6-unified-permission-full.log`。包括真实 Electron、打包、解压安装、
portable uninstall 与用户数据保留验证。候选包为
`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-unified-permission-win-x64.zip`，
SHA256：`6afccefbf53ad5d4743e9feaa9782d2767c94694df5fb9d984a086d32ca918f3`。
这是当前工作区回归候选，不是 P40 干净源码交付，不据此勾选 P39/P40。
尚未替换用户正在运行的 Studio；真实 IPC 保存到实际项目、内置 Copilot 连续执行及自定义费用设置仍待验证/完成。
