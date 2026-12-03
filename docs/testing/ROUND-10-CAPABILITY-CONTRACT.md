# P59-04 能力合同与命令一致性

状态：IN_PROGRESS。注册准入、能力成本及版本合同、写入事务覆盖矩阵和完整
人工/AI操作一致性尚未验收，不因发现接口通过而勾选本项。

随包执行增量：[固定引擎配方入口](ROUND-10-INSTALLED-CAPABILITY-TESTS.md)
已有组件、SDK、准入及六项创作共九个固定配方。最近安装证据为
[创作公开入口 v5](ROUND-10-INSTALLED-WRITE-PARITY.md) 与既有配方回归 v8；
SDK 检查 46 个操作、79 个案例与 20 个负向类型示例。剩余
`check:p17:authoring`、`check:p19:capabilities` 两个引用 unresolved，
四组能力 admission 保持 INCOMPLETE。v5 已覆盖下述公共指南模板修复；
更早 bundle 的证据保留为历史修订。

## 场景与资源源码补齐

[场景/资源事务](ROUND-10-NATIVE-SCENE-RESOURCE-PARITY.md) 的六组事务、
十四项操作通过真实人工/MCP 路径，覆盖启动配置五文件一致、场景增删、自定义
Schema/inspector 发现、资源设置/重新导入及缺失引用修复。四类原子拒绝、
三个实际 MCP 进程重开和 1,867 个输入哈希独立复核通过，全部客户端已退出。
无效 PNG 的独立复核失败保留，修正后完整重跑；未注册安装配方，两个旧引用
仍 unresolved，未计完整 P59-04、资源 GPU 或 AI 旅程通过。

[共享授权前置检查](ROUND-10-SHARED-AUTHORIZATION.md) 完整执行原 P17 的两个
源码前置命令，953 个输入独立复核一致。默认 `/7` 原生 3D 项目的五次策略
审批、四次应用、撤销/重新授权及最终源文件由实际审计与配置回读确认。
保留旧审计授权与当前 Codex 权限预设的区别，未计安装目录或完整引用通过。

## 能力事务生命周期源码增量

冻结预期：[R10-NATIVE-CAPABILITY-LIFECYCLE-v1.json](R10-NATIVE-CAPABILITY-LIFECYCLE-v1.json)。
`node scripts/check-r10-native-capability-lifecycle.ts` 在
`artifacts/r10-native-capability-lifecycle-v1/run-vuG3hm` 通过；独立
`verify.py` 核对 1,867 个输入、完整文件哈希、审批内容哈希、反向差异及最终磁盘状态。
覆盖三个真实 MCP 进程、四份能力技能、两文件正向与反向事务、未授权及重复应用
拒绝、未知能力原子拒绝、无关文件保留，以及 prepared 日志部分写入后的重开恢复。
日志为隔离夹具注入，不冒充真实 OS 崩溃；性能资格 NOT_RUN。

实际失败 `run-yJ7gL6` 发现：2D 项目启用 3D 能力后描述符指向缺失指南。
现将 2D/3D 场景指南从维度层移至公共 base，保留原文并更新三个模板版本；
新项目均具备后续启停所需指南，能力列表与运行时选择不因此扩大。
源码及搬迁模板六种原生组合、三个显式 legacy 预设初始化通过，证据为
`artifacts/p38-project-knowledge-M6M9jX/evidence.json`。未自动迁移已有项目，
避免覆盖其定制指南。`run-gxqRJx`（CRLF 判断）和 `run-YqzkWI`（误把 MCP 摘要
当完整差异）的测试失败保留；修正为兼容合法换行及显式 `change.read` 后通过。

源码清理矩阵另按 [cleanup/1](R10-CAPABILITY-SCENARIO-CLEANUP-v1.json) 冻结；
`node scripts/check-r10-capability-scenario-cleanup.ts` 的八项检查全部通过，
证据 `artifacts/r10-capability-scenario-cleanup-v1/run-Stjzgl/result.json`。
覆盖预取消、模板失败、启动/重开失败、实际退出后的 close 故障，以及第一、
第二、第三 MCP 进程请求期间取消；每个已创建客户端只关闭一次，实际 PID
在场景结束时已退出，registry 不重复释放。后续 v5 已独立验证安装 Worker
取消、强制终止及公开 MCP 开启取消重试，详见上方安装证据。

该场景随后注册为 `native:capability-lifecycle/1`。它只补充两个旧引用
所需的共同事务行为，不替代其全部对象、资源、碰撞、编辑器及 AI 旅程覆盖；
两个引用继续 unresolved，P59-04 不勾选。

空间查询计量增量：已实现 [Rust SDK 入口计数](ROUND-10-NATIVE-SDK-SPATIAL-COUNTERS.md)，
27 项空间定向检查通过。后续[公开诊断](ROUND-10-NATIVE-SDK-SPATIAL-DIAGNOSTICS.md)
已接入 session/Studio/MCP，计数地址在真实会话验证可读；仅入口计量
counterStatus 为 AVAILABLE，性能未评估，安装测试缺口与整项验收仍未完成。

## 创作写入场景覆盖矩阵（历史源码阶段）

2026-09-29，`R10-WRITE-PARITY-MATRIX-v1.json` 固定四个已有垂直场景；
`node scripts/check-r10-write-parity-matrix.mjs` 顺序执行真实人工共享命令与
stdio MCP 事务生产器，保存退出码、日志、原始报告路径及哈希。逐场景结束
和整组结束均检查所有列出输入，不复用历史 PASS 标签。

当时 `artifacts/r10-write-parity-matrix-v1/run-n0ERkS/result.json` 为
SELECTED_SLICES_PASS；同目录 verified-summary.json 独立核对全部输入、
审批/应用文件哈希与拒绝回执，UI 三个独立进程完整检查点一致。

| 能力 | 本次验证场景 | 实际报告 | 列出输入数 |
| --- | --- | --- | ---: |
| core | 默认 2D 项目对象/组件创作及事务保护 | r10-native-write-parity-v1/run-WLWAaX | 1088 |
| 2d | 层级事务、变换、循环拒绝 | r10-native-write-parity-v3/run-jfINxF | 1088 |
| 3d | 变换、材质、相机创作与原生消费 | r10-native-write-parity-v4/run-7P4ByN | 1088 |
| ui | 组件/五文件事务与三进程重开 | r10-native-ui-write-parity-1QDd9J | 1086 |

上述报告路径均位于 artifacts/，各行状态为 SLICE_PASS，绝非整类能力通过。
core 场景不覆盖全部 core SDK，2D/3D 不覆盖所有物理/查询/渲染操作，UI 不
覆盖布局/物理输入/GPU。当时 bundled-runtime 的 tests 集合为空；后续上方
随包执行增量加入两项真实配方，未将本矩阵的仓库生产器宣称为安装后可执行。
剩余安装测试、未覆盖操作及自主 AI 全旅程仍须补齐；本矩阵不提升
admission、qualification 或 P59-04 完成度。

## 组件访问计数阶段（2026-09-29 历史增量）

见 [Studio/MCP SDK 访问诊断](ROUND-10-NATIVE-SDK-ACCESS-DIAGNOSTICS.md)。
该阶段字段/批量访问已映射到实际回执计数，空间查询当时仍缺计量。冻结增量为
`R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v2.json`；真实 MCP、人工和隔离
打包发现通过。实现仍 partial，性能资格 NOT_EVALUATED；安装测试引用
缺失仍使注册状态 INCOMPLETE，不混同计数可用与能力完成。
后续空间计数及合同 v3 已交付至源码/隔离 bundle，当前范围以上方
“空间查询计量增量”和对应公开诊断证据为准；本节保留 v2 阶段记录。

## 原生部分能力合同与显式计数缺口（2026-09-29 历史起点）

此前四组实际描述符没有 contract，只有通用注册器和独立 SDK 描述。
现在有效原生项目的 core、2d、3d、ui 描述附带
`capability-contract/2`：列明当前子集、SDK 名称、SDK 同源成本与限制、
诊断、构建选择和具体测试范围。core 的配方验证 SDK 发现；2D/3D/UI
配方分别验证已有事务子场景，均不被解释成所有列出 API 的执行资格。
legacy 与无效 manifest 不附加原生合同；每个操作仍需另外核对 SDK
选择状态，不能从类型存在推断该项目可调用它。

合同 /1 的 Schema 和判定保留。/2 增加每个成本项的 counterStatus：
AVAILABLE 必须有计数名称，NOT_IMPLEMENTED 必须为空列表。该阶段子集
尚无绑定到此发现接口的逐操作计数器，明确使用后者；不把 system_calls
等粗粒度指标充作字段读写次数。注册器将每个未实现计数加入 missing，
即使补齐全部 Schema/命令/SDK/测试引用，仍保持 INCOMPLETE，并拒绝
implementation=complete。所有资格仍为 NOT_EVALUATED；没有安装测试
的打包入口继续报告引用缺失，不把 npm 配方视为安装后可执行测试。

冻结 `R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v1.json`；当前证据：

- `artifacts/r10-native-partial-capability-contracts-dPAlAg/result.json`：
  四组人工/MCP 描述一致，成本及限制同源，缺计数拒绝完整声明，矛盾
  计数状态拒绝，调用方修改不污染后续发现，legacy/无效选择隔离。
- `artifacts/r10-bundled-component-discovery-UPrtE2/result.json`：
  仓库外真实打包 MCP 的四配置发现回归；有效原生配置的 /2 部分合同
  经打包保留，invalid/legacy 不冒充原生合同。
- `artifacts/r10-capability-admission-v1/run-0YOncw/result.json`：旧 /1
  注册准入回归；`artifacts/r10-capability-schemas-v1/run-3fHOlK/result.json`
  验证四组 Schema 与搬迁目录；`artifacts/r10-capability-references-v2/run-xftu7G/result.json`
  验证源码引用。
- `artifacts/r10-runtime-capability-discovery-v1/run-vBzkOe/result.json`
  验证实际 MCP 后端发现。旧测试对所有 legacy 组件一律要求 unverified，
  已按音频、UI、动画的明确 native-only 合同改为 unsupported。

定向严格类型与 lint 通过。两份当前主报告的输入/产物哈希另见各自
verified-summary.json。开发时搬迁 Schema 测试遗漏 /2 引用和新测试的
宽类型 DTO 注解曾失败，已补齐后重跑；没有修改 /1 的原有成功标准。
这是能力合同接入和缺口可见性，不是计数器实现或完整 R10 资格。

## 隔离打包组件发现（2026-09-29）

`R10-BUNDLED-COMPONENT-DISCOVERY-v1.json` 冻结 UI state 与动画时钟的
交付入口检查。`npm run check:r10:bundled-component-discovery` 按 Studio
的 Node target、externals 和 mikktspace 插件规则编译真实 MCP 及组件
注册入口，将 bundle、TypeScript 依赖和项目夹具复制到仓库外临时目录。
人工发现子进程及实际 stdio MCP 均从该目录执行，原生可执行路径指定为
不存在的位置，以免将本机已有原生工具误算为发现依赖。

证据 `artifacts/r10-bundled-component-discovery-dzXTEd/result.json`：
四种配置 unselected、selected、invalid、legacy 的完整组件发现结果
跨两入口相同；`ui:state` 和 `animation:clock` 字段与编译器 Schema
一致，分别报告 not-selected、available、invalid-configuration、
unsupported，qualification 始终为 NOT_EVALUATED。selected 的目录
引用故意不存在，确认这里只检查选择，不把发现成功当作运行验证。

显式输入含 Node 可执行身份，在构建前冻结并在结束复核；隔离目录内
bundle、检查入口和 TypeScript 文件在执行前后逐字节核对。同目录
`verified-summary.json` 独立复核四组回执、输入及产物指纹。Lint 通过。

构建提示部分 worker 相对入口尚未打包：此最小夹具只运行只读发现，
没有执行写入、计算或原生会话，所以不据此宣称完整 Studio 安装包、
Player 无 Node 交付或 P59-04/P63 验收通过。历史三配置试跑 39VXLm
与四配置试跑 MkTq6v 保留，以上当前证据包含最终脚本和声明依赖指纹。

2026-09-29 补入[原生 UI 写入一致性](ROUND-10-NATIVE-WRITE-PARITY.md)：
五份源码的人工/MCP 字节一致、权限/重试/过期与多操作失败原子性、
三个独立原生进程重新打开后的 UI 状态与检查点一致均通过。UI 能力测试
目录增加正式入口，完整能力资格保持未验收。

## 实时运行连接的能力发现

2026-09-29：配置了 Studio 连接的 MCP 仅列出已实现 live adapter 的运行
工具，`tools/list` 与 `capabilities.list.tools` 同源。未接入的截图、性能
等运行工具不再在该模式中宣称可用，直接调用仍明确拒绝。独立 MCP 保留
原工具列表；其列出能力不表示全部后端都已实现。

实时原生 schemas 修正 run/resume/restart/advance 为 1–8 Tick；run 移除
不支持的 commands/inputs，提供 continuous；input 支持实际原生标量类型，
trace 可显式选择最多 256 个语义 component。参数错误仍由 owner 校验，
发现结果不取代执行验证。SDK 静态合同与运行连接可用性分别描述。

新增 `runtime.connection.describe`：独立模式明确 owner 为 MCP 进程；
连接模式经认证端点读取 Studio owner 的少量 checkpoint 字段，不启动或
推进世界，不发送完整渲染状态或连接凭据。发现只是配置投影，诊断成功才
证明该请求时连接可达；之后会话仍可能变化，写入继续受各自身份约束。
该低频工具成本为一次受字节/超时限制的 HTTP 往返，owner 端读取摘要；
没有吞吐或延迟资格声明。

冻结：`docs/testing/R10-LIVE-RUNTIME-DISCOVERY-v1.json`。
`artifacts/r10-live-runtime-bridge-v1/run-iFbdJj/result.json` 的 10 组真实
MCP 检查包含发现一致性、诊断不推进、未知参数/断线拒绝、独立模式，及
9 Tick 拒绝后状态不变、合法 runtime.run 经 owner 执行；原有共享会话与
隔离场景继续通过。`artifacts/r10-ui-session-owner-v1/run-EC70qe/result.json`
的 12 组 UI 所有权/独立 MCP 回归通过。定向类型与 lint 检查通过。
初次 `run-096jyG` 把本地 undefined 字段与 JSON 回执直接比较导致测试
失败，已按传输字段比较；最后诊断进一步限定为明确的 6 个 checkpoint
字段。此次未重跑完整产品构建，不以旧构建证明新增发现功能的打包交付。

P59-04 仍为 IN_PROGRESS；完整后端矩阵、写入一致性与性能资格尚未完成。

## 最终输入文件身份复核

2026-09-28：整组最终复核此前只验证前序测试输入的内容哈希。后序测试
把目录联接改指向根目录内另一个同内容文件时，前序输入的冻结实际路径
已改变，整组却仍 PASS。真实 Windows 联接失败基线保存于
`artifacts/r10-capability-acceptance-execution-v3/run-Jbwns3/redirected-link-probe.json`；
回执误报 PASS，新断言退出 1。

现于所有子测试结束后核对每个显式输入的 canonical path 与组开始时身份，
路径改变或不可解析报告 `ACCEPTANCE_INPUT_IDENTITY_CHANGED:<path>`。
内容、报告和可执行文件校验继续保留；稳定的根内联接允许通过。这是
现有 `/2` 冻结身份合同的修复，未新增公开协议字段或 Tick 工作。

冻结 `R10-CAPABILITY-ACCEPTANCE-EXECUTION-v3.json`，修复证据
`artifacts/r10-capability-acceptance-execution-v3/run-tV7njJ/result.json`：
14 类案例通过，重定向案例的两个子执行均成功但整组正确拒绝；真实 SDK
发现/MCP/独立 bundle 子执行通过，见同目录 `real-execution.json`。
修改文件 strict TypeScript 与定向 lint 通过。仍只覆盖显式输入，未证明
传递依赖、安装包身份、完整写入事务矩阵或性能资格；P59-04 不计完成。

## 整组验收冻结输入修订 /2

2026-09-28 修复跨测试修订漏洞：旧执行器只在各子进程启动时冻结各自输入。
若测试 A 改动仅由后续 B 使用的文件，B 会把新文件视为原始输入，最终整组
可误报 PASS。失败基线保留在
`artifacts/r10-capability-acceptance-execution-v1/run-Sa7Hij/future-input-probe.json`；
该旧回执实际为 PASS，而新回归要求 FAIL，因此断言退出 1。

`capability-acceptance-execution/2` 在首个子进程前解析并记录所有配方的
显式输入和可执行文件身份，回执新增 initialInputs/initialExecutables。
缺失、越界、缺入口或不可用执行文件整组 NOT_RUN，禁止先运行部分测试。
每个子进程前重新核对整组初始身份，并把其执行回执与初始哈希比较；后续
输入被前序测试改变时整组 FAIL，尚未运行的子进程不再启动。原有最终报告、
输入和执行文件复核保留。成本为冷验收时对显式文件的有界读取/哈希，不进入
发现查询或 Tick；单文件上限仍为 256MiB。

冻结预期 `R10-CAPABILITY-ACCEPTANCE-EXECUTION-v2.json`；证据
`artifacts/r10-capability-acceptance-execution-v2/run-09Jzb4/result.json` 与
同目录 `real-execution.json`。修改后续输入、缺后续输入、越界路径、缺执行
文件、遗漏入口、原有后序修改前序输入/报告、去重和正常执行回归通过；
真实 SDK 发现生产者经新入口执行通过。定向严格 TypeScript 和 lint 通过。
这仍仅覆盖宿主选择的显式输入，未证明完整传递依赖或安装身份；发现入口
仍未绑定资格，qualification 保持 NOT_EVALUATED，P59-04 不因此完成。

## 资源网格发现说明与实际消费一致

修正 `runtime-support.ts` 中过时的“Resource meshes require pending adapters”
说明：显式 /7 可通过 resource_catalog 选择 native-resource-catalog/1 的
OBJ/GLB 网格，使用稳定 ID、项目相对路径与内容哈希。继续区分目录选择与
内容验证；材质资源引用、纹理覆盖、其他基本体、透明和灯光不因此获得支持。
没有新增 SDK 或放宽原生内容验证，也没有把 UI/音频编辑器注册当作原生支持。

实际人工/MCP 发现回归通过：
`artifacts/r10-runtime-capability-discovery-v1/run-ZN1pAI/result.json`。
现有 OBJ 与 GLB 完整链路分别通过：
`artifacts/r10-native-mesh-v1/run-mnObqm/result.json`、
`artifacts/r10-native-mesh-v1/run-Ap1Hnv/result.json`。每条包含三次隔离
Player 运行与 Studio 检查点/呈现数据一致、真实 GPU 捕获、运行变更与
禁用/恢复检查；单资源 read_attempts=1、decoded_models=1、gpu_uploads=1、
cache_hits=11。报告源码/二进制哈希另行复核，定向类型与 lint 通过。
这些是已有消费者的修订复核，不是性能、完整渲染或全能力资格，P59-04
仍 IN_PROGRESS。

## 合同引用的宿主验收执行

新增构建/审计入口 `executeCapabilityAcceptance`：先复用定义准入，再将
合同 acceptance 中每个测试名解析到宿主维护、同后端的执行配方。缺失配方
或后端不匹配时整组 NOT_RUN，不启动部分测试；相同测试引用只执行一次，
回执保留全部 acceptance ID。该入口直接调用执行器，不接收外部 JSON
回执作为已执行证明，也没有增加项目或 MCP 任意进程执行入口。

每个子进程必须满足 execution/2；整组结束后重新核对所有已成功执行的
报告、显式输入及可执行文件。后续测试改变先前测试的输入或报告，即使
两个子进程都单独 EXECUTED，整组仍 FAIL。返回包含定义准入、逐测试执行
及最终修订绑定的 `capability-acceptance-execution/1` 记录。

冻结预期：`R10-CAPABILITY-ACCEPTANCE-EXECUTION-v1.json`。运行
`npm run check:r10:capability-acceptance-execution`，当前证据
`artifacts/r10-capability-acceptance-execution-v1/run-Gi1cbn/result.json`。
完整声明缺 Schema 拒绝、部分声明不完整、缺配方、后端错配、重复测试去重、
子进程失败及跨测试输入/报告修改检查通过；真实 SDK 发现生产者也经此入口
执行通过，回执见同目录 `real-execution.json`。严格定向 TypeScript 与 lint
通过。实际生产者检查覆盖 SDK 元数据、MCP/人工一致性及独立 bundle，
测试用合同不是内置能力完整声明，更不是 ctx.readField 实现正确性的证明。

此入口目前用于构建审计，尚未绑定安装能力发现；PASS 仅覆盖宿主选择的
显式输入与本地执行，qualification 始终 NOT_EVALUATED。完整依赖闭包、
安装身份与全能力验收仍欠缺，不改变现有注册声明含义或 P59-04 状态。

Prefab 创建、实例化、根对象 apply/revert 及显式原生目录写入现已具备
完整字节级人工/MCP对照、事务拒绝、原生生成和跨进程恢复证据；见
`ROUND-10-NATIVE-WRITE-PARITY.md` 的 Prefab 小节及
`artifacts/r10-native-prefab-write-parity-v1/run-M7FmTl/result.json`。
能力目录同步四个命令与测试入口，不据此声明完整能力或自主 AI 旅程通过。

## SDK 可用性原因 /2

发现接口已将最低清单版本与显式能力选择分开：requires-manifest-upgrade
只表示版本不足，requires-capability-selection 表示版本足够但未启用
requiredCapability。合同/Schema 同步升级 native-sdk-description/2，
避免 AI 把启用存档错误解释为升级清单。六版本、30 项操作、11 类非法
元数据、实际 MCP/人工一致性和独立 bundle 检查通过，详见
ROUND-10-NATIVE-SDK-DESCRIPTION.md；最新宿主执行证据为
`artifacts/r10-evidence-execution-v2/run-g9ayZO/result.json`。
这只修正发现合同，完整实现与性能资格未升级。

## 执行回执与本次报告关联

执行合同升级为 `capability-evidence-execution/2`，冻结预期见
`R10-EVIDENCE-EXECUTION-v2.json`。宿主把自身生成的随机执行 ID 通过
`CAPABILITY_EVIDENCE_EXECUTION_ID` 传给直接子进程，报告必须以自有
`executionId` 字段精确回传。旧的退出码、报告 PASS、路径与显式输入
哈希检查继续执行；缺失、错误及历史 ID 返回
EVIDENCE_EXECUTION_ID_MISMATCH，不能得到 EXECUTED。

真实缺陷复现：`artifacts/r10-evidence-execution-v2/replay-enOTxG/result.json`
中生产者仅复制上次 PASS 报告并退出 0，旧实现仍接受。修复后的相同探针
为 `replay-dp0Cgd/result.json`，正确拒绝。完整检查
`artifacts/r10-evidence-execution-v2/run-Ed8Dxs/result.json` 包含 12 类
拒绝、两次独立成功执行与真实 SDK 发现生产者；原始执行回执在同目录
execution.json，9 个显式输入匹配。真实报告为
`artifacts/capability-evidence-execution/run-ycnwys/result.json`，包含 30 项
SDK 声明覆盖、MCP/人工发现一致性与独立 bundle 检查，性能资格仍 NOT_RUN。
定向严格 TypeScript 与 lint 通过。

执行 ID 仅防止误用未确认本次执行的旧报告，不是签名或任意生产者诚实性
证明；不提供完整传递依赖、安装身份、后代进程隔离或最终能力资格。
发现入口仍 NOT_BOUND，注册与全范围资格不能因这项关联检查通过而升级。

## SDK 操作引用准入

补齐 `CapabilityReferences.sdk`：宿主按 backend 提供 SDK 操作集合，
`admitCapability` 将合同中的每个 SDK 名称与对应集合核对。虚构操作、
将旧版操作写入原生合同，以及缺少该后端目录时，complete 声明拒绝；
partial 声明保留并列出 `sdk:<backend>:<operation>` 或
`sdk:<backend>:catalog-unavailable`，references 为 UNRESOLVED。

打包目录中的原生名称与 `runtime.sdk.describe` 共用操作表，通过独立集合
返回；修改一份目录不会污染后续调用。此集合表示安装版本的操作名称，
不替代项目清单最低版本、组件选择与权限校验。没有给旧后端编造支持目录，
源码 Schema/测试配方扫描也不会自动取得 SDK 引用资格。

冻结预期为 `R10-CAPABILITY-SDK-REFERENCES-v1.json`，运行
`npm run check:r10:sdk-references`。修复前真实失败记录为
`artifacts/r10-capability-sdk-references-v1/run-IQoW04/result.json`：
`invented.read` 未被拒绝；修复后四类拒绝及已知操作解析通过，证据为
`artifacts/r10-capability-sdk-references-v1/run-AfP3yK/result.json`。
该检查注入合成测试名称以单独验证 SDK 准入，不据此证明内置能力完整。

仓库外独立 JS 包验证通过：
`artifacts/r10-bundled-capability-references-v1/run-VJwFzx/result.json`。
原准入与源码目录回归分别为 `r10-capability-admission-v1/run-Ee0SLN`、
`r10-capability-references-v2/run-pwLbcy`；真实 MCP/共享发现回归为
`r10-runtime-capability-discovery-v1/run-Nt9gcr`。宿主再次实际执行 SDK 检查，
当前回执为 `artifacts/r10-evidence-execution-v1/run-9CKmwM/execution.json`，
操作集合与 SDK 声明 AST 一致，集合隔离成立。严格类型与 lint 检查通过。
完整能力合同、安装测试及执行资格仍未完成，P59-04 保持 IN_PROGRESS。

## 显式输入修订绑定

新增宿主审计函数 `verifyCapabilityEvidenceRevision`。宿主选择报告相对路径、
预期SHA256、结果/哈希字段及必需输入清单；先验证报告字节，再要求结果为
PASS，核对每个必需输入的报告哈希与当前字节。缺失、修改或未记录输入，
失败/未运行结果、非法路径及真实目录联接越界均返回 MISMATCHED，且不生成
inputRevision。MATCHED 的 inputRevision 由排序后的路径/哈希对确定。

这是显式输入匹配，不是可信执行认证：选择来自宿主，不能接受项目声明的
“可信报告”；没有证明全部传递依赖、运行中修订不变或安装二进制身份。
调用应放在构建/验收审计，不进入Tick或常规能力发现。SDK发现继续保持
evidence=NOT_BOUND，资格继续 NOT_EVALUATED；没有凭此解除完整注册门禁。
后续仍须完整依赖闭包及安装产物绑定；下面的宿主执行回执补充本地执行观察，
不将普通 JSON 报告升级为可跨信任边界的认证。

冻结预期 `R10-EVIDENCE-REVISION-BINDING-v1.json`；命令
`npm run check:r10:evidence-revision`。当前结果
`artifacts/r10-evidence-revision-v1/run-Kb53U3/result.json`：16个拒绝案例通过，
涵盖源码/二进制/夹具改动、报告篡改、输入遗漏、失败结果和Windows联接逃逸。
脚本还实际运行SDK发现生产者（退出码0），将
`artifacts/r10-native-sdk-description-v1/run-wGTySQ/result.json` 的报告SHA256
与九个显式输入匹配。原报告性能qualification仍为NOT_RUN，未被改写。
严格类型和lint检查通过。本项整体仍IN_PROGRESS。

## 宿主观察的实际执行

`executeCapabilityEvidence` 在构建/审计进程中执行宿主选定的程序和入口，
不提供项目或 MCP 任意执行入口。每次生成独立报告路径，通过
`CAPABILITY_EVIDENCE_REPORT` 传给子进程，避免复用已有 PASS 文件。
执行前后核对可执行文件及显式输入的真实路径与 SHA256，入口必须在输入
集合中；零退出、有效 PASS 报告及原有修订校验全部满足才返回 EXECUTED。
超时、非零退出、文件变化、缺失或输入未记录均返回 REJECTED。

冻结预期：`R10-EVIDENCE-EXECUTION-v1.json`。运行
`npm run check:r10:evidence-execution`，当前证据：
`artifacts/r10-evidence-execution-v1/run-forUYT/result.json`，实际 SDK 检查回执
见同目录 `execution.json`。九个拒绝案例及两个独立成功执行通过；其中
“写出 PASS 后退出7”和“修改输入并记录新哈希”的报告均通过旧修订校验，
但新的执行回执正确拒绝。真实 SDK 发现生产者退出0，九个显式输入匹配，
同时记录当前 Node 可执行文件哈希。严格类型与 lint 检查通过。
原修订绑定检查回归通过，证据为
`artifacts/r10-evidence-revision-v1/run-4WDXsR/result.json`；看板同步与文档
一致性检查通过，仍为 1/15 验收完成。

这个同步执行器仅供构建/审计使用，不进入 Studio 主进程交互或 Tick。
直接子进程有超时及输出上限，不能据此声称后代进程隔离。输入前后相同
也不证明整个执行期间不可变。回执是宿主现场观察，没有签名或跨信任边界
验证；不能接受项目提供的序列化回执作为可信证据。完整传递依赖、安装
Player 身份、能力写入矩阵与最终资格仍待完成。SDK 发现继续 NOT_BOUND，
原检查报告性能资格保留 NOT_RUN，P59-04 不勾选。

## 打包运行时引用目录

Studio 组合层现在通过 `bundledCapabilityReferences(STUDIO_COMMANDS)` 提供
可信宿主目录：四组 descriptor Schema ID 来自静态打包、实际编译的验证器，
命令来自同一分发器。目录不读取项目提供的清单，也不扫描仓库 schemas 或
package.json。各次构造返回独立集合，不能通过修改一份结果污染后续查询。

准入结果增加可选 `referenceScope: bundled-runtime`。当前未随运行时安装
开发测试实现，tests 集合为空，因此各能力声明中的测试名称列为 unresolved；
不能把源码中的 npm 配方当作安装可执行测试或通过证据。Schema 和命令引用
已可解析，不会因测试缺失而误报它们缺失。四组仍是 INCOMPLETE、
qualification=NOT_EVALUATED。外部直接使用未提供目录的注册表仍返回
NOT_CHECKED，源码构建验证仍可使用独立的 source catalog。

`capabilities.list` 复用 Studio snapshot 的能力描述，避免两条组合路径产生
不同准入结果。`component.types` 也使用相同宿主目录执行注册检查。

冻结预期：`R10-BUNDLED-CAPABILITY-REFERENCES-v1.json`。命令
`npm run check:r10:bundled-references`；当前证据
`artifacts/r10-bundled-capability-references-v1/run-1lNMSX/result.json`。
检查在仓库外新进程中仅使用JS bundle及宿主命令列表，验证四组Schema、
缺测试/命令时拒绝完整声明及集合隔离；记录源码与实际bundle文件哈希。
构建关闭public目录复制，不将源码文档带入隔离目录。

实际MCP/Studio一致性见
`artifacts/r10-runtime-capability-discovery-v1/run-fTURpJ/result.json`；
准入回归 `artifacts/r10-capability-admission-v1/run-UA6VL8/result.json`、
源码引用回归 `artifacts/r10-capability-references-v2/run-QO2HHh/result.json`、
SDK发现回归 `artifacts/r10-native-sdk-description-v1/run-0eAsRn/result.json`
通过。定向严格类型与lint检查通过。

本次证明运行时所含资源的可解析性，不证明安装产物身份可信、测试已执行、
证据与当前二进制匹配或性能资格。上述证据绑定及完整能力合同仍待实现。

## 原生 SDK 操作发现

只读 `runtime.sdk.describe` 与 `capabilities.list.runtimeSdk` 已接通，
覆盖当前26项SDK操作的版本、成本、可见性、限额与诊断。当前修订的真实MCP、
人工命令及独立bundle检查通过，见[实施与证据](ROUND-10-NATIVE-SDK-DESCRIPTION.md)。
成本不是时延测量；执行证据尚未绑定，四组通用能力合同仍不完整，
本项继续 IN_PROGRESS。下文是各实施阶段记录，不能把历史缺项或通过结果
脱离其修订和范围使用。

## 原生2D写入事务slice（2026-09-25）

后续 `/5` 扩展已通过22步人工/MCP一致性，覆盖父子变换、状态继承、子树删除
及循环提案无源副作用；当前证据为
`artifacts/r10-native-write-parity-v3/run-q5mm50/result.json`，范围与预期校准
见下述写入一致性记录。能力目录已补充对应命令和测试配方；没有据此升级完整注册。

[写入一致性记录](ROUND-10-NATIVE-WRITE-PARITY.md)已覆盖原生角色/相机创建、
组件添加、移动/旋转/缩放的人工命令与实际MCP事务比较；审批字节、错误哈希、
未授权直接调用、过期基线及重试源指纹检查通过。证据为
`artifacts/r10-native-write-parity-v1/run-qkr5n1/result.json`。原生推进及呈现
数据断言通过，不等于模型自主AI旅程或全引擎写操作覆盖，P59-04仍未收口。

## 源工程引用解析（2026-09-25）

准入支持由可信引擎组合层提供的Schema/命令/测试目录；未提供目录时，
implementation=complete声明直接拒绝。partial声明仍可发现，references明确
为NOT_CHECKED；提供目录后为RESOLVED或UNRESOLVED，缺项包含具体引用。
普通发现不扫描文件系统目录，不把测试配方存在当作测试执行通过。

`readCapabilitySourceCatalog`用于源码/构建验证，读取实际Schema的$id及
package.json测试脚本名称，命令取自Studio的STUDIO_COMMANDS导出。输出源文件
哈希，拒绝重复Schema ID及越出引擎根目录的资源。此目录仅证明源码树引用，
不证明打包产物包含Schema或可以执行开发测试；安装目录组合仍待完成。

冻结预期`R10-CAPABILITY-REFERENCES-v1.json`；证据
`artifacts/r10-capability-references-v1/run-bLStFC/result.json`。当前目录包含
41个Schema ID、194个命令、211个脚本配方。四组既有能力的schemaId均未匹配
该目录，UI组另缺buildMetadata；保留标识及历史验收，列缺项而不做虚假映射。
原17项准入回归见`r10-capability-admission-v1/run-dkGIYF/result.json`；真实
MCP/共享发现回归见`r10-runtime-capability-discovery-v1/run-XQEiJL/result.json`。
类型/lint通过。下文“不验证外部引用”是上一实现阶段的记录，目前以本节的
源码引用范围为准；证据真实性、修订匹配和执行资格仍未完成。

## 声明准入检查（2026-09-25）

共用能力注册表调用`admitCapability`，输出`capability-admission/1`：
declaration为INCOMPLETE或READY，qualification固定NOT_EVALUATED。新增
`capability-contract/1`定义后端、实现声明、SDK、限额、成本模型与计数器、
诊断及垂直验收场景。Schema为`schemas/capability-contract.schema.json`。

声明implementation=complete时，缺Schema标识、命令、测试、版本、构建数据或
上述合同字段将返回CAPABILITY_REGISTRATION_INCOMPLETE；还检查SDK成本覆盖、
成本操作引用、验收测试引用及验收ID唯一。partial声明可保留并列出缺项。
现有四组内置能力均缺该新合同，因此显示INCOMPLETE；不修改其历史验收。

这是声明准入，不是执行资格：READY只表示字段和内部引用齐全，不验证外部
Schema/命令是否已安装，不验证证据文件真实性、修订匹配或性能结果。当前
没有内置能力藉此声明R10完整。上述解析与证据绑定仍须补齐才可收口P59-04。

冻结预期`R10-CAPABILITY-ADMISSION-v1.json`；17类拒绝案例、partial缺项反馈、
合成完整声明及Schema检查见
`artifacts/r10-capability-admission-v1/run-AC96Kj/result.json`。合成声明仅用于
准入测试，不是产品能力通过证据。真实MCP与共享命令的完整能力描述（含
admission）一致性回归通过，证据为
`artifacts/r10-runtime-capability-discovery-v1/run-xj5Uzz/result.json`；类型/lint通过。

## 后端组件发现（2026-09-25）

共用能力注册表为项目组件增加`runtimeSupport`，合同
`component-runtime-support/1`，Schema为
`schemas/component-runtime-support.schema.json`。人工`component.types`、
Studio快照与MCP`capabilities.list`使用相同项目描述。它只说明安装后端与
当前清单选择，不证明整个Scene加载成功或性能达标；qualification始终
NOT_EVALUATED。其他发现字段（例如动画功能目录）仍需相应后端合同整合。

- 原生已选内置组件：available，并限定数据或当前2D呈现范围。
- 未选内置组件：not-selected；当前原生无消费者的其他引擎组件：unsupported。
- 自定义组件：unverified，必须由选定原生registry的Schema验证，注册名不赋予
  物理/渲染等引擎行为。
- 清单缺失、未知版本、非法内置选择或解析失败：invalid-configuration，保留
  native-sdk-v2身份；没有回退旧后端。
- 旧项目：legacy-v1/unverified；本次不重新认证R8/R9能力。

原生执行加载与发现共用安装内置类型集合；每次发现读取最新清单，有1MiB
上限并拒绝越出项目的清单路径。返回描述独立复制，不能修改全局注册表。

冻结预期：`R10-RUNTIME-CAPABILITY-DISCOVERY-v1.json`。证据：
`artifacts/r10-runtime-capability-discovery-v1/run-t69V9K/result.json`及同目录
`mcp.json`。测试实际启动MCP服务并与共享命令返回值比较；覆盖选择变化、
缺失/损坏清单、未知版本、描述隔离、旧项目和逐条Schema校验。额外验证1MiB超限及真实Windows目录联接越界拒绝。类型/lint与
`node scripts/check-r10-native-project.ts`原生加载/输入/恢复冲突回归通过。

尚缺：缺Schema/命令/验收证据时禁止完整注册、成本/诊断/构建合同、各已接入
能力的人工AI写操作结果及批准哈希一致、过期/权限/重试无副作用证据。
