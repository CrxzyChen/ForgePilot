> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# R14：物理、角色运动与导航

日期：2026-10-01。计划身份 `r14-physics-navigation/1`。**选定物理/角色/导航功能、接线及参考CPU/工作量/生命周期资格通过，6/6；整帧与整套引擎性能资格仍待R18。** 已纳入 R11–R18 功能施工 Goal；发布仍未授权。

## 交付范围

- 2D/3D刚体、碰撞体、传感器、层过滤、查询与稳定碰撞事件。
- 角色胶囊移动、滑移、斜面和地面状态。
- 有限场景导航生成/加载、路径与跟随、动态障碍、取消与失败。

映射能力：B05, B06。归属域：physics, navigation, engine-runtime, compiler, player。前置轮次：R13；不是重复实现整个引擎，已有功能须按当前SDK/后端和同修订证据核对复用。

## 固定任务与依赖

| ID | 任务 | 前置项 |
| --- | --- | --- |
| P78-01 | 能力合同与交付边界 | R13 |
| P78-02 | 中立夹具、失败基线与测量预算 | P78-01 |
| P79-01 | 基础物理与角色移动 | P78-02 |
| P79-02 | 导航数据、路径与跟随 | P78-02, P79-01 |
| P80-01 | SDK、两端宿主与人工/AI接线 | P79-01, P79-02 |
| P80-02 | 整轮功能与性能验收 | P80-01 |

## 夹具、性能与验收

固定中立夹具初始规模：

```json
{
  "id": "neutral-motion-v1",
  "bodies2d": 256,
  "bodies3d": 256,
  "characters": 32,
  "navigationAgents": 64,
  "obstacleChanges": 16,
  "ticks": 600,
  "seed": 1401
}
```

精确子集与预算已冻结于 [物理导航合同](../design/R14-PHYSICS-NAVIGATION-CONTRACT.json)。两个独立世界各256刚体；3D世界含32手动角色、64导航代理及16物理障碍，保留全部规模。当前导航和角色只支持选定3D后端。120热身+600测量Tick、三次重复、1/4/8批次及诊断启停完整存档状态一致；不可变失败基线单列持续接触通知、场景弹性系数准入和会话计数器缺口。失败基线只验收诚实记录，不授予功能或性能资格；后续不得静默改变规模或预算。

本轮固定6项、24案例，案例身份与逐项可观察结果见 [验收标准](../testing/ROUND-14-CRITERIA.md)。合同、基线、物理/角色及导航runner各4案例通过，接线及整轮runner四案例通过，选定24案例完成；整轮命令为 `node scripts/engine/check-p80-acceptance.ts`；规划检查命令只检查文档/依赖/状态，不执行功能验收。合同/不可变基线命令为 `node scripts/engine/check-p78-contract.ts` 和 `node scripts/engine/check-p78-baseline.ts`，物理/角色验收为 `node scripts/engine/check-p79-physics.ts`。初始Release失败基线三次重复最大Tick P95：2D 1.1151ms、3D 2.8868ms，属于历史CPU基线，不证明后续实现或整帧资格。

P79施工的内容扩展已单独冻结于 [物理内容/2](../design/R14-PHYSICS-CONTENT-V2.json)：Game SDK仍为唯一`game-sdk/2`，显式`native-scene-physics/2`编译为私有`native-physics/4`，每层必填有限`restitution`（0–1），并产生独立`core:physics-contact-stay`。原始/1合同、断言和不可变失败基线保留；P78的初始缺口断言读取已校验哈希的基线源，不要求后续施工永远保持缺实现。

持续接触读取驻留求解器的接触/交叠图，保留休眠接触；同Tick有变化的pair不重复发stay，开始/结束先发，stay按语义ID排序。遍历成本随候选pair增长，可能随刚体数平方增长，不宣称常数耗时。求解器集合上限4096与运行时共享256事件/1048576计费字节分别约束；超限明确失败并隔离已推进求解器的会话，禁止静默截断。接触模式纳入执行修订，完整恢复复用已有窄相图。

定向`node scripts/engine/check-r14-content-v2.ts`已通过3个部分验证：两种维度的普通256刚体项目准入/系数负例/描述发现，真实Rust接触/超限/保存测试，以及Debug SDK与Player消费、2D实际弹跳和传感器进出、持续接触、完整保存后32Tick续跑状态一致。当前证据为`artifacts/engine-functional/R14/content-v2/run-BOy2GV/result.json`，范围`PARTIAL_IMPLEMENTATION_NOT_ACCEPTED`。独立角色runner已在完整256刚体/32角色世界验证地面、滑移、跳跃、20度爬坡与60度阻挡，SDK批次1/8及Release Player状态匹配；修复了实际胶囊斜面扫描的初始GJK退化漏撞，失败证据、局部依赖来源和修复边界保留于施工状态。内容Schema允许的唯一新增枚举按 [显式合同演进登记](../design/ENGINE-CONTRACT-EVOLUTION.json)核对前后哈希与精确结构差分；R10原Schema身份保持可验。

接触工作量扩展冻结于 [计数合同](../design/R14-CONTACT-WORK-CONTRACT.json)：仅显式宿主诊断且选定内容/2时发送独立`native-contact-work/1`，记录实际接触图候选遍历、完整集合返回和成功事件发出；默认不发送，不改变既有backend DTO或Guest SDK，也不进入权威存档。真实120Tick SDK测试已验证两维度、批次1/8、诊断启停完整编码存档一致及原始请求重试不重新计数，严格拒绝非法或非请求计数回执。完整求解器存档恢复会按实际驻留接触图校验stay，拒绝幽灵pair、错误sensor和重复事件。查询/编译/权限/命令预算负例也已按256刚体实际验证，失败不应用意图，失败会话不可继续。

Player工作量/步骤计时与实际进程采样分别冻结于 [motion合同](../design/R14-PLAYER-MOTION-WORK-CONTRACT.json) 和 [process合同](../design/R14-PLAYER-PROCESS-WORK-CONTRACT.json)，默认不启用。真实进程CPU、当前工作集和系统寿命峰值最多读取两次，采用隐藏固定系统命令、有界输出及五秒超时清理，不引入Guest时钟或公开进程句柄。原定120预热+600测量、两维度各三次的Release Player预算已取得部分通过证据；完整存档及后续执行一致。真实窗口夹具保持所有物理对象，只加两个渲染对象，验证120次投递按键及一次投递失焦释放的可见结果和实际应用审计；不代表物理键盘、前台焦点抢占或光子延迟。

斜面修复及工作量实现前的14次Release测量保留为历史证据`artifacts/engine-functional/R14/content-v2-hot/run-AvMetC/result.json`，不能用于当前源码验收；当前修订测量、原始样本与未完成项统一见 [施工状态](../design/R14-IMPLEMENTATION-STATUS.json)。正式物理/角色验收已逐一核对当前源与原始产物，四案例通过于`artifacts/engine-functional/R14/P79-01/run-8Qhasb/result.json`，物理项的最新复验路径以机器计划为准。导航正式四案例通过于`artifacts/engine-functional/R14/P79-02/run-cZ1fXD/result.json`，接线正式四案例通过于`artifacts/engine-functional/R14/P80-01/run-H2cq2j/result.json`，整轮四案例通过于`artifacts/engine-functional/R14/P80-02/run-Joqszx/result.json`，交付为6/6；仅冻结CPU/工作量/驻留/原生存档及两端生命周期范围完成，整帧资格未完成。导航覆盖普通64代理到达、区域外/不可达、取消/重定目标、完整保存及原规模预算，交叉受阻任务明确失败。原始交叉全部64到达仍失败且未验收；不宣称人群避让或自动登记动态碰撞体。

## 开发责任与AI闭环

遵循ADR0028/0029：世界拥有状态，guest拥有VM和基础绑定，runtime安装后端适配器，Player消费运行库DTO；Game IR保持创作权威。人工与AI共用语义命令/权限/审批/事务，不参与每Tick调度。每个能力交付同时包含编译准入、公开SDK或原生消费、两端宿主、诊断、取消/失效、适用保存重建及模板指令。未实现端口不可用，禁止假成功。

SDK与内容语义变更须显式版本化；不兼容历史SDK，不恢复旧源码入口。缓存必须定义归属、键、版本、容量、失效和回收；全量维护仅在有地址/预算的显式触发下允许。组件、求解器及外部I/O恢复分别说明，失败会话隔离保持。

## 非目标与完成规则

- 只实现本轮冻结子集；旧实现逐项复用，当前partial/NOT_BOUND不继承为PASS。
- 背包/战斗/剧情/胜负等游戏业务规则不进入引擎。
- 功能、工作量、参考硬件和真实交互证据分别验收；不把headless当GPU/设备资格。

性能验收不得删内容、跳Tick、改变玩法速度或静默降低目标；缺原始样本、必测失败/忽略均不能完成。规划/文档和旧PASS不计功能完成；证据通过后再更新看板，负责人确认单列。

[Checklist](ROUND-14-CHECKLIST.md) · [总规划](ENGINE-FUNCTIONAL-ROUNDS.md) · [机器计划](../design/ENGINE-FUNCTIONAL-PLAN.json) · [实际框架入口](../ENGINE-FRAMEWORK-WORKFLOW.md)
