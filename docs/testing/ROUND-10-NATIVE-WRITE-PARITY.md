# P59-04 原生项目写入一致性

2026-09-25。状态：定向slice通过，P59-04整体仍IN_PROGRESS。

## 原生动画时钟组件正式入口（2026-09-29）

`animation:clock` 现与编译器同源 Schema 一起进入 core 组件目录，人工
和真实 MCP 可发现并通过 `scene.component.add` 创建。此前类型已有
原生编译/执行能力，但未注册正式组件入口。发现复用现有 animation
选择解析，区分 legacy unsupported、原生 not-selected、已选 available
及 invalid-configuration；available 不代表资源验证或宿主交付通过。
引擎类型不可由项目覆盖，原 `NATIVE_ANIMATION_INVALID` 拒绝码保留。

冻结 `R10-NATIVE-ANIMATION-AUTHORING-v1.json`；命令
`npm run check:r10:animation-authoring`。证据
`artifacts/r10-native-animation-authoring-6IGNJC/result.json`：从普通模板
加载版本化双时钟夹具，移除 actor:a 的原组件后，人工命令与 MCP 审批
事务分别重建；除生成 ID 外数据相同。用正式文件事务将动画目录、系统
写权限和脚本中的所有权检查改为新 ID，审批内容哈希等于实际写入内容。

三个不同 PID 的原生进程各运行 8 Tick、恢复初始检查点再运行 8 Tick，
完整结果一致。夹具实际检查暂停/恢复/定位/速度/播放切换、双实例独立
和普通字段写入不能绕过引擎所有权。同目录 `verified-summary.json`
另行核对报告、显式输入指纹及进程身份。

既有项目编译、direct/worker、观察分组和恢复回归：
`artifacts/r10-animation-project-v1/run-YqaYoe/result.json`；能力目录引用
`artifacts/r10-capability-references-v2/run-ooIQ1M/result.json`；定向严格
类型与 lint 均通过。前两次创作检查也通过，但其中 `processes` 数组
缺少显式类型声明，最终补齐类型后重新执行并保留上述当前证据。

这里只接通并验证确定性时钟的创作链路，没有增加高级混合、姿态计算、
根运动或 GPU 能力，不计性能/安装包/模型自主旅程或完整 P59-04 通过。

## 原生 UI 组件正式入口（2026-09-29）

补齐 `ui:state` 的组件目录注册：启用项目 `ui` 能力后，人工发现与真实
MCP `component.types` 返回编译器同源字段，`scene.component.add` 可创建
该组件。此前只能通过源文件写入使用此类型，正式组件目录中没有它。
本次不增加另一份自定义 Schema；编译器继续拥有类型、绑定与预算校验。

冻结 `R10-NATIVE-UI-COMPONENT-AUTHORING-v1.json`。发现明确区分
legacy unsupported、未选 catalog/4 的 not-selected、/5–/8 中选用后的
available，以及旧版本或不合法路径的 invalid-configuration。这里的
available 只表示 manifest 选择；不读目录内容，不保证引用可用或运行
资格。UI 目录选择的版本与路径检查由发现及编译器共用。

证据 `artifacts/r10-native-ui-write-parity-TO4ygM/result.json`：人工与 MCP
创建组件的数据相同（仅生成 ID 归一化）；撤销后恢复源码，原有五文件
事务、拒绝和三个新进程重开检查继续通过。夹具通过正式文件命令启用
项目 `ui` 能力，该选择是组件目录出现的前提，不隐式修改用户项目。
同目录 `verified-summary.json` 独立复核输入、项目文件和进程身份。

回归 `artifacts/r10-native-ui-state-source-v1/run-wU9vJy/result.json`
通过 21 类现有检查，覆盖文本预算、Schema 覆盖拒绝、共享绑定、权限、
原生恢复、worker 增量和真实 Studio→UI 进程发布。
能力引用 `artifacts/r10-capability-references-v2/run-eTwkfV/result.json`
及定向严格类型/lint 通过。本次仍不是 GPU/安装包/性能或 P59-04 整体验收。

开发期间的失败记录保留：`-1PREzJ` 未启用项目 ui 能力、`-oAt8Xt`
尝试向尚未创建的对象添加组件、`-LURoFs` 用仍有原生 manifest 的目录
模拟 legacy。均为夹具配置问题；修正后 `-zkVwM9` 通过，最终修复返回
类型声明后重跑得到上述当前证据，未改弱产品检查。

## 原生 UI 源文件与脚本状态写入（2026-09-29）

冻结 `R10-NATIVE-UI-WRITE-PARITY-v1.json`；执行
`npm run check:r10:ui-write-parity`。普通 empty-2d 项目通过正式文件命令
显式升级到 `/5`，写入场景、manifest、UI catalog/4、中文 UI 文档及
更新分数的脚本。人工共享命令与实际 stdio MCP 的五份文件逐字节一致；
撤销恢复原始工作区指纹，预览和未审批 apply 不写源文件，审批文件与
实际应用哈希一致，重复 apply 不产生第二次事务。

多操作提案先改 UI 标题，再尝试创建已有文件，返回
`WORKSPACE_FILE_EXISTS`，前面的修改不落盘。审批后修改 UI 源文件，
旧提案返回 `CHANGESET_BASE_CHANGED`，保留新源码；撤销该人工修改
后恢复到获批版本。三个不同 PID 的原生进程从这些文件重新打开，
各推进三个 Tick，绑定文本均为“分数2”，完整 checkpoint 精确一致。

当前证据：`artifacts/r10-native-ui-write-parity-oZmdT5/result.json`。
运行前后显式输入指纹一致；同目录 `verified-summary.json` 独立复核
输入、项目文件、PID 和检查点。UI 能力目录已收录测试配方，仍未声明
完整；源码引用检查 `artifacts/r10-capability-references-v2/run-wcOXTg`
通过，相关 lint 和严格类型检查通过。

初次夹具错误分别保留于 `artifacts/r10-native-ui-write-parity-9WF8SK`
（预期错误码写错）、`-ELSV0m`（默认 /3 未显式升级至 UI state 所需
/5）、`-O4zYso`（无头未请求观察投影）。按已有实现和已安装 UI 参考
修正检查配置，未放宽产品校验；`-dz7cKR` 是补充 PID 断言前的通过记录。
最终测试没有改运行时实现，不把夹具修正称为产品缺陷修复。

本项覆盖正式源文件事务与运行后绑定状态，不含 GPU 布局、物理输入、
音频、性能、安装包或模型自主旅程；显式清单不是完整传递依赖证明。
因此补齐 UI 写入子场景，P59-04 整体仍未完成。

## /7 三维变换、材质和相机写入覆盖

冻结预期 `R10-NATIVE-WRITE-PARITY-v4.json`，命令
`npm run check:r10:3d-write-parity`。显式 /7、3D 场景，9 次共享命令创建
立方体、材质与相机，移动到 [4,2,3]、绕 Y 轴 30 度、均匀缩放 1.5，
相机位于 [0,0,10]，FOV 60 度、near/far 0.1/100，材质色 #ffcc44、
roughness 0.4。人工执行后逐步撤销，精确恢复初始源字节；实际 stdio MCP
提案/审批/应用产生同样源数据，仅比较时归一化自动生成组件 ID。

预览不写入、未审批 service 拒绝、错误审查哈希拒绝、审批字节与应用
SHA256 一致、重试不重复事务、过期提案保留新源文件等断言全部通过。
应用后的真实原生会话推进三个 Tick，独立计算完整 4×4 仿射矩阵，
以 1e-6 容差验证旋转/缩放/平移，并检查相机与材质参数。

当前结果 `artifacts/r10-native-write-parity-v4/run-nuaaDG/result.json`。
首次检查误把完整 Euler/缩放信息与呈现的兼容 TRS 字段比较，失败记录在
`run-ZcpACX/failure.json`；按已有协议改为验证权威 worldMatrix，保留
原定数值要求及容差，未修改运行时。2D 回归为
`artifacts/r10-native-write-parity-v1/run-gSWPid/result.json`；3D 能力目录
加入测试入口，引用检查见 `artifacts/r10-capability-references-v2/run-GZngWg/result.json`。
定向严格类型与 lint 通过。该检查覆盖实际命令/事务和原生呈现数据，
不是 GPU 图像、全部 3D 能力或模型自主旅程，P59-04 保持 IN_PROGRESS。

## Prefab 人工/MCP/原生执行链

冻结预期 `R10-NATIVE-PREFAB-WRITE-PARITY-v1.json`；命令
`npm run check:r10:prefab-write-parity`。当前证据为
`artifacts/r10-native-prefab-write-parity-v1/run-M7FmTl/result.json`。

| 操作 | 实际验证 |
| --- | --- |
| prefab.create | 从父子对象创建资源，人工共享命令与 MCP 预览/应用的完整文件字节相同 |
| prefab.instantiate | 实例父子引用正确，完整场景字节相同，不归一化生成 ID |
| prefab.apply | 根实例改名及变换写回资源，源组件 ID 保持不变，场景和资源字节均相同 |
| prefab.revert | 临时改名及位移还原，实例组件 ID 和子对象父引用保持不变 |
| 原生目录与脚本写入 | 同一事务注册显式 Prefab 目录及生成脚本，人工/MCP 字节一致 |

五阶段均验证预览不写源文件、未审批的 service apply 拒绝、审查文件等于
审批文件、应用 SHA256 等于审批 afterHash、重试不重复事务或副作用。
“先改名、再创建已存在 Prefab”的失败提案不改变权威文件；审批后源 Prefab
更新，旧应用返回 CHANGESET_BASE_CHANGED，保留新版本。

实际打开原生 /5 会话：源根/子世界横坐标为 2/5，编辑器实例和原生脚本
生成实例均为 8/11，共六个矩形 drawable。跨进程 checkpoint 恢复后，
继续 Tick 回执及完整 checkpoint 相等。此处检查派生呈现数据，不声称完成
GPU 图像验收。Prefab apply/revert 覆盖现有根对象语义，不代表整棵子树的
override 合并已经实现；MCP 客户端由检查脚本驱动，不等于真实模型自主旅程。

core 能力目录补入四个 Prefab 命令及测试入口，真实 MCP 与 Studio snapshot
发现结果完全一致；声明继续 INCOMPLETE/NOT_EVALUATED。源码引用目录回归
见 `artifacts/r10-capability-references-v2/run-iyvEAl/result.json`，严格类型
与 lint 通过。初次检查使用 write 新建脚本而触发现有 FILE_NOT_FOUND 拒绝，
保留 `run-vmlKe6/failure.json`；修正检查为 project.file.create，未放宽产品规则。

## /5 层级、状态及删除覆盖

冻结预期 `R10-NATIVE-WRITE-PARITY-v3.json`；命令
`npm run check:r10:hierarchy-write-parity`。显式升级测试清单为 `/5`，
声明空 prefab 目录，不更改默认模板。22步人工共享命令与实际MCP事务通过
规范化源比较、逐步撤销恢复、审批字节一致、未授权/错误哈希拒绝及过期/重试检查。

| 命令 | 本次覆盖 |
| --- | --- |
| scene.object.create | 根、子对象及相机创建 |
| scene.component.add | 矩形与相机组件 |
| scene.transform.move / rotate / scale | 子对象局部变换与父对象平移 |
| scene.object.set_parent | 子对象重挂到父对象；循环提案拒绝 |
| scene.object.set_visibility | 父隐藏传播到子呈现记录 |
| scene.object.update | 父禁用传播；失败提案中的改名不落盘 |
| scene.object.trash | 父子整棵子树从源文件及呈现中删除 |

实际原生会话推进3Tick：父平移[10,20]与子平移[4,2]得到世界平移[14,22]；
完整六元仿射矩阵按30度、1.5倍缩放验证（浮点容差1e-6）。隐藏子对象保留
visible=false呈现记录，禁用及删除的子对象无drawable。服务直接提案和MCP
提案均拒绝“先改名、后形成循环”，保持源字节及工作区指纹不变。这证明提案
预览隔离，不声称覆盖提交中途故障注入、GPU截图或真实模型自主旅程。

能力目录 core 增补 set_parent/set_visibility/trash 和上述测试入口；
声明仍 INCOMPLETE、qualification 仍 NOT_EVALUATED。

当前证据：`artifacts/r10-native-write-parity-v3/run-q5mm50/result.json`。
平面回归 `artifacts/r10-native-write-parity-v1/run-yDAMjk/result.json`、准入回归
`artifacts/r10-capability-admission-v1/run-kWm4AH/result.json`、实际MCP发现回归
`artifacts/r10-runtime-capability-discovery-v1/run-2uHKWQ/result.json` 均通过。
定向严格类型检查与lint通过；未变更运行时执行或性能预算。

预期校准记录：v2错误地要求隐藏对象完全不出现在呈现快照中，检查失败。
失败现场保留于 `artifacts/r10-native-write-parity-v2/run-vmqwJr/hierarchy-render.json`。
已有Studio/Player协议保留visible=false记录，消费者跳过绘制；v3据此修正
预期，同时保留禁用/删除对象必须消失的断言。v2未计为通过或验收证据。

## 既有平面场景覆盖

冻结预期：`R10-NATIVE-WRITE-PARITY-v1.json`。使用普通empty-2d原生模板，
通过人工共享命令创建角色及相机，添加矩形/相机组件，再移动、旋转、缩放。
撤销恢复原始字节后，通过实际stdio MCP提出相同操作、读取预览、由测试
宿主审批并通过MCP应用。仅自动生成的组件实例ID在人工/AI比较中归一化；
对象ID、组件类型/数据、顺序和变换均保持比较。测试审批只作用于隔离夹具。

断言包含：提案不写源文件；未审批的直接service调用被拒绝；错误proposalHash
拒绝；预览文件与审批文件相同；approval.contentHash在应用后不变，应用字节
SHA256等于每个已审批afterHash。再次apply返回CHANGESET_APPROVAL_REQUIRED，
项目源指纹和原transactionId不变。人工修改后，旧提案返回CHANGESET_BASE_CHANGED，
保留新源文件及其完整源指纹。

应用后的项目经真实NativeProjectSession打开并推进3Tick，无脚本失败；原生
呈现payload中角色位置[4,2]、旋转30度、缩放[1.5,1.5]与所编写数据精确一致。
此处验证呈现数据，不是GPU截图或发布版性能资格。MCP调用由测试程序执行，
不是P62-03要求的模型自主全旅程；后续引擎能力写入仍需加入对应覆盖矩阵。

首轮同步助手发送后关闭stdin，引发异步提案预览取消。改为保持连接直到响应
的`native-mcp-client.ts`后重跑；没有修改生产MCP的取消或审批逻辑。

最新证据：`artifacts/r10-native-write-parity-v1/run-qkr5n1/result.json`，包含
操作、完整提案/审批/应用回执、拒绝码、源文件及实现/二进制哈希和呈现数据。
严格类型检查及lint通过；没有运行产品全套、打包或重启用户客户端。
