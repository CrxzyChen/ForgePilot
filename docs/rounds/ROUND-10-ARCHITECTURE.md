> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# Round 10：框架结构与依赖整理

日期：2026-09-30。计划身份：`r10-architecture/1`。状态：框架整理和适用迁移验收已完成，**15/15**；负责人确认单列，不自动宣称产品能力达标。

本轮按 ADR 0028 和 ADR 0029 整理真实目录、内部命名、依赖、测试及AI开发指令。已清理的工程是施工输入；规划文档完成不等于实现完成。旧轮次规划与下载入口退出当前工程，仅在本地恢复目录保留快照，既有代码的有效验证仍按其实际修订和范围使用。

## 范围与非目标

保留Game IR创作权威、唯一 `Game SDK` / `game-sdk/2` / `@aigame/sdk` / `GameContext`、`game-runtime` 和 `ai-game-player`。不兼容历史SDK，不保留旧内部模块转发。普通模板、语义工具和独立Player继续使用同一运行语义实现。

本轮模式为 **FRAMEWORK_ONLY**：只做模块归属、目录与内部命名、依赖边界、内部扩展接口、构建接线、架构门禁、测试组织及AI开发指令。现有功能只迁移和回归，不新增或补齐引擎功能、SDK公开API、算法、玩法、画面/音频/UI效果，也不改变SDK、项目或协议语义。

允许声明内部接口和未实现扩展点，但不得注册为可用或通过假实现返回成功。现有能力缺口和功能缺陷登记为 `DEFERRED`，由后续轮次处理；R10只修复本次结构迁移引入的回归。架构依赖检查器和构建接线属于框架治理，可以在本轮实施。

不建设性能计数器或采样工具，不做性能优化、性能达标、GPU/窗口资格或发布安装。保留ADR0027的结构约束：拆分不能增加每Tick进程/JSON边界、整世界复制或第二份运行世界；现成计数可用于回归观察，不成为新增性能建设任务。

## 目标目录（按逐项证据落位）

```text
sdk/game-sdk/              唯一SDK源；模板安装副本
schemas/                   创作与运行Schema权威
crates/engine-core/        稳定ID、类型、诊断与预算
crates/engine-world/       常驻组件、索引、层级与生命周期
crates/engine-script-quickjs/  沙箱与SDK绑定
crates/engine-runtime/     顺序Tick编排和game-runtime程序
crates/player/             独立窗口、GPU、音频与资源呈现
crates/{physics,navigation,animation,ui}/  通用计算后端
studio/contracts/          无编辑器依赖的共享类型
studio/compiler/           项目准入与编译
studio/runtime-host/       进程、Worker、输入与会话
studio/presentation/       已提交结果的呈现适配
studio/{project,workspace,commands,capabilities,server,electron}/  保留各自职责
fixtures/{authoring,engine}/  按用途隔离的中立夹具
tests/                     按契约、编译、世界、脚本、宿主、呈现、事务组织
```

SDK唯一声明与描述数据源已归位到 `sdk/game-sdk/`，模板从该声明安装项目副本。P65-01已通过三预设创建/编译/执行/重开/Player链路与知识资源初始化回归；公开SDK声明字节保持一致。SDK、契约、编译器、Studio三层和Rust拆分已按逐项证据验收；最终门禁和报告按机器计划推进。

## 固定阶段

| 阶段 | 范围                      | 固定验收项             |
| ---- | ------------------------- | ---------------------- |
| P64  | 归属、依赖与结构基线      | P64-01, P64-02, P64-03 |
| P65  | SDK、契约与编译           | P65-01, P65-02, P65-03 |
| P66  | Studio 宿主、呈现与控制   | P66-01, P66-02, P66-03 |
| P67  | Rust 世界、脚本与运行编排 | P67-01, P67-02, P67-03 |
| P68  | 门禁、开发规范与整轮验收  | P68-01, P68-02, P68-03 |

按机器计划的 `dependsOn` 施工，首项 `P64-01`。每项先固定产物、案例和证据；每批先运行针对性检查，跨运行/协议边界扩大确定性、恢复和隔离验证，末项才做整轮检查。

## 关键拆分规则

世界管理状态和访问端口，QuickJS管理VM与受控调用，运行编排层拥有顺序Tick和提交。Player消费运行库的已提交结果；Studio的Node负责编辑、编译、工具和宿主编排。拆分不得增加每Tick进程往返、整世界复制或JSON读写；不能用删内容、少跑系统、跳Tick或关闭校验制造通过。

`engine-core`只收稳定类型和契约；不成为杂项容器。控制面、authoring、工具与底层Game IR服务都须列入P64-01逐文件归属，现有 `engine-mcp` 和隔离回归库不能因未列在示意图就失去归属。允许依赖矩阵是上限，不要求引入无必要依赖。

公共SDK品牌保持；内部 `native_*` 名按职责迁移，不做机械全文替换。内部协议标签、错误码、检查点版本和字段语义保持；需要改变运行语义的工作登记到后续轮次。生成副本与创作源区分；废弃源码路径的import、Cargo成员、脚本和构建引用必须一起更新。

## 验收与工作方式

[Checklist](ROUND-10-ARCHITECTURE-CHECKLIST.md)、[逐项标准](../testing/ROUND-10-ARCHITECTURE-CRITERIA.md)、[进度规则](../testing/ROUND-10-ARCHITECTURE-BOARD.md)与[机器计划](../design/R10-ARCHITECTURE-PLAN.json)使用同一15个ID。

15项runner已实施，50个适用框架/迁移案例逐项通过；实际命令和模块入口见 [框架开发方法](../ENGINE-FRAMEWORK-WORKFLOW.md)。源码身份映射、原有忽略和F03既有失败分别登记，不计能力通过。后续功能建设必须另立计划。

P64冻结的是结构、现有能力/缺口、测试身份和既有失败基线。每项施工须使用机器计划允许的 `workKind`，验证范围固定为 `STRUCTURE_AND_EXISTING_BEHAVIOR`；不能为了达到迁移验收而补功能。受影响的既有行为做同输入回归，结构负例明确失败；迁移新增失败不能冒充既有缺陷。缺失能力只登记，必测结构与迁移回归仍不能跳过。

每个主要域维护简短AGENTS：职责、允许依赖、禁止行为和真实检查入口；共享项目技能维护模板源并验证初始化资源。本次新Goal已授权按P64–P68施工，只做框架；不恢复旧Goal或旧进度。

P64已生成逐文件归属、当前构建入口、共享符号与端口归属、测试源身份映射和源码恢复快照。已有缺口登记在 `docs/testing/R10-ARCHITECTURE-DEFERRED.json`；实际证据见 `docs/testing/ROUND-10-ARCHITECTURE-ACCEPTANCE.md`。静态测试身份不是运行通过，目标目录仍按后续验收逐项落位。
