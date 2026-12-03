# Studio 音频输出图信号验证

2026-09-28。P62-01 开发证据，非复合验收通过。预期先冻结于
`R10-STUDIO-AUDIO-SIGNAL-v1.json`，使用普通原生项目的已知 440Hz WAV，
三次新建 Electron renderer，逐轮九个阶段。窗口和用户数据均隔离，
不重启现有 Studio、不采集麦克风或其他应用声音。

## 路径与测量

普通原生会话产生 Tick 1/5/11 的实际声音快照，生产
`NativeStudioAudioOutput`、`webAudioDevice` 和资源读取器负责加载、解码与
播放。测试专用 preload 转发资源请求；未经过完整 Workbench 或生产
preload。测试在生产 gain→destination 连接旁增加只读信号支路，原连接
保留。AudioWorklet 输出静音，仅返回输入 PCM、采样率和首帧身份。
捕获位置在系统混音器与物理设备之前，不能解释为硬件回环。

每阶段等待音频时钟的 0.1 秒稳定期，记录 0.5 秒单声道浮点 PCM。125ms
循环源在采样窗口内经历多个循环；判据检查频率、峰值、RMS 和静音，
不声称覆盖全部接缝、瞬态或时延。总线音量/静音通过生产消费者的总线
参数更新，这不是新建或验证原生 guest 动态总线 SDK。

方法依据：[AudioWorkletProcessor](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor)
与 [currentFrame](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletGlobalScope/currentFrame)。
执行器按实际块长度和采样率处理，未将主线程等待时长当音频采样时长。

## 当前结果

资源游标版本修复后，同一冻结判据重新执行三轮 27 段通过：
`artifacts/r10-studio-audio-signal-v1/run-ovM8oV/result.json`。该目录保留
当前修订完整输入/执行产物哈希和 PCM；下文 `run-x4HWy7` 是修复前记录。
此回归没有加入资源换版操作，换版的定向证据见
[输出消费者](../design/R10-STUDIO-AUDIO-OUTPUT.md)。

命令：`python -X utf8 scripts/check-r10-studio-audio-signal.py`。
证据：`artifacts/r10-studio-audio-signal-v1/run-x4HWy7/result.json`。
三份 `round-*.json` 保留全部原始浮点 PCM；`capture.json` 保留 Electron/
Chromium/Node 版本，`inputs.json` 与 `generated.json` 锁定源码、夹具、
运行二进制和实际执行 bundle，运行前后哈希一致。

- 三轮共 27 段、每段 0.5 秒，阶段与首帧顺序完整，无非有限样本。
- 全音量 RMS 约 0.00341948、峰值约 0.00488296；半音量 RMS 比值 0.5。
- 所有应播放区间测得 440Hz；静音、全局暂停、guest 暂停和停止峰值为零。
- 每轮 loads=1、decodes=1、starts=3；最终声音、驻留及预留 PCM 均为零。
- 定向 TypeScript 与 lint 通过，见同目录 `validation.json`。

首次准备误列不存在的夹具脚本路径而失败，改为实际夹具文件清点；随后
首轮采集成功但关窗触发 Electron 默认退出，第二轮无法加载，失败留存
于 `run-tlJ86N`。修复测试生命周期后，`run-WgW5w7` 三轮通过；格式及
lint 修正后的最终执行为 `run-x4HWy7`。未改变产品或放宽信号阈值。

硬件输出、听音、Player、空间衰减、动态总线接口、N/N+1 分配、完整设备
生命周期和性能资格均未被本检查证明。R10 仍为 1/15，P62-01 继续开发。
