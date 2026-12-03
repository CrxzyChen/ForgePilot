# Studio 原生音频默认播放

2026-09-28。P62-01 / ED-12 的默认播放链已接通；定向开发检查与真实
Workbench 旅程通过，完整音频能力及性能资格仍未完成。

NativeStudioRuntime 的默认观察选择切换到 `presentation-components/3`。
声音经过原生进程、项目会话、Worker 增量和 `runtime-publication/2` 发布，
由 Workbench 的 `useNativeStudioAudio` 持有播放消费者。旧事件式音频路径
继续服务旧 SDK；新消费者读取已提交声音时钟，不靠逐 Tick 改写位置。

## 资源、设备与成本

- `workspace.nativeAudioResource` 是有界异步文件读取与 SHA-256 校验入口，
  不复用同步且限 8MiB 的资源预览。项目根与当前 workspace 所有者在异步
  前后检查；拒绝目录逃逸、哈希变化及超过 25MiB 的文件，全局至多两个
  并发读取。WAV 头部检查仍是冷路径同步计算，不宣称其最坏时延已资格验证。
- 每个项目视图持有一个读取/解码任务通道，缓存键是路径与内容哈希，
  同版资源的声音实例共享 PCM。源和资源索引只在其身份变化时重建，控制
  不重建索引。播放中最多 128 个声音游标，更新检查有界声音状态。
- 解码前预留每条最多 64MiB、合计 256MiB 的 PCM 预算；异步完成检查
  实际采样率、帧数、通道数和有限样本。样本扫描分块让出事件循环。
  预算计量的是受消费者持有或预留的 PCM，不等同于 Chromium 内部暂存
  或进程 RSS 的硬上限；这些仍需最终内存资格验证。
- 使用匹配资源采样率的 OfflineAudioContext 解码，随后将共享 AudioBuffer
  交给输出 AudioContext；避免默认输出采样率重采样后误判原始帧数。
  Web Audio 的解码会按上下文采样率重采样，见
  [decodeAudioData 文档](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData)。
  尚未用完整 WAV 格式矩阵证明与 Player 解码器的格式一致性。

## 生命周期

声音 phase 以 60Hz 已提交 Tick 和整数采样单位推导；play、seek 或时间线
变化重建游标。等价 anchor 的音量/总线选择仅更新增益。全局暂停停止
游标并保留同版 PCM，恢复按当前 Tick 定位；单次声音结束不会因空闲
更新重新播放。配置总线 volume/mute 参与增益，动态总线 SDK 仍待完成。

异步读、解码或设备恢复等待完成后，重新消费最新声音状态；过期请求
不能让暂停或已关闭会话重新出声。新会话停止旧游标，匹配版本缓存可复用；
无音频场景、停止及视图销毁清理相应声音和资源。错误缓存按内容版本
保留，错误通过既有 Workbench 错误通道显示。自动设备丢失恢复、输出
漂移/时延、完整场景及资源修订矩阵尚未资格验证。

## 当前证据

后续[真实并发信号检查](../testing/ROUND-10-STUDIO-AUDIO-CONCURRENCY.md)
三轮 128/129 消费者边界通过：共享一次解码，超限拒绝前后测量窗口信号
保持，停止归零。输入由测试扩展，尚非原生 guest 动态分配或性能资格。

2026-09-28 并发准入修复：冻结
`docs/testing/R10-STUDIO-AUDIO-ADMISSION-v1.json` 后实测 129 声音替换
虽然抛错，却已将原有 128 声音停掉、4000 字节 PCM 清零。失败日志和
修复前消费者保存在 `artifacts/r10-studio-audio-admission-v1/`。
现在先准备目录与声音行并校验，成功后才切换会话、总线、缓存和游标。
20 项检查通过：`artifacts/r10-studio-audio-output-v1/run-IvDsMI/result.json`。
128 声音共享一次加载/解码；超限及非法声音替换均不改变原会话计数或
游标，拒绝后原快照可继续使用，停止释放全部声音。此处是消费者的整批
拒绝策略，不代表已实现 guest 动态分配、抢占或 128 声音实际混音资格。
定向类型与 lint 通过。实际 Electron 回归三轮 27 段信号及 300 次
启动/停止通过：`artifacts/r10-studio-audio-signal-v1/run-stVcHO/result.json`。
后者仍为单声音生命周期，不把它扩称为 128 声音设备或内存资格。

后续[真实消费者重复生命周期](../testing/ROUND-10-STUDIO-AUDIO-LIFECYCLE.md)
三轮各 100 次通过，逐次停止的声音、驻留与预留 PCM 计数归零，三个
真实 AudioContext 均关闭；原信号检查同时通过。此项不证明 RSS 或完整
Studio/设备生命周期资格，未改变缓存策略。

2026-09-28 元数据修订修复：内容键不变时，活动游标原先会跳过新采样率/
帧数校验；未启动游标的错误声明还会污染共享 PCM 的缓存状态。现在先
检查每个声音绑定与已解码 PCM 的一致性，错误只标记对应行，停止其游标。
相同错误行在 128 个空闲 Tick 不重复报告；修正声明后无需重读/解码，
共享同内容的合法声音仍可播放。冻结预期为
`docs/testing/R10-STUDIO-AUDIO-METADATA-v1.json`。
失败日志与修复前消费者位于 `artifacts/r10-studio-audio-metadata-v1/`；
最终 19 项检查通过：`artifacts/r10-studio-audio-output-v1/run-CH3QzY/result.json`。
测试夹具初次类型检查因语义 ID 推导成普通 string 失败，增加快照类型
约束后类型与 lint 通过。真实 Electron 三轮 27 段信号回归通过：
`artifacts/r10-studio-audio-signal-v1/run-FE4qAh/result.json`。该信号回归
验证普通播放控制；元数据故障使用注入设备，不替代完整宿主故障验收。

2026-09-28 资源修订修复：活动游标同时记录内容键和声音时间线。此前
同一声音/时间线换资源哈希会继续旧 PCM；删除资源也可能被时间线复用
短路。新增断言实测失败后修复，版本变化立即停止旧游标并重新加载，
未变内容继续复用。迟到的旧版本加载不解码、不启动。
冻结预期 `docs/testing/R10-STUDIO-AUDIO-REVISION-v1.json`；17 项定向检查
通过，证据 `artifacts/r10-studio-audio-output-v1/run-c0mgEb/result.json`
及 `revision-validation.json`。失败断言来自实际命令输出，未存档修复前
源码哈希，不能把它作为完整可重放的基准档案。类型/lint 通过。
修改后的真实 Electron 信号回归三轮 27 段通过：
`artifacts/r10-studio-audio-signal-v1/run-ovM8oV/result.json`，输入哈希
前后复核通过。信号回归覆盖普通播放控制，资源换版案例使用注入设备；
尚未完成 100 轮资源生命周期、硬件回录或完整 Workbench 修订切换资格。

后续补齐[真实输出图 PCM 检查](../testing/ROUND-10-STUDIO-AUDIO-SIGNAL.md)：
三轮 27 段频率、音量比例、静音及暂停/恢复/停止信号通过。采集在系统
混音器之前，不替代硬件回录、听音、Player 或性能资格。

- `node scripts/check-r10-studio-audio-output.ts`：14 项注入设备/真实资源
  读取检查通过，包含 128 空闲 Tick、索引复用、两个声音共享 PCM、音量、
  跳转、单次结束、暂停续播、迟到加载、设备等待时销毁、元数据/预算拒绝
  和资源哈希/所有者/路径拒绝。
  `artifacts/r10-studio-audio-output-v1/run-gdiDH8/result.json`。
- `python -X utf8 scripts/check-r10-workbench-audio.py`：隔离构建的完整
  Studio、真实 preload/IPC、Worker 和 Workbench 默认路径通过。观测真实
  Web Audio 方法：解码 1 次、播放游标 2 次、停止 2 次；运行暂停恢复停止
  和默认声音快照均验证。源码/二进制哈希前后校验，截图已检查。
  `artifacts/r10-workbench-audio-v1/run-ux_zehfw/result.json` 与
  `workbench.json`、`workbench.png`。这通过开发工具触发命令并提供用户
  激活，不是物理鼠标键盘旅程或扬声器回录。
- 较早独立 Electron 消费者探测在
  `artifacts/r10-studio-audio-electron-v1/run-cdXrAm/result.json`：8kHz、
  1000 帧非零 PCM、gain 0.01、读取/解码 1 次、三次游标提交、停止后
  驻留为零。该记录早于资源索引优化，当前默认路径以完整 Workbench
  结果为准。探测设置允许自动播放，不作为交互权限资格。
- 默认输入发布回归三轮各 128 条输入均复用画面，复制数 0：
  `artifacts/r10-native-input-publication-v2/run-25U7PD/result.json`。
  定向类型检查、lint 和完整隔离 Studio 构建通过；未声称全仓类型检查通过。

首次执行器因 Node strip-only 不支持参数属性而未启动测试，随后改用
显式字段。后续类型检查发现资源 Map 键类型和断言收窄问题，已修复。
上述证据不包含物理信号回录、听音、延迟或完整设备生命周期验收。
组件创作工具后续已接通，见[原生音频创作入口](R10-NATIVE-AUDIO-AUTHORING.md)。
空间衰减、动态总线与 AI 全流程仍需补齐，P62-01 保持
IN_PROGRESS，R10 保持 1/15。
