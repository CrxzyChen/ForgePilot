# P36-01 文档生命周期验收

范围：新建/打开模型、文档标签、保存和关闭保护。本项通过，不代表 P36 阶段或 Round 06 完成。

## 可执行证据

- `npm run check:p36:model-document-ui`：真实 Electron，960×640、150% 缩放。证据 `artifacts/p36-model-document-ui-vDWdNm/report.json`；日志 `artifacts/r6-p36-context-transport-ui.log`。隔离项目通过原生新建入口建立模型，通过项目树打开，模型/源码切换，切换标签后草稿仍在；通过界面保存后读取磁盘确认内容一致。
- 同一门禁验证拒绝关闭脏标签时保留文档，确认放弃后重开不恢复旧草稿；实际 `BrowserWindow.close()` 遇到未保存模型时默认返回 Studio，提示明确说明放弃会丢失修改。关闭文档会使旧异步请求失效，外部修改不会静默覆盖草稿。
- `npm run check`：退出码 0，日志 `artifacts/r6-p36-context-full-check.log`。涵盖既有文档编辑/标签与发布门禁；Studio 包 SHA-256：`55eca1e98d590f9f7620be25636ed28075348821eeb04bcd228eab9ea793c6aa`。该全量结果覆盖产品实现；后来新增的 Composer 传输测试代码另经 lint/typecheck/P36 Electron 门禁通过。

## 边界

保存指模型源文件落盘，不等于资源构建、场景引用更新或游戏发布。关闭前可以返回手动保存，或明确放弃；不宣称自动保存。框选/多选、完整性能验收、外部模型导入、内置 Copilot 实际制作及独立 A–F 观察仍未通过。本项不替代这些验收。
