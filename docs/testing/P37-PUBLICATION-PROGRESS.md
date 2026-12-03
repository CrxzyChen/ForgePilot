# P37 资源发布事务进展

状态：后端增量通过，P37-01 仍未验收。实现 Agent 自动化检查，不是独立观察。

新增 `model.resource.publish` registry 命令，输入包含模型路径、稳定资源 ID、
源 SHA-256、资源清单 SHA-256 和旧产物 SHA-256（新建为 null）。
`ModelResourceService` 只返回文件事务计划，所有写入复用现有 registry
锁、持久化日志和 ChangeSet 授权，不建立旁路写入接口。

一个事务包含源文件守卫、GLB、资源清单、导入设置和来源记录。
GLB 路径从稳定资源 ID 哈希派生，不拼接用户路径；来源保留项目相对
源路径及源/产物/几何哈希、导出器和构建适配元组，许可未指定时如实
记录 unspecified。更新时检查原资源归属，拒绝覆盖其他源资源。
导入设置和来源记录的字节哈希也进入清单，避免接受已篡改元数据。

## 已执行

`npm run check:p37:publication` 通过，日志
`artifacts/r6-p37-publication.log`：

- 计划及 ChangeSet 提议不写文件；未批准应用被拒绝，批准后应用成功。
- GLB 二进制字节、清单、来源、导入设置的身份及哈希匹配。
- 一次撤销删除新建产物/元数据并精确恢复清单；重做恢复相同字节。
- 旧源或旧清单哈希发布被拒绝，原产物保持不变；更新成功后撤销恢复旧资源。
- 元数据篡改、源路径穿越被拒绝，不改变已发布 GLB。

`npm run check:p37:glb-export` 仍通过。类型检查与 lint 通过。
本次不是完整阶段门禁或全量回归，也没有真实 UI、Copilot 或 Player 观察。

## 查询与 MCP 增量

新增 `model.resource.query`，共享 registry/MCP 返回 unpublished、ready、
stale、invalid，附当前源/清单/产物哈希与字段级诊断，不返回模型源码。
按固定派生路径检查产物与两份元数据，拒绝资源归属不符、哈希损坏、
孤立文件；源哈希或导出器/适配器版本改变时提示重建。model.describe
已说明发布命令及 ChangeSet 工作流，不再声明资源发布不可用。

`artifacts/r6-p37-publication-query.log` 对应新增检查：真实源码 MCP 子进程
的工具发现和查询结果与本地服务一致；篡改 GLB、元数据、替换构建器
版本后的状态正确，并保持只读。不是打包 MCP 或内置 Copilot 完成游戏的证据。

## 下一步

构建前阻断已接入 `StudioGameBuildService`：仅检查本次可达的 model-recipe
资源，要求共享查询结果为 ready；在清理或写入输出包目录之前拒绝
过期/损坏资源。`artifacts/r6-p37-build-guard.log` 通过，测试使用实际
Scene 的 render:mesh3d 资源引用，Development/Release 均拒绝损坏及
陈旧资源，已有包内标记保留。类型检查和 lint 通过。

旧 3D 示例完整运行/打包检查 `node scripts/check-p25-3d-loop.ts` 通过，
日志 `artifacts/r6-p37-legacy-3d-regression.log`。这验证旧项目兼容性，
不意味着新 GLB 网格已经在 Player 中实现显示。本次仍未执行全量回归。

## Studio 发布入口增量

模型工具栏新增“资源发布”，沿用 Midnight Workshop 的 10px 控件、28px 点击目标和原生模态对话框。
保存后的模型可检查资源状态、预览清单/GLB/导入设置/来源记录的文件变更，再通过共享 ChangeSet 批准应用和撤销。
未保存草稿禁止发布；操作期间显示忙碌状态并防止重复提交，异常显示错误，应用失败后保留已批准状态供重试或关闭。

`artifacts/r6-p37-resource-ui.log` 的 P36 聚合回归通过；实际 Electron 完成 unpublished → 预览 → ready → 撤销 → unpublished。
截图 `artifacts/p36-model-document-ui-Nws5gF/model-resource-preview.png` 已由开发 Agent 视觉检查，960×640、150% 缩放下无横向溢出，确认按钮字体10px、原生样式已禁用、点击高度不小于28px。
这不是独立人类观察记录，也不是完整 P37 验收。后续状态重试修订仍需最终聚合和全量回归；本阶段 Checklist 保持未完成。

## 事务恢复与链接安全增量

`scripts/check-p37-model-recovery.ts` 已纳入 `check:p37:publication`。
`artifacts/r6-p37-recovery.log` 通过：真实二进制 rename 故障后恢复原始文件、每一个 prepared 写入截点回滚、applied 恢复后的精确撤销/重做、外部修改 GLB 时保留文件与恢复日志。
所有故障只发生在测试创建的临时项目，未修改用户项目；故障注入仅在测试子进程替换 Node 内置函数，没有增加产品故障开关。

增量测试发现并修复模型事务恢复跟随资源目录链接的问题。`assertModelTransactionPaths` 在模型事务预检、应用及恢复前检查整组依赖，拒绝链接（含悬空链接）和路径逃逸；测试覆盖查询、发布、撤销、prepared/applied 恢复拒绝且外部字节不变。
这是操作边界的链接检查，不声称抵御同权限恶意进程在单个文件系统调用间主动替换目录的所有竞态。
修复后的类型检查/lint 与发布恢复门禁通过。修复前启动的 `r6-p37-publication-full-check.log` 不能作为该修订全量验收，仍需固定修订全量检查。

打包 MCP 查询和 P35 建模事务回归已有通过记录：`artifacts/r6-p37-bundled-publication.log`、`artifacts/r6-p37-bundled-authoring.log`；不是内置 Copilot 独立开发游戏的证据。

进一步补齐模型事务写入失败后的立即恢复，以及源码未发生改动、仅包含模型产物的已批准 ChangeSet 事务识别。故障测试现在走真实 ChangeSet 批准/应用，验证失败时立即恢复原字节、状态仍为 approved、重试成功、撤销精确恢复。
新增 `check:p37:resource-lifecycle` 聚合已有模型编辑器、GLB 校验、发布/恢复、打包 MCP 和 P35 回归。最终固定源码聚合与 `npm run check` 尚待完成，不提前标记 P37-01。

贴图、导入及运行时任意网格随后按 P37 合同
完成，不能以当前 GLB 发布增量替代它们。
