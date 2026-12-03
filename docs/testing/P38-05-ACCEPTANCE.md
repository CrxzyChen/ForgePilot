# P38-05 — 人类命令与 MCP 结果对照验收

2026-09-08：P38-05 通过，本地 R6 产品进度 25/40。P38-06–10、P39/P40 与独立观察仍未验收；线上看板未发布本次增量。

## 要求与证据

- 配方创建、编辑、复制：源码和打包 stdio MCP 的实际落盘内容，与人类界面共用 Registry 的命令结果逐字节一致。提案不写源文件；未批准应用拒绝；批准后应用和精确撤销均有断言。
- 导入与资源：GLB、glTF、OBJ 均实际经过 MCP 的导入、编辑、复制、重导入、发布和绑定六类命令。验证共享实例、独立副本、Prefab、手工碰撞、五 Tick 行为及批准后的反向 ChangeSet 精确恢复。这些对照测试不声称执行了原生 GPU 或游戏包验证。
- 人类入口：真实 Electron 的桌子建模、资源视口和三格式外部模型导入旅程通过。桌子含 11 个部件，验证局部修改、撤销、保存、草稿保护与 150% 缩放；三格式使用带贴图的外部 Lantern 模型，不仅使用本软件导出的样本。
- 未知能力和不合法参数：未知 model.sculpt、内部句柄、缺失字段等明确拒绝，不静默成功；失败不更改作者源文件。

## 执行记录

`npm run check:p38:equivalence` 在串行进程 3716 中完成后进入完整回归，专项日志 `artifacts/r6-p38-equivalence-full.log`。完整证据索引 `artifacts/r6-p38-equivalence-specialist-evidence.md`，其中 UI 作者目录为 `artifacts/p36-model-document-ui-FsP3jv`、资源视口为 `artifacts/p36-model-document-ui-W2vtar`，三格式 UI 目录分别为 `teLeUM`、`aWByXZ`、`7sDd4p` 后缀的 p36-model-document-ui 目录。

首次完整回归 3716 exit 1，失败在打包启动检查。原错误遗漏 stdout，无法确定首次失败原因；保留原日志 `artifacts/r6-p38-equivalence-regression.log`。同一程序隔离复测 6932 exit 0，记录 `artifacts/p38-package-diagnostic-SVaUpH/result.json`。随后仅补齐打包失败的 stdout/stderr 诊断，没有改变启动断言或用重试掩盖失败。

固定源码重新执行 `npm run check`：4467 **exit 0**，`artifacts/r6-p38-equivalence-regression-v2.log`。格式、lint、类型、UI 与编辑器、29 项 Player 测试、原生 GPU、三游戏各 100 次确定性运行、Windows 打包和 ZIP 解压安装回归全部通过。

本次 ZIP SHA-256：`3a9fe602db8d5a1f3e0fc02c452548ae6e44a6ec8efe9cfd964e7c23390aede1`；500 文件，Codex 0.153.4。cleanGate 的项目会话、语义编辑、运行与独立 Player 均通过，便携卸载保留用户数据。

这是实现者自动化验收，不是独立人类观察、内置 Copilot 游戏创作或 P40 干净源码发布。建模对照代码在两次完整回归间未改动；本验收文档在冻结构建之后补记，不冒充已包含在上述包的源码快照中。
