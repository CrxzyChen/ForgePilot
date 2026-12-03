# P38 模型观察增量记录

## 2026-09-08：无窗口原生 GPU 截图基础

状态：实现增量，**不是 P38-01 验收通过**，产品仍为 20/40。

`crates/player/src/main.rs` 的 `--render-snapshot` 在存在 Mesh3D 时使用
与原生 Player 相同的 GPU 绘制管线、材质、纹理和深度处理。离屏入口不创建
Window 或事件循环；无网格的 2D 截图保留原有 CPU 路径。无窗口确定性模拟
`--observe-runtime` 仍不依赖 GPU；GPU 仅用于图像观察。

可执行检查：`node scripts/check-p37-native-glb.ts`。

- 构建记录：`artifacts/r6-p38-offscreen-build-v2.log`。
- 回归记录：`artifacts/r6-p38-offscreen-recovery.log`，进程 96720，exit 0。
- 夹具：`artifacts/r6-native-glb-bRdGFr`，是开发者测试项目，不是内置 Copilot 独立制作游戏。
- `offscreen-parity.json`：Tick 1 离屏与原生窗口像素完全一致，重复截图字节一致。
- `physical-resource-recovery.json`：物理资源缺失、空文件和损坏等输入在验证、窗口与
  离屏入口均拒绝；恢复原资源后无需重建即可恢复原图；失败保留最后有效离屏 PNG。
- 超过 4096 的截图尺寸以 `OBSERVATION_VIEWPORT_BUDGET` 拒绝，不覆盖原图。
- 完整 `npm run check`，日志 `artifacts/r6-p38-offscreen-full-check.log`，进程 97075，
  exit 1：运行期间新增源码，打包阶段的 `assertReleaseSourceUnchanged` 正确拒绝候选。
  不算通过；当前增量完成后需固定源码重跑，不得复用此候选作为交付包。

目前证据范围是原生截图基础。尚未完成模型观察 MCP、真实图像内容返回、
前/侧/透视多视图、源哈希/相机/生成器版本绑定，以及 Studio 内置 Copilot 的
实际模型观察和修改闭环。不得用几何 JSON、文件存在或此夹具代替上述验收。

后续内置 Copilot 账号验证使用用户指定的 `gpt-6-astra` / `medium`，
须通过 Studio 自身接口核对可用性与实际轮次参数，不静默替换。

## 三视角投影增量

`studio/model/model-observation-views.ts` 提供与项目写入无关的确定性观察投影。
前视、侧视和斜视均明确标为透视投影，按模型包围球和视口宽高比取景；
每个观察 ID 绑定源哈希、构建哈希、网格哈希、适配器版本、相机、视口和部件 ID。
旧源哈希、空几何和超预算视口拒绝，不产生伪成功。

`node scripts/check-p38-model-observation-views.ts --gpu` 已 exit 0，
日志 `artifacts/r6-p38-model-views.log`。测试使用偏离原点的不对称模型，验证
三张实际 GPU 图像均含红色模型像素且不同，并验证同输入投影可重复、源冲突拒绝。
该模块尚未接入公共 MCP 命令；不据此增加完成计数。
三视角模块是在完整回归运行期间新增，其专门测试结果不代表完整回归已覆盖该模块。

## 观察源准备与失效检查

`ModelResourceService.prepareObservation` 复用正式 GLB 导出和纹理资源完整性校验，
返回内存候选及源文件、资源清单、纹理哈希守卫；不执行资源发布。
`verifyObservationGuards` 供异步截图结束时再次校验，变化后拒绝返回过期结果。
专门脚本已验证候选字节与正式导出一致、项目文件保持不变、清单或模型内容变更
使守卫失败、原字节恢复后守卫通过。这仍是内部准备接口，尚非端到端 MCP 观察。

## 异步截图增量

`model-observation-capture.ts` 在独立临时目录渲染三张真实 PNG，限制单次渲染
30 秒、诊断输出 64 KiB、单图 20 MiB。仅传递必要系统环境，不继承凭据。
每帧前后及整体返回前重新检查源守卫；取消或执行失败不会返回部分成功结果。
子进程关闭后才释放本次自行创建的临时目录。

`artifacts/r6-p38-async-capture.log`（进程 24485，exit 0）记录真实 GPU
三视角结果、预取消、不可用可执行文件拒绝、异步阶段源守卫失败检查。
目前仍未接入公共 MCP；后续应接到共享异步命令入口并返回 MCP 图像块，
同时补齐导入模型路径与执行中取消测试。

## 真实共享命令与 MCP 接线

`StudioCommandRegistry.executeAsync('model.observe')` 通过受限模型工作进程准备配方、
使用原生异步离屏截图，并以异步文件守卫校验源依赖。MCP 使用同一命令，返回
三个 `image/png` 图像块；结构化内容只含绑定和图像哈希，不重复嵌入大段 base64。

`node scripts/check-p38-model-observation-mcp.ts` 已 exit 0（76018），日志
`artifacts/r6-p38-mcp-observation.log`，夹具
`artifacts/r6-mcp-test-temp/p38-observation-mcp-nVSshQ`。证明真实 stdio MCP 与共享
命令的三张图像逐字节一致，源哈希和图像哈希绑定正确，源文件/资源清单未修改，
预取消拒绝。夹具由开发者建立，不是内置 Copilot 完成游戏的证据。

此入口目前仅处理配方模型，导入模型、多请求限额、执行中取消和完整固定源码门禁
仍待补齐；P38-01 继续未完成。

## 后续增量：并发、取消与导入模型

捕获服务增加进程内最多两个观察的限额，覆盖源校验到截图清理全过程。
`artifacts/r6-p38-observation-cancel.log`（22330，exit 0）验证真实渲染进程启动后
取消、第三请求拒绝、失败释放容量、正常三视角恢复。

准备工作进程增加规范导入描述符路径支持，复用 `preparePublication` 的只读
GLB 候选和依赖守卫，并从当前导入覆盖层构建观察取景数据。没有应用发布事务。
`check-p38-import-observation.ts` 在已完成 P37 的隔离 GLB 夹具上通过
共享命令/MCP 三图哈希对照、源描述符保持不变、旧源哈希拒绝：
`artifacts/r6-p38-import-observe-glb.log`（25098，exit 0）。
glTF/OBJ 对照尚在运行；全量固定源码门禁、账号与完整 P38 合同仍未完成。

后续结果：glTF/OBJ 顺序进程 74150 已 exit 0，分别见
`artifacts/r6-p38-import-observe-gltf.log` 与 `artifacts/r6-p38-import-observe-obj.log`。
至此三种导入格式的本项对照均通过，但使用的是 P37 夹具，不替代新建游戏验收。

## MCP 取消通知

按 [MCP 2025-06-18 cancellation](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities/cancellation)，
`notifications/cancelled` 的 requestId 传递到观察命令的 AbortSignal，清理完成后
不返回已取消观察的响应；未知/无效 ID 忽略，不中止无关调用。
`artifacts/r6-p38-mcp-cancel.log`（30948，exit 0）通过真实 stdio 测试：取消后没有
观察响应，后续 ping 正常，正常观察的三图共享/MCP 对照继续通过。
工具目录说明与 `model.describe` 已包含观察入口。

以上仍不等于 P38-01 完整验收：需补齐项目使用知识、诊断与固定源码整体门禁，
并检查观察信息是否足以驱动内置 Copilot 的真实修改闭环。

## 新项目建模知识初始化

新增 `templates/3d/files/.agents/skills/author-static-model/SKILL.md`，补齐已有
`edit-imported-model` 的真实图像观察流程；3D AGENTS 片段引用两个 Skill。
说明区分配方/导入覆盖层、当前源哈希、预览与正式发布、取消及失败处理，
不要求直接写源文件，也不把 Studio 界面风格强加给游戏模型。
两个 Skill 均通过 skill-creator 的 `quick_validate.py`。

接线门禁改为通过 ProjectManager 创建真正的 `empty-3d` 项目，不再复制示例。
`artifacts/r6-p38-empty-project-observation.log` 已 exit 0：验证 Skill 内容按模板
初始化且根 AGENTS 可发现，并在新项目上通过共享命令/MCP 图片及取消对照。
测试模型仍由开发者夹具写入，不是 Copilot 独立作者证据。已有用户项目未被迁移或覆盖。

## 源版本绑定的几何诊断

新增 `model-observation-report.ts`，报告每个稳定部件 ID 的尺寸、顶点/三角形数、
材质 ID、有效索引与精确零面积三角形计数。无效索引或非有限坐标阻止观察；
退化三角形以带部件 ID 的诊断报告。报告显式不评价美术风格、玩法适配、碰撞、
封闭性和自相交，不把渲染成功宣传成完整质量通过。

观察绑定包含该报告，MCP 返回的报告与图片具有同一个源哈希。
单元检查覆盖 4×2×1 模型尺寸、12 个面、退化和无效输入；真实新项目 MCP 检查
验证报告内容与源绑定。`artifacts/r6-p38-observation-quality.log`，26965，exit 0。

## 执行进度与固定源码回归入口

共享异步命令提供读取、构建、前/侧/斜视渲染及最终源校验六步通知。
MCP 仅在调用方提供有效 `_meta.progressToken` 时发送 `notifications/progress`，
严格递增且关联原令牌，取消后停止；不把阶段数伪装成耗时预测。
依据 [MCP progress](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities/progress)。
`artifacts/r6-p38-observation-progress.log`（27509，exit 0）验证共享/MCP 六步消息
一致、令牌/total 正确、最后事件是工具结果，正常图像及取消回归仍通过。

新增 `npm run check:p38:observation`，覆盖已编译 Player、三视角/报告/取消/并发
以及空白新项目的共享/MCP 对照。它不是完整 P38 模型选择和账号门禁；三种导入
夹具的观察测试另见上述日志。
当前准备冻结源码顺序运行该门禁及 `npm run check`，结果尚未验收。

后续终态：进程 70585 已 exit 0，`artifacts/r6-p38-observation-gate.log` 和
`artifacts/r6-p38-observation-frozen-check.log` 记录观察门禁及完整回归通过。
运行期间没有继续编辑源码。打包、实际解包安装、便携卸载及用户数据保留通过；
回归包 SHA-256 为 `7dce0ef3ea4095b21df4c1e3dc5f4f3cb825f4c18f4b026719c5165e79fd9883`。
该包来自当前开发工作区，不是 P40 干净源码最终交付包，不替代独立观察或负责人验收。

解除源码冻结后仍需补充新建三格式夹具、真实 Copilot 界面进度和完整建模闭环等证据。
产品计数保持 20/40，P38 不因本次完整基础回归通过而整体完成。

## 可重建三格式观察门禁

新增 `scripts/fixtures/p38-fresh-import.ts`，使用独立定义的四面体数据直接编码
GLB/glTF/OBJ，不使用 ForgePilot 导出器，也不依赖旧项目或 artifacts 中的外部模型。
每种格式通过 ProjectManager 新建空白 3D 项目，经共享 ChangeSet 导入，随后执行
共享观察/MCP 对照。断言包括三图不同、每图有实际红色模型像素、源哈希一致与旧源拒绝。

GLB/glTF 通过日志为 `artifacts/r6-p38-fresh-observe-glb.log`、
`artifacts/r6-p38-fresh-observe-gltf.log`。第一次 OBJ 夹具包含约定子集不支持的
MTL `d` 字段，正确被阻止；原始失败见 `artifacts/r6-p38-fresh-observe-obj-diagnostic.log`。
移除不必要的字段后，通过 `artifacts/r6-p38-fresh-observe-obj-v2.log`（24874，exit 0）。
没有放宽导入器校验。这些独立合成用例补充而非替代已有复杂外部模型测试。
三种新项目用例已加入 `check:p38:observation`；本次新增测试后尚未重跑整条全量回归。

## MCP 创建、修改、构建、观察纵向用例

`check-p38-model-observation-mcp.ts` 不再直接写入模型配方：新建项目后经真实 MCP
执行创建预览、ChangeSet 提案/应用、查询、观察，再预览和应用部件尺寸修改。
批准由测试控制器调用 Studio 既有批准服务完成，未批准的 MCP apply 必须拒绝；
这不向 AI 暴露自批准能力。

断言修改预览不改文件、修改后源哈希变化、报告尺寸为 1×2×3、前视图哈希变化、
旧源观察被拒绝。随后通过 MCP 启动持久模型构建、读取成功状态、用相同幂等键
重试得到同一任务，并读取当前源版本的 12 面构建结果，`published` 仍为 false。
日志 `artifacts/r6-p38-mcp-authoring-build-loop.log`（18034，exit 0），夹具
`artifacts/r6-mcp-test-temp/p38-observation-mcp-Hstmn2`。
这是接口纵向测试，不是内置 Copilot 自主规划或完成游戏的证据。

## 完整观察门禁与基础回归终态

进程 46645 已 exit 0：更新后的 `check:p38:observation`（包含新建三格式夹具及
MCP 创建/修改/构建链）与 `npm run check` 顺序通过。日志为
`artifacts/r6-p38-complete-observation-gate.log` 和
`artifacts/r6-p38-complete-observation-check.log`。运行期间保持源码冻结。
实际 ZIP 解压安装、便携卸载与用户数据保留通过；回归包 SHA-256 为
`b85fdf2609146241c1896fb929a82ac03fce84811c18bb8234dd4490ae6073ed`。
这是开发工作区回归包，不是 P40 干净源码发布或独立参与者验收。

## 命令发现补齐（未整项验收）

解除冻结后审计发现：`model.describe` 只有操作名称，没有编辑字段 Schema，
与项目 Skill 要求“按发现协议操作，不猜字段”不一致。新增测试先在
`artifacts/r6-p38-discovery-before.log` 复现缺失。

现增加自包含 `operationSchema`，复用配方定义；操作必需字段和可更新部件字段
与共享 reducer 共用清单。补充持久构建工具及观察说明，并删除过时的
“game runtime integration pending”。修复后的真实 MCP/共享命令测试通过，
见 `artifacts/r6-p38-discovery-after.log`。这批改动发生在 46645 之后，
不能引用此前完整回归作为当前源码通过证据，仍需当前源码专项及完整回归。

剩余审计缺口包括 imported model 的 Copilot 选择上下文、引用场景解析、
真实 Copilot 进度与自主使用能力，以及动态模型目录及实际账号轮次验证。
产品计数保持 20/40，未勾选 P38-01 或其他 P38 验收项。

类型检查（8717，exit 0）及发行构建的真实 MCP 发现/共享命令测试通过，后者日志为
`artifacts/r6-p38-discovery-bundled.log`。随后同进程 21250 的观察门禁 exit 1：
中途源变更用例在渲染阶段先失败，收到笼统 `MODEL_OBSERVATION_RENDER_FAILED`，
并未到达预期源修订检查。原始记录保存在 `artifacts/r6-p38-discovery-observation.log`。
没有弱化断言、跳过或删除失败。

补充渲染退出诊断，仅返回受限原因、数值退出码和终止信号，不返回可能含项目数据的
stderr/stdout。超时、输出超预算、启动失败和进度回调异常可区分；取消仍等待子进程
关闭后清理。缺失程序测试要求明确 `spawn-ENOENT`。正在以
`artifacts/r6-p38-discovery-observation-diagnostic.log` 重验；即使重验通过，
也不据此声称上次原生失败的根因已查明。

重验进程 78763 已 exit 0，包含三视角、真实 MCP 和新建 GLB/glTF/OBJ 用例。
下一步对当前源码运行完整回归；P38 及原生间歇失败根因仍不据此标为完成。

完整回归进程 36312 已 exit 0，日志
`artifacts/r6-p38-discovery-full-check.log`，实际解包安装与用户数据保留通过。
回归包 SHA-256：`f49b77fe236b0c27d740346acd77459dd942598267f6596e8efa666b86f85488`。
保持开发回归包性质，不替代 P40 或证明间歇失败已根治。

## 导入模型选择上下文（开发中）

只读重现使用新建 GLB 夹具 `p38-fresh-glb-gHGfnv/projects/game`：将真实部件 ID
传给 `modelDocumentContext` 后返回 `modelId:null`、空选择及 `valid:false`。
原因是所有模型文件均按配方解析，导入描述符没有独立上下文通路。

现在复用共享导入预览的模型/部件摘要，要求摘要哈希同时匹配当前文档内容与磁盘基线；
缺失或陈旧摘要明确返回 `unavailable` / `stale-preview`，不作为有效选择。
异步哈希前复制部件数组，避免摘要或选择在等待期间改变。Copilot 上下文拒绝不同磁盘
修订的缓存摘要。Inspector 仍保留禁用的旧摘要直到新预览到达，避免卸载后丢失局部撤销。
没有修改 Studio 布局或主题。

扩展 `check-p36-model-context.ts`，先复现失败再通过；UI 契约与类型检查通过
（15792，exit 0）。真实 Electron 通过既有导入流程、部件树、Composer 和 IPC
验证上下文，模型提供方调用由测试截获，不能算真实账号/Copilot 创作。
正在运行 GLB 用例，日志 `artifacts/r6-p38-import-context-electron-glb.log`；
引用场景解析、当前源码完整回归及整项 P38-03 验收尚未完成。

首次真实 GLB 用例（60017，exit 1）通过 Composer 上下文断言后，失败于名称编辑的撤销：
过早清空共享 UI 摘要导致编辑表单临时卸载，丢失局部历史。撤回 UI 摘要清空，保留
原有哈希不一致时禁用机制；仅在发送上下文时拒绝陈旧摘要。原失败日志保留，重新验证。

GLB 重验 39810 已 exit 0，日志 `artifacts/r6-p38-import-context-electron-glb-v2.log`，
真实 Composer→IPC 的语义选择及磁盘哈希、名称编辑、精确撤销和重导入均通过。
这是开发者自动化，`providerCalls:0`、`independentHuman:false`，不冒充账号模型验证。

## 已保存模型的引用上下文

新增只读 `model.context.references({path, expectedSourceHash})`，由同一个命令注册表
提供给 Studio 和 MCP。读取当前源与资源清单，通过模型来源身份匹配所有资源 ID，
复用场景/Prefab 引用扫描；多资源仍只扫描一次文件。结果包含源/清单哈希、资源 ID、
引用与文档哈希、修订、完整性和诊断。它不证明资源几何有效，不包含未保存编辑、
脚本文本或运行时引用，更不构成写入授权。

Copilot 发送附带此结果，失败明确保留 `complete:false` 与诊断，不误报零引用。
异步返回后保留现有文档内容/代次检查；引用描述已保存源版本，与脏编辑上下文区分。
原单资源扫描仍保持既有修订格式与返回契约。

`check:p38:context` 新增核心门禁：导入/配方选择、异步摘要拷贝、陈旧选择、多个资源、
场景/Prefab、源哈希冲突、重复/不一致资源身份和不完整扫描。核心门禁与类型检查通过，
日志 `artifacts/r6-p38-context-core.log`、`artifacts/r6-p38-context-types.log`。
正在运行 54283：真实三格式 Composer 上下文（含引用断言）及 MCP/GPU 观察回归，
日志前缀 `artifacts/r6-p38-context-integrated-`。尚未更新验收计数。

已补充模型源经目录链接逃逸的负例，使用隔离目录 junction，要求拒绝并返回
`MODEL_TRANSACTION_PATH_UNSAFE`；`artifacts/r6-p38-context-path-guard.log` 通过。
加入引用结果断言的 GLB 真实界面用例已通过，gltf/obj 与后续观察尚在同一进程中执行。

## 完整语义差异

`check-p38-model-diff.ts` 先复现删除未使用材质不出现在 `changedMaterialIds` 中，
失败记录 `artifacts/r6-p38-model-diff-before.log`。改为比较前后材质 ID 的并集，
与部件差异采用同样逻辑；未使用材质删除不会虚报影响部件。
参数变化仍能报告实际受影响部件，材质修改/部件删除/未知操作拒绝及只读预览通过。
已加入 `check:p38:context`，通过日志 `artifacts/r6-p38-model-diff-after.log`。
这项修正在界面矩阵启动后发生，当前完整修订仍需统一重新构建与回归，不将旧构建
的界面结果声称为此修订已完整通过。

进程 54283 已 exit 0：GLB/glTF/OBJ 三种真实 Electron 导入、Composer 上下文、
名称编辑/精确撤销及重导入通过；随后实际 GPU/MCP 三视图与新建三格式观察通过。
对应日志为 `artifacts/r6-p38-context-integrated-{glb,gltf,obj,observation}.log`。
这些 Composer 检查包含已保存引用源哈希和完整性断言，供应商请求仍为 0。
接下来冻结当前全部修改、重建并执行当前源码的核心/打包 MCP 与完整回归，
不提前将 P38 验收项改为通过。

## 当前源码统一回归完成

进程 57624 已 exit 0，依次执行 `check:p38:context`、`build:electron`、
`node scripts/check-p35-model-authoring.ts --bundled` 与 `npm run check`。
日志为 `artifacts/r6-p38-context-frozen-{core,build,mcp,full-check}.log`。
完整回归确认 ZIP 实际解压安装、便携卸载、用户数据保留和旧 Tank 排除通过。

包 SHA-256：`8f52f183541344c1938e651dcf451e190c1f4ca09dd81be796636c9700a530be`。
清单源码内容 SHA-256：`46529a923619f388ba3bce01fabb8b02ee0eab145a38a24be44a51ca95de9ea6`；
基线提交 `36427446f7a737f517ee94343c5bbc423fbce5b1`，`dirty:true`，1649 个源码文件。
这是一份绑定开发工作区的回归包，不是 P40 干净源码发布或独立观察验收。
测试期间源码保持冻结；本记录在进程结束后补入，不属于上述内容哈希。

下一缺口已核实：新项目模板已有建模 Skills，但旧项目的预览式知识升级尚未接通。
必须保留用户自定义 AGENTS/Skills，复用 ChangeSet 预览、配置化批准、应用及撤销，
不能直接覆盖旧文件，也不能以新建项目测试代替旧项目迁移验收。
P38 完成计数仍未增加；Astra / medium 真实账号轮次验证和 P39/P40 仍待执行。

## 旧项目知识升级：只读候选

新增 `studio/project/model-knowledge-plan.ts`：从宿主指定的可信模板读取固定的建模
指引和两个 Skills，为 `models/AGENTS.md` 与对应 Skill 路径生成确定性候选。
不改根 AGENTS，不覆盖已有文件；同名不同内容返回 conflict，已匹配返回 current，
缺失返回 missing。修订绑定模板内容、目标内容和根 AGENTS 哈希。
读取拒绝目录链接、非普通文件、超预算和非 UTF-8 文本。

`node scripts/check-p38-model-knowledge-plan.ts` 与 `npm run typecheck` 已通过。
测试覆盖确定性、自定义内容保留、同名冲突、匹配与目录链接逃逸。
这只是只读候选服务，`applicationValidated:false`；尚未开放 MCP/UI，也未接通
事务应用。后续必须在应用时重新核对修订和安全路径，再走共享 ChangeSet。
上述完整回归先于此增量，不作为此服务已经完整回归的证据。P38-02 保持未完成。

## 知识升级共享命令与事务

新增 `project.model_knowledge.preview`（共享命令与 MCP）和
`project.model_knowledge.install`（通过 `change.propose` 的写命令）。模板只从
引擎模块相对安装位置发现，不接受项目传入的模板路径或文件内容；应用要求预览
revision，已有同名冲突文件不覆盖、不改名。一次事务补齐缺失文件，重复新查询后
安装为 no-op。审批及应用重新校验模板/指令修订，沿用配置化授权、审计和反向提案。

建模指令与 Skill 路径接入现有模型事务路径/状态保护，使批准文件应用、精确撤销、
历史恢复同样拒绝链接逃逸和状态冲突。根 AGENTS 始终只读。

`npm run check:p38:knowledge`、类型检查及 Electron 构建通过（75476，exit 0），
日志 `artifacts/r6-p38-knowledge-{core,types,build}.log`。真实 stdio MCP 测试通过
预览一致、批准前无写入、缺失文件精确补齐、用户文件保留、精确反向提案与应用、
陈旧预览拒绝、批准后外部修改拒绝且无部分写入。`providerCalls:0`，不代表真实
Copilot 创作。打包 MCP 与既有建模事务回归另行执行，日志前缀
`artifacts/r6-p38-knowledge-`；当前增量完整回归和人类 UI 入口尚未验收。

32230 已 exit 0：`node scripts/check-p38-model-knowledge-transaction.ts --bundled`、
`node scripts/check-p35-model-authoring.ts --bundled` 和最终类型检查均通过。
对应 `knowledge-bundled.log`、`knowledge-authoring-regression.log`、
`knowledge-final-types.log`，确认打包模块定位可信模板正常，旧模型事务门禁未回退。
尚不勾选 P38-02；下一步补人类入口与建模风格/资源知识完整性，再执行完整回归。

## 人类知识升级入口与窄面板验证

设置 → AI 工具新增“建模项目知识”，使用现有 settings-section 和按钮样式。
预览列出待新增、已匹配及保留自定义内容；生成提案跳转源码管理，继续既有 Diff、
批准/应用流程，不直接写文件。加载时阻止重复操作，失败清除旧候选并提示重新检查，
卸载后丢弃异步返回。项目切换通过项目根目录 key 隔离组件状态。

首先新增真实 Electron 检查，51141 exit 1，确认旧界面不存在入口，日志
`artifacts/r6-p38-knowledge-ui-before.log`。实现后 40023 exit 0，但截图复核发现
设置页在窄中央区域横向溢出，不能用不可见的脚本点击冒充可操作界面。
改为按设置容器宽度排列字段，保留主题与密度；新增宿主无横向溢出及按钮实际可见断言。

83661 exit 0，`artifacts/r6-p38-knowledge-ui-v2.log`：960×640 / 150% DPI，
9px 按钮字号、焦点、无溢出、可见按钮、真实预览与提案、提案不写入、陈旧预览失败
并重新检查恢复通过。截图目录 `artifacts/p36-model-document-ui-zBpR2j` 已实际查看，
未使用原生白色控件或新卡片层级；按 Midnight Workshop rubric 评估 9/10
（层级 2、表面 2、字号/对比 1、状态 2、实际呈现 2），无 0 项。
这是开发者自动化，供应商调用 0、独立人类 false。完整回归另行执行；不提前验收。

## 风格与资源知识补齐

完整回归 13919 exit 1 停在 lint：新增状态段落应使用语义 `output`，而不是
`p role=status`。已修正并通过 lint；原日志
`artifacts/r6-p38-knowledge-frozen-full.log` 保留为失败，不算完整通过。

3D 模板增加 `model-art-direction` Skill 及可编辑 `references/STYLE_GUIDE.md`，
不预设游戏题材、像素风或 Studio 配色。指引连接当前源多视图、真实游戏相机尺度、
引擎能力预算、材质限制、现有建模/导入/资源发布流程和来源记录；未确定的风格允许
有说明的任务内假设，不为每一项颜色重复打断用户。`quick_validate.py` 通过。

知识升级清单现含六个文件：模型目录指引、配方/导入/风格三个 Skills、风格参考和
资源使用 Skill。仍只补缺失文件，已有自定义风格或资源说明不会覆盖。
新增候选检查验证自定义风格冲突及原文保留；事务检查验证所有新增文件精确撤销，
不只检查两个原始路径。界面测试更新为六项并继续检查可见性、错误恢复与只读提案。
专项、重建与真实 UI 在 `artifacts/r6-p38-knowledge-style-*.log` 记录；尚未更新验收。

34573 已 exit 0：六项清单核心/MCP、类型、Electron 构建及真实知识升级界面均通过。
`knowledge-style-ui.log` 记录可见按钮、宿主无横向溢出、陈旧预览恢复和只读提案；
截图 `artifacts/p36-model-document-ui-tyCjCy/knowledge-preview.png` 已实际复核，
长风格路径在窄面板内换行，按钮可见，列表使用现有纵向滚动。
后补的自定义风格保留用例单独通过 `artifacts/r6-p38-knowledge-custom-style.log`。
现在冻结源码后重跑专项及完整回归，仍不增加验收计数。

## 冻结回归与三格式 Composer 验证完成

26674 exit 0：`artifacts/r6-p38-knowledge-style-frozen-core.log` 与
`artifacts/r6-p38-knowledge-style-frozen-full.log` 分别记录知识专项与完整
`npm run check`。开发回归包 SHA-256 为
`b48090d81ba04f8cd30dab4b50756e77a00e167b49f40ba80f72b783cd64aa63`，
源码内容哈希为 `6782cb77aec4da5303b1e88b8f0daf742c7a1243e06e3cf6eb1e2b8640f149a2`。
这是 dirty 工作区开发包，不是 P40 干净源码发布或独立验收。

76850 exit 0：`r6-p38-first-three-context.log`、`-mcp.log`、`-knowledge.log`、
`-observation.log`（均在 artifacts）记录上下文/引用/差异、打包后模型 MCP、
知识事务及真实 GPU/MCP 三视图与独立编码三格式输入检查通过。

45734 exit 0，随后核实三份最终日志均 result=passed：

- GLB：`artifacts/r6-p38-first-three-ui-glb.log`，证据目录 `artifacts/p36-model-document-ui-yFZC6o`。
- glTF：`artifacts/r6-p38-first-three-ui-gltf.log`，证据目录 `artifacts/p36-model-document-ui-monOMQ`。
- OBJ：`artifacts/r6-p38-first-three-ui-obj.log`，证据目录 `artifacts/p36-model-document-ui-h1XEoK`。

三者均实际执行导入、语义修改、精确撤销、重导入与恢复，并经真实 Composer 到 IPC
验证选择和磁盘版本。providerCalls=0、independentHuman=false；不能用作 Astra/medium
真实账号调用或内置 Copilot 独立建模证据。P38 整体验收保持未完成。

## P38-04 外部任务归属隔离增量

审计发现 Completion Run 对 runtime/tests/builds 没有按自身 links 过滤，
同项目其他 Goal 的失败构建可以令当前 Goal 等待并污染当前 Plan evidence。
新增 `scripts/check-p38-completion-isolation.ts`；测试准备错误日志保留为
`artifacts/r6-p38-completion-isolation-before.log`，有效复现日志为
`artifacts/r6-p38-completion-isolation-red.log`（expected running / actual waiting）。

共享服务修复为只处理本 Run 明确关联的三类工作。测试覆盖两个 Goal、三类工作、
自己的失败正常等待、其他任务不污染证据、重开恢复后自己的成功解除等待。
首次修复后的测试还发现测试 ID 使用大写违反既有稳定 ID 合同，保留
`artifacts/r6-p38-completion-isolation-green.log` 为失败，未放宽产品验证规则。
纠正测试 ID 后 `artifacts/r6-p38-completion-isolation-green-v2.log` 与
`artifacts/r6-p38-completion-isolation-recovery.log` 均 exit 0。

跨进程模型任务取消、Goal/Plan 绑定及恢复编排仍待实现；本增量不等于 P38-04 完成，
此前完整回归不冒充包含这次新修复，需执行新完整回归。

78979 现已 exit 0，`artifacts/r6-p38-completion-isolation-full.log` 记录完整
`npm run check` 通过，包含原生 Player 29 项、GPU、确定性批次、开发回归包解压安装、
更新、卸载与用户数据保留。包 SHA-256 为
`68b8a7cb0fbde771fa9139bc2fc382b43a67d73236e87974b2097a0f124301fb`，
manifest 源码内容 SHA-256 为
`02884ef801d93a80f5ae0235bdbee3ab182660de7448644300681bed49535778`，dirty=true。
此记录覆盖外部工作隔离修复，不是干净源码发布，不覆盖下述后续 Plan 修复。

## P38-04 Plan 身份增量

`artifacts/check-p38-plan-identity-audit.ts` 及
`artifacts/r6-p38-plan-identity-red.log` 实际复现交换粮仓/围墙步骤后旧 ID 和证据
按位置转移。新增 `completion-plan-identity.ts`，在标题唯一且精确匹配时保留身份；
完整标题序列不变时保留既有步骤；重排中存在歧义的重复标题不猜测归属，改名作为新步骤。
新身份绑定本次 checkpoint，删除后重新出现的同名步骤不能自动复活旧 ID/证据。
原 Run 的外部工作历史不删除。Codex 当前 Plan 输入没有稳定步骤 ID，不能凭空推断改名关系。

新增 `scripts/check-p38-plan-identity.ts` 验证重排、插入、改名、删除后重建、重开、
重复标题与依赖顺序；本次命令 exit 0，证据项目
`artifacts/r6-mcp-test-temp/p38-plan-identity-9n4KtS`。
同时 `check-p38-completion-isolation.ts` 与 `npm run check:p32:recovery` 通过。
尚须补齐异步任务绑定原 Plan step、跨进程取消及共享存储并发；P38-04 不勾选。

## P38-04 跨进程构建取消增量

扩展 `scripts/check-p35-model-jobs.ts`，实际启动隐藏子进程拥有两项构建，
暂缓其事件循环以验证另一个进程提出取消及过早恢复的竞态。
`artifacts/r6-p38-remote-cancel-red.log` exit 1 确认旧实现拒绝外部 owner。

ModelBuildJobs 现在在工作区锁内记录指定任务取消，owner 每 50ms 检查当前 attempt
的取消状态；只停止该任务的 Worker，不结束 MCP/server。ownerPid 未清除且进程存活时
禁止恢复；工作完成/取消持久化后清除 owner，恢复仍要求原源修订。取消期间即使已有
结果到达，也不写入新缓存或报告成功。命令说明明确 cancelled 状态与 owner 退出确认不同。

`artifacts/r6-p38-remote-cancel-green.log` exit 0：原有幂等/缓存/源冲突/退出恢复/
互斥竞争等测试，以及真实跨进程取消、过早恢复拒绝、另一任务继续成功、owner 清除后
恢复到 attempt 2 均通过。此用例验证持久化取消与完成竞态，不是所有模型上的延迟基准。
仍须把能力接入 Goal Stop、绑定原 run/step、解决存储并发，并执行完整回归；不勾选 P38-04。

## P38-04 Completion Run 并发持久化

共享服务的 syncGoal、link、reconcile、stop、removePresentation 均在既有工作区
互斥锁内执行读取/修改/审计/保存，避免主进程与 MCP 同时写 runs.json 丢失彼此关联。
不新增另一套锁文件协议；竞争使用既有 WORKSPACE_WRITE_BUSY 错误，调用方仍需按协议处理。

`scripts/check-p38-completion-concurrency.ts` 实际启动两个隐藏 Node 进程，分别提交
30 条不同构建关联，仅在明确的锁竞争错误时重试原操作。重开检查全部 60 条关联、
60 条审计及唯一连续检查点；`artifacts/r6-p38-completion-concurrency.log` exit 0。
同时 P32 recovery、P38 plan identity 和 completion isolation 均 exit 0。
本测试尚不是 Studio 主进程/MCP 的端到端 Goal 编排验收；相关入口接线仍未完成。

## P38-04 外部任务的原 Plan step 绑定

CompletionRun 的 link 增加可选 planStepId，并持久化 kind/外部 ID 到原步骤的映射。
明确 null 表示提交时没有步骤，不等同于允许使用未来的当前步骤；已有绑定不能改绑。
reconcile 将迟到进度的证据归回原步骤，不污染后来激活的步骤；原步骤已移除时也不
猜测替代项。旧的未绑定调用保持兼容，需要在模型任务入口接线时捕获真实上下文。

扩展 `scripts/check-p38-plan-identity.ts`，实际验证切换后迟到进度、改绑拒绝及
null 归属；exit 0，证据项目 `artifacts/r6-mcp-test-temp/p38-plan-identity-ZlVoul`。
P32 recovery 同时通过。这是共享服务能力，尚未宣称模型 MCP/Goal Stop 已端到端接通。

## P38-04 模型任务保存原始归属与启动接线

ModelBuildJobs.start 接受内部 completion 上下文并与任务在同一次持久化中保存，
加载时检查稳定 Run/Step ID。重试同一 Goal 保留首次步骤，跨 Goal 或从无 Goal
复用有归属的幂等键明确拒绝，不把旧任务归入新 Goal。上下文对象复制后保存，外部修改
不会改变记录。直接 Job 测试覆盖重开、上下文变化与冲突拒绝。

首次测试调整在等待新任务后还断言另一个任务 running，属于测试时序错误，保留
`artifacts/r6-p38-model-job-ownership.log` 为失败。将运行中断言放回等待前后，
`artifacts/r6-p38-model-job-ownership-v2.log` exit 0，原有任务与跨进程取消测试亦通过。

Registry 增加宿主回调，仅 model.build.start 读取上下文，MCP 输入 schema 不开放
completion 参数。Electron 使用当前线程的非终态 Run，MCP 使用其 Completion 服务上下文。
本次仅接入启动归属；尚须核验真实 MCP 调用、恢复时关联补写、停止指定 Goal、账号/线程隔离。
不得据此勾选 P38-04 或称为完整端到端交付。

## P38-04 模型任务恢复关联与状态回填

ModelBuildJobs.list 在单次工作区锁内读取至多 128 个任务，沿用 owner 存活核对，
返回摘要而非原始模型源。CompletionRun.reconcile 接收内部 modelJobs，只接受
completionRunId 等于目标 Run 的记录，从持久化任务恢复 builds 关联及原 Plan step。
原步骤已移除仍保留绑定，不猜测替代步骤；已有归属冲突拒绝。
构建 cancelled/interrupted 同 failed 一样保持未完成等待，不假装成功。

Electron 的 Completion 核对与 MCP completion.run_current 均已传入模型任务清单。
扩展 Plan 测试覆盖恢复、跨 Goal 隔离、原步骤移除、取消/中断及随后成功解除等待；
测试 exit 0，项目 `artifacts/r6-mcp-test-temp/p38-plan-identity-mA3av8`。
完整 P35 模型任务测试同时通过。真实 MCP 调用、停止指定 Goal 的 UI 路径及全量回归
仍需验证，不以共享服务测试代替这些项目。

## P38-04 真实 MCP 任务归属验证

新增 `scripts/check-p38-model-goal-mcp.ts`：真实 ProjectManager 新建空白 3D 测试项目，
测试控制器提供盒体模型与 Goal/Plan，然后经实际 stdio MCP 启动模型构建、切换步骤后
重试、重开 completion.run_current、拒绝额外归属参数，以及拒绝另一个 Goal 复用幂等键。
检查原始归属、恢复 builds/step 关联、后续步骤无污染及新 Goal 不混入旧任务。

`artifacts/r6-p38-model-goal-mcp.log` exit 0，测试项目
`artifacts/r6-mcp-test-temp/p38-model-goal-mcp-88XrqO/projects/game`。
这是实际 MCP 传输与持久化，不是模拟鼠标；providerCalls=0，测试控制器编写模型，
不能充当内置 Copilot 独立制作或 Astra/medium 真实账号证明。
打包 MCP 对照正在另行执行；Goal Stop 与多会话同时存在的上下文隔离仍待完成。

63659 exit 0：`artifacts/r6-p38-model-goal-mcp-bundled.log` 记录打包 MCP 同样通过，
随后 typecheck/lint 通过；不是独立 Copilot 创作验收。

## P38-04 停止状态与提交竞争

beginStopping 持久化停止意图；syncGoal/reconcile 不将 stopping 改回运行或等待，
context 拒绝新任务。新增 stop-goal-model-jobs 按记录中的 runId 定向取消并等待 owner
清除，5 秒未确认时返回 MODEL_GOAL_STOP_PENDING，不假报完成。死亡 owner 的取消记录
清除 ownerPid 但保持 cancelled。主进程先捕获原项目、线程、服务和 Run，完成后仅向
仍匹配的界面回填快照。

P35 Job 测试增加停止指定 Goal、退出确认及另一个 Goal 任务成功；Plan 测试增加
停止状态不被同步/核对覆盖；两者通过。Codex 管理层 stopGoal 在 interrupt 后仍可能
读取新当前线程，属于已知未修竞态，不能将整个 Stop UI 认定完成。

模型 start 增加宿主的锁内上下文复核，与 beginStopping 共用同一工作区锁。
公开参数不提供该回调。扩展 MCP/Registry 测试，在首次取上下文后启动停止，再提交：
第二次复核拒绝，持久化任务列表完全不变。
`artifacts/r6-p38-stop-submission-race.log` exit 0，项目
`artifacts/r6-mcp-test-temp/p38-model-goal-mcp-2oqbCL/projects/game`。
resume 的停止态约束、会话切换、完整端到端及全量回归仍需补齐。

resume 现增加锁内宿主上下文复核，对比任务持久化原 Goal；换 Goal 不能恢复该任务，
stopping 的 context 同样拒绝恢复，不增加 attempt 或启动 Worker。
`artifacts/r6-p38-resume-goal-guard.log` exit 0 验证真实 MCP 对另一 Goal 的已取消任务
拒绝恢复且状态/attempt 不变；停止态 Registry 测试及完整 Job 回归另存
`r6-p38-resume-stopping-guard.log`、`r6-p38-resume-job-regression.log`。
这是恢复入口约束，未解决 Codex 管理层跨线程停止及 MCP 多活动会话的上下文选择。

## P38-04 Codex 停止目标捕获

按 OpenAI Docs 技能核对 [App Server 说明](https://learn.chatgpt.com/docs/app-server)：
turn/interrupt 指定 threadId/turnId，Goal set 指定 threadId；没有升级本地协议。
CodexProcessManager.stopGoal 现在固定调用开始时的 client/generation/thread/Goal，
不再在 interrupt await 后调用按当前线程解析的 setGoalStatus。连接已替换时拒绝向
新连接继续发送；同线程 Goal 已替换时拒绝停止新 Goal。仅同一目标仍在界面时回填响应，
中断完成状态继续由协议通知同步。

`scripts/check-p38-goal-stop-target.ts` 直接测试生产使用的捕获目标执行器：
延迟中断期间切换线程仍暂停原线程、连接失效不发请求、已结束轮次可继续暂停、
真实中断错误不伪装成功，均通过。此测试不等于真实 Electron 多会话验收；
MCP 多活动会话上下文及最终 UI/集成门禁仍待执行。

## P38-04 MCP 多会话绑定接线

新增不可重新分配的 host binding：在线程启动前生成 pending UUID，收到创建/恢复结果
后原子确认 threadId；读侧限制大小并检查路径，pending/错误归属不猜测。manager 的
create/select/ensureProjectThread 把 binding 传给对应 MCP 配置；create/select 的迟到
响应也检查连接、generation 和选择序号，不覆盖之后切换的会话。

MCP 使用绑定线程的 latestForThread；无绑定的独立 CLI 只在至多一个活动 Run 时兼容，
多个活动 Run 返回 MCP_THREAD_BINDING_REQUIRED。真实 MCP 测试新增同时活动的 Alpha/Beta，
两套绑定启动任务和读取 Goal 均各归各位，无绑定明确拒绝。
`artifacts/r6-p38-mcp-thread-isolation.log` exit 0；类型与 lint 通过。
这是配置和 stdio 链路测试，真实 Studio 操作与 Codex 账号行为仍须独立验证。

新增可重复入口 `check:p38:orchestration-core`（共享状态、跨进程、绑定、真实源码 MCP、
既有恢复）及 `check:p38:orchestration-bundled`（重建、打包 MCP、既有 Agent bridge）。
入口名称限定 core/bundled，不冒充尚未执行的真实 Electron、独立 Copilot 或整体 P38 验收。

74165 exit 0：`artifacts/r6-p38-orchestration-core.log` 和
`artifacts/r6-p38-orchestration-bundled.log` 两个入口均通过，含打包后的双活动 Goal
隔离及既有 Agent Completion bridge；随后类型/lint 通过。

扩展现有 `scripts/check-p32-progress-sync.ts`，使用真实 CodexProcessManager、
协议 mock（不调用账号）：延迟 interrupt 响应，期间真实调用 createConversation，
核对新配置 binding 确实指向新线程，释放中断后 Goal set 仍指向旧线程，且新会话
goal 保持 null。`artifacts/r6-p38-manager-stop-switch.log` exit 0。
这比独立 helper 测试覆盖更多生产调用链，但仍不是实际 Electron 用户点击或真实账号验证。

## P38-04 编排固定源码回归

进程 51052 exit 0：格式检查、`check:p38:orchestration-core`、
`check:p38:orchestration-bundled` 和 `npm run check` 顺序通过。
日志为 `artifacts/r6-p38-orchestration-frozen-{core,bundled,full}.log`。
完整回归包含 Player 29 项、真实 GPU、ZIP 解压安装、便携卸载与用户数据保留。
源码内容 SHA-256 `f4838acb4028ce91b29f4120eeac330d48572fbbdeea4b87677570903fa21144`，
源码提交 `36427446f7a737f517ee94343c5bbc423fbce5b1`，dirty=true，1667 文件。
Studio ZIP SHA-256 `4c9df273550321a5bc92ca54e42dfc522fb7e2068922381ee9aa7f5366c94964`。
这是开发工作区回归，不是 P40 干净源码发布；未增加产品验收计数。
观察任务尚缺 Goal 归属及停止确认，真实 Electron 停止操作和 Astra/medium
账号验收仍未执行，不能用构建任务的通过结果替代。

## P38-04 模型观察任务归属（开发中）

MCP `model.observe` 现在进入共享 observation job 包装器，在工作区锁内固定原始
Goal/Plan，并保存本机派生任务记录；模型源和图片不是该记录的权威数据。
Goal 停止按 runId 请求取消、等待执行器 settle 后 owner 清除；不能用已发送 abort
代替原生进程退出确认。完成回填不查询新当前 Goal，停止态拒绝新增任务。

`scripts/check-p38-observation-goal.ts` 已加入 orchestration-core，进程 87268 exit 0：
两 Goal 隔离、Plan 归属、停止等待实际执行器结束、拒绝停止态启动均通过，随后
typecheck/lint 通过。测试项目 `artifacts/r6-mcp-test-temp/p38-observation-goal-Xpy7Ny`。
这是进程内受控执行器测试，providerCalls=0；跨进程退出恢复、真实 GPU/MCP、
真实 Electron 停止和改动后的完整回归仍待执行。此前 51052 的包不包含本次改动。

跨进程检查首次实际失败：停止端轮询与观察端 finally 退出确认竞争工作区锁，
导致 owner 子进程 WORKSPACE_WRITE_BUSY。现仅对该明确的暂态锁忙增加有界重试；
其他错误不吞掉、不当成功。新增 `check:p38:observation-ownership` 可重复执行。
进程 51990 exit 0：真实隐藏子进程接收取消并退出、owner 自行退出后恢复为 interrupted、
原 Goal/Plan 链接保留及进程内归属检查通过，随后 typecheck/lint 通过。
跨进程项目 `artifacts/r6-mcp-test-temp/p38-observation-process-vyTnqs`，providerCalls=0。
未将此受控执行器测试当作真实 GPU/MCP 或 Electron 用户验收。

39579 exit 0：`artifacts/r6-p38-observation-owned-mcp.log`，实际观察 MCP/GPU
回归通过，项目 `artifacts/r6-mcp-test-temp/p38-observation-mcp-IgrS4U`；
该既有测试验证三视角与进度/取消，不替代带 Goal 的真实界面验证。

继续接入 observationJobs 的 CompletionRun 对账：原始 runId/planStepId 恢复关联，
失败/取消/中断保持等待，不污染其他 Goal；主进程和 MCP 均读取持久化记录。
Copilot 沿用已有状态标签，仅增加“等待模型观察”，未改变 tokens 或布局。
归属/跨进程测试与类型、Studio UI 合同检查通过；真实 Electron、完整回归以及
失败观察任务的显式重试/替代语义仍需补齐，尚不认定 P38-04 完成。

模型观察显式重试现已实现：Goal-owned 错误 details 返回 observationId；
`model.observe` 可传 retryObservationId，要求同一活动 Goal、同一模型路径、
原任务已退出且为 failed/cancelled/interrupted。源哈希可随修复更新，重新渲染，
保留原 Plan 归属和之前 attempt/status/sourceHash，不把旧图片当新结果。
重试成功对账解除等待；错误路径拒绝且不启动执行器。重试上限 128 次，记录有大小预算。
89550 执行 observation-ownership 专项通过（含真实子进程取消/退出），类型通过；
进程内重试项目 `artifacts/r6-mcp-test-temp/p38-observation-goal-A7rNTi`。
MCP 显式重试参数的端到端、真实 Electron 和最新完整回归仍未执行。

扩展真实 observation MCP 检查：先用陈旧哈希失败，读取 details.observationId，
确认 Goal 等待，再带新哈希及原 ID 重试，核对三张真实图像、历史与恢复状态。
首次进程 57547 exit 1，日志 `artifacts/r6-p38-observation-retry-mcp.log`：
执行器返回的 observationId 被 toolResult 图像元数据投影遗漏。已修正投影保留任务 ID。
修复后复跑日志 `artifacts/r6-p38-observation-retry-mcp-v2.log`，结果待确认。
类型/lint 在投影修复前通过（40467 exit 0），不冒充修复后完整回归。

87507 exit 0：源码 MCP 显式重试通过，项目 `artifacts/r6-mcp-test-temp/p38-observation-mcp-gv0lxE`。
54916 exit 0：重建、同一测试 `--bundled` 与真实 `check:p15:quality` 顺序通过。
日志 `artifacts/r6-p38-observation-{bundled-build,retry-bundled,ui-quality}.log`，
打包 MCP 项目 `artifacts/r6-mcp-test-temp/p38-observation-mcp-i3OGKD`。
这是通用界面回归，不等同于新 Goal 停止功能的专项用户操作验收。

随后修正错误包装保留 ModelDocumentError diagnostic/原 ProjectError details，
并为完成确认期间取消补回任务 ID。归属测试新增字段路径/诊断原样保留断言；
专项通过，项目 `artifacts/r6-mcp-test-temp/p38-observation-goal-MCQ2dg`。
最新完整回归尚待执行，产品计数保持 20/40。

完整串行回归 87460 exit 0：核心编排、观察归属、打包编排、打包真实观察 MCP
及 `npm run check` 通过，日志 `artifacts/r6-p38-observation-final-*-v2.log`。
此前 core 首次失败是观察停止先 await 导致构建取消延后，现并发发出两类停止请求，
未放宽 P35 cancelled 断言。源码内容哈希
`92aeb117b9d279af49b28f5451e27cc169ce2436f06bf373f8ccc1c2d30ab171`，dirty=true，1670 文件；
ZIP `fe5065722fdfd5c3dc8accc4804b8968644f8f6bab4caea908b8293d022c4986`。
实际 ZIP 解压安装、便携卸载及用户数据保留通过；不是 P40 干净源码发布。

随后开始停止界面修复：beginStopping 立即发布快照；stopping 优先于服务端 paused
和 Plan 步骤完成；Goal 标题/详情同步，停止时不显示继续。按钮防重复、处理 IpcResult
失败并提供停止确认重试。复用既有按钮样式，未改 tokens。增加实际 Electron 状态场景，
尚未取得该 UI 修复的最终门禁结果；此前完整回归不包含这些新 UI 改动。

停止 UI 增量：69923 首次失败是外层仍期待 8 个场景（新场景为第 9 项），
现改为九个场景名称逐一比对；35036 exit 0，未删除原有场景或几何断言。
新增实际 Renderer/preload/IPC 点击测试，隔离替换并恢复停止响应处理器，不调用负责人账号。
20872 首次失败揭示 App onError 在项目打开时不渲染；停止错误现直接显示在
Goal/Plan 卡片的非折叠反馈区，绑定原线程/Goal，复用颜色与密度约束。
33976 exit 0：双击单请求、忙态、停止期间禁止继续、失败可见、反馈边界/字号、
重试确认及既有 P15 检查通过，日志 `artifacts/r6-p38-stop-button-interaction-v2.log`，
观察目录 `artifacts/p32-plan-status-ui-5vup3e`。响应为测试夹具，providerCalls=0，
不冒充真实 Codex 账号/创作或 A–F 独立观察。随后补 stop-failure.png 自动截图，
进入最新源码完整回归；仍不增加产品验收计数。

完整回归 64872 exit 1，日志 `artifacts/r6-p38-stop-final-full.log`：
P15 实际交互通过，随后 P21 的旧源码定位断言失败；停止调用已抽到
`CopilotGoalStopButton.tsx`，断言仍在 Workbench 内寻找原调用。
现分别检查 Workbench 挂载和按钮实现，保留 P15 真实 IPC 行为断言。
单独执行 `node scripts/check-p21-tank-enablers.ts` exit 0；这不代表全量通过。
主 Agent 已查看 `artifacts/p32-plan-status-ui-36esll/stop-failure.png`，
停止反馈位于右侧卡片内，未越界；这是夹具截图，不是独立人类观察。

后续完整回归 4309 exit 0，日志 `artifacts/r6-p38-stop-final-full-v2.log`。
P21 新组件定位断言、实际 Electron 停止交互、29 项 Player 测试、2D/3D
各 100 次确定性运行、ZIP 解压安装、便携卸载和用户数据保留均通过。
该包源码内容哈希为
`15aa1f4546bb2c94f23317bba863e8c015b391fe950f857e74af15d80dcf4c2f`，
commit `36427446f7a737f517ee94343c5bbc423fbce5b1`，dirty=true，1672 文件；
ZIP SHA-256 `dad78f30179ffecb9e87dcb27c27011976e27d48a0da5f1e1816f1b4584fd9da`。
这证明当前停止界面修复未破坏全量回归，不代表 P40 干净源码发布或
A–F 独立观察；真实 `gpt-6-astra / medium` 会话验证仍为 NOT_RUN。

下一项编排审计：`engine-mcp-server.ts` 的通用 `linkCompletion` 在完成时
重新查找 Goal；`build.verify_package` 会先 await 再链接，存在执行期间
更换 Goal 后归属错误的风险。尚未建立竞争复现或宣称修复；需固定调用时的
Goal/Plan 身份并验证原归属。动态目录及 P39/P40 仍未完成，计数保持 20/40。

归属修复增量：`build.verify_package` 已在调用前捕获 Goal/Plan，完成后
使用原身份链接，不再查询替换后的 Goal。共享帮助函数通过延迟结果验证：
原 Goal 停止且同线程创建新 Goal后，结果仍属于原 Goal/Plan；原本无 Goal
的请求不会被新 Goal 接收；停止中的 Goal 拒绝新任务。
`check-p38-completion-isolation.ts`、typecheck（44943 exit 0）和 lint 通过。
该测试使用真实 CompletionRun 文件服务与受控异步屏障，不是实际包验证
进程的竞争测试；后者及修改后完整回归尚待执行，旧包不证明新源码通过。

后续核心编排 24247 exit 0，日志 `artifacts/r6-p38-captured-package-core.log`。
真实包验证并发门禁 9269 exit 0：重新构建的 MCP 子进程启动可信 ZIP 解压后，
测试进程停止原 Goal、在同一绑定线程新建 Goal，实际 Player 验证完成后
包结果只归原 Goal 与原 Plan，新 Goal 无该包链接。保留七项既有安全负例，
测试项目权威修订不变；不是用延迟夹具替代原生验证。
证据 `artifacts/p31-package-verification-YaLeb0/summary.json`，
日志 `artifacts/r6-p38-captured-package-mcp.log`。类型检查 27051 exit 0。
本增量仅证明包验证的执行期归属，未将其他通用工具的完成时查询一并声称修复；
修改后的全量回归仍待阶段性收口执行，P38 和真实 Astra 账号验收保持未完成。
