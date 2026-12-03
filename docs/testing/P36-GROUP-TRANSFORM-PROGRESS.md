# P36 多选变换增量

进度仍为 6/40；本记录不关闭 P36。

共享 `createModelTransformPreview` 接受稳定部件 ID 集合。去重并移除已有选中祖先的后代，防止父子重复变换。移动以活动根部件的父坐标轴构造公共世界位移，再转换到每个根的父坐标系；旋转和缩放采用各自局部轴/各自原点，界面明确说明，不宣称共同中心变换。参数引用保留为表达式；一次手势提交一个批次，仍走原有草稿验证和撤销链路。

## 证据

- `node scripts/check-p36-model-transform-preview.ts`：54 组单选/多选、父子、阵列、移动/旋转/缩放的预览矩阵逐顶点对比实际提交后的网格，误差小于 1e-9。不同父坐标系下公共世界位移一致；父子选择去重、未知/空选择拒绝、参数引用保留，一次 ModelDraft.undo 恢复完整原文。
- lint、typecheck、`check:studio-ui-contract` 通过。
- `check:p36:model-document-ui` 通过，日志 `artifacts/r6-p36-group-transform-ui-native-key.log`，证据 `artifacts/p36-model-document-ui-tMT7KQ/report.json`。960×640/150% 原生界面中，多选后分别微调移动、旋转、缩放，逐个读回 Inspector 确认所有选中根均改变，一次撤销逐个恢复。既有拖动/取消、选择、文档与 Composer 传输回归通过。
- 隔离源码 `a8a0d6161030cab7ac8529063230e410cd32defd` 的 `npm run check` 已退出 0；日志 `artifacts/r5-release-source-WkfaLR/full-check.log`，源码内容哈希 `99a89ed8b4284dce4774bd9a3018ebccf4602c2a7b965a676ebc4e21394d2063`。发布包 SHA-256 `fc417aed2ad03dc4952b00526965690e9cf33c2fe14443a77c80877225a16875`；解压运行、卸载及用户数据保留通过。该快照包含多选变换，但不包含之后的框选性能优化、轴向尺寸、键盘连选及原生性能探针。

初次原生测试使用错误的 Electron keyCode `ArrowRight`，页面收到空键名。改用 `Right` 后观察到真实 `ArrowRight` DOM 事件；没有放宽逐部件修改和单次撤销断言。读取不同部件的测试串行执行，并等待活动选择和模式正确，不并行争抢 UI。

## 未完成

公共中心旋转/缩放不是当前各自原点模式；大模型多选拖动帧延迟、框选延迟、多选完整键盘体验与失效选择清理仍需验证和完善。后续新增源码需自己的专项及全量证据，不能使用上述快照替代。
