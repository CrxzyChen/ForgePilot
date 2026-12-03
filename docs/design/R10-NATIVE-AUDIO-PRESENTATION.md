# R10 原生声音呈现通道

状态：Player 投影及 Worker 回执定向验证通过，默认 Player 消费者已接入
[R10-NATIVE-AUDIO-OUTPUT.md](R10-NATIVE-AUDIO-OUTPUT.md)；Studio 消费者待接通。
所属 P62-01 / ED-12，冻结预期为
`../testing/R10-NATIVE-AUDIO-PROJECTION-v1.json`。

版本 `native-audio-presentation/1` 与渲染快照独立。每条回执携带 session、
execution、tick、revision、reset；它只表达已成功提交的世界状态，不执行
文件读取、解码或设备操作。控制失败不能产生提前播放的外部副作用。

- 初始或恢复重置：reset=true，source 为已编译音频源，voices 为全部
  绑定声音的当前状态；无音频的场景也发送 source=null、voices=[]。
  恢复采用新会话标识及 revision=0，消费者必须清除旧会话播放实例。
- 控制增量：reset=false，baseRevision 为上一条音频投影版本，revision
  递增；voices 只包含改变的声音，不重复 source、资源目录或渲染快照。
- 声音行：id 为稳定 voice ID，active 由对象有效启用和组件启用决定，
  state 为受引擎保护的声音时钟数据。缺失对象/组件为 inactive/null；
  消费者必须停止该实例，不得把对象隐藏与禁用混为一谈。
- 无变化时无音频 payload。Worker 的已提交 tick 仍随 Tick 回执传递，
  消费者据时钟 anchor 和最新已提交 Tick 推导采样位置，不要求游戏或
  引擎每 Tick 改写声音组件。

投影冷启动扫描一次绑定集合；稳定 Tick 只检查世界变更中的绑定键与
受影响对象。音频控制不调用渲染对象转换，不因声音变化发布完整画面。
Player Worker 初始、普通 Tick、显式及 SDK 存档恢复均有独立 audio 槽位；
保存但未恢复时不发送重置。现有有序单请求/单回执通道承载投影，后续
消费者还需校验会话/基线版本并处理失配，不得盲目应用旧回执。

Player 已将该通道接入 PCM 驻留与设备游标，核对实际采样率/帧数，并
处理暂停、恢复和场景退出；设备自动恢复尚待补齐。Studio 的版本化发布/
消费者现已接通，见 [Studio 默认播放](R10-STUDIO-AUDIO-OUTPUT.md)。
presentation-components/1、/2 没有声音
数据，不能直接把渲染过滤结果当作完整音频世界。

Studio 已新增显式 `/3` 声音选择与进程内提交状态投影，见
[R10-STUDIO-AUDIO-PROJECTION.md](R10-STUDIO-AUDIO-PROJECTION.md)。
后续默认入口和 Worker/前端消费链已切换，输出证据范围以上述默认播放文档为准。
