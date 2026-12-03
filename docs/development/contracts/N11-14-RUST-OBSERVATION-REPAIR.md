# N11-14：恢复计数与观察合同修复

状态：DONE（来源限定的三个 Rust 失败修复）。2026-11-12 用户明确要求处理 N11-13 保留的三个 Rust 失败。本轮先冻结，后实施；不扩大 N08/N09、设备或发布资格。

## 冻结与逐项判断

基线 `artifacts/engine-product/N11/rust-repair-before-01/` 保存实际脏工作区、原始断言、计划 revision 68 和来源匹配的完整 Rust 失败：1,884 用例，1,661 成功、3 失败、220 ignored。此前 54 个任务及 162 条验收不改写。

| 项目 | 合同核查 | 处理边界 |
| --- | --- | --- |
| retained definition 恢复计数 1/0 | C04-A2-DETACHED-SOLVER-RESTORE 明确保留安全 canonical roundtrip 的真实捕获 1；旧中转再次解码曾将统计归零。既有相邻测试明确要求 1。属于检查统计起点过时。 | 生产计数不变。只在旧零起点断言的局部测试作用域，先严格验证外部解码/准备移交阶段及原始计数恰好 1，再投影至旧起点；原 `assert_eq!(...,0)` 原文和其余恢复、独立 VM、连续推进、最后 owner 释放断言保留。新增负例拒绝 0/2、缺失/重复准备阶段和旧中转。不能普遍减计数、修改 BackendWork 或隐藏真实成本。 |
| runtimeActivity | Activity 是显式准入的可选 World System；refresh_activity 在未安装时不做工作，但 NativeExecution 无条件发出了额外阶段，破坏原未选择会话的阶段序列。属于实现观察回归。 | 只有安装 Activity 的会话报告 runtimeActivity；实际 refresh、错误顺序、权威 Tick、取消和 failed-session 不变。原未选择序列断言原文不变；补充已选择成功/失败/取消及观察开关等价验证。 |
| motion_work.physics 21/17 | R14-PLAYER-MOTION-WORK-CONTRACT 固定 `/1` 的 17 字段；内部 PhysicsTickWork 后来增加 4 个驻留字段。直接序列化内部 DTO 泄漏到版本化诊断，是实现边界回归。 | Application 拥有 `/1` 的显式字段投影；内部 21 字段和普通 `work.physics` 的驻留计数不删。原 17 字段/120 ticks/可选/严格拒绝/完整 solver-save 相等断言保持。新增精确字段和值投影测试，不能使用通用“忽略未知字段”。 |

旧恢复计数适配只是一段有严格前置及负例的测试基线投影，不是生产兼容层。旧失败报告和原源码永久保留；任何失败变绿都必须有明确的代码、合同与实际执行证据，不新增 ignore、不以选择性执行伪报完整通过。

## 实施与验收

1. 保留所有原测试身份、assert 宏与 ignore；精确登记旧计数原点的测试适配和两个生产观察边界修复。
2. 定向执行相关恢复、Activity、运动观察、损坏/取消/拒绝和权威状态等价用例；再执行当前来源的完整 Rust（--no-fail-fast）和八组 ADR 0029 门禁。
3. 使用最终源码重新绑定 release，运行普通 Player/Studio 原负载、各 51 检查、保存/恢复/资源退休及真实生命周期/无头入口。不得把旧二进制冒充新实现。
4. 同步 ADR 0029/0035、工作流、基线/验证规格和唯一计划；所有原任务与性能欠账保留。以当前真实结果决定 DONE，失败不回写历史成功。


## 实施结果与验收

| 项目 | 最终改变 | 原断言与实际结果 |
| --- | --- | --- |
| 恢复计数 | 仅测试 `restore_definition/capture_origin.rs` 局部适配旧统计起点；实际 BackendWork、canonical 校验、准备结果移交不改 | 原零断言原文保留；先验证真实计数 1、恰好一次外部解码/移交及无旧中转，再对比旧起点。原外部已准备路径的 1 计数断言也继续通过；0/2/溢出、缺失/重复阶段、旧中转均被负例拒绝。 |
| Activity 观察 | NativeExecution 在已安装 Activity 时才报告成功的 runtimeActivity；refresh 及失败顺序保持 | 原未选择会话的完整阶段/取消/回执断言不改并通过。已选择会话每 Tick 恰好一次阶段、观察开关回执/检查点相等，取消/刷新失败不误报完成或提交。 |
| 运动观察 | Application 为 native-player-motion-work/1 显式投影原 17 字段；穷尽解构内部 DTO，新增内部字段须重新审查 | 原 17 字段、120 ticks、默认关闭/严格选择、完整 solver/script/world 保存等价断言全部通过。内部 21 字段及 4 个驻留值保留；新增测试逐字段核对非零值及内部状态不变。 |

最终原生来源仅修改 4 个已有文件、新增 1 个测试文件；其中生产实现仅两处观察边界。Host、SDK、schema、Cargo 依赖、画质、预算、恢复算法、计数器、线程拓扑和平台实现均未改变。观察关闭时仍不创建运动计时向量或 DTO；旧计数适配不进入产品。

源码审计 `rust-repair-audit-02/result.json`：2,811 个原测试声明、16,593 条原 assert 宏和 ignore 属性保持；新增 4 个测试。此数量为当前冻结来源的词法核对，不能替代实际运行数。

[最终验收](../../../artifacts/engine-product/N11/rust-repair-acceptance-01/acceptance.json)：完整已配置 Rust 回归 **1,888 = 1,668 PASS + 0 FAIL + 220 原 ignored**。旧 1,884 个实际用例身份全部保留，只有三个原失败变为成功，另外增加四个通过用例；原 261 基线全部通过，使用 --no-fail-fast，无隐藏过滤。原始三失败报告、原测试源码和上轮 N11-13 的 FAIL 结论保持其历史来源。

八组 ADR 0029 门禁原 28/28 用例重新通过，实际分层检查通过。最终源码重新构建 release 并绑定全部来源；普通 Player / Studio 分别完成原 79.5 秒负载、51/51 检查、保存/读档/暂停恢复和资源归零、进程退休。真实生命周期控制、换场景、关闭及同包 headless 3 ticks 通过。原 release 的通过没有直接沿用为本轮结果。

来源、旧/新用例逐项变化、完整 Rust 报告和领域门禁位置见同验收目录 `sources.json`、`rust-preservation.json`、`gates.json`、`inputs.json`。最后文档/计划核对见 `rust-repair-final-receipt-01.json`。执行时方法全文保存为 `reviewed-contract.md`，不回写历史证据哈希。

这关闭了三个指定 Rust 失败，不代表完整产品或性能资格完成。220 ignored、N08/N09、长期内存/稳定帧率、设备矩阵、人工听音及 C11 欠账不改判。计划回到 N08-09；此前 54 个任务、162 条验收及证据保持原文。
