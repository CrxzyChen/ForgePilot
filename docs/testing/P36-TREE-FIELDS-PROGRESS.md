# P36 部件树与数值属性增量

日期：2026-09-07。开发 Agent 验证，不替代独立人类旅程。

## 交付变化

- 部件树提供单一 Tab 入口、上下/Home/End 导航、左右展开折叠及父子跳转，带层级、同级位置和展开状态的可访问性信息。
- 点击展开箭头或双击部件行可折叠；从视口选择子部件时，其祖先保持展开。折叠不修改模型源文件。
- 长方体/平面尺寸、半径、高度、挤出深度改为独立数值字段；位置和缩放共用参数来源选择。
- 可从选择框绑定既有参数，显示求值；切回数值保留当前求值并解除引用，撤销恢复引用。高级表达式仍通过既有 Schema 校验，不烘焙参数引用或新开写入旁路。
- 沿用 maintain-studio-ui / Midnight Workshop 的已有字段、选中行、焦点和紧凑双列布局，不修改全局 tokens。

## 验证

- 前一 Gizmo 增量的完整回归退出 0，见 `P36-GIZMO-PROGRESS.md`；该结果不冒充本次新增字段的完整回归。
- `npm run lint`、`npm run typecheck` 通过初版新增代码。
- `npm run check:studio-ui-contract` 通过最终布局。
- `npm run check:p36:model-document-ui` 通过最终代码。报告 `artifacts/p36-model-document-ui-qgAQuR/report.json`，日志 `artifacts/r6-p36-fields-ui.log`。
- 真实 Electron 在 960×640、150% 缩放验证：父子重排、树键盘焦点与折叠恢复；独立尺寸字段、参数绑定/解除/撤销、保存后源数据引用；原有三轴变换、取消、重载、冲突、保存、历史恢复仍通过。参数选择框 appearance 为 none、字号 10px、字段组不横向溢出。
- 已查看 `model-tree-keyboard.png` 与 `model-gizmo-drag.png`。整体评分：层级 2、表面 2、文字 1、状态 2、完成度 1，共 8/10；参数目前仍以稳定 ID 呈现，名称体验和复杂字段需继续完善。
- 冻结源码的完整 `npm run check` 已退出 0，日志 `artifacts/r6-p36-tree-fields-full-check.log`。发布包 SHA256：`5cfbf4687198cac32973802a5479e664d94a1313a73c351187164ebbe0939bce`；解压安装、便携卸载、用户数据保留均通过。这不是 R6 最终候选或独立验收。

## 剩余事项

材质颜色及轮廓点仍是高级 JSON，参数命名/删除引用处理、框选与多选、完整拖动性能门禁、语义上下文和资源化尚未完成。P36 不关闭；R6 保持 5/40，不把新增界面计为全流程交付。
