# Goal 范围开发授权

> Historical design, superseded by [Codex native permissions](codex-native-permissions.md). The old requirement to wait for a separate Studio approval does not describe the current implementation.

状态：首版实现及完整回归通过；真实 Copilot 连续开发验收待执行，不增加 Round 06 验收计数。

后续产品方向已改为[统一开发权限](UNIFIED-DEVELOPMENT-PERMISSIONS.md)。本文描述过渡实现，不作为保留两个授权入口的最终设计依据。

## 产品行为

默认仍为逐次审核。用户可在 Composer 上方 Goal 卡片展开详情，授权当前
Goal 的项目内开发。折叠摘要显示授权模式，折叠时仍可撤销授权。
这不是 Codex 全访问模式，也不是付费、上传或对外发布授权。

本次落地 Goal 范围授权；持久的“项目内自动”模式不在本次实现中，不能
在设置里展示成已经可用。Codex 命令审批设置保持独立，不改官方内核。

## 权威与范围

- 授权只通过受信任 renderer IPC 发放，存在主进程内存中；项目文件、
  MCP 参数和 Agent 指令不能创建、恢复或延长授权。
- 绑定项目根目录、会话、Goal 创建标识，不设时间期限。
- 暂停、结束、切换上下文、撤销、关闭或重启 Studio 后失效，不能自动复活。
- 允许清单覆盖模型创建/编辑/发布/绑定、场景操作、项目游戏源文件创建/
  修改、输入/碰撞定义和能力启用；同时检查最终文件差异路径。
- 项目指令、供应商/凭据/安全设置、依赖、项目外写入、可执行工具和文件
  删除不获自动批准。通用文件命令不能直接修改项目 manifest。
- 普通编辑只限约定游戏内容目录；越界提案保留 awaitingApproval。

## 事务链

1. MCP 生成语义提案；共享 ChangeSet 服务生成真实预览与文件哈希。
2. 记录原始 Completion Run 归属；主进程检查当前 Goal、所属 Run、授权范围。
3. 策略批准重新物化预览、检查工作区基线和预览一致性。
4. 批准记录附 `goal-policy`、grantId、proposalHash，纳入批准内容哈希。
5. Copilot 读取预览，调用 change.apply；主进程重新检查活跃授权。
6. 使用原有原子文件事务、审计、应用后哈希检查和可回滚记录。
7. 功能测试仍由 Copilot 调用现有测试工具；获批或已应用不等于测试通过。

人工批准和策略批准有不同审计身份。人工批准不被撤销 Goal 授权误伤。
独立 MCP 进程没有主进程活跃授权，不能应用策略批准的提案。
change.read/list 保持只读；撤销后的旧策略批准不能继续应用，需要重新提案
并获批。已经应用的内容不会因撤销授权而自动删除。

## 检查清单

- [x] 授权范围、撤销、跨项目/会话/Goal、重启失效检查。
- [x] 移除固定 24 小时期限后的时间推进、事务和真实 Electron UI 检查。
- [x] 本次修改的完整回归与候选包最终结果（development-policy 固定修订）。
- [x] 真实 ChangeSet 策略批准、哈希绑定、应用、撤销和人工批准兼容测试。
- [x] 审计区分人工与策略批准，不伪造人工身份。
- [x] 新测试接入 P17 authoring 门禁。
- [x] 真实 Electron 授权摘要、按钮字号及边界检查通过（960px、150%）。
- [x] 完整 npm run check 通过（独立 goal-authorization 候选包，退出码 0）。
- [ ] 主进程 IPC → MCP → 自动获批 → 应用的端到端交互验收。
- [ ] 使用新版 Studio 验证内置 Copilot 连续完成游戏开发。

单元/事务证据：`artifacts/goal-authorization-SdGQvs`。
UI 证据：`artifacts/p32-plan-status-ui-U8nV3a/goal-authorization.png`，同时保留计算样式与场景断言。
P32 progress / recovery / scoped generation authorization 检查均已通过。
完整通过日志：`artifacts/r6-goal-authorization-isolated-full.log`。
沙箱内首次完整回归在 Electron GPU 子进程初始化失败，未计为界面通过；
正常 Windows 用户环境重跑通过，未降低断言或禁用安全策略。默认打包路径
因正在运行的 Studio 被保护性拒绝覆盖，因此改用独立候选目录；旧窗口未关闭。

候选包：`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-goal-authorization-win-x64.zip`。
SHA-256：`eec79a91072fe9b8dd45670a730246d0f115794b4885d627ec1f901b233a0702`。
536 个文件；内置官方 Codex 0.153.4；解压运行、portable uninstall、用户数据保留检查通过。
这是当前工作区回归候选包，不冒充 P40 干净源码正式交付。

使用新版 Studio 打开项目后，展开 Goal 卡片，点击“授权此 Goal 项目内开发”。
显式授权时也会重新检查当前 Goal 已有的待审提案；冲突或范围外提案仍保留人工审核。
当前正在运行的旧 Studio 没有热更新，也没有替用户发放实际游戏 Goal 的新授权。

## 2026-09-08 无固定期限修订

时间推进测试覆盖 1、2、365、3650 天，授权不因时间失效；撤权、范围和上下文保护仍有效。
事务证据 `artifacts/goal-authorization-ayCZUq`，P17 单独回归日志
`artifacts/r6-goal-no-expiry-authoring.log`。正常用户环境完整回归日志
`artifacts/r6-goal-no-expiry-user-full.log` 已通过 P15/P17，末段打包尚未确认结束。
该历史运行最终因构建期间源码变动失败；后续固定修订的
`artifacts/r6-development-policy-full.log` 完整通过（退出码 0），候选哈希与安装验证见统一权限文档。
沙箱内 GPU 初始化失败记录保留，不计通过。

另修正 Agent/Goal 请求指令：已获 host policy 批准的 ChangeSet 不再要求重复人工审批，
awaitingApproval 仍必须等待。`node scripts/check-p38-copilot-input-turn.ts`
覆盖实际 manager 发出的 Plan/Agent/Goal 请求并通过；这是协议夹具，不是实际账号连续开发验收。
