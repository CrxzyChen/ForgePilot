> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# Round 10 当前源码与职责

计划身份 `r10-architecture/1`。主体模块已落位；逐项验收以机器计划为准。完整移动来源保留在 `docs/design/R10-SOURCE-RELOCATIONS.json`，原始身份不是当前代码入口。

| 当前源码 | 职责 | 验收项 |
| --- | --- | --- |
| `sdk/game-sdk/` | 唯一SDK声明和操作描述；模板安装副本 | P65-01 |
| `schemas/`、`studio/contracts/` | 创作与运行协议、共享DTO及端口 | P65-02 |
| `studio/compiler/` | 项目准入、模块与资源编译、运行包 | P65-03 |
| `studio/engine-math/`、`studio/resource-validation/` | 既有纯数学、资源解析与校验 | P65-03、P66-02 |
| `studio/runtime-host/` | 进程、Worker、输入队列、会话和回执 | P66-01 |
| `studio/presentation/` | 已提交状态到Studio画面、UI及音频状态的投影 | P66-02 |
| `studio/workspace/project-session-service.ts`、`session-host-service.ts`、`runtime-session-worker.ts` | 控制层安装会话端口、Worker入口和投影工厂 | P66-01、03 |
| `studio/commands/`、`studio/server/`、`studio/workspace/`、`studio/capabilities/` | 人工/AI命令、权限、事务、审计和编排 | P66-03 |
| `crates/engine-core/` | 基础类型、执行DTO、错误和物理姿态值 | P67-01 |
| `crates/engine-world/` | 常驻组件、类型校验、层级、索引、生命周期和查询 | P67-01 |
| `crates/engine-script-quickjs/` | GuestVm、模块加载、沙箱和基础世界SDK绑定 | P67-02 |
| `crates/engine-runtime/` | 顺序Tick、提交、检查点、会话、后端SDK接线和game-runtime程序 | P67-03 |
| `crates/player/` | 独立宿主和呈现；玩法调用同一运行库 | P67-03 |
| `crates/{physics,navigation,animation,ui}/` | 既有通用计算后端 | P67 |
| `crates/engine-world/src/`中的单元测试 | 不依赖VM的原有世界案例 | P67-01 |
| `crates/engine-runtime/src/retained_world_tests/` | 使用真实guest/world/后端的原有跨域案例 | P67-01、02 |
| `fixtures/engine/runtime/` | 四份字节不变的中立引擎夹具 | P68-02 |
| `scripts/check-r10-architecture-*.ts` | 框架及迁移检查；不承担功能建设 | P64–P68 |
| 主要域`AGENTS.md`与`docs/ENGINE-FRAMEWORK-WORKFLOW.md` | 权责、真实入口、针对性命令及证据使用方法 | P68-02 |

旧 `studio/runtime` 和 `crates/script-host` 源码不作为转发入口保留。现有错误码、协议、SDK版本和算法保持；未实现接口不可宣称可用。测试原始身份保留、当前ID另列；既有失败、忽略和未运行的历史检查器单列，不继承PASS。游戏项目指令仍由模板安装，不把仓库框架指令注入历史项目。
