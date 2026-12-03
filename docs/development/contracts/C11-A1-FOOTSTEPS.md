# C11-A1 · 已提交运动驱动的脚步复合效果

2026-11-06，实施前冻结。沿唯一Game SDK2、已验收研究站Project10/UI5/animation2/physics2/rendering1，显式选择audio2。保留当前C10光照、几何、角色、HUD、相机和输入；新工作复制到独立候选，不改写历史证据。不用更小场景代替最终普通双端验证。

## 职责与状态

- 运动系统仍拥有移动意图、动画选择、角色状态与相机；物理拥有已提交的修正位移和接地。`readCharacterMovement`读取上一轮完成结果，但返回的`snapshotTick`等于当前回调`context.tick`。不得按输入长度、墙钟或动画播放意图计步。
- 新增可选SDK配方`footsteps.ts`，只对显式角色/transform身份和调用方已有的已提交运动样本作有界步距累计，输出至现有`triggerEffect`的触发事件；不新增SDK后端、物理查询、音频线程、世界遍历或内部句柄。调用方复用已读取的位置/运动，不能为脚步重复读取整角色或整场景。
- prepared定义冻结角色/transform、effect sourceHash/bindingHash、distancePerStep、maxDistancePerTick、连续性容差、脚底高度偏移和横向偏移。定义有精确规范化身份，状态不变更后暗中适配新定义。
- 每actor状态为有界JSON：版本、定义身份、lastTick/lastPosition、前次有效接地标志、distanceRemainder、stepSequence。调用者通过普通getState/setState保存，保留原movement的x/z；不能用新增state覆盖原功能。只持值、不持SDK view或world句柄。
- 定义身份 `definitionKey` 为精确字段按固定顺序生成的规范JSON键，不是guest计算的SHA。状态另存有界 `lastSampleKey`（最多2KiB），用于同Tick去重：调用方明确投影 `{tick,body,transform,position,movement}`，movement仅含 `snapshotTick/translation/grounded/slidingDownSlope` 四字段，不复制或读取无关collisions数组；同Tick这份样本的任一字段改变即拒绝。首次状态两锚点和键均为null，重设锚点后保留当前完整投影键。`footHeight` 是从角色中心向下的非负距离，事件y为 `position.y-footHeight`；法线固定向上，不宣称骨骼脚掌或接触法线。
- 有效连续样本要求snapshotTick==当前Tick、相邻Tick+1、两端接地且非滑坡、实际位置差与修正translation在显式容差内一致；累加XZ水平路程。步距至少0.05m、最多4m，单Tick移动上限不得大于步距，容差不得掩盖超过上限的位移。每Tick最多一个事件，无while补发；余量始终小于步距。
- 首次、null、缺Tick、倒退Tick、离地、滑坡、过大位移、位置不连续：重设锚点、清余量、不给脚步。重复同Tick不重复输出；重复样本若内容改变则拒绝。无移动和顶墙修正位移近零时不累计；完全停止清除不完整步距，防止碎小停走拼出落脚。是否停止由实际修正位移决定。
- 事件只包含稳定序号、Tick、左右侧、位置与向上法线；横向来自当前实际行进方向，脚底偏移显式配置。它不是骨骼脚掌接触或复杂材质识别的声明。原effect state单独保存并每Tick advance，不能因为没走路冻结未到期cue。caller在普通有序回调中trigger并保存两个state；失败继续走原会话失败处理，不称外部音频回滚。
- 完整物理存档保存character_results。恢复后首回调可能有尚未被脚步消费的合法位移，必须与不中断轨迹等价；不能一律丢弃恢复首Tick，也不能追放存档之前已消费的声音。效果身份/配置/非法state不匹配应写出前拒绝。

## 资源与作者边界

- 尚无已采用脚步音源。只用确有来源和许可的真实脚步录音，不重命名枪声/金属命中或用静音冒充。允许公开许可素材的本地候选准备；付费生成、上传、安装软件均不在本范围。原始下载、许可页面、来源hash与派生参数保留。
- 如公开源为OGG，使用现有有界audio master显式生成PCM WAV候选并记录派生，不能把OGG塞入PCM-only库合同、不能静默转码安装库。source-import/capture/store/selected install与ChangeSet原路径处理库/项目边界，资源授权范围不等于实际听音验收。
- 新脚步effect-source/1是独立可编辑源：一个小尘土层、一个一次性音频cue、lights空。复用现有impact-dust网格/材质/图集闭包，不改变原重爆炸源/寿命。原16emitter/256预留粒子/16voice及完整依赖字节预算保持。模型缩放、burst、medium与声音duration必须经过既有准入。
- 库拥有不可变release/6及源依赖；项目只引入所选副本，显式应用为另一个事务。原角色动作、游戏规则和运行state不放入素材库。脚步配方是SDK opt-in源码，应用不新增包办层、资源服务或游戏名称分支。

## 验证

先做有界状态机的有意义回归：实际修正位移计步、墙/停止、重复样本、离地/滑坡/落地、缺样/瞬移、非法身份/非有限/容量、连续运行与序列化恢复等价。新脚步配方不改原效果断言。原定向失败如实保留。

随后在普通真实求解器中验证走动、顶墙、离地/落地、暂停、存读档，不通过伪造grounded业务字段代替物理结果。使用自动语义回放完成普通Player和NativePreviewService的角色动画/尘土可见性、声音可靠交付、输入匹配与退出回收。画面、声音交付与实际听感分开举证；没有听音或接触脚掌相位数据时明确未验收。首个加载/输入/呈现指标分段保留，不能用中立检查证明大图或稳定60Hz资格。

C11-A1/C11/GAP06是否晋级须按完整范围决定；C11-A2完整跨项目升级/回退/损坏/离库矩阵仍独立待完成。旧C04/C10失败与性能欠账不删除。

## 位置与修正位移共同约束（2026-11-06，修复前补充冻结）

容差仅用于检验连续性，不能转化为行走路程。通过原有连续性与上限校验后，当前位置差XZ和已提交修正translation的XZ任一不超过静止阈值0.0001m，均清余量且不发事件；累计二者支持的较小XZ距离。横向方向仍采用修正translation。有限坐标减法产生的机器舍入误差可按既有Number.EPSILON坐标误差界归一，不能使用作者continuityTolerance增加路程。原地位置不变、translation非零但落在显式容差内的合法样本必须不计步。

## 首个声音效果的完整候选准入（2026-11-06，修复前补充冻结）

`footstep-bound-01` 已实际失败：原应用规划先对作者的 audio2 `voices: []` 执行要求至少一个 voice 的最终 schema，尚未加入本次效果提供的真实声音槽。保留该失败。公共 `planEffectApply` 先安全确认原 JSON 是对象且 `voices` 是数组，将原 voices 与本次 assembly.voices 合并一次，再对完整候选执行原 `validNativeAudioBindingsV2` 及 `compileNativeAudioV2`。不创建占位 voice、不修改 schema、不增加运行时兼容分支；无新 voice 且仍为空时继续拒绝。

原 version、完整字段、bus/listener 身份与实际启用、voice/clip 交叉引用及128个全局 voice 上限均保留。最终候选 schema 失败使用编译器相同的 `NATIVE_AUDIO_INVALID` / `Expected exact native-audio-bindings/2.`，保持既有128→129预算检查的断言；原对象/voices容器不合法仍在合并前拒绝。计划成功之前不写项目，删除随后重复追加 voices 的旧路径。定向检查覆盖首次真实声音槽、缺失/错误字段和版本、空bus、错误listener/重复bus、无声音新增仍为空，以及保留原声音编译与容量检查。纯文件计划不证明普通运行、设备声音或听感。
