# Studio 声音增量传输

2026-09-28，P62-01 / ED-12 开发增量。后续前端与默认入口已接通，见
[Studio 原生音频默认播放](R10-STUDIO-AUDIO-OUTPUT.md)。本文件的早期
bridge 检查只证明传输，不单独证明输出。

`native-worker-audio/1` 在已排序的 Worker 回执中独立传递声音。首次发送
完整源、资源与声音状态，后续只发送改变的声音行和严格递增的序号/前序号。
会话和执行修订必须匹配本条宿主回执；错基线、未知声音、重复声音及旧重置
被拒绝，失败不发布局部声音状态。绑定集合由源固定，增量不能增加声音；
删除对象或组件通过 inactive/null 行停止实例。恢复、场景替换建立新会话
并发送完整基线；关闭清理宿主状态，Worker 归还前重置编码器。

声音源及资源目录在一次会话内保持身份，控制增量只重建声音引用数组。
无变化的 Tick 仅比较 payload 身份，不扫描声音、构造 Map、复制目录或
发送声音 payload。`audioWork` 区分累计比较/发送声音数，用于验证此路径；
计数不等于时延资格。已提交 Tick 仍随原有宿主身份传递。

Electron 发布层引入 `runtime-publication/2`，声音槽位独立于画面：

- replace：订阅初始化、身份切换或重新建立基线时发送完整声音快照。
- delta：同一源下只发送改变的声音行，带订阅的 baseSequence。
- reuse：源和声音未改变时仅发送身份、Tick 与 baseSequence。

接收方检查会话、执行修订、Tick、generation 与 sequence；缺失基线走
既有订阅刷新机制。停止通过 replace/undefined 清理声音。原 `/1` 的无音频
消息继续支持，不把声音全集放进每次 structuredClone 的 runtime 状态字段。
生产 NativeStudioRuntime summary 携带宿主声音快照；前端接入后，默认
选择已切换 `/3`，当前输出验证范围以默认播放文档为准。

验证：`node scripts/check-r10-native-audio-bridge.ts`。普通 2D/3D/mixed
项目各两次打开/关闭，共 6 组真实 native-runtime 与 Node Worker 检查。
每组对比 direct/Worker 声音状态，验证控制单行传输、静态资源身份、
画面复用、128 空闲 Tick 比较/发送增量均为 0、恢复和关闭；另直接注入
六类错误 Worker 增量检查拒绝。声音发布检查使用生产编码器、解码器与
订阅器，验证 delta/reuse、错基线触发完整刷新及停止清理。

当前证据：`artifacts/r10-native-audio-bridge-v1/run-Pq924I/result.json`、
同目录 `inputs.json`。哈希覆盖当前 native/Studio 运行时来源、普通项目
文件、执行器、workspace 类型及 native-runtime 二进制，运行前后核对。
已有画面 bridge 回归：`artifacts/r10-native-render-bridge-v1/run-QkID4S`；
订阅刷新回归：`artifacts/r10-publication-refresh-ownership-v2/run-mH8Rgb`、
`artifacts/r10-publication-refresh-ownership-v1/run-8uEXEP`。定向类型检查和
lint 通过；补充验证回执在声音 bridge 结果目录 `validation.json`。

边界：发布检查在 Node 中模拟订阅消息，未通过真实 Electron IPC/Workbench
播放声音；本次没有证明声卡输出、自动设备恢复、空间衰减、时延或完整
场景切换矩阵。六组是测试循环，不把第二次打开本身当作 Worker 复用测量。
以上均为开发证据，不改变复合验收 P62-01 或 R10 的 1/15。
