# 内存验收 v3 接入

负责人已批准“采用提案预算，继续完成验收接入”。主计划通过 `policy.memoryAcceptancePolicy` 选择 `engine-memory-acceptance/3`；原 v2 的功能、工作量、时延、资源退出、案例和依赖仍然适用。历史提案及旧失败报告保留原样。

## 已生效预算

| 范围 | RSS / 私有提交量硬上限 MiB | 保留 20% 余量后的峰值上限 MiB | 每个规定窗口的私有提交量增长额度 MiB |
| --- | ---: | ---: | ---: |
| runtime | 512 | 409.6 | 10.24 |
| Player | 1024 | 819.2 | 20.48 |
| Studio 自有视口进程树 | 1536 | 1228.8 | 30.72 |
| R17 每个控制进程 | 1024 | 819.2 | 20.48 |

增长额度等于硬预算的 2%。这是负责人选择的产品容量风险标准，不是平台保证或统计置信区间。R17 控制进程预算不能套给工作进程或整棵树。RSS 增长保留告警；私有提交量增长、峰值和实际资源退出分别判定。

## R16 可执行入口

```powershell
python -X utf8 scripts/engine/evaluate-r16-memory-v3.py --manifest <新运行输入文件>
```

该命令只读取指定输入，不启动工作负载，不扫描历史验收树。输入格式冻结在 `docs/testing/R16-MEMORY-v3-ADAPTER.json`：

1. 顶层 `r16-memory-v3-input/1` 绑定当前策略、方法和三个运行文件的路径及 SHA256。
2. 方法 `r16-memory-v3-method/1` 绑定当前策略、本适配合同、原 9 次预热加 30 次测量方法，以及 source/binary/hardware/runtime/fixture/observer/capacity 七类上下文。方法冻结时间必须晚于预算批准。
3. 每个 `r16-memory-v3-run/1` 声明资格用途、唯一的 1/2/3 重复编号、相同上下文摘要、运行起止时间、原始周期和原生生命周期证据。三个父进程身份必须独立，运行和原生父进程创建必须晚于方法冻结。
4. 重新执行原始工作量及退出断言、39 周期及三种 DPI 覆盖、原生连续采样与写入封存、峰值及增长判定。缺失辅助进程序列仅适用已有窄范围 SCM 生命周期证明；其字节仍计入树及峰值。

输出为 `PASS_SCOPED_MEMORY_CHECKS`、`FAIL_SCOPED_MEMORY_CHECKS` 或 `INCOMPLETE_EVIDENCE`，始终携带 `qualification: NOT_RUN` 和 `formalAdmission: false`。内部保留未修改的历史数值内核回执，外层明确绑定已启用策略；内核中的提案名称不意味着当前策略未启用。

需要写入原案例适配回执时：

```powershell
python -X utf8 scripts/engine/check-r16-acceptance-v2.py --task P86-02 --memory-v3-manifest <新运行输入文件>
```

此命令会运行既有历史绑定审计，成本较高。普通开发先用上面的独立入口；仅在原案例集成确实需要刷新时运行。它只给 `P86-02-C2` 添加证据引用，保留原失败、跳过和任务状态。

## R17 可执行窗口与源码接入结果

`docs/testing/R17-MEMORY-v3-WINDOW.json` 已冻结原 8 次预热、24 次变更及 24 次逆序恢复的窗口。每 8 个完整操作组成一组；变更、恢复分别比较三组的私有提交量中位数，两个阶段的正增长合计使用同一个 20.48MiB 额度。比较包含原操作混合及源修订变化，不表示稳定状态或无限期无泄漏。

```powershell
# 仅在观察方式/候选来源改变且需要相应观测时采集
python -X utf8 scripts/engine/measure-r17-control-memory.py source --memory-v3

# 平时只重算指定回执，不重新执行工作负载
python -X utf8 scripts/engine/evaluate-r17-memory-v3.py --receipt <采集结果路径>
```

一次实际源码入口接入验证完成：1,727 个连续原生样本无缺失、迟到或跳过，48 个组边界记录完整；原 4 项功能及精确恢复断言通过，已观察子进程自然退出。三个控制进程的峰值低于余量上限，但 2D/3D/mixed 的私有提交量增长风险分别为 63.04/35.67/156.51MiB，均超过 20.48MiB。这是当前窗口的实际数值失败，不是泄漏根因结论，也不是完整资格运行。

原始记录：`artifacts/engine-functional/r17-control-memory/run-95yv9frw/result.json`。
数值判定：`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-v4i2t1ej/result.json`。
这是修复前保留的失败基线。不得改预算、延长预热或重复这一未改变候选。已有 GUI/Monaco 堆诊断不能证明该 MCP 控制进程的增长原因。

## 已执行的诊断、产品修复和候选验证

对 mixed MCP 控制进程完成了一次有界诊断，沿用原工作负载，没有强制 GC。恢复三组的 V8 堆容量中位数约为 109.67/170.36/182.43MiB，已用堆约为 52.48/55.13/67.21MiB，external 约为 12.53/12.43/12.53MiB。采样分配栈包含 `WorkspaceHistory.reload`。这些数据支持减少反复解析的临时分配，但不证明存在持久泄漏，也不证明该路径是全部增长的原因。诊断有额外观察开销，不用作资格结果。

已修改 `studio/workspace/history/index.ts`：每个历史记录所有者复用一个 64KiB 缓冲区，流式校验文件全部字节；内容未变时复用已解析状态。外部修改、删除、解析失败、游标或记录修改、向调用者暴露可变引用都会使复用失效。保留磁盘事实与事务锁语义，不增加完整历史内容副本。变更文件可能需要流式校验及解析读取两遍，这是当前实现的明确成本。

4,199,933 字节历史文件连续重载 8 次，完整读取和 JSON 解析由各 8 次降到 0，仍校验全部 33,599,464 字节。独立旧源码对照的 12 项回归通过；原事务检查、10 项撤销/重做冲突、8 项实际子进程崩溃恢复、类型检查、lint 和 4 项架构依赖检查通过。

修复后的普通源码入口采集得到 1,652 个连续样本和完整 48 个组边界，无缺失、迟到、跳过或输入漂移。原 4 项工作量、功能与恢复断言通过，观察到子进程自然退出。新候选数值结果如下：

| 控制进程场景 | RSS 峰值 MiB | 私有提交量峰值 MiB | 窗口增长风险 MiB | 数值子检查 |
| --- | ---: | ---: | ---: | --- |
| 2D | 205.79 | 222.43 | 58.10 | 增长超出 20.48MiB |
| 3D | 194.89 | 212.77 | 11.65 | 本次处于额度内 |
| mixed | 187.81 | 203.55 | 61.59 | 增长超出 20.48MiB |

表中增长风险取阶段正向端点增长合计和阶段正向斜率窗口增长合计中的较大值，两个条件均需通过。三者峰值均低于 819.2MiB；整体结果仍是 `FAIL_CONTROL_NUMERIC_ENVELOPE`。一次候选结果不建立优化幅度的统计置信度，也不构成 3D 或整项资格通过。原时延结果中仍有预算超出，功能回执的 PASS 不会覆盖时延资格。

- 诊断：`artifacts/engine-functional/r17-control-memory-diagnostic/run-okmak8a6/analysis.json`
- 产品回归：`artifacts/engine-functional/r17-history-parse-reuse/candidate-VWxCOT/result.json`
- 候选原始采集：`artifacts/engine-functional/r17-control-memory/run-t0hffhtj/result.json`
- 候选数值判定：`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-cw48cwku/result.json`

后续已经修复普通 `change.read` 的重复读取：MCP 分支直接返回用于审阅包判断的同一份 ChangeSet。执行前已有统一领域参数校验，修复保留该路径；分页审阅仍重新核验当前记录，不跨请求缓存。真实子进程观察确认，普通请求的完整记录读取从 2 次降为 1 次，分页路径仍为 3 次。11 项实际 MCP 回归覆盖精确公开 DTO、同一进程看到外部修改、非法参数在读取前被拒绝、不完整审阅与缺失证明拒绝、源文件不变。失败基线为 `artifacts/engine-functional/r17-change-read-once/baseline-cnOdqC/result.json`，候选为 `artifacts/engine-functional/r17-change-read-once/candidate-KcjooG/result.json`。

原 ChangeSet 领域检查和当前协议审阅检查通过，类型诊断为 0，架构依赖 4/4 通过。原完整审阅套件实际为 **6/7**：`failed-manifest-output-retires-session` 期待超大请求 ID 在输出阶段报错，而当前 4096 字节元数据入口限制已提前拒绝它。原断言与失败回执保留，不将该套件标成全通过。当前协议专用检查另行覆盖 9 次入口拒绝后的完整审阅；原输出提交、断管与取消账本检查通过。这些覆盖边界见 `artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-xjYVR9/result.json` 和 `artifacts/engine-functional/R17/P88-02-mcp-wire-review/run-hAsFtG/result.json`。

减少重复读取后的候选仅采集一次，得到 1,704 个完整连续样本，无缺失、迟到、过长采样或跳过，原 4 项功能/工作量/恢复断言通过，观察到全部自有子进程退出。该候选数值如下；前面的历史解析候选结果仍保留。

| 控制进程场景 | RSS 峰值 MiB | 私有提交量峰值 MiB | 窗口增长风险 MiB | 数值子检查 |
| --- | ---: | ---: | ---: | --- |
| 2D | 201.70 | 218.29 | 48.39 | 仍超出 20.48MiB |
| 3D | 199.58 | 216.65 | 9.39 | 本次处于额度内 |
| mixed | 198.23 | 215.09 | 15.96 | 本次处于额度内 |

原始采集：`artifacts/engine-functional/r17-control-memory/run-ztu5jvon/result.json`；判定：`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-pxdg5yi_/result.json`。整体仍是 `FAIL_CONTROL_NUMERIC_ENVELOPE`。两次不同候选的单次观察不能证明改善幅度的因果或统计结论；不把 mixed 本次处于额度内描述为整项验收完成。

随后已将 `StudioChangeSetService.read()` 接到现有的新鲜磁盘公开读取路径。正常读取不再解码随后被丢弃的 `approvedFiles/originalFiles`，也不再深拷贝已经独占的公开对象图。没有跨请求缓存，外部修改和调用者修改返回值保持原行为；错误、回执对账、恢复落盘与审计继续适用。需要恢复或私有内容不是标准编码形状时，仍回到原解码路径。内部写入的 `#load` 和审阅快照捕获没有修改。

冻结的旧源码对照基线为 `artifacts/engine-functional/r17-change-public-read/baseline-8efO6e/result.json`，候选为 `artifacts/engine-functional/r17-change-public-read/candidate-ajCrcK/result.json`。25 项检查覆盖状态、调用方隔离、同长度同时间戳外部修改、非标准私有内容、错误与回执恢复。中立 4MiB 私有内容工作量夹具中，每次公开读取由 2 次 base64 解码、4,194,304 解码字节、1 次额外深拷贝降到全为 0，仍读取完整记录一次。该结果证明工作量减少，不代表实际进程峰值必然减少 4MiB。

原 8 项实际子进程崩溃恢复、ChangeSet 领域检查、11 项实际 MCP 读取回归、当前协议审阅和 4 项架构依赖检查通过；类型诊断为 0。当前完整审阅原套件仍为 6/7，同一旧元数据错误信息断言失败保留在 `artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-ulWhQn/result.json`，未改动断言或伪报通过。

公开读取修复后的候选完成一次采集，1,718 个连续原生样本无缺失、迟到、过长采样或跳过；原 4 项功能/工作量/恢复断言通过，自有子进程退出已观察到。

| 控制进程场景 | RSS 峰值 MiB | 私有提交量峰值 MiB | 窗口增长风险 MiB | 数值子检查 |
| --- | ---: | ---: | ---: | --- |
| 2D | 191.11 | 211.22 | 30.35 | 趋势仍超出 20.48MiB |
| 3D | 186.37 | 202.25 | 7.84 | 本次处于额度内 |
| mixed | 202.78 | 219.41 | 12.62 | 本次处于额度内 |

2D 变更阶段三个私有提交量中位数为 136.59/154.43/156.82MiB，正端点增长为 20.23MiB、斜率窗口增长为 30.35MiB。两个条件均须通过，不能以端点低于额度或恢复阶段收缩抵消趋势超限。原始采集为 `artifacts/engine-functional/r17-control-memory/run-3ylek9h2/result.json`，数值回执为 `artifacts/engine-functional/memory-v3-adoption/r17-evaluation-zyrd7grg/result.json`。整体仍失败，单次不同候选结果不是改善幅度的因果或统计证明。

随后已修复审阅大小判断及响应封装的重复序列化：`requires()` 复用第一次生成的公开 JSON 文本；普通审阅回复只编码完整响应帧一次，检查其 UTF-8 字节（包含真实请求 ID 和换行）后，把同一字符串提交给原 `McpOutput`。仍保留 `content.text` 和 `structuredContent` 两种协议表示、默认 ID 的审阅判断、实际 ID 的最终上限，以及原输出队列、终止和取消责任。

真实子进程的工作量基线为 `artifacts/engine-functional/r17-review-serialization/baseline-jJWzSe/result.json`，修复检查为 `artifacts/engine-functional/r17-review-serialization/candidate-xHirCi/result.json`。普通读取的顶层内容序列化和完整响应帧序列化由各 3 次降为各 2 次。8 项检查及 48 个 Unicode/大小对照通过，原格式逐字节一致；实际 MCP 请求验证了 262,144 字节正常发送、仅因合法请求 ID 增长 1 字节而超限时拒绝。计数观察器只用于工作量检查，未注入后续内存采集。

原输出容量与审阅提交/取消的 5 项检查、当前 wire 协议检查、类型检查及 4 项架构依赖检查通过。两个原套件仍分别为 6/7 和 5/6：都因旧断言期待输出阶段错误、当前入口提前拒绝超大请求 ID 而失败。保留完整回执 `artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-F0ZoFI/result.json` 和 `artifacts/engine-functional/R17/P88-01-review-page-controls/run-yw4NOM/result.json`，不改写断言、不将它们标成全通过。

最新序列化候选只采集一次，1,654 个连续原生样本完整，原 4 项工作量/功能/恢复断言通过，自有子进程退出已观察到。数值结果仍失败，不能用前一候选的单次较好结果替代：

| 控制进程场景 | RSS 峰值 MiB | 私有提交量峰值 MiB | 窗口增长风险 MiB | 数值子检查 |
| --- | ---: | ---: | ---: | --- |
| 2D | 202.55 | 219.46 | 49.76 | 超出 20.48MiB |
| 3D | 196.74 | 218.36 | 77.37 | 超出 20.48MiB |
| mixed | 197.60 | 215.14 | 11.14 | 本次处于额度内 |

2D/3D 的超限均在变更阶段。三组提交量中位数分别为 162.05/194.54/195.22MiB 和 138.42/155.42/190.00MiB。采集：`artifacts/engine-functional/r17-control-memory/run-3sj62yew/result.json`；判定：`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-1p3b6e17/result.json`。减少序列化的工作量证据成立，但没有建立稳定内存通过或改善幅度的因果结论。

调整施工顺序：停止连续“小优化后立即重跑全矩阵”。优先补 R18 独立缺失的 100ms 连续原生观察及冻结阶段安排。R17 保留失败，先针对实际 2D/3D 变更阶段补足已用堆与提交容量的区分证据，再选择实质容量修复；不以测试专用堆参数、强制 GC、加预热或改预算取得通过。

V8 堆容量变化只作为后续容量设计的依据之一，不通过测试专用堆参数或强制 GC 获得通过。候选具备相应依据后再补打包入口及完整资格所需证据。

策略中的 readiness 保留批准时的快照。后续实现状态及证据以 `MEMORY-v3-ACTIVE-INTEGRATION.json` 指向的当前记录为准；它不覆盖策略预算、原案例要求或 `formalAdmission: false`。

## 尚未完成的资格接入

- R16：原始观测的资源与数值子检查已接入；完整当前来源闭包、观察器等价性及全部队列、缓存、待完成回调、原生实际存储容量仍需组合验收。文件哈希一致本身不证明这些要求已满足。
- R17：历史解析复用、普通读取去重、公开读取避免无用解码与拷贝、审阅序列化去重均已落地。最新候选的 2D/3D 控制进程增长仍超限；mixed 本次数值处于额度内。需针对失败阶段确定实质容量修复，再补当前打包入口及其他适用范围。观察器等价性、完整当前来源、全部容量与资源要求仍需组合验收。新增组边界只写观察记录，不等候采样，也不改变原操作和断言。
- R18：已有固定分钟数值内核；需验证连续 100ms 观察器，冻结原预热及事件不变的可比较阶段安排，再接入当前策略和原案例。旧 30 秒采样不能补成连续数据。
- `P90-02-C4` 方法案例按自身剩余要求完成后可独立验收，无需等待产品性能全部通过。策略启用和数值内核通过均不能单独关闭它。

批准前的三组 R16 数据仍是修复参考，不是新资格运行。正式进度保持 33/48。下一步只推进上述缺失接入或已有证据支持的产品修复，不重复无变化的长测或六父进程审计。


## R18 连续原生接入（2026-10-17）

已补入独立100ms采样、固定600帧预热绑定、冻结分钟分层、主动v3预算适配、日志封存和精确PID/FILETIME退出核验。Studio与Player混合预设原事件预检通过；907/263次原生采样均无覆盖缺口，280/1个已观察身份全部退出。40项定向检查通过，原57/64条驱动断言保持。

Studio压缩事件预检RSS峰值1599.789MiB超过1536MiB硬上限，该事实保留；预检不是60分钟资格，两个适配结果均为INCOMPLETE_EVIDENCE。后续优先补齐后来出现的Electron utility进程职责/有限生命周期、观察开销等价与Release适用性，再执行原规定长窗口；不要重复已通过的短预检或提前重跑整套长测。P90-02-C4及正式33/48没有提升。

见[R18执行与剩余项](R18-MEMORY-v3-INTEGRATION.md)及[接入记录](../../artifacts/engine-functional/memory-v3-adoption/r18-integrated-piy_srjn/record.json)。
