# P38 模型控件账号请求隔离

2026-09-08：实现者专项验证；P38-06–10 未正式验收，产品计数保持 25/40。

## 缺陷

后台目录按账号代次隔离，但 CopilotModelControls 的 busy/error/firstOpen 状态未随账号、项目或会话切换重置。A 账号的刷新未结束时，B 的刷新按钮仍可能禁用；A 的迟到错误也可能出现在 B 的目录上。

新增真实 Electron 断言首先失败：`artifacts/r6-p38-controls-account-before.log`，新账号按钮仍 disabled。该测试是生产控件搭配模拟 IPC，不切换真实账号。

## 修复

控件使用 projectRoot、threadId、modelCatalog.epoch 作为子组件身份；切换时卸载旧控件，其异步响应受既有 mounted 检查约束。新控件独立持有 busy/error/首次读取状态。未改动主题、字体、布局、后端目录或模型选择协议。

初版尝试在 effect 中重置状态被 React 编译器 lint 拒绝，已改为身份隔离，没有关闭规则。增强夹具曾因 executeJavaScript 返回函数而无法克隆，改为返回 void；保留失败日志 `artifacts/r6-p38-controls-account-final.log`。

## 当前证据

- `artifacts/r6-p38-controls-account-final-v2.log` exit 0；截图目录 `artifacts/p38-model-controls-g7TNRL`。100%/150% 缩放、长模型名、下一轮选择不改变本轮提示、刷新错误、账号切换及旧请求不能清除新请求 busy 状态通过。
- 主 Agent 查看 150% 控件截图，文本换行与控件均在容器内；这是控件夹具，不能替代完整 Workbench 布局或独立观察评分。
- 修复后的 lint/typecheck exit 0；Studio UI 静态合同通过，未更改视觉 tokens。
- 完整 `check:p15:quality`（4637）exit 0，日志 `artifacts/r6-p38-controls-quality.log`，证据 `artifacts/p32-plan-status-ui-80nb9n`。主 Agent 查看完整 Workbench 的 model-controls.png；JSON 断言控件 9px/26px、弹层不改变布局高度、边界内、Escape 关闭与青色键盘焦点。未改全局视觉语言。此截图处于恢复通知与空报告夹具，不是实际建模工作成果。
- 新增 `check:p38:copilot-models` 统一串联目录、附件、进程管理器、真实控件、UI 合同和完整 P15；是本地实现者门禁，真实账号和 P39 独立创作不包含其中。本修复后的全量 `npm run check` 仍需通过，不能沿用修复之前的 4467 包作为新源码验收。

## 完整回归结果

固定源码串行进程 96461 **exit 0**：`check:p38:copilot-models` 和随后 `npm run check` 均通过，日志分别为 `artifacts/r6-p38-model-controls-unified.log` 与 `artifacts/r6-p38-model-controls-full.log`。统一门禁的完整 P15 证据目录为 `artifacts/p32-plan-status-ui-ae8fqD`。

本次 ZIP SHA-256：`bfdee7c5102eac357e786f1fb22a8308b5bd6ca74cacaea9adf0382a7efc25b5`，506 文件。内置 Codex 0.153.4 的隔离启动、项目会话、语义编辑、运行和独立 Player 通过；实际解压安装、便携卸载、用户数据保留与旧 Tank 排除通过。这是 dirty 工作区回归包，不是 P40 干净源码发布。

真实跨模型/档位/恢复矩阵脚本已准备但未执行：启动前自动审批服务因自身额度限制拒绝，没有创建测试进程，没有模型服务请求结果。记录在 `artifacts/r6-p38-live-selection-approval-status.md`。不能以该矩阵未运行推断模型服务不可用，也不能用上述本地模拟门禁冒充真实跨模型成功。产品计数暂保持 25/40，按每条验收要求分别评审。
