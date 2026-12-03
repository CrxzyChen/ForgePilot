# N11-07 Audio Server

## 实现前冻结

以 `artifacts/engine-product/N11/audio-before-01/source.zip` 为实际工作树基线，原 release 与 N11-06 最终绑定一致。World Systems 的权威时钟/组件/检查点、可靠提交顺序、5 秒期限、设备关闭失败的所有权保留、同内容去重、64 MiB 单 PCM / 256 MiB 共享租约预算、原错误与所有断言保持。

| 所有者 | 状态与职责 | 不承担 |
| --- | --- | --- |
| Runtime AudioSystem | 权威播放意图、Tick 时钟、组件绑定和检查点 | 解码、PCM、混音、OS 设备 |
| Presentation / Audio Host | 已提交投影、可靠版本交付、原邮箱/线程/期限监督、进程协议及生命周期装配 | 重复播放/混音/缓存算法 |
| Audio Server | 播放状态/游标、空间增益、声部与有界混音、一次性播放尝试、PCM 解码/内容租约、设备代际恢复和退休规则 | World/Runtime/Host/Rendering 实现依赖 |
| Resources | 共享 CPU 作业、资源目录基础校验/内容 hash、解码观测上下文 | 音频播放策略与设备流 |
| Platform API / Drivers | 中立 PCM 流和格式、设备枚举/激活/实际关闭、原 CPAL/WASAPI 实现 | 声部 ID、总线、游戏提交、解码 |

私有 Rodio/Symphonia 算法适配在明确 backend 内；公共端口不暴露 Source/Sink/CPAL 类型。设备诊断需通过不暴露后端对象的能力调用。生产普通路径继续使用原所有者线程，不增加逐 Tick JSON/全世界副本或额外调度线程。

原 Rodio mixer 在回调中扩展 pending/current Vec；本步须检查新设备边界的回调分配，将混音容器扩容移到所有者发布源之前、按已接纳源数预分配，并用旧算法的 PCM 序列作对照，不能直接把改名视为满足回调约束。保留原版本的混音顺序、声部启停、采样率转换和增益时机。

## 顺序与验收

1. 冻结源码、实际 Cargo/原测试和失败基线；保留现有物理设备检查输出。
2. 提取 Resources 公共验证/观测、Audio 状态/解码/租约和真实播放 owner；投影与可靠交付装配留在上层，清退旧源码。
3. 拆分中立 Platform 流、私有 CPU 算法和原设备适配；验证同一输入 PCM、恢复/取消/关闭及有界回调，清退 Player 平台音频文件。
4. 保留每条原断言和测试身份/结果；运行最终源码下的普通 Player / Studio 各 51 项、实际设备与原架构门禁。
5. 按实际证据更新唯一计划、架构文档与看板。人工听音、第二实体设备、原设备矩阵、N08-09 性能与 C11-A1 交付不由本步推断。

## 原失败与范围

Player 原 selected motion 仍为 21/17；完整 Rust 另外保留 execution observation、restore definition 和缺少 static-resource 输出环境三项失败。guard/composition/world 保留 N11-06 最终阻塞；测试 ignored 不自动算通过。普通 N11-06 Player 的 45.328 ms 长尾也保留在成本对照中。

## 实际拆分与热路径

已迁移位置、删除路径和保留职责见 `artifacts/engine-product/N11/audio-migration-map-01.json`。实际 CPU owner 是 `AudioServer<D,C>`，其上下文 C 由装配注入；无需 Audio → Rendering 依赖即可保留原 decode/timeline/texture 作业观测。音频生产依赖不含 Platform Drivers，只有测试使用精确 NativeFiles dev 边。

混音保持原插入顺序、声道起始对齐、浮点求和和 Rodio UniformSourceIterator；旧版 Sink 保持 pause/volume/append/play 及 5 ms 控制机制。所有者根据尚存/待接纳的源数准备 current/scratch 容器，回调仅移交已有存储和消费样本，避免旧 MixerSource 的回调 Vec 增长。没有增加新的声音拒绝预算或静默丢弃；原 128 声部、可靠账本 256/5 秒、邮箱与 PCM 预算不变。Rodio 原跨度/声道转换仍有有界小缓冲，Platform 原 OutputStream 仅混入一条中立持续流，不宣称第三方回调绝对零分配。

辅助 `window-gpu-profile-probe` 的非 test 构建仍指向 N11-05 已退休文件；源码冻结已存在此问题。本次额外 all-targets check 记录该原有辅助入口错误，普通主入口编译及原 all-targets test 各自单独验证，未扩大音频重构去修改该辅助 GPU 工具。

## 最终验收

N11-07 已完成限定迁移验收。Audio Server 实际持播放/混音/PCM 与设备代际策略，World Systems、Host 可靠交付、Resources 通用作业和 Platform 原生流分别所有；19 个旧文件删除，无空壳转发。26 个实际包、62 个分层反例通过，Player 平台冻结模块债务归零。

14,409 条原 Rust 断言全部保留，1,092 个受影响测试逐项映射完成，新增 3 项逐样本 PCM/旧 Sink 控制/回调存储回归通过。首个完整受影响测试集为 875 PASS、2 FAIL、218 ignored：一项为原 selected-motion 21/17；另一项是原游标 trace 冷启动顺序的既有不稳定断言。固定 64 组配对中冻结旧二进制 63 PASS / 1 FAIL，新服务 64 PASS；失败仅在最初 32 个冷启动记录顺序，PCM/声音数量、后续启动及停止列表完全一致。首个失败及全部配对保留，未排序掩盖、删断言或重试替换结果。

真实 WASAPI 直接 owner、邮箱端口、应用 Host 三路径前后均通过原 32 声部回环、暂停、同端点恢复、4 次解码及 1,536,000 → 0 字节退休检查；原默认设备 ignored 探针显式执行前后通过，未改历史 ignored 台账。普通 Player/Studio 各 79.5 秒、原 51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍保留原 4 个失败，guard/composition/world 保留原失败和前置阻塞；它们不是全绿门禁。新增回调结构不做文件/解码/World 访问，混音容器扩容在所有者侧；原 Rodio 转换仍有有界跨度/声道缓冲，并非第三方回调绝对零分配。人工听音、第二实体设备切换和完整设备矩阵仍 NOT_RUN，N08-09 性能与 C11-A1 交付资格不变。下一项 N11-08，尚未开始。

[机器验收](../../../artifacts/engine-product/N11/audio-acceptance-01/acceptance.json)；配对原失败见 `audio-existing-nondeterminism-01.json`，全部测试对应见 `audio-audit-02/`，普通成本见验收目录 `cost.json`。

## 普通路径成本观察

| 路径 | 来源 | 间隔 p50 / p95 / p99 / max (ms) | 输入到应用 max (ms) | 读档到首呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-06 冻结 | 2.463 / 5.359 / 6.587 / 45.328 | 32.247 | 122.114 |
| player | N11-07 最终 | 2.629 / 5.439 / 6.493 / 21.836 | 30.389 | 118.217 |
| studio | N11-06 冻结 | 2.522 / 5.52 / 6.732 / 17.643 | 21.521 | 120.51 |
| studio | N11-07 最终 | 2.561 / 5.466 / 6.548 / 22.243 | 30.993 | 119.494 |

每种路径各一次同负载样本，不能据此归因或宣布性能资格。原 N11-06 Player 45.328 ms 长尾及本次全部数值保留；读档指标不表示完整画面或物理显示器可见时刻。
