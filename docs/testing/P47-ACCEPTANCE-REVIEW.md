# P47 条目证据审查

2026-09-15。机器基线条目验收 5/5；阶段整体与负责人验收仍未完成。

| 条目                                 | 状态   | 依据与边界                                                                                                                     |
| ------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| P47-01 版本化协议冻结                | 完成   | 源/实例独立 Schema 与 v1 哈希冻结；明确兼容和显式迁移规则，未知版本拒绝。                                                      |
| P47-02 坐标、插值、缩放、预算和诊断  | 完成   | 坐标/矩阵/插值约定、缩放边界、单项与总量预算及字段级诊断均有实现和针对性证据。                                                 |
| P47-03 有来源记录的合法/非法通用资产 | 完成   | 原创数学控制网格和独立节点轨道，有来源说明；六顶点四三角形经真实模型构建器构建；非法变体覆盖身份、时间、权重、矩阵和协议预算。 |
| P47-04 固定 tick 采样与重开          | 完成   | STEP/LINEAR/CUBICSPLINE、平移与四元数解析预期、绑定保持与弯折、181 个源重开采样和 255 个实例重开采样一致。                     |
| P47-05 共享命令/MCP/事务             | 完成 | 真实 MCP 发现/调用、多文件回滚及完整 Workbench 文件树/Inspector/IPC 已通过。                              |

P47-03 的源文件位于 `tests/fixtures/animation/`，来源见其中 README。
证据：`artifacts/p47-mesh-SBQCMF/report.json`、
`artifacts/p47-animation-5ccfhL/report.json`、`artifacts/p47-skinning-wwYVwz/report.json`。
P47-04 另见 `artifacts/p47-instance-HLY27A/report.json`；测试入口为
check-p47-animation.ts、check-p47-skinning.ts、check-p47-animation-instance.ts、
check-p47-animation-mesh.ts。

预算增量：`artifacts/p47-budgets-96qyUH/report.json`，记录硬件与运行环境。
覆盖未知通道/插值、九影响、关键帧/节点/骨骼数量、源字节、数值与频率边界。
修复暂停/零速在极大 tick 上不必要的整数溢出；实例回归与相关 lint 通过。

这两个完成项仅证明通用测试资产与无头确定性基线，不证明 GPU、Player、
时间轴或游戏播放可用。后续阶段及 R8 总目标保持未完成。

追加资源审查：`artifacts/p47-budgets-6WkKB5/report.json` 验证跨集合骨骼、
百万关键帧与百万顶点超限，在语义索引前拒绝；反向排列的 4096 节点链通过，
闭环变体拒绝。层级验证缓存已完成父链，同骨架绑定世界矩阵复用。
相关 lint/typecheck 通过；未将此检查等同于 GPU/群体动画性能验收。

P47-01：`node scripts/check-p47-animation-contract.ts` 通过，两份 Schema 的冻结哈希、describe 返回实例 Schema、未知版本与超长 ID 拒绝均验证。实例回归见 `artifacts/p47-instance-XWDA7k`。协议冻结不代表运行时集成完成。

P47-02：坐标和缩放依据 check-p47-skinning.ts 的非均匀负缩放、零缩放与绑定保持；插值依据 check-p47-animation.ts；预算见 `artifacts/p47-budgets-PXFdYR/report.json`。新增 check-p47-animation-diagnostics.ts 验证嵌套缺失字段、未知字段转义与实例/命令路径。冻结哈希检查通过，协议字段未变。诊断实现修复后相关 lint、typecheck 和真实 MCP 回归通过。

P47-05 增量：capabilities.list 已提供动画契约版本、发现入口、支持/不支持项与
写入流程；六个工具各自说明真实校验范围。真实 MCP 测试检查目录同时包含全部
共享命令与工具，且返回的能力元数据与实现一致。仍需实际 Studio 接入证据，
P47-05 暂不勾选。

Inspector 组件已接入 Workbench 文件检查区，并通过生产 preload + 共享 registry
的真实 Electron 隔离测试。详见 [Inspector 证据](P47-ANIMATION-INSPECTOR.md)。
完整 Workbench 端到端操作仍待验证，保留未完成状态。

P47-05 最终补验：`node scripts/check-p47-animation-workbench.ts` PASS，完整生产 main/preload/Workbench 调用真实 registry。证据 `artifacts/p47-full-GMyOUj/app/artifacts/p36-model-document-ui-GDApQb/animation-workbench.json`。基线条目已完成，P47 阶段状态保留 validation，GPU/原生 Player 跨端验收不计完成。
