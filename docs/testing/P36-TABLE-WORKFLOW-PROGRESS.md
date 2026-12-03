# P36 桌子制作 UI 切片

新增 `studio/electron/model-table-verification.ts`，加入原生模型编辑器
门禁。执行者为实现 Agent 的自动化界面测试，不冒充独立人类观察者
或 Studio 内置 Copilot。

场景从“新建模型”开始，通过部件按钮和 Inspector 制作桌面、四条
桌腿、三个抽屉和三个把手，共 11 个部件。禁止直接写配方作为制作
捷径：workspace 接口仅用于保存后的只读核对。

断言包括各部件几何与位置、加宽桌面不改变抽屉及其他部件、只修改
第二个把手、单次撤销后保存文本逐字节恢复，并输出模型截图和源
SHA-256。资源发布、外部格式导入和独立观察仍由后续验收覆盖。

同时添加 `npm run check:p36:model-editor` 阶段入口，将共享草稿、
拾取、轴拖动、引用、上下文、框选/性能、尺寸、连选、历史、保存、
旋转、变换及真实 Electron 门禁串行运行，避免争抢窗口焦点。

状态：类型检查、lint 和 `npm run check:p36:model-editor` 已通过。
日志 `artifacts/r6-p36-complete-editor-gate.log`，报告
`artifacts/p36-model-document-ui-Gl5Xel/model-table-ui.json`；最终源哈希
`079a722247ba9cbd6aa3daf4c611f478b871e618a69ebb802a725e12c4b4bd4f`。
已查看 `model-table-ui.png`，确认实际网格、11 部件和 Inspector；截图
只是佐证，局部影响范围和逐字节撤销以读回源文件断言为准。

此前根工作区全量回归因运行期间新增测试和文档，在发布源码一致性
检查中退出 1，日志 `artifacts/r6-p36-axis-keyboard-full-check.log`。
不采用这份失败候选作为全量通过证据；需在固定源码快照重跑。
P36 不提前验收。
