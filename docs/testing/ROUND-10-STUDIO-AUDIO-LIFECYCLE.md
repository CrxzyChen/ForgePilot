# Studio Web Audio 消费者重复生命周期

2026-09-28。冻结判据 `R10-STUDIO-AUDIO-LIFECYCLE-v1.json`，命令：
`python -X utf8 scripts/check-r10-studio-audio-signal.py --lifecycle`。

在隔离的真实 Electron renderer 中，先执行原信号合同的九阶段 PCM
采样，再使用同一个生产消费者重复加载、启动、停止 100 次，最后销毁
消费者并等待真实 AudioContext 状态为 closed。三轮各使用新 renderer。
停止按现有策略清理 PCM，下一次启动重新读取和解码；该检查不要求跨
停止保留缓存，也没有修改产品缓存策略。

证据 `artifacts/r10-studio-audio-signal-v1/run-Mhot8X/result.json`：
三轮共 300 次均逐次核对 activeVoices=1、residentBytes=4000、
reservedBytes=0，加载/解码/启动各增加 1；停止后对应驻留计数全为零。
每轮真实上下文最终 closed，原有 27 段 PCM 信号检查同时通过。
`round-*.json` 保存每次启动和停止计数，`inputs.json`、`generated.json`
与报告原始文件哈希前后核对。TypeScript 与 lint 定向通过。

这验证实际 Web Audio 消费者的控制、框架资源记账与上下文关闭，不是
Chromium 堆、进程 RSS、操作系统设备资源或音频节点可回收性的完整证明。
没有强制 GC，没有改变系统设备、用户窗口或电源设置。完整 Studio
会话所有权、Player、加载中切项目矩阵、内存峰值与稳态增长资格、硬件
回录和听音仍需独立证据。P60-02/P62-01 不据此标记完成，R10 保持 1/15。
