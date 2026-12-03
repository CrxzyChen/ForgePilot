# N12-09：音频总线路由、基础效果与空间声像

状态：DONE（来源限定功能验收）。2026-11-13用户在N12-08完成后授权继续，当前唯一计划项为N12-09。实施前源码、断言、计划修订83和失败基线冻结于`artifacts/engine-product/N12/audio-graph-before-01`。

## 合同与所有者

Audio Server拥有有界无环总线图、效果历史、声像、PCM游标、解码租约和声部退休。World Systems只验证和提交有权限的组件意图、播放时钟及跨总线引用，不运行DSP。Presentation仅投影提交行；Application准入版本与能力；Platform只拥有端点、格式、设备代际和PCM消费，不理解bus或World。

显式`native-scene-audio/3`、`native-audio-bindings/3`、`native-audio-controls/3`选择本能力，限Project10；既有/1、/2继续旧语义。外层增量传输仍复用presentation/2，按冷源版本独立准入，不隐式升级。新bus/2和listener/2经Schema、编译、Runtime提交、Audio消费分别校验。SDK继续使用已有有权限的组件写入和controlAudio，不增加另一套写状态入口。

## 有限子集与状态

- 最多32总线、128声部，每条非master总线恰有一个post-fader send（目标、0–1增益），master只输出设备；拒绝环、自引用、未知目标及不通向master的图。总线更改更新固定图参数，不重启声部或重解码。
- bus/2拥有volume、muted、solo、bypass和一阶low-pass参数。volume/send为0–1，cutoff为20–20000Hz；效果在每总线混合后、fader/send前运行。旁路只跳过滤波；mute强制静音；solo开放选中总线及其上游输入和通向master的路径，mute仍优先。
- listener/2声明单位right向量；已有距离衰减不变。空间声部先将立体声平均为单声道，再按相对方向与right点积作等功率左右声像；零距离居中。非空间声部保持原左右声道。内部立体声，设备单声道取左右平均，多声道只写首两个通道，其余静音；采样率按有界线性插值适配。此子集不宣称环绕/HRTF。
- 声部游标、播放/暂停/seek与已提交Tick沿用原权威。DSP历史不进入确定性World存档；暂停、seek、场景/端点切换清空历史，恢复从已保存的播放时钟重新建立输出。参数改变只重置受影响效果的历史。
- 所有PCM读取/解码、容器分配、图编译、旧声部释放在Audio所有者线程。新增DSP回调只处理预分配固定数组，使用非阻塞交接；交接忙则继续旧提交，不等待、不读文件/World。原基础混音器的发布锁属于保留路径，不据此宣称实时性能验收通过。
- 失效permit立即静音；无法提交、设备失败和容量饱和保持失败终止/退休。无复杂混响、任意效果插件、麦克风、HRTF或无限总线。

## 验收与清退顺序

1. 先实现中立固定PCM的路由/滤波/声像/格式适配及有界交接；验证环、未知目标、数值和预算反例。
2. 接通新源、组件Schema、Compiler、Runtime原写权限与提交校验、Presentation和普通Audio输出。新选择替换原逐声部合成总线增益路径；旧选择的实现继续作为版本合同。
3. 波形/能量验证mute/solo/bypass、pause/seek、端点失效/切换/退出及饱和；证明总线更新不重启声部、不重解码。运行原Rust和ADR0029断言、分层负例、普通Player/Studio路径，并核对原失败和忽略。
4. 证据通过后更新唯一计划、架构文档和镜像。性能N08-09、人工听音和多实体设备矩阵保持独立，不由本次功能验收推出。

## 实际模块、状态与调用

| 位置 | 责任及状态 |
| --- | --- |
| `schemas/native-audio-source-v3.schema.json`、两个新组件Schema、`studio/{contracts,resource-validation,compiler}/native-audio-v3.ts` | 冷内容、显式版本/有限参数与路由闭包；SDK新增类型沿用原权限写入，不新增控制通道 |
| `crates/engine-application/src/capabilities.rs`、`crates/servers/audio/src/lib.rs` | 安装档案新增`server:audio-routing@1`，依赖`server:audio-mixing@1`；Application最终准入 |
| `crates/engine-runtime/src/systems/audio/{graph.rs,v2.rs}` | 组件意图/逻辑时钟/播放序列、权限与提交前验证，按组件版本失效；不依赖Audio或设备。非法路由整批回滚并保留失败会话规则 |
| `crates/engine-presentation/src/audio/projection.rs`、Studio的audio projection/encoder/decoder | 从提交行投影及传输，冷source/3与bus/2、listener/2独立验证；不计算DSP或回写World |
| `crates/servers/audio/src/{source,state_v2,buses}.rs` | 独立准入、领域逻辑快照与图编译、空间混音计划；不持World引用 |
| `crates/servers/audio/src/{effects,graph,output,stream,device}.rs` | 固定数组效果历史/PCM游标、声部/许可、格式适配、非阻塞交接与所有者侧退休；复用Resources的CPU读取和既有解码驻留 |
| `crates/platform/api/src/audio.rs`与既有驱动 | 设备枚举/格式/流/端点代际及完成；本轮未改端口或驱动，无总线、DSP或玩法状态 |

实际调用：Compiler携带需求 → Application准入/装配 → Runtime提交逻辑音频行 → Presentation交付 → Audio校验并更新图/声部 → Platform消费PCM。存档保存逻辑播放时钟与组件参数；PCM游标、滤波历史及端点时钟仅是可重建输出状态，不参与确定性World恢复。

## 清退、预算与未覆盖范围

`state_v2`、`output`和`SelectedStream`按冷source显式分流：audio/3使用图与声像计划，原逐声部总线合成增益只服务旧source/2。未保留新选择到旧播放路径的回退；旧版本拒绝新组件字段。每个SelectedStream只挂一个图输出，场景替换复用/清空，防止每次替换叠加永久混音流。浏览器旧输出遇到新图明确报`NATIVE_AUDIO_GRAPH_REQUIRES_NATIVE_OUTPUT`。原效果自动安装/版本升级工具仍选择audio/2；audio/3直接创作、编译、SDK提交和原生输出已贯通，通用创作扩展另列N12-12。

缺失或失活的绑定仍是已声明的静音节点；删除节点不会把未知ID变成合法目标，也不会回退为可听的master直出。图编译和系数准备在所有者侧，声部/总线分别上限128/32；回调每帧遍历固定数组，重采样输入步进上限24。支持8k–192k采样率、1–8输出通道；第3–8声道为零，不等同环绕输出。交接使用try_lock，PCM所有权转移到固定退休槽，由所有者下一次更新/暂停清理回收；端点退休失败保留所有者供重试。回调内有限循环/无容器分配由源码门禁与边界变异检查保护，未使用全局分配器或测得端到端实时延迟；保留的基础mixer发布锁仍存在。

本轮不实现多send、反馈环、动态DSP插件/混响、麦克风或HRTF。不把普通Host进程成功、模拟端点、固定PCM数值与人工听音/多实体设备资格混为一项。

## 最终验收

证据：`artifacts/engine-product/N12/audio-graph-acceptance-01/acceptance.json`。完整Rust 1739通过／0失败／222原忽略；原2890测试声明、17142断言和72个TS测试文件保留。新增10个Rust测试、2个Compiler/SDK实际编译测试；ADR0029原8组28项、分层29包/284负控、Interaction23和82项API隐私检查通过。普通Player／Studio原51项各自通过，另有两条32声部新场景完成路由/滤波/声像更新、pause/seek、真实文件保存/读档及退出。

4个原TS错误及GPU 7通过/1原阴影次序断言失败保留。新增Runtime夹具最初越过回调读取临时组件，收到原`SDK_VIEW_EXPIRED`；仅改新测试从已提交检查点读取。另一次非官方并行Audio测试因新增夹具挤满原8项资源队列而失败，日志保留；最终采用既有官方串行Audio全回归，未增大队列或弱化原断言，不宣称该并行失败已修复。

性能入口仍为N08-09；人工听音、不同实体端点切换、多音频设备矩阵及其他目标平台资格未完成。下一规划项N12-10尚未启动。

ADR0029首次Guest门禁还发现新增SDK类型登记顺序与源码遍历顺序不一致；只修正本轮新增登记项的顺序，原AST比较断言未改。修正后受影响的Contracts/Guest门禁通过，文档落定后再次核对其输入哈希。
