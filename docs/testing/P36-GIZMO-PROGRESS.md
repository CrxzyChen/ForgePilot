# P36 模型视口变换增量

日期：2026-09-07。开发 Agent 自动化验证，不是独立观察或 Round 06 验收。

## 实现

- 原生模型视口提供移动、旋转、缩放轴手柄，以及 W/E/R 切换、方向键微调、Esc 取消。
- 拖动期间只更新 GPU 变换矩阵，不写文件、不重建网格；松手使用同一语义命令、worker 校验和草稿历史提交一次修改。保存仍走既有文件事务。
- 起点快照和稳定部件 ID 决定每次预览，覆盖父子关系、非均匀缩放与阵列实例；参数引用保留为表达式，不烘焙为常数。
- 源码版本变化时废弃旧手势，撤销回到相同字节也不会复活旧预览。预览几何尚未对应当前源文档时禁用手柄。
- 复用 Studio UI skill 的颜色、10px 字体、焦点状态与 28px 手柄目标，没有修改全局主题。

## 已执行证据

- `npm run check:p35:model-kernel`：9 项通过，包含源码及打包 worker/MCP 检查。日志 `artifacts/r6-p36-gizmo-kernel.log`。几何基准 250 部件、100000 三角形、16 材质，20 样本 P95 180ms；这不是视口拖动延迟指标。
- `npm run check:p36:model-transform-preview`：27 组层级/阵列/轴变换逐顶点与实际重建几何一致，参数引用和手势起点不累积漂移，非法参数拒绝。
- `npm run check:studio-ui-contract` 通过。
- `npm run lint` 通过。
- `npm run check:p36:model-document-ui` 串行重跑通过，报告 `artifacts/p36-model-document-ui-xkwbHa/report.json`，日志 `artifacts/r6-p36-gizmo-ui.log`。实际 960×640、150% 缩放验证三种拖动、单次撤销、取消、W/方向键、焦点和手柄尺寸；保留保存/重载/冲突/worker 恢复检查。
- 已检查 `model-gizmo-drag.png`：深色面板和手柄风格一致；几何参数仍为 JSON，不能视为友好属性编辑已完成。
- 测试修复：Electron 方向键输入使用 `Right`，鼠标移动带 `leftbuttondown`；并发重建 Electron 产物导致的一次预览失败不计通过证据，后续构建型门禁串行运行。
- 冻结源码执行的完整 `npm run check` 已退出 0，日志 `artifacts/r6-p36-gizmo-full-check.log`。发布包 SHA256：`e6122a6a6af4bf350e10d63c786024edc06571b7449b0404d5b115a2b7158ffb`；解压安装、便携卸载与用户数据保留检查通过。这是当前增量回归，不是 R6 干净源码最终候选或独立验收。

## 未完成边界

移动量目前使用投影轴近似，不是精确射线/轴约束；多选、框选、网格吸附、完整旋转环和大模型拖动延迟仍未验收。还需友好参数/材质工作流、资源发布、导入、场景/Player 一致性及内置 Copilot 端到端项目。此增量不关闭 P36，R6 保持 5/40。
