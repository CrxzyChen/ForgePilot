# N11-02：平台提取施工合同

状态：DONE（迁移范围验收）。证据：`artifacts/engine-product/N11/platform-acceptance-01/acceptance.json`，结果为 `PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES`。N11-01 的原基线仍见 `artifacts/engine-product/N11/baseline-20261111/acceptance.json`。范围为 M16/M17/M19/M20；音频设备实现仍由 N11-07 接管。施工时合同和计划副本保存在本次证据的 `changed-sources.zip`；本文增加验收记录，不覆盖原失败。

## 实际拆分

1. `platform/api` 定义标准设备事件、窗口请求、图形 surface 请求/设备阶段、文件操作与错误、完成唤醒；不接受 Scene、World、Tick、存档槽、渲染材质或玩法输入动作。首次引入即由实际 Driver 和普通消费者使用，不创建占位库。
2. `platform/drivers` 接管原 `player/platform/{window,graphics,files}` 的实际 OS/winit/wgpu 实现；`platform-wait` 保留包身份，移动到 `platform/drivers/wait`。同一实现只能有一个有效位置，旧文件和旧 mod 声明删除。
3. 窗口 Driver 将 winit 事件转换为标准事件。host 保留应用关闭、诊断控制和 Interaction 路由；不再解析 PhysicalKey、ElementState、原生滚轮单位。保留已知键映射、未知键诊断、重复键、失焦释放、UI 消费后的释放、DPI 转换及 resize 合并。
4. 图形 Driver 只拥有 instance/device/queue/surface/窗口连接、健康状态和代际。当前 HDR/CUBE_ARRAY 格式能力要求、pass profile 的准入、动画诊断和 resource_scope 由渲染调用端提供。初始化需求与测量采用类型化回调，在当前 owner 直接调用，不引入进程、队列、逐帧 JSON 或逐 GPU 调用的抽象 RHI。
5. 文件 Driver 提供通用限长读取、目的路径验证、锁、写入/sync/rename/cleanup 和回收。调用领域保留存档错误码映射、信封/哈希、路径授权、4MiB 合并预算与槽位语义。原部分写入、sync、rename、cleanup、reclaim 故障注入经中立测试/观测端口保留，禁止 Driver 反向引用 Player tests 或 native_save_profile。

实际包为 `ai-game-platform-api` 与 `ai-game-platform-drivers`；wait 保持 `ai-game-platform-wait` 包名。当前图形/窗口是私有原生互操作入口，文件端口采用静态分派；不把这些内部 Rust 类型当作 Game SDK。音频此阶段只抽取实际共用的 `EndpointInfo`，完整设备流及混音方向在 N11-07 验收。存档诊断程序 `player-save-probe` 复用同一 storage 适配器与文件模块，不保留旧平台文件路径。

清退路径已纳入门禁：`player/src/platform/{files,graphics,window,wake}.rs` 与 `crates/platform-wait/` 不能重新出现。九个原 graphics 测试迁到 Driver；wait 三个源文件保持逐字节一致。新增三个窗口映射测试覆盖释放/重复/未知键、滚轮单位/DPI、零尺寸/关闭/设备移除。

图形仍采用私有 wgpu 互操作，不向 runtime/SDK 暴露后端对象。Player 此阶段是实际装配点；N11-05 提取 RenderingServer 时，其依赖须满足 platform/api 方向，不得将临时装配依赖转为 Server 对 Driver 的永久依赖。

| 当前实际持有者 | 拥有的状态 | 调用/退休责任 |
| --- | --- | --- |
| Host / OS 事件循环适配器 | 应用生命周期、窗口句柄引用、输入/UI/会话路由 | 通过 Window Driver 创建和转换事件；窗口关闭仍由应用决策，不把玩法动作表交给 Driver |
| Graphics Driver 的 `Graphics` / `Health` | instance/device/queue/surface、窗口连接引用、健康位和设备代际 | 设备失效立即阻止使用；领域调用端提供能力需求、恢复/提交策略，不在 Driver 内解释 Scene |
| Storage owner + Files Driver | Storage 持槽位/发布事务和错误语义；Driver 持实际打开的文件/锁/临时替换操作 | 原调用者持锁跨越发布/依赖读取/回收；通用 I/O 失败经 storage 适配器映射 |
| 现有执行 owner + Wait Driver | 执行 owner 持调度/关闭状态；Wait Driver 持 OS 通知句柄与有界通道 | 保留原 FIFO/deadline/退休行为，Wake 是跨所有者完成通知；无新增线程 |

窗口的 `Arc<Window>` 引用共享不建立第二份窗口权威状态。当前仍由产品 Host 实现 winit 事件循环接口；N11-11 再拆产品装配和应用控制，不能将此阶段描述为 Host 已无原生类型。

## 不变行为与成本

- 保留 wgpu-hal 的 FIFO pacing fence 修补、已有 queue 提交和真实完成同步。保留窗口 Mailbox 能力选择及 FIFO 回退、最大窗口帧延迟 1、offscreen 默认 2、原生验证策略和错误拒绝。
- 保留旧设备代结果拒绝、健康状态即刻失效、surface recreate 的窗口 owner 处理；CPU 内容版本不随 GPU generation 自动失效。资源解析、裁剪/LOD、管线、GPU 实例策略仍属于后续 Server 施工。
- 文件锁仍覆盖槽位发布、依赖读取和回收；已成功发布的根不能因回收失败被报告为已回滚。写入失败和临时文件清理失败都要保留。
- wait 的容量、FIFO、终止/断开、绝对 deadline 与丢失唤醒处理不变。移动路径不顺带修改线程拓扑或重试语义。

## 验证与清退

依赖注册须包括新 Cargo 包、manifest 路径、第三方依赖与 cfg；实际 guard 仍检查旧模块债务。将旧通配导入明确化时逐项记录等价依赖，不借重新生成基线增长耦合。

原断言至少覆盖图形选择/validation 位、真实 GPU 非法资源拒绝、设备恢复旧代拒绝、存档替换故障/坏档、wait FIFO/超时/并发唤醒/退休、输入焦点与 UI 释放。移动后保留测试身份的后缀和断言，记录目标位置；新端口增加原生到标准事件的边界检查。设备不可用、原 ignored 和原失败单列，不强行转为 PASS。

使用 N11-01 的同内容、同画质、同回放与记录上限重新构建并运行普通 Player/Studio，各端保留 51 项业务断言及实际生命周期。另验证无头 runtime 不新增窗口/GPU 依赖。成本按同方法列出完整分布和长尾；不足以归因的变化不报提升。只有新端口实接普通链路、适用回归通过、旧文件/调用已删除，才登记 N11-02 的对应验收。

## 本次验收记录

- 两端普通入口各 51 项业务检查通过；同一 release 构建、1280×720 / 96 DPI / 原画质、Vulkan、同一 79.5 秒回放。运行前后源码未变，进程退休完成；两端跟踪的 GPU payload 均从 583648264 bytes 释放到 0，不把该计数称为总 VRAM。
- 七个实际包的测试共 1353 passed / 3 failed / 218 ignored；API 包本身为零测试，其实际消费者由 Driver、Player 等覆盖，不以零测试证明实现。原 Player 1066 个测试身份全部对照，九个图形测试移入 Driver；存档诊断程序额外 20 项通过。Runtime/World/Interaction 的适用运行和无头隔离通过，原 Runtime 两项与 Player 一项失败未改断言。
- 显式设备测试通过：DX12 核心/Naga 错误拒绝、真实设备四代重建/像素一致/旧代结果拒绝、关闭时清退待建任务，以及新增 CPU 内容版本保留专项。专项在磁盘源被修改时证明：冷加载拒绝旧哈希，恢复设备仍复用已验证内容，CPU 读取/解析维持 1/1、mesh 读取/解码维持 4/4，GPU 重新上传 4 项，显式释放归零。
- 两个原 ignored 动画专项在新代码上失败，也在保存的迁移前测试程序上复现同一失败：场景 generation 统计 1 vs 2，以及暖帧上传事件断言。前者在原测试的设备恢复段之前失败；新专项不替代或删除这些断言。原失败与双源复现见 `platform-device-01/02`、`platform-device-supplement-01/02`。
- 实际 21 包依赖注册、18 个越界反例通过；四个旧平台文件和旧 wait 目录已清退。旧 R10 源码门禁仍因缺少 `studio/workspace/changesets/process-profile.ts` 失败（3/4）；新分层门禁不冒充该全局门禁通过。平台目录中仍有 58 处冻结模块债务，Rendering/Audio 等后续迁移继续清退。

同方法成本对比见 `platform-acceptance-01/ordinary-comparison.json`；下表全部为 ms，左为冻结基线，右为候选。呈现间隔使用排除已确认主动暂停后的完整活动样本；输入为语义接受到权威应用，每端仅 12 次，并非物理输入到像素。

| 指标 | Player 基线 → 候选 | Studio 基线 → 候选 |
| --- | --- | --- |
| 活动呈现间隔 P50 | 3.156 → 2.523 | 3.262 → 2.714 |
| 活动呈现间隔 P95 | 6.310 → 5.351 | 6.255 → 5.592 |
| 活动呈现间隔 P99 | 7.513 → 6.553 | 7.345 → 6.789 |
| 活动呈现间隔最大值 | 31.427 → 20.856 | 21.424 → 23.592 |
| 语义输入 P50 | 11.778 → 13.862 | 16.235 → 17.484 |
| 语义输入 P95 / P99 / 最大值 | 25.978 → 33.573 | 30.739 → 32.712 |
| load 决策到首次恢复呈现 | 147.789 → 132.777 | 134.337 → 129.211 |

帧间隔分位下降，但输入尾延迟和 Studio 最大帧间隔上升，不能隐藏这些变化。每端单轮不足以归因于分层或宣称性能提升；输入尾部、稳定 60Hz/240FPS、长时和设备矩阵资格仍未通过，保留在 N08-09/N11-12。此次只验收平台迁移和适用行为，不扩大为完整引擎回归、物理设备故障、192 DPI 或听音验收。
