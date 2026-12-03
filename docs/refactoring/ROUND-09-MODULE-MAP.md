# R9 模块、入口与清理地图

2026-09-21 · 当前 30/30（100%）。P53–P58 已验收结项；85/85 必需检查归档证据保留，负责人确认见 docs/rounds/ROUND-09-ACCEPTANCE.json。后文迁移过程计数为历史记录。

P54 已加入 `studio/workspace/workspace-fingerprint.ts`（唯一项目指纹）和 `studio/workspace/workspace-transaction-receipts.ts`（审批绑定的事务身份与回执）。历史冲突、按身份补偿、ChangeSet 恢复对账及 broker attempt 隔离已通过定向回归；P55 已完成 transactions、history、changesets、asset-jobs 公开入口及状态归属迁移，旧服务入口已移除。下表为冻结目标，后续逐项记录为迁移历史，当前状态以本页首段及最新验收记录为准。

权威范围：R9 方案 1.3。机器清单：`docs/refactoring/ROUND-09-MODULE-BASELINE.json`。源码证据：`artifacts/r9-start-baseline/modules.json`（550 个 Studio 文件 SHA-256、静态运行时 import/export 边）；扫描器：`scripts/r9/scan-module-baseline.mjs`。排除 type-only 依赖。该扫描不涵盖字符串 IPC、工具注册或运行时加载，不作为无用代码删除的单独依据。

## 1. 五类命令冻结

以下只整理既有语义及输入/结果/错误契约，不添加新能力。五类合计 72 个命令，名称来自实际注册定义和 MCP 分派。asset.inspect/list 等同族依赖也纳入冻结清单，避免任务交接遗漏。

### history

`history.undo`, `history.redo`

### changesets

`change.apply`, `change.list`, `change.propose`, `change.propose_rollback`, `change.read`

### modelJobs

`model.build.cancel`, `model.build.result`, `model.build.resume`, `model.build.start`, `model.build.status`

### animationQueries

`animation.blend_tree.sample`, `animation.bone_lod.inspect`, `animation.bone_lod.preview`, `animation.bone_lod.read`, `animation.clip.trim_preview`, `animation.compress.preview`, `animation.constraints.preview`, `animation.constraints.sample`, `animation.dependencies`, `animation.describe`, `animation.events.preview`, `animation.events.query`, `animation.keys.preview`, `animation.layer_stack.edit_preview`, `animation.layer_stack.preview`, `animation.layer_stack.sample`, `animation.lod.preview`, `animation.lod.read`, `animation.lod.sample`, `animation.machine.edit_preview`, `animation.machine.preview`, `animation.machine.sample`, `animation.morph.migrate_preview`, `animation.morph.preview`, `animation.morph.retarget.preview`, `animation.morph.retarget.sample`, `animation.morph.sample`, `animation.preview`, `animation.query`, `animation.retarget.preview`, `animation.retarget.sample`, `animation.root_motion.query`, `animation.sample`, `animation.sample_batch`, `animation.skeleton.edit_preview`, `animation.skeleton.references`, `animation.sockets.preview`, `animation.sockets.sample`, `animation.validate`, `animation.weights.auto_preview`, `animation.weights.brush_preview`, `animation.weights.edit_preview`, `animation.weights.mirror_pairs`, `animation.import.inspect`, `animation.import.query`, `animation.import.preview_reimport`

### assetJobs

`asset.cancel`, `asset.estimate`, `asset.generate`, `asset.inspect`, `asset.inspect_candidate`, `asset.job_list`, `asset.list`, `asset.master_audio`, `asset.provider_health`, `asset.recommend`, `asset.regenerate`, `asset.register_tool_output`, `asset.resume`, `asset.retry`

ChangeSet 原生审批/拒绝/回滚和资产 approveAndRun/approveAndRetry/select/rejectCandidate 是受宿主权限控制的应用操作，不因统一入口自动注册成可由任意 MCP 调用的工具。完整名单见机器清单 hostOnly；权限主体仍由宿主提供。

## 2. 当前调用链与迁移归属

| 冻结源文件 / 入口                                                                                                                               | 目标公开入口                                                                                                         | 状态所有者、允许依赖与外部调用方                                                                                             | 动作 / 验收                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| workspace/studio-command-registry.ts 的 history 分支、applyApprovedFiles、undo/redo 与恢复逻辑；workspace/workspace-write-lock.ts               | studio/workspace/transactions/index.ts；studio/workspace/history/index.ts                                            | 事务持有写锁、事务身份、提交/补偿日志；history 持有游标。通过持久化端口访问磁盘，不依赖 UI/MCP。registry、ChangeSet 为调用方 | 提取原实现，移除原分支和重复状态；锁原语保留；P54/P55                 |
| workspace/studio-change-set-service.ts                                                                                                          | studio/workspace/changesets/index.ts                                                                                 | ChangeSet 状态和审批审计归该模块；依赖事务、校验和宿主授权端口；调用方为 Electron/MCP/完成流程                               | 同步更新所有调用后删除原文件，不保留转发；P54/P55/P56                 |
| workspace/studio-asset-job-broker.ts                                                                                                            | studio/workspace/asset-jobs/index.ts                                                                                 | job/attempt/取消归任务服务，凭据和 provider transport 注入；不读取 renderer 状态；Electron/MCP 调用                          | 移入领域目录，拆契约与执行，删除旧入口；P54/P55                       |
| workspace/studio-command-registry.ts 的五类分派、model/model-job-commands.ts、animation/animation-commands.ts 的入口部分                        | studio/commands/registry.ts；studio/commands/domains/{history,changesets,model-jobs,animation-queries,asset-jobs}.ts | 注册层只组合已类型化 handler；领域规则不回调总 registry。UI/MCP 接入同一命令契约                                             | 原总 registry 保留范围外命令，移除五类旧分派；领域算法保留原归属；P55 |
| runtime/runtime-session-service.ts；runtime/project-script-runtime.ts；registry runtime timer                                                   | studio/runtime/session/index.ts；studio/runtime/adapters/script-host.ts                                              | session 独占 tick、generation、事件、输入、快照；adapter 负责进程。UI/registry 只调会话；原生结果携带所属 generation         | 迁移状态与异步执行，删除旧同步等待路径；更新所有引用后删除旧文件；P56 |
| model/model-build-jobs.ts；model/model-import-preview-executor.ts；model/transient-preview-queue.ts；animation/animation-background-proposal.ts | studio/tasks/index.ts；既有模型/动画执行适配                                                                         | 调度层独占目标任务预算、队列和取消；算法不依赖队列，适配器调用算法。tick 顺序由 session 保持                                 | 保留算法和 worker，合并重复预算/生命周期；移除被替代排队逻辑；P56     |
| electron/renderer/Workbench.tsx 的 documents/buffers/savingPathsRef/documentGenerationsRef                                                      | studio/electron/renderer/features/documents/index.ts                                                                 | 文档切片独占 buffer、dirty/save revision 和关闭状态；消费注入的工作区命令与响应                                              | 提取四切片之一，移除 Workbench 对应双份状态；P57-01                   |
| 同文件 copilotPrompt/copilotMode/附件/会话动作                                                                                                  | studio/electron/renderer/features/copilot/index.ts                                                                   | 会话/项目绑定、发送/停止归 Copilot 切片；授权策略仍在应用层                                                                  | 提取，保留现有语义；P57-02                                            |
| 同文件 assetJobs/assetPanelRequests/预览与候选动作                                                                                              | studio/electron/renderer/features/asset-jobs/index.ts                                                                | 面板持有展示及请求生命周期，不持有权威 job/attempt                                                                           | 提取并释放请求/订阅；P57-03/04                                        |
| 同文件 settings/preferences/credentials 状态与设置动作                                                                                          | studio/electron/renderer/features/settings/index.ts                                                                  | 设置切片只持有编辑草稿和展示，持久化及凭据仍由 settings 服务拥有                                                             | 提取；P57-03/04                                                       |
| electron/contracts.ts、workspace/workspace-types.ts 中上述五类跨进程 DTO                                                                        | studio/contracts/commands/index.ts；studio/contracts/runtime/index.ts                                                | 只含序列化数据和类型，不 import 服务/React/物理库                                                                            | 按调用链提取，共享类型同步更新；范围外类型留原处；P55/P56             |

表内 current 文件省略的路径前缀均为 `studio/`。目标模块内部仅按需要创建 contracts/service/validation/repository/test 文件；公开 index 导出明确操作，不导出内部可变状态。不建设空壳通用插件系统。

## 3. 四组冻结循环与拆除方向

### C1

- `studio/model/control-mesh-build.ts:2` → `studio/model/model-geometry.ts`
- `studio/model/model-geometry.ts:663` → `studio/model/control-mesh-build.ts`

### C2

- `studio/model/model-build-jobs.ts:15` → `studio/model/model-authoring-service.ts`
- `studio/model/model-authoring-service.ts:18` → `studio/model/model-job-commands.ts`
- `studio/model/model-job-commands.ts:1` → `studio/model/model-build-jobs.ts`

### C3

- `studio/animation/animation-morph-retarget-resource.ts:8` → `studio/animation/animation-morph-resource.ts`
- `studio/animation/animation-morph-resource.ts:21` → `studio/animation/animation-morph-retarget-resource.ts`

### C4

- `studio/workspace/scene-authoring-service.ts:35` → `studio/animation/animation-node-layer-project-runtime.ts`
- `studio/workspace/scene-authoring-service.ts:37` → `studio/animation/animation-node-machine-project-runtime.ts`
- `studio/animation/animation-node-layer-project-runtime.ts:7` → `studio/animation/animation-project-runtime.ts`
- `studio/animation/animation-node-machine-project-runtime.ts:7` → `studio/animation/animation-project-runtime.ts`
- `studio/animation/animation-project-runtime.ts:12` → `studio/model/model-resource-service.ts`
- `studio/model/model-resource-service.ts:11` → `studio/workspace/scene-authoring-service.ts`

拆除方向：几何与控制网格共享低层数学/变换原语，不能反向依赖总构建入口；模型任务的静态工具契约与执行器分离，authoring 不经工具注册反向依赖自身；变形资源的基础解析与重定向组合分离；动画项目求值不得经 ModelResourceService → SceneAuthoringService 回到动画项目求值。资源读取、场景变更和数值求值分别持有接口，使用真实调用回归证明四组强连通分量消失，不能仅靠 barrel 转发隐藏循环。

额外观察：studio/animation/animation-root-motion.ts 与 studio/animation/animation-layer-root-motion.ts / studio/animation/animation-retarget-root-motion.ts 形成第五组运行时重导出循环。已登记在机器清单 deferredCycles，不计入原定四组，也不声称全仓无循环。若 P53-03 生成修复或后续目标迁移直接触及此组，可按所属条目说明附带变更；不另开无限消环工程。

## 4. 删除清单与保留项

- **迁移完成后删除整文件**：studio-change-set-service.ts、studio-asset-job-broker.ts、runtime-session-service.ts、project-script-runtime.ts 的旧路径；目标文件承接当前功能且全部调用方改用新入口后删除。不先删后补。
- **局部删除**：旧 registry 的五类分派/重复命令定义、Workbench 四切片的重复状态和实现、迁入调度层后的重复预算/队列实现。原文件其他功能仍使用时保留。
- **保留**：workspace-write-lock.ts/原子文件操作、当前审批审计、provider 错误和凭据保护、模型/动画算法与真实 worker、renderer 渲染资源管理、当前有意义的回归、原生 player/script-host。是否搬动不等于是否废弃。
- **无条件禁止的结项残留**：仅为旧调用方保留的 re-export/转发文件、旧命令别名、同一状态双写和新旧执行器两条常规路径。中间施工桥接如确有需要，必须列入本阶段删除清单，结项前移除。
- **逐项判定后删除**：上述目标文件中的历史格式分支、迁移兼容与废弃测试；P53 不凭关键词 legacy/version 批量判无用。实施条目需登记具体符号、调用/数据用途、当前项目处理方式和删除后的验证。

删除复核覆盖静态 import/export、MCP 工具表和 switch、Electron IPC/preload/contracts、package scripts、生成器入口、worker 路径、模板与示例中的命令字符串。静态扫描 0 个 import()/require() 站点不代表不存在 spawn/IPC/字符串路径。用户项目、外部资产、凭据与原有未提交修改不作为清理对象。

## 5. 后续物理接入影响表

| 位置                                | 是否需要改动                           | 边界                                                |
| ----------------------------------- | -------------------------------------- | --------------------------------------------------- |
| Game IR / DTO                       | 仅新增物理语义时                       | 稳定对象/组件 ID、版本校验；不得存引擎句柄          |
| commands / 领域规则                 | 新物理操作需要；同义替换不需要         | 既有 UI/MCP 传输、审批不绑定求解器                  |
| runtime session                     | 通用生命周期明确后不因同义替换改写     | 固定 tick、有序输入、事件和快照归属；新语义单独设计 |
| compute adapter / 未来 PhysicsWorld | 需要                                   | 求解器资源创建、推进、查询、销毁及 ID 映射          |
| UI                                  | 新配置或调试显示需要；换同义后端不需要 | 只读语义投影，不引用求解器内部对象                  |
| 存档/回放                           | 后端版本或结果语义变化需要             | 明确拒绝不支持版本，不承诺跨求解器逐位一致          |

本轮不实现完整物理引擎，也不抽出全部 physicsStep。P58-03 通过既有计算 mock 替换证明实际改动预算，此表不替代该演练。

## 6. 迁移执行与回退

迁移次序服从 P54 一致性修复 → P55 命令和依赖 → P56 调度/计算 → P57 UI → P58 演练。每条链路先更新公开契约和真实调用方，再删除旧实现，运行对应验证后更新本表实际路径。P53-05 负责登记可恢复的源码/数据快照及精确回退命令，当前 files.json 只是指纹，不是备份。不得用 git reset 覆盖现有未提交工作。

本表冻结责任边界和目标入口；实施中辅助私有文件的合理拆分无需扩展范围，但要记录实际落点。新增领域、删除当前产品能力或降低验收条件必须按 R9 变更规则处理。

## P55-01 当前实现状态

`studio/contracts/commands/index.ts` 已作为纯 DTO 导出入口，内部按 changesets、asset-jobs、model-jobs、history 分文件；24 个 DTO 与 6 个输入类型具有唯一声明，50 个当前调用方直接引用。旧 service/broker/model-job 文件不再转导出已迁走的类型。动画查询、完整命令结果/错误映射和领域注册表仍待完成；没有把此中间状态认定为五类命令契约验收。

P55-01 后续进展：`animation-inputs.generated.ts` 覆盖冻结 46 条动画输入；`animation-queries.ts` 持有跨进程 request/progress，旧 Electron 位置不转导出。`model-jobs.ts` 持有五命令输入/结果映射与公开任务摘要。命令结果/错误全集及领域分派仍未验收；生成器运行时读取既有 schema，契约本身不导入服务或计算实现。

共享错误封装已迁到 `commands/result.ts`，旧 Electron IpcResult 声明移除，30 个当前调用方改用 CommandResult。asset-jobs/changesets/model-jobs 共 24 条命令已有输入/结果映射；ChangeSet 摘要是显式传输投影。动画结果、历史命令和领域分派仍为在途，当前模块不能声明完成稳定化。

后续历史 undo/redo 映射已补齐，四类共 26 条；历史执行返回 void，快照仍归 workspace 适配器。`commands/animation-results.ts` 新增公共源预览与项目依赖 DTO，依赖解析器及源预览实际返回值接受类型检查，六处派生预览移除宽泛结果断言。其余动画结果及五类领域分派尚未完成，P55-01 继续在途。

P55-01 已完成：`commands/animation-command-results.ts` 覆盖 46 条动画结果并约束实际返回点；`commands/studio-commands.ts` 汇总五类 72 条命令输入、结果及共享错误响应。DTO 是独立传输契约，只引用同层数据类型；命令执行器负责验证和计算。统一分派、服务路径迁移与异常归一化待 P55-02/03，旧运行时入口当前仍在，不能声明目标子模块全部稳定。证据为 `artifacts/r9-p55-command-contracts.json`。

## P55-02 当前迁移状态

后续增量：`commands/domains/changesets.ts` 已注册五条命令，总计三类 12 条；MCP 主 switch 的原业务分派移至领域 handler，`server/change-command-adapter.ts` 保留摘要与创建关联投影。Electron 原生权限操作保持独立，工具 apply 需要宿主注入授权能力。当时动画与资产领域分派尚未完成；最新状态见下文。

资产增量：`commands/domains/asset-jobs.ts` 注册 14 条命令并持有 bridge 的 12 条工具白名单；MCP 与 Electron broker 的重复分派和 kind 解析器已移除。桌面列表/估价/取消/运行/重试/重新生成通过同一领域入口，human/codex 授权能力由宿主注入，提交与候选审查仍为宿主操作。调用者不能通过命令参数携带凭据或 Goal 归属。该增量达到 26/72 条领域分派；仅表示分派数量，不改变 30 项验收分母。历史 audio 别名仍在既有 broker 兼容处理中，须在目标链路清理阶段明确处置，不能据此声称已移除全部兼容代码。

- `commands/registry.ts` 提供按命令关联 parse/input/result 的领域注册表；history/model jobs 分别位于 `commands/domains/history.ts`、`model-jobs.ts`。workspace 适配器保留快照投影和写锁，在历史 handler 执行前刷新日志并恢复 pending；history 状态及事务实现尚未提取到最终目录。
- 旧 `model/model-job-commands.ts` 删除，静态工具描述归 `contracts/commands/model-job-schemas.ts`，authoring 不再为读取协议而加载构建任务执行器。扫描证据 `artifacts/r9-p55-domain-module-scan.json` 中 C2 已消失；其余三组目标循环未消除，P55-04 不勾选。
- `workspace/changesets/index.ts` 和 `workspace/asset-jobs/index.ts` 已承接原服务；119 个源码/检查文件更新引用，旧文件均删除，无兼容转发。broker 的相对音频检查器路径随目录深度修正，解析位置不变。此阶段只改变服务位置，尚未宣称其内部依赖已全部收敛。
- 五类领域分派已落地；跨传输完整语义验收和 transactions/history 状态提取仍在 P55-02/03 范围内。源码路径迁移证据为 `artifacts/r9-domain-layout-zeSOt9/result.json`；编译等价检查仅证明本次迁移，不作为后续业务实现必须字节不变的常规门禁。

动画增量：`commands/domains/animation-queries.ts` 注册 46 条查询，43 条核心 handler 调用既有底层计算，3 条导入查询通过宿主端口执行；`animation/animation-query-schemas.ts` 保存发现信息与静态 schema。旧 animation-commands.ts 删除，19 个调用方更新，workspace、后台 worker 和 MCP 共用领域入口，原有异步查询选择保留。72 条注册与冻结清单一致，47 个无效参数断言在读取/执行前拒绝，真实 worker 与重导入回归通过；证据汇总为 `artifacts/r9-p55-animation-domain.json`。该增量不替代 P56 的冻结快慢调度验收，P55-02 继续在途、总计 11/30。

## P55-02 验收与状态归属

上述在途记录保留为迁移历史；当前五类领域分派及事务/历史状态提取均已完成。transactions/index.ts 独占工作区写锁入口、基线/文件版本守卫、文件原子替换、pending 日志、持久化回执与补偿/恢复编排；history/index.ts 独占历史文件、条目和游标，通过 transactions/persistence.ts 原子持久化。registry 为调用适配器，业务候选验证作为显式端口注入，已无重复历史/pending 状态或恢复算法。公共 workspace-path.ts 提供唯一项目路径校验。证据 artifacts/r9-p55-domain-migration.json；新增依赖无循环。当前 12/30，下一项 P55-03。

P55-03 在途：electron/command-handler.ts 承接可信 renderer 校验和统一结果包装；electron/asset-broker-http.ts 承接安全 broker HTTP 认证、活动项目和请求大小校验。main 只注入当前项目、临时令牌及业务分派端口。实测证据 artifacts/r9-p55-host-authority.json；业务授权仍归 ChangeSet/asset 服务，未宣称完整权限矩阵已验收。

P55-03 已验收：commands/host-contexts.ts 统一正式 UI 上下文构造与 broker 业务分派，权限能力由宿主闭包注入；五类矩阵见 docs/testing/ROUND-09-COMMAND-PARITY.md，证据 artifacts/r9-p55-command-parity.json。旧在途记录保留时间顺序，不代表当前仍未完成。

P55-04 在途：C1 的 triangulate 从 model-geometry.ts 移至 polygon-triangulation.ts，control-mesh-build.ts、model-geometry.ts、model-obj-geometry.ts 更新直接引用，无旧导出。control-mesh-build 到 model-geometry 只剩类型依赖。artifacts/r9-p55-c1-cycle.json 和 r9-c1-module-scan.json 证明 C1/C2 已消失；C3/C4 仍待处理，不宣称全仓无循环。

P55-04 已验收：C3 场景编排改由 animation-scene-morph-resource.ts 向基础资源及重定向资源单向依赖；C4 动画运行时使用 model-material-inputs.ts/model-resource-read.ts，移除对含编辑功能的 ModelResourceService 依赖。旧导出/方法移除，现有调用同步更新。四组目标 SCC 均消失，证据 artifacts/r9-p55-cycle-removal.json。范围外 root-motion 循环仍列为已知项，后续边界门禁不得将其误计为本轮新增或四组未清除。

## P55-05 完成：依赖门禁与接入说明

九条规则覆盖契约纯度、注册基础、领域与宿主隔离、状态归属、几何/资源/形变单向依赖以及四个退役入口。TypeScript 模块解析覆盖别名、重导出、字面量动态导入及类型引用；十三组正反例证明越界、间接耦合、未解析/计算导入和运行时循环可检出。类型边参与依赖规则而不参与运行时 SCC；范围外既有 root-motion 循环只允许原四条边，不允许扩大。

门禁发现资产 broker 对总 registry 的值导入实际只用于类型，已改为显式 import type，解除运行时间接耦合。资产真实领域回归（注入 HTTP fixture 四次）、TypeScript 和定向 lint 均通过。新增接入说明 docs/refactoring/ROUND-09-COMMAND-EXTENSION.md，边界规则 docs/refactoring/ROUND-09-DEPENDENCY-RULES.json；常规检查已接入 validation 清单。汇总 artifacts/r9-p55-boundaries.json，边界证据 artifacts/r9-dependency-boundaries-y7djGT/result.json。

P55 五项完成，总计 15/30；当前 P56-01。P56/P57 模块规则随实现补齐，三次扩展预算尚待 P58 实测，不能以接入文档替代演练；已登记的旧打包协议检查失败仍待 P58 修正，不豁免结项。

P56-01 在途：tasks/admission.ts 实现独立于执行器的纯准入策略，持有身份、队列、优先级、预算和停止/释放状态转换。调度时间作为参数传入，不依赖模拟 tick 的时钟。依赖门禁只允许它引用契约，禁止载入宿主或算法。九组策略回归见 artifacts/r9-task-admission-GikFOc/result.json；跨宿主协调、公开 tasks/index.ts、真实执行器接入尚未完成，当前模型/预览各自预算尚未移除，不能认为已形成稳定调度模块。取消请求与实际释放分离，后续适配器必须在 Worker termination/子进程 close 后才能释放额度。

后续增量：tasks/index.ts 公开 TaskCoordinator、TaskExecution、ScheduledRequest/Task 及 serveTasks；admission.ts 为私有可变状态实现，不从公开入口导出。coordinator.ts 负责任务与资源生命周期，transport.ts 负责有界本地协议与连接 owner 绑定，算法执行与权限投影由宿主注入。真实双客户端进程及 Worker 证据 artifacts/r9-task-transport-f9WNUA/result.json，生命周期证据 artifacts/r9-task-coordinator-vBgABV/result.json。尚未完成生产客户端、单实例发现/启动与原四链路接入，因此稳定子模块验收仍待 P56，旧执行器预算当前保留至接入成功后删除。

客户端增量：tasks/client.ts 已实现并从 index.ts 导出正式连接 API，测试子进程改用它。回执与立即结果同包、断线和错误结构都有回归；证据 artifacts/r9-task-client-A4SbTr/result.json、artifacts/r9-task-transport-70r3LN/result.json。共享服务启动/发现、生产调用方和算法适配仍未接入，状态保持在途。

发现增量：tasks/discovery.ts 原子发布共享令牌、规范化服务身份、复用已有连接并约束启动重试；index.ts 导出 discoverTaskService。启动适配器和独占本地 endpoint 注入，上层负责已注册计算服务的组合；算法不能进入 tasks 模块。Windows 实际启动竞争/复用/服务退出再启动/令牌损坏/启动失败证据 artifacts/r9-task-discovery-UdVs4i/result.json。生产组合尚待接入，不视为稳定调度模块验收。

真实计算增量：runtime/compute-service.ts 是注册适配器组合点，compute-service-host.ts 是独立进程入口，model/model-task-adapter.ts 校验纯计算载荷并调用原模型执行器。model-build-executor.ts 明确分离 result 与 closed，无法确认终止时保留额度；model-build-jobs 的缓存分支同步补齐无需资源的关闭回执。构建入口已登记，源码与隔离构建进程验证通过，证据 artifacts/r9-compute-model-DI7Sbn/result.json、artifacts/r9-compute-service-host-O7eFcY/result.json。当前应用调用点仍使用原路径，下一步迁入共享服务后再移除原本各自的并发预算，不保留两套正式调度入口。

当前模型调用迁移：ModelBuildJobs → model-scheduled-build.ts → runtime/compute-client.ts → tasks 客户端/共享服务 → model-task-adapter.ts → 低层 Worker。原 Worker 的两任务并发限制已删除；ModelBuildJobs 只保留 18 个本地生命周期的持久化/内存背压，执行并发由共享服务独占。远端 released 回执使持久任务在资源关闭后才结束跟踪。证据 artifacts/r9-model-job-service-kZbqpb/result.json。其他三类慢链路与打包调用路径仍待迁移/验证；前述尚未迁移记录为历史状态。

当前动画查询迁移：startAnimationQuery → compute-client → 共享服务 → animation-task-adapter → startAnimationQueryWorker。animation-task-input 负责纯载荷校验，compute-identity 统一模型/动画项目身份。TaskProgress 只传阶段值，协调器持有进度订阅并随任务释放；取消和回调失败不会提前释放计算额度。原动画查询独立两槽限制已移除，其余导入/资源预览仍待迁移。源码证据 artifacts/r9-animation-query-service-KO1hkT/result.json，当前隔离构建调用证据 artifacts/r9-animation-query-bundle-Nhjqyk/result.json；模型构建调用的先前证据 artifacts/r9-model-job-bundle-ph24YU/result.json。runtime/ChangeSet 迁移、四链路混合性能与完整退出场景仍待验证，模块状态仍在途，15/30。

runtime/adapters/script-host.ts 已建立可取消异步原生进程边界，持有进程与有界输出，不持有会话状态；TaskExecution.closed 仅在进程 close 后成功。生命周期证据 artifacts/r9-script-host-d8IVAF/result.json 使用真实 Node 子进程验证，不替代原生游戏结果回归。目前未接入 ProjectScriptRuntime，旧同步原生等待须在会话异步迁移时删除，不保留为最终兼容入口。

实际接入增量：ProjectScriptRuntime.run → adapters/script-host，原生 spawnSync 分支已删除；RuntimeSessionService 持有代次、当前推进及 AbortController，停止/重启隔离旧结果，定时器跳过正在执行的 tick。重计算命令通过 executeAsync → #executeRuntime；同步文件事务入口保留其原写锁语义。ChangeSet.test 异步完成后在事务锁内比对原状态/项目指纹，防止迟到测试覆盖回滚。当前调用方与拒绝断言同步迁移。八项汇总证据 artifacts/r9-runtime-migration-MGzODk/result.json；解析/编译/投影尚未移出调用进程，runtime 共享预算与最终 session/index.ts 迁移仍待完成，因此不宣称 P56-02 已验收。

当前运行链路：ProjectScriptRuntime.run → compute-client → 共享协调器 → RuntimeTaskPool → runtime-compute-worker → RuntimeComputation；Worker 的原生执行消息由池内适配器转交 script-host，服务持有进程关闭回执。解析/编译/投影随 run 移入 Worker，输入、tick、generation 和会话状态仍由 RuntimeSessionService 持有。RuntimeTaskPool 最多保留两个缓存 Worker，空闲不消耗执行槽；服务关闭必须终止缓存 Worker。公开 TaskExecution.closed 的释放证明包含“缓存 Worker 已空闲且所有原生子进程已关闭”，不能以结果消息替代该证明。显式 compile/startupScene/projectRevision 的进程内检查和最终 session/index.ts 路径仍待收尾。

当前证据：artifacts/r9-runtime-computation-GyjqlI/result.json、artifacts/r9-runtime-migration-qiSfeJ/result.json、artifacts/r9-runtime-bundle-pG0ksj/result.json。运行计算只有一份 RuntimeComputation 算法实现，公开入口不回退本地 run；原生可执行文件仅由已安装路径或可信服务组合选择。服务强制退出回收、四链路性能与完整项目生命周期仍待 P56 验证，保持 15/30。

提案增量：proposeAsync → registry.prepareChangeSetProposal → changesets/preview-task → 共享 changeset 队列 → startChangeSetPreviewWorker → prepareProposal。原动画专用提案实现改为通用 kind，算法未复制；副本归父执行器，关闭确认包含副本清理。workspaceFingerprintAsync 用于等待阶段的可取消复核，同步 fingerprint 继续用于提交锁内。当前 Studio 领域入口与 MCP 直接提案调用已迁入；同步 propose、资产候选选择及反向提案尚待迁移，通用预计算仍暂复用 model-import-preview-worker，最终文件归属未完成。证据 artifacts/r9-changeset-preview-bpS3Gj/result.json、artifacts/r9-changeset-domain-qm9AA2/result.json，保持 P56 在途、15/30。

资产选择增量：asset-jobs.select → changesets.prepareProposalAsync → 共享预计算；回到 owner 后比对任务版本，再由 persistPreparedProposal 消费服务内准备凭据并保存提案，随后关联审核与任务。等待期间只操作任务副本，旧返回不能覆盖新决定，也不能留下未关联提案。WeakMap 仅属于服务内生命周期，不进入外部 DTO；调用者变更返回对象不能变更私有提案快照。当前调用方已迁移，证据 artifacts/r9-asset-selection-nzczxF/result.json。同步 propose 公共入口和反向提案仍待收拢，维持 P56 在途。

公共入口收拢增量：propose/proposeRollback 统一返回 Promise，并通过 prepareProposalAsync → registry.prepareChangeSetProposal → 共享 changeset 队列准备；不保留 proposeAsync 别名或同步公共提案实现。反向标记仅进入内部计算协议，原有 proposalHash 守卫、审核与事务应用继续有效。prepareProposal 是唯一 worker 内算法，通用 worker 的最终模块归属仍待整理。当前调用方和异常断言已迁移，证据 artifacts/r9-proposal-async-migration.json；15/30 不变。该证据另登记历史性能脚本与冻结哈希不符，P56 性能验收前须解决，未修改历史期望值。

性能复核增量：历史 runner 已由两份匹配原始哈希的备份确认并恢复；证据 artifacts/r9-baseline-integrity-restored.json 更正前次迁移未修改它的错误判断。scheduling-fixture.mjs 验证并复制四份冻结项目，新 runner 使用当前共享入口。四链路实测均未通过，证据 artifacts/r9-scheduling-performance-dlDs7z/result.json；快读 snapshot → #listFiles 仍同步 spawnSync git status，十次诊断见 artifacts/r9-snapshot-profile-FiqRwb/result.json。该路径属于 P56 快慢隔离收尾，须保留真实 Git 状态更新语义并消除主线程等待后再验收，不新增业务或改变 30 项分母。

快读增量：workspace-git-status.ts 归工作区 owner，独占派生 Git 注释、在途进程与关闭控制；querySnapshot 是正式异步快照读取，完成后不缓存查询，合并的调用者获得独立 DTO。snapshot 只组装 owner 状态，Git 注释取最近读取结果，不能作为写入授权。Electron 快照/命令结果与 MCP 文件列表接入 querySnapshot；#listFiles 不再启动同步 Git。快照语义证据 artifacts/r9-workspace-query-DwJvtB/result.json，四链路快读负载证据 artifacts/r9-scheduling-performance-GXw93K/result.json。真实 Electron 延迟与完整生命周期仍待验证，保持 15/30。

进程生命周期增量：compute-service-host → compute-process-guard → 固定 studio-compute-guard 原生入口。Windows 守护持有唯一 kill-on-close Job Object 与服务进程句柄，服务先等待绑定成功再接受任务；故障清理由 OS 句柄生命周期触发，不依赖业务回调。compute-native-path 属可信安装组合层，guard PID 不进入任务协议。FFI 局限于新增 OS 适配器的 Windows 模块，其他 Rust crate 的 unsafe forbid 未修改。构建/打包清单加入守护程序；实际打包发布未执行。证据 artifacts/r9-compute-process-guard-p0yBvM/result.json、artifacts/r9-compute-service-crash-B1ttht/result.json、artifacts/r9-runtime-bundle-dOF0pe/result.json。硬退出后临时目录仍待恢复，Unix 对应保障亦未宣称完成，P56 保持在途。

临时资源恢复增量：compute-scratch.ts 归计算服务 owner，路径固定在安装对应的私有服务目录中。transport.initialize 只在绑定端点成功后执行，完成前暂停连接读取；compute-service-host 在该边界核验和恢复副本，再设置服务自己的临时目录。端点竞争失败方不执行恢复，未知内容和错误归属使启动失败；所有权记录以 pending→rename 发布，可恢复发布中断。任务载荷不能选择私有根或清理范围。证据 artifacts/r9-compute-scratch-vbW3kJ/result.json、artifacts/r9-compute-service-crash-go3Yrv/result.json；正式服务硬退出后由下一次启动清理实际遗留副本，保留项目和无关文件。下一步为四链路共享预算联合验收；阶段计数仍为 15/30。

## P56-01 当前模块归属

studio/tasks/index.ts 是共享调度公开入口；admission 独占准入、队列和优先级状态，coordinator 独占执行/取消/实际释放生命周期，transport 绑定连接 owner，client 拥有连接及在途请求，discovery 负责可信私有端点发现。调度层不包含领域算法。runtime/compute-service.ts 是四种计算适配器的唯一服务组合点，compute-service-host.ts 是独立进程入口，compute-client.ts 供领域调用方接入；Windows 子进程树和服务临时副本分别由 compute-process-guard 与 compute-scratch 管理。

当前聚合证据 artifacts/r9-p56-shared-scheduler.json 验证四链路真实共享预算、优先级、背压及取消释放。总计 16/30；P56-02 至 P56-05 的最终领域文件归属、会话生命周期与 Electron 门禁仍在范围内，不能将调度模块验收等同于整个计算层结项。

## P56-02 在途：runtime 会话入口收拢

studio/runtime/session/index.ts 统一公开 ProjectScriptRuntime、RuntimeSessionService 及相关类型；project-runtime.ts 负责应用侧计算调用，session-service.ts 独占 tick、generation、输入、事件、快照与在途取消。两个旧文件已删除，62 处当前引用及证据路径已迁移，不保留兼容转发；冻结历史调度脚本原样保留。

新增入口依赖门禁阻止模块外直引私有实现，并禁止会话模块通过中间导出依赖 Electron、server 或工作区注册表。入口消费者规则不宣称拥有全仓源码，因此不把正常 CSS 导入当作未解析代码；原受管模块的解析和动态导入检查保持。13 条规则、16 项断言通过。

证据 artifacts/r9-session-entry-migration.json：八项 runtime/调用方回归、隔离构建调用、类型检查与定向 lint 通过。当前 16/30，P56-02 尚未勾选；下一步迁出 start/exportInputLog/hotReload 中的修订、启动场景和编译同步检查，复核异步期间 generation/输入录制的状态提交，再完成确定性验收。显式构建调用方的同步 compile 需同时审查迁移范围，不能以文件移动替代计算隔离。

## P56-02 在途：启动准备与输入记录修订检查异步化

prepareSession 把启动场景读取及全项目 revision 计算送入原 runtime 共享队列/Worker；会话独占准备期间的 AbortController、实际结束等待和 generation 提交守卫。暂停发生在准备期间会保持暂停；准备完成前输入明确拒绝，避免先接受再被初始状态覆盖。启动失败释放在途归属，替换会话等待旧准备结束，旧结果不能启动新 Tick。

projectRevision 公共方法统一返回 Promise，exportInputLog 在共享 Worker 计算修订，并在返回后核对 generation、sequence 和暂停状态。等待期间新增输入导致检查点冲突，停止导致旧导出失效；不会把旧输入记录写入新会话。registry 与 MCP 导出分派同步改为 executeAsync，原同步入口明确要求异步调用。计算后保存内容寻址的派生记录，审批和游戏权威数据语义不变。

九项定向场景 artifacts/r9-runtime-preparation-z3uA6I/result.json 已通过，包括真实 Worker、取消/替换/暂停、非法 operation、显式 scene、导出竞态与真实 registry 落盘；该检查加入结项必需门禁。八项原有回归 artifacts/r9-runtime-migration-1Uul4Z/result.json 通过；随后补充的准备暂停守卫由上述定向场景及隔离构建 artifacts/r9-runtime-bundle-fpEpD9/result.json 验证。TypeScript、定向 lint 和依赖门禁 artifacts/r9-dependency-boundaries-hIHBgs/result.json 通过。

当前仍 16/30，P56-02 未勾选。下一步迁出 hotReload/显式 compile，核对 build 调用方的异步传播；公开 startupScene 的独立调用仍同步，需要一起收拢。输入记录读取等相关同步校验还需按目标调用链核对，不能把本增量解释成所有 runtime 编排均已退出同步计算。未运行发布或安装，未重启用户 Studio。

## P56-02 在途：共享编译与热重载

ProjectScriptRuntime 已移除本地 RuntimeComputation 实例；compile、startupScene、prepareSession、projectRevision 与 run 均走同一个受预算约束的 runtime Worker。session 对算法仅保留 type-only 引用，新增依赖断言禁止重新加载本地算法。热重载编译纳入会话在途归属，停止会取消并拒绝迟到结果，编译失败恢复原状态，编译期间暂停保持；restart-authoritative 仍按原规则重建权威状态，preserve-presentation 保持 Tick。

构建服务及现有 Electron、MCP、检查脚本调用方同步改为 await 编译/构建结果，不保留同步兼容入口。新增同服务 BUILD_BUSY 守卫，以及编译后输出前的完整修订复核；失败释放构建归属，已有输出文件逐字节保持。构建夹具原本带有 out，检查已改为前后完整清单与哈希比对，没有删除旧产物来制造通过。本项只验证隔离的构建前置逻辑，未运行完整发布、安装或实际用户项目打包。

证据：artifacts/r9-runtime-compilation-wYhDox/result.json 七组共享编译/热重载/构建前置检查；artifacts/r9-runtime-preparation-AXezqU/result.json 九组准备/导出检查；artifacts/r9-runtime-migration-VVi82q/result.json 八项既有回归；artifacts/r9-runtime-bundle-CTWLM2/result.json 隔离构建调用；artifacts/r9-dependency-boundaries-JIA7nd/result.json 13 条规则、18 项断言。P23 持续会话/共享投影检查、TypeScript 与定向 lint 通过。冻结历史调度脚本 SHA-256 保持原值。

当前仍 16/30；P56-02 尚待 replay/input-log 目标调用链中的同步校验核对及最终验收汇总。构建中其他文件整理/打包操作没有被宣称为整条后台构建任务；不扩展本轮为全仓构建系统重写。

## P56-02 完成：runtime 计算隔离与稳定会话入口

聚合验收 artifacts/r9-p56-runtime-isolation.json 核验七份通过证据及其当前源码哈希。runtime/session/index.ts 是统一应用入口，session-service 独占 Tick、generation、输入、事件、快照和在途生命周期；project-runtime 只提交共享计算，不再创建本地算法实例。旧 project-script-runtime.ts 和 runtime-session-service.ts 已删除。准备、编译、启动读取、完整项目 revision、输入记录校验及 Tick 计算均在受预算约束的 Worker 内执行；原生等待由进程适配器异步处理，关闭回执控制资源释放。

本次补齐 input-log 读取的 Worker 校验和工作区关闭取消，保留缺失、篡改与版本冲突拒绝；registry/MCP 当前调用方已迁移。收口审查另移除了 runtime.start/test.run/runtime.run_replay 与 step_tick 的两条旧格式同步内核运行回退及其专用结果投影；不支持的 Scene 版本现在明确拒绝。只用于旧格式行为的历史证据不代表当前支持承诺，P58 清理核对时继续区分历史记录与当前门禁。

13 项回归 artifacts/r9-runtime-migration-rl6A71/result.json 全通过，包括 P23 连续会话、P24 物理事件、P30 生命周期/有界推进、编译缓存、异步竞态、输入记录、热重载及 ChangeSet 隔离。真实 Worker/原生语义与取消证据 artifacts/r9-runtime-computation-vYHFH5/result.json，隔离构建 artifacts/r9-runtime-bundle-Qj5Cav/result.json，依赖门禁 artifacts/r9-dependency-boundaries-2uDt7W/result.json。TypeScript 和定向 lint 通过。

四条冻结性能场景 artifacts/r9-scheduling-performance-reih2g/result.json 全通过；runtime p95 91.67ms、最大 113.04ms，ChangeSet 87.58/92.14ms，模型 78.38/87.51ms，动画 79.11/81.55ms。冻结夹具和原始基线脚本哈希未改变。这是快照读延迟证据，不能替代 P56-05 的真实 Electron 输入与项目切换检查。

P56-02 勾选，总计 17/30（57%），P56 2/5；下一项 P56-03。普通 replay/test 定义的小型读取仍在编排层，构建的其他文件整理与打包不在本项重写范围。P56-03/04 计算文件归属及 P56-05 完整生命周期门禁继续保留；未发布、安装或重启用户 Studio。

## P56-03 在途：ChangeSet 预计算归属迁移

通用提案从 model-import-preview-worker/executor 移到 changesets/preview-protocol.ts、preview-worker.ts 和 preview-executor.ts。preview-task 只依赖本领域协议与执行器，模型 Worker 的 changeset-preview 分支和原通用执行函数已移除。独立 changeset-preview-worker 构建入口已登记，隔离构建确实执行当前提案链路，不保留旧路由转发。动画专用审批等非通用提案处理仍在原领域路径，本次没有顺带改变审批提交语义。

runtime/adapters/preview-process.ts 是双方共用的进程原语，仅依赖 Node 子进程和 URL；不持有领域队列、模型算法或 ChangeSet 状态。身份、结果匹配与错误解码由领域适配器提供；计时、输出上限、取消和 close 回执由原语负责。ChangeSet 执行器独占新建临时副本目录，closed 必须包含进程关闭及副本删除；清理失败不能提前释放共享槽位。模型原有局部预算计数保留在模型适配器，并在返回结果前完成计数释放。

证据：普通提案哈希/文件差异、无审批应用、取消清理与基线冲突 artifacts/r9-changeset-preview-InU9tq/result.json；领域提案/反向提案和审批回归 artifacts/r9-changeset-domain-VfF7dU/result.json；通用进程 12 项生命周期 artifacts/r9-preview-process-x1eUyZ/result.json；动画后台及审批/回滚/取消 artifacts/p48-animation-background-T1p08Y；模型 P37 resource-preview 门禁通过。已中止的模型请求优先返回取消且不占槽位的定向检查通过。

独立构建调用 artifacts/r9-runtime-bundle-AAG7yi/result.json，以及实际服务强制退出、重启回收副本 artifacts/r9-compute-service-crash-HHuHfn/result.json 通过。依赖门禁 artifacts/r9-dependency-boundaries-zVgbfl/result.json 为 15 条规则、20 项断言；禁止进程原语载入领域实现，也禁止 ChangeSet 预览重新依赖模型 Worker/执行器。TypeScript 通过，抽取时出现的 unbound-method lint 已修复，最终定向 lint 通过。

进度保持 17/30。P56-03 还需以当前归属汇总提案、反向提案及事务固定回归，复验冻结性能后验收；不得把文件迁移直接当成完成。冻结历史基线脚本未改，未发布、安装或重启用户 Studio。

## P56-03 完成：ChangeSet 提案计算归属

通用提案协议、Worker 和执行器归 workspace/changesets，模型预览 Worker 中的 ChangeSet 分支与旧执行入口已移除；共享进程原语只持有子进程生命周期，不依赖领域服务。主进程保留一次性、不可由调用方修改的准备句柄，以及审批、审计、权威落盘与恢复。请求取消或所属项目关闭后，即使 Worker 已完成，也不得保存该句柄。

验收证据 artifacts/r9-p56-changeset-isolation.json：八组当前调用方和固定事务回归通过（r9-changeset-migration-WJGlVI）；24 项进程生命周期检查通过（r9-preview-process-E9tkzx）；隔离构建（r9-runtime-bundle-NLtEMY）、Windows 服务崩溃及启动前临时目录恢复（r9-compute-service-crash-TqBtMU）、15 条依赖规则与 20 项断言（r9-dependency-boundaries-bUla3Y）通过，聚合源码哈希核对通过。类型检查及定向 lint 通过。

复验曾发现模型预览包装器先发送 closed、后完成 result 的竞态，记录保留在 artifacts/r9-scheduling-performance-EwkpAY。现已调整为结果及计数清理完成后确认关闭，并加入成功/失败重复回归；未豁免失败。重新执行冻结性能场景（r9-scheduling-performance-gEk2Ms），runtime / ChangeSet / model / animation 的快速查询 p95 为 75.74 / 84.53 / 79.21 / 77.43 ms，最大值 93.54 / 111.49 / 82.35 / 83.31 ms，均通过 100/250 ms 门槛。冻结历史脚本和输入未修改。

P56-03 勾选，总计 18/30（60%），P56 3/5；下一项 P56-04。本项只迁移提案慢链路，不宣称普通审批/物化和所有文件 I/O 均已异步化；P56-04 的 3D 计算责任、P56-05 的完整 Electron 与项目生命周期仍待验收。未发布、安装或重启用户 Studio。

## P56-04 完成：模型与动画计算责任

模型构建保持 ModelBuildJobs → model-scheduled-build → 共享服务 → model-task-adapter → model-build-worker 的单一路径；持久任务、缓存和发布归 jobs，数值几何运算归 Worker。动画后台查询的公开入口迁入 animation/animation-query-client.ts，固定进程执行器为 animation-query-executor.ts，入口为 animation-query-process.ts；算法仍在 animation-query-worker.ts，进度由注入回调报告，不再直接发送进程消息。原 model-import-preview-executor 的查询导出和 model-import-preview-worker 的查询分支删除，不保留转发。动画基础设施错误使用 ANIMATION_QUERY_*，领域诊断与 details 保留；调度预算仍由共享服务独占。

源码与构建后的真实动画查询通过（r9-animation-query-service-1P8f5Y、r9-animation-query-bundle-RlVisU），覆盖只读结果、修订保护、取消、超时、进度回调失败与迟到拒绝；模型任务源码及构建调用通过（r9-model-job-service-6eKcbB、r9-model-job-bundle-zFqISG）。依赖规则增至 18 条，23 项正反断言通过（r9-dependency-boundaries-yND8mI），禁止计算层反向依赖编辑/宿主、动画查询重新借用模型预览执行器，以及客户端经中间文件载入算法。

混合调度证据 r9-production-scheduling-nmeLvV：峰值两槽、16 个等待任务完成、取消回执 2.01 ms、停止 30.38 ms。冻结性能 r9-scheduling-performance-ahmgtC：runtime / ChangeSet / model / animation 的快速查询 p95 为 80.65 / 92.96 / 78.96 / 80.26 ms，最大值 87.54 / 132.95 / 85.30 / 92.45 ms，全部通过。冻结历史脚本与资产未改；性能运行器只更新当前动画入口。类型检查和定向 lint 通过。

聚合证据 artifacts/r9-p56-model-animation-isolation.json，源码哈希核对通过。总计 19/30（63%），P56 4/5；下一项 P56-05。此验收对应冻结的模型构建任务与动画后台查询，不宣称其他编辑校验、导入审批或瞬时资源预览均已迁入共享调度。完整项目切换/关闭和真实 Electron 生命周期仍需 P56-05 验证；未发布、安装或重启用户 Studio。

## P56-05 在途：模型构建绑定工作区生命周期

核对发现 registry.dispose 已取消 runtime、ChangeSet 和动画工作，但 ModelBuildJobs 没有接收工作区寿命，关闭后仍可能完成缓存/状态写入。现由 modelJobCommands 将 registry.lifetimeSignal 传至任务所有者；abort 立即请求停止，结果持久化在锁内重新检查所有者，缓存命中的完成路径同样受保护。监听器随该次任务结束释放；关闭其他工作区实例不会按项目批量取消不属于它的任务。已关闭实例不能提交或恢复，重新打开后的新实例仍可显式恢复下一 attempt。

证据 artifacts/r9-p56-model-owner-lifetime.json：r9-model-workspace-lifetime-XyhDci 六项关闭/缓存/恢复/归属断言、现有模型任务回归 r9-model-job-service-esPvgP、构建调用 r9-model-job-bundle-Jod64y 均通过，源码哈希匹配。类型检查与定向 lint 通过，新增检查已登记为结项必跑项。

当前仍 19/30；P56-05 未勾选。下一步完成四条慢链路按冻结时点切换/关闭及真实 Electron 输入响应验证，不能用此模型局部回归替代整个生命周期门禁。未发布、安装或重启用户 Studio。

## P56-05 在途：runtime 关闭保护与四链路定时切换

关闭回归发现：已 dispose 的 registry 仍能再次启动 runtime；test.run/runtime.run_replay 直接运行路径没有工作区 AbortSignal。现已在 Runtime 命令入口拒绝关闭实例，独立执行携带寿命信号，结果捕获前再次拒绝关闭所有者。三条运行入口的迟到结果和关闭后再提交均通过回归（r9-runtime-workspace-lifetime-9hRUBm），13 组当前 runtime/物理/脚本/报告/ChangeSet 调用方回归通过（r9-runtime-migration-ujaCKw）。

新增 r9-workspace-switch-ghBr5z 使用冻结夹具和真实 StudioCommandRegistry，在预定 750ms 关闭旧工作区并替换为独立项目，四条链路均确认当时存在在途任务；旧工作分别在 10.34 / 13.23 / 38.53 / 10.98 ms 内停止，旧 runtime/提案状态稳定，新工作区可执行。模型夹具只清除该隔离项目内校验过文件名的派生缓存，让相同冻结输入持续经过计算，避免将缓存空闲切换误报成在途取消。第一次运行模型恰好空闲的较弱证据 r9-workspace-switch-Oj9FBd 未用于该断言。

聚合记录 artifacts/r9-p56-workspace-switch-progress.json，源码哈希核对、类型检查和定向 lint 通过；两项新门禁已登记。当前仍 19/30，P56-05 未勾选。剩余冻结 500ms 取消与端到端回执测量、真实 Electron 输入响应和宿主完整生命周期，不能用 headless registry 门禁替代真实应用验收。未发布、安装或重启用户 Studio。

## P56-05 在途：冻结时点的四链路取消

四链路生命周期运行器增加 --cancel 模式：预定 500ms 通过实际 runtime.stop、model.build.cancel 和提案/动画请求 AbortSignal 请求取消；750ms 模式保留工作区 dispose。分别记录本地取消调用返回与在途操作结束，不能把两者混为同一计时。两种模式均要求四条链路在计时点确有在途任务，旧状态稳定，新工作区可执行。

聚合证据 artifacts/r9-p56-timed-lifecycle.json：取消模式 r9-workspace-cancel-aNH7WE 的 runtime / ChangeSet / model / animation 本地返回为 4.86 / 0.27 / 16.24 / 0.26 ms，停止为 7.66 / 10.28 / 37.26 / 19.65 ms；当前切换模式 r9-workspace-switch-iHjxAm 同样通过。源码哈希核对和定向 lint 通过，新增取消模式登记为结项门禁。该返回时长尚未包括 Electron IPC/渲染排队，不能替代真实应用输入延迟。

当前仍 19/30，P56-05 未勾选。已完整读取 maintain-studio-ui 技能与 Studio UI 设计契约，为后续真实 Electron 门禁准备；尚未启动该真实应用门禁。剩余为实际 Studio IPC/输入响应与宿主项目生命周期。未发布、安装或重启用户 Studio。

## P56-05 在途：真实 Studio Electron 响应

新增 scripts/check-r9-electron-scheduling.mjs 与开发环境专用 scheduling-verification.ts，通过完整隔离构建的实际 main/preload/Workbench 测试。使用现有项目搜索输入框、不按 Enter、不登录或发送外部 AI 请求；显示不抢焦点的隔离窗口，四个场景执行后退出。每场景一次预热、至少两秒真实慢任务、100 次 20ms 间隔的 snapshot IPC 和 100 次真实字符输入；输入回执包含事件到达与下一帧确认。模型持续阶段仅清除当前隔离项目的派生缓存，使冻结输入继续进入计算层。

真实路径发现开发版 kernel 使用 bin、而计算服务要求与 script host 同目录的 target/debug，导致 ChangeSet 被固定路径校验拒绝。main 已统一 kernel/player/script-host 的宿主固定原生目录，打包布局仍为 bin，没有放宽任务输入允许路径。类型检查及包含 main 的定向 lint 通过。

初次隐藏窗口测量出现约一秒批次延迟（r9-electron-scheduling-YDH0Un）。主/渲染进程剖析 r9-electron-scheduling-rjtURu 显示大部分时间空闲；改用项目既有非抢焦点可见窗口方式后复验，门槛未改。未登录 Copilot 不提供输入框的探针定位问题改为使用既有搜索输入框。较早模型缓存命中结果 r9-electron-scheduling-nJP2AP 未用于证明持续模型计算。

当前完整四场景证据 r9-electron-scheduling-u5zu8l：runtime / ChangeSet / model / animation 的查询 p95 为 80.40 / 86.00 / 84.50 / 83.90 ms，输入 p95 为 18.80 / 20.91 / 26.59 / 18.80 ms，p95<=100ms、max<=250ms 全通过；实际 projectClose IPC 后 snapshot 拒绝旧工作区。WorkBench 截图已检查，源码哈希匹配；聚合记录 artifacts/r9-p56-electron-responsiveness.json，门禁登记为结项必跑。

当前仍 19/30，P56-05 未勾选。真实宿主在途取消/项目切换/迟到结果场景仍需补齐，空闲关闭 IPC 不替代在途生命周期。未发布、安装或重启用户 Studio。

## P56-05 完成：真实 IPC 生命周期与阶段验收

真实 Studio 门禁增加 --lifecycle，按实际先关闭再打开的项目 API 验证四链路的取消、切换与关闭共 12 场景。只有外部 Codex.start 端口为空实现，避免网络/登录；主进程、项目锁、工作区、preload、IPC、任务服务与执行器均为实际实现。测试只批准自身复制的项目目录。

证据 r9-electron-lifecycle-by1Ssl：500ms 取消回执全部小于 100ms，750ms 切换/关闭后旧操作结束全部小于 1000ms；旧在途结果拒绝、新项目快照稳定且无旧提案写入。模型的真实 IPC 场景明确使用八个冻结 ChangeSet 请求形成队列，验证排队取消与退出；不会把已经完成的小模型错误地要求为可取消。运行中/缓存迟到模型取消及新 owner 恢复由 r9-model-workspace-lifetime-qEkZ5T 证明；runtime 关闭/测试/回放由 r9-runtime-workspace-lifetime-68J2nY 与 13 组 r9-runtime-migration-ujaCKw 证明。

当前完整真实响应复验 r9-electron-scheduling-APny2Q：runtime / ChangeSet / model / animation 的查询 p95 为 81.20 / 90.50 / 85.80 / 79.40 ms，输入 p95 为 17.79 / 18.93 / 28.22 / 19.44 ms，固定 100/250 ms 门槛全通过。联合预算/背压/公平性沿用源码未变的 r9-production-scheduling-nmeLvV，Windows 子进程崩溃与临时目录恢复为 r9-compute-service-crash-TqBtMU；当前依赖门禁 r9-dependency-boundaries-9ysGBz（18 条、23 项断言）通过。聚合源码哈希核对、类型和定向 lint 通过。

验收汇总 artifacts/r9-p56-lifecycle-acceptance.json；P56-05 勾选，P56 5/5 完成，总计 20/30（67%）。当前阶段 P57，下一项 P57-01 DocumentSession。范围仍只含冻结四链路，不宣称所有编辑/导入/审批 I/O 已异步，也不宣称 Unix 进程守护完成。P57 状态切片与 P58 扩展/结项尚未完成；未发布、安装或重启用户 Studio。

## P57-01 在途：DocumentSession 状态所有权

已建立 `studio/electron/renderer/features/documents/index.ts` 公开入口。DocumentSession 接管标签、活动文档、文本缓冲区、保存锁和文档代次；Workbench 改为订阅会话并提交领域编辑，原有同名 React 状态与保存锁已移除。保存回执和外部读取通过会话校验；关闭及重新打开后，旧读取不能复活缓冲区，旧保存回执不能改变新文档。材质写入仍通过原命令完成，保留规范化、草稿历史和冲突语义。

定向证据 `artifacts/r9-document-session-dEQzw7/result.json`：六组保存期间继续编辑、重复保存锁、放弃确认与活动标签、关闭/重开迟到读取及回执、外部冲突、卸载与 effect 重放、材质规范化断言通过。原有 P36 保存和 P43 材质草稿历史回归、类型检查、定向 lint、Studio UI 契约通过。依赖门禁 `artifacts/r9-dependency-boundaries-hazb2S/result.json` 为 20 条规则、25 项断言，加入会话禁止反向依赖宿主/Workbench 及消费者仅走公共入口的正反验证。

仍为 20/30，P57-01 未勾选。自动保存与外部订阅仍需迁移到切片；真实 Workbench 保存/关闭/重开及模型排队保存集成尚需验证。新增会话回归已纳入结项必跑清单；局部状态测试不替代整个切片验收。未发布、安装或重启用户 Studio。

隔离真实 Studio 构建与四链路响应复验通过（`artifacts/r9-electron-scheduling-Y4d6C6/result.json`）：查询 p95 为 79.00 / 87.50 / 81.70 / 74.90 ms，输入 p95 为 18.04 / 21.96 / 25.21 / 18.43 ms，均满足固定门槛。该检查证明新状态接入后的挂载和输入响应，不替代文档保存交互验收。当前进展聚合 `artifacts/r9-p57-document-session-progress.json` 保留会话及 Workbench 源哈希；P57-01 仍未验收。

## P57-01 完成：文档会话与同步归属

DocumentSession 经公开入口持有只读快照、标签/活动文档、缓冲区、保存锁、文档代次及模型校验后的排队保存。Workbench 提交领域编辑和工作区写入端口，移除对应 React 状态与可变引用；自动保存和外部订阅由 DocumentSynchronization 持有，重复通知串行合并、卸载清除监听和定时器，迟到 snapshot/read 不回填。保存仍保留期间新编辑、材质规范化、草稿历史及外部冲突语义。原 `renderer/editor-save-state.ts` 已迁入 documents 并删除旧入口，调用方及回归同步更新，无兼容转发。

聚合证据 `artifacts/r9-p57-document-session-acceptance.json`：会话七组回归 `r9-document-session-dfjp9z`、同步五组回归 `r9-document-synchronization-3xDKgc`、真实 Electron 文档交互 `r9-document-ui-wq2SwS` 通过。真实交互使用实际 Monaco 输入、工作区保存命令、关闭重开、外部文件变更、冲突提示和显式磁盘重载，截图已检查；所有项目及构建位于隔离 artifacts 目录。模型排队保存覆盖原路径绑定、一次消费、关闭失效与卸载清理；模型领域数值编辑不迁入文档切片。

源码哈希核对、类型检查、定向 lint、原 P36 保存/P43 材质历史回归通过。依赖门禁 `r9-dependency-boundaries-AaiuRW` 20 条/25 项断言通过；新增文档状态、同步和真实交互检查登记为结项必跑项。P57-01 勾选，当前 21/30（70%），P57 1/5；下一项 P57-02。四切片统一生命周期与完整项目切换仍由 P57-04/05 验收，不能以本项替代。未发布、安装或重启用户 Studio。

## P57-02 在途：Copilot 会话状态与发送绑定

已建立 `features/copilot/index.ts`。CopilotSession 持有输入草稿、模式、附件引用/忙状态、发送状态、审批回执和 Goal 错误；App 的全局 Codex 订阅已移除，由项目 Workbench 对应的切片订阅宿主状态，初始 getState 不能覆盖较新的事件，其他项目状态不进入当前会话，卸载释放订阅并拒绝迟到发送结果。Workbench 保留当前模型/场景上下文数据提供职责，发送捕获原草稿、模式和附件，结果不会清除期间新输入。

发送接口现在必须带项目根路径和对话 ID；preload、宿主分派和当前原生探针同步更新，无无绑定回退。主进程在调用 CodexManager 前校验实际活动项目及对话，避免仅依靠渲染端预检留下 IPC 到达前切换的窗口。授权与实际发送仍归原宿主。其余停止、恢复、会话切换和审批动作尚待迁入统一切片，不宣称已完成所有动作绑定。

七组定向回归通过（`artifacts/r9-copilot-session-4twuPT/result.json`）：提交期间新草稿保留、重复发送拒绝、切换对话拒绝旧请求、卸载取消准备、事件优先于旧 getState、发送失败保留输入、宿主绑定校验。测试使用本地传输端口夹具，没有登录或发送真实 AI 请求。类型、定向 lint、UI 契约通过；依赖门禁增至 22 条/27 项断言（`r9-dependency-boundaries-OAowdT`）。实际隔离 Studio 文档交互复验 `r9-document-ui-JM5Szn` 通过，证明 App 订阅迁移未破坏工作台与文档流程，不能替代完整 Copilot 交互验收。

聚合记录 `artifacts/r9-p57-copilot-progress.json`，源码哈希已核对。当前仍 21/30；P57-02 未勾选。后续完成会话动作、面板入口与附件生命周期归属，以及实际 Copilot/宿主 IPC 验证。未发布、安装或重启用户 Studio。

## P57-02 在途：面板入口与会话动作

CopilotPanel 从 Workbench 提取到 `features/copilot`，Workbench 只提供上下文、发送和打开权限设置的组合端口。公共入口通过延迟加载保持会话核心可独立验证；没有复制旧 JSX 或保留第二套面板。附件输入、Goal 停止与恢复按钮迁入切片，三个旧 renderer 根文件删除；既有附件 UI 和静态契约检查更新到实际责任模块。

停止/恢复、重试、清除、会话切换/创建、历史读取和审批统一经 CopilotSession。actionsFor 捕获面板原对话身份，切换后的旧审批回调不得借用新对话提交相同审批 ID。相关 preload API 必须携带项目/对话绑定，主进程每个分派先校验实际活动项目与宿主对话，原停止确认、完成流程和审批校验保留，未添加无绑定回退。

当前证据：会话八组回归 `r9-copilot-session-HVVhyG`；真实 Studio `r9-document-ui-ZNGbBV` 验证提取后的 Copilot 未登录面板挂载，以及 11 个过期/缺失绑定请求均通过真实 preload/IPC 被拒绝为 CODEX_CONVERSATION_STALE，同时文档保存重开流程通过。没有登录、外网或真实 AI 请求。附件门禁 `copilot-attachments-ui-ZDABiV` 的选择/拖放/粘贴/移除/错误恢复和 100%/150% 缩放通过；类型、定向 lint、UI 契约、22 条依赖规则/27 项断言通过（`r9-dependency-boundaries-u7TvKX`）。聚合 `artifacts/r9-p57-copilot-actions-progress.json` 已核对源哈希。

当前仍 21/30，P57-02 未勾选。还需以本地 AI 端口夹具验证登录态面板完整动作，并确认共享模型/权限控件的边界；未登录挂载和过期请求拒绝不能替代成功路径。四切片生命周期、项目切换继续留在 P57-04/05。未发布、安装或重启用户 Studio。

## P57-02 完成：Copilot 编排与项目绑定验收

CopilotSession、公共面板入口、附件及 Goal 动作组件归 `features/copilot`；App/Workbench 不再持有独立会话订阅、输入草稿和面板 JSX。Workbench 提供模型/场景上下文与权限设置导航；权威对话、登录、授权、审批及执行仍归宿主。模型、推理和权限共享控件保留共享职责，写操作同样要求宿主校验项目及对话绑定；模型目录刷新为只读账户能力。过期调用没有无绑定兼容回退。

本次新增登录态本地 AI 端口夹具，使用实际 React CopilotPanel/CopilotSession 和 Electron 验证九组交互：共享模型/权限绑定、发送期间新草稿保留、停止重试、Goal 停止恢复移除、审批策略及回执、历史、会话切换创建、失败发送草稿保留和卸载订阅清理。证据 `artifacts/r9-copilot-panel-ui-ou8dNU/result.json`，截图已检查。该夹具替代外部 AI 传输，不模拟面板组件；没有真实账号登录或外部请求。

真实 Studio preload/IPC 回归 `r9-document-ui-eVfgUv` 补充 14 个过期/缺失绑定动作的拒绝验证，包括模型、推理和权限；同时保持文档保存/重开/冲突路径。会话八组回归 `r9-copilot-session-JUcKjy`、附件选择/拖放/粘贴/移除/错误恢复与 100%/150% 缩放 `copilot-attachments-ui-ZDABiV`、22 条/27 项依赖门禁 `r9-dependency-boundaries-rli9gs`、类型、定向 lint 和 UI 契约通过。所有聚合源码哈希核对通过；新增登录态交互门禁纳入结项清单。

验收聚合 `artifacts/r9-p57-copilot-acceptance.json`。P57-02 勾选，当前 22/30（73%），P57 2/5，下一项 P57-03。补齐验证清单中 P57-01 的既有聚合证据索引；不改变已验收内容。P57-04/05 的四切片资源所有权和完整项目切换、P58 扩展演练与固定结项门禁仍未完成。本项不声称验证真实 OpenAI 服务可用性，未发布、安装或重启用户 Studio。

## P57-03 在途：资产任务状态与请求归属

新增 features/asset-jobs/index.ts 公共入口。AssetJobsSession 持有任务列表、供应商投影、视图、生成草稿、手动模型标记及候选预览；后台列表轮询与手动刷新共用请求合并机制。连接/关闭负责轮询与预览请求清理，旧读取和预览结果不能回填新生命周期。原 renderer 根目录的 asset-panel-requests.ts 迁入切片并删除旧入口，Workbench 和既有回归统一改用公共入口。

六组会话回归通过（artifacts/r9-asset-jobs-session-HPKvQb/result.json），覆盖草稿与默认参数、订阅释放、旧请求与旧 cleanup、路由回调更新及关闭失效、后台/手动刷新合并、迟到预览隔离。既有 P31 请求回归、类型检查和定向 lint 通过。依赖门禁增至 24 条/29 项断言（r9-dependency-boundaries-3yM1uq）；隔离实际 Studio 文档/Copilot 交互回归 r9-document-ui-DqpfAl 通过。新增会话检查登记为结项必跑项。

当前仍 **22/30（73%）**，P57-03 未勾选。设置切片、资产操作与面板入口仍待完成；本次会话测试及工作台回归不替代资产/设置完整交互验收。未发布、安装或重启用户 Studio。

## P57-03 在途：设置会话状态与异步读取

新增 features/settings/index.ts 公共入口。SettingsSession 持有设置作用域/快照、Studio/Agent/AI Tools 偏好、凭据摘要与草稿、供应商目录、模型目录及手动模型/工具路由状态。Workbench 不再维护对应重复状态和手动模型 ref，也不直接调用 settings API；模型目录结果用于资产草稿的跨切片组合仍由 Workbench 提供。生成工具定义、供应商标签和目录筛选移入设置切片。

按设置作用域和凭据记录请求版本；过期设置读取不能覆盖较新更新，切页后旧结果不能切换可见作用域，重置同时刷新实际偏好。关闭会话清除凭据输入，旧生命周期读取不回填；保存凭据仅清空原草稿，保留期间新输入；删除凭据后迟到模型目录不能复活其缓存。宿主仍拥有持久化与加密存储，未将秘密写入项目或证据。

七组定向回归通过（artifacts/r9-settings-session-RjvV2v/result.json），类型、定向 lint 通过；依赖约束增至 26 条/31 项断言（r9-dependency-boundaries-SwFd2G）。隔离实际 Studio 文档/Copilot 回归 r9-document-ui-A3NWim 通过。UI 契约和 Copilot 活动检查已跟随实际责任模块更新并通过，保留原能力与反馈断言；新设置会话检查纳入结项门禁。

当前仍 **22/30（73%）**，P57-03 未验收。资产操作与资产/设置面板尚未全部迁出 Workbench；完整交互与并发写入场景仍需后续验证。P57-04/05 的四切片生命周期与项目切换不能以本次纯会话检查替代。未发布、安装或重启用户 Studio。

## P57-03 在途：资产与设置面板入口

SettingsPanel 与 AssetJobsPanel 已分别迁入 features/settings 和 features/asset-jobs，并通过各自公共入口延迟加载。面板直接订阅既有 Session，不重新创建状态所有者。设置表单、凭据控件和六类生成路由，以及资产生成草稿、任务筛选、候选展示从 Workbench 移除；资源导入、文件打开、知识提案审核导航等跨模块行为通过显式回调组合。审批和持久化权威仍在宿主。

新增真实 Electron 面板检查 settings-assets-verification.ts，合入隔离 Studio 门禁。证据 artifacts/r9-document-ui-1CV8Bl/settings-assets-result.json：设置面板挂载、自动保存配置实际写入宿主、四个设置作用域切换、六类生成工具展示、设置重入、资产面板挂载和资产草稿重入七项通过；同次文档/Copilot 回归通过。两张面板截图已检查，未更改主题或布局规范。该检查没有提交资产或调用远程供应商，不能作为资产执行/审核成功路径证据。

类型、定向 lint、UI 契约通过；依赖门禁 26 条/31 项断言通过（r9-dependency-boundaries-QeHhUc），新增面板私有文件也要求外部通过公开入口访问。当前仍 **22/30（73%）**，P57-03 未验收；下一步集中资产任务动作归属、设置并发写入与完整交互。未发布、安装或重启用户 Studio。

## P57-03 在途：动作生命周期与设置写入顺序

AssetJobsSession 统一接收提交、执行、重试、取消、选择、拒绝、重新生成和超时核对命令端口。actionsForCurrentLifetime 捕获原会话所有权；对话框返回时会话已关闭则不调用宿主，宿主迟到结果不刷新新会话。提交捕获原草稿，仅在草稿未被后续输入替换时清空提示词。Workbench 保留候选选择后的工作区/审核投影刷新，并在回填前检查原会话仍有效。持久化任务和审批仍归宿主，不改变其规则。

SettingsSession 同一作用域的更新/重置按顺序执行，读取等待当前排队写入，避免仅忽略旧响应却留下磁盘写入乱序。请求捕获 patch 内容，关闭后未启动的旧操作不执行；失败不会阻塞下一次重置。资产会话九组回归 r9-asset-jobs-session-8nVyLw、设置会话十组回归 r9-settings-session-GCSE9d 通过。类型、定向 lint、原 P31 请求生命周期和 UI 契约通过；依赖门禁 26 条/31 项断言通过（r9-dependency-boundaries-6QXPjU）。隔离实际 Studio 文档/Copilot/设置/资产面板回归 r9-document-ui-VSisG8 通过。

当前仍 **22/30（73%）**。P57-03 尚待完整资产生成、候选审核与导入成功路径，以及设置交互边界验收；本次没有远程供应商调用或生成费用。P57-04/05 仍需四切片统一生命周期及项目切换验证。未发布、安装或重启用户 Studio。

## P57-03 完成：资产任务与设置状态入口验收

AssetJobsSession 与 SettingsSession 分别持有可丢弃 UI 状态和请求生命周期，公开面板入口及领域动作已接入 Workbench，旧资产请求根入口删除，无第二套实现。设置作用域写入串行化、读取等待写入；路由草稿不会被轮询或旧保存回执覆盖，磁盘确认当前草稿后恢复外部更新。资产动作捕获会话生命周期，提交保留新草稿，旧对话框与迟到结果不影响新会话。持久化、授权、审核和加密存储仍归宿主。

最终隔离 Studio 证据 r9-document-ui-LEOrHP：实际 UI 创建本地生成任务、执行、显示候选预览、选择候选提出导入；通过真实 preload/IPC 批准并应用 ChangeSet，资产任务显示 imported。没有付费或外部供应商调用；不将 IPC 审批声称为审批按钮交互验证。同次设置配置实际保存、四作用域切换、六类生成工具、设置重入和资产草稿重入通过，文档/Copilot 既有流程保持通过。

设置十一组回归 r9-settings-session-BKfDpO、资产九组回归 r9-asset-jobs-session-8nVyLw、26 条/31 项依赖门禁 r9-dependency-boundaries-ueKFUR、类型、定向 lint、UI 契约和原 P31 请求回归通过。聚合 artifacts/r9-p57-assets-settings-acceptance.json 已核对 690 项源哈希。P57-03 勾选，当前 **23/30（77%）**、P57 3/5；下一项 P57-04。P57-04/05 的四切片统一生命周期和完整项目切换、P58 扩展与结项门禁仍未完成。未发布、安装或重启用户 Studio。

## P57-04 在途：重连清理与附件释放

DocumentSession 新增拥有连接身份的 connect/cleanup，React hook 改用该入口；旧 cleanup 不得关闭重连后的文档会话。SettingsSession 重连/关闭清除旧写入队列索引，新会话不会等待已经放弃的传输；旧操作仍由代次检查禁止继续写入或回填。凭据保存/删除的迟到失败在原会话关闭后不向新视图报错，关闭清除秘密草稿。

CopilotAttachments 卸载时释放忙状态、取消正在读取的 FileReader、清空并撤销预览 URL；导入回调携带组件代次，重挂载后旧结果不能被 alive 布尔值重新接纳。重复路径预览替换前撤销旧 URL。真实 Electron 附件检查新增卸载忙状态清理、迟到导入忽略和重挂载继续输入场景，连同选择/拖放/粘贴/移除/错误恢复及 100%/150% 缩放通过（artifacts/copilot-attachments-ui-u7fKSt）。

文档八组 r9-document-session-BXJCvF、同步五组 r9-document-synchronization-9RE8xV、设置十三组 r9-settings-session-UC73ev、Copilot 八组 r9-copilot-session-fmnutT、资产九组 r9-asset-jobs-session-gXEHhS 通过。文档 connect 修改后的隔离 Studio 完整当前门禁 r9-document-ui-CSN6Uw 通过；该次运行早于本段后续凭据错误隔离和附件修改，不冒充最后源码的全链路证明。最终类型与定向 lint 通过。

当前仍 **23/30（77%）**，P57-04 未验收。还需补足四切片资源计数与统一卸载验证，尤其 FileReader 取消和 URL 释放的明确断言，并在最后源码上汇总证据；完整项目切换由 P57-05 验收。未发布、安装或重启用户 Studio。

## P57-04 完成：四切片取消、订阅与资源所有权

四个切片统一遵守连接持有者清理契约：连接产生专属 cleanup，过期 cleanup 不清理新持有者；每次异步回填检查原生命周期，关闭后不继续排队写入或刷新。无法取消的传输可完成，但结果不得进入新视图；持久化任务归宿主，UI 卸载不代替用户取消授权任务。

| 切片       | 资源所有者                                | 关闭行为                                                                                  |
| ---------- | ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| documents  | DocumentSession + DocumentSynchronization | 失效保存/校验代次；释放自动保存、外部监听、blur 与轮询定时器                              |
| Copilot    | CopilotSession + 附件组件                 | 解除宿主状态订阅；拒绝旧发送结果；取消 FileReader、撤销 URL、释放附件忙状态               |
| asset-jobs | AssetJobsSession + AssetPanelRequests     | 停止轮询与预览队列；失效旧对话框动作及迟到结果；宿主持久化作业不受 UI 消失影响            |
| settings   | SettingsSession                           | 失效读取/写入代次、释放旧排队索引；新连接不等待旧传输；清除秘密草稿、忽略关闭后的凭据错误 |

联合生命周期门禁 r9-ui-lifecycle-Xh3OdD 连续三轮创建四个真实会话，挂起传输、统一卸载、投递旧回调：订阅与定时器均为零，迟到发布与错误为零，后台读取不再继续。实际 Electron 附件门禁 copilot-attachments-ui-IhZbgK 记录 4 个 URL 创建且全部撤销、剩余 URL/FileReader 为零、一次挂起读取被取消且未调用导入接口；普通读取使用真实 FileReader，取消场景用可控挂起读取边界夹具。

最终实际 Studio 全流程 r9-document-ui-oooBPf、登录态本地 AI 端口面板 r9-copilot-panel-ui-H7ntuK、各会话和同步定向回归、类型、定向 lint、UI 契约及 26 条/31 项依赖门禁通过。聚合 artifacts/r9-p57-ui-lifecycle-acceptance.json 核对 750 项源哈希。新增联合生命周期与附件资源检查登记为结项必跑项。P57-04 勾选，当前 **24/30（80%）**、P57 4/5；真实跨项目保存重开与四切片隔离仍由 P57-05 验收。未发布、安装或重启用户 Studio。

## P57-05 完成：真实项目切换与保存重开

隔离实际 Studio 使用 App 的关闭项目与最近项目入口执行 A→B→A，并由项目 root key 建立各自 Workbench。证据 r9-document-ui-nesiw9/project-switch-result.json：A 的文档保存/外部重载内容返回后正确，B 的同名文件保持独立；A 的临时资产描述不进入 B 或重开的 A，已导入任务与资源返回 A 后恢复；项目设置 A/B 各自保存，全局自动保存偏好跨项目保留。截图已检查。该运行同时通过原文档保存/关闭/重开、外部冲突、设置及本地资产生成导入流程。

实际 CopilotPanel/useCopilotSession 的登录态本地 AI 端口夹具 r9-copilot-panel-ui-krUtaF 执行项目切换与重开：旧草稿清理，新发送绑定 B，切换 C 后旧 B 订阅事件和发送结果不能清空或污染 C 草稿，返回原项目创建新 UI 会话，订阅保持单一并最终释放。证据显式记录 projectSwitchSend 的项目绑定。实际 Studio 门禁禁用外部 AI 启动，因此不声称验证真实账号重连或用空状态证明宿主绑定成功；该边界由类型化本地 AI 端口和已验收宿主过期绑定拒绝共同覆盖。

最终源码哈希 43 项核对通过，类型、定向 lint、依赖检查通过。聚合 artifacts/r9-p57-project-switch-acceptance.json。P57-05 勾选，P57 全部完成；当前 **25/30（83%）**，P58 从 P58-01 命令扩展演练开始。三次扩展演练、固定结项回归/清理和负责人最终确认仍未完成。未发布、安装或重启用户 Studio。

## P58-01 完成：只读命令扩展演练

隔离副本新增 model.build.limits，直接查询既有 MODEL_LIMITS。业务差异实际为 3 个文件：modelJobs 领域 handler、同领域公开输入/结果 DTO、model-job-schemas 工具注册，归属一个责任领域和一个注册点；DTO 明确计入业务变更。Electron、preload、workspace 与 MCP 桥接均未为测试命令修改。现有开发门禁中的验证器单独列为测试差异，不执行或分派业务命令；原工作区没有新增该命令，冻结 72 条清单保持不变。

演练前发现 MCP 只读提示硬编码旧命令名称，因此正式修正了两份生产文件：模型任务 schema 自带 annotations，MCP 直接使用该元数据。该基础修正单独登记在聚合证据，不隐藏在演练预算中；原有五条命令的标记逐一保持一致。

最终证据 artifacts/r9-command-extension-FtOLjf/result.json：隔离副本类型检查、实际 Studio 的 snapshot 发现与 preload/IPC 调用、MCP tools/list 与 tools/call 全部通过；三项限制值与底层常量一致，changed=false，非法字段得到 MODEL_JOB_ARGUMENT，未知命令和关闭项目后调用均被拒绝，项目作者文件与原 Studio 源码没有变化。记录逐文件修改前后内容、哈希及模块归属。

全仓类型、定向 lint、72 条领域命令回归 r9-command-domains-RipyNs、错误传输一致性 r9-command-errors-XPbArY 和依赖门禁 r9-dependency-boundaries-kG5E5B 通过。聚合 artifacts/r9-p58-command-extension-acceptance.json 核对 656 项源哈希。首轮隔离复制遗漏 generated 类型目录及验证器参数签名，修正测试夹具后复验；只读提示的基础修正后也重新执行完整演练。

当前 **26/30（87%）**，P58 1/5；下一项 P58-02 面板扩展。计算后端演练、固定结项回归/清理和负责人确认仍未完成。本证据只证明这类查询扩展的预算，不承诺所有跨领域业务都无需修改其他模块。未发布、安装或重启用户 Studio。

## P58-02 完成：设置工具文档面板扩展

生产基础修正：settings 切片通过公开入口导出 createSettingsToolPanels，由私有 settings-tool-panels.ts 拥有原 Studio/项目/Agent/AI 工具四个入口的导航、作用域选择及渲染。Workbench 统一组合导航和工具文档，仍复用 DocumentSession 的标签与关闭行为。该基础修正涉及 Workbench、settings 公开入口和新增注册表，单独登记；未修改保存、事务或计算算法。依赖规则将私有注册表纳入公开入口约束。接入说明见 docs/refactoring/ROUND-09-PANEL-EXTENSION.md。

隔离副本新增 SettingsInspectorPanel 和同切片一条注册，业务实际差异为 **2 个文件、1 个 UI 切片、1 个注册点**，壳层、持久化、事务和计算代码差异均为零。测试验证器和生成配置另列；面板只存在于副本，原 Studio 没有新增业务面板。类型检查与 Node 公开入口导入通过。

artifacts/r9-panel-extension-wIoXXt/result.json 证明实际 Studio 新增导航与中央标签、当前项目/设置作用域绑定、Enter 操作、100%/150% 下最小 960 CSS 像素视口与无水平溢出；切换、关闭标签及 App 关闭项目后，新增 resize 订阅归零；重挂载临时状态重置。两张截图已检查，项目作者文件和原 Studio 源码未变化。早期失败来自测试缺失字符/焦点模拟、直接宿主关闭未触发 App 卸载，以及缩放后读取上一帧；补足真实交互和 resize 完成等待后完整复验，未放宽最终断言。

既有实际 Studio 回归 artifacts/r9-document-ui-0sHCwZ/result.json 通过：文档保存/关闭/重开、外部冲突、四设置范围、本地资产导入和 A→B→A 项目切换。设置会话十三组 r9-settings-session-d3fBxS、依赖 26 条/31 项 r9-dependency-boundaries-HuyJe0、UI 契约、全仓类型与定向 lint 通过。聚合 artifacts/r9-p58-panel-extension-acceptance.json 核对 693 项源哈希。

当前 **27/30（90%）**，P58 2/5；下一项 P58-03 计算后端替换演练。此结论针对已演练的设置工具文档扩展，不是通用插件系统或任意 dock 布局保证。固定结项回归/清理和负责人确认仍未完成。未发布、安装或重启用户 Studio。

## P58-03 完成：模型计算后端替换与物理接入影响表

本次不修改生产实现；现有 model-task-adapter.ts 已形成有效替换边界。隔离副本只改该适配器的 execute 实现，内联 mock 逻辑并保留输入解析和 TaskExecution 契约；业务差异 **1 个适配器文件、0 个组合注册点**，领域命令、UI、调度和持久化改动为零。真实基线由测试 Electron 中的原始模型 Worker 生成，两份输入各含 200 部件。数值 JSON 与验证器单列，适配器的全部 mock 行为保留在实际差异中。

artifacts/r9-backend-extension-pBLgQ1/result.json：实际 Studio 使用原 preload/IPC、modelJobs 命令和共享计算服务完成构建。公开结果与完整 JSON 缓存产物一致；取消后的 ownerPid 释放、artifactHash 为空且无新缓存；原任务下一 attempt 恢复成功；不支持输入返回 MODEL_MOCK_UNSUPPORTED，未回退真实计算。执行跟踪为成功、取消、恢复成功、失败四次，各有 closed 记录，全部来自非 Electron 主进程。项目作者文件和原 Studio 源码未变化。

基线首轮使用普通 Node，因运行时标识与 Electron 不同被既有缓存校验拒绝；改为同一 Electron 的原始 Worker 生成。另一轮发现内存负零与 JSON 缓存正零的表示差异，按既有传输/缓存的完整 JSON 语义比较，而非声称传输保留负零符号。没有放宽产物哈希、环境身份、源修订或缓存校验。最终隔离类型、实际构建/交互、全仓类型和定向 lint 通过。聚合 artifacts/r9-p58-backend-extension-acceptance.json 核对 658 项源哈希。

未来物理影响表见 docs/refactoring/ROUND-09-COMPUTE-EXTENSION.md，逐项覆盖 Game IR/项目数据、命令与审批、运行时会话、适配器、UI、缓存/存档/回放以及验证迁移。明确当前 physicsStep 仍在 Rust 脚本宿主内嵌实现中，不存在已完成的独立 PhysicsWorld；后续新求解器需版本化身份、资源所有权与回放策略。本次只证明已有计算的 mock 替换预算，不证明完整物理或新后端性能。

当前 **28/30（93%）**，P58 3/5；下一项 P58-04 固定回归与目标模块清理。最终负责人确认仍未完成，Goal 保持 active。未发布、安装或重启用户 Studio。

## P58-04 最终模块与清理复核

完整当前回归 artifacts/r9-check-hIc444/result.json 全部 85 项通过，源码哈希前后未变。11 个冻结退役路径全部删除；静态/动态登记扫描、依赖门禁及真实工作流通过。资产能力 audio 别名与自动历史迁移已删除，旧存储显式拒绝且保留原文件。Goal 当前线程查询按创建身份排序，迟到旧 Goal 活动不得重新绑定线程。入口、所有权、改动预算、限制与回退汇总于 docs/testing/ROUND-09-CLOSEOUT.md。当前 29/30，待负责人结项确认。
