# P36 部件树键盘多选

部件树接通 Shift 点击/上下键/Home/End 连选、Ctrl/Command+A 选择可见部件、Ctrl/Command+Space 增减当前部件。锚点保持在范围操作的起点，目标 ID 排在选择集合最后作为活动部件；使用稳定 ID，而非将行索引暴露给命令。与框选/Gizmo/Copilot 共用工作区选择集合，不写入配方。

`check:p36:selection-range` 通过：正向/反向范围、目标为活动项、追加去重、缺失锚点/目标及输入不变。React 检查指出闭包内 ref 无法安全分析后，锚点改用显式状态，没有关闭检查规则。

真实 Electron 的 Shift+Down、Ctrl+Space、Ctrl+A 断言已通过，原来的框选、Gizmo 和撤销场景也通过。日志 `artifacts/r6-p36-axis-keyboard-ui.log`，报告 `artifacts/p36-model-document-ui-56loUG/report.json` 的 `nativeKeyboardMultiSelection` 为 true。没有并发运行两个原生窗口测试。最新增量的全量回归尚待执行，P36 验收状态不变。
