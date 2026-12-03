# P36 模型草稿历史恢复

日期：2026-09-07。开发 Agent 自动化证据，不是独立人类验收。

模型编辑 worker 取消、超时或异常退出后，客户端保留最后成功结果的内存历史快照。新 worker 恢复时核对当前源文本，验证快照历史中的模型，再允许撤销/重做。快照不写入项目，不替代文件事务；关闭文档会删除快照并取消该文档未完成的修改。

补齐迟到 worker 错误隔离、恢复数据防御性复制、16 文档限制和客户端快照总量 128 MiB 上限；超限拒绝新结果并保留此前状态。快照恢复的几何校验仍在 worker 中运行，极端历史恢复性能尚未完成专项验收。

## 已通过

- `npm run check:p36:model-history-recovery`：精确字节撤销/重做、非法/超长历史拒绝、取消后恢复、旧 worker 错误隔离、关闭取消与历史丢弃、反复重启不能绕过文档数限制。worker 调度竞态使用明确夹具，不冒充系统实际超时测量。
- `npm run check:p36:model-draft`：既有草稿与共享语义命令回归。
- `npm run check:p36:model-document-ui`：真实 Electron 已有修改历史，测试在传输边界暂挂下一次编辑，然后点击真实取消按钮；新 worker 完成撤销/重做，磁盘文件不变。报告 `artifacts/p36-model-document-ui-tIHXNI/report.json`，日志 `artifacts/r6-p36-history-recovery-ui.log`。
- `npm run check` 完整通过，包含主题、真实 UI、运行时、GPU、ZIP 解压安装与卸载。日志 `artifacts/r6-p36-history-recovery-full-check.log`。回归 ZIP SHA-256：`bf571cdab9bfbcf19ac981fa0435278631735268124ece82a97e508fa00f1cc4`。

本证据对应保存竞态修复之前的历史恢复增量；后续源码改动需另行验证。工作区仍有既存修改，不是干净发布候选。

R6 保持 5/40，P36 不提前勾选。Gizmo、易用参数控件、异步保存/重载保护、Copilot 上下文和完整性能门禁仍未完成。恢复历史不等于恢复被取消的未完成操作。
