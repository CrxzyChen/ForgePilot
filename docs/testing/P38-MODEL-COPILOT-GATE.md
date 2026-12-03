# P38 — 建模 Copilot 统一门禁

入口：`npm run check:p38:model-copilot`。2026-09-08 接入；完整统一入口的执行
结果另行记录，不能仅因 package.json 存在命令就标通过。

依次运行：

- discovery：公开 schema、本地引用、实际 MCP 查询/预览、未知参数拒绝、共享
  作者服务、预览/审批身份一致与差异拦截。
- observation：参数模型三视图与源/相机绑定、真实 GPU、实际 MCP，以及 GLB、
  glTF、OBJ 的已保存导入模型观察。没有设备时不得以占位图片通过。
- knowledge：新旧项目知识方案、保留用户定制、冲突、预览、审批、精确回滚。
- context：源版本/脏文档/选择、模型资源引用和语义部件差异。
- orchestration-core：Goal/Plan 归属、线程绑定、构建与观察生命周期、取消、
  停止、竞争、持久恢复和完成反馈。
- orchestration-bundled：重新构建 Electron 后的实际打包 MCP 编排和完成桥接。

这是可自动重复的产品协议/进程回归，使用隔离夹具；不自动调用付费模型，不
模拟真实账号、真实用户或独立人类验收。其通过不能替代真实 Copilot 实操、
模型选择 UI、跨模型会话或 P39 游戏交付。

## 当前真实链路证据

真实账号的内置 Astra / medium 在同一项目/线程中完成未预置的候车亭要求：
创建提案、实际应用、三视图、局部修订、独立构建、资源发布、场景基础、资源绑定、
运行和 imageView 看图。主 Agent 只审阅/批准、执行验证，没有代写或代应用游戏。
所需授权、曾失败的工具、产品修复与限制保留在以下记录：

- `P38-LIVE-ENGINE-DISCOVERY.md`
- `P38-LIVE-MODEL-PUBLICATION.md`
- `P38-SCENE-IDENTITY-PROGRESS.md`

不能把过程中遭拒的 Plan 构建或预览/审批 ID 漂移标成通过；后续 Agent 审批重试
和产品修复分别有独立记录。运行画面不是独立游戏包，也不是独立人类验收。

## 尚未闭合的范围

P38 模型控制仍需结构化附件/输入能力校验、本轮与下一轮配置展示、完整
Goal/重试语义和真实 Electron/账号切换矩阵。统一建模门禁不替代文档要求的
`check:p38:copilot-models`。本记录不改变产品计数。

## 首次统一执行结果

60342 exit 0：`npm run check:p38:model-copilot`，完整日志
`artifacts/r6-p38-model-copilot-unified.log`。六组专项均按顺序实际执行，包含
重新构建后的 bundled MCP 与完成桥接，不是只执行命令存在性检查。
之前 91294 exit 0 的发现/观察/知识/上下文组合为独立补证，不代替本次统一入口。

静态知识审阅确认建模 Skill 明确区分观察、构建、资源发布、场景绑定和游戏包
验证，并要求保留部件身份、来源与权限；风格 Skill 指向项目可编辑指南，未将
Studio UI 风格强加给游戏。旧项目迁移负例包括用户 AGENTS/风格保留、冲突、
源版本变化与路径链接拒绝。

新的完整审批字节保护属于跨功能改动，额外 R5 资源链路 `npm run check:p29`
已完成：85316 exit 0，日志 `artifacts/r6-p38-approval-media-regression.log`。
该补证覆盖资源链路回归，不代表模型控制与独立游戏交付范围完成。

## 模型输入接线审计

当前 `Workbench.tsx` 的附件仍为 `string[]`，发送时拼进文本上下文；
`CodexProcessManager.startTurn(mode, prompt)` 没有结构化附件参数，底层客户端
默认只创建一个 text 输入项。因此，附件路径出现在会话中并不能证明图片已作为
视觉输入发送。这一问题仍未修复，P38-08 不应勾选。

已核对 [官方 App Server 文档](https://learn.chatgpt.com/docs/app-server)：
`turn/start.input` 支持 text、image、localImage；`model/list.inputModalities`
用于判断输入能力，旧目录缺省时按 text/image 兼容，而显式空数组不能作同样推断。
本地 0.153.4 生成协议也定义了 localImage；无需升级协议或另接 Responses API。

接线验收必须覆盖：图片真实输入、文件引用与图片附件区分、主进程路径和大小验证、
不支持的模型发送前拒绝且保留草稿、请求发出时冻结附件与模型/推理强度、
失败重试保持原请求，以及真实 Electron 和账号验证。仅添加图片字段或界面芯片
不能作为这一项完成的依据。

### 输入边界实现增量（未接通端到端）

`copilot-project-input.ts` 新增项目内附件预处理：图区分于文件引用、显式输入
能力校验、逐层链接检查、单张 8 MiB/总量 20 MiB/16 个附件上限，以及
读取期间变化检测。图片采用内存 data URL 快照，普通文件不伪称内容已上传。
签名检查只判断支持的图片容器，不代替完整图像解码或视觉可读性验证。

`check:p38:copilot-input` 已实际通过；覆盖字节快照、调用后修改附件列表的
隔离、文本模型拒绝图片、空能力列表、路径越界、junction、超限和伪装后缀。
`check:p38:copilot-catalog` 也通过。主进程已在任何 Goal/turn 请求前检查文本
输入能力，旧目录缺省兼容与显式能力限制分别处理。

当前预处理尚未连接 renderer/IPC/turn 请求，重试也尚未持有该图片快照。
不得据此声称 Studio 附件已经可用；真实 Electron、账号图片输入、完整回归和
原请求重试仍待执行。本增量不改变 Checklist 或产品计数。

### 后续接线增量

现已将附件从 Workbench 经类型化 IPC 传到 `CodexProcessManager`，图片以
结构化 image 输入发送，其他项目文件作为明确的引用；主进程验证通过后才创建
新的 Goal。提交失败保留草稿；异步发送期间新编辑的文字不会被成功回调清空。
沿用既有附件标签与错误提示，没有更改主题或布局。

本轮快照仅在主进程保存最近一个轮次，不向 renderer 广播图片 base64；重试校验
项目/线程/轮次归属并复用原图像与模型组合。历史恢复后若原输入快照不可验证，
明确要求重新提交，不悄悄发送一个丢失附件的请求。

`check:p38:copilot-input` 新增真实 manager/client 方法链的协议夹具测试：确认
turn/start 中的图片字节、模型/强度，文本模型拒绝图片且没有 Goal 写入、图片
源文件修改后重试仍保持原字节、下一轮选择不被重试覆盖。专项、lint、tsc 均
实际通过，但该测试不冒充真实账号或 Electron 附件交互验收。

完整回归 13550 exit 1 和单独 shell 回归 20522 exit 1 均在沙箱内出现 Electron
GPU 子进程退出 -1073741515 及 ERR_FAILED。日志分别为
`artifacts/r6-p38-input-boundary-full-retry.log`、`artifacts/r6-p38-input-shell.log`。
同一构建在宿主隔离环境执行 `node scripts/check-p15-shell.ts` exit 0：
`artifacts/r6-p38-input-shell-host.log`。这支持测试环境差异判断，不抹去失败记录，
也不等同于整套回归通过。完整宿主回归、专项 UI 和真实账号图像输入仍待完成。

### 宿主完整回归结果

76748 exit 0：`npm run check`，完整日志
`artifacts/r6-p38-input-wiring-full-host.log`。包含真实 Electron、运行时、三个
示例各 100 次确定性测试、GPU 图像断言、干净安装包及卸载保留用户数据验证。
包 SHA-256：`9362736913b61d3d45987e90ef91bfd8899ac9244c18e0382407ca17a46b1e2f`。
这是附件接线版本的完整回归，不能为之后的界面改动背书。

真实图片请求的沙箱尝试在 OpenAI 会话配置确认前退出，宿主尝试被安全审查拒绝：
要求负责人对该候车亭截图发送给 OpenAI 的行为明确授权。已询问，尚未收到明确
答复；未实际执行宿主图片请求，不以自动 Goal 续跑当作同意，不换路径绕过。

随后增补运行中“本轮请求”说明和“下一轮模型/推理”标签，复用既有文本样式，
不推测服务端没有回传的有效配置。展示规则的单测已补；该界面增量的真实
Electron 专项验证仍待执行，不因此勾选 P38-09/10。

### 模型控件专项 Electron 证据

`check:p15:quality` 宿主进程 39393 exit 0：
`artifacts/r6-p38-turn-selection-ui.log`，覆盖既有 Workbench 最小尺寸/150% 与交互。
另新增 `check:p38:copilot-controls`：在隐藏隔离 Electron 窗口加载真正的
`CopilotModelControls` 与生产样式，使用模拟目录/IPC，不连接账号。

专项最终 exit 0，证据目录 `artifacts/p38-model-controls-StYlV6`。100%/150%
均无横向溢出，控件最小宽度超过 28px；改变下一轮模型及档位后，本轮文本仍为
原请求快照。手动刷新失败显示错误并保留选择；完成轮次后移除运行提示；未知
原参数明确显示未记录。已查看 150% 实际截图。

前两次专项因隐藏窗口的焦点操作没有产生预期刷新而失败，保留失败目录
`p38-model-controls-7nWmvW`、`p38-model-controls-wE2rzV`；最终用打开详情后的
真实刷新按钮验证错误流程。不能用此测试声称“隐藏窗口焦点已验证自动刷新”。
该组件夹具不替代完整 Workbench 附件发送/草稿交互、真实账号图像或跨模型
调用验证，P38-08–10 继续保持未验收。
