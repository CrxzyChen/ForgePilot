# P38-02 — 项目建模知识初始化验收

2026-09-08：通过 P38-02，R6 产品验收计数更新为 22/40。P38-03–10、P39/P40 和 A–F 独立观察仍未验收。

## 要求与证据

- 新建项目：生产 composeProject 分别使用源码模板和迁移目录模板创建 empty、empty-2d、empty-3d 六种组合；检查 AGENTS 名称、语义命名空间、完整 Skill 链接、无残留变量、MCP 配置和能力声明。证据 `artifacts/p38-project-knowledge-Av6mI8/evidence.json`。
- 3D 知识：静态建模、导入模型、可编辑风格指南、共享资源 Skills 均初始化；发现、预览、审批、观察、构建、发布、绑定和精确撤销路径可发现。不将 Studio 风格强加给游戏，不向 2D/空白项目误加 3D 专属说明。
- 项目隔离：修改项目风格指南不改变源模板；旧项目知识升级保留用户 AGENTS/Skills，冲突报告、过期拒绝、审批、原子应用、精确撤销与无变更处理通过实际 MCP/共享事务门禁。
- 实际使用：P38-01 的内置 Astra / medium 从正常 empty-3d 模板读取项目规则与工具契约，按未预制的候车亭需求创建、观察、局部修改并发布资源；详见 P38-LIVE-ENGINE-DISCOVERY.md、P38-LIVE-MODEL-PUBLICATION.md。不把模板文件存在冒充真实 Copilot 工作。

## 本次回归

`artifacts/r6-p38-context-final-gates.log`，进程 **52759 exit 0**：P38 knowledge/context、P15 quality、完整 `npm run check` 全部通过。包含 29 项 Player 测试、三类游戏各 100 次确定性运行、原生 GPU 像素、ZIP/安装版 Codex 0.153.4 和独立 Player 验证。

回归 ZIP SHA-256：`87cc4a4ce13f38d70709b0fb2fadea5574cc97eb1b93f2292d64fba46862d42d`。这是当前工作树回归包，不是 P40 干净源码正式交付。

另有真实 Composer 边界专项 **99820 exit 0**（`artifacts/p36-model-document-ui-JGE4fw`）：未保存、外部冲突、查询期间关闭文档及发送错误反馈通过。该增量支持后续 P38-03 核对，不在本项重复计数。

早前 66559 因打包期间源码变化被拒绝，失败记录保留；本次冻结源码后重跑通过，不覆盖或改写原失败。
