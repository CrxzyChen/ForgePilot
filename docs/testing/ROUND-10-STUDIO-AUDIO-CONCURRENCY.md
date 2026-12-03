# Studio 真实音频消费者并发边界

2026-09-28。先冻结 `R10-STUDIO-AUDIO-CONCURRENCY-v1.json`，运行：
`python -X utf8 scripts/check-r10-studio-audio-signal.py --concurrency`。

从普通原生会话快照生成 128 个唯一语义声音与绑定，使用同一个已知 WAV，
每个声音的音量为原值的 1/128。扩展数据由测试生成，未经过原生项目
编译器或 guest 分配 API；不将消费者覆盖说成 AI 或游戏 SDK 的动态能力。
生产消费者、资源读取与 Web Audio 节点实际执行，原 destination 连接
保留；测试支路只采集自身输出图的 PCM，不是系统/硬件回录。

证据 `artifacts/r10-studio-audio-signal-v1/run-44ZFDV/result.json`：
三轮分别创建 128 个游标，资源加载和解码各新增一次，PCM 驻留 4000
字节；129 声音整批拒绝，错误为 NATIVE_AUDIO_VOICE_LIMIT，计数不变。
拒绝前后各 0.5 秒信号均为 440Hz，RMS 约 0.00341948、比值约 1；
停止后声音/驻留/预留计数及信号峰值为零。原有九阶段每轮也通过，
总计 36 段 PCM，三个 AudioContext 最终关闭。

`round-*.json` 保存原始 PCM 及并发前后工作计数，输入与 bundle 哈希
前后核对，定向 TypeScript 和 lint 通过。此处只证明测量区间内的信号
连续性，不证明拒绝瞬间无短暂毛刺或实时性能预算；N/N+1 的普通项目、
Player、动态分配策略、空间衰减、硬件听音与性能资格仍需补齐。
P62-01 继续 IN_PROGRESS，R10 为 1/15。
