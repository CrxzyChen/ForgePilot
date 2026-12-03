# P36 模型编辑器阶段验收

状态：P36-01～05 通过；不是 Round 06 最终交付或独立观察验收。

- 文档创建、保存、关闭与恢复：[P36-01](P36-01-DOCUMENT-ACCEPTANCE.md)。
- 网格视口、变换、树、Inspector 和异常恢复：[P36-02～04](P36-02-04-EDITOR-ACCEPTANCE.md)。
- 主题、键盘、缩放、原生交互性能、资源释放及最终全量回归：[P36-05](P36-05-ACCEPTANCE.md)。

最终固定专项源码为 `f58b43ce6bfe40e4145c53a466ccb144f8144124`。
`npm run check:p36:model-editor` 通过，证据在
`artifacts/r5-release-source-UGicFZ/p36-editor.log`。
修正文档格式后 `npm run check` 退出 0，证据在
`artifacts/r6-p36-final-full-check.log`；产品源码逐文件与该快照一致。
不同回归与包的对应关系、哈希和测量范围以 P36-05 记录为准。

P37 资源化、导入、任意网格运行时，P38 完整 Copilot 工具和模型控制，
P39 实际游戏制作以及 P40 独立观察/最终发行尚未验收。
