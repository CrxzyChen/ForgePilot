# C04-A2 · 恢复首帧准备与资源复用

2026-11-06，实施前冻结。基线为 B18：同源普通 Player 读档 130.474/127.881ms、Studio 126.042ms，恢复首帧 render execution 27.0582ms；版本化上下文投递仅 0.0202ms。原始诊断、失败与未覆盖项目保留，不把此前准入/metadata 优化再次算作本轮收益。

## 所有权与边界

Runtime 继续拥有权威世界。Player 只持版本化独立输出；RenderOwner 管理设备资源、绘制需求及 UI painter，资源服务持有有界的不可变已验证资源与独立任务结果。恢复必须先完成旧场景与 UI 租约退休，再消费匹配 session/generation/sequence 的新视觉状态。仅新状态、内容版本和设备代际证明有效的不可变资源可复用；旧 pending、错误与动态输出不能污染新会话。

## 先测量，再实施

沿用默认关闭的 restore 时间线及原 131,072 行上限。在既有低频恢复/context/visual/present 点之外选取实际每帧大区间：frame/install-ui/apply-context/device-poll/demand/items/controller、resources-upload/late-publication、prepare-command/acquire/encode/encoder-finish/submit/present。仅补 configure-scene 与 after-submit 两处未包围工作；后者包含 present，不能重复相加。继续禁止逐资源 static-upload.advance、聚合 count/sums、ResourceRead 与 dependencyWait 填满记录。

先构建无行为变化的诊断基线并保留其程序/源，再做一次同负载 80 秒普通 Player 回放。按唯一恢复区间与 presentation/observation 身份连接阶段和 GPU 样本，保留延期与失败尝试。墙钟、线程周期、粗粒度 CPU 计时和 GPU 颜色通道范围分别报告，不相减推断锁、I/O 或调度等待。若记录遗漏则不能归因。

候选方向为减少实际证明重复的需求解析或不可变资源准备；不预定哪一项有收益。不得改变画质/配额、加线程、游戏专用分支或未经证明的缓存；每项复用定义键、容量、版本、失效、失败和退休，清退被替代重复工作。无显著成本的结构猜测不作为优化依据。

## 验证范围

只运行实际改动的资源/绘制需求、版本/预算/错误、恢复与回收检查，并验证固定高画质 GPU 一致及普通 Studio/Player 的跨区、存读档、回放输入与退出。未改 Runtime/World 仅引用 B18 来源绑定记录，不重复跑整套。普通前态采用刚封存且同源的 B18 候选 Player/重复 Player/Studio 证据；新诊断与候选使用同一计时选择。需要增加复测时说明实际波动或失败原因。

完整帧间隔与局部准备耗时分别报告。B18 completeFrame 起点不同的比较不能直接沿用为收益；读档 I/O 内部输入仍须单独验证，不能从 asyncSave pending 累计计数推导覆盖。C04-A2 保持未完成，稳定 60Hz、设备与物理输入到光子未通过不得伪报。

## 实测后的聚焦（行为修改前）

第一轮 80 秒宏区间完整保留于 macro-baseline：恢复首帧 27.1306ms，其中 resources-upload 17.8123ms、prepare-command 3.1344ms、encoder-finish 1.931ms、device-poll 1.2976ms；demand.items 仅 0.6328ms。优先拆资源阶段，不先做低收益解析缓存。渲染记录 95,296 行、遗漏 0。

第二轮仍不改行为：增加已有 retain/protect/loads/dynamic-animation/instances 及 sprites/materials/meshes 八个区间；移除第一轮已测到每次不足 0.003ms 的 install-ui/controller/late-publication 宏段，保留其原始证据。原容量不变，预计渲染约 116,000 行，仍以实际遗漏数判定有效性。新诊断与优化候选使用相同选择，嵌套实例子项不得再次相加到总段。

## 候选实施边界（资源细分后冻结）

第二轮完整恢复首帧27.0775ms，资源阶段16.9984ms，其中Sprite实例10.5658ms（28,364,853线程周期）、纹理/网格加载5.0773ms、mesh实例0.8411ms、动画0.077ms。随后五帧Sprite降至0.8338/0.0515/0.0295/0.0324/0.0312ms。CPU时间返回0是系统计时粒度，不是零计算；驱动调用仍包含在这些wall/周期范围内，没有OS跟踪不能细分抢占或锁等待。本轮未采集逐帧Sprite分配次数，不能用静态mesh计数替代。

仅实施实例上传批处理：将mesh已有Updates真实迁出为通用instance_upload_batch模块，删除原实现；Sprite先完成全部纹理、UV、finite、数量与预算检查，再创建未映射的最终缓冲并集中上传。保留每行独立64字节instance与16字节affine、精确驻留字节、即时缩容/场景退休、版本检查及热帧只上传变更数据。零更新不提交，单更新沿用write_buffer，多更新使用一个映射staging、一个encoder和一次队列提交；不加线程或等待，不保留旧UI语义、纹理或租约。

帧内临时字节由原65536项上限约束，Sprite最多5MiB，提交后不保留；不扩大驻留配额，不把共享缓冲尾部伪报成已回收。新增实际批次计数，旧目标缓冲创建/释放与逻辑上传计数不改含义。既有断言保留；新增实际GPU回读覆盖冷64个Sprite的128个最终缓冲/5120字节/1批、热零工作、单更新直写、多更新1批、晚到非法值与预算拒绝前无写、退休归零。固定GPU图片及双端同轨迹验证后才判断收益；该候选仍有逐行最终缓冲创建，不能预先宣称消除10.57ms或稳定60Hz。

## 热更新回退修订（候选一实测后冻结）

候选一完整保留于candidate-all-updates-attempt，14项定向通过、GPU一致、双端回放及回收通过；冷Sprite10.5658→9.9006ms，恢复首帧27.0775→25.9967ms，但恢复后热帧P95/P99由0.0487/0.0664升至0.1196/0.1431ms。普通Player129.717ms、Studio125.164ms仍未证明整体读档实质改善。不得隐去这一回退，也不能把未细分的Sprite9.9ms全归于buffer创建。

据此只调整Sprite上传选择：全候选验证与预算准入后，按是否需要新建最终缓冲决定策略。有新增缓冲时，把新缓冲和本帧旧缓冲的变化合成一个有界批次；纯热帧（含缩容后幸存实例）直接使用原有逐变更字段queue.write_buffer，不增加暂存、独立encoder或submit。未变字段仍零写入，mesh策略和共享批处理算法不变。删除候选一对纯热多字段更新也强制独立提交的路径。

仅修订本轮新增GPU用例的热批次数预期，候选一测试全文/通过记录已归档；原有11项断言全文不变。新增63→64实例且旧实例变色的混合帧检查，证明新增2目标缓冲、3字段写入/144字节、仅1批及实际像素；继续覆盖冷、热、预算拒绝、非法输入、精确缩容与退出。重新构建、执行相关检查、同模式诊断与普通双端回放是因实测回退，不重跑未改World/Runtime或旧普通基线。
