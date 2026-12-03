# 原生音频控制：确定性意图层

2026-09-28。编译程序合同、Rust SDK、普通项目编译入口、模板声明与能力
发现已接通，原生 Player 与 Studio 已有默认播放消费者。
Studio 当前开发证据见 [R10-STUDIO-AUDIO-OUTPUT.md](R10-STUDIO-AUDIO-OUTPUT.md)。
Player 的定向输出证据及未验收范围见
[R10-NATIVE-AUDIO-OUTPUT.md](R10-NATIVE-AUDIO-OUTPUT.md)。
完整 P62-01 判据和分母保持不变。

普通项目 128/129 声音边界、九组原生 SDK 控制与恢复证据见
[原生项目并发检查](../testing/ROUND-10-NATIVE-AUDIO-CONCURRENCY.md)。
覆盖预声明声音池，不代表动态分配或设备输出资格。

`NativeProgram.audio` 显式选择 `native-audio-controls/1`，绑定 clip 元数据、
bus ID 和预分配 voice ID → ComponentKey。结构示例见
`crates/script-host/tests/fixtures/audio-control-source.json`。限制为 1–1024 个
clip、1–32 个 bus、1–128 个 voice；ID 和 ComponentKey 必须唯一且合法。
clip 记录 sample_rate（8–192 kHz）及 frames（正数、最多 601 秒）。
元数据属于可信编译源；普通项目编译器从经哈希与头部校验的音频产物
导出这些数据，实际解码验证另见下文；手写时长不能替代资源验证。

每个 voice 使用引擎拥有的 `audio:voice` 组件，版本 native-audio-voice/1。
字段包括 voiceId、clipId、busId、anchorTick、positionUnits、playSequence、
playing、loop、volume。普通组件写入不能绕过引擎所有权；调用控制接口
仍要求对应 ComponentKey 出现在系统 writable 中。当前固定绑定数就是
可寻址声音实例上限，不自动创建额外实例；动态分配/抢占策略未实现。

编译程序选择能力后，回调 context 获得：

- `controlAudio({voice, control})`：play（clip、looping）、pause、resume、
  stop、seek（整数 frame）、volume（0–1）、bus（已声明 ID）。
- `readAudio(voice)`：返回独立的 voice、clip、bus、frame、subFrame、
  playing、loop、volume、playSequence 数据，不暴露设备或缓冲区句柄。

控制在 Tick 内按顺序组合，最多接受 256 条；非法/越权调用不计入额度，
也不改变已经暂存的值。每个 voice 最终意图在 Tick 末通过世界事务提交。
readAudio 始终读取已提交组件，不提前暴露暂存控制。失败 Tick 丢弃所有
音频控制并回滚组件及脚本状态；外部设备消费者只能消费提交后的状态。
同一 Tick 同一 voice 的中间播放不会在提交前触发设备副作用。

时间以 60Hz 仿真为准。positionUnits 的单位为 1/60 个采样帧，每经过一个
仿真 Tick 增加 sample_rate 个单位。暂停保留整数相位；恢复不会丢弃
不足一个采样帧的余数。单次播放到末尾后 readAudio.playing=false，循环
取模；完成后的 resume 不等于重新播放，应使用 play。play 从头开始并
递增 playSequence；stop 清零位置。时钟不依赖声卡或墙钟。

成本：每次访问只查声部/clip 的有界索引并复制定长状态；控制提交仅写
被修改的 voice。无控制的 Tick 不扫描所有声部、不写组件、不读取或
解码资源。完整绑定集合仅在 open/restore 校验。播放中的采样位置从
anchorTick 推导，不能靠每 Tick 更新组件制造无意义增量。

能力源进入执行修订。组件检查点和完整物理执行恢复均校验绑定身份、
clip/bus、位置、增益与未来 anchor；不能用检查点扩张源权限。恢复音频
意图不代表恢复声卡输出；后续消费者须明确重建、定位和去重策略。

普通项目入口：`native-project/6`、`/7`、`/8` 可显式选择
`audio: {version: "native-scene-audio/1", source: "assets/voices.json"}`。
源文件遵循 `schemas/native-audio-source.schema.json`，声明 buses 与
`voices: [{id, key: {object, component}}]`。每个绑定对应一个场景中的
`audio:voice`，字段遵循引擎的 `native-audio-voice-component.json`；项目
不能覆盖该描述符。初始 anchorTick、positionUnits、playSequence 必须为零。

clip ID 来自 `/2` 资源目录中的 audio 条目。项目加载时重新校验内容哈希，
有界读取 WAV 并从头部提取 sample_rate/frames，拒绝不完整帧和超预算资源。
编译源不携带资源路径或字节。此处是冷路径元数据验证；实际解码及有限
样本验证仍由 Player 资源验证负责。输入每文件 25MiB，声明解码输出单条
64MiB、不同内容累计 256MiB，同路径/哈希元数据只解析一次。

模板声明与 SDK 发现已包含可选 readAudio/controlAudio，未选择时不得调用；
发现只检查选择，不证明资源、场景或宿主可用。默认 /3 二维清单需明确
迁移到 /6。普通项目组件恢复保留 audio 源，导出包携带编译控制与资源闭包。

Player 已接通独立声音增量、异步 PCM 驻留和默认输出消费者，详见
[R10-NATIVE-AUDIO-OUTPUT.md](R10-NATIVE-AUDIO-OUTPUT.md)。
待完成：编辑器组件创作工具、动态总线控制、
空间衰减、设备恢复、回录/听音资格及
完整窗口生命周期。现有 presentation-components/1、/2 不包含 audio:voice，
消费者迁移前不得把过滤后的数据当作完整音频状态。
