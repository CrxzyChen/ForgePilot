# P38-08 — 模型、推理档位与附件兼容验收

2026-09-08：P38-08 通过，本地 R6 **28/40**。P38-09–10、P39/P40 保持未验收；不宣称真实跨模型账号矩阵或整轮交付完成。

## 要求与证据

- 同步选择函数与实际管理器使用同一模型/档位校验：保留仍支持的档位，否则使用经支持列表验证的默认值；空支持列表发送 `effort: null`，不继承 medium；错误默认值、未知但合法档位、模型移除与无效档位均有负例。见 `check-p38-copilot-model-selection.ts`、`check-p38-copilot-input-turn.ts`。
- 实际管理器的请求拦截验证 high 模型切换到 low 模型后的合法参数、延迟提交时快照不混用。见 `check-p32-progress-sync.ts`。真实 Electron 生产控件验证 high → low 联动、当前轮次说明保持、键盘焦点、长名称和 100%/150% 布局。空支持列表的控件禁用和“无可调档位”由生产组件明确实现；没有将该分支说成独立真人验证。
- 管理器按 inputModalities 拒绝不兼容图片，拒绝发生于 Goal 写入及 turn/start 前；旧版本缺省能力按绑定协议兼容，显式空列表不当作缺省。图片字节快照、大小/路径/junction 边界及重试隔离通过。
- 真实 Workbench/preload/IPC 验证发送失败保留输入和当前文档附件、展示可操作错误、重试输入一致、成功后清空输入。该 UI 错误使用模拟响应，图片能力由管理器测试覆盖；没有向供应商发送测试截图，也不冒充真实图片响应。详见 [过程和边界](P38-08-DRAFT-RECOVERY-PROGRESS.md)。

## 当前源码回归

P38 统一专项通过：`artifacts/r6-p38-draft-unified.log`，Electron 证据 `artifacts/p32-plan-status-ui-H6ObNC`。其后的首次完整回归因测试文件格式退出 1，修正格式后输入专项和全仓格式检查通过。

最终 `npm run check`：进程 **71437，exit 0**；日志 `artifacts/r6-p38-draft-full-v2.log`，完整界面证据 `artifacts/p32-plan-status-ui-qpf8Ca`。覆盖 P14–P21、Player 29 项测试、原生 GPU 像素检查，Pong/3D 房间/Tank 各 100 次确定性运行，以及 Windows 包实际解压安装、卸载与用户数据保留。

回归 ZIP SHA-256：`59dac53d7c2b5d412d87c534dc092219a7e8eec5d706e87ad3a1ae5001af9b46`，518 文件，内置 Codex 0.153.4。这是 dirty 工作区回归包，不是 P40 干净发布。本文及验收计数在构建结束后补记，不冒充包含在该包的源码快照内。

本项沿用既有 Midnight Workshop 界面契约，没有新增视觉样式。真实会话切换/恢复/Goal 综合验收继续归 P38-09–10；不以本地模拟或此前单次 Astra / medium 成功替代。
