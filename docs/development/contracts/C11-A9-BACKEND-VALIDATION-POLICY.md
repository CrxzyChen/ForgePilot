# C11-A9 补充：原生图形诊断与普通运行分开

2026-11-08，候选实施前冻结。父合同为 C11-A9-BACKEND-COMPARISON；普通四轮与两轮 OS 基线保留，不改写其失败或性能结论。

## 实测依据与边界

- 同一候选 EXE 的普通 DX12 Player/Studio 呈现间隔中位数为 66.113/65.700ms，Vulkan 为 16.678/16.658ms；同画质、配额、实际 GPU、Mailbox、Bgra8UnormSrgb 和帧延迟请求 1。
- 本轮有限 OS 跟踪中，DX12 p713 的 encoder-finish 27.3796ms 包含 26.3424ms 被调度运行；acquire 37.0745ms 主要是帧延迟对象上的阻塞。Vulkan acquire 36.8716ms 主要是必要的前次提交信号量等待。依据 `artifacts/resume-backend-ab-20261108/os-cpu-attribution-01.json` 及其完整源绑定。
- 已捕获的 SampledProfile/StackWalk 显示 DX12 命令结束区间存在实际 d3d12SDKLayers 执行。用精确 PID/TID、时间及映像归属核对；样本比例不换算成精确毫秒，不把采样关联当作性能因果。候选通过单变量普通回放检验因果。
- GPU 队列事件和 GPU query 是 elapsed 边界；没有绝对时钟校准、完整驻留/抢占证据时不声称 GPU active。shader 禁优化是另一假说，本步不修改 shader 参数、编译器或 DEBUG。

## 所有者、候选与保留项

- 图形平台 Graphics 统一拥有冷启动诊断策略，window/offscreen 共用；不进入游戏、IR、SDK、Tick、输入或每帧热路径。
- 新私有环境项 `AIGAME_BACKEND_VALIDATION` 只接受 `on`、`off`。缺省/`off` 关闭 `InstanceFlags::VALIDATION`；`on` 开启该位，恢复原生 API 重诊断。未知或非 UTF-8 值以 `RENDER_BACKEND_VALIDATION_INVALID` 明确拒绝初始化，不静默回退。只读取此专用环境项，不调用会读取其它图形选项的 `with_env`。
- 仅控制该一个位；保留 DEBUG、VALIDATION_INDIRECT_CALL、GPU_BASED_VALIDATION 和传入 descriptor 的其它所有位、backends、backend_options、memory_budget_thresholds、display handle。缺省继承的 GPU_BASED_VALIDATION 原为关闭，不以此策略私自增加或删除。
- 如果调用方显式预置 GPU_BASED_VALIDATION，`off`/缺省与该重诊断要求冲突，须以 `RENDER_BACKEND_VALIDATION_CONFLICT` 拒绝，不能偷偷清除另一位或声称已经关闭诊断；`on` 保持它不变。当前普通 descriptor 没有该冲突。
- wgpu-core 的资源/命令合法性、Naga 校验、安全 shader 的运行时边界检查、间接调用校验、引擎预算/版本/取消、device-lost 与 HRESULT/Result 失败传播继续执行。不得将 `VALIDATION_INDIRECT_CALL` 与原生 API 诊断混为同一开关。
- 减少的是 D3D12 debug layer、DXGI debug factory 等 HAL 诊断；原生验证消息、live-object 报告等在关闭时不再等价。必须保留 `on` 用于专门诊断和回收排查，不声称与全诊断完全相同。DEBUG 仍保留 Vulkan debug_utils、标签及既有 shader 调试策略。
- 同步、交换链帧延迟对象、submission fence、队列设置、图像/资源配额、画质和默认后端选择均不改。没有额外线程、游戏专用分支、自动重试或诊断绑核。
- 成功准入后可在既有 stderr 中仅记录一次结构化 `graphics-instance-policy/1` 冷启动回执，包含传给 Instance 的 backend mask、flags 和原生诊断位。它证明应用实际采用的 descriptor，不冒充驱动已安装/激活某验证层；不改 stdout 协议、公共 DTO 或每帧记录。非法值不产生成功回执。
- 候选仅支持 Windows 本轮实际验收范围，不由源码可编译推断其它设备/平台资格。正常值默认关闭是否采用取决于下面的实际验证；失败则还原此限定策略及其调用，不保留两条普通渲染路径。

## 验证与失败基线

- 使用新的源绑定构建；旧 C11-A9 源/EXE/PDB/四轮普通/两轮 OS 证据不可覆盖。单一新 EXE 的 DX12 `on/off` 对照隔离该一位，`on` 明确属于原生重诊断策略，不冒充新普通默认性能。
- 普通回放沿用 79.5 秒、4200 记录上限、原 12 项语义输入、暂停/恢复、跨区、3 存 1 读、51 条原断言。分别验证 off 的 Vulkan/DX12 Player/Studio，保留启动、完整首屏、加载、稳态及恢复长帧，不只选快帧。on/off 不与 OS 采集开销混用。
- 原 1000μs 辅助 CPU 时钟阈值不变；完整 presentation identity 对齐和各自时钟统计与失败时钟换算分别报告，不删异常或放宽门槛。
- 同 Tick240 权威和展示状态固定（只排除新 sessionId）。新 DX12 on 对旧 DX12、DX12 off 对 on、新 Vulkan off 对旧 Vulkan 均要求原有逐字节图像检查；任何差异完整保留并审查，不改容差来过关。
- 定向检查确保配置只改变 VALIDATION 位、严格拒绝未知/非 UTF-8，并保持现有后端、阻塞渲染不阻断输入/音频及失败退休检查。实际 GPU 负向检查必须证实 off 时非法 shader/资源仍由 wgpu-core/Naga 拒绝；不得把真实错误改成跳过或静默成功。
- 原生诊断本身的性能代价可通过受控候选验证；不得据此宣称 GPU 执行已完全归因、恢复长帧已消失、物理输入到光子合格或稳定 60Hz 完成。跟踪 payload/预留归零不等于总 VRAM 资格。

## 清退与回退

- 若采用，普通装配不再隐式继承 Rust 开发构建的原生 API 验证开销，由这一处冷策略明确决定。显式 `on` 是诊断配置，不复制 Renderer 或运行会话。
- `on` 仅恢复原生 API 诊断位，不恢复世界、求解器或外部 I/O；状态化设备不能原地切换，须正常退休后用新进程/设备应用。
- 当前默认后端 auto 保持原选择。shader 优化策略、默认后端优先级如需修改，另以实测冻结，不捆绑本步。
