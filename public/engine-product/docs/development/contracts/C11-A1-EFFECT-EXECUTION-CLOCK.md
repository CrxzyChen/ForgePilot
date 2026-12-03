# C11-A1 通用效果执行时钟与局部清理

2026-11-07，实施前冻结。沿唯一 Game SDK 2 和既有复合效果配方，补齐真实 Beach 重爆炸采用所需的距离音频延迟、独立战斗时钟与暂停清理。此合同是实施边界，不是已通过验收的声明。

## 保留的权威和旧行为

- `effect-source/1`、`effect-bindings/1`、库 release/6 与已发布文件内容不变。事件参数不修改源 hash、已冻结定义、绑定或作者资源；应用宿主继续验证真实文件与完整依赖，guest 只验证已应用身份的格式和一致性，不声称自行计算外部 SHA。
- 现有无执行选项的 `effectState(p)` 仍创建 `effect-state/1`。旧事件、原函数签名、真实 Tick 时序、迟到音频遗漏、cancel 和全量 clear 的语义与原断言完整保留，不将旧状态自动提升为 v2。
- 新能力只由 `effectState(p, { version: 'effect-execution/2', clockId })` 显式选择，创建 `effect-state/2`。clockId 是稳定语义 ID，不是运行时句柄。state2 不得交给旧版本分支，state1 不得隐式接受新时钟或新事件字段。
- 复用同一准备定义、cue 专属槽选择、输出构造、有限命令计划和 apply 边界；版本分支负责数据与调度差异。不得复制另一套引擎、线程、音频服务、游戏名称分支或本地后备调度器。

## 显式 API 与数据

`p` 仍是 `prepareEffect(sourceHash, definition, binding)` 返回的只读 prepared owner。v2 沿现有函数增加显式时钟参数：

```ts
type EffectExecution = {
  version: 'effect-execution/2';
  clockId: string;
};
type EffectClock = {
  version: 'effect-clock/1';
  id: string;
  tick: number;
  paused: boolean;
};
type EffectEvent2 = {
  version: 'effect-event/2';
  position: EffectVector;
  normal: EffectVector;
  intensity?: number;
  audioDelays?: { cueId: string; additionalTicks: number }[];
  omitCues?: string[];
};
type EffectKind = 'burst' | 'voice' | 'light';
type EffectClearPolicy = {
  cancelPending: EffectKind[];
  stopActive: EffectKind[];
};

effectState(p, execution);
enqueueEffect(c, state2, p, event2, clock);
triggerEffect(c, state2, p, event2, clock);
advanceEffect(c, state2, p, clock);
cancelEffect(c, state2, p, sequence, clock);
clearEffect(c, state2, p, clock, policy?);
pendingEffectCues(c, state2, p, clock, kind);
```

- 新对象只接受上述已声明字段；版本、ID、类型、有限值、重复、未知 cue/kind 与预算错误明确拒绝。position、normal、intensity 沿原范围、正规化和强度夹取语义；不改变固定 normal 偏移、作者 offset 或音量／灯光参数。
- `audioDelays` 只允许源中已有音频 cue；最多16条且 cueId 唯一。additionalTicks 为0–600整数。每条实际音频延迟为源 delayTicks 加追加值，其和也不得超过600。
- 执行事件 horizon 保守取 `source.durationTicks + maxAdditionalAudioDelay`，无追加时 max 为0；总值不得超过4200。宿主原完整音频验证已保证原音频结束不晚于 source.durationTicks，此保守上界无需 guest 猜测解码长度。延长的是事件调度 horizon，不能延长任何粒子或点光的原始寿命。
- `omitCues` 只允许已知、唯一的源 cueId，最多36条。省略选择只遗漏本次事件相应 cue，不修改定义或槽。即使选中遗漏，其附带延迟和全部其它字段仍须完整验证，不能用遗漏绕过准入。
- `pendingEffectCues` 验证同一 prepared、state2、时钟和 kind 后，返回该 kind 尚未发出、未遗漏、未取消的 cue 数；这是语义计数，不是槽索引或外部声音状态。查询不得发出命令、推进进度或改写 state。

## 双时钟和 Runtime 映射

- `c.tick` 始终是真实 GameContext Tick。EffectClock 仅表示调用方拥有的语义调度时钟；不得伪造 context、读取墙钟／呈现帧，或把语义 tick 直接写到原生 burst.startTick。
- state2 的 lastTick 与 clock 保存最近一次操作采样的真实 Runtime Tick、语义时钟身份／tick；另保存 `lastDrain: { runtimeTick, clockTick } | null`，表示最后一次完成 drain 的独立锚点。首次调用建立所需锚点；恢复后使用存档锚点，不能把当前值当成全新起点掩盖倒退或补发。
- tick 为非负安全整数，沿原 MAX_TICK=2147483646 上限。clock.id 必须等于执行选择的 clockId；真实或语义 Tick 倒退、身份变化、非法 paused 或数值明确拒绝。
- 当前 clock.paused 为 true 时，语义 tick 相对已有锚点不得增加。live 调用要求 `0 <= deltaClock <= deltaRuntime`。同一 Runtime Tick 允许切换 paused，但语义 tick 必须相同；同 Tick 多次调用不得重复发出已经终结的 cue。
- paused 停止 pending cue 调度，不隐式停止已发输出。已有 burst 和 active light 仍以真实 Runtime Tick 计龄；已提交声音仍由原音频所有者处理。暂停视觉／声音必须使用明确 clear policy，不能把暂停调度描述为冻结 Renderer 或外部音频。
- cue 的语义到期值由事件触发语义 tick 与该 cue 实际 delayTicks 推导，使用 checked 范围校验。到期恰好等于当前 clock.tick 时，明确映射到当前 `c.tick`。
- 迟到音频 cue 明确计 omitted，不 seek、不延迟重启、不补播。
- 迟到视觉 cue 从 lastDrain 与该事件触发记录中选择较晚的已知锚点；以该锚点至当前采样的增量计算，只有 `deltaClock == deltaRuntime` 且 due 不早于锚点语义 tick 时才允许映射到 `c.tick - (clock.tick - due)`。映射后的 Runtime Tick 及原生 `startTick = dueRuntimeTick + 1` 仍须满足原范围。条件不成立而需要迟到视觉映射时，在任何 SDK 写入前以 `COMPOSITE_EFFECT_CLOCK_MAPPING_AMBIGUOUS` 拒绝，不能插值或猜测暂停发生的位置。due 恰等当前 clock.tick 时仍直接映射当前 c.tick，不依赖迟到映射。
- enqueue、cancel、clear 不更新 lastDrain，不能因无 drain 的操作覆盖最后已知映射锚点。advance 或 trigger 完成 drain 后才更新 lastDrain；paused advance 不发 pending cue，但仍可维护已发 light 的真实 Tick 年龄。
- cue 按语义到期 tick、事件 sequence、源 cue order 排序。槽独占和最近使用记录仍按真实 Runtime Tick；不同语义 clock 值不产生同一实际 Tick 的额外槽容量。

## 进度、取消和保存

- state2 每个待处理事件保存 sequence、真实 `triggerTick`、语义 `triggerClockTick`、捕获 position/normal/intensity，以及每个源 cue 的 `delayTicks` 和 `status: pending | issued | omitted | cancelled`。cue 集合与固定 prepared 一一对应，不能借局部清理重排源或丢掉尚未到期的音频。
- 单一 `nextCue` 前缀不能表示动态音频排序和局部取消，不得用其伪装 state2。保存的实际 delay、状态和时间范围须重新验证；源／绑定／clock 不符、缺 cue、额外 cue、重复或非法终态均明确拒绝。
- `enqueueEffect` 是仅 v2 的显式两阶段入口，返回 sequence 或容量遗漏时的 null；完整验证后只入队／发布候选状态，不发 SDK 输出，不隐式 drain。已入队 cue 允许 due 小于或等于当前 clock.tick，不能把“已到期”当成“已发出”，也不能因此拒绝合法保存态。
- trigger2 仍是即时 enqueue 加 drain，在当前非暂停调用中处理已经到期的 cue，不能依赖调用方随后一定调用 advance。所有新事件可以先 enqueue，再一次 advance 统一有序 drain；同 Tick 两阶段调用和 JSON 保存恢复不能重复命令。pending 超限沿原明确遗漏语义，不改变伤害、任务或攻击判定。
- `cancelEffect` v2 只取消指定事件尚未发出的 cue；不撤回已经提交的粒子、点光或声音，不伪称外部 I/O 回滚。事件全部 cue 终结后退休，已发点光的有限 owner 仍按原寿命处理。
- clear policy 的两个数组分别表达取消 pending kinds 与停止 active kinds，类型集合均须唯一。未传 policy 表示两者都包含全部三种 kind，与全量清理一致；显式空数组表示该部分无操作。
- 停 burst 写原 startTick=-1；停 light 写 intensity=0 并退休相应 active owner；停 voice 走原 stop 命令。清理必须保留真实 Tick 的槽使用记录，不能通过 clear→trigger 在同 Tick 重用刚使用的槽。
- Beach 暂停的组合是取消 pending burst/light、停止 active burst/voice/light，同时保留 pending voice；语义时钟停留，恢复后按同一 due 值执行一次。重开／终局使用全量清理。未来声音保留不等于已播放声音可以撤销。
- state2 是普通 getState/setState 的 JSON 状态；保存双时钟、per-cue 进度、源／绑定 pins、有限槽状态与事件捕获值。它不替代独立粒子历史存档合同，不新增宿主存档格式或声音重放机制。

## 原预算和失败边界

- 保留源256KiB、state64KiB、16个burst槽／16个voice槽／4个light槽、64个pending事件及既有每 emitter／场景粒子容量。新增进度和时钟字段计入原 JSON 字节、深度和节点上限，不另开未计账状态。
- 一个计划仍最多256条 write 和256条 audio，各命令 JSON 预算64KiB；计数器、时间相加、归一化结果和所有输出先检查有限值及溢出。缺少 writeBatch/controlAudio 不能静默降级。
- 验证／排程在独立候选状态上完成，确认整份下一状态与命令计划合法后才执行 SDK 调用。任一输入、状态、时钟、映射或预算错误必须无 SDK 写入且原 state 不变。
- SDK 写入或音频命令失败仍向上抛出并把本地 state 标记 failed；后续调用拒绝继续。已提交组件或外部音频不能由 recipe 宣称撤销，沿原失败会话边界处理。
- Beach bomb 与 shell 共用一个 heavy prepared/state 和原4burst／4voice槽。game 用经验证的 pending voice 数加原 naval reports 数，维持合计最多32条报告；满额时仅遗漏新声音 cue，视觉事件继续按原规则处理。保留原 support 同 Tick 先对全部新 report 做32容量准入、末尾才排出旧 due report 的顺序，采用 enqueue 后统一 advance；不能为腾容量提前 drain 或改变到期语义。不得再加独立 heavy 音频队列、扩大原64 visual pending／32 report预算或更改 naval 音量／距离参数。

## 定向检查和真实采用门槛

- 原 v1 全部配方检查和断言保留并复测；新版本选择、错误交叉版本、源／绑定／clock身份、严格JSON、预算和命令失败均须有零写入或 failed 状态的准确断言。
- 新增动态延迟导致 cue 顺序改变、距离公式边界、同 Tick 多触发／clear独占、clock暂停／恢复／同Tick切换、倒退／超速／模糊迟到映射、迟到音频遗漏及点光真实Tick寿命检查。两阶段检查须覆盖已 due 的合法 queued 状态、先容量准入后 drain 的顺序、enqueue/cancel/clear 不覆盖 lastDrain，以及真实 trigger 锚点晚于 lastDrain 的映射。
- 覆盖部分视觉发出后局部清理、保留未来音频、JSON存档恢复后同输入继续且只发一次、取消单事件与全量重开；验证64事件、64KiB状态、256命令及共享32报告边界，不削减旧断言以过检。
- 真实 Beach 采用仍是本切片必需纵切：通过完整作者候选和原 ChangeSet 审核／确认，复用原四层和WAV及既有槽；保留伤害、弹道、地形、海军和攻击决策，迁移后删除 heavy 对应本地 pending/reports 调度。不能仅凭新配方纯检查称游戏已迁移。
- 普通 Player／Studio 必须检验战斗触发、距离声音时序、smoke+6、暂停前后局部清理、重开／终局、保存恢复（若该工程已选择支持）、同槽竞争、可靠音频交付和退出回收。源图、实际画面、音频命令／消费与实际听音分别记录，缺失明确未捕获。
- 本合同不授予性能A/B、稳定60Hz、物理输入到显示、实际听音或完整C11资格；保留历史失败、来源绑定和C04/C10独立欠账，不以本步重跑无关窗口。
