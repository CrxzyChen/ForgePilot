# P59-01 基线验收逐项核对

2026-09-25。本记录核对基线交付，不是性能资格或 R10 结项。基线交付 PASSED，性能资格 NOT_RUN。静态世界三轮原始证据为 artifacts/r10-script-duration-XymJbA；各类原始证据的归档哈希索引为 artifacts/r10-baseline-acceptance-20260925/evidence.json。

权威要求为 ROUND-10-ACCEPTANCE-CRITERIA.md 的 P59-01 行及其前置规则。它明确允许缺失能力冻结输入和预期后记录 NOT_IMPLEMENTED，并要求至少已有组件读取、调度链路有原始基线；不要求 P59-03、P60-02 或 P63 提前通过。

| 要求 | 当前可核验证据 | 判定边界 |
| --- | --- | --- |
| 五类固定中立输入及预期 | R10-REFERENCE-PROFILE-v1.json 的五个 fixtures；neutral-script-fixtures.mjs、neutral-animation-glb.ts 及资源操作序列 | 完整慢系统 press/release/pause/cancel 输入轨迹已冻结但执行器 NOT_IMPLEMENTED，不能冒充运行通过 |
| 已有组件读取的原始失败 | r10-script-baseline-t1GXGj 与 r10-script-duration-32okMH | 三新进程、1/8 Tick 批次、观察开关等价；长窗口三轮 P95 79.1～81.2ms，4ms 预算 FAIL |
| 已有调度链路的原始失败 | r10-player-baseline-lbZMs1 与 r10-scheduling-probe-K0L4AG | 实际同步 step 与 Winit 分发原始记录；三轮分发 789～836ms。不是 OS 键鼠或取消回执 |
| 静态世界与冷/热分开 | 脚本固定批次结果包含初始化耗时；长采样按 warmup/sample 分段；Player frozen/live 对照 | 进程初始化不是首次交互帧；早期 Player 截图实际为1920×1080，不能当作档案1280×720性能资格 |
| 多材质角色、资源变更可重放 | r10-animation-fixture-FGuMvc 与 r10-resource-baseline-M9rxpS | 1/4/8 材质同几何、双实例；三轮18个资源边界案例。驻留缓存、设备重建、回收仍待实现验收 |
| 硬件、负载、预算、采样及噪声 | 参考档案及 lock；硬件采集；Player 实际 Iris Xe/Vulkan 日志；三轮组件中位数跨度 1.634% | 数值预算无 null。交流电、后台负载与完整 GPU/输入噪声资格未验证，不以此证明性能达标 |
| 定位到系统、对象和资源 | 中立脚本含固定系统及组件 ID、完整输入/结果；资源失败日志及内容哈希；角色快照含独立实例 ID | 调度延迟归因到同步模拟调用处，不推断某个游戏脚本或 GPU 是原因 |
| 冻结与复现 | 档案 lock，原始证据各自哈希与复现文档；本次归档索引 | 历史执行器身份与当前源码分别记录，不能把归档时哈希冒充执行时证明 |

P59-01 的完成只允许解除 ED-02/04 的基线依赖。真实输入接受/应用/呈现、取消关闭和有界队列属于 P59-03；常驻失效和100轮回收属于 P60-02；完整 GPU、帧、30分钟及独立交付属于 P63。以上未通过项保留，不删除、不放宽，也不计入后续完成分子。
