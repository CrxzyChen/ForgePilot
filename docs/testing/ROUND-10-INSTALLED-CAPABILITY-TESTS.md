# 随包引擎验收配方

2026-09-30。P59-04 增量，整项仍 IN_PROGRESS；R10 仍为 1/15。

## 当前状态

公开目录已包含组件、SDK、准入、层级、3D、Prefab、UI、动画和能力事务共九项固定配方。
六项创作配方的[公开调用证据](ROUND-10-INSTALLED-WRITE-PARITY.md)覆盖仓库外
Electron 人工/MCP、层级/3D/Prefab 操作、三进程 UI 状态和动画恢复、能力启停/提案重开/反向事务/注入日志恢复、成功/失败持久报告、预览隔离和取消重试。
实际原生能力发现已迁移层级/3D/Prefab/UI/动画引用；其余两项仍 unresolved：
`check:p17:authoring`、`check:p19:capabilities`。四类能力保持 partial/INCOMPLETE。

既有三项的 [v8 定向回归计划](R10-INSTALLED-CAPABILITY-TEST-v8.json)与
`artifacts/r10-installed-capability-test-v8/run-y5vqUq/result.json`、
`verified-summary.json`：1,143 个源输入、257 个部署文件复核；SDK 79 项/46 操作/
20 个无效类型示例、组件独立进程恢复及计数、准入 80 项通过。
准入取消重试为 `cancellation-S8ffpB/result.json`，复用内容寻址报告。
v8 执行上述三项；六项创作执行由 PUBLIC-v5 安装验证覆盖。

此前 [v7 定向回归计划](R10-INSTALLED-CAPABILITY-TEST-v7.json)与
`artifacts/r10-installed-capability-test-v7/run-Q5Xcl3/result.json`、
`verified-summary.json`：1,141 个源输入、256 个部署文件复核，组件独立
进程恢复及计数、SDK 79 项/46 操作/20 个无效类型示例、准入 80 项均通过。
准入取消重试见同目录 `cancellation-HIpgdZ/result.json`，复用原内容寻址报告。
v7 针对上述三项执行；创作配方由 PUBLIC-v4 的实际安装验证覆盖。

之前 v6 的 `artifacts/r10-installed-capability-test-v6/run-uhydhm/result.json`
及 `cancellation-79CmAb/result.json` 保留，当时为三项 unresolved。
之前 v5 的 `artifacts/r10-installed-capability-test-v5/run-gDRqYw/result.json`
及 `cancellation-7ZZe6L/result.json` 保留，当时为四项 unresolved。
之前 v4 证据 `artifacts/r10-installed-capability-test-v4/run-3bJPZ0/result.json`
及 `cancellation-GalA2t/result.json` 保留，当时为五项 unresolved。

以下保留各阶段的实现和历史证据，不把旧修订的七个 unresolved 当作当前数量。

## 安装版准入规则配方（v3 历史证据）

第三项 `native:admission-contract/1` 已接入共享 `capability.test.list/run`
和四类原生能力的验收引用。使用现有隔离 Worker、384MiB 堆限制、60 秒超时
及取消清理，不增加主线程的类型编译或验证工作。配方在 core/2d/3d/ui
实际随包描述符的副本上构造测试合同，共 80 个唯一案例：缺少 Schema、
语义命令、测试、迁移或构建字段，缺 SDK/成本/诊断/验收，未解析引用，
未实现计数器、未声明的验收测试和额外描述符字段均按规则拒绝或显式不完整。
定义完整也仅为 READY/NOT_EVALUATED，不是执行或性能资格。

引用目录是固定测试夹具，用于检查准入策略，不能冒充所有生产引用已解析。
v3 当时七个仓库测试配方仍 unresolved；四类能力仍为 partial/INCOMPLETE。
原有 SDK 与组件配方保持各自范围，未将其通过标签扩展为整个能力通过。

冻结计划：[v3](R10-INSTALLED-CAPABILITY-TEST-v3.json)。当时
[实际运行](../../artifacts/r10-installed-capability-test-v3/run-DBBRZu/result.json)与
[独立复核](../../artifacts/r10-installed-capability-test-v3/run-DBBRZu/verified-summary.json)
覆盖 1,123 个源码输入、256 个部署文件，全部哈希相符。复制的 Electron、
编译器及原生程序在仓库外运行，System32-only PATH、NODE_PATH 为空：

- 人工 registry 与真实 stdio MCP 的准入配方 80 项逐项一致，报告持久化回读一致，
  活动预览状态保持不变。
- 既有 SDK 配方 79 项、46 个操作、20 个无效类型示例和安装声明损坏/缺失拒绝
  全部通过；组件配方独立进程恢复、完整状态及计数检查通过。
- [取消重试](../../artifacts/r10-installed-capability-test-v3/run-DBBRZu/cancellation-gTnsSL/result.json)
  通过：取消的开启请求无通过回执，后续重试完成。准入结果确定，因此复用已有
  内容寻址报告；验证持久内容相等且没有额外报告。此前测试错误地要求新建文件，
  已保留 `cancellation-test-correction.json`，未为测试更改产品报告语义。

定向 TypeScript 与 lint 通过。此安装版验证不等于最终发布包验收。
共享元数据/Worker 依赖变化后，CPU 方法锁已标记 REVIEW_REQUIRED；旧锁保存在
`artifacts/r10-installed-admission-contract-v1/previous-cpu-method-lock.json`。
当前冷路径影响及生命周期/方法适用性尚需复核，不自动复用旧资格。

## 已实现的路径

`capability.test.list` 列出随 Studio/MCP 代码交付的固定配方，
`capability.test.run {id}` 使用共享 registry 执行。配方来自可信宿主代码，
不接受脚本路径、额外参数或调用者指定的程序。宿主选择自己的原生二进制。
运行与项目测试共用单任务准入；工作区关闭/取消释放测试宿主，报告通过
已有持久测试存储和 `test.result` 回读。MCP 对失败结果设置 isError。

首项 `native:component-access/1` 的源夹具嵌入 bundle，使用普通原生 manifest
及 SDK，不依赖仓库 templates、fixtures 或 npm 脚本。测试在宿主创建的临时
目录和独立原生进程运行；完成后关闭进程，确认目录边界后清理。不会运行
当前游戏的脚本，也不替换、推进活动预览；仅向项目保存测试报告。

每次执行包含两个独立进程。每个进程运行两个 Tick，然后恢复初始检查点，
在新世界分别执行两个单 Tick 批次。验证字段/批量读取和写入、写后读、
返回值隔离、Schema/权限拒绝、受保护组件不变，以及完整检查点相等。
每两 Tick 的实际计数必须为 read_field=12、write_field=6、read_batch=2、
write_batch=2、read_view=view_read=0，无溢出；恢复后的累计计数重新起算。

第二项 `native:sdk-contract/1` 使用独立 Worker 验证安装内标准声明与发现合同。
`script.api` 与配方读取相同的引擎声明；项目自己的同名文件不能替代它。
冻结预期包含 46 个操作和 21 个限制，覆盖 manifest `/2` 至 `/8` 的版本及
可选能力选择、无效合同拒绝、声明 AST 对照与 TypeScript 正反例。79 个案例
中的类型检查要求有效示例零报错，移除抑制后全部 20 个无效示例实际报错。
编译运行在有内存限制和 60 秒超时的 Worker；取消后终止 Worker 并清理临时目录。
此项验证选择/声明，不声称执行了所有 SDK 对应的玩法或达到性能资格。

core 合同将 SDK 发现验收迁移到这一安装配方；原有源码审计命令保留。
当前其余五个仓库测试引用仍未交付为安装配方，保持 unresolved；core/2d/3d/ui 的声明仍为
INCOMPLETE、实现 partial，qualification 为 NOT_EVALUATED。

## v2 历史证据

冻结计划：[R10-INSTALLED-CAPABILITY-TEST-v2.json](R10-INSTALLED-CAPABILITY-TEST-v2.json)。
执行入口：`npm run check:r10:installed-capability-test`。

- [v2 实际执行](../../artifacts/r10-installed-capability-test-v2/run-CVp1if/result.json)
  与[独立复核](../../artifacts/r10-installed-capability-test-v2/run-CVp1if/verified-summary.json)：
  1,100 个源输入和 256 个部署文件哈希不变。真实安装相对路径下，复制的
  Electron 执行两项配方；人工/MCP 的 SDK 79 项结果相同，46 个操作与声明
  一致，20 个无效类型示例均拒绝。伪造项目声明不影响 `script.api`；安装声明
  缺失或损坏产生失败报告。原组件配方恢复、计数、进程退出和预览不变通过。
- v2 MCP 开启阶段取消与重试分别通过：
  [SDK Worker](../../artifacts/r10-installed-capability-test-v2/run-CVp1if/cancellation-aoBxOF/result.json)、
  [组件宿主](../../artifacts/r10-installed-capability-test-v2/run-CVp1if/cancellation-RV0RJv/result.json)。
  原取消请求无通过回执，只在重试成功后生成一份报告；未测类型编译中途时延。
- 本修订[源码 SDK 发现审计](../../artifacts/r10-native-sdk-description-v2/run-ny7LXB/result.json)
  与[原生部分合同回归](../../artifacts/r10-native-partial-capability-contracts-91lg8l/result.json)
  通过；定向 TypeScript 和 lint 通过。

### v1 历史证据

- [实际执行](../../artifacts/r10-installed-capability-test-v1/run-U8MdQ0/result.json)：
  生产 registry/MCP 与 native worker 编译后复制到仓库外，使用复制的
  Electron、TypeScript 与原生二进制；启动 PATH 仅含 Windows System32，
  NODE_PATH 为空。人工和真实 stdio MCP 共四个原生进程，完整检查点哈希
  一致，恢复行为与计数通过。进程退出、预览不变、未知配方/额外参数拒绝、
  缺失程序拒绝及错误原生程序产生失败报告均已检查。
- [独立复核](../../artifacts/r10-installed-capability-test-v1/run-U8MdQ0/verified-summary.json)：
  1,091 个源输入与 254 个部署文件哈希无变化，核对状态、计数、四个 PID、
  检查点、负向结果和八个 unresolved 引用。
- [MCP 取消与重试](../../artifacts/r10-installed-capability-test-v1/run-U8MdQ0/cancellation-UV3kQ0/result.json)：
  `scripts/check-r10-installed-capability-cancellation.mjs <result.json>` 对
  正在开启的配方发送取消通知，原请求不返回通过结果，不生成报告；准入
  释放后重试成功且仅新增一份报告。前后重新检查部署文件哈希。
  此项不代表 Tick 中途打断。
- [原生合同回归](../../artifacts/r10-native-partial-capability-contracts-1apJvi/result.json)
  和[项目测试回归](../../artifacts/r10-native-test-execution-v1/run-e56nda/result.json)
  通过，分别复核 1,087 与 1,129 个输入哈希。
- 定向 TypeScript 类型检查、lint、原生测试技能结构检查通过。

## 边界与剩余工作

这是隔离构建的实际执行证据，未发布/安装或替换用户活动 Studio。执行回执
自身明确只绑定夹具与原生二进制；外层验证另外绑定所列源文件和部署文件，
不把它称为完整依赖证明或最终安装包资格。

尚需交付剩余五个配方及其真实原生覆盖、完整能力准入/操作一致性、AI 全旅程、
Player 和性能资格。固定小规模组件配方不替代代表性性能负载、场景/存档、
物理、UI、音频或渲染验收。原有 build/audit 执行器仍处理显式仓库配方，
不会把本次工具调用自动当成全部 acceptance group 通过。

本次没有修改 Rust Tick 链或性能预算；CPU v3 锁继续 REVIEW_REQUIRED，
后续须核对新增冷路径与目录代码的影响，再决定证据复用范围。
