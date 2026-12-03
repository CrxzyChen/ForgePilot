# ForgePilot · AI-native Game Studio

当前交付为 N18-02，活动区留守角色的卸载与恢复已完成。下一项制作任务等待负责人选择。详见[当前清单](docs/development/ENGINE-CHECKLIST.md)与[机器计划](docs/development/ENGINE-PLAN.json)（修订 166）。


ForgePilot（铸航，原 AI Game Studio / AI Game Kernel）是面向人类与 AI 协作的文件化游戏开发工作室。
Game IR 是创作权威；Studio、AI 工具、运行世界与独立 Player 通过版本化语义合同交互。

当前唯一玩法入口为 **Game SDK**：`@aigame/sdk`、`GameContext`、`game-sdk/2`，运行后端
`game-runtime`。历史 SDK 与项目不受支持，没有自动迁移或回退。
架构权责见 [ADR 0028](docs/architecture/0028-single-game-sdk-and-engine-ownership.md)，
玩法接口见 [SDK 文档](docs/SCRIPT_API.md)，目标能力边界见
[引擎能力范围](docs/design/ENGINE-CAPABILITY-SCOPE.md)。已存在接口不代表完整能力或性能通过。

当前开发身份为 **`engine-product-development/1`**，从 2026-10-17 当前代码起点重新建立。
旧未完成工程推进已取消，不继续旧 Goal，也不沿用旧轮次依赖和完成率。
历史记录（2026-11-15）重新对照Godot官方文档、ADR0029/0035与实际源码：N12全部12项、N13七项完成有界合同；N13-02/08/09/11仍IMPLEMENTING且A1 NOT_RUN。职责主干、实际依赖与495条登记旧路径清退保持；不等于Godot全能力或完整产品资格。代码缺口与环境NOT_RUN分列，性能/设备/发行独立；本次仅核查和更新文档，不改实现、原断言或验收状态。 [逐项审计与剩余缺口](docs/development/N12-N13-CAPABILITY-AUDIT.md)，性能入口仍N08-09。
先明确职责、状态与交接，再实施普通入口，线程/调度方案后置。
WorldRuntime持玩法权威，Interaction持输入/UI交互，Servers持领域状态，Platform持设备；N11替换的旧字段与路径已按来源清退；原验收与失败按来源范围保留，完整框架与性能资格以机器计划为准。

- [引擎建设总纲](docs/development/ENGINE-DEVELOPMENT.md)
- [目标架构](docs/development/ENGINE-MAINLINE-ARCHITECTURE.md)
- [代码组织、模块边界与清退方案](docs/development/ENGINE-CODE-ORGANIZATION.md)
- [实现规格](docs/development/ENGINE-IMPLEMENTATION.md)
- [验收与测量](docs/development/ENGINE-VALIDATION.md)
- [开发 Checklist](docs/development/ENGINE-CHECKLIST.md)
- [机器计划与验收条件](docs/development/ENGINE-PLAN.json)
- [当前代码基线](docs/development/ENGINE-BASELINE.md)
- [实际模块入口与检查方法](docs/ENGINE-FRAMEWORK-WORKFLOW.md)
- [重置与历史隔离记录](docs/development/RESET-RECORD.md)

工程面板只读取新计划。文档、清单和面板通过 `npm run sync:engine:board-docs`
同步。公开检出可运行 `npm run check:engine:planning:source`；持有原始验收归档时可运行 `npm run check:engine:planning`。已有代码、架构、预算与失败
事实保留；旧资料从[历史索引](docs/history/README.md)按需查阅。

## 工程结构

- `studio/`：工程管理、编辑、编译、语义工具、授权事务、审计和运行宿主。
- `crates/engine-core/`、`engine-world/`：基础类型与无VM依赖的常驻世界。
- `crates/engine-script-quickjs/`：QuickJS、模块加载、沙箱和基础SDK绑定。
- `crates/engine-runtime/`：统一运行库与 `game-runtime` 程序；组合现有世界、脚本和计算后端。
- `crates/player/`：独立Player入口与薄Host，装配共享Application，适配平台事件与诊断。资源、渲染和设备分别归Resources、Rendering与Platform。
- `crates/` 中其他库：物理、动画、导航、UI、资源和工具底层。
- `templates/`：当前 Game SDK、2D、3D、mixed 及平台创作模板。
- `fixtures/engine/`：按职责归位的中立引擎夹具；`fixtures/r10/`保留有效案例身份，各用例按安装合同运行。
- `fixtures/authoring/`：编辑、资源和事务测试数据，包含当前声明和惰性模块桩；不是可玩游戏。
- `examples/tank-legacy-regression/`：底层 Game IR 格式和语义工具的隔离回归夹具，不是旧玩法 SDK 入口。
- `schemas/`：创作格式和工具协议；`lib/roadmap.ts`：新引擎计划的活动看板来源。
- `docs/architecture/`：接受的架构决策；`docs/testing/`：方法、报告和限定范围的证据。

旧 Pong、Tank Arena、Collect Room 玩法项目及废弃测试源码已退出当前工程，原内容另存快照。
历史报告的源路径和哈希不修改。内部 `native_*` 模块、私有协议和 crate 名保留实现身份，
不构成第二套 SDK。

## 从源码运行和检查

首次提交改动请阅读[协作指南](CONTRIBUTING.md)，其中列出 PR 检查、原生构建工具及历史证据的使用条件。

当前已验证的Windows开发路径需Node.js、npm、项目指定Rust工具链及Windows C++构建工具。Ubuntu和macOS已有来源限定的原生构建及普通Player／Studio原生预览证据，具体目标与限制见当前验收合同；这不代表所有发行版、移动/Web或完整Electron外壳均已验收。
`rust-toolchain.toml`、锁文件和环境检查定义具体要求。

```powershell
npm ci
npm run build:game-runtime
npm run studio:desktop
```

Studio 可从当前模板创建 2D、3D 或 mixed 工程；打开项目必须通过当前 SDK 准入。
上述命令由操作者启动客户端，不属于自动清理或验收动作。

```powershell
npm run check:project:hygiene
npm run check:sdk:single
npm run check
```

清理门禁检查废弃入口、源码依赖、声明一致性、夹具用途和旧构建产物。SDK 门禁检查新建、
独立编译、执行、恢复、Studio 命令及 Player，并拒绝旧项目和运行包。完整 `check` 执行
清理门禁、lint、宿主类型检查、当前运行程序构建及相关 Rust 测试。Player 测试串行运行。
游戏源码按自己的安装声明检查，不把不同项目的 ambient SDK 合并进宿主。

这些检查不包含发布、安装、真实窗口/GPU 性能资格或第三方服务资格。忽略、失败及未测用例
必须在报告中分别记录；历史 round 聚合门禁不能作为当前修订的验收。

## 许可证

原始代码采用 [Apache-2.0](LICENSE)。第三方依赖保持各自许可证，见
[第三方声明](THIRD-PARTY-NOTICES.md)。项目名称为工作名称，不是商标核准声明。
