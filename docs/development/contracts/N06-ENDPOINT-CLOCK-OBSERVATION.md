# 端点回录时钟观测

身份 `engine-endpoint-clock-observation/1`，2026-10-17。

原始 Player 回录 `R16/player-audio-cursor-journey-capture/run-j635UD`
捕获完整700Tick；原始信号分析 `r16-player-audio-signal-analysis/run-_ydj9g28`
因 UTC/QPC offset spread 1,373,700ns 超出既有1ms界限失败。原脚本已保存。
Python3.12的 `time.time_ns` 不保证使用 Windows 高精度 UTC API，微小
调用括区间不能代表粗粒度 UTC 采样精度。

Player 测量器与既有 Studio 独立测量器统一显式调用
`GetSystemTimePreciseAsFileTime`，保存 API 名；保持每个 QPC 采样的前后
括区间与 FILETIME/Unix 单位转换。不给原始粗时钟数据重标时间。
全部旧分析断言、1ms偏移/括区间上限、阶段与原始PCM保留；重新采集后
单独分析。测量器更正不改变宿主调度、world 时钟或音频设备时钟。
