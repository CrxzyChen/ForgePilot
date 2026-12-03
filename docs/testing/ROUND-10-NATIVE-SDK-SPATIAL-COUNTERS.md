# 原生空间查询 SDK 入口计数

2026-09-29，冻结 `R10-NATIVE-SDK-SPATIAL-COUNTERS-v1.json`。
最初实现阶段为 Rust host-only；随后已接通传输、Studio/MCP 与公开计数
映射，当前边界和证据见[公开诊断](ROUND-10-NATIVE-SDK-SPATIAL-DIAGNOSTICS.md)。

新增 `native-sdk-spatial-counters/1`，字段 query_spatial_snapshot 与
overflowed。NativeExecution/ResidentComponents 提供 O(1) 只读快照。
实际 querySpatialSnapshot 绑定在 typed ABI 转换后、作用域和参数校验前
计数；包括非法参数、过期作用域及 getter 重入，不统计宿主直接索引查询。
每次只修改固定 Cell，不扫描对象、不分配映射；计数饱和于 2^53-1，独立
溢出标志不改变既有 native-sdk-access-counters/1 的形状或溢出语义。

计数归属 resident world，不进入权威检查点；回滚保留已发生工作，恢复
候选世界从零开始。脚本不能读取计数，也不能由诊断改写状态。
这是调用次数，不等同索引节点访问、候选命中数或 CPU 时间。

实测：首次 `cargo test --locked -p ai-game-script-host --lib` 为
279 passed、0 failed、6 ignored（既有外部夹具）。随后仅增加 3D 恢复和
mixed 计数断言，执行 `--lib spatial`：
`artifacts/r10-native-sdk-spatial-counters-v1/run-s22bdywt/result.json`，
27 passed、0 failed、0 ignored、258 filtered；完整日志 test.log。
同目录 verified-summary.json 独立检查四个关键计数用例实际执行、测试
总数和全部列出输入哈希。包括 2D 成功/拒绝/重入/过期/回滚，3D 恢复归零
与继续累积，mixed 失效调用和独立安全整数饱和。

初次 Rust 检查未重建 Release/生产 native-runtime；后续 Debug 重建与
session wire 验证见上述公开诊断记录，Release/安装交付仍未验证。
本次 Rust 变化使旧 CPU 审阅锁与此前生命周期证据不再能作为当前修订
资格；保留其历史结果，待完整计数链路稳定后再按影响范围复测。
P59-02/P59-04 与整体 R10 均未因此完成。
