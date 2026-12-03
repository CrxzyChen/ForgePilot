> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# R17：Studio 创作、AI 工具与开发交付

2026-10-17：**P89-02-C1 整轮功能验收已通过限定范围核验**；前五项20个原始案例全部通过，0失败、0必测忽略。当前证据包含139个底层门禁案例、18项实际GUI审阅断言，以及22项损坏证据拒绝检查；其中受共享源码变化影响的56项审批、取消与恢复边界已补验。R17原案例范围记录 **23/24**，剩余 **P89-02-C2 工作量与性能资格**。当前验收与后续执行顺序见 [独立施工状态](../testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json) 和 [交付队列](../testing/ENGINE-DELIVERY-QUEUE-v1.json)。正式仍为 **0/6**、总进度 **33/48**；R16依赖、完整性能与负责人确认未完成。

原C3证据审计、C4六类能力／五层交付报告及191份历史失败记录继续保留。当前功能结果不改写历史失败，不建立求解器或外部I/O回滚保证，也不代替真实DPI、音频设备、GPU、完整帧和输入延迟资格。

见[交付矩阵](../testing/R17-CURRENT-DELIVERY-MATRIX.json)、[开发指南](../testing/R17-DEVELOPER-DELIVERY-GUIDE.json)及[核验记录](../../artifacts/engine-functional/r17-final-delivery/verified-9t4gw_tt/record.json)。

日期：2026-09-30；状态更新：2026-10-11。计划身份 `r17-studio-ai-delivery/1`。**已获准独立施工，正式验收0/6；完整性能资格 NOT_RUN。** 已纳入 R11–R18 功能施工 Goal；发布仍未授权。

未来验收采用[验收方案 v2](../testing/ENGINE-ACCEPTANCE-POLICY-v2.md)。已有合同、基线、创作与诊断实施证据见[独立施工记录](../testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json)。容量、分页及资产分离的实际支持范围见下列交付矩阵与版本化实施证据；不把规划目标或历史执行直接当作当前整轮交付。原正式前置依赖与案例不变。

## 交付范围

- 统一场景/Prefab/组件、物理/导航、材质/动画、UI/音频创作入口。
- 人工与AI共享查询、提案、校验、授权事务、审计和源文件恢复。
- 按需诊断/轨迹、性能归因、回放、模板知识、构建与能力报告。

映射能力：B13。归属域：contracts, compiler, control, runtime-host, presentation, studio-electron, player。前置轮次：R16；不是重复实现整个引擎，已有功能须按当前SDK/后端和同修订证据核对复用。

## 固定任务与依赖

| ID | 任务 | 前置项 |
| --- | --- | --- |
| P87-01 | 能力合同与交付边界 | R16 |
| P87-02 | 中立夹具、失败基线与测量预算 | P87-01 |
| P88-01 | 人工与AI共享能力创作 | P87-02 |
| P88-02 | 诊断、回放与独立构建 | P87-02, P88-01 |
| P89-01 | SDK、两端宿主与人工/AI接线 | P88-01, P88-02 |
| P89-02 | 整轮功能与性能验收 | P89-01 |

## 夹具、性能与验收

固定中立夹具初始规模：

```json
{
  "id": "neutral-authoring-journey-v1",
  "presets": [
    "2d",
    "3d",
    "mixed"
  ],
  "changesPerPreset": 8,
  "journeyCycles": 3,
  "seed": 1701
}
```

首阶段冻结具体Schema/API子集、支持后端、CPU/内存/队列/工作量阈值与采样方法。未决定值是前置交付任务，相关实现不得绕过；失败基线只要求诚实记录，不要求尚未实现功能先通过。性能计数、失效和两端验证随本轮功能实施，不延期到R18；R18执行整套参考硬件和组合旅程资格。

本轮固定6项、24案例，案例身份与逐项可观察结果见 [验收标准](../testing/ROUND-17-CRITERIA.md)。正式案例仍NOT_RUN；已有独立施工runner和限定证据另记，尚未适配v2的runner不能提供新方法的资格。规划检查命令只检查文档/依赖/状态，不执行功能验收。

## 开发责任与AI闭环

遵循ADR0028/0029：世界拥有状态，guest拥有VM和基础绑定，runtime安装后端适配器，Player消费运行库DTO；Game IR保持创作权威。人工与AI共用语义命令/权限/审批/事务，不参与每Tick调度。每个能力交付同时包含编译准入、公开SDK或原生消费、两端宿主、诊断、取消/失效、适用保存重建及模板指令。未实现端口不可用，禁止假成功。

SDK与内容语义变更须显式版本化；不兼容历史SDK，不恢复旧源码入口。缓存必须定义归属、键、版本、容量、失效和回收；全量维护仅在有地址/预算的显式触发下允许。组件、求解器及外部I/O恢复分别说明，失败会话隔离保持。

## 非目标与完成规则

- 只实现本轮冻结子集；旧实现逐项复用，当前partial/NOT_BOUND不继承为PASS。
- 背包/战斗/剧情/胜负等游戏业务规则不进入引擎。
- 功能、工作量、参考硬件和真实交互证据分别验收；不把headless当GPU/设备资格。

性能验收不得删内容、跳Tick、改变玩法速度或静默降低目标；缺原始样本、必测失败/忽略均不能完成。规划/文档和旧PASS不计功能完成；证据通过后再更新看板，负责人确认单列。

[Checklist](ROUND-17-CHECKLIST.md) · [总规划](ENGINE-FUNCTIONAL-ROUNDS.md) · [机器计划](../design/ENGINE-FUNCTIONAL-PLAN.json) · [实际框架入口](../ENGINE-FRAMEWORK-WORKFLOW.md)
