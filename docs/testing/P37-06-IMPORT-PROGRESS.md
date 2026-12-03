# P37-06 — 外部模型导入进展

状态：P37-06/07 导入基础已验收，Round 06 为 17/40；P37 整体仍进行中。GLB/glTF/OBJ 的完整编辑、重导入、Copilot 与游戏包流程继续按原导入合同验收，不能以基础导入通过取代。正式记录见 [P37-06/07](P37-06-07-ACCEPTANCE.md)。

## 最新证据与剩余边界

以下为当前汇总；后文是各批次历史记录，其中“待接通/待回归”只表示该批次当时的状态。

最新：复杂三格式维护门禁会话 36917 exit 0；最小三格式/图像安全会话 1120 exit 0；全量会话 8373 exit 0，回归包 `81e55f08a2a3c736a3cbe57311491353bef95a7a7a5d88e04eb72e961f640e05`。依此仅验收 P37-06/07，不标 P37-08/09/10 或独立旅程通过。源码冻结结束，下一项是完善导入编辑覆盖层。

最终结构/底色界面批次会话 39761 exit 0：`artifacts/r6-import-edit-ui-final-electron.log`、`artifacts/r6-import-edit-ui-final-quality.log`、`artifacts/r6-import-edit-ui-full.log`。状态文字独占一行、结构动作与撤销入镜、底色画面 remainingRed=0 / remainingGreen=13075、真实窗口与全量通过；回归包 SHA-256 `10336d80a8c746d700a72264d63809836c8969aa7cbfaac7b582b166867129bb`，解压安装、卸载和用户数据保留通过。不是 R6 最终发布或独立观察，15/40 不变。视觉复核见 `artifacts/r6-import-edit-ui-final-visual-review.md`。

复杂外部样本现整理为正式 `check:p37:external-complex`，OBJ/GLB/glTF 共用测试代码并分别校验固定第三方文件哈希，旧 OBJ 入口保留。生产脚本和说明见 `docs/testing/P37-EXTERNAL-FIXTURES.md`。本批 typecheck 和 lint 已通过，版本化 GLB/glTF 生产器双次字节一致验证通过；三格式当前回归仍在运行，不能提前标通过。测试临时目录改用进程局部 TEMP/TMP 指向 D 盘，未删除 C 盘旧证据。

结构编辑 UI 已接入 Inspector 的复制、Ctrl 多选组合、删除，操作目标/版本在开始时固定，应用后保留撤销入口。新增通用 ImportedModelEditForm，与名称、变换、底色共用 ChangeSet 生命周期。真实窗口会话 97691 exit 0（`artifacts/r6-import-structure-ui-complete-electron.log`）：预览/取消不写、复制/组合/删除及各自 UI 撤销、原始文件不变、10px/appearance:none/无横向溢出通过。最初 85232 被整套旧 150 秒预算终止，不算通过；扩为 300 秒以容纳多轮编辑，单步 25 秒限制未放宽。

底色 UI 新增线性 RGB 0–1 输入，保留不透明及原贴图。会话 46367 exit 0，`artifacts/r6-import-structure-color-electron.log`、`artifacts/r6-import-structure-color-contract.log`、`artifacts/r6-import-structure-color-quality.log`：非法范围拒绝、预览不写、红色分量归零后真实画面红色消失/绿色保留、精确撤销、整体 UI 通过。随后将状态文字与动作按钮拆为两行，并补结构操作按钮入镜检查，需最终复验；更新了导入模型的提示文字，不再声称 Inspector 变换未接通或已支持 Gizmo。导入纹理替换、本地参数部件、视口 Gizmo、独立导入副本与重导入 UI 仍待交付，15/40 不变。

空 ChangeSet 修复最终会话 13103 exit 0：三格式无变化重导入仍要求审批、apply/rollback 保持原文件、六包通过（`artifacts/r6-import-structure-noop-final.log`）；P32 回归验证无关人类修改保留、同文件冲突拒绝、重启后精确撤销和原子替换（`artifacts/r6-import-structure-changeset-regression.log`）。最新 type/lint 会话 53720 exit 0。当前没有运行中的测试会话或源码冻结；继续结构编辑 UI 与后续材质/本地参数部件，不重复启动刚完成的回归。尚未作整批全量和独立观察验收。

结构编辑与设置版本修复的三格式六包复验会话 33501 exit 0（`artifacts/r6-import-structure-settings-final.log`）；publication/type/lint 会话 14500 exit 0（`artifacts/r6-import-structure-publication.log`），含真实 MCP copy/publish/bind、共享实例及独立变体回滚。GLB/glTF 严格材质模式按预期给出 blocked 报告，OBJ 合法策略切换实际应用；未混淆这两类结果。空 ChangeSet 已增加无文件写入的 apply/rollback 路径，原审批、基础版本校验及审计仍执行；新三格式无变化重导入和 P32 ChangeSet 回归会话 13103 进行中（`artifacts/r6-import-structure-noop-final.log` / `artifacts/r6-import-structure-changeset-regression.log`），最新 type/lint 会话 53720。结构 UI 仍未接通，尚未做本批全量验收，15/40 不变；下一步接入人类复制/删除/组合入口及真实窗口验收，不以工具测试冒充 UI 已完成。

变换 Inspector 批次全量回归会话 60360 exit 0，`artifacts/r6-transform-inspector-full.log`，回归包 SHA-256 `4e691a61f153e6e00e53a4c6ba3292ad3cb1976d5307da380c6c9ee91db0ec3b`，干净解压安装、卸载、用户数据保留通过；源码冻结已结束。这不是 R6 最终发布，15/40 不变。

结构编辑批次：新增共享覆盖层 `node.duplicate`（显式逐部件语义 ID 映射）、`node.delete`（子树）、`node.group`（不相交子树，保留当前世界变换）。复制限制节点/三角形预算，原始源不变；重导入只对外部来源 ID 做身份对账，本地复制/组合 ID 由覆盖层重放。正式 `check:p37:import-structure` 的三格式源修订→重导入→发布→双配置 ZIP 解压运行会话 58888 exit 0（`artifacts/r6-import-structure-source-reimport.log`），含精确回滚及最终包围盒 [2.5,-1,-1.5]..[3.5,1,1.5]。仍不是 UI/Copilot 独立操作证据，尚未接通复制/删除/组合的人类入口。

本批发现两项边界：① 完全不变的重导入产生空 ChangeSet，apply 被通用文件事务拒绝，待修复；② 设置变化未进入身份 revisionHash，错误报“未变化快照的指纹不同”。② 已将源快照与设置纳入 revision，旧 mapping 仅在全量 sourceKey/kind/fingerprint 精确匹配时保留 ID 迁移；单位变化含已编辑部件时要求显式解决冲突，不静默 retarget。OBJ 设置/旧映射/显式解决测试已通过（`artifacts/r6-import-settings-identity.log`）。三格式再次回归会话 33501（`artifacts/r6-import-structure-settings-final.log`）及 publication/type/lint 会话 14500 进行中。严格材质策略不能表达的 PBR 转换仍返回 blocked 报告，不能为验证设置切换而放宽格式边界。

紧凑变换 Inspector 最终真实窗口及整体 UI 门禁会话 41696 exit 0（`artifacts/r6-transform-inspector-compact-electron.log`、`artifacts/r6-transform-inspector-quality.log`）。三个 XYZ 行的同排与边界、10px/appearance:none/无溢出、预览不写入/应用/原始文件不变/精确撤销通过。开始本批全量回归，期间冻结源码；完成计数保持 15/40。

导入模型 Inspector 已接入局部位置、XYZ 角度旋转、带符号缩放，复用 `model.import.edit` / ChangeSet 预览、确认、撤销。草稿保存开始编辑时的描述符哈希，版本变化拒绝覆盖；剪切/退化矩阵明确拒绝无损 TRS 编辑。真实窗口初版会话 4713 exit 0，`artifacts/r6-transform-inspector-revision-electron.log`：预览不写入、应用位置 X=2、原始源不变、撤销逐字节恢复通过。首次会话 93323 失败是撤销后界面仍在异步刷新旧版本，后续测试等待明确的描述符哈希后继续，未放宽 CAS。XYZ 紧凑三列布局及真实窗口/整体 UI 复验会话 41696 正在运行（`artifacts/r6-transform-inspector-compact-electron.log` / `artifacts/r6-transform-inspector-quality.log`）；截图开发者复核见 `artifacts/r6-import-transform-visual-review.md`。本批尚未全量回归，不更新 15/40。导入模型视口 gizmo、复制/删除/组合、贴图替换、本地参数部件与重导入 UI 仍待补齐。

异步查询与变换基础批次全量通过：会话 21441 exit 0，`artifacts/r6-query-transform-full.log`。回归包 SHA-256 `588c02497019bc7d729b189b4e7318fc89144d61a7418ade0fb5a68006f605f8`；干净解压安装、卸载、用户数据保留通过。不是 R6 最终发布或独立验收，完成计数仍为 15/40。

源冻结期间补测三格式真实变换闭环：GLB/glTF/OBJ 各应用位移 [3,0,1]、Z 轴旋转 90 度、缩放 [-2,1,1] 的覆盖层，再发布、双配置打包、解压后原生校验，六包均通过（14499 exit 0，`artifacts/r6-transformed-import-packages.log`）。重读三个实际发布 GLB 后均为 12 三角形、包围盒 min [2,-1,-0.5] / max [4,1,2.5]，且产物哈希符合清单（`artifacts/r6-transformed-published-geometry.log`）。这是开发者工具链验证，不是人类变换界面或内置 Copilot 独立完成证据；临时测试需整理进正式门禁。

最终恢复门禁会话 25188 exit 0：`artifacts/r6-recovery-final-electron.log`。已移除直接 IPC 诊断请求，源恢复后仅等待真实重试按钮可用再点击，损坏拒绝、旧画面标识、恢复 ready、名称编辑/撤销及发布流程全部通过。因此先前恢复超时由对禁用按钮的无效测试点击造成，不需要放宽快照完整性校验。此批异步查询/回执复核与带符号缩放仍待最新全量回归，R6 计数保持 15/40。

新增 `check:p37:import-transform` 正式入口：125 组矩阵往返、镜像层级、派生绕序及源不变检查通过（`artifacts/r6-transform-final.log`）。`check:p37:query-receipt` 复验通过（`artifacts/r6-query-receipt-final.log`）。下一批全量运行期间保持源码冻结；尚未把变换基础冒充已接通的人类编辑界面。

恢复超时已找到直接证据：诊断会话 41575 exit 0，`artifacts/r6-recovery-trace-electron.log` 记录源已恢复为正确哈希，但点击时按钮 `disabled:true`、视口 `loading`；禁用按钮的 `.click()` 未触发重试。直接 IPC 能正常返回，独立 worker 损坏→恢复逐字节预览也通过（`artifacts/r6-worker-preview-recovery.log`）。正式测试现移除直接 IPC 诊断调用，在源恢复后等待真实重试按钮可用再点击，仍要求恢复 ready；会话 25188 正在验证，不以带额外诊断请求的通过结果冒充最终验证。

publication/typecheck/lint 会话 1560 exit 0，`artifacts/r6-query-publication-regression.log`、`artifacts/r6-signed-transform-types.log`、`artifacts/r6-signed-transform-lint.log`。包括共享实例、独立变体、场景/Prefab、实际 MCP copy/publish/bind 和精确回滚；不包含本批最终全量或独立观察。

恢复诊断会话 9989 再次失败，超时状态明确为 MODEL_IMPORT_INVALID / Owned source snapshot integrity mismatch；原文件随后磁盘哈希与描述符一致。会话 34301 正在运行加入“撤销预览完成后再注入损坏”的版本，未据此宣称恢复问题解决。该修改将独立故障场景分开，不跳过原来的损坏拒绝或恢复 ready 断言。

镜像变换覆盖层增量：`node.transform` 允许非零、绝对值不超过 1e6 的带符号缩放，替代原先正缩放限制；零值、越界、非有限值仍拒绝。已有派生几何路径记录 mirroredParts 并修正三角形绕序。新增覆盖层→层级世界变换→实际几何绕序和原输入不变检查通过，`artifacts/r6-signed-transform.log`，含 25 个 TRS 分解往返测试。未改变参数模型约束，也未声称 Inspector 已能移动/旋转/缩放；publication/typecheck/lint 复验继续执行。

异步查询真实窗口会话 87572 失败，publication 回归未执行：失败发生于源损坏后恢复预览，日志 `artifacts/r6-query-integration-electron.log`。截图 `artifacts/p36-model-document-ui-DHVgBx/import-viewport-failure.png` 显示旧快照完整性错误；复核磁盘恢复后的源哈希正确。撤销名称后测试未等待新预览完成，存在与损坏注入交错的可能，尚不将此归因为产品或测试单方。新增超时 DOM 状态诊断，并在下一次损坏注入前等待上一轮撤销预览完成；诊断复跑 9989 进行中，最新等待断言需随后重建复验。未放宽错误恢复要求。

下一项变换编辑基础新增 `decomposeImportedTransform`：从本地矩阵提取可回写的位置、四元数和缩放，重建矩阵验证无损；镜像保留为带符号缩放，剪切/投影/奇异矩阵明确拒绝，不静默归零或丢失反射。`scripts/check-p37-import-transform.ts` 25 个往返组合（含半周旋转、非均匀缩放与镜像）通过，日志 `artifacts/r6-import-transform-math.log`。这仅为 Inspector 接入基础，尚未提供新的人类变换控件；后端原有正缩放约束也尚未改变。

复杂资源查询异步接线增量：`StudioCommandRegistry.executeAsync` 对 imported-mesh 的 `model.resource.query` 使用现有有界、可取消的工作进程，Electron 命令入口等待该方法并核对原工作区实例；其余命令保持既有行为。工作进程复用原查询/发布校验，返回私有依赖摘要；宿主分块读取核对源、描述符、映射、覆盖层、清单、产物及元数据，文件变化拒绝结果，项目 dispose 取消任务。没有跳过解码、完整性检查或新增公开句柄；发布提案/应用的同步耗时路径仍需后续处理。

该增量三格式同步/异步结果一致、六个游戏包检查通过（46570 exit 0，`artifacts/r6-query-minimal-integration.log`）；复杂 GLB 的真实 Registry 查询期间 180 次宿主心跳，dispose 取消且释放进程（`artifacts/r6-query-registry.log`）。正式 `check:p37:query-receipt` 覆盖分块读取、同长度内容变更、原本不存在文件出现、越界路径、取消与文件数量预算。类型/lint 已通过，真实 Electron 和 publication 回归会话 87572 进行中；本批尚未全量验收。

名称编辑批次最终回归完成：会话 77789 exit 0，真实 Electron、`check:p15:quality`、`npm run check` 均通过，日志 `artifacts/r6-import-name-final-electron.log`、`artifacts/r6-import-name-quality.log`、`artifacts/r6-import-name-full.log`。回归包 SHA-256 `cbbde2aa913be3c5d450184dba3f8fc66bf67d08157a12dc9850d615389ca52e`；干净解压安装、卸载、用户数据保留通过。最初会话 67114 因模型刷新卸载 Inspector、丢失撤销状态而失败；修复为保留同文档已验证摘要且旧修订禁用编辑，33673 复验通过，77789 再覆盖“继续编辑”入口和计算样式。截图 `artifacts/p36-model-document-ui-Cx8E7t/import-name-edit.png` 直接检查评分 8/10；提示与按钮排布仍可整理。此为开发者检查，不能替代独立观察。

响应性待修：复杂 Trimesh GLB 的只读资源查询实测约 5.8 秒，目前沿 Electron 同步命令路径重建/解码/导出。只读子进程实验中查询约 6.4 秒，宿主 215 次心跳最大间隔约 32ms，说明隔离方向可行，但尚未接入产品。日志 `artifacts/r6-import-query-timing.log`、`artifacts/r6-import-query-isolation.log`；并行回归环境下的诊断，不作性能验收。后续必须覆盖取消、项目切换、损坏依赖及过期结果，而非跳过校验。

正式最小样本门禁会话 23767 已 exit 0：三格式六个解压后游戏包检查、typecheck、lint 均通过，日志 `artifacts/r6-minimal-formal-gate.log`、`artifacts/r6-minimal-formal-types.log`、`artifacts/r6-minimal-formal-lint.log`。固定 Trimesh 5.1.0 多部件 GLB/glTF 会话 60019 也已 exit 0，glTF 结果见 `artifacts/r6-versioned-gltf-lifecycle.log`；两格式均包含源离线、重开、发布/覆盖层改名/撤销、场景绑定、双配置 ZIP 解压原生验证和过期构建拦截，不包含 GPU 视觉或人类界面验收。

新增人类 Inspector 名称编辑：`ImportedModelNameEditor` 复用 `model.import.edit` 和 ChangeSet propose/approve/apply/rollback，稳定 ID、描述符 CAS 与原始快照保持不变；部件名和材质名不再只读。按 maintain-studio-ui/Midnight Workshop 使用既有 model-property、model-inspector 控件样式，无新颜色或全局字号。真实 Electron 测试新增“提案不落盘→确认改变描述符→撤销逐字节恢复”断言；类型及 UI 合同通过，Electron 会话 67114 正在运行。此增量尚未验收，变换/颜色/重导入界面和后续阶段仍未完成。

最小样本已迁入 `scripts/check-p37-external-minimal.ts`，通过 `npm run check:p37:external-minimal` 执行；入口对五个输入文件锁定 SHA-256，再执行三格式事务和双配置游戏包检查。`scripts/generate-p37-external-minimal.py` 是独立测试数据生产器，固定 Trimesh 5.1.0、NumPy 2.5.3、Pillow 12.3.0；使用隔离 Python 环境运行，不是 Studio 依赖。生成路径为 `artifacts/p37-fixture-generation/minimal-box-trimesh-5.1.0`；已存在文件只允许逐字节一致，重复导出必须一致，并写来源/许可/版本清单。生产器复验通过，日志 `artifacts/r6-minimal-producer-formal.log`。正式门禁及 typecheck/lint 会话 23767 尚在运行；新增测试脚本不包含在前一批已通过的固定发行包内。

固定版本多部件 GLB 流程已通过，日志 `artifacts/r6-versioned-glb-lifecycle.log`，Trimesh 5.1.0 源 SHA-256 `d8009900dc2fadccd32580f99a216d6d4a66f79e2eb74b919112b3d6afbc0980`。3 网格、5394 三角形、底色转换后 1 张使用中的贴图；源离线、重开、发布/编辑/撤销、Scene、双游戏 ZIP 解压原生验证及过期构建保护均通过。未包含 GPU 视觉或人类编辑界面验收。同一会话 60019 的 glTF 流程仍在运行。

固定源码全量复验已通过：会话 74645 exit 0，先执行 `check:p37:glb-export`，再执行 `npm run check`；日志分别为 `artifacts/r6-image-alignment-regression.log`、`artifacts/r6-image-alignment-full.log`。424 文件回归包 SHA-256 `7af9eb68e88e2acd9021fc2c09167514a0ed7097dff894e7c4515d4dda9421ee`，干净启动检查通过。此结果替代下文 78788 的失败候选，但不是 R6 最终交付或独立验收。

三格式最小 Trimesh Box 补齐资源发布、场景绑定、Development/Release 双配置打包、ZIP 哈希核对与解压后原生 Player 校验，六个包全部通过；会话 60359 exit 0，`artifacts/r6-minimal-package-lifecycle.log`。源目录移走后仍能提交、重开，12 三角形和包围盒一致。测试位于 `artifacts/p37-fixture-generation/check_minimal_transaction.ts`，仍需迁入正式门禁并锁定样本；本批不包含人类编辑界面、GPU 视觉或独立观察。Trimesh 多部件 GLB/glTF 完整流程会话 60019 仍在运行，未标通过。

新兼容性修复：Trimesh 5.1.0 原样导出的 GLB/glTF 图片 bufferView 包含 1–3 字节零填充，原生 PNG 检查器返回 MODEL_IMAGE_PNG_END_INVALID；失败样本未修改，详见 `artifacts/r6-gltf-png-padding-probe.log`。新增仅用于内嵌 PNG 的有界对齐适配：按 PNG chunk 边界找到零长度 IEND，仅在整个 view 四字节对齐且末尾为 1–3 个零时使用原图子区间；不改原始快照，原生 CRC/解码检查保留，外部 URI PNG 不放宽。报告新增 NORMALIZED_EMBEDDED_PNG_ALIGNMENT_PADDING。该行为是明确的兼容性适配，不声称 glTF 规范要求图片 view 包含填充；PNG 流结束规则见 [W3C PNG](https://www.w3.org/TR/png-3/)，GLB 外层填充与 bufferView 区分见 [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)。

`check-p37-image-alignment.ts` 验证 0/1/2/3 字节、偏移子视图、输入不变、独立 PNG 仍拒绝、非零/过多尾随数据/错误 CRC/超长 chunk 拒绝，已接入 check:p37:glb-export。会话 40216 exit 0，含 typecheck/lint；`artifacts/r6-image-alignment.log`。同一未修改的 Trimesh 派生 GLB/glTF 复验通过，3 网格/5394 三角形，分别 1/17 个源依赖、4 张解码图片，转换报告明确记录；会话 52265 exit 0，`artifacts/r6-versioned-gltf-probe-fixed.log`。这些新派生样本尚未跑完整游戏链路。

原版 Lantern GLB/glTF 两格式完整开发测试均通过（会话 75214 exit 0），日志 `artifacts/r6-external-glb-lifecycle.log`、`artifacts/r6-external-gltf-lifecycle.log`：源离线、发布/覆盖层修改/撤销、场景绑定、双配置构建和 ZIP 解压后的原生校验通过，未跑 GPU 图片验收，原始生产工具版本仍未知。当前为 artifacts 中临时参数化验证，待整理进正式复用门禁。

全量失败记录：会话 78788 的 UI 质量检查通过，但其后全量在发行源一致性检查中失败，因为发行构建尚未结束时本代理开始了填充修复。此候选不可交付，也不能把前面的绿色结果代表全量通过。后续固定全部源码再重跑，直到终态前不修改受检源码。

Studio 发布入口增量：按 maintain-studio-ui/Midnight Workshop 复用现有发布对话框，导入模型工具栏不再禁用资源发布；使用描述符保存的 resourceId，而不是错误地使用 modelId，导入资源 ID 在发布表单只读。场景绑定选择器纳入 imported-mesh 资源。真实 Electron 会话 91309 exit 0，`artifacts/r6-import-publication-ui-real.log`，实际点击状态检查→预览→确认→撤销通过；资源 ID 为 asset:ipc，10px、appearance none、无横向溢出。截图 `artifacts/p36-model-document-ui-ZN6eQV/import-resource-proposal.png` 已直接复核：960×640/150% 下为单层既有暗色对话框，路径换行、主要操作可见，评分 9/10（独立观察/更广场景状态仍待测）。技能约束保持既有组件/颜色，无全局视觉改动。Inspector 说明同步改为可在工具栏发布；覆盖层人类编辑仍未接通。质量/全量回归正在执行。

全量失败记录：会话 1900 在 format:check 阶段发现新发布服务的格式差异，未执行后续检查，不能记为通过；已执行 oxfmt 修正。此次 UI typecheck 首次发现 readOnly 错加到 select，已移至发布 ID input，之后 typecheck/UI 合同/真实 Electron 均通过。

外部 OBJ 原生视觉增量通过：会话 7894 的双配置 ZIP 解压校验 exit 0；随后会话 4650 exit 0，`artifacts/r6-import-native-gpu.log`，包含 typecheck/lint。新增明确的模型包围盒取景相机，从 Development/Release ZIP 解压目录执行包内 Player `--smoke` 抓取真实 wgpu-surface 图像，自动检查非空纹理颜色与可见轮廓；两张图片已直接查看，灯柱、横梁、链条、灯体和木纹/底座贴图均可见，两配置画面一致，未出现原语替代或空画面。截图保存在 `artifacts/r6-import-native-visual/development.png` 与 `release.png`。当前视觉遵循已显式选择的底色简化，不声称保留源模型法线贴图、自发光或完整 PBR。此处为开发者视觉检查，不是 P40 独立观察；仍未验证其他格式的相同完整流程或 Studio UI 操作，本批完整 npm check 尚待执行。

场景/构建增量：第三方 Lantern OBJ 经共享 `scene.object.create`、`scene.component.add`、`model.resource.bind` 绑定到真实场景，Development/Release 两种游戏包均完成构建并由包内原生 Player `--verify` 校验 1 个网格资源。修改导入覆盖层后两种构建均以 `BUILD_MODEL_RESOURCE_NOT_READY` 拒绝，原有包的 player-package 字节保持不变；撤销绑定和发布恢复原场景/资源状态。会话 77995 exit 0，`artifacts/r6-import-scene-build.log`，包含 typecheck/lint。`check:p37:publication` 会话 19918 exit 0，`artifacts/r6-import-resource-regression.log`，既有参数模型、共享资源与真实 MCP 复制/发布/绑定回归通过；该门禁没有运行 GPU 视觉部分。新增 ZIP 解压独立校验正在执行，尚不能标通过；三格式完整矩阵、UI/GPU/独立观察和本批全量回归仍待完成。

正式发布事务增量：新增 `ModelImportResourceService`，经既有 `model.resource.query/publish/bind` 的描述符路径分派；不新增鼠标自动化入口。发布计划校验源/清单/产物修订、资源归属、元数据哈希、可选引用修订和文件预算，将全部源 guards、GLB、资源清单、导入设置、许可证/来源作为同一 ChangeSet；查询比较当前描述符与确定性导出产物，源或适配器改变返回 stale。绑定依赖补齐导入源文件，游戏构建检查新增 `source.type: imported-mesh`，不能将已过期资源当作可用资源打包。

外部 Lantern 真实共享事务验证通过：提案不发布，批准/应用后 ready，覆盖层改名后 stale，撤销编辑后精确恢复 ready，撤销发布后精确恢复原始 unpublished 查询；过期发布修订拒绝，发布来源保留 CC0-1.0。`artifacts/r6-import-resource-publication.log`，会话 98615 exit 0，包含 typecheck/lint。初次执行因 Node strip-only 不支持构造参数属性失败，已改为普通字段赋值。既有资源发布回归进行中；此增量尚未完成真实 Scene/Player/ZIP、新 UI 入口或全量回归，R6 验收计数不变。

共用 GLB 编码层批次全量回归完成：会话 6843 exit 0，`artifacts/r6-import-export-full.log`，回归包 SHA-256 `955db0c0eb3d09c26e62f116112fffe617c623da8ada5be8cfb7bd0a4bc4099b`。424 文件发行包、干净启动、卸载、用户数据保留通过；不是 R6 最终发布。发行包生成后新增的 `ModelImportService.preparePublication` 不在该固定发行包证据内，后续单独回归。

新增发布准备边界：重建导入源后，重新核对描述符、身份映射、覆盖层和全部源依赖字节/哈希，形成共享事务使用的只读 guards，再生成自包含 GLB；许可证从已保存的描述符读取。外部 Lantern 的六个 guard 均与磁盘字节一致，重复计划一致，过期描述符拒绝，见 `artifacts/r6-import-publication-preparation.log`。仍未写资源清单或接入正式发布命令，不能据此声称发布已完成。

回归等待期间在测试产物目录新增第三方 Trimesh 5.1.0 最小 Box 生产脚本，三格式各一份，重复导出一致，来源/版本/许可/文件哈希记录于 `artifacts/p37-fixture-generation/minimal-box-trimesh-5.1.0/fixture-provenance.json`。GLB/glTF 需显式法线生成与底色简化，OBJ 需法线生成与默认白材质；不是无损导入。三格式真实新建项目、隔离预览、原输入移走后提交、重开几何与包围盒一致通过，日志 `artifacts/r6-external-minimal-transactions.log`。该临时测试脚本需迁入正式检查集并锁定预期哈希；尚未证明 Scene/Player/游戏包。

导入网格发布基础增量：`model-glb.ts` 已抽出参数模型/导入模型共用的私有编码层，新增只读 `exportImportedModelGlb`。直接使用已验证的导入文档生成自包含 GLB，不生成虚假的参数 Recipe；源描述符哈希、派生几何哈希、部件语义 ID、嵌入图片、采样设置和双面材质保留。外部 Lantern OBJ 的重复导出逐字节一致，导出 GLB 重读后保持 3 网格/5394 三角形及原贴图哈希，篡改/缺失贴图拒绝，非默认 sampler 和双面标志检查通过，见 `artifacts/r6-import-export-external.log`。既有 `check:p37:glb-export` 通过（会话 82562 的后续 typecheck 曾失败，已修复测试中的 MIME/Buffer 类型收窄）；后续 typecheck/lint 重验通过。本增量仍是发布所需的编码基础，尚未接入导入资源发布事务、Scene 或游戏包，不能作为 P37-06 完成证据。

- 材质策略 UI 批次质量与全量回归完成：会话 47173 exit 0，`artifacts/r6-material-policy-quality.log`、`artifacts/r6-material-policy-full.log`。干净解压安装、卸载、用户数据保留通过；回归包 SHA-256 `f41dad84b30ee9c73248534e74a469d5472bd68e7ed229b2f22fc546186a06ab`，不是 R6 最终发行包。
- 第三方派生 OBJ：固定 Khronos Lantern CC0 源，经隔离测试环境 Trimesh 5.1.0 导出；Python 3.12.3、NumPy 2.5.3、Pillow 12.3.0。`scripts/generate-p37-external-obj.py` 保存可复现生成流程，导出两次逐字节一致；来源、许可、版本、转换限制和三个文件哈希见缓存中的 `obj-trimesh-5.1.0/fixture-provenance.json`。这是第三方工具派生样本，不冒充上游原生 OBJ；测试工具不进入 Studio 运行依赖或发行包。
- `scripts/check-p37-external-obj.ts` 锁定 OBJ/MTL/PNG 哈希，严格模式受阻，显式底色转换后保留 3 网格、5394 三角形、1 张实际解码贴图。新增真实隔离预览、移走外部输入目录后从 sourceRef 提交、重开几何/图片一致、语义 ID 覆盖层编辑和精确撤销检查全部通过。日志 `artifacts/r6-external-obj-transaction.log`；会话 43039 exit 0，含 typecheck 和 lint。
- 上述外部事务测试尚未验证资源发布、Scene/原生 Player/游戏 ZIP；当前导入服务仍明确返回 `imported-unpublished`。下一步补齐导入模型到运行时资源的正式发布通路及对应验证，不把现有参数建模资源的发布能力当成外部导入已接通。三格式最小/多部件完整矩阵及 P38–P40 仍未完成，验收计数不变。

## OBJ 几何读取基础

新增内部适配器 `studio/model/model-obj-geometry.ts`，读取受限 UTF-8 OBJ 几何数据：独立位置/UV/法线索引、负索引、对象/分组切分、材质名称和 MTL 依赖名称。重名分组不按显示名称合并。使用现有有界平面多边形三角化算法，保留源三维绕序，验证平面性、索引、有限值及部件/三角形/属性预算。

缺少法线默认拒绝；只有显式 `generate-flat` 才生成，返回是否实际发生生成，不把已有法线误报为转换。零/越界索引、退化或自交多边形、非平面多边形、线点或其他不支持的 OBJ 指令给出带行路径的错误。

- `scripts/check-p37-obj-geometry.ts`：凹多边形、负索引、分离 UV/法线索引、正反绕序、重名分组、错误负例及 20 次相同输入结果一致通过。日志 `artifacts/r6-obj-geometry.log`。
- 共享几何回归通过：`artifacts/r6-obj-shared-geometry.log`；原五种几何、七类负例、20 次构建、三子进程以及 250 部件/100k 三角形性能检查通过。
- Typecheck 会话 94423 exit 0；`artifacts/r6-obj-geometry-type.log`。
- OBJ 检查、共享几何检查、完整 `npm run check` 顺序会话 71544 exit 0；`artifacts/r6-obj-geometry-full.log`。全量包含 UI 合同、真实 Electron、旧项目/原生 GPU、干净安装/卸载/用户数据保留。

## 尚未完成

材质策略已接通 Studio 表单、IPC、Registry 与选择预览 Worker。默认 strict，显式 base-color-only 才简化；报告标题区分“已简化/请核对外观损失”和“受阻”，损失说明不冒充阻断错误。真实 Electron 测试（33351 exit 0，`artifacts/r6-material-policy-ui-real.log`）完成外部 glTF 严格受阻→策略切换使旧报告失效→重新选择→预览→删除原始输入后从缓存导入→策略持久化→撤销。新增策略下拉的字号 10px、非原生样式和 strict 默认值检查通过；截图 `artifacts/p36-model-document-ui-AIl5YJ/external-import-dialog.png` 已复核，沿用 Midnight Workshop，评分 9/10（完成度仍因更广格式/错误矩阵待测为 1）。UI 合同与预览请求边界检查通过，本批质量/全量回归待结束。

固定外部样本：`scripts/check-p37-external-lantern.ts` 使用 Khronos glTF-Sample-Assets 提交 `9429648735279342b4c32b8745f7904196607379` 的 Lantern GLB/glTF，9 个来源/许可/资产文件以已核对 SHA-256 锁定；只有显式 `--fetch` 才联网，默认离线检查缓存并拒绝哈希不符。GLB 和 glTF 均在严格模式拒绝附加切线，在显式底色简化后保留 3 网格与实际解码贴图，报告 `converted_with_warnings`，金属/法线/自发光等损失仍可见。首次会话 31293、固定哈希离线复验及 typecheck 会话 17166 均 exit 0；日志 `artifacts/r6-external-lantern-offline.log`，详细来源、许可 CC0、网格及图片证据见 `artifacts/r6-external-models/9429648735279342b4c32b8745f7904196607379/lantern-report.json`。元数据只给出 glTF Tools for Unity，生产工具版本明确记录为未知，尚不满足完整生产信息要求；未验证该样本的 Scene/Player/游戏包，不计 P37-10 完成。

无 MTL 的 OBJ 现在使用白色非金属默认材质，并记录 `OBJ_DEFAULT_WHITE_MATERIAL`，不误用 glTF 的默认金属参数；专项通过。新增 `check:p37:material-conversion` 汇集 accessor/切线、材质策略与 OBJ 专项，已通过。后续材质选项 UI 接线和全量回归仍待完成。

UI 设置批次完整回归重试已通过：会话 20522 exit 0，`artifacts/r6-obj-ui-full-retry.log`，回归包 SHA-256 `cd595a1bfc444be432e8f8f986584ff1bee213f4596d24234b845ea96ccacdd4`；包含干净解压安装、卸载、用户数据保留。不是 R6 最终发布。

后续显式材质转换正在实现：共享计划接受 `materialPolicy: base-color-only`，默认不启用；校验切线 VEC4 数量、有限值、单位方向及 ±1 手性后才能记录丢弃。金属/粗糙度、法线、遮蔽、自发光及 OBJ Ka/Ks/Ns/Ni/illum 允许显式降为底色；透明、扩展、其他 UV、未知字段等仍阻断。报告保留全部损失，同时区分 `blockingLimitations` 与 `converted_with_warnings`；原源哈希不变、设置哈希改变。切线专项、OBJ 计划、`scripts/check-p37-material-conversion.ts` 和 lint 通过，公共事务回归进行中；UI/选择 Worker 的该选项尚未接通，完整回归尚未执行，不能计验收完成。

独立样本探测（尚非固定样本验收）：从 Khronos glTF-Sample-Assets main 读取原版 Box.glb，1664 字节，SHA-256 `ed52f7192b8311d700ac0ce80644e3852cd01537e4d62241b9acba023da3d54e`，共享导入计划返回 12 三角形、可编辑文档和空限制。原版 Lantern.glb 返回 `MODEL_GLTF_PRIMITIVE_UNSUPPORTED`：附加顶点属性需要显式转换。探测命令会话 36784 exit 0；这是发现兼容性边界，不是 Lantern 通过，也未将临时网络输入纳入固定离线夹具。后续需固定上游提交、依赖哈希、生产工具记录和许可，再执行完整矩阵。

样本来源：[Box 说明与 CC-BY-4.0 归属](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/Box/README.md)、[Box glTF 元数据](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/Box/glTF/Box.gltf)（generator 为 COLLADA2GLTF，未给工具版本，不把 glTF 2.0 当成工具版本）、[Lantern 说明与 CC0 归属](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/Lantern/README.md)。

UI 后续回归：`check:p15:quality` 通过；同一会话 35927 的全量检查在 lint 阶段因冗余对象展开 fallback 失败。已删除 fallback，`npm run lint` 重新通过；不能把该次全量检查标为通过。

Studio 导入对话框已增加法线策略、OBJ 单位与向上轴选择，外部文件过滤器允许 OBJ。单位/轴向默认留空，改变设置清空旧预览，外部源需重新选择；创建变更使用检查报告中的设置与哈希。沿用 Midnight Workshop 既有表单样式，不新增全局视觉常量。请求边界校验、UI 合同和真实 Electron 模型编辑器门禁通过（会话 48619 exit 0，`artifacts/r6-obj-ui-real.log`，截图 `artifacts/p36-model-document-ui-iUuizT/import-dialog.png` 已人工式视觉检查）。新增三个控件 computed-style 检查均为 10px、appearance none，单位/轴向为空；既有窗口检查无横向溢出。视觉复核：工作区主次 2、表面约束 2、文字 2、状态 2、完成度 1，共 9/10；尚需 OBJ 实际操作、状态与窄尺寸增量矩阵，不替代完整 UI 验收。本批完整回归待执行完成。

外部选择器、不可变输入缓存与选择预览 Worker 已增加 OBJ 路径；法线/单位/轴向设置传入隔离构建。`scripts/check-p37-obj-service.ts` 使用真实选定 OBJ + 嵌套 MTL + PNG，通过子进程预览、原生图片解码、三文件闭包、sourceRef 缓存和共享 ChangeSet 导入。日志 `artifacts/r6-obj-staged-service.log`；类型检查会话 38119 exit 0。样本是开发测试生成，不能替代独立来源资产验收。Electron 文件选择过滤器、设置交互及相关真实 UI 门禁仍需接通。

依赖/规范化计划批次全量回归已通过（会话 67652 exit 0，`artifacts/r6-obj-import-full.log`），包含干净安装/卸载/用户数据保留，回归包 SHA-256 `9115d0d94284357d015888969d142692fdbc20b5de241ee564eee19058f8036c`，不是 R6 发布包。

后续新增 `model-import-settings.ts`，公共导入服务保存设置及哈希、重建校验并传递法线生成/OBJ 单位与轴向。OBJ 创建及重导入要求预览设置哈希，默认重导入沿用已存设置。`scripts/check-p37-obj-service.ts` 已通过真实 ProjectManager/Registry/ChangeSet 的提出、批准、应用、重开一致性、过期设置和篡改拒绝检查；该后续服务改动尚未全量回归。外部选择器/暂存缓存/选择预览 Worker 仍待接通，不能据此声称完整 OBJ 导入交付。

内部 OBJ 导入计划已复用现有 glTF 静态验证和稳定身份构建：新增授权依赖闭包（MTL 相对目录解析贴图、合并预算、文件哈希）、私有规范化数据与显式单位/轴向转换。原始 OBJ/MTL/贴图仍是来源快照，不把私有 glTF 形状的数据当作用户源文件。`npm run check:p37:obj-import` 汇集几何、材质、依赖和计划专项测试。计划测试覆盖可编辑结果、稳定结果、显式设置和不支持材质阻断；公共服务设置持久化及图片实样仍待接线。类型检查已通过，完整回归尚未通过前不更新验收计数。

新增内部 MTL 读取器 `model-obj-material.ts`：读取 RGB Kd 与字面量 map_Kd 相对路径，保留带空格的路径，不执行文件系统或网络读取。未知材质字段、纹理选项和非 RGB Kd 生成带材质名/字段/行路径的限制报告；缺少 RGB 底色也要求显式选择。重复定义、非法数字、路径越界、无效 UTF-8 和预算超限拒绝。`node scripts/check-p37-obj-material.ts` 专项检查通过；该批次尚未完成全量回归，未改变验收状态。

这些内部适配器尚未接入 `ModelImportService`、暂存选择器、隔离导入 Worker 或模型编辑器，不能对外宣称 OBJ 已支持。MTL/map_Kd 依赖快照解析与图片验证、材质限制报告接线、单位/轴转换、规范化模型构建、稳定身份与完整事务流程仍需接入。

当前几何检查是开发者提供的文本夹具，不是独立来源资产矩阵，更不是内置 Copilot 独立制作。完整导入还需每种格式的独立来源最小及带贴图多部件样本、许可/生产工具记录、项目可移植性与真实 Player/ZIP 验证。P37-06 保持未勾选。
