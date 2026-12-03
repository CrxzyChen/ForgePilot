# Round 07 Checklist

## 当前范围：工具链交付

人物建模验收已取消，不等于通过。保留研究文件，不再执行人物迭代；人物高完成度、相似度与完整角色制作不作为 R7 门槛。P42/P45 改用非人物道具或授权模型编辑验证；P46 验收工具链交付而非人物美术质量。未完成的 UI、UV、材质/渲染、真实 Copilot 与打包要求不因此勾选，既有工程证据保留。

通用经验位于 `templates/3d/files/.agents/skills/refine-static-assets/SKILL.md`，通过新建 3D 项目及既有项目知识升级分发；人物解剖和角色配方不纳入。模板分发检查不代替 P45 真实 Copilot 工作流验收。

状态：准备 3/3（本地）；验收 25/25，负责人已在其他主机检查并确认验收，R7 已闭合。包含 USER_REPORTED 人工确认，不表示 25 项独立机器自动化测试全绿。闭合依据见 `docs/testing/ROUND-07-OWNER-ACCEPTANCE.md`；原 Sites 发布与预览进程报错单列遗留。

## P41 — 准备（不计产品）

- [x] P41-01 开发规格、观察标准和范围一致
- [x] P41-02 新轮人类看板接线，保留 R6 带遗留闭合历史
- [x] P41-03 可执行检查验证条目编号、文档存在与初始状态

准备证据：`node scripts/check-round07-docs.ts`、`npm run typecheck`、`npm run build` 通过；本地首页 HTTP 200。结构化阶段数据位于 `lib/round07.ts`，由 `lib/roadmap.ts` 导出并用于首页。下载文件与源文档逐字校验，历史 R6 合同通过。线上发布单独待办：原 Sites 项目 NOT_FOUND、列表为空，未新建替代站点。

## P42 — 连续网格与曲面

- [x] P42-01 版本化控制网格、稳定拓扑身份、迁移和非法输入诊断
- [x] P42-02 人机共享选中/移动/挤出/分割命令与原子回滚
- [x] P42-03 对称、细分及法线生成，连续道具曲面纵向示例
- [x] P42-04 曲线、渐变截面扫掠/放样、厚度与道具部件示例
- [x] P42-05 原生网格交互、异步预览、预算/取消/重开和多视角观察

P42-05 证据：真实基础/二级细分编辑与 GPU 预览取消（`p36-model-document-ui-ZIfDV3`、`1h4fz1`）、连续道具排队保存/取消/重开（`g3xCMF`）、扫掠交互（`fUCBGW`）通过；历史预算边界与故障恢复、2000/2001 顶点阈值及首帧控制点反馈（`p42-cage-ui-FNhMEZ`）通过。P15 桌面布局为 `p32-plan-status-ui-awtoRn`，固定多视角复用未变化的 `p42-prop-VsNPb9`。完整覆盖、性能采样边界与门禁记录见 `docs/testing/P42-INTERACTION-ACCEPTANCE.md`。不代表真实 Copilot 制作或 R7 最终验收。

P42-02 证据：`check-p42-control-mesh.ts` 覆盖同一语义操作的人机事务、审批与精确回滚、非法操作和拓扑身份映射；真实客户端 `artifacts/p36-model-document-ui-b1uPMx` / `d28kwO` 验证选点/边/面、拖动、分割、挤出、失效目标拒绝、保存/撤销/重做/重开；实际源码及打包 MCP 查询和预览通过（`artifacts/p42-bust-2fzwgc`）。最终 UI 门禁 `artifacts/p32-plan-status-ui-7GI0K8` 通过。此项验收共享工具链，不等于 P45 内置 Copilot 实际角色制作验收。

P42-03 证据：连续中空道具的闭合拓扑、显式对称、二级细分与单位法线、源码及打包 MCP、审批与精确回滚通过（`artifacts/p42-prop-VsNPb9`）；原生编辑器的人机字节一致、排队保存/取消、细分与着色撤销、保存重开通过（`artifacts/p36-model-document-ui-RZBour`）。固定三视角证据和限制见 `docs/testing/P42-PROP-SLICE.md`。仓库格式/lint 问题已修复，规定门禁分段通过（沙箱 GPU 失败后从同一桌面阶段续跑），详见 `docs/testing/R7-CHECK-RECOVERY.md`。该项仅关闭工具链工程验收，不代表 Copilot 制作、成品美术或 P42-05 全部交互已完成。

## P43 — UV、贴图与材质资源

P42-04 证据：扫掠/放样及厚度源码检查、稳定控制点查询与共享事务通过；真实扫掠选择/拖动/撤销与保存重开（`p36-model-document-ui-JcF8RJ`）、原生放样截面/厚度/采样（`p36-model-document-ui-olJWxk`）通过。原创弯管发布、绑定和打包验证复用 `p42-sweep-integration-QD17e0`，恢复后的 P15 布局门禁为 `p32-plan-status-ui-J3pIke`。详细要求、证据与边界见 `docs/testing/P42-CURVES-ACCEPTANCE.md`。不代表 P42-05、Copilot 真实制作或 R7 最终验收。

P42-01 证据：`check-p42-control-mesh.ts` 验证拓扑/Schema/稳定 ID、非法输入、版本迁移、构建、AI/人类事务与精确回滚；`check:p42:client` 验证真实 UI 创建控制网格、明确提示升级、保存和一次撤销回旧版本，以及顶点预览/保存/重开。最终客户端证据 `artifacts/p36-model-document-ui-TKkbqB`（基础）与 `artifacts/p36-model-document-ui-0KUpNu`（二级细分）。详见 `docs/testing/P42-CONTROL-MESH-PROGRESS.md`。只关闭该数据与迁移条目，不表示 P42 全阶段或角色视觉质量已验收。

- [x] P43-01 独立材质源、旧数据迁移、稳定槽位与共享/独立变体
- [x] P43-02 UV 源、接缝、展开/投影、岛编辑/打包和检查图

P43-02 证据：稳定面角 UV、接缝保持、投影、岛变换/打包与检查图通过；源码/打包 MCP 查询和事务回滚、实际客户端整岛选择与非选中岛不变通过。完整桌面复验正常退出，见 `docs/testing/P43-UV-WORKFLOW.md`。不宣称自动艺术展开或 P43-05 完整 UV 工作区已完成；历史桌面偶发超时保留记录。

- [x] P43-03 多通道、颜色空间、采样、切线与贴图依赖校验

P43-03 证据：五通道严格往返/Worker、逐通道缺图/篡改拒绝、共享图片发布/CAS/过期/重建/回滚通过；颜色空间与采样 GPU 检查、切线三环境一致通过。新三端组合材质为 `p43-normal-preview-pNgjPm`、`p43-normal-native-pri4Oz`、`p43-normal-resource-HQL27n`；原生采样/mip 和 GLB 相关 15 项单元测试通过。完整矩阵与非穷举采样限制见 `docs/testing/P43-TEXTURE-CHANNELS.md`。不代表 P43-04/05 或 P44 全部渲染验收。

- [x] P43-04 opaque/mask/blend、双面、自发光和透明排序实测

P43-04 证据：12 组透明三端对照（`p43-blend-native-clYBmg`）、7 组跨资源/相机排序（`p43-blend-instances-L8KN3z`）、MASK 深度/撤销（`p43-alpha-texture-D64vcp`）、自发光贴图（`p44-emission-texture-VlyfeM`）通过。材质提示已纠正，原生材质 UI 与 P15 完整桌面门禁通过。矩阵、相交/自重叠及描边限制见 `docs/testing/P43-ALPHA-ACCEPTANCE.md`；不代表 P43-05 工作区已完成。

- [x] P43-05 原生材质/UV 编辑器与生成工具绑定、事务/撤销/观察

P43-05 证据：原生材质/UV 工作区与撤销已有桌面门禁；真实 Image 2 单次生成、Copilot 像素审阅、受托审阅导入、材质绑定及多视角观察完成。来源/授权/事务/精确回滚与模拟供应商证据分别标记，见 `docs/testing/P43-WORKSPACE-ACCEPTANCE.md`。运行时与原生包图片链路已补齐并经真实 Copilot 验证。本项不等于人物质量、无人工介入的全自动流程、独立环境或 R7 最终验收。

## P44 — 材质与风格化渲染

P43-01 证据：源码/打包 Worker 材质解析与依赖检查通过；`p43-material-authoring-6KClYO` 验证三个旧模型显式迁移、稳定槽位、两个共享消费者与独立副本隔离，以及源码/打包 MCP 预览、事务和精确回滚；实际客户端 `p36-model-document-ui-skoSl2` 验证共享 GPU 预览、材质文件编辑/保存、副本绑定、解除共享保留外观和撤销。细节与“资源先创建、绑定后保存”的行为边界见 `docs/testing/P43-MATERIAL-SOURCE-ACCEPTANCE.md`。不代表 P43 全阶段或 Copilot 制作验收。

- [x] P44-01 Toon 分段/阈值/柔化/阴影色和基础光照材质

P44-01 证据：原生 GPU 参数编辑/精确回滚（`p44-toon-7QLzhC`）、9 组 Toon/光照三端对照（`p44-lighting-VUuLWn`）、5 组基础/PBR 三端对照（`p44-pbr-native-m67mDo`）通过。真实材质编辑控件、非法输入、草稿撤销重做、保存和缩放（`p36-model-document-ui-kGIvj7`）及 P15 桌面 UI 门禁通过。详情与总检查沙箱失败边界见 `docs/testing/P44-TOON-LIGHTING-ACCEPTANCE.md`。不含 P44-02 独立面部阴影控制或 P44 整阶段验收。

- [x] P44-02 描边、面部阴影方向与法线控制

P44-02 证据：材质局部方向的原生编辑/保存/移除及撤销重做（`p36-model-document-ui-xgoQY4`）、三端描边/方向组合、法线贴图组合、六组对象变换、源码/打包 MCP 与发布/打包参数保留通过。平滑/硬边法线与既有连续网格编辑证据复用并核对；完整矩阵及限制见 `docs/testing/P44-LOCAL-TOON-DIRECTION.md`。此为工具链工程验收，不是脸部 SDF、人物质量、独立环境或 R7 最终验收。

- [x] P44-03 灯光、环境、阴影、显示变换与可复现预览设置

P44-03 证据：固定 SDR/sRGB 数值校验、方向光/环境补光/阴影及持久预览配置通过；真实界面保存与源码/打包 MCP 阴影像素对照（`p36-model-document-ui-axTvCi`）、取消/冲突/文档重开（`JXh4ri`）、同机新客户端恢复（`RaMBY7`）通过。完整证据与范围见 `docs/testing/P44-PREVIEW-LIGHTING-ACCEPTANCE.md`。环境补光不等于 IBL，固定 SDR 不等于 HDR；未计作三消费端整项或独立机器验收。

- [x] P44-04 编辑器/场景/原生 Player 材质与灯光一致性

P44-04 证据：综合矩阵见 `docs/testing/P44-CONSUMER-CONSISTENCY.md`；本轮补齐场景端实际资源 Worker 阴影矩阵（`p44-shadow-native-CzWBwp`、`EPLhzA`），光照/Toon/描边 24 次对照（`p44-lighting-kDhF00`），真实材质预览配置/错误恢复/150% 布局（`p36-model-document-ui-fFRls2`）。五通道、PBR、透明、变换及显示编码复用已核对证据。不是任意相交透明面的正确性或独立机器验收。

- [x] P44-05 外部导出降级报告、项目保真、性能和异常资源诊断

P44-05 证据：版本化兼容报告、源码/打包 MCP 的查询/发布及精确回滚、非法源/损坏产物诊断、资源预算和取消恢复通过；运行包保留专用材质元数据并包含哈希化降级报告。真实 Copilot 道具 ZIP 的 10 文件/启动/5 帧原生画面已验证，当前源、依赖、报告和截图凭据只读复核通过（`r7-delivery-evidence-Tn3SDF`）。完整矩阵见 `docs/testing/P44-EXPORT-ACCEPTANCE.md`。全仓检查的沙箱 GPU 失败仍记录，不冒充全量通过；独立环境、可编辑交付及最终确认属于 P46。

## P45 — 内置 Copilot 真实制作

- [x] P45-01 MCP 能力发现、局部查询与项目 Skills 全流程覆盖
- [x] P45-02 参考/设计任务书、来源许可记录、空白项目和真实线程绑定
- [x] P45-03 道具建模或授权模型编辑：多视角轮廓、连续性与修改轨迹
- [x] P45-04 UV/材质/灯光阶段：视觉观察、局部修复与事务证据
- [x] P45-05 内置 Copilot 绑定游戏资源、测试和打包，保留人工参与记录

P45 逐项证据见 `docs/testing/P45-COPILOT-ACCEPTANCE.md`：原空白项目 Astra/medium 会话完成信号灯设计、五视图观察后的几何及 UV 修正、生成图绑定、场景和三项确定性断言、实际 ZIP 与截图验证。新建/升级项目 Skills、能力 Schema、局部查询和真实事务分别检查；修复材质 Schema 丢失 ID 引用，源码/打包 MCP 均通过。来源链及 10 张前后图片哈希为 `r7-prop-authorship-Oo9WqE`，当前包凭据核对为 `r7-delivery-evidence-Tn3SDF`。宿主应用、生成执行和受托审图导入如实记录，不称为全自动；许可 unspecified 不冒充公开许可，静态道具不冒充完整玩法或用户最终验收。

## P46 — 交付

- [x] P46-01 完整可编辑项目和依赖闭包、重开/重新构建一致
- [x] P46-02 解压运行包、独立环境检查和三消费端视觉对照
- [x] P46-03 工具链验收场景、未解决缺陷和用户明确确认
- [x] P46-04 Studio 构建、源码/产物哈希、许可及已知限制
- [x] P46-05 汇总逐项证据并更新看板，未通过项不得标完成

最终闭合：P46-02 独立环境依据负责人在其他主机检查的 USER_REPORTED 确认；P46-03 依据本次明确验收；P46-05 汇总及原本地看板同步。未收到其他主机逐步日志，不将历史 false/NOT_RUN 回执改为机器通过。原 Sites 部署和未定位预览报错保留遗留，详见 `docs/testing/ROUND-07-OWNER-ACCEPTANCE.md`。下面 22/25 阶段说明为历史。

P46-01/04 证据：44 文件可编辑归档、生产服务重开/重新发布 GLB 字节一致（`r7-editable-delivery-bY40Ry`）；实际 Studio 新候选包 `r7-delivery-20260911b` 的 560 文件/ZIP 哈希、许可证、场景/模型/194 个 UV 面、材质 GPU 预览和修改保存重开恢复通过（`r7-packaged-desktop-sSdYbQ`）。修复属性内容撑大材质预览的布局问题，专项材质回归 `p36-model-document-ui-zfx3KX`、P15 UI `p32-plan-status-ui-q3mlKo` 通过。详情见 `docs/testing/P46-EDITABLE-DELIVERY.md`。构建记录 dirty 源快照，作为本地测试候选，不是正式公开版本；同机清洁 PATH/独立用户数据不能冒充独立机器。P46-02/03/05 仍未通过。
