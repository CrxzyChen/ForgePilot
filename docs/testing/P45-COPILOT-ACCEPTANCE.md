# P45 内置 Copilot 非人物制作验收

2026-09-11：五项工程验收完成。不是 R7 用户最终验收，也不是人物建模验收。
项目 `work/r7-toolchain/signal-lantern`；原始 Studio 会话
`01a08f0e-6968-7511-b507-6014b6a3e7ac`，Astra / medium。

## 逐项证据

| 条目   | 实际完成内容                                                                                      | 证据及边界                                                                                                                                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P45-01 | 能力发现、局部模型查询、预览/事务、观察、发布/绑定、测试/包验证；项目建模/场景/构建 Skills 可发现 | 原始终态包含 capabilities.list、model.describe、project.read_file；几何/UV 轮包含 model.query 和 model.observe。新建及迁移分发门禁、源码和打包 MCP Schema/事务门禁通过。不声称 Copilot 逐字阅读每份 Skill。            |
| P45-02 | 空白 3D 项目、原创信号灯任务书、真实线程和来源记录                                                | 初始 prompt 与 terminal.json 保留空场景/空 manifest、Y 向上、米制、约 24×35.5×11.8 cm、圆润壳体/内嵌灯面/弯把手的设计。无第三方模型；纹理另记为 Image 2 输出，许可不伪造。                                             |
| P45-03 | 5 部件、1732 三角形、连续壳体及可编辑扫掠；观察后修正灯面和连接座                                 | 原始→几何修正→UV 修正三个 ChangeSet 哈希连续。保留前后各五视图及相机、源和图片哈希；修正灯面平面/倒角法线边界及圆润渐缩连接座，未用外部助手代写道具。                                                                  |
| P45-04 | 棋盘格检查/UV 修正、独立材质、真实生成图绑定、灯光诊断和局部复看                                  | UV 轮 `01a08f28-1d96-7400-8b2c-8b36de01baa4`；绑定轮 `01a08f41-06bc-7f00-81c5-2645eeee5a72`。五棋盘视图、近景及五正常视图；白色底色乘子避免双重染色；用关闭直接/环境光诊断灯面。生成执行和受托导入由宿主参与，见下文。 |
| P45-05 | 资源发布、场景相机/灯光/碰撞及绑定、3 项确定性断言、运行截图和实际 ZIP                            | runtime-pixels 轮检查 Studio/Player 像素；最新 `01a08fc8-bb1a-75b3-9164-3e2d4da14ee5` 验证现存 ZIP，10 文件/启动/5 帧并看图。静态道具场景不是完整游戏，独立环境另归 P46。                                              |

## 可执行检查与本轮修复

- `check-r7-prop-authorship.ts` → `artifacts/r7-prop-authorship-Oo9WqE`：
  当前源/依赖哈希、原会话工具与已应用事务、前后 10 张图的哈希。只核对留存
  证据，不把自动断言当成新视觉验收。
- `check-r7-delivery-evidence.ts` → `artifacts/r7-delivery-evidence-Tn3SDF`：
  当前源/材质/贴图/GLB、包报告和 payload、实际 ZIP 与防篡改截图凭据一致。
- `check-p38-project-knowledge-initialization.ts` →
  `artifacts/p38-project-knowledge-VZA9bf`：源模板和迁移目录的 3D/2D/empty
  初始化；3D 含 refine-static-assets。仅分发，不当作新真实 Copilot 运行。
- `check-p38-model-knowledge-plan.ts` 和
  `check-p38-model-knowledge-transaction.ts --bundled`：自定义文件冲突、
  只读计划、共享事务/审批、过期拒绝和精确回滚通过。
- 发现旧 discovery 检查遗漏新增的两条材质命令；补齐后真正检出材质 Schema
  丢失 `#/$defs/id`。修复为独立 `material_*` 定义命名空间，保留原材质规则，
  不改变项目数据或审批策略。`check-p38-model-discovery.ts` 的源码及打包路径
  均通过：5 合同引用闭包、AJV 编译、8 个非法材质 ID 拒绝、3 类模型预览。
  源码夹具 `p38-model-discovery-55jrif`；打包夹具 `p38-model-discovery-zpvrP7`。
- `check-p43-material-authoring.ts --bundled` →
  `artifacts/p43-material-authoring-nhANLZ`：两端实际材质创建/修改预览、共享
  消费者、独立副本、迁移、过期拒绝与精确回滚，补充 Schema 检查的执行证据。
- 全仓检查的格式/lint/类型/P14/Electron 构建通过；沙箱 P15 GPU
  `-1073741515` 失败仍单列，不写成全量通过。未修改 Studio 视觉样式。

## 图像与真实运行凭据

前后图位于项目 `.aigame/local/r7-prop-observation/` 和
`r7-prop-observation-r1/`，均含 front/side/back/perspective/left-perspective。
本次复看正面前后及修正后的斜视：亮斑从灯面消除，连接座成为圆润套环；
壳体和把手仍是同一设计。图片不是几何自交或任意观看条件的证明。

最新 ZIP：`out/windows-release/build-8WbJnI/R7-Signal-Lantern-0.1.0-release-win-x64.zip`。
SHA-256：`58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e`。
凭据：`package-verification:95a5eaa21c9eb6aeb3fd629b6d6d6f6e9eaabf9fbd891126e0037f2dbba270e5`。
帧：`4f0cdd44f7d69edbab106b6927fd8acbc4be27a39bb1759e87582ef216ffd1dd`。
与旧 canonical 输出及旧 ZIP 区分；旧清理失败和验证路径修复见
`P44-EXPORT-ACCEPTANCE.md`，不隐去失败历史。

## 人工/宿主参与和限制

外部开发助手实现引擎和启动/观测宿主，初建及几何提案经用户授权的宿主策略
应用；实际道具几何/UV/材质设计来自上述 Copilot。一次 Image 2 任务通过正式
桌面 broker 执行；素材导入由监督助手使用用户委托审阅，记录 delegated-review，
不是人类亲自看图或 Copilot 独立选用。后续内容事务由 project-policy 应用。
未扩大授权来应用旧 docs 提案，三份未应用历史继续保留。

来源记录 `assets/provenance/signal-lantern-delivery-source.json` 明确模型许可
unspecified、图像 provider-output；本次私人开发验证不等于公开再分发授权。
灯面均匀，壳体颗粒明显，把手较暗；UV 曲面残余偏斜及隐藏端盖重叠保留。
无 HDR/IBL、泛光或自发光照亮邻物承诺。未签名静态示例不是完整玩法。

P46 仍需可编辑源归档和重开重建、独立环境、当前 Studio 交付产物及许可/哈希
核对、用户最终确认、最终汇总。人物建模验收已取消，不等于通过；R6 不重开。
