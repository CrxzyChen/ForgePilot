# P36 框选与多选增量

本增量不关闭 P36-02 或 Round 06；当前产品进度保持 6/40。

## 实现

- Ctrl/Command 点击部件或部件树增减选择；Ctrl/Command 拖动进行追加式穿透框选，包含被遮挡部件。
- 框选裁剪真实三角形，不用包围盒冒充可选表面；视口边界、近远裁剪、反向拖框、阵列实例对应的 authored partId 去重均有处理。
- 高亮、部件树、聚焦和 Copilot 共享语义 ID 集合。选择不修改配方、不产生撤销记录。Escape 清除；模型/视口变化会取消尚未提交的框选。
- 多选时 Inspector 编辑活动部件，界面明确提示；单对象 Gizmo 不显示，避免误认为它会批量变换。群组变换与多选批量编辑仍需继续实现。

## 已取得证据

- `npm run check:p36:box-selection`、`npm run check:p36:model-picking` 通过。
- lint、typecheck、Studio UI 合同通过。
- `npm run check:p36:model-document-ui` 通过，真实 960×640、150% 缩放，证据 `artifacts/p36-model-document-ui-VhpwvX/report.json`，日志 `artifacts/r6-p36-box-selection-ui-held-button.log`。验证重叠部件的树多选、原生 Ctrl 拖框、选择数量、提示框清除及撤销复制后恢复保存版本；既有模型编辑回归与 Composer 传输测试仍通过。
- 截图 `model-box-selection.png` 已检查：框选使用既有 cyan/soft tokens、无新增卡片；文字和面板保持既有密度。拖框提示框 pointer-events 为 none，150% 缩放后的边框在 0.6–1 CSS px 范围内。

首次测试错误已保留日志：边框断言未考虑设备像素取整；随后原生测试遗漏 leftbuttondown，导致鼠标释放事件未送达。修正输入后观察到完整 down/move/up/lost-capture 序列，未放宽选中数量断言。

## 尚未验收

群组 Gizmo/批量修改、长列表多选键盘体验、较大模型的框选延迟与全量性能门禁；本增量的完整 `npm run check` 尚未运行，不能用前一增量的全量成功代替。本轮仍需完整回归后才能关闭相应产品项。
