# C04-A2 · 恢复时 UI Sprite 输出缓冲交接

2026-11-06，B23 实施前冻结。B22 诊断：场景替换提供242个场景项、0个Sprite，将包含137个UI槽位的池清空，释放274个缓冲；首呈现帧再建145行/290个缓冲，创建区域累计9.5833ms。随后首个完整帧新增10行。普通Player/Studio读档126.110/122.896ms；该计数是明确重复工作，不能把累计CPU API区域称为连续GPU/调度等待。

## 所有权与边界

Sprite输出缓冲归当前Renderer设备代的SceneResources/Instances所有，无资源引用、世界状态或公开句柄。原`replace_native_scene_resources(items)`继续表示完整绘制集合已知，立即裁减；原测试及断言保留。普通RenderOwner恢复改为`begin_native_scene_restore(scene_items)`：旧读取、材质任务、场景引用、UI raster和painter照常退休，只在同一SceneResources内暂留裸Sprite缓冲，将其置于不可绘制状态。两种入口共享场景资源清退实现，不复制一套编排。

Instances新增`detach_for_restore()`，清除准备就绪状态，不丢弃缓冲、不重置计账。`get()`必须拒绝未准备的槽位。现有`prepare()`仍先校验全部候选、纹理、有限值和容量，再更新数值与槽位、提交上传；仅成功后解除不可绘制状态。相同字节无需重复上传。完整集合的`retain_draws`维持立即裁减语义，不自行解除隔离；空集合prepare/完整替换立即释放。`clear`/退出保持幂等回收。

普通恢复继续清除旧frame/ui_items/context并退休旧UI owner。新世界/新UI仍由既有session/revision/generation/tick匹配的context与visual join准入；UI未交付不等于已确认空UI，未匹配context不得触发普通呈现。无UI项目完整context中的None是明确无UI。暂停不额外推进Tick，取消/失败沿既有owner终止流程回收，不尝试继续失败会话。新设备使用新SceneResources；不跨设备迁移缓冲。

暂留的80字节/行继续由原payload、reserve、replacement_budget计账，配额不变；不另加长期缓存/线程/协议或游戏分支。暂留期间不持有旧纹理或UI租约。整帧完整需求到达后，原prepare的裁减与预算路径继续生效，不能绕过失效、资源等待或失败处理。

## 验证与清退

新增实际GPU用例验证旧槽位不可get、同代复用/像素一致、精确计账、真实增长与收缩、明确空集合、迟到无效值与预算失败不写、不解除隔离、取消/关闭/设备重建回收。保留原完整集合立即裁减、池重排、上传批次和预算失败断言，显式执行其GPU用例，不把ignore计成功。复用真实RenderOwner暂停恢复/旧身份拒绝/输入隔离/失败关闭检查。

构建普通Player与测试程序，锁定源码/执行文件；固定镜头GPU图片对照；相同项目、画质和回放的普通Player/Studio跨区、存读档、暂停、输入及退出回收，诊断单列Sprite池/工作差分与细段。验证新普通路径清退旧的scene-only→完整集合裁减调用。比较读档整帧与输入，不把局部缓冲创建减少代替整帧资格。B22已有Player motion字段预期17/实际21、Runtime求解器观察计数等未选失败继续开放。C04-A2仍PARTIAL，稳定60Hz仍NOT_QUALIFIED，实际证据完成后更新唯一计划与checklist。
