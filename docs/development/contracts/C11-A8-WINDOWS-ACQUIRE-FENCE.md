# C11-A8：Windows 交换链获取等待

2026-11-08，实施前冻结。本步追查普通 Player／Studio 暂停恢复的约 53ms 长帧，不改变游戏、SDK、画质、资源预算或调度频率。

## 已有失败与定位

- 基线为 `artifacts/resume-acquire-20261108/BASELINE.json`：普通 EXE SHA256 `1ed68be41cadfb8a1f9fb0fb91f826a4a0d9d2b96a88b452d334601c2891ad9d`，匹配 PDB GUID `61a91db4-4622-4f3c-adf8-2c64127e1efa`、age 1。历史源码绑定及原回放断言继续有效；新候选不得借历史通过宣称性能资格。
- 上轮 OS 跟踪的 Player p2411／Studio p2460 在 acquire 中分别耗时 38.6608／39.4371ms，其中阻塞 38.5175／39.2978ms，实际 CPU running 约 0.14ms。不是这一段 CPU 计算耗尽，也不是 Ready 调度等待。
- 8 次长等待的同一模块 RVA `0x2c287d1`，减一后精确解析到 `NativeSwapchain::acquire` 的 `native.rs:506`／`ash::Device::wait_for_fences`。这是 Windows `vkAcquireNextImageKHR` 之后的 acquire fence，不能混称为较早的 submission 复用 fence。
- 先前 GPU 区间增长与队列包结束后线程唤醒相关；包生命周期不等于 GPU 活跃时间，100ms 频率采样不能证明逐帧降频因果。初次 DbgHelp 未解析、历史截断与生命周期范围不足均保留。

## 修改边界与所有者

- 图形平台继续持有 surface、device、queue、配置及失败恢复；wgpu-hal 持有 Vulkan swapchain、semaphore 和 fence。窗口、模拟、资源准备与游戏没有新增协作协议或特殊路径。
- 仅回移上游 [wgpu #10714](https://github.com/gfx-rs/wgpu/pull/10714)，merge `46176d45b1ed218e9c0d753dbf4c2ee708099edd`。当前锁定 30.0.1 尚未含此修复；使用工作区 `third-party/wgpu-hal` 和标准 Cargo patch，保留原版本和依赖，仅修改 Windows acquire fence 创建条件为 `Fifo | FifoRelaxed`。
- Mailbox／Immediate 不再附带这项 FIFO 节拍等待；实际图像获取、acquire semaphore、前次 submission fence、wait/reset/destroy 的所有权及错误处理不变。不得用删除全部 fence、增加帧排队、降低画质、GPU 保活、绑核或电源修改替代修复。
- 普通 surface 仍优先其实际支持的 Mailbox，否则保留 FIFO；最大帧延迟仍为 1。只在现有显式 native-host 观察文件中、adapter 旁记录实际 surface 配置，不添加每帧日志或公共 SDK 能力。原资源观察 DTO 的严格字段集合保持；候选 01 曾向该 DTO 添加字段，被跨端协议审查否决，未运行，不放宽原校验。
- vendor 保存原 archive 校验和、全部原文件哈希、许可证、补丁及上游来源。将来升级至已包含修复的正式版本时清退本地覆盖；不修改全局 Cargo 缓存。

## 版本、预算、生命周期与验收

- 所有运行会话、视觉源版本、预算准入、取消、资源回收及 GPU 验证保持。图像过期、遮挡、timeout、surface lost、device lost 和退休仍沿原处理路径；FIFO 等待仍保留。离屏渲染没有 swapchain，不应因本修复改变像素。
- 构建必须证明实际编译了本地 wgpu-hal；完整源码绑定包含 vendor 全文件，基线 EXE/PDB 在重建前保存。候选仅允许逐文件声明的差异，测试程序不代表普通程序性能。
- 用同夹具、同 1280×720 高画质、同资源配额、同自动回放和暂停恢复时点验证普通 Player／Studio；原业务断言及 12 个语义输入、跨区、存读档、音频、退休检查完整保留。完整执行 79.5 秒且记录不截断。
- 测量帧间隔、acquire、CPU 准备、GPU 区间和输入到权威应用；显式输入回放不是物理端到端输入显示延迟。检查去掉 CPU 等待后是否转移为排队或 GPU 长尾，不能只据 acquire 降低宣布优化成功。
- 同镜头实际 GPU 输出比较保护画质；定向中立窗口生命周期验证覆盖隐藏恢复、resize 和退出。不得将本机 Mailbox 通过扩展成所有设备／FIFO 的实测覆盖。
- 本项实际通过后才能更新开发计划与 checklist。稳定 60Hz、GPU 满载或唯一硬件瓶颈，均须各自测量支持，不由本补丁或上游已合并自动成立。
