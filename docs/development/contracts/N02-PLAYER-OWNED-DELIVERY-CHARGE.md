# Player 独占输出的记账传递

`engine-player-owned-delivery-charge/1`，实现前冻结。

普通窗口 32 角色 / 4 部件在 Tick 38 过载；独立轨迹在 Tick 134 停止，增加 worker 分段观察的运行在 Tick 138 过载。原始记录分别位于 `artifacts/engine-functional/r15-controller-player-delivery/run-gs3c0X/window.process.json`、`artifacts/engine-product/N02/candidate-window-diagnostic.*`、`artifacts/engine-product/N02/candidate-window-cost/`。最后一组窗口队列已排空，worker Step 平均约 10.16 ms、Snapshot 约 5.34 ms；这些诊断不是性能资格，也不能单凭它们认定所有欠账来自记账。

当前 worker 完成输出后遍历计费，宿主 enqueue 又对同一独占完整 Tick 输出遍历计费。将首次准入的字节数随私有 channel 回执传递。宿主只借用读取不可变 frame，消费封装时才取得 delivery 和已验证字节数；禁止以公开 DTO 字段、可变对象缓存或指针身份作为可信计费证明。

保持单条 8 MiB、队列 32 MiB、输入限额、终结预留和年龄限制。宿主仍将输入归属计入预留并核对总量，未经封装的测试/其他路径仍执行原始计费。存档恢复会修改回执，继续重新计费；刷新与失败也保持原路径。公开协议不变化。

验收要求：真实 worker 的封装计费与原计费逐字节相同（含容量），原超限/提交归属/输入/队列断言保持；完整 Rust 回归；普通窗口原负载、150 Tick 和原截图/设备重建断言。失败继续保留，不能调高欠账、降低负载或以诊断运行代替普通验收。若消除重复遍历仍不能通过，继续定位剩余成本。
