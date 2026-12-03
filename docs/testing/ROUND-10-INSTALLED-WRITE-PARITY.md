# 安装目录中的创作事务一致性

P59-04 增量。层级、3D、Prefab、UI、动画和能力事务六个公开固定配方已通过仓库外人工/MCP、
持久报告、失败回读和取消重试。相应旧引用已迁移，仍有两个 unresolved 仓库测试引用；
四类能力保持 partial/INCOMPLETE，不计 P59-04 整项通过。

## 当前公开配方验收（v5）

新增 `native:capability-lifecycle/1`，作为 core 的共同事务测试补充。
完整沿用源码冻结场景：能力启停的人工/MCP 文件一致性，三个 MCP 进程间提案
保持同一身份与审阅哈希，四个描述符及技能读取一致，批准后的实际应用、重复
拒绝、反向事务只恢复其拥有的文件、未知能力原子拒绝，以及部分写入 prepared
日志的恢复和再次重开。日志注入限于隔离夹具，性能资格仍 NOT_RUN。
`check:p17:authoring`、`check:p19:capabilities` 继续 unresolved，未用本子场景替代完整覆盖。

本次安装模板包含公共 base 中的 2D/3D 场景指南，修复 2D 项目启用 3D 后
描述符指向缺失指南的问题。现有项目仍按其安装合同与定制规则处理。

冻结 `R10-INSTALLED-AUTHORING-PUBLIC-v5.json`，实际证据
`artifacts/r10-installed-authoring-public-v5/run-eoH708/result.json` 及同目录
`verify.py`、`verified-summary.json`。973 项源/程序输入、302 项部署文件、205 项
复用依赖独立复核一致；六配方×人工/MCP 的 12 次成功、12 份缺 Worker 失败及
2 份缺动画夹具失败报告均精确持久化和回读，26 项宿主检查全部通过。
已记录进程退出与目录回收，项目来源及暂停预览保持一致；六项人工开启取消
无报告，并发与额外参数拒绝。

同目录六项实际 MCP 开启取消/重试全部通过：`cancellation-VM7b9V`（层级）、
`cancellation-SHrSew`（3D）、`cancellation-zxc5Qm`（Prefab）、
`cancellation-vKFYXZ`（UI）、`cancellation-xPL9uk`（动画）、
`cancellation-gLpPhl`（能力事务）。取消请求无成功回执或额外报告；成功重试内容
与持久报告一致。固定目录现为九项，四类能力继续 partial/INCOMPLETE。

失败 `run-bKUZwD` 保留：完整 26 项宿主、12 次公开成功和 14 份失败报告已执行，
外层汇总仍断言旧的 21 项计数，导致最终 FAIL。修正计数后完整重跑得到上述证据；
未改产品行为或缩减场景。既有组件/SDK/准入的同修订 v8 回归及准入取消重试
见[随包配方](ROUND-10-INSTALLED-CAPABILITY-TESTS.md)。本轮仍不计完整 P59-04、
AI 全旅程或运行性能资格。

## 动画首次公开配方验收（v4 历史修订）

新增 `native:animation-authoring/1`，归属 core 的原生测试引用。完整场景保留
动画时钟 Schema/后端选择、人工/MCP 组件一致性（仅归一化生成的组件 ID）、
两项审批事务、目录/写权限/脚本重绑定，以及三个独立进程各自执行八次 Tick、
恢复初始检查点并重放得到相同完整检查点。范围限于时钟，不包括网格姿态、
高级动画或 GPU/性能资格。

五个固定夹具文件通过 `copy-installed-authoring-fixtures.mjs` 随 Worker 交付；
Electron 构建与仓库外验证使用同一复制函数。运行时只从自身 Worker 目录读取，
项目不能提供夹具路径。源文件与部署副本逐字节哈希一致，缺夹具时失败，
不回退仓库。本轮没有执行完整 Studio 发布打包或替换活动客户端。

冻结预期 `R10-INSTALLED-AUTHORING-PUBLIC-v4.json`；当前证据：
`artifacts/r10-installed-authoring-public-v4/run-kAlBqW/result.json`，
同目录 `verify.py`、`verified-summary.json`。970 项源/程序输入、302 项部署
文件、205 项复用依赖复核一致。五类配方 × 人工/MCP 的 10 次成功执行、
10 份缺 Worker 失败报告、2 份缺动画夹具失败报告均精确持久化与回读；
21 项宿主检查通过，已记录进程退出且临时目录清理。项目来源和暂停预览
不变，并发、额外参数拒绝，五类人工开启取消无报告。

同目录实际 MCP 开启取消/重试全部通过：`cancellation-ePkoDO/result.json`
（层级）、`cancellation-k4rIBW/result.json`（3D）、
`cancellation-Wc6kkg/result.json`（Prefab）、`cancellation-55dF7t/result.json`
（UI）、`cancellation-PEGILD/result.json`（动画）。取消无回执/额外报告；
成功重试内容与持久报告一致。实际目录有 8 项固定配方，只余
`check:p17:authoring` 和 `check:p19:capabilities` 两项 unresolved，
四类能力仍为 partial/INCOMPLETE。

失败记录 `run-269Aue` 保留：21 项宿主检查通过，但公开验证错误地要求
2d 持有动画引用；既有合同实际由 core 持有。仅修正验证中的归属断言后
完成上述复测，没有改变引擎能力归属或删减覆盖。

提取阶段源码证据 `artifacts/r10-native-animation-authoring-v2/run-hi9dnx/result.json`
及 `verified-summary.json`（1,115 项输入），生命周期证据
`artifacts/r10-animation-scenario-lifecycle-v1/run-ALYAwG/result.json`
（1,108 项输入、10 项故障/取消检查）保留公开注册之前的修订。
定向 TypeScript 和 lint 通过，CPU 方法锁保持 REVIEW_REQUIRED。

## UI 首次公开配方验收（v3 历史修订）

新增 `native:ui-authoring/1`，保留 UI 状态组件语义创建、五文件创作事务、
Schema/后端选择、审批字节、撤销、重复/过期/原子拒绝，以及三个独立原生
进程的完整检查点一致性。Schema 静态进入 bundle，不从仓库相对路径读取。
连续会话的关闭分别幂等，取消只关闭当前会话；初始化或关闭失败仍释放
MCP、registry 和项目。它验证原生 UI 状态，不验证 GPU 布局或物理输入。

冻结预期 `R10-INSTALLED-AUTHORING-PUBLIC-v3.json`，实际安装证据：
`artifacts/r10-installed-authoring-public-v3/run-dXElCW/result.json`，
同目录 `verify.py`、`verified-summary.json`。962 个源码/程序输入、
297 个部署文件、205 个复用依赖复核一致。四类创作配方 × 人工/MCP 的
8 次完整执行、8 份缺失 Worker 失败报告及 16 项宿主检查全部通过。
每份 UI 成功结果均含三个不同原生进程、三个相等完整检查点，以及三次
Tick 后的“分数2”；独立复核审查了实际持久内容和审批字节哈希。

同目录实际 MCP 开启取消/重试：`cancellation-1JQmr8/result.json`（层级）、
`cancellation-BhnfsP/result.json`（3D）、`cancellation-ogbd0W/result.json`
（Prefab）、`cancellation-K6lK3d/result.json`（UI）。取消无回执/额外报告，
重试成功结果持久化一致。调用项目和暂停预览不变，并发、额外参数拒绝；
四种人工开启取消无报告。目录现有 7 项固定配方，原生 UI 引用也已迁移，
只余 p17 authoring、p19 capabilities、animation authoring 三项 unresolved。
四类能力均保持 partial/INCOMPLETE，性能资格没有提升。

UI 提取阶段源码证据为 `artifacts/r10-native-ui-write-parity-v2/run-AVBP6V/result.json`
及 `verified-summary.json`（1,110 项显式输入）；
`artifacts/r10-ui-scenario-lifecycle-v1/run-DnpCWA/result.json`（1,102 项输入）
覆盖 9 项初始化/取消/关闭故障，包括第二、第三会话取消和关闭失败。
这些源码记录保留公开注册之前的修订，安装结果以上述 v3 为准。
定向 TypeScript 和 lint 通过；全仓检查及 UI 画面/输入验收未据此宣称通过。

## Prefab 首次公开配方验收（v2 历史修订）

`native:prefab-authoring/1` 与层级/3D 共用固定隔离宿主、Windows Job、
取消与遗留目录恢复机制。调用方只能选择配方 ID，不能传入程序或脚本。
Prefab 保留 5 个事务、8 项操作的完整场景，包括原生生成和独立进程恢复；
目录声明限定 root apply/revert，不将其声称为完整子树合并能力。

冻结预期 `R10-INSTALLED-AUTHORING-PUBLIC-v2.json`；当时证据：
`artifacts/r10-installed-authoring-public-v2/run-f44bV2/result.json`，
同目录 `verify.py` 和 `verified-summary.json`。959 个源码/程序输入、
297 个部署文件、205 个复用依赖复核一致。结果覆盖：

- 三类配方 × 人工/MCP 共 6 次完整执行和成功报告回读。
- 三类配方 × 人工/MCP 共 6 份缺失 Worker 失败回执，持久内容精确一致。
- 11 项宿主检查，包括 Prefab 正常、启动前取消、ready 取消、MCP 取消与
  强制终止；记录的进程退出，所属临时目录清理。
- 调用项目及暂停预览不变，并发和额外参数拒绝；三类人工开启取消无报告。
- 实际目录共 6 项固定配方；Prefab 旧引用迁移后只余 4 项 unresolved，
  core/2d/3d/ui 均保持 partial/INCOMPLETE。

实际 MCP 开启取消与重试同目录三份证据：`cancellation-IJKaEQ/result.json`
（层级）、`cancellation-lgemI7/result.json`（3D）、
`cancellation-nqvk69/result.json`（Prefab）。取消请求无回执/额外报告，
随后成功重试的内容持久化一致。独立复核还检查审批字节哈希、全部预期错误、
6 个原生形状和实际保存报告，不只读取 PASS 标签。
定向 TypeScript 与 lint 通过；不代替全仓检查、完整能力、AI 或性能资格。
CPU 方法锁继续 REVIEW_REQUIRED，不能复用更早依赖哈希声称当前性能通过。

## 首次层级/3D 公开配方验收（v1 历史修订）

`native:hierarchy-authoring/1` 与 `native:3d-authoring/1` 已加入
`capability.test.list/run`。调用者只能传入 id；宿主选择固定 Worker 与程序。
成功和非取消失败均写入现有测试报告，取消不产生通过报告。原生能力适配
按测试标识替换旧引用，保留 core 对层级测试的依赖；legacy 基础描述未改写。

冻结预期：`R10-INSTALLED-AUTHORING-PUBLIC-v1.json`。
当时证据：`artifacts/r10-installed-authoring-public-v1/run-fgBmHo/result.json`
及 `verified-summary.json`。四次完整运行（两配方 × 人工/MCP）、两次缺失
Worker 的失败持久化、六项隔离宿主路径通过；调用者预览和权威来源指纹
保持不变，额外 executable/script 参数及并发运行被拒绝。
957 个源码/程序输入、297 个部署文件、205 个复用依赖复核。

MCP 开启阶段取消后重试分别通过，同目录：
`cancellation-YQWION/result.json`（层级）、`cancellation-SxMPCs/result.json`
（3D）。取消请求没有返回回执或额外报告，重试报告精确持久化。
这不代替任意 Tick 时刻的取消延迟验收。

引用迁移的失败记录保留：`run-v7QNoW`/组件回归 `run-jHKAys` 发现基础描述
仍有旧引用；`run-yUflHV`/`run-My8ogf` 进一步发现 core 持有层级依赖。
修复为原生适配内的逐引用替换后，实际发现结果明确剩余五项，没有删除
core 的验收依赖或把能力改成 complete。`run-LSzINW` 是引用迁移前的公开入口通过记录。

## Prefab 配方迁移：完整源码场景（公开接入前证据）

`studio/capabilities/prefab-parity-scenario.ts` 抽出原完整 Prefab 一致性场景，
由可信宿主提供模板、程序及 MCP 端口。初始化、取消及清理归场景统一管理；
两个原生会话和 MCP 的关闭各自幂等，任一关闭失败仍清理其余资源。
原有 create/instantiate/apply/revert、注册运行目录和脚本、审批字节、重复
请求、过期修订、原子拒绝、原生生成与新进程检查点恢复断言均保留。

源码证据 `artifacts/r10-native-prefab-write-parity-v2/run-DijWZ1/result.json`
及 `verified-summary.json`：5 个事务、8 项操作、6 个原生形状通过，
执行前后 1,108 项显式输入哈希一致。冻结场景预期继续沿用
`R10-NATIVE-PREFAB-WRITE-PARITY-v1.json`，未缩减范围。

`artifacts/r10-prefab-scenario-lifecycle-v1/run-404YEk/result.json`：9 项
初始化/取消/关闭故障检查通过，1,101 项输入复核一致。新增恢复期间取消、
主会话关闭失败、重放会话关闭失败三项均验证两个会话、MCP 与项目清理。
复现：`node scripts/check-r10-authoring-scenario-lifecycle.ts --prefab`。
同一执行器原有层级场景的 6 项回归也通过：
`artifacts/r10-authoring-scenario-lifecycle-v1/run-ZZVdgZ/result.json`。
本次三份 TypeScript 文件的定向类型检查与 lint 通过。全仓类型检查仍报
示例旧 SDK 调用和两份渲染夹具的字段错误，不能宣称全仓类型检查通过。

该阶段尚未接入固定 Worker 和公开测试目录；随后接入及实际安装复测见 v2。
源码历史证据仍限定其执行修订，不替代当前安装环境或性能资格。

## 创作事务基础证据（历史修订）

冻结预期：[installed write parity v1](R10-INSTALLED-WRITE-PARITY-v1.json)。
历史证据（共用场景取消与清理补齐后复测）：
`artifacts/r10-installed-write-parity-v1/run-1sESd5/result.json`、
同目录 `hierarchy-result.json`、`3d-result.json`、日志及 `verified-summary.json`。

## 实际运行路径

验证器先核对 `run-DBBRZu` 安装版能力测试的源文件和部署哈希，再复制其
Electron、MCP、原生运行时和编译器到仓库外独立目录。加入完整模板、
ChangeSet 预览 Worker、工作区锁 Worker、共享计算服务、进程守护程序及
安装固定路径的 Player/脚本宿主。运行时 PATH 仅含 System32，NODE_PATH 为空。

完整场景与断言已提取到 `studio/capabilities/authoring-parity-scenario.ts`，
源码验证器与安装目录入口直接调用同一实现，不再通过文本替换搬运断言。
模板、可执行文件及实际 stdio MCP 由可信测试宿主提供；未新增公开工具参数。
共用实现仍须在隔离宿主运行，不能在 Studio 输入线程直接执行。内部报告明确写
`hashesVerified=OUTER_RUNNER_ONLY`；外层验证器才核对源码和部署文件，
没有用空哈希集合冒充验证。生成入口本身也被记录和锁定。

两种案例分别在新建项目中运行：

| 案例 | 操作数 | 核对结果 |
| --- | ---: | --- |
| 2D 层级 | 22 | 父子变换后位置 `[14,22]`、仿射矩阵；隐藏子节点明确不可见，禁用/删除子节点不呈现；层级环提案原子拒绝 |
| 3D | 9 | 世界矩阵含位置 `[4,2,3]`、旋转和缩放；粗糙度 0.4、颜色；相机位置 `[0,0,10]` 和投影参数 |

每组均实际验证人工语义命令与 MCP 提案的规范化场景一致、撤销恢复初始
源指纹、预览不修改来源、未审批拒绝、审批前后文件字节相等、应用后的
哈希等于已审批文件、错误提案哈希拒绝、重复应用无额外副作用、过期基线
拒绝且较新来源不变。原生会话提交三个 Tick 后核对上述呈现数据。
这不是截图质量或模型驱动 AI 创作旅程的证据。

独立 Python 复核再次检查 1,867 个源码输入、298 个部署文件、生产者报告
哈希、两组操作数、错误回执、审批文件字节、最终来源哈希和呈现关键值。
定向 TypeScript 与 lint 通过。提取时的源码层级/3D 两组验证保留在
`artifacts/r10-authoring-scenario-extraction-v1/result.json`，属于提取修订的历史证据。
当前修订的正常路径由上面的安装目录两组复测覆盖，未改变事务授权规则。

## 场景取消与部分初始化清理

场景接收宿主的 AbortSignal；在创建资源前、MCP 调用前后、原生推进后及返回
结果前检查取消。取消时释放场景注册表、结束 MCP 输入并关闭已取得的原生
会话；会话打开期间沿用 NativeProjectSession 的取消合同。关闭操作复用同一
Promise，最终清理会等待它。创建项目、创建 MCP 或关闭 MCP 失败，也会进入
对应的资源释放链。调用者仍负责隔离进程和临时目录的最终生命周期。

`check-r10-authoring-scenario-lifecycle.ts` 的六条路径通过：

| 路径 | 证据 |
| --- | --- |
| 启动前已取消 | 不创建项目、注册表或 MCP |
| 模板初始化失败 | 执行项目管理器清理 |
| MCP 工厂失败 | 已创建场景注册表释放一次 |
| MCP 请求与关闭同时失败 | 关闭错误保留，注册表与项目仍清理 |
| 真实 MCP 请求期间取消 | 服务器已响应工具发现，取消待处理提案；MCP 关闭完成且不返回成功 |
| 实际原生推进期间取消 | 原生关闭完成，MCP 关闭完成；各已观测实例只释放一次 |

当前证据：`artifacts/r10-authoring-scenario-lifecycle-v1/run-RH3yyj/result.json`
及 `verified-summary.json`，1,095 个源输入哈希复核。前四项包含故障注入；
后两项执行真实 MCP/原生路径。包装原方法只用于观测与确定性取消触发，
不替代底层执行。此检查不是随包隔离宿主、完整进程树或性能验收。
`run-oimL1o` 保留首次观测失败：全局释放次数包含事务临时注册表。
修正为按实例核对之后通过；未修改生产逻辑以迎合全局计数。


## 失败与修正

- `run-ocPrjM`：测试安装目录遗漏共享计算服务及守护程序，实际 MCP 返回
  `TASK_SERVICE_UNAVAILABLE`；补齐产品已有安装布局，没有绕过服务。
- `run-s950lV`：使用占位 Player 路径，服务以 `CHANGESET_PREVIEW_INPUT`
  拒绝。改为固定安装路径和实际程序，保留原路径校验。
- `run-2a4Es5`：验证器复制参数错误，尚未启动测试子进程；修正参数后重跑。

以上失败目录保留；`run-10usgc` 是提取前通过记录，提取后记录为 `run-V87XtZ`，当前执行为 `run-1sESd5`。

## 复核入口与未完成项

### 独立宿主源码验证

`installed-authoring-test-host.ts` 与固定 Worker 已实现两个内部配方标识：
`native:hierarchy-authoring/1`、`native:3d-authoring/1`。它们在该阶段尚未加入公开目录，当前注册状态见开头。
可信宿主创建独立临时目录，只通过私有 IPC 传入配方和目录；Worker 从自身
位置解析模板、MCP 和原生程序路径，项目不能提供可执行文件或脚本参数。
同步场景工作在子进程执行，384 MiB V8 堆上限、120 秒执行期限，取消有
5 秒宽限后终止 Worker。此处为执行限制，不是性能资格或全进程内存预算。

Windows Job 守护程序先完成归属，再通知父进程确认执行；测试计算服务使用
私有目录。Worker 的场景清理完成后退出，守护程序关闭 Job 回收其后代。
父进程等待守护程序退出后才删除临时目录；无法确认时保留目录并报错。

`scripts/check-r10-authoring-host.ts` 验证正常层级/3D、启动前取消、就绪取消、
MCP 启动后取消、强制终止 Worker 六项，以及未知配方拒绝。所有记录到的
Worker/守护程序/MCP PID 均已退出，临时目录不存在；两组正常事务仍覆盖
22/9 操作与审批字节。初次源码宿主证据为
`artifacts/r10-authoring-host-v1/run-abB2KG/result.json` 和 `verified-summary.json`。
定向 TypeScript、lint 通过。`run-SXyQA3` 为清理等待函数整理前的历史执行。

本节为源码宿主历史证据；当前构建、恢复与仓库外 Electron 复测见下文。
公开 `capability.test.run` 和报告持久化仍待接入，不能据此删除 unresolved 引用。

### 父宿主异常退出

原守护只等待 Worker 句柄，不能单独保证外部 owner 退出时回收阻塞的 Worker。
`studio-compute-guard` 新增可选 `--owner PID`，在 READY 前取得原生进程句柄，
等待 Worker 或 owner 任一退出即关闭 Job。使用句柄避免等待期间 PID 复用改变
监视对象；authoring Worker 使用真实 `process.ppid`，不是项目传入的身份。
不提供 owner 的共享计算服务仍沿用旧生命周期。

`check-r10-authoring-owner-exit.mjs` 首次 owner 修复记录
`artifacts/r10-authoring-owner-exit-v1/run-S3vT6d/result.json`：

- 旧 parent-only 模式作为失败对照：Worker 同步阻塞 60 秒，杀掉 owner 后仍有
  Worker、守护和叶子进程存活；测试显式清理这些已知实例。
- 开启 owner 监视的同一阻塞夹具：杀掉 owner 后全部记录进程退出。
- 真实源码 authoring 宿主：MCP 启动后杀掉 owner，Worker、守护和 MCP 全部退出。

首次 `run-7KnWhE` 未复现旧模式孤儿，因为夹具受到继承控制台关闭的影响。
将阻塞夹具置于独立控制台后得到上述对照，避免把控制台退出当作 Job 保证。
实际配方保持产品自身的进程启动方式。耗时只是诊断，不计性能资格。

正常宿主六项回归为 `artifacts/r10-authoring-host-v1/run-aRjLiP/result.json`。
共享计算服务原 guard/parent 两种终止回归通过，记录为
`artifacts/r9-compute-process-guard-TeU75U/result.json`；R9 历史验收保持原记录。
Rust 两项单元测试、定向 clippy、TypeScript 与 lint 通过。
CPU 方法锁仍为 REVIEW_REQUIRED，保留旧哈希，没有用本次守护回归代替正式资格。

### 遗留目录恢复与安装目录宿主

`authoring-test-scratch.ts` 采用独立 `aigame-authoring-tests-v1` 目录和版本化
归属记录。owner/Worker/guard 身份分阶段原子写入，分别完成落盘后才发送
run/execute 私有消息；恢复时必须确认记录有效、目录边界未改变、全部已记录
进程均不存在。活跃或身份不明的目录保留，不通过超时猜测回收资格。
启动新的创作配方时自动运行恢复，普通退出仍立即删除本次目录。

`artifacts/r10-authoring-scratch-v1/run-OWjyx2/result.json` 的 15 项检查覆盖
已退出身份、活跃 owner/Worker/guard、损坏及未完成记录、目录越界、根目录
junction、子目录 junction、幂等恢复与清理时身份篡改拒绝。外部 junction
目标的哨兵文件保留。缺失或损坏归属记录不会被自动认领或删除。
真实源码宿主崩溃后，产品恢复函数回收已记录目录，证据为
`artifacts/r10-authoring-owner-exit-v1/run-HVVZ5c/result.json`（1,105 个输入）。
之前 `run-S3vT6d` 的遗留目录缺口及测试手动清理记录保留为历史。

构建脚本已加入 `authoring-test/worker.js`。冻结验证预期：
`docs/testing/R10-INSTALLED-AUTHORING-HOST-v1.json`。
`artifacts/r10-installed-authoring-host-v1/run-sjSXYZ/result.json` 记录仓库外
Electron 六项全部通过：层级/3D、启动前取消、就绪取消、MCP 启动后取消、
强制终止 Worker，以及未知配方拒绝。部署目录只复用哈希核验的 Electron/
编译器依赖，所有产品模块重新构建，模板和原生二进制来自当前工作树。
PATH 仅 System32，NODE_PATH 为空；955 个源码/程序输入、297 个部署文件、
205 个复用依赖在执行前后保持一致，独立复核见同目录 verified-summary.json。

源码与安装验证共用 `scripts/r10/authoring-host-checks.ts`，未复制或删减断言。
源码当前六项证据为 `artifacts/r10-authoring-host-v1/run-saUuiZ/result.json`。
定向 TypeScript 和 lint 通过。此处不包含安装环境父宿主崩溃后的恢复旅程、
全部私有计算服务后代的独立观测或公开配方的人工/MCP持久化报告验收。


```text
node scripts/check-r10-installed-write-parity.mjs artifacts/r10-installed-capability-test-v3/run-DBBRZu/result.json
python -X utf8 artifacts/r10-installed-write-parity-v1/run-1sESd5/verify.py
```

### 安装环境父宿主崩溃与实际启动恢复

冻结预期为 `docs/testing/R10-INSTALLED-AUTHORING-OWNER-v1.json`。
`artifacts/r10-installed-authoring-owner-v1/run-gdI9ox/result.json`、
`live-process-tree.json` 与 `verified-summary.json` 记录这条旅程通过。
验证复用已核验的公开配方安装目录，只新增隔离测试入口，产品部署文件未变化。
操作系统快照在未完成的配方执行期间捕获 9 个存活进程，包括私有计算服务、
其原生守护程序及预览子进程。只终止测试 owner 后，快照中所有进程均退出。

崩溃留下的归属目录确实存在；随后实际安装配方启动时由产品恢复逻辑自动
回收该目录，并完成全部 22 项层级操作。重试的 Worker、守护程序和 MCP
均退出，重试目录也已清理。1,258 个输入哈希及上游报告身份独立复核通过。
这里证明快照时刻观测到的后代均退出，不声称追踪所有瞬时进程历史；
等待退出的诊断期限不计入性能资格。

下一步确定并交付剩余两个通用引用在原生安装环境中的完整语义覆盖；
旧脚本包含 legacy 项目和源码检查，不能直接用局部配方的通过结果替代。公开配方通过不等于完整能力通过。
P59-04、AI 端到端及性能资格仍待完成。
