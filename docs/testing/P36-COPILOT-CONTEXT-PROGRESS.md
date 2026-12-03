# P36 模型会话上下文增量

本记录是开发增量，不代表 P36 或 Round 06 验收完成。

发送 Copilot 消息时，模型文档优先附带稳定 modelId、有效的选中 partIds、当前草稿 SHA-256、最后已知磁盘哈希、未保存与外部冲突标记。无效模型仍附带路径、哈希和 invalid 状态供诊断，不沿用旧场景对象选择。上下文是只读快照，不是写入授权；不自动附带完整源文件，不把尚未解析的引用场景宣称为空集合。异步计算期间关闭或修改源文件会拒绝发送，要求刷新上下文。

验证：

- `npm run check:p36:model-context` 通过：哈希、已保存/草稿区分、无效文件、有效部件去重、失效 ID 过滤、调用时选择快照、外部冲突、不泄漏完整源码。
- `npm run lint`、`npx tsc --noEmit` 和 `npm run check:studio-ui-contract` 通过。
- `npm run check:p36:model-document-ui` 通过；日志 `artifacts/r6-p36-context-ui.log`，真实 Electron 证据 `artifacts/p36-model-document-ui-COGlgp/report.json`。覆盖已有模型编辑交互、窗口关闭保护、参数/材质引用删除与撤销；不声称此门禁验证了真实 Copilot 会话。

补充验证：真实 Composer → preload → IPC → 主进程调用出口的隔离测试已通过，证据 `artifacts/p36-model-document-ui-vDWdNm/report.json`，日志 `artifacts/r6-p36-context-transport-ui.log`。通过实际输入框发送 Ask，验证当前路径、modelId、选中 partIds 和磁盘哈希一致，并确认没有混入旧场景 selected-object。只在隔离门禁中替换主进程调用出口，并在 finally 恢复；供应商调用次数为 0。这不是实际模型生成任务的验收。

完整 `npm run check` 已通过，日志 `artifacts/r6-p36-context-full-check.log`，进程退出码 0。Studio 压缩包 SHA-256 为 `55eca1e98d590f9f7620be25636ed28075348821eeb04bcd228eab9ea793c6aa`；解压、安装/卸载、用户数据保留及旧 Tank 排除验证通过。该完整检查覆盖本次上下文产品实现及此前轴拖动/引用管理改动；其后新增的传输测试代码另经 lint、typecheck、真实 P36 Electron 门禁验证，没有宣称旧压缩包包含新增测试代码。

尚未验证：脏文档和冲突状态的真实 Composer 发送（目前只有纯函数测试）、内置 Copilot 实际建模任务，以及 Goal 后续轮次的实时上下文查询。当前静态快照不能替代 P38 的实时观察工具。P36 与 R6 仍未验收。
