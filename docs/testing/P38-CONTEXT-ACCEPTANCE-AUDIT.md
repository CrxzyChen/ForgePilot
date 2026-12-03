# P38-03 上下文验收差距核对

2026-09-08，核对当前实现和测试；尚不标记 P38-03 完成。

## 已有实现与覆盖

- `model-document-context.ts` 生成调用时只读快照：模型路径、语义模型与部件 ID、草稿哈希、已知磁盘哈希、未保存及冲突状态。导入模型预览必须与当前版本一致。
- `Workbench.tsx` 在发送前调用 `model.context.references`，绑定磁盘源哈希；失败显式返回 incomplete 和 diagnostics，不伪装为空引用。异步查询后检查文档内容及文档代数是否变化。
- `model-context-verification.ts` 通过真实 Composer/preload/IPC 到隔离替换的主进程出口，检查已保存模型的选择、版本、引用报告；供应商调用次数为零。
- `check-p38-model-diff.ts` 区分直接修改与间接受影响部件，覆盖参数变化、材质变化及删除；预览保持磁盘不变，未知操作拒绝。
- `check-p38-model-context-references.ts` 覆盖多资源、多场景、Prefab、导入描述符、损坏引用、过期哈希及路径边界。
- 三视图及真实 Copilot 局部修改另有 P38-01 证据，不能用文本报告代替图像质量观察。

## 下一步必须补的实际发送断言

1. 在模型编辑器产生未保存修改后发送：草稿哈希变化，磁盘哈希和引用扫描仍绑定已保存内容，unsaved 为 true，磁盘未被偷偷保存。
2. 外部冲突发生后发送：明确 externalConflict；不得把旧引用扫描声称为最新磁盘事实。
3. 查询期间修改或关闭文档：拒绝发送旧上下文，保留 Composer 草稿，主进程 startTurn 不被调用。

以上边界当前主要由纯函数或源码保护覆盖，现有真实 Composer 测试只断言 unsaved=false。应扩展真实交互门禁，而不是把其已有通过记录外推为上述场景全部通过。新增 UI 交互测试前遵循 Studio UI skill 和设计合同。

## 新增断言，待真实执行

已在生产 Electron 验证器中新增未保存及外部冲突两次实际 Composer 发送：检查草稿与磁盘哈希不同、保留旧基线、冲突引用报告 incomplete，并在发送前后逐字比较磁盘文件。断言结果分别写入 dirtyCopilotContext / conflictCopilotContext。

UI 合同、lint、TypeScript 检查进程 47768 exit 0。当前完整回归进程 66559 早于新增交互断言启动，不能用它已经执行过的 UI 子门禁为新断言背书；它结束后需单独执行新的 authoring-only Electron 门禁。没有改变生产控件、布局或主题。发送期间文档变化的场景仍待补齐。

后续：66559 已 exit 1，打包源码一致性检查发现运行期间测试源码被修改，拒绝候选包。不能据此验收完整回归；下一次打包期间必须冻结源码。

已增加真实 IPC 引用查询屏障：等待查询开始后在 Inspector 修改模型，释放查询，预期旧上下文拒绝发送且草稿保留，随后精确撤销该次测试编辑。仅测试程序替换 executeAsync，finally 恢复；不修改产品权限。

专项失败记录保留：首轮旧 select 定位误选模型菜单；v2/v3 在切换 Copilot 后未恢复 Inspector，影响后续测试；v4 到达发送竞争场景但模拟按键未提交字段。已改用现有测试采用的 Electron 键盘输入，v5 进程 22655 运行中，日志 `artifacts/r6-p38-context-boundaries-ui-v5.log`。截至记录时尚未声称专项通过；lint/typecheck 42764 exit 0。

后续核对修正：v5 失败不是按键问题，而是产品在发送期间禁用模型字段；v6/v7 改测关闭文档，目标关闭后另一个模型仍显示，因此应检查目标选项卡消失而非所有模型编辑器消失。关闭后过期上下文被拒绝，但原错误仅记录到 App 状态／控制台，Copilot 输入区没有可见反馈。

产品修复：guarded 支持局部错误回调，发送失败保留草稿并显示 composer 内的 role=alert；使用现有 danger token、10px 字号、换行及有界滚动。不修改模型权限或放宽过期保护。v8 的测试仍在 Inspector 可见时等待 Composer 错误，已调整为切回 Copilot 后检查。

v9 进程 99820 运行中，日志 `artifacts/r6-p38-context-boundaries-ui-v9.log`。新增字号、横向边界、无横向溢出断言；lint/typecheck/UI 合同 11992 exit 0。真实专项和修复后完整回归未通过前不提升验收计数。

v9 最终 **99820 exit 0**，证据 `artifacts/p36-model-document-ui-JGE4fw`。真实 Composer 传输验证已保存、未保存、外部冲突三种状态；发送期间字段禁用，目标文档关闭后拒绝过期请求，保留草稿和磁盘原文。错误提示 10px、边界内、无横向溢出；门禁包括 150% 缩放及既有模型作者交互。providerCalls=0，不替代真实账号图片输入或独立观察。

本轮没有放宽版本保护；修复的是发送错误的用户可见性。下一步冻结源码执行 P38 知识/上下文门禁、P15 quality 和完整回归。早前 66559 的失败候选仍不可发布。
