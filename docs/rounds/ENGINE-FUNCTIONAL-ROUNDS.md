> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# 引擎功能建设：R11–R18

身份 `engine-functional-r11-r18/1`。**8轮、24阶段、48项、192案例；正式验收33/48，R16为3/6。** R16继续收尾；R17已获准独立施工，正式0/6及依赖不变。R11–R15保留原限定范围记录，共享源码与SDK变化须重核，当前全局规划检查存在旧证据哈希失败。历史Rust忽略及其后续实际执行按各自来源范围审查，不自动继承当前资格。R18物理输入/光子/稳定FPS/长时资格未完成。R10历史框架15/15独立；不自动安装发布。

2026-10-11 负责人要求修正验收方案，未来剩余项采用[验收方案 v2](../testing/ENGINE-ACCEPTANCE-POLICY-v2.md)。保留原任务/案例/依赖与历史结果，预算分类及测量方法按版本修订，方案校验不计功能或性能通过。

## 轮次与依赖

| 轮次 | 建设范围 | 能力 | 阶段 | 前置 |
| --- | --- | --- | --- | --- |
| [R11](ROUND-11-RUNTIME-FOUNDATION.md) | 运行基础、脚本 SDK 与调度 | B01, B02, B03 | P69–P71 | R10 |
| [R12](ROUND-12-SPACE-RESOURCES.md) | 空间、变换与资源生命周期 | B04, B09 | P72–P74 | R11 |
| [R13](ROUND-13-SCENE-PERSISTENCE.md) | 场景、存档与运行生命周期 | B12 | P75–P77 | R12 |
| [R14](ROUND-14-PHYSICS-NAVIGATION.md) | 物理、角色运动与导航 | B05, B06 | P78–P80 | R13 |
| [R15](ROUND-15-RENDER-ANIMATION.md) | 渲染、镜头与角色动画 | B07, B08 | P81–P83 | R14 |
| [R16](ROUND-16-GAME-UI-AUDIO.md) | 游戏 UI、文本与音频 | B10, B11 | P84–P86 | R15 |
| [R17](ROUND-17-STUDIO-AI-DELIVERY.md) | Studio 创作、AI 工具与开发交付 | B13 | P87–P89 | R16 |
| [R18](ROUND-18-ENGINE-QUALIFICATION.md) | 整体验收、性能资格与开发规范 | B13 | P90–P92 | R17 |

R11运行基础先行；R12/R13形成空间、资源及持久化基础；R14/R15接入运动与画面；R16完成UI/音频；R17统一Studio/AI开发交付；R18完成综合资格。每轮从合同/基线和冻结预算开始，再做原生功能、SDK/两端/人工AI接线及整轮验收。阶段顺序不等于工期估算，不承诺日期。跨轮解除依赖须版本化重排计划，不能临时跳过底层验收。

## 性能和AI贯穿建设

R11开始建立计数与性能归因；各轮负责自己的增量/驻留/失效/预算和真实宿主验证。R18汇总固定参考机、普通SDK样例与长期运行资格，不把前七轮的通用优化推迟。720p/60Hz、整帧P95≤16.7ms、输入到可见P95≤100ms仍是未资格候选目标，参考硬件与适用规模必须先冻结。

每轮同步提供人类编辑和AI语义工具、Schema/SDK准入、权限与事务、诊断、取消和模板知识；R17统一体验，不把AI可用性推迟至最后。AI不进入Tick，不直接操作内部句柄。

## 当前状态与操作

R11–R15各6项24案例有各自限定范围验收记录；R16合同、基线和UI三项已验收，音频和P86尚未正式通过。第二真实音频输出按负责人要求暂缓，R17独立施工见[当前记录](../testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json)，不等于解除前置依赖。R18尚未验收。两端处理、主GPU、语义输入至合成像素和驻留预算不等于稳定60FPS或物理输入/光子资格。新能力与跨轮组合仍须各自验收，失败、忽略和负责人确认不自动计成功。

```text
npm run sync:engine:board-docs
npm run check:engine:acceptance-policy
npm run check:engine:planning
npm run check:engine:board-ui
```

命令不实现功能、不构建安装包、不触发第三方服务。功能施工 Goal 已创建；当前按依赖推进。最新证据路径以机器计划各任务的evidence为准；历史回执保留且不能替代当前源码验证。

[机器计划](../design/ENGINE-FUNCTIONAL-PLAN.json) · [公共证据规则](../testing/ENGINE-FUNCTIONAL-ACCEPTANCE.md) · [能力边界](../design/ENGINE-CAPABILITY-SCOPE.md) · [性能契约](../architecture/0027-framework-owned-runtime-performance.md)
