# 原生空间 SDK 计数传输与公开诊断

2026-09-29。P59-02/P59-04 增量；不构成整项验收。

## 实现边界

在既有 Rust 入口计数上增加独立 `observe_sdk_spatial` 选项，默认关闭。
Open、restore、physics restore、scene replacement 保留选项；未选择时省略
`sdk_spatial_work`，不改变组件计数 DTO。直接会话和 Worker 严格校验版本、
字段、安全整数与溢出一致性，完整和摘要回执均携带选中的计数。

Studio owner 选择该观察器，只保存最新固定大小样本。
`runtime.read_trace.sdkSpatial` 使用 `native-sdk-spatial-diagnostics/1`，
标识 session、revision、sequence、sampledTick、failedTick。
无会话为 NO_SESSION，新世界尚无匹配回执为 NOT_SAMPLED，不伪造零测量。
人工与真实 stdio MCP 的完整/摘要查询一致；状态查询不增加原生通信，
返回值与宿主样本隔离。投影前拒绝损坏诊断。

能力合同 v3 将 `ctx.querySpatialSnapshot` 的计数地址映射到
`runtime.read_trace.sdkSpatial.sample.counters.query_spatial_snapshot`。
AVAILABLE 仅指 Studio owner 入口计数可用；需实际 OBSERVED 样本。
计数包含拒绝调用，不是候选数、索引节点访问量或 CPU 时间。
性能保持 NOT_EVALUATED，实际安装测试引用未交付，注册声明仍 INCOMPLETE。

## 当前验证

| 检查 | 结果与证据目录（artifacts/ 下） |
| --- | --- |
| 原生传输 | `r10-native-sdk-spatial-wire-v1/run-l2nMOi`：26 项；24 个 direct/Worker × 开关 × 成功/失败 × 三轮组合，包含 8 个摘要、8 个双观察器案例；另有真实协议重试及损坏回执拒绝。1089 输入哈希核对通过。 |
| Studio/MCP | `r10-live-runtime-bridge-v1/run-uNX1BQ`：17 场景；普通/失败/新世界分别计 4/2/2 次，三个不同会话；发现地址解析到真实样本。1092 输入哈希通过。 |
| 部分能力合同 | `r10-native-partial-capability-contracts-VZ46uY`：core/2d/3d/ui 四类人工与 MCP 一致；缺计数拒绝和未评估资格保留。1083 输入哈希通过。 |
| 隔离 bundle 发现 | `r10-bundled-component-discovery-z05T69`：selected/unselected/invalid/legacy 四类通过，1089 源输入及 136 个构建输入哈希通过。不是已安装 Studio/Player 验收。 |

各目录保留 `result.json` 和独立核对的 `verified-summary.json`。
类型检查及涉及文件 lint 通过。此前同一 Rust/session 实现的组件传输回归
`r10-native-sdk-access-wire-v1/run-J4Wr3M` 为 27 项通过，Rust native_session
定向测试 14 passed、0 failed、0 ignored；新增链路未改变原有组件 DTO。

失败记录不覆盖：`run-26B8nL` 使用直接会话不存在的 advanceSummary；改为
advanceForHost 后验证摘要。桥接 `run-UQJa9V` 的 /2 夹具迁到 /6 未声明
builtin_components/prefabs，正确被编译器拒绝；补齐空目录后通过，未放宽验证。

## 剩余工作

后续 Release 原生二进制已重建，[自动/物理恢复矩阵](ROUND-10-NATIVE-SDK-SPATIAL-RESTORE.md)
的 Debug/Release 共 18 例通过；已安装 Studio/Player 尚未交付。
当前新增默认观察器使旧 CPU 方法锁与生命周期结果继续只能作为历史证据。
[生命周期 v9](ROUND-10-NATIVE-LIFECYCLE-v9.md)已完成三轮各 100 次并独立复核，
仅该宿主/世界/观察器生命周期范围通过；CPU 和安装交付仍未取得资格。
R10 仍为 1/15，不修改验收预算或以计数可用替代性能、完整操作和独立交付资格。
