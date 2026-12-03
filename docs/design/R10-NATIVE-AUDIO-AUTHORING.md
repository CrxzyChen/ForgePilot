# 原生音频的普通创作入口

2026-09-28。`audio:voice` 已进入共享组件注册表，人工场景命令与 MCP 使用
同一描述符和创作服务。字段直接来自引擎的
`schemas/native-audio-voice-component.json`，不另维护一份默认值。

发现接口区分旧后端不支持、原生未选择、配置无效与已选择。已选择仅表示
数据能力可用，资格保持 `NOT_EVALUATED`；场景绑定、资源与声音输出另验。
音频由显式 `audio` 清单选择安装，不允许放入 `builtin_components`，也不
允许项目自定义描述符覆盖。创作服务拒绝错误版本、非法语义 ID、超范围
音量及非零初始时钟；完整绑定集合与资源身份由项目编译器验证。

使用 `scene.component.add/update` 创建和编辑声音，通过 ChangeSet 提案及
现有工具授权应用。创建后读取实际组件 ID，再更新绑定源和系统 writable；
不能推测生成 ID。错误提案哈希与无授权直接应用均拒绝，合法 MCP 工具
授权按现有合同执行，不额外强制人工审批。

## 验证

`node scripts/check-r10-native-audio-authoring.ts` 使用真实 MCP 子进程及
普通 2D、3D、mixed 项目，三个案例均完成发现、提案、授权应用、资源绑定、
音量修改和原生执行。每例六种非法修改被拒绝且场景哈希不变；Tick 8
存档恢复续跑至 Tick 12，与直接执行的完整音频载荷一致。每例另验证错误
内建选择和自定义覆盖被发现/编译入口拒绝，并恢复源文件后重新编译。
独立旧后端案例明确报告不支持原生声音。

证据：`artifacts/r10-native-audio-authoring-v1/run-HPGeuB/result.json`，
同目录 `inputs.json` 和三份 `*-mcp.json` 保存源码/二进制哈希与实际工具
轨迹；输入哈希在运行前后核对。定向 TypeScript 与 lint 结果见同目录
`validation.json`。这是脚本驱动的真实工具检查，不是真实模型制作任务。

原生玩法技能按需链接音频参考；技能结构及源码/搬迁模板的六种初始化
组合通过，见 `artifacts/p38-project-knowledge-5Nqtbk/evidence.json`。
此前播放消费者的窗口证据对应各自修订，本次没有重新运行窗口或回录。

仍需空间衰减、动态总线、并发分配策略、设备生命周期与实际信号/听音
验收，以及真实 AI 制作与故障恢复。P62-01 保持 IN_PROGRESS，R10 为 1/15。
