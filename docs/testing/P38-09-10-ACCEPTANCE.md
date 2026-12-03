# P38-09/10 — 轮次绑定、恢复与模型控制验收

2026-09-08：P38-09、P38-10 通过，R6 产品进度 30/40。
下一项 P39-01；这不是 R6 整体交付或独立人类观察通过。

## 合同与覆盖

沿用负责人批准的原版 Codex 边界：active Goal 及其仍在运行的轮次锁定
模型/强度选择；显式停止、等待空闲后才可选择并继续。运行中无缝切换延期。

- 轮次快照、Ask/Plan/Agent 参数、重试和无可调档位：
  `scripts/check-p38-copilot-input-turn.ts`、`scripts/check-p32-progress-sync.ts`。
  断言实际管理器请求，不只检查菜单；权限策略保持原有模式边界。
- 历史恢复、项目/会话偏好和账号隔离：统一目录门禁中的
  `check-p38-copilot-thread-configuration.ts`、`check-p38-copilot-thread-preferences.ts`、
  `check-p38-copilot-resume-isolation.ts`、`check-p38-account-catalog-swap.ts`。
- Goal 继续前重连：`scripts/check-p38-idle-goal-resume.ts` 共 13 场景，
  覆盖失败、重试、忙碌会话、其他 active Goal、账号/配置/会话变化和取消。
  管理器夹具保留原目标、1000 预算、123 已用 tokens 和 42 秒；无 paused warm-up turn。
- 原版 0.153.4 独立本地实验：
  `artifacts/p38-offline-resume-xzhGJ9/evidence.json` 确认重连恢复新配置；
  `artifacts/p38-local-goal-pause-mKZ2YT/evidence.json` 的自动请求均为 B/low，
  三次完成响应累计 45 tokens，第四次故意不完整以结束夹具。
  此实验使用本地合成响应且初始用量为零，不冒充生产账号 Goal 测试。
- 真实 Electron：`artifacts/p38-model-controls-XO3l3K` 覆盖 100%/150%、
  长名称、键盘、刷新/错误和 Goal 锁定；完整 Workbench 的
  `artifacts/p32-plan-status-ui-s0WWbb/goal-resume.json` 验证重连不丢忙碌状态、
  防重复提交、可见错误及旧 Goal 响应隔离。响应采用夹具，不是独立真人观察。

## 真实账号矩阵

用户授权重新提交后，session 41777 exit 0；证据：
`artifacts/p38-live-selection-2NG54f/evidence.json`。
Studio 实际管理器与官方 Codex 0.153.4 完成同一会话中的四次纯文本请求：
Astra/medium → Sol/low → Astra/low → 重开同一会话 → Astra/medium。
目录含九项；第一轮进行中更改下一轮选择不改变已发送快照。
重开后服务端 `thread/resume` 确认 OpenAI Astra/low，最后显式恢复 medium。

每轮证据记录请求参数和完成响应；`turn/start` 不返回有效模型确认字段，
因此保留 `NOT_RETURNED_BY_TURN_START`，不通过回复内容猜测实际模型。
未发送附件或游戏源文件，未把本次管理器测试称为真实 Electron 操作或 P39 创作。

## 回归与交付边界

统一专项 `artifacts/r6-p38-idle-resume-final-unified-retry.log` 通过。
随后全量 `npm run check` session 5164 exit 0，日志：
`artifacts/r6-p38-idle-resume-final-full-retry.log`。
Player 29 测试、GPU 像素、Pong/3D/Tank 各 100 次确定性运行、ZIP 解压安装、
便携卸载与用户数据保留均通过。历史失败与中断日志保留，不计通过。

524 文件的回归 ZIP SHA-256：
`8a4b866b492c391d5d98db69a975e77379d76b0d726abf7a3da5e500f0c13542`。
这是 dirty 工作区回归包，不是 P40 干净源码候选。
本文及看板计数在验证后更新，不声称包含在该包源码快照内。
P39 游戏闭环、P40 发布及独立 A–F 观察仍未完成。
