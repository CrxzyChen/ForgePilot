# Player GPU 候选交付期限

`engine-player-gpu-candidate/1`，N02-02 实现前冻结。

当前普通 Player 使用 `native_controller_residency::Resident` 的双槽和单 pending 候选。`poll` 仅非阻塞查询设备/错误域/紧凑映射回执，没有年龄上限；Winit 仅在可见且有候选时每 2 ms 请求重绘。隐藏窗口且模拟暂停后没有候选到期唤醒，可能无限保留未消费 GPU 工作。

沿用 Studio GPU candidate 和既有交付通道的 5 秒期限：从实际提交时的单调时钟起算，达到期限即失效；新 Tick、重绘、resize 或轮询不能延长它。先查期限再消费完成，GPU 已完成但未消费也不能在过期后发布。该期限是宿主观察边界，不承诺 OS 实时抢占或驱动立即释放物理显存。

超时返回明确的 `NATIVE_CONTROLLER_PLAYER_RESIDENCY_TIMEOUT`，撤销 pending 映射和回执所有权，锁定失败，拒绝继续提交及读取当前派生绑定；不得把旧结果复活为成功。窗口走现有 fatal/cancel/retirement 流程，保留已提交模拟结果；不回滚或重放权威 Tick。

普通 Winit 等待期限包含 GPU 候选期限，即使隐藏/暂停也到期检查；可见状态原有 2 ms 非阻塞 GPU 完成轮询不变。会话/场景及设备替换仍使用独立所有权和已有完整身份校验，resize 不产生新的权威 Tick。不得增大 256 MiB GPU 资源预算、合并可靠提交或伪造 device-loss。

验证须包括实际设备与已安装 Player 解码/控制器资源：同一 32 actor / 4 part 中立夹具的正常发布、延迟消费超过 5 秒拒绝、失败后不复活，以及普通宿主隐藏/暂停的期限接线。受控时间测试覆盖精确边界；设备采样、真正设备丢失、资源代际和 N02-02 联合验收仍分别记证据，不能由单个截止时间测试代替。
