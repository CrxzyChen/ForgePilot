# P38-02 项目建模知识初始化检查

2026-09-08：新增可执行门禁 `scripts/check-p38-project-knowledge-initialization.ts`，纳入 `npm run check:p38:knowledge`。

## 本次实际证据

- 生产 `composeProject` 分别使用源码模板和复制到独立目录的模板，创建 empty、empty-2d、empty-3d 六个项目。
- 检查渲染后的项目名称、语义命名空间、AGENTS、MCP 入口、project-skills 能力和无残留模板变量。
- 3D 项目的 AGENTS 可以定位静态建模、导入模型编辑、风格和共享资源 Skills；指引包含发现、查询、预览、提案、观察、构建、发布、绑定及撤销流程。
- 项目风格指南可独立修改，原模板内容保持不变；非 3D 模板不会误加载 3D 专属指引。
- 既有旧项目补齐门禁同时通过：自定义内容保留、冲突报告、路径边界、MCP 审批、精确撤销、过期拒绝和无变更处理。

证据目录：`artifacts/p38-project-knowledge-6ie2QM/evidence.json`。知识门禁进程 71077 exit 0；lint 与 TypeScript 检查进程 80957 exit 0。未调用生成供应商，也未发送截图。

## 证据边界

复制模板验证的是路径可迁移性，不等于干净安装包验收。本测试调用实际项目组合器，但不冒充真实 Copilot 会话或完整 Project Manager 界面测试。真实建模工具调用另见 P38-01 验收记录。

本次没有提升产品完成计数；完整回归以及 P38-02 要求与现有证据的最终核对完成后再更新 Checklist 和人类看板。R6 仍为 21/40。
