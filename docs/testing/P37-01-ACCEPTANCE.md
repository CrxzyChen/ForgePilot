# P37-01 — 模型资源发布基础验收

状态：通过（固定源码快照）；只覆盖 P37-01，不代表整个 P37 或 Round 06 完成。

## 固定输入与命令

- 快照：`artifacts/r5-release-source-JLYZhU/SOURCE-SNAPSHOT.json`。
- 源码修订：`1a82d52ccf2a2133d6921e05726bb01aafacb2d6`。
- 源内容 SHA-256：`014f7d4268cd7125b7c0e2db7de6bf5e67d44f146c14e0e3f303a9cabf3bc534`，1474个文件。
- 隔离 checkout：`artifacts/r5-release-source-JLYZhU/checkout`。构建完成后 Git 工作区保持干净，原用户 checkout/index 未提交或重置。
- `npm ci --ignore-scripts --no-audit --no-fund` 与 Electron 依赖安装通过。
- `npm run build:kernel` 通过：`artifacts/r6-p37-fixed-kernel.log`。
- `npm run check:p37:resource-lifecycle` 通过：`artifacts/r6-p37-fixed-lifecycle.log`。
- `npm run check` 退出码0：`artifacts/r6-p37-fixed-full-check.log`。

旧的 `r6-p37-publication-full-check.log` 因构建过程中源码变化被拒绝，不能作为验收依据；本记录仅使用隔离快照完整通过的结果。

## 要求与实际证据

| 要求                   | 实现与验证                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 资源清单、稳定资源 ID  | `model.resource.publish` 计划 GLB、清单、设置及来源记录；查询/发布使用语义资源 ID，派生路径固定，不暴露 GPU 句柄                     |
| 源与产物身份           | 发布前校验 source/manifest/artifact 哈希；实际 GLB SHA-256、设置及来源记录哈希与清单一致，旧源/旧清单被拒绝                          |
| 设置与来源             | 记录源路径、modelId、sourceHash、几何/产物哈希、导出器/适配器、单位/坐标约定；未声明许可保留 unspecified，不推断可商用               |
| 人类与 AI 同一写入通道 | UI 的预览/批准/应用使用共享 ChangeSet；MCP 查询和源码/打包服务结果一致；未批准不能应用                                               |
| 精确撤销与失败恢复     | 真实 ChangeSet 注入二进制替换失败，立即恢复原文件，保留 approved 状态并可重试；逐个写入截点、applied 日志恢复、撤销/重做字节一致     |
| 路径和完整性           | 拒绝目录链接、悬空链接、路径逃逸、ADS、歧义路径；恢复冲突保留外部修改与日志；外部链接目标不变                                        |
| 过期状态               | 返回 unpublished/ready/stale/invalid；源或适配器变化标记 stale；可达的无效/过期资源在 Development/Release 输出清理前阻断，保留已有包 |
| Studio 可操作入口      | 模型工具栏资源发布对话框实际完成检查、文件预览、发布、撤销；未保存草稿禁用发布，忙碌与错误有反馈                                     |

## 真实界面与包

界面报告：`artifacts/r5-release-source-JLYZhU/checkout/artifacts/p36-model-document-ui-3MWpvn/report.json`。
其中 `resourcePublication` 验证4个文件变更、预览先于应用、成功发布与撤销；960×640/150% 环境中字体10px、按钮高28px、appearance为none、对话框可见且无横向溢出。对应 `model-resource-preview.png` 已由开发 Agent 视觉检查，沿用既有 Midnight Workshop 风格。

包：`artifacts/r5-release-source-JLYZhU/checkout/artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`。
SHA-256：`d7d81815259c0d18426b9ac1f32fad72b97974a1acc9fd88d18dcc26d0fd3a8d`（已重新计算核对）。
干净解压启动、便携卸载、用户数据保留和旧 Tank 排除检查通过。本包是阶段证据，不是 R6 最终公开 Release。

## 明确未包含

- 底色贴图导出、完整 GLB 重导入、外部 GLB/glTF/OBJ 导入和可编辑覆盖层。
- 任意静态网格在场景、Runtime、Player 中的最终一致显示。
- 完整导入资源的稳定部件映射、来源依赖快照、重导入和兼容性报告。
- 内置 Copilot 独立完成3D游戏、动态模型控制、A–F独立观察和负责人最终验收。

根工作区后续容器/属性/图元/层级/材质读取增量不在本快照中，不得借用本次完整回归宣称它们已经验收。
