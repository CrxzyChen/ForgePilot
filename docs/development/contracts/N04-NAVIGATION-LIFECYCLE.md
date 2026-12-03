# N04-02 导航请求生命周期验收合同

身份：`engine-navigation-lifecycle/1`。冻结于 2026-10-17，冻结时尚未验收。
唯一计划为 `engine-product-development/1`。复用历史测试的具体断言，
不恢复旧计划；原先全 64 个代理穿越碰撞场景均到达的失败仍未验收。

- 普通项目显式选择 `native-scene-navigation/1`，使用安装的 `game-sdk/2`；
  依赖已选择的 3D 物理、绑定变换写权限和支持的 kinematic capsule。
  guest 仅调用 navigate/cancel/read 和受授权的 obstacle API，不获取求解器句柄或路径数组。
- 每代理每 Tick 一个意图，总计最多 128；回调读取上次已提交状态。
  destinationVersion 标识新目的地，meshRevision 标识已提交障碍更新。
  取消、重定向和重建使旧 token 失效，旧结果不得覆盖新请求。
  不将 read 次数、展示帧率或暂停墙钟时间当作搜索/跟随步数。
- 跟随通过实际物理角色移动。维持 256 刚体、32 角色、64 导航代理的中立规模；
  验证相邻 A 到 B、取消/重定向、两端同一状态和完整求解器存档继续运行。
- outside/unreachable 是可读取的终态，following=Stopped，error=null，世界可继续。
  Ready 路径不保证能穿越动态碰撞物；连续 180 个没有至少 .001 单位改善的权威移动步
  终止该任务，failed/Stopped/NAV_FOLLOW_BLOCKED，不伪造到达、不穿透墙体、不终止全会话。
  新目的地或有效障碍修改可重新规划；没有 crowd avoidance 或动态物体自动注册。
- 障碍写权限显式安装；每 Tick 最多 16 次修改且最多保留 16 个障碍，
  expectedRevision 必须匹配，不允许重复 ID、源边界外或无效盒体。
  验证在回调中完成但重建延迟至 guest 成功；变化重用有界基础网格，
  不重新 rasterize 全部源。导航障碍不会自动创建物理碰撞体。
- 可捕获的准入错误不应污染已提交网格或合法后续请求；验证 guest 捕获后继续并重试。
  未捕获 guest 错误回滚 Tick、丢弃意图并隔离会话；引擎阶段失败也不可继续。
  不把所有错误描述为可自动重试。
- 只有完整求解器与脚本/世界/导航状态一起保存才证明连续恢复；改动导航来源使旧档拒绝，
  拒绝不得改变活世界。当前 source-matched Rust 用例验证 token、预算、旧结果和伪造存档边界。
- 使用当前 debug 二进制做行为验收，原有预算和失败保持。
  Release 性能、设备输入/显示、未测容量与旧全代理无阻塞到达资格仍不在本次声明中。
