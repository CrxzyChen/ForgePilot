# P38 — 模型作者命令发现契约增量

日期：2026-09-08。状态：部分实现与专项验证，不标记 P38 整项验收。

## 发现的缺口与改动

`model.describe` 原本提供配方 Schema、操作 Schema 和命令名，但创建、编辑、
复制的完整命令输入需要 Agent 从示例猜测。MCP `model.preview` 的 input 也只
声明为通用 object。新增共享 `model-authoring-schema.ts`：

- `authoringContracts` 提供三个命令的版本、实现状态、写入性质、精确入参
  Schema，以及 preview → propose → configured approval → apply 路径。
- 三个命令仍是 ChangeSet 操作，不新增绕过审批的直接 MCP 写入入口。
- 预览入口按 command 分支提供具体输入；嵌入的配方/操作共享根 `$defs`，
  移除嵌套 `$id`，避免本地引用指向错误文档。语义、路径、几何及引用校验
  仍由现有共享命令执行，不把 JSON Schema 当作完整安全校验。
- 不改变许可、模型选择、项目授权、UI 或游戏源数据。

## 专项证据

`npm run check:p38:discovery`，95673 exit 0：新增真实 stdio 发现测试及
既有 P35 作者命令门禁通过。发现结果与共享服务一致，三个命令所有必填字段
逐项移除均拒绝，多余 rendererHandle 拒绝，未知 model.sculpt 拒绝。
合法 create/edit/duplicate 预览与共享服务结果一致，已有源字节不变；所有
发布 Schema 的本地引用可解析、嵌入文档不更改引用基址。

新测试是开发夹具，providerCalls=0，不冒充内置 Copilot 独立创作。
本测试检查结构一致性、引用完整性与实际命令行为，不宣称执行完整 JSON Schema
标准验证。旧 P35 门禁另验证人工/AI 字节一致、审批与精确回滚、原子性及恢复。

打包 MCP、观察工具和本增量后的全量回归待执行；上一轮升级回归只证明此前
源码。P38–P40 及 A–F 独立观察保持未验收，产品计数仍为 20/40。

后续专项：71493 exit 0（typecheck + lint）；61159 exit 0，日志
`artifacts/r6-p38-discovery-bundled.log`，包含新构建的 bundled MCP 发现契约
以及 `check-p38-model-observation-mcp.ts --bundled`。后者实际执行共享服务/
MCP 多视角 GPU 观察、进度、取消、错误与修改前后观察流程。测试目录
`artifacts/r6-mcp-test-temp/p38-observation-mcp-CtojK8`。这仍是测试控制器
驱动的工具流程，不是 Astra 自主建模；随后冻结源码进行完整回归。

完整回归 88131 exit 0，日志 `artifacts/r6-p38-discovery-full.log`：协议、
UI 合同、格式/lint/typecheck、实际 Electron、原生 Player、确定性运行和
ZIP 解压安装门禁通过。包内 Codex 0.153.4 ready，便携卸载保留用户数据。
产物 `artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`，
SHA-256 `b282c32dcb70561778f15e10d2531a3cc7b7addc438a4ea9f369db1179c0f553`；
源内容 SHA-256 `c23691bea5ac939945c94217942466ebec1bd471a9366f4e55166205ef64a72d`，
1692 文件，dirty=true。这是工作区回归包，不是 P40 干净发布。
本段为冻结测试后补记，不在上述源快照中。下一步须通过 Studio 自有管理器、
引擎 MCP 启动器和项目 Skills，记录 Astra / medium 实际发现并使用能力的证据；
不能以本次开发测试代替自主建模或整项验收。
