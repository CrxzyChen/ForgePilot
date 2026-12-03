# P36 参数和材质引用管理增量

日期：2026-09-07。开发 Agent 的自动化验证，不是独立验收。

- 单次遍历建立按稳定部件/参数 ID 分组的引用来源；Inspector 显示引用数量及来源提示。
- 删除被引用参数须明确执行“保留当前值并删除参数”，将该参数的引用替换为当前求值，保留其他参数关联；几何结果不变。
- 被引用材质要求选择其他已有材质后才能删除；未引用材质可直接删除，最后一个材质槽不能删除。
- 所有修改生成原有共享语义命令批次，仍经过草稿 worker 校验和单次撤销；超出 256 命令预算时整批拒绝，不拆成部分成功事务。没有新增文件写入或授权旁路。
- 复用 maintain-studio-ui 的现有按钮、字段、禁用和错误状态，没有修改全局 tokens。

## 已执行

- `npm run check:p36:model-references` 通过：重复引用去重、几何完全保持、无关参数引用保持、显式材质替换、精确一次撤销、未引用对象删除及超预算整批拒绝。
- `npm run lint`、`npm run typecheck`、`npm run check:studio-ui-contract` 通过实现代码。
- `npm run check:p36:model-document-ui` 通过，报告 `artifacts/p36-model-document-ui-oe7I5e/report.json`、日志 `artifacts/r6-p36-reference-axis-ui.log`。真实 Inspector 中删除参数、选择替代材质、删除和撤销，恢复保存基线；同时通过移动、窗口关闭、重载和冲突回归。
- 已查看 960×640、150% 缩放截图 `model-gizmo-drag.png`。评分：层级 2、表面 2、文字 1、状态 2、完成度 1，共 8/10。参数命名体验和颜色/轮廓高级字段仍需改善。

本增量不在快照 `adea9a8a3aa2d286e8de98db542794f92e4ce99e` 内；不能用该快照的完整回归代替当前增量的完整回归。P36/R6 未关闭；模型选择到 Copilot 的结构化上下文、框选/多选、完整性能和资源闭环仍待推进。
