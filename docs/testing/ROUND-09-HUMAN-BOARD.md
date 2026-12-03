# R9 进度与证据规则

2026-09-21 · 负责人已验收结项：**30/30，100%**。P53–P58 完成，R8 已验收状态独立保留。

本轮规范：`docs/rounds/ROUND-09-MAINTAINABILITY.md`；验收表：`docs/rounds/ROUND-09-CHECKLIST.md`；看板数据：`lib/round09.ts`；当前轮入口：`lib/roadmap.ts` 的 `nextIteration`。看板默认显示 R9，R8/R7/R6 可切换查看历史。

## 使用顺序

1. 从 P53-01 开始，按 P53 → P54 → P55 → P56 → P57 → P58 推进。一次只启动一个阶段主迁移面。
2. 每个任务先记录失败基线或待验证条件，再提交实现与定向验证。
3. 证据包含任务 ID、源代码提交或文件哈希、环境、命令、退出码、结构化断言及产物路径。人工验收单独记录人、时间、结论，不冒充自动化结果。
4. 证据通过后才同步修改 Checklist 的勾选和 `round09Phases` 对应 done；阶段全部通过才改为 completed。开始执行为 active，等待验证为 validation，明确受阻为 blocked。
5. 运行 `npm run sync:r9:board-docs`、`npm run check:r9:board` 和 `npm run check:r9:board-ui`。这些只证明文档和看板一致，不证明业务代码整改通过。

R9 实现回归入口 `npm run check:r9` 已建立；基线用 `npm run check:r9:baseline`，结项用 `npm run check:r9:closure`，三者不得混称通过。文档完成、历史测试通过、扫描文件数、拆出文件数均不计本轮完成率。总分母固定 30，包括基线工作和最终确认，百分比表示已验收条目比例，不表示工时。

## 当前阶段

| 阶段 | 完成 | 状态      | 下一步                   |
| ---- | ---- | --------- | ------------------------ |
| P53  | 5/5  | completed | 已通过基线出口           |
| P54  | 5/5  | completed | 五个缺陷及定向回归通过   |
| P55  | 5/5  | completed | 命令、循环与边界门禁通过 |
| P56  | 5/5  | completed | 四链路调度与生命周期通过 |
| P57  | 5/5  | completed | 四切片状态与项目切换通过 |
| P58  | 5/5  | completed | 负责人已确认，R9 结项    |

## 收口和变更

范围固定为五个缺陷、五类命令、四条慢链路、四个 UI 切片、四组依赖循环和三次扩展演练。禁止新增业务、全量 Rust 重写、整体 UI 改版、无关技术债清理和无限性能优化。

30 项全部有证据、范围内无未关闭 P0/P1、固定回归及扩展演练通过、已知限制和回退可查、负责人明确确认后结项。最后一项包含负责人确认，因此确认前最多 29/30。未通过就保留未完成，不移动任务制造完成率。

范围外发现登记后续 backlog；范围内问题归对应现有验收项。任何扩大范围或降低门禁的变更都需显式修订 R9 版本并由负责人确认。验收完成即停止本轮扩展，恢复业务开发。不会自动发布、安装或重启 Studio。

## 证据登记格式

| 验收 ID | 代码版本/哈希              | 环境与命令                                                               | 结果/退出码              | 证据路径                                | 确认                 |
| ------- | -------------------------- | ------------------------------------------------------------------------ | ------------------------ | --------------------------------------- | -------------------- |
| P53-01  | result.json 内源码 SHA-256 | Node 24.11.1 / Windows x64；node scripts/check-r9-defects.mjs --baseline | 退出 0，五个精确缺陷复现 | artifacts/r9-defects-nRt1Vv/result.json | 机器证据；非修复验收 |

后续逐项填写，新增证据行不改变 30 项任务分母。归档路径应稳定且可供复查；不得仅写“测试通过”而缺少来源。

## 后续完善项目的边界约束

负责人补充：重构须考虑后续功能完善，减少跨层返工。方案第 2.1 节已将此要求映射到 P53-02、P55-01/05、P56-02/04 和 P58-03 的现有验收证据。完整物理引擎不纳入 R9；不新增任务、不改变 30 项分母，当时为 0/30。后端替换演练检查实际改动范围，物理接入仅附设计影响表，不作为已实现能力。

## 最终规划完整性核对（2026-09-20）

规划完整性检查（当时版本 1.2）：范围与非目标、六阶段依赖、30 项映射、稳定子模块定义、未来物理接入边界、五缺陷通过条件、调度目标、扩展改动预算、回归证据、迁移回退、变更控制和负责人结项条件均已明确。P53 待冻结的精确命令/夹具/超时已指定产物与出口，不冒充现成实现。

后续更新进度时，除任务 done 和 Checklist 勾选，还须同步阶段状态、本文件计数、Checklist 阶段小计、方案当前下一动作，以及 `lib/round09.ts` 的 estimate / acceptanceSummary / findings 和 `lib/roadmap.ts` 的 nextIteration 状态；不得让固定“0/30、尚未实施”文案与真实计数分离。状态文字修改后再执行文档及看板检查。

本次核对只确认规划可进入 P53，不证明模块已经稳定或整改通过。当时为 0/30。

## 当前执行原则修订：1.3

负责人已同意文件组织，并授权本轮目标模块清理无用代码与历史兼容实现。当前规范为方案 1.3 第 2.3 节；P55-02 改为移除旧入口，P58-04 改为固定回归和清理验收。同步更新当前调用方，结项不留旧兼容桥或双实现；不承担旧版本支持。保留当前产品的撤销、恢复、审批和审计能力。当时为 30 项、0/30，该次只修订规划与看板条目，未执行源码删除。

## P53-01 施工证据

已建立 `scripts/check-r9-defects.mjs` 和 `scripts/r9/` 下两份隔离夹具。`--baseline` 必须逐项匹配五个已知错误的精确结果，退出 0 仅表示成功复现；默认 `--verify` 要求目标行为通过。基线证据 `artifacts/r9-defects-nRt1Vv/result.json` 退出 0；修复检查 `artifacts/r9-defects-3vUawJ/result.json` 退出 1，五项均失败，基础设施通过。这是预期的修复前红灯，未声称 P54 修复完成；P54 还须补全正常路径、历史游标、重复恢复与旧 attempt 等最低验收场景。

I01 外部文本被撤销覆盖；I02 依赖变化后仍提交；I03 A 失败错误撤销 B；I04 子进程真实退出 77 后状态仍 approved 且无法回滚；A01 两次 mock 调用只有第二个取消。所有项目独立生成，没有真实网络、凭据或支出。结果含源哈希、环境、子进程退出码及观察结果。

开工文件清单、HEAD 和既有修改状态保存在 `artifacts/r9-start-baseline/`；文件哈希只用于识别变化，不是内容备份，也未将用户既有修改提交或重置。P53-05 仍须落实可恢复的代码与数据回退点。

本项脚本定向 lint 通过。当时为 1/30，下一项 P53-02，其他阶段未开始。

## P53-02 与 P53-03 施工证据

P53-02：`docs/refactoring/ROUND-09-MODULE-MAP.md` 与 `ROUND-09-MODULE-BASELINE.json` 冻结具体命令、宿主审批操作、四组 import/export 循环边、模块入口和状态所有权、迁入/保留/删除条件及未来物理接入影响表。`node scripts/check-r9-module-baseline.mjs` 退出 0；证据 `artifacts/r9-module-baseline-m0pwNY/result.json`。扫描器按 TypeScript AST 排除 type-only 边；额外 root-motion 重导出循环单独登记，不算原定四组已清除，也不声称扫描能证明无动态调用。

P53-03：生成前 `node scripts/build-animation-root-host.mjs --check` 退出 1；通过生成器修复后退出 0，重复生成字节一致。前后哈希与差异在 `artifacts/r9-animation-root-baseline/result.json` / `change.diff`。变化为当前 blend-tree/layer-stack/instance 的可选通道参数进入生成包；未手工修改生成产物。

`node scripts/check-r9-root-host.mjs` 退出 0，证据 `artifacts/r9-root-host-A2CtS0/result.json`：既有根运动、交叉混合、分层平移/旋转通过；生成 JS 在隔离 VM 的采样与 TypeScript 夹具逐项一致。首次分层检查使用错误的根运动夹具缺少 transition，失败保留在运行输出；改为交叉混合夹具后通过。未重编原生宿主，不宣称实际 QuickJS/Player 整体验收。

当时为 3/30，P53 3/5；下一项 P53-04 建立定向入口与既有失败清单。五个缺陷尚未修复，后续模块迁移和删除尚未开始。

## P53-04 统一检查入口

`docs/testing/ROUND-09-VALIDATION.json` 固定 30 个验收 ID、具体可执行命令、超时、证据引用及后续必需检查。后续命令未实现时为 null，不用空脚本返回成功。性能场景与可恢复快照明确 pending-P53-05。`scripts/check-r9.mjs` 使用结构化进程参数并保存逐项日志、退出码、耗时、manifest 哈希和环境。

`npm run check:r9:baseline` 已运行，10 项基线检查通过：缺陷精确复现、模块盘点、生成宿主、文档、类型、写锁、历史恢复、模型历史恢复、保存状态和 216 个 TS/原生动画采样。结果 `artifacts/r9-check-h51rKS/result.json`，退出 0；11 项后续检查显式 NOT_RUN。此结果不验收 P54–P58。

`npm run check:r9:closure` 已实际验证拒绝路径：`artifacts/r9-check-9fH7wN/result.json`，退出 1；缺少必需证据、未实现检查和负责人确认时不启动重复套件。即使以后全部自动检查通过，仍需人工逐项审查证据范围与负责人原始确认，脚本不自行宣布 Goal 完成。

全仓 lint 重新运行退出 1，24 条既有生成包规则冲突记录于 `artifacts/r9-quality-baseline/`；没有通过删除规则或隐藏失败得到绿灯。旧全仓 TS/Rust 格式失败保留原始日志并标记未重跑；变更文件仍必须单独通过质量检查。五缺陷修复验证仍失败，生成漂移已修复，两者在 manifest 分开登记。入口脚本定向 lint 通过。

当时为 4/30，下一项 P53-05；P53 尚未结项。

## P53-05 在途：实际源码恢复点

`scripts/r9/snapshot-workspace.py` 已执行，保存目标源码目录和根文件共 1,961 文件、16,541,766 字节；压缩包与 SHA-256 在 `artifacts/r9-rollback-tkvz2s26/result.json`。全部文件已解压到该目录下独立 restore-verification 并逐项校验哈希，没有覆盖工作区。快照保留创建时已有的未提交源内容；不包含编译产物、依赖安装、历史 artifacts、外部用户项目和被忽略文件，不能称为整个产品及用户数据备份。

该步完成时 P53-05 尚未勾选：四场景的固定夹具/实际基线和阶段回退操作说明尚待完成，应用数据恢复亦未验收。当时为 4/30。

## P53-05 完成与 P53 出口

四个固定项目夹具、200-box 模型和128节点动画输入已生成、运行并记录 SHA-256；证据 `artifacts/r9-scheduling-baseline-RwsB74/result.json`。每场景预热1次，持续任务至少2秒，100次完整 snapshot 查询保留原始延迟。P95 分别为 runtime 6427.10ms / ChangeSet 6678.65ms / 模型4353.56ms / 动画4488.08ms，均未通过后续性能目标；此项只验收冻结基线。

四个项目都经过隔离备份、模拟数据损坏、恢复、全文件哈希比对及 registry.snapshot 打开检查；源码恢复点已校验1,961文件。`docs/refactoring/ROUND-09-ROLLBACK.md` 给出阶段快照、逐文件回退及检查命令。validation JSON 已固定场景规模、哈希、硬超时、队列等待、计时起止、取消/切换/饱和条件，取消和跨宿主实际通过仍为 P56 待办。

P53 出口时五项均完成，当时5/30，下一项P54-01。五个缺陷仍未修复，不计P54完成。调度基线脚本定向lint通过。

## P54-01 完成：普通历史冲突保护

撤销、重做在工作区写锁内统一比较所有事务文件的预期字节；普通文件冲突返回 WORKSPACE_HISTORY_CONFLICT，模型事务保留 MODEL_SOURCE_CONFLICT。冲突发生于写入及移动历史游标之前，多文件事务整体拒绝。

`node scripts/check-r9-history-conflicts.mjs` 退出 0，证据 `artifacts/r9-history-conflicts-WXKw5R/result.json` 包含源码 SHA-256、Node 与平台及 10 个场景：文本、二进制、新建、删除、多文件分别执行 undo/redo。均验证外部内容保留、历史文件不变、无遗留 pending journal、重开项目后拒绝冲突，以及恢复预期字节后可正常撤销重做。

`node scripts/check-p35-history-recovery.ts` 退出 0，四个真实进程中断恢复场景通过；`node scripts/check-p35-workspace-lock.ts` 退出 0，跨进程排他及强制退出恢复通过。`tsc --noEmit` 退出 0（同时修复看板测试 currentPhase 缺少非空断言）；变更文件定向 lint 通过。`node scripts/check-r9-defects.mjs --verify` 退出 1，证据 `artifacts/r9-defects-woBOHO/result.json` 显示 I01 通过，I02/I03/I04/A01 仍失败，未计为整体通过。

P54 使用 P53 冻结源码恢复点；未覆盖用户现有工作。当时 6/30，下一项 P54-02。`--baseline` 缺陷复现命令用于原始基线，修复后不应期待重新复现 I01；最终仍以 `--verify` 全部通过为要求。

## P54-02 完成：提交锁内复核完整基线

提取唯一 workspaceFingerprint 实现，提案、审批和提交复核共用相同路径排除与哈希协议。applyApprovedFiles 接受完整基线指纹，在工作区锁内先恢复日志，再复核完整项目指纹，最后进入原有逐文件校验和提交。无变更的已批准提案也必须经过锁内复核，避免绕过校验。

`node scripts/check-r9-changeset-baseline.mjs` 退出 0；证据 `artifacts/r9-changeset-baseline-8TBKOL/result.json` 含源码哈希、环境与六场景。单独子进程在服务预检后新增、删除或修改非目标依赖，均返回 CHANGESET_BASE_CHANGED，目标字节不变，历史仅保留 B 的提交；正常提交和 no-op 通过，no-op 冲突拒绝。`node scripts/check-p32-changeset-isolation.ts` 退出 0，重复提交拒绝、人工改动保护、重启回滚与审批语义通过。定向 lint、TypeScript 检查通过。

五缺陷检查 `artifacts/r9-defects-AcvG82/result.json`：I01、I02 通过，I03、I04、A01 仍失败，总退出 1。当时 7/30，下一项 P54-03。指纹遍历仍同步，P56 再按冻结性能场景迁出计算路径，不计调度整改完成。

## P54-03 完成：事务身份补偿

applyApprovedFiles 返回真实历史事务 ID，失败补偿仅接受该 ID，在锁内查找活动事务并核对其完整 after 字节。补偿追加独立逆事务，保留无关后续事务与历史；同文件已被 B 修改时拒绝，ChangeSet 持久化 failed、transactionId 和 compensation.conflict，重开可读且安全回滚仍拒绝覆盖 B。已撤销或不存在的事务不可补偿。

`node scripts/check-r9-compensation.mjs` 退出 0，证据 `artifacts/r9-compensation-0iAbhi/result.json` 含源码哈希与环境：无关 B 保留且可补偿 A；同文件 B 保留且冲突状态重开可读；已撤销 A 拒绝补偿；补偿自身 undo/redo 不影响 B。`node scripts/check-p32-changeset-isolation.ts`、TypeScript 和定向 lint 均退出 0。原始交错夹具仅适配新方法返回 ID，不改变交错顺序及预期；五缺陷检查 `artifacts/r9-defects-UC838V/result.json` 为 I01–I03 通过、I04/A01 失败，总退出 1。

当时 8/30，下一项 P54-04。提交成功但状态落盘前的进程中断对账尚未修复，不能以当前返回值代替持久化身份。

## P54-04 完成：持久化事务回执与状态对账

事务身份由 ChangeSet ID、精确审批哈希和 apply/rollback/compensate 用途确定；提交日志携带该身份。文件与历史提交后、移除 pending 日志前写入独立回执，applied 阶段恢复会补写回执。回执记录逐文件前后哈希，独立于可撤销历史；重试同身份只接受相同已批准字节，不重复写入。ChangeSet 读取、状态持久化在工作区锁内依据回执对账，并验证文件集合及哈希。回滚及补偿也有独立回执，避免逆事务提交后再次中断留下错误状态。

`node scripts/check-r9-changeset-recovery.mjs` 退出 0；证据 `artifacts/r9-changeset-recovery-bpcZSN/result.json` 含源码 SHA-256、Node/平台及八个子进程退出 77 场景：apply 与 rollback 各覆盖首文件写入、applied journal、receipt、提交返回前中断。验证部分写入恢复、状态重开对账、重试不重复提交、错误字节重放拒绝、回滚精确恢复且保留无关 B。另验证 A 从 redo 历史分支删除后仍能依独立回执对账。

既有 P35 多文件 undo/redo 崩溃恢复、P32 ChangeSet 隔离、P54-02 六场景、P54-03 三场景均通过；TypeScript 与定向 lint 通过。五缺陷检查 `artifacts/r9-defects-oonlbZ/result.json` 为 I01–I04 通过、A01 失败，总退出 1。无重启用户 Studio、无发布。当时 9/30，下一项 P54-05。

## P54-05 完成与 P54 出口

启动入口只接受 queued/awaitingApproval；running 明确拒绝，失败、取消及终态不能绕过重试入口。重复启动不改审批或 attempt 计数。取消控制器绑定 attemptId；每个异步边界后检查当前 attempt、running 状态及取消信号，旧响应不写入候选、不修改新状态，finally 只释放自身控制器。

`node scripts/check-r9-asset-attempts.mjs` 退出 0；证据 `artifacts/r9-asset-attempts-usu4TE/result.json` 含源码哈希及环境。五场景验证同 broker owner 下重复启动只有一次供应商 mock 调用、成功后拒绝再次运行、取消后错误/成功/迟到 body 不改变终态、取消重试后旧完成不覆盖新 attempt 且新取消仍命中正确控制器。无网络或真实凭据与费用。`check-p32-retry-bounds.ts`、`check-p26-agent-asset-bridge.ts`、`check-p31-asset-panel-requests.ts`、TypeScript 和定向 lint 通过；桥接检查证实能力请求进入主进程 broker，未声明多个独立 broker 进程共享取消控制器。

五缺陷总检查 `artifacts/r9-defects-aqBfG7/result.json` 退出 0，I01/I02/I03/I04/A01 全通过。P54 五项完成，当前 10/30，下一项 P55-01 类型契约。快慢调度、模块迁移与四个 UI 切片尚未完成，不能将 P54 出口等同于 R9 结项。

## P55-01 在途：纯数据契约落地

P55 开始前已创建可恢复源码快照 `artifacts/r9-rollback-gg408h1d/result.json`；ZIP SHA-256 `833aa7d77419f25bd3e22ce97e20cd0d8bc6322438d0b89006b796deff860863`，1,970 文件逐一在独立目录验证。

建立 `studio/contracts/commands/index.ts` 与 changesets/asset-jobs/model-jobs/history 四个纯类型文件，迁出 24 个 DTO 和 6 个实际方法输入类型，50 个当前调用方直接引用新契约。旧实现文件删除声明，不保留兼容转导出。Electron contracts、preload 和 renderer 的类型依赖已同步；没有改动界面样式、交互或权限。

`node scripts/check-r9-command-dtos.mjs` 退出 0；证据 `artifacts/r9-command-dtos-pUYm0q/result.json` 对照 P55 快照验证 24 个 DTO 与 6 个输入结构相同，50 个调用方编译后运行代码相同（仅规范化 import 的尾逗号）；记录当前源码哈希。TypeScript、变更文件 lint、`check-p35-model-jobs.ts` 通过；五缺陷回归 `artifacts/r9-defects-yEseeq/result.json` 退出 0。

P55-01 仍未勾选：72 个命令的完整输入/结果/错误映射，特别是动画查询契约仍未完成；五类分派也尚未迁入领域注册表。当前保持 10/30，下一步继续 P55-01，不能把 DTO 移动等同于模块边界全部验收。

## P55-01 在途：动画输入与模型任务结果

新增 `scripts/build-r9-animation-contracts.mjs`，从既有运行时 schema 生成 `studio/contracts/commands/animation-inputs.generated.ts`；严格对照冻结清单覆盖 46 个动画查询，`--check` 检查生成漂移。动态集合长度仍由原有 schema 校验，固定数字向量/矩阵保留 tuple；不把 TS 类型当作运行时校验替代品。

27 处动画输入断言改用共享契约；AnimationQueryRequest/Progress 从 Electron 实现移入纯契约，preload、IPC、后台请求与 renderer 查询 hook 同步更新。严格类型促使压缩编辑器显式传四个数值字段，变形/重定向请求在依赖版本未就绪时明确拒绝；镜像轴和方向使用有限值类型，权重预览组合参数按具体命令约束。未改主题或布局。

模型任务新增五个命令的输入/结果映射，真实分派返回值接受类型检查。公开 summary 明确不含 source/materialSources；构建结果为 published=false，允许空几何 bounds=null，未暴露原始网格缓冲。

验证：`check-r9-animation-contracts.mjs` 退出 0，证据 `artifacts/r9-animation-contracts-7l24jv/result.json`：46 输入生成一致，44 个非法输入/数值约束检查，非法参数在项目读取前拒绝。TypeScript（含正负类型用例）和定向 lint 通过。`check-p52-animation-query.ts artifacts/p52-bone-lod-scene-rNLNhM/result.json` 退出 0，证据 `artifacts/p52-animation-query-waeg7T/result.json` 覆盖真实同步/worker 结果一致、取消、拥塞、超时、版本和 owner 校验、迟到结果拒绝及清理。此前两个候选旧夹具分别缺少 strip 资源、包含测试遗留引用，失败未计通过；最终使用独立原始场景夹具的副本。五缺陷回归 `artifacts/r9-defects-l2PLW1/result.json` 退出 0。

P55-01 尚未完成：还需动画结果、资产等命令完整结果映射与统一错误契约。进度保持 10/30。上一小步 DTO 运行代码等价检查是类型搬迁时的历史证据，不作为后续新增版本检查行为必须保持字节等价的约束。

## P55-01 在途：资产、ChangeSet 与共享错误封装

资产 14 条命令、ChangeSet 5 条命令和模型任务 5 条命令已有逐命令输入/结果映射。资产估价、候选检查与音频检查器返回值直接接受契约检查；WorkspaceSnapshot 的资产列表使用稳定 id/path 加可扩展元数据类型。工具输入排除 host credentialRef 与 completion/plan 归属字段。ChangeSet 的完整结果与 MCP discovery 摘要分开声明，summarizeChange 校验摘要形状，摘要不能作为完整审批证据使用。

共享 `CommandError`/`CommandResult` 定义在 `studio/contracts/commands/result.ts`，替代 Electron 内的 IpcResult 声明；30 个调用方同步引用，未保留旧类型转导出。现有错误代码和 details 负载保持原有行为，跨 UI/MCP 的统一异常归一化仍待后续分派阶段。

`check-r9-command-maps.mjs` 退出 0，证据 `artifacts/r9-command-maps-hKLDZF/result.json` 验证三类共 24 条输入/结果映射与冻结清单一致、共享 envelope 单一归属。TypeScript（含禁止工具传入 credentialRef、禁止主观试听成功声明、错误码必需及摘要/完整证据隔离等负例）与定向 lint 通过。`check-p29-media-jobs.ts` 退出 0，供应商均 mock；`check-p43-generated-material-chain.ts` 退出 0，证据 `artifacts/p43-generated-material-QB6npw/result.json` 验证审批前置、候选审查、材质绑定和逆事务回滚；五缺陷回归 `artifacts/r9-defects-oaZEsS/result.json` 退出 0。

进度仍为 10/30。P55-01 仍缺动画结果与历史命令完整契约及全集核对；不把声明数量当作五类分派已统一。

## P55-01 在途：历史契约与公共动画预览结果

历史 undo/redo 增加逐命令输入/结果映射，当前私有执行方法引用结果契约。历史领域操作本身返回 void，由 workspace 适配器附加最新 snapshot/history；没有伪造新业务返回值或允许调用者指定别人的事务。历史、资产、ChangeSet、模型四类共 26 条映射与冻结清单一致，证据 `artifacts/r9-command-maps-dwChxi/result.json`，退出 0。

`animation-results.ts` 定义公共源预览与可编辑源依赖结果，纯 DTO 不导入算法实现。项目依赖解析器直接受返回契约约束；源预览返回值使用 satisfies 验证，write 操作必须携带 baseHash，create 操作没有旧文件版本。trim/weights/skeleton/compression 等六处递归预览移除 Record<string, unknown> 断言，保留基础结果的真实字段。尚未完成其余动画结果映射，未声明完整动画接口已收口。

`check-r9-animation-contracts.mjs` 退出 0，证据 `artifacts/r9-animation-contracts-GZ9x3I/result.json`：保留 46 个输入生成核对与 44 个非法参数断言，新增创建/替换预览的精确操作、内容、依赖及基线哈希断言。`check-r9-history-conflicts.mjs` 退出 0，证据 `artifacts/r9-history-conflicts-1xmAiA/result.json` 覆盖 undo/redo 各五种文件冲突。TypeScript（含无版本 write、任意事务历史输入、伪造历史结果等负例）和八个变更文件定向 lint 退出 0；负例格式化后的指令位置已修正再通过。运行环境为当前 Windows 工作区/项目 Node，无网络、发布或用户 Studio 重启。

进度保持 10/30；下一步仍是 P55-01 的其余动画结果和 72 命令全集核对。领域分派、统一异常归一化、调度与 UI 切片尚待后续验收。

## P55-01 完成：72 条命令共享契约

五类冻结命令的输入和结果映射已经齐备：history 2、ChangeSet 5、model jobs 5、animation queries 46、asset jobs 14。`studio/contracts/commands/studio-commands.ts` 汇总 72 条类型映射；请求联合保留 command/input 关联，响应使用共享 CommandResult/CommandError。完整错误归一化与传输权限一致性留给 P55-03，不把此处的类型契约误计为分派已完成。

`animation-command-results.ts` 是受维护的传输 DTO，而非从执行器导入 ReturnType 的反向依赖。公共源预览和依赖 DTO 复用已有契约；私有结构描述可传输的源、采样、导入和报告数据，不携带 worker/renderer/ECS 对象。GLB 描述中的 nodeIndex/primitiveIndex 是不可变导入源的定位信息，并非运行时 ECS 或渲染句柄。结果初次从实际类型提取后已人工修正只读集合与 schema 数据类型；提取脚本归档到 `artifacts/r9-extract-animation-result-contracts.mjs`，不作为自动追随实现变化的常规生成器。

43 条核心动画命令的真实返回表达式逐条使用 satisfies，3 条导入查询的真实方法/结果也受契约约束。嵌套预览数据经既有解析验证后使用具体数据类型，结果 DTO 不含 any/unknown 或计算层 import。描述工具的 schema 采用 JSON 数据契约，六处 schema 辅助函数补齐类型；不更改 Ajv 校验规则。重导入使用已校验的 descriptorPath/hash 返回字段，行为与原有输入一致。

验收证据：`artifacts/r9-p55-command-contracts.json` 记录源码 SHA-256、环境、命令和退出码。TypeScript 含 command/input 联合关联、错误码、结果形状和渲染句柄负例，退出 0；23 个相关文件定向 lint 通过。`artifacts/r9-command-maps-vkhwo9/result.json` 核对全部 72 条输入/结果以及 46 个动画实际返回约束；`artifacts/r9-animation-contracts-AZ3u3r/result.json` 保留输入生成一致性、44 个拒绝断言和源预览精确结果验证。真实 worker 查询 `artifacts/p52-animation-query-OoGA17/result.json` 与重导入 `artifacts/p52-reimport-background-Lwo7YG/result.json` 通过同步/异步一致性、MCP 一致性、取消、依赖过期拒绝、无写入和资源清理检查。该动画 worker 检查不替代 P56 冻结性能场景。

P55-01 勾选，当前 11/30。下一项 P55-02：五类领域注册表和旧入口移除。未修改业务范围、未重启用户 Studio、未发布；模块稳定性、四组循环、快慢隔离与四个 UI 切片尚未整体验收。

## P55-02 在途：首批领域分派与服务入口迁移

迁移前创建源码快照 `artifacts/r9-rollback-00xezc65/result.json`：1,990 文件，ZIP SHA-256 `15f93ffc2f4dfb0a60797764641bb52370b256c9669d2b4946c47ff78cd1c7d2`，独立解压哈希验证通过。仅可按需恢复已复查的目标文件，禁止整体覆盖当前工作区。

新增类型化领域注册表，history 2 条、model jobs 5 条进入独立 handler；参数先验证再分配任务状态，输入与结果由 P55-01 契约关联。旧 model-job-commands 文件删除，模型工具描述迁到无执行器依赖的静态协议文件；authoring 不再反向加载模型 job handler。history 的两处 switch 分支删除，仍在原有工作区写锁内执行，状态提取尚待完成。未知字段历史请求现按空对象契约拒绝，不允许调用者指定其他事务。

`check-r9-command-domains.mjs` 退出 0，证据 `artifacts/r9-command-domains-yU8BBm/result.json`：7 条注册与冻结列表一致、未知/原型属性命令拒绝、无效输入在执行及目录分配前拒绝。`check-p38-model-goal-mcp.ts` 退出 0，真实 MCP 证明 Goal 归属捕获、重试保留、注入归属拒绝、跨 Goal 复用拒绝、并发绑定线程隔离和过期提交/恢复拒绝；输出夹具 `<user-home>/AppData/Local/Temp/p38-model-goal-mcp-e46huC/projects/game`，无 provider 调用。历史冲突证据 `artifacts/r9-history-conflicts-pvP8CG/result.json` 十场景通过。静态扫描 `artifacts/r9-p55-domain-module-scan.json` 证明 C2 消失，C1/C3/C4 与既有范围外 root-motion 循环仍在，不声称全仓无循环。

两个状态服务已移入 `workspace/changesets/index.ts`、`workspace/asset-jobs/index.ts`，119 个源码及检查文件更新 import、动态脚本源路径和证据源文件定位。旧文件删除，broker 音频检查器默认绝对解析位置不变。一次性搬迁脚本归档至 artifacts，不留在常规 scripts 入口。

`check-r9-domain-layout.mjs` 退出 0，证据 `artifacts/r9-domain-layout-zeSOt9/result.json` 对照迁移前快照验证两服务编译行为等价（规范化模块路径与已核对的音频路径深度）；TypeScript 与变更文件定向 lint 通过。格式化后的两处测试 context 空类型 lint 报错已改为 Record<string, never> 并定向复查通过。五缺陷回归 `artifacts/r9-defects-uOOc1a/result.json` 全通过。

保持 11/30；P55-02 不勾选。尚余三类命令分派、事务/历史状态提取和旧路径清理复核，后续必须接上 UI/MCP 共享语义验收。

## P55-02 在途：ChangeSet 领域入口

`commands/domains/changesets.ts` 注册五条命令，先校验公共输入，再调用注入的状态服务端口；工具 apply 的宿主授权能力不在请求参数中。无授权能力时明确拒绝，不会自动批准。`server/change-command-adapter.ts` 只负责 MCP 摘要投影和创建时的 Goal 关联，主 MCP switch 删除原五条业务分派。apply/read/list 不重新关联已有 ChangeSet 的归属。

桌面 list/propose/propose_rollback 与安全 broker 的工具 apply 也使用同一领域校验。桌面原生 approve/reject/apply 仍是宿主操作，未变为 MCP 任意可调用命令。提案计算当前保留各宿主原有同步/后台选择，调度统一留在 P56；不把本次入口迁移当作已完成快慢拆分。

`check-r9-command-domains.mjs` 退出 0，证据 `artifacts/r9-command-domains-TFvCSv/result.json` 核对三类 12 条注册。`check-r9-changeset-domain.mjs` 退出 0，证据 `artifacts/r9-changeset-domain-MX13FG/result.json` 含源码哈希及环境，验证无效参数与授权能力缺失拒绝、版本守卫、预览不写入、摘要/完整证据区分、已有 apply 重放拒绝且不新增事务、逆事务回滚和仅创建时关联 Goal。测试最初误假设终态工具 apply 可重放成功，按既有审批规则修正为必须拒绝；没有修改服务来放宽审批。

TypeScript、六个变更文件定向 lint 通过。真实源码 MCP `check-p38-proposal-goal-identity.ts` 退出 0，受控竞争记录为 `artifacts/p38-proposal-identity-zQcXpR/race.json`，完整断言以该命令退出码和输出为证；候选到材质链 `check-p43-generated-material-chain.ts` 退出 0，证据 `artifacts/p43-generated-material-8SAYp7/summary.json`，验证审批前置、审查后导入及逆事务回滚，供应商为注入 mock。

补充失败记录：`check-p32-agent-completion-bridge.ts` 退出 1，它启动现有 dist 包并省略 change.apply 的 proposalHash，期待旧审批错误，实际返回参数错误。记录 `artifacts/r9-p32-packaged-change-protocol-failure.json` 含包/测试哈希；未算通过、未重建或发布，也不据此声称新源码入口失败。该旧回归在 P58 必须对齐当前协议并重验权限和重放约束，不能直接移除失败断言。进度保持 11/30；动画和资产分派及事务/历史状态提取仍待完成。

## P55-02 在途：资产任务领域入口

`commands/domains/asset-jobs.ts` 接管冻结的 14 条资产命令，MCP 和 Electron broker 的重复 switch 及媒体类型解析删除。bridge 白名单从该领域清单派生，保持原有 12 条工具，不暴露 workspace-only list/inspect 或原生审批/候选选择。桌面列表、健康状态、估价、取消、运行、重试和重新生成均消费同一领域入口；human/codex 宿主授权通过闭包注入。无授权能力时，generate/regenerate 在 submit/派生任务前拒绝，不产生待处理任务。

参数校验统一拒绝未知字段、错误标量和调用者注入的 credentialRef/completionRunId/planStepId；生成命令也拒绝注入 toolCallId，外部工具输出登记则按其契约要求显式 toolCallId。既有真实 provider 参数约束、受控候选路径与内容哈希校验仍由 broker 保留。候选推荐不改变人工 review 状态；提交、选择、拒绝、预览展示等宿主操作不被映射成工具自动批准。

`check-r9-asset-domain.mjs` 退出 0，证据 `artifacts/r9-asset-domain-NQETP0/result.json` 含源码哈希、环境及断言：14 条注册、12 条 bridge 白名单、授权前无任务/请求、归属注入拒绝、两次 mock 生成、检查与推荐后仍 awaitingReview、取消、外部输出幂等登记且不调用 provider、真实源码 MCP 的 job_list 和参数错误一致。新增夹具早期的 reviewState 枚举及受控候选目录假设已按实际协议修正，未改变实现以绕过审查或路径检查。

`check-r9-command-domains.mjs` 退出 0，证据 `artifacts/r9-command-domains-V1L1W9/result.json` 覆盖四类 26 条注册。`check-p26-agent-asset-bridge.ts --source` 退出 0：新增显式源码选项，默认包模式保留，验证 capability-only 请求带安全 bridge 路由；`check-r9-asset-attempts.mjs` 退出 0，证据 `artifacts/r9-asset-attempts-eaClQL/result.json`，五种重复/迟到/取消重试场景继续通过。TypeScript 和七个相关文件定向 lint 退出 0。无真实网络供应商或费用，无安装、发布或 Studio 重启。

保持 11/30。P55-02 尚余 46 条动画查询分派、事务/历史状态提取及清理复核；旧 audio 别名等兼容实现仍需后续目标链路清理，未将其留作结项豁免。

## P55-02 在途：动画领域入口

五类共 72 条命令进入领域注册表。新增 `commands/domains/animation-queries.ts`，43 条核心动画 handler 保留底层算法，3 条导入查询通过宿主端口调用；发现信息与 schema 分离至 `animation/animation-query-schemas.ts`。删除旧 animation-commands.ts，同步 19 个调用方，移除 MCP 的 46 个旧 case；workspace/worker/MCP 共用分派，异步路由保留。

证据汇总 `artifacts/r9-p55-animation-domain.json`。注册清单和输入/返回映射均核对 72 条；动画契约检查覆盖 47 个无效参数拒绝，读取次数为零，并验证源预览 create/write 精确操作。TypeScript 与 21 个相关文件定向 lint 通过。冻结 schema/诊断路径/1.1 源测试通过，包含 121 个不变姿态采样。真实 Worker 证据 `artifacts/p52-animation-query-yqEgOJ/result.json`、重导入证据 `artifacts/p52-reimport-background-1bLZIP/result.json` 通过结果一致性、取消、依赖过期拒绝、无写入和清理。不是全部 46 条命令的完整业务覆盖，也不替代 P56 冻结性能门禁。

静态扫描 `artifacts/r9-animation-domain-module-scan.json` 未新增循环，C2 已消失；C1/C3/C4 及既有范围外 root-motion 循环仍在。P55-02 尚余事务/历史状态提取和清理复核，跨传输统一错误验收属于 P55-03；保持 11/30，不勾选新条目。

## P55-02 完成：事务与历史状态归属

五类 72 条命令进入领域注册表，旧模型/动画命令入口及旧 ChangeSet/asset 服务文件已删除。事务提交、基线和文件版本守卫、精确回执重放、补偿、pending 恢复、写锁统一归 workspace/transactions/index.ts；workspace/history/index.ts 持有历史记录、持久化和游标。总 registry 保留当前工作区接口，委托这些模块执行，不再持有重复历史或 pending 状态。候选业务校验通过类型化端口注入，公共路径校验抽到 workspace-path.ts，未保留两套路径规则。

源码回退点 artifacts/r9-rollback-miq_8dj2/result.json：2,001 文件，ZIP SHA-256 f24f6298c861563553c318ed4ed933dcea82888675a041d8aac6f64a5b84a0af；仅按需恢复复查后的文件。验收汇总 artifacts/r9-p55-domain-migration.json 含当前源码哈希和证据链接。直接模块测试不创建 Studio 运行时，验证双实例游标刷新、回执幂等及错字节拒绝、定向补偿、外部改动保护和重开审计一致。五缺陷、十类历史冲突、八次真实进程退出恢复、四次多文件 undo/redo 崩溃恢复、Windows 跨进程锁、ChangeSet 领域回归、类型和定向 lint 均通过；静态扫描未新增循环。

新增常规门禁 scripts/check-r9-transaction-domain.mjs。P55-02 勾选，当前 12/30；P55-03 尚未验收，继续完整 UI/MCP 权限、校验和事务语义核对。快慢调度、其余三组目标循环、UI 切片和扩展演练仍未完成，不将本项当作整体模块稳定或 R9 结项。

看板补验：原 5174 端口无监听，单独启动 5189 临时预览；等待 Vite 就绪后页面检查通过，产物 artifacts/round09-board-ui-X9COjX，核对当前进度 40%、六阶段、条目 ID、历史切换、下载文档与窄屏溢出。未启动或重启 Studio。

## P55-03 在途：错误详情与非法参数一致性

桌面 IPC 原先把动画错误投影成通用失败，安全 broker 及 MCP 接收端也丢弃 details。新增 commands/command-result.ts 供 IPC、broker 和 MCP 使用，保留动画全部诊断路径、模型诊断和 ProjectError 详情；未知异常统一 COMMAND_EXECUTION_FAILED，空动画诊断不会再产生二次异常。传输包装仍分别使用 IPC error 与 MCP structuredContent，不改变权限。

另复现 asset.job_list(null) 在领域入口拒绝、MCP 却转成空对象成功的差异，失败基线 artifacts/r9-null-argument-transport-gap.json 保留。领域注册表新增无执行副作用的 validateInput，工作区同步/异步和 MCP 目标入口先验证再转换参数。证据 artifacts/r9-command-errors-6kzJp1/result.json：四类公共命令的 null/数组/字符串共 12 个真实 MCP 拒绝与领域错误一致，动画异步入口拒绝一致；真实 MCP 的动画/模型错误详情与桌面所用适配器一致，本地 HTTP broker 错误详情贯通。history.undo 明确保持宿主专属，不对 MCP 开放；初版测试错误假设其为公共工具，已修正测试而未扩大权限。

TypeScript、相关文件定向 lint 通过；资产领域 mock 回归 artifacts/r9-asset-domain-vuXQ3I/result.json 通过。动画协议回归 artifacts/p47-animation-mcp-wF6xrc/report.json 通过六条命令及源预览/回滚/依赖守卫。新增常规门禁 scripts/check-r9-command-errors.mjs；该证据不替代真实 renderer sender 验证和五类完整权限/成功/失败矩阵。P55-03 不勾选，当前仍 12/30。

补验：桌面适配器保留原有 microtask 执行边界，新增断言通过。参数前置校验后，ChangeSet 领域 artifacts/r9-changeset-domain-nNUONO/result.json 与真实动画 Worker artifacts/p52-animation-query-wxm0Hf/result.json 均通过，72 条注册检查继续通过；没有真实 provider 调用、安装或 Studio 重启。

## P55-03 在途：真实 IPC 与 HTTP 权限边界

提取 electron/command-handler.ts 与 electron/asset-broker-http.ts，正式 main 使用同一适配器，不再在入口中复制 renderer 校验和 HTTP 认证代码。IPC 仍先验证可信 renderer URL 再调用业务；broker 保持 POST、精确路径、临时 Bearer token、当前项目和 256 KiB 限制。关闭项目明确拒绝，不再把空 activeRoot 解析成进程工作目录；业务授权仍由原服务执行。

check-r9-host-boundaries.mjs 使用隔离 userData、隐藏窗口和真实 Electron IPC，验证可信页面成功、业务错误结构化、非可信页面拒绝且业务调用计数不增加；真实 HTTP 验证缺失/错误令牌、方法、路径、项目、超大请求、缺少工具名、关闭项目均不分派，合法请求才分派。产物 artifacts/r9-host-boundaries-5F5uYL/result.json。该测试不是用户 Studio，不启动用户项目或 Codex。

汇总 artifacts/r9-p55-host-authority.json 含源码哈希与环境检查。源码 broker 路由、真实 MCP 模型 Goal 所有权、受控 Goal 切换后的提案归属、mock 素材审批/审查/导入/逆事务链均通过。提案竞争证据只有 race.json，模型 Goal 检查以命令退出码及输出断言为证，未虚构 result.json。类型和定向 lint 通过。P55-03 保持未完成、12/30；还需收齐五类宿主业务授权矩阵，不能用通用 IPC 适配器测试代替完整业务权限验收。

## P55-03 验收：五类业务授权矩阵

正式宿主上下文移入 commands/host-contexts.ts，main 与测试调用同一构造/分派实现，删除原入口中的重复实现。矩阵 docs/testing/ROUND-09-COMMAND-PARITY.md 区分宿主专属操作与公共工具，并逐类映射权限、参数校验、状态归属和事务证据；汇总 artifacts/r9-p55-command-parity.json。

最新 ChangeSet 证据 artifacts/r9-changeset-domain-ObGAeu/result.json 实际调用 UI 所用 proposeAsync/approveAsync/apply，验证未审批拒绝、正式 broker 工具能力/哈希守卫、提交与逆事务；资产证据 artifacts/r9-asset-domain-3qUPBu/result.json 验证 human/codex 授权者由宿主指定、生成后仍 awaitingReview、宿主专属命令在服务访问前拒绝，共 4 次注入 HTTP fixture 调用。测试初版误写候选枚举 unreviewed，按现有契约 awaitingReview 修正测试，没有改变审查状态。真实 IPC/HTTP、MCP 错误与非法参数矩阵、历史冲突/恢复、模型 Goal、动画只读/依赖/取消回归共同构成验收证据；未声称全 Studio 鼠标旅程或算法输入穷举。

TypeScript 和定向 lint 通过；静态扫描无新增循环。P55-03 勾选，当前 13/30，下一项 P55-04。冻结循环 C2 已消失，仍需消除 C1/C3/C4；P56/P57/P58 均未验收，已登记旧打包回归失败保留。

看板页面补验通过：artifacts/round09-board-ui-OCGqZr，当前 13/30、43%，六阶段、任务 ID、历史切换、下载与窄屏检查通过；使用独立 5189 临时预览，检查后已停止。

## P55-04 在途：控制网格循环 C1

将确定性多边形三角化提取至 model/polygon-triangulation.ts，几何构建、控制网格与 OBJ 解析三个调用方直接引用；旧 geometry 模块不保留兼容 re-export。控制网格到 geometry 只剩 type-only 契约依赖。artifacts/r9-c1-module-scan.json 确认 C1 消失，连同先前 C2，冻结循环现剩 C3/C4；范围外既有 root-motion 循环仍明确保留记录。

证据 artifacts/r9-p55-c1-cycle.json：五类几何、七种负例、20 次重复构建和三个子进程确定性；控制网格拓扑/GLB/显式迁移/语义编辑/审批/人工与 AI 字节一致/回滚；OBJ 凹多边形、绕向和索引检查；类型及四文件定向 lint 均通过。未改数学结果或引入新能力。P55-04 未勾选，保持 13/30，继续 C3/C4。

## P55-04 完成：冻结四组循环消除

C3：场景形变编排迁至 animation-scene-morph-resource.ts，基础形变读取留在 animation-morph-resource.ts，重定向读取只依赖基础资源层；更新当前调用者，不保留旧导出。C4：模型材质资源读取提取为 model-material-inputs.ts，安全文件读取提取为 model-resource-read.ts；模型资源服务和动画运行时直接调用，后者不再加载含场景编辑功能的 ModelResourceService。路径、大小、哈希、材质身份校验和依赖结果保留，旧方法删除。

新增 check-r9-dependency-cycles.mjs：按 AST 排除 type-only 边，检查冻结四组任意成员都不再参与运行时 SCC；证据 artifacts/r9-dependency-cycles-CyWBTV/result.json 四组全部通过。范围外既有 root-motion 循环继续报告，未伪称全仓无循环。

汇总 artifacts/r9-p55-cycle-removal.json。形变重定向资源/五点采样、61 tick 运行和 30 tick 恢复、八个依赖版本、篡改与过期拒绝、MCP 精确逆事务通过；节点 layer 的 30+31、machine 的 15+46 恢复通过；材质共享消费/审批/编辑/回滚、模型人工与 AI 字节一致/基线守卫/多实例/跨进程/恢复均通过；类型与定向 lint 通过。

旧重定向测试传整份提案给 change.apply，已改为精确 id/proposalHash；P35 提交竞争测试改为要求 P54 全项目基线守卫先拒绝，并断言历史不变。首次运行的已准备资源夹具和缺少 binding 的 scene 结果均属错误输入，换用正确 command/binding 夹具后通过；没有放宽生产校验或删除行为断言。P55-04 勾选，当前 14/30，下一项 P55-05。

14/30 看板补验：artifacts/round09-board-ui-ueinPH，47% 与数据一致，六阶段、条目、历史切换、文档下载和窄屏检查通过。独立 5189 预览已停止；最终 TypeScript 复查通过。

## P55-05 完成：依赖门禁与接入说明

九条规则覆盖契约纯度、注册基础、领域与宿主隔离、状态归属、几何/资源/形变单向依赖以及四个退役入口。TypeScript 模块解析覆盖别名、重导出、字面量动态导入及类型引用；十三组正反例证明越界、间接耦合、未解析/计算导入和运行时循环可检出。类型边参与依赖规则而不参与运行时 SCC；范围外既有 root-motion 循环只允许原四条边，不允许扩大。

门禁发现资产 broker 对总 registry 的值导入实际只用于类型，已改为显式 import type，解除运行时间接耦合。资产真实领域回归（注入 HTTP fixture 四次）、TypeScript 和定向 lint 均通过。新增接入说明 docs/refactoring/ROUND-09-COMMAND-EXTENSION.md，边界规则 docs/refactoring/ROUND-09-DEPENDENCY-RULES.json；常规检查已接入 validation 清单。汇总 artifacts/r9-p55-boundaries.json，边界证据 artifacts/r9-dependency-boundaries-y7djGT/result.json。

P55 五项完成，总计 15/30；当前 P56-01。P56/P57 模块规则随实现补齐，三次扩展预算尚待 P58 实测，不能以接入文档替代演练；已登记的旧打包协议检查失败仍待 P58 修正，不豁免结项。

看板实测 artifacts/round09-board-ui-6zJoLF 通过：15/30、50%、P56 当前阶段、六阶段任务、历史切换、下载与窄屏。独立 5189 临时预览检查后已停止，未重启用户 Studio。

## P56-01 开始：共享预算现状

当前 model-build-executor.ts 与 model-import-preview-executor.ts 分别维护进程内 active 上限 2，无法约束两类相加或不同宿主进程的总并发；TransientPreviewQueue 只合并单个预览消费者的最新请求，不能代替全局预算。runtime 原生宿主仍使用 spawnSync，ChangeSet 提案分支仍需迁出同步工作。此为待整改现状，不是快慢隔离已完成。下一步建立共享任务身份、优先级、公平等待、并发/等待上限及取消生命周期，再接入四条冻结链路；保持 P56 五项未勾选。

### P56-01 在途：调度准入核心

新增 studio/tasks/admission.ts，集中定义目标任务身份、epoch/序号、项目 generation、attempt、两运行/十六等待预算、十秒队列期限和包含排队的总超时。交互优先但等待中的 batch 最多被四次交互启动超越；同一 runtime stream 只能按序启动，不能因为优先级或空闲槽重排 tick。取消/超时先进入 stopping，执行器确认释放前继续占用容量，过期或已取消结果不能被接受；项目 generation 失效只作用于所属宿主和旧项目代际。

artifacts/r9-task-admission-GikFOc/result.json 的九组行为断言通过，覆盖饱和、冒用 owner、重复释放、取消占槽、公平 FIFO、tick 顺序、队列与总超时、项目切换、相邻等待任务批量过期。测试在同一准入状态中模拟多个宿主身份，尚非真实跨进程验收。TypeScript、定向 lint 通过；artifacts/r9-dependency-boundaries-Pu7f9H/result.json 新增准入纯策略规则后十条规则通过。新增检查接入固定 validation 集合。

该核心仍是待接入的内部实现，没有宣称公共 tasks 模块已经交付；下一步完成跨宿主协调、执行资源释放确认与真实调用接入。P56-01 仍未勾选，总进度保持 15/30。

### P56-01 在途：执行生命周期与跨进程传输

tasks/index.ts 已提供协调器与私有传输组合入口，coordinator.ts 独占准入状态；宿主连接身份由协调器生成。执行适配器分别交付 result 和 closed，提前得到结果不释放额度；取消先拒绝调用者，只有执行器关闭确认才释放，关闭确认失败保持占槽并返回 TASK_RELEASE_UNCONFIRMED。执行器已关闭却不提交结果会产生协议错误并释放容量，不会无限等待结果。创建前取消、创建失败、项目关闭及重复回执均有明确处理。

transport.ts 采用本地 socket/命名管道、临时令牌、版本握手和有界 JSON 帧；宿主显式注入项目授权与注册执行器，不传输可执行代码。每个连接独立拥有任务，不能伪造 owner 字段或取消其他连接任务；关闭连接会取消所属任务。协调器模块新增禁止依赖领域算法和宿主的门禁，组合责任留给上层。

证据 artifacts/r9-task-coordinator-vBgABV/result.json：五组生命周期行为通过，包含真实 Worker 超时/终止、提前结果、取消确认、关闭不确认和不可变快照。artifacts/r9-task-transport-f9WNUA/result.json：两个真实子进程连接同一服务，混合模型/动画身份共享两运行+十六等待，下一请求 busy；ping 14.51ms、取消确认 15.10ms，峰值 Worker 2，两个客户端退出后 Worker 与队列清空。该测量是传输夹具，不能替代 P53 冻结四链路性能验收。TypeScript、改动文件 lint 及十一条边界规则通过，边界证据 artifacts/r9-dependency-boundaries-7UBPsu/result.json；两项常规检查已加入 validation。

尚需完成正式客户端 API、共享服务启动/发现与应用组合，并将四条生产链路接入后移除旧预算。当前没有把测试服务当成应用已共享预算，P56-01 及总进度仍保持未新增验收（15/30）。

### P56-01 在途：正式任务客户端

tasks/client.ts 提供 connectTaskClient、submit、cancel、invalidate、ping、close/closed，公开入口从 tasks/index.ts 导出。客户端在处理准入回执时同步注册结果等待，避免同一网络包中的立即结果早于 await submit 续体而丢失；握手、确认和结果均有有限等待，断线拒绝全部所属请求且不自动重放。结构化错误保留 code/message/details。原双进程测试客户端已改为调用正式 API，不再自行维护 wire 协议。

证据 artifacts/r9-task-client-A4SbTr/result.json 五组通过：二十个立即完成请求、诊断详情、错误令牌、关闭后拒绝、同包回执与结果、畸形回执、确认前及结果前断线。artifacts/r9-task-transport-70r3LN/result.json 使用正式 API 重验真实双进程共享容量与退出回收，通过。TypeScript、定向 lint 通过，新增客户端检查加入固定集合。

已核对 main 的现有资源 broker 生命周期及 MCP 环境连接入口。仅给每个 MCP 单独创建 coordinator 无法满足共享预算；后续应用组合必须覆盖 Studio 及独立 MCP 的共享服务身份、启动竞争和关闭行为，再接入实际算法执行器。尚未改动生产启动或当前四链路，P56-01 仍未验收，15/30。

### P56-01 在途：共享服务发现与启动竞争

tasks/discovery.ts 使用规范化私有目录生成稳定身份，完整令牌写入临时文件后原子发布，并发启动者保留同一令牌。首先连接已有服务；缺失时只调用一次启动适配器，再在有限时间内重试连接；连接成功为启动完成的依据。endpoint 由宿主注入，绑定独占本地端点选出服务；不靠覆盖 PID 文件抢占，也不删除存活服务的端点。原客户端断线请求不在此重放。

artifacts/r9-task-discovery-UdVs4i/result.json 五组真实进程检查通过：两个并发客户端和竞争服务进程最终进入同一服务；第三个宿主复用已有服务；原服务经空闲退出并确认终止后，新调用者可建立新实例；损坏令牌明确拒绝且不覆盖；启动失败只发起一次启动，在有限重试后返回结构化失败。临时文件无残留，测试客户端和服务进程均已退出。证据运行于 Windows 命名管道，未将其冒充所有平台的崩溃恢复验收。

公开 API 已包含 discoverTaskService，独立启动和 endpoint 适配仍由上层组合；生产计算服务入口、算法注册、Studio/独立 MCP 组合与四条慢链路迁移仍未完成。当前仅完成该基础设施增量，P56-01 保持未验收、15/30。新增定向检查已登记到 validation。

### P56-01 在途：真实模型计算服务

新增 model/model-task-adapter.ts 与 runtime/compute-service.ts，明确注册模型构建，输入只接受 source 与材质依赖数据；拒绝任意 workerUrl 或尚未注册的计算链路。runtime/compute-service-host.ts 是独立进程组合入口，通过私有父进程 IPC 接受启动参数，绑定共享端点，最后连接退出且无任务后空闲关闭。构建脚本已登记 compute-service/host.js，与既有 model-worker/worker.js 配套；仅在 artifacts 中定向构建验证，没有发布、安装或重启用户 Studio。

原模型执行器新增 closed 回执，只有 Worker terminate 确认后才成功；终止失败不虚假减少活动计数。缓存命中没有 Worker，closed 立即完成。P35 模型 Worker 和持久模型任务回归均通过，包括取消、缓存、跨进程任务所有权、退出恢复与竞争。

首次完整结果比较发现普通 JSON 编码丢失负零；保留深比较断言，传输使用支持的 Node rawJSON 数值编码保持 -0，增加正负零客户端回归。帧上限按现有 16 MB 源码、16 MB 材质及 JSON 转义预算调整为 64 MiB，仍有界。artifacts/r9-compute-model-DI7Sbn/result.json 使用冻结 200 部件源文件和哈希，证明真实共享客户端→注册适配器→Worker 的完整结果一致、诊断透传、非法执行器参数拒绝、双客户端排队与取消后释放；artifacts/r9-task-client-WYChTf/result.json 通过数值与客户端回归。

源码计算进程证据 artifacts/r9-compute-service-host-2fk32D/result.json；隔离构建产物位于 artifacts/r9-compute-bundle-zhSDrg，真实构建进程的完整结果一致性及空闲退出证据 artifacts/r9-compute-service-host-O7eFcY/result.json。TypeScript、定向 lint、十一条边界门禁通过。现有 Studio/独立 MCP 调用点尚未迁入该服务，旧独立预算尚未删除；这不是四链路性能验收，仍保持 P56-01 未验收、15/30。

### P56-01 在途：现有模型任务调用点已迁入

ModelBuildJobs 已通过 model-scheduled-build.ts 调用 runtime/compute-client.ts；后者按计算入口所属安装共享私有服务目录，并为当前进程合并活动连接。启动使用固定计算入口与私有 IPC，不传输代码；调用结束释放连接，不在传输失败时回退本进程计算。AIGAME_COMPUTE_SERVICE_DIRECTORY 可用于隔离检查；R9 总检查入口强制使用本轮 artifacts 私有目录，避免测试占用用户计算服务。

补齐远端 released 回执及 RemoteScheduledTask.closed。取消先拒绝结果，关闭回执在真实执行器释放后才成功；断线不能伪造关闭确认。模型持久任务等待该回执再结束本地跟踪，保持远端取消/恢复等待原执行器退出的语义。协议与生命周期证据 artifacts/r9-task-coordinator-TyeZ2S/result.json、artifacts/r9-task-client-KuF1iU/result.json、artifacts/r9-task-transport-LvXFO1/result.json。

移除低层模型 Worker 的独立两任务限额，重计算额度唯一归共享协调器。原 ModelBuildJobs 两任务限制替换为十八个本地生命周期保留上限（共享预算 2+16），专门限制缓存命中和等待持久化时的本地内存/状态保留，不把它作为另一套执行并发预算。对应旧测试更新为低层执行器释放测试及十八个本地待保存任务背压；共享双槽仍由真实共享服务回归约束。artifacts/r9-model-job-service-kZbqpb/result.json 包含原持久任务完整回归、源哈希和日志，验证幂等、缓存、改源拒绝、取消恢复、跨进程取消/所有权和写锁竞争。真实共享模型重算 artifacts/r9-compute-model-4BVaT5/result.json 通过，类型、定向 lint 和依赖门禁通过。

这次迁移覆盖 Studio/MCP 共用的 ModelBuildJobs 源码入口，尚未执行整套桌面交互验收，也未接入 runtime tick、ChangeSet 和动画/导入预览；新共享客户端的打包调用链仍需补验。P56-01 继续在途，15/30，不以模型单链路通过替代四链路验收。

### P56-01 在途：动画查询接入与构建调用检查

现有 startAnimationQuery 入口已迁入共享服务，animation-task-input.ts 校验载荷，animation-task-adapter.ts 调用既有子进程执行器。模型与动画使用同一项目身份和协调器预算；动画查询不再受原执行器独立两槽限制。其他导入/资源预览的旧限制仍待迁移，不能视为全部预览完成。进度通过任务协议传递，取消后忽略进度；消费者回调异常取消所属任务，资源关闭确认后才释放额度。

源码证据 artifacts/r9-animation-query-service-KO1hkT/result.json 通过既有 P52 查询回归，包含同步/异步及 MCP 结果一致、第三请求排队、取消、进度回调失败后的清理、过期依赖拒绝和无写入。首次使用不含 strip 骨骼 LOD 资源的夹具导致 ENOENT，已改用完整场景夹具 p52-bone-lod-scene-rNLNhM，未放宽业务断言。客户端、协调器、传输证据分别为 artifacts/r9-task-client-uAgrfx/result.json、artifacts/r9-task-coordinator-8OJktj/result.json、artifacts/r9-task-transport-8IPvba/result.json；类型检查、定向 lint 和十一条依赖规则通过（artifacts/r9-dependency-boundaries-2eLvFG/result.json）。

模型构建调用检查 artifacts/r9-model-job-bundle-ph24YU/result.json 验证隔离 Node22 目标构建的 ModelBuildJobs→计算服务→Worker，保留完整持久任务检查；该证据产生于本次动画/进度增量之前。动画构建证据 artifacts/r9-animation-query-bundle-Nhjqyk/result.json 验证当前编译调用方→编译计算服务→编译预览子进程的同组查询断言，记录构建文件哈希。源码与构建检查均已登记 validation。以上均不代表完整桌面或四链路冻结性能验收，P56-01 保持未勾选，总计 15/30。

### P56 在途：原生宿主异步适配器

runtime/adapters/script-host.ts 提供固定无 shell 参数的异步进程调用，宿主路径由应用组合提供；结果和资源关闭分别确认，取消/超时/输出超限立即拒绝结果，实际 close 后才确认释放。默认执行上限 30 秒、stdout/stderr 合计 64 MiB，保留 QuickJS 超时诊断映射。适配器不拥有会话、tick 或随机数状态。

真实进程生命周期检查 artifacts/r9-script-host-d8IVAF/result.json 通过 UTF-8 输出、CPU 忙循环期间的取消、关闭后 PID 消失、超时、输出限额、QuickJS 错误、普通失败、缺失可执行文件和非法预算。取消确认小于 100ms、实际退出小于 1000ms。此处使用 Node stdin 作为进程夹具，不能证明原生游戏计算结果一致。当前 ProjectScriptRuntime/RuntimeSessionService 尚未接入，spawnSync 尚存；后续须同步迁移会话调用点及 generation/tick 状态提交，不能把本适配器当作 runtime 慢链路已完成。保持 15/30。

### P56 在途：runtime 实际调用迁入异步原生宿主

ProjectScriptRuntime.run 已使用 script-host 异步适配器，原生 spawnSync 分支删除；会话推进、重启、热重载及当前调用方同步改为等待结果。runtime 重计算命令进入已有 executeAsync，execute 同步入口明确拒绝这些命令；文件事务仍使用原同步提交和写锁。定时推进拒绝重入，停止/销毁取消正在运行的会话，代次不符的结果不能覆盖当前会话或发布为新快照。推进期间默认输入进入下批 tick，暂停状态在结果返回后保留。

ChangeSet.test 因运行检查异步化改为 Promise；等待结束后在事务锁内校验 ChangeSet 文件版本和项目指纹，再保存结果。异步期间发生回滚或项目修改时拒绝迟到结果。对应 P32 注入测试迁到实际 executeAsync 调用点，仍保留原失败断言；所有改为异步的方法调用方和异常断言已同步迁移，未保留同步原生执行桥。

汇总 artifacts/r9-runtime-migration-MGzODk/result.json 的八项通过：新增真实原生运行/会话竞态/回滚后迟到测试保护，以及既有 P18 脚本与编译缓存、P30 有界推进、P31 运行断言/测试报告/UI 内容断言和 P32 ChangeSet 隔离。P30 比较 221 个快照并通过 MCP；新增竞态覆盖拒绝并发 tick、等待期间输入、暂停、停止、重启和命令快照保护。TypeScript、全部本次改动调用方定向 lint、十一条依赖规则通过（artifacts/r9-dependency-boundaries-j4GqfI/result.json）。

该增量只迁出原生等待；项目解析/编译/结果投影仍在调用进程，runtime 尚未加入共享任务预算，独立测试运行及完整宿主退出取消仍需整体验证。P53 冻结基线脚本保持不变，不能直接用其旧同步调用方式测量当前性能。四链路冻结性能验收、会话模块最终路径及完整取消链路尚未完成，P56 各项继续未勾选，总计 15/30。

### P56 在途：runtime 运行计算迁入共享 Worker

ProjectScriptRuntime.run 已成为共享服务调用入口；原计算实现迁到 runtime-computation.ts，由 runtime-compute-worker.ts 执行运行路径的读取、解析、编译、资源准备和结果投影。runtime-task-adapter.ts 的 RuntimeTaskPool 归计算服务所有，最多缓存两个 Worker；当前执行受统一协调器两槽限制，空闲缓存不执行任务。任务完成须收到 Worker 空闲确认并确认原生子进程 close，取消时终止 Worker 并回收原生进程。此处区分执行并发与空闲缓存数量，不声称所有类型的驻留 Worker 合计最多两个。

原生子进程由共享服务持有，计算 Worker 通过私有消息请求固定宿主执行，不能传入任意可执行程序；服务校验项目身份、代次和有序会话流。普通 Studio/MCP 使用所属安装的原生宿主；宿主替换仅由服务组合的可信配置注入。显式 compile、startupScene、projectRevision 目前仍为应用进程内检查接口，尚需结合会话启动/热重载与冻结快读场景核对，不将其误计为全部入口已隔离。

八项当前调用回归 artifacts/r9-runtime-migration-qiSfeJ/result.json 通过。专门计算检查 artifacts/r9-runtime-computation-GyjqlI/result.json 使用冻结 runtime 项目和 200 部件模型，验证结果语义一致（明确排除耗时及分配器用量）、Worker 复用、原生执行阶段取消、固定宿主与代次拒绝、模型/runtime 双客户端混合执行峰值 2、最终队列和 Worker 清空；模型原有共享计算检查 artifacts/r9-compute-model-FRRdOi/result.json 通过。TypeScript、定向 lint 与十一条依赖规则通过（artifacts/r9-dependency-boundaries-v0Y26N/result.json）。

隔离构建证据 artifacts/r9-runtime-bundle-pG0ksj/result.json 覆盖编译后的调用入口、共享计算服务和 runtime-worker；新增 worker 已登记正式构建脚本。首次构建发生 Rust String 转 NAPI string 失败，定位为原生可执行文件 URL 被构建器处理；改用安装目录的文件路径解析后通过，未替换原生算法或减小夹具。源码/构建检查已登记 validation。

尚未覆盖计算服务被强制杀死后的原生子进程回收，也未完成 ChangeSet 提案迁移、四链路冻结性能、所有项目关闭/切换路径及最终模块入口整理。总计仍为 15/30，P56 各项保持在途。

### P56 在途：普通 ChangeSet 提案接入共享预计算

proposeAsync 不再把非动画提案退回同步 propose。当前 Studio 领域入口及 MCP 普通创作、输入、碰撞和文件提案进入 changesets/preview-task.ts，再由统一 changeset 队列执行；复制项目和预计算仍复用一份 prepareProposal 算法。原动画专用提案名称和 kind 已改为通用 changeset-preview，相关调用与临时目录断言同步更新。动画审批仍有独立职责，未改为自动批准。

服务只接受已安装的 kernelctl/player 路径及结构化输入，工作副本目录只能由执行器创建。父执行器在子进程 close 后清理副本，清理完成后才确认任务释放；进程或清理未确认不能提前让出额度。ProjectError 的代码和 details 经子进程及共享服务透传。普通提案最后的指纹复核改用可取消、分块的异步文件读取，遍历与哈希协议不变；实际提交锁内仍保留同步指纹校验，未取消审批、提交或回滚守卫。

artifacts/r9-changeset-preview-bpS3Gj/result.json 使用冻结的 128×65536 字节项目，通过普通提案哈希/差异一致、不批准不应用、领域错误、构建时取消、临时副本清理、过期候选不落盘和取消指纹读取。artifacts/p48-animation-background-No7sLA/result.json 保留原动画提案、审批、回滚与取消检查；取消构建的附加断言也通过。领域入口检查 artifacts/r9-changeset-domain-qm9AA2/result.json、模型共享计算 artifacts/r9-compute-model-ocs0rA/result.json、I02 普通/修改/新增/删除/noop/冲突回归 artifacts/r9-changeset-baseline-4c0iwp/result.json 通过。TypeScript、定向 lint、十一条依赖规则通过（artifacts/r9-dependency-boundaries-WboUW6/result.json）。新增普通提案检查已登记 validation。

同步 propose 及资产候选选择中的同步调用仍待迁移，反向提案和最终文件归属整理也未收尾；本次不把异步入口覆盖解释成所有调用方均完成。服务强制退出回收、四链路负载、完整项目生命周期与构建后的普通提案链路仍须验证。当前 15/30，P56 未新增验收。

### P56 在途：资产候选选择改为异步准备与受控保存

StudioAssetJobBroker.select 已改为异步，Electron 及当前脚本调用方同步等待结果。选择开始时复制任务状态并记录版本；副本中的媒体复检和选择数据不会提前修改权威任务。提案经共享计算完成后再次核对当前任务，发生新拒绝或其他更新则丢弃结果；通过后才同步保存提案、关联审核决策并更新任务。

ChangeSet 服务新增 prepareProposalAsync/persistPreparedProposal 两阶段边界。准备阶段不保存提案；返回对象只作为当前服务持有的单次凭据，实际存储内容来自私有快照。复制凭据、跨服务提交、重复使用不能通过；修改返回对象不能修改将要保存的操作。proposeAsync 组合这两个阶段；没有增添自动审批或应用路径。

artifacts/r9-asset-selection-nzczxF/result.json 通过真实共享预计算下的新拒绝保护、并发选择不覆盖/不产生第二份提案、后续重复选择幂等、凭据不可伪造/篡改/重复使用。范围为同 broker owner，未宣称跨独立 broker 的事务协调完成。普通提案回归 artifacts/r9-changeset-preview-zkVq2J/result.json、五项 attempt 回归 artifacts/r9-asset-attempts-yZB77u/result.json 通过。check-p29-reviewed-import.ts 通过五文件原子引用更新、篡改拒绝及精确回滚；check-p31-audio-master.ts 通过原始音频保留、审批导入和回滚；材质链证据 artifacts/p43-generated-material-FVjpCR/result.json 通过，无真实供应商调用或费用。TypeScript、八个迁移调用文件及相关实现定向 lint、十一条依赖规则通过（artifacts/r9-dependency-boundaries-uVkq0v/result.json）。新选择竞态检查已登记 validation。

剩余同步 propose 公共入口、反向提案及最终模块文件归属仍待收拢；四链路性能和宿主强制退出回收尚未验收，维持 15/30。

### P56 在途：公共提案入口统一异步

普通提案现在统一为异步 propose；proposeRollback 经同一共享 changeset 队列准备反向操作。原同步公共 propose 与 proposeAsync 别名已删除，当前调用方、辅助夹具和拒绝断言同步迁移。prepareProposal 仅保留一份 worker 内预计算算法；审批、提交锁、撤销、审计及恢复仍保留既有守卫。宿主将取消信号同时传给普通和反向提案。

汇总证据 artifacts/r9-proposal-async-migration.json：类型检查、定向 lint、依赖门禁通过；普通提案与资产选择回归通过，五个原始缺陷、六种提交基线场景、三种补偿场景及八个崩溃恢复边界通过。领域检查增加公共 Promise 返回、取消反向提案不落盘、目标哈希过期不落盘与正常审批应用断言。P48/P52 动画提案、审批、取消、过期保护及反向操作通过。P48 首次临时目录断言被并行测试干扰，改为每项检查独立临时目录和服务目录后复验通过；未放宽清理断言。

归档时发现历史 scheduling-baseline.mjs 当前 SHA-256 为 c070358158dca7d0c711ff462be9a15b60764aabb3d29ad3663863d5998c3855，与 P53 记录的 87defb3571decb14829005498e4dacadd909ff1cbf2b6e1aea8d3cd2bfc42d14 不一致。本次未改写该脚本或原始期望哈希；偏差登记在汇总证据，须在 P56 性能验收前核清来源并验证冻结夹具，不能把现脚本当成原始版本或重录更轻基线。

最终文件归属、四链路冻结性能、服务强制退出回收和完整项目生命周期仍待完成。当前保持 15/30，P56 未新增勾选。

### P56 在途：基线完整性恢复与四链路性能红灯

历史脚本偏差已核清并恢复。artifacts/r9-rollback-00xezc65 与 artifacts/r9-rollback-gg408h1d 内两份脚本均匹配 P53 原始哈希；逐行比较仅有 ChangeSet 服务导入路径和 proposeAsync → propose 两处差异。已保存修改后副本，并从哈希核验通过的备份恢复原始字节。上段及旧迁移证据中“本次未改写该脚本”的说法不准确：该轮全局入口名替换也改到了历史脚本，特此更正。原始期望哈希与冻结项目数据未调整，恢复证据为 artifacts/r9-baseline-integrity-restored.json。

新增 scheduling-fixture.mjs 校验历史 runner、model/animation 哈希及四个项目备份的逐文件完整清单，复制后再次核对。新的 check-r9-scheduling-performance.mjs 使用当前正式共享计算入口，复用同一负载、一次预热、100 次/20ms 快查询、至少两秒连续工作及原始 p95≤100ms/max≤250ms 门限；不运行旧版本专用的历史测量入口。

artifacts/r9-scheduling-performance-dlDs7z/result.json 四条链路均失败：runtime p95/max 为 4391/4617ms，ChangeSet 为 4707/4941ms，model 为 4457/4678ms，animation 为 4657/4922ms。快照调用自身约 60–70ms，100 次查询排队累积。诊断 artifacts/r9-snapshot-profile-FiqRwb/result.json 对十次独立快照记录同步子进程耗时：每次 git status 阻塞约 71–91ms，其余工作约 4–21ms。慢计算移出主线程并未消除快读入口内的同步 Git 等待，P56 不能验收。

该性能检查已加入结项必需门禁，当前红灯不得豁免。下一步先迁出快照中的同步 Git 查询并保留状态更新语义，再复验四链路，随后继续服务强制退出回收及项目生命周期验证；保持 15/30。

### P56 在途：快照 Git 读取异步化，四链路快查询达标

workspace-git-status.ts 持有每个工作区的派生 Git 状态和一个在途读取，使用异步 execFile、5 秒超时与 4MiB 输出上限。querySnapshot 等待读取并组装同一 WorkspaceSnapshot DTO；仅合并在途请求，完成后的下一次请求重新读取，每个调用者取得独立副本。snapshot 是 owner 内部投影，Git 注释来自最近完成的读取，不承担提交授权。实际 Electron workspaceSnapshot、命令完成后的快照与 MCP project.list_files 已使用 querySnapshot。关闭工作区会中止读取并拒绝旧查询，Electron 返回前还检查当前 owner。

移除了 #listFiles 中逐次同步 Git 等待，未删除 Git 信息。显式源码管理命令保留自身命令执行语义，diff/status/stash 结果使用该操作取得的 Git 状态；这些显式操作的全面异步迁移不由本项冒充已完成。-z 格式解析保留中文、空格与重命名目标，避免把文件名里的箭头当成字段分隔符。

artifacts/r9-workspace-query-DwJvtB/result.json 验证 12 个并发读取只启动一次查询、等待期间事件循环可响应、完成后读取外部编辑、各调用者副本隔离、中文空格文件名、暂存重命名、冲突解析、diff/stage/unstage/restore 与关闭后拒绝结果。TypeScript、定向 lint 与依赖边界通过（artifacts/r9-dependency-boundaries-4kVcET/result.json）。新增快照检查已纳入结项清单。

首次只合并 Git 子进程时 model p95 为 116.6ms，证据 artifacts/r9-scheduling-performance-LdzMGS/result.json 保留为失败。随后将同一在途快照的文件扫描和组装也合并，没有延长缓存或降低门限。artifacts/r9-scheduling-performance-GXw93K/result.json 四链路均通过：runtime p95/max 81.1/88.7ms，ChangeSet 84.3/106.8ms，model 79.4/86.3ms，animation 78.9/92.9ms；输入、预热和计时沿用冻结规则，当前正式快查询为 querySnapshot。该结果证明本次 headless 快查询负载，未替代真实 Electron 输入延迟、混合预算和全部生命周期验收。

既有 P26 日常流程回归已通过，日志 artifacts/r9-p26-query-regression-final.log。首次发现 15 字节伪 WAV 被当前解码器拒绝，已换为完整 PCM WAV；旧测试要求初始化时自动改写历史供应商配置，与审批写入规则及本轮不承担历史兼容的约束相冲突，已移除该历史场景，并将当前格式场景改为供应商发现可用且配置字节不变。真实生产解码、审批、取消与只读保护未放宽。早期失败日志保留为 artifacts/r9-p26-query-regression.log / r9-p26-query-regression-fixed.log。

当前仍为 15/30；下一步继续服务强制退出资源回收、项目切换和最终模块归属收尾，不把四链路单项性能通过视作 P56 已完成。

### P56 在途：Windows 计算服务进程树守护

新增独立 studio-compute-guard 原生程序，在服务接受任务前创建私有、不可继承句柄的 Windows Job Object，将服务加入 kill-on-close 作业；守护程序先于作业绑定生成，不属于该新作业。它持有父进程句柄等待退出，父进程死亡后关闭唯一作业句柄；守护自身死亡也会释放句柄并终止服务及其后续子孙进程。不会按进程名清理或重放丢失请求。依据 Windows Job Objects 文档：https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects 。

compute-service-host 在 Windows 上等待固定守护入口 READY 后才绑定任务端点；启动失败不接受计算任务。compute-native-path 统一解析安装目录内的固定原生程序名，不接受请求提供的可执行路径。Rust FFI 仅位于新守护 crate 的 Windows 模块，使用拥有型句柄和逐点 safety 说明；该 crate 默认 deny unsafe，局部允许 OS 调用，原工作区其他 crate 的 forbid 设置未放宽。cargo build/clippy -p studio-compute-guard --offline 通过，Clippy 警告视为错误。构建和打包脚本已登记守护程序，没有执行发布、安装或重启用户 Studio。

artifacts/r9-compute-process-guard-p0yBvM/result.json 在隔离父/子/孙进程中真实强制退出父或守护，全部受测进程分别约 15ms/24ms 内退出，低于 1000ms；测试仅操作自己启动并记录的 PID。artifacts/r9-compute-service-crash-B1ttht/result.json 使用正式服务入口，在真实原生计算和预览启动后强制结束服务：两条请求均返回 TASK_TRANSPORT_CLOSED，无重放，无存活服务子进程，权威 review.txt 未改动。此处使用单独故障模块维持原生计算，未改变冻结性能夹具，也未提高原生 25 秒执行上限。

构建后运行链路 artifacts/r9-runtime-bundle-dOF0pe/result.json、源码运行生命周期 artifacts/r9-runtime-async-Ks8PUL/result.json 通过。TypeScript、定向 lint、依赖边界（artifacts/r9-dependency-boundaries-t1dkle/result.json）通过。两个 Windows 崩溃检查已加入结项门禁，未宣称 Unix 同等保障已经完成。

同时修正临时目录验证链：compute-client 只新增转发宿主 TMP/TEMP/TMPDIR，使隔离检查实际观察到服务副本。P48 增加“取消前必须观察到新副本”的断言，再验证取消后副本移除；artifacts/p48-animation-background-bXVu6r 下检查通过，控制台附加清理断言亦通过。之前仅比较检查进程临时目录可能漏看服务目录，因此本次加强验证，不能沿用旧断言声称服务目录已被覆盖。

硬退出证据仍明确记录一个遗留预览目录 aigame-changeset-preview-qW2KPW：进程回收完成不等于临时文件恢复完成。下一步须建立服务所有的临时资源恢复与清理，再收尾项目切换、最终模块归属及真实 Electron 验证。当前 15/30，不新增 P56 勾选。

### P56 在途：服务私有临时资源的崩溃恢复

compute-scratch.ts 将预览副本放入安装对应的计算服务私有目录，根名由端点身份派生，不依赖启动宿主的 TEMP 取值。storageDirectory 只由 compute-client 经启动子进程私有 IPC 传入，不属于外部任务载荷。服务确认端点绑定成功后才核验所有权、恢复中断的所有权记录发布并清理上次遗留副本；清理完成后才允许握手及任务接收。竞争启动失败的一方不会执行恢复。

根目录、目标路径和所有权记录均须通过校验；只清理指定预览命名空间中的真实目录，未知文件、错误所有权或顶层目录链接保留并使启动失败。递归清理嵌套链接时只删除链接，外部目标内容保持。所有权通过 pending 文件再原子改名发布，空写入、部分写入及完整写入后尚未改名的恢复均有检查。服务正常取消仍等待子进程关闭及副本删除；硬退出留下的副本由下一次同一服务启动恢复，未声称服务尚未重启时文件已经消失。

artifacts/r9-compute-scratch-vbW3kJ/result.json 验证以上所有权、边界、发布中断、启动握手等待、竞争启动和恢复失败释放端点场景。artifacts/r9-compute-service-crash-go3Yrv/result.json 在正式服务真实原生计算与 ChangeSet 预览中强制退出，再启动同一端点，确认实际遗留副本被清除、无残留预览目录、无关临时文件和权威项目文件保持原样，两条原请求仍是 TASK_TRANSPORT_CLOSED，没有自动重放。私有根中的所有权记录会保留，作为后续启动的归属证据。

当前服务启动调用方和临时目录检查同步迁移。P48 取消前观察真实副本、取消后移除通过（artifacts/p48-animation-background-rmvOF9）；普通提案 artifacts/r9-changeset-preview-XZ2RoX/result.json、P52 审批/取消/拒绝竞态/反向操作 artifacts/p52-animation-approval-e4PDpT/result.json 通过。跨进程传输 artifacts/r9-task-transport-PD5D2i/result.json、竞争发现 artifacts/r9-task-discovery-G6AFMK/result.json、正式服务入口 artifacts/r9-compute-service-host-WDrete/result.json、隔离构建运行 artifacts/r9-runtime-bundle-GF2KsH/result.json 通过。TypeScript、定向 lint、依赖门禁 artifacts/r9-dependency-boundaries-c47mrP/result.json 通过；新增所有权恢复检查已纳入结项门禁。

当前保持 15/30。下一步针对四条正式链路做共享预算、满载背压与公平性联合验收，再完成最终模块文件归属、项目切换及真实 Electron 验证，按证据逐项勾选 P56。

## P56-01 完成：共享调度联合验收

聚合证据 artifacts/r9-p56-shared-scheduler.json 核验九份通过报告及当前源码 SHA-256。生产组合点注册 runtime、ChangeSet、模型和动画四条真实链路；两个独立请求进程共享全局两槽、每项目两槽和 16 个等待位，超额返回 TASK_BUSY。16 个排队计算全部成功并释放，交互连发上限四次、同类 FIFO 与有序 tick 由策略门禁另行精确验证。满载 ping 14.91ms，取消确认 4.89ms，实际停止释放 30.75ms；此处不是 Electron 输入延迟指标。

联合检查 artifacts/r9-production-scheduling-XNPVYT/result.json；身份/策略 NJcBvb、协调器 FQNZgU、客户端 8e6AUt、传输 PWKJoz、发现 7QR1Sm、正式服务 WDrete、隔离构建 GF2KsH 和依赖门禁 XGuAJ5 的完整路径见聚合证据。聚合时发现客户端夹具哈希已变，已重跑客户端及传输门禁，未使用旧哈希报告冒充当前证据。冻结性能基线脚本哈希保持原值。

P56-01 勾选，总计 16/30（53%），P56 1/5。下一项 P56-02；runtime/session 最终入口、ChangeSet worker 文件归属、3D 适配器边界及完整项目生命周期和真实 Electron 性能仍须逐项验收。Windows 证据不代表 Unix 原生进程守护或陈旧 socket 恢复已实现；未发布、安装或重启用户 Studio。

16/30 看板补验：artifacts/round09-board-ui-qUAUH5 通过六阶段、53% 进度、任务条目、历史切换、文档下载和窄屏检查；TypeScript 通过。独立 5189 预览检查后停止，未操作用户 Studio。

## P56-02 在途：runtime 会话入口收拢

studio/runtime/session/index.ts 统一公开 ProjectScriptRuntime、RuntimeSessionService 及相关类型；project-runtime.ts 负责应用侧计算调用，session-service.ts 独占 tick、generation、输入、事件、快照与在途取消。两个旧文件已删除，62 处当前引用及证据路径已迁移，不保留兼容转发；冻结历史调度脚本原样保留。

新增入口依赖门禁阻止模块外直引私有实现，并禁止会话模块通过中间导出依赖 Electron、server 或工作区注册表。入口消费者规则不宣称拥有全仓源码，因此不把正常 CSS 导入当作未解析代码；原受管模块的解析和动态导入检查保持。13 条规则、16 项断言通过。

证据 artifacts/r9-session-entry-migration.json：八项 runtime/调用方回归、隔离构建调用、类型检查与定向 lint 通过。当前 16/30，P56-02 尚未勾选；下一步迁出 start/exportInputLog/hotReload 中的修订、启动场景和编译同步检查，复核异步期间 generation/输入录制的状态提交，再完成确定性验收。显式构建调用方的同步 compile 需同时审查迁移范围，不能以文件移动替代计算隔离。

## P56-02 在途：启动准备与输入记录修订检查异步化

prepareSession 把启动场景读取及全项目 revision 计算送入原 runtime 共享队列/Worker；会话独占准备期间的 AbortController、实际结束等待和 generation 提交守卫。暂停发生在准备期间会保持暂停；准备完成前输入明确拒绝，避免先接受再被初始状态覆盖。启动失败释放在途归属，替换会话等待旧准备结束，旧结果不能启动新 Tick。

projectRevision 公共方法统一返回 Promise，exportInputLog 在共享 Worker 计算修订，并在返回后核对 generation、sequence 和暂停状态。等待期间新增输入导致检查点冲突，停止导致旧导出失效；不会把旧输入记录写入新会话。registry 与 MCP 导出分派同步改为 executeAsync，原同步入口明确要求异步调用。计算后保存内容寻址的派生记录，审批和游戏权威数据语义不变。

九项定向场景 artifacts/r9-runtime-preparation-z3uA6I/result.json 已通过，包括真实 Worker、取消/替换/暂停、非法 operation、显式 scene、导出竞态与真实 registry 落盘；该检查加入结项必需门禁。八项原有回归 artifacts/r9-runtime-migration-1Uul4Z/result.json 通过；随后补充的准备暂停守卫由上述定向场景及隔离构建 artifacts/r9-runtime-bundle-fpEpD9/result.json 验证。TypeScript、定向 lint 和依赖门禁 artifacts/r9-dependency-boundaries-hIHBgs/result.json 通过。

当前仍 16/30，P56-02 未勾选。下一步迁出 hotReload/显式 compile，核对 build 调用方的异步传播；公开 startupScene 的独立调用仍同步，需要一起收拢。输入记录读取等相关同步校验还需按目标调用链核对，不能把本增量解释成所有 runtime 编排均已退出同步计算。未运行发布或安装，未重启用户 Studio。

## P56-02 在途：共享编译与热重载

ProjectScriptRuntime 已移除本地 RuntimeComputation 实例；compile、startupScene、prepareSession、projectRevision 与 run 均走同一个受预算约束的 runtime Worker。session 对算法仅保留 type-only 引用，新增依赖断言禁止重新加载本地算法。热重载编译纳入会话在途归属，停止会取消并拒绝迟到结果，编译失败恢复原状态，编译期间暂停保持；restart-authoritative 仍按原规则重建权威状态，preserve-presentation 保持 Tick。

构建服务及现有 Electron、MCP、检查脚本调用方同步改为 await 编译/构建结果，不保留同步兼容入口。新增同服务 BUILD_BUSY 守卫，以及编译后输出前的完整修订复核；失败释放构建归属，已有输出文件逐字节保持。构建夹具原本带有 out，检查已改为前后完整清单与哈希比对，没有删除旧产物来制造通过。本项只验证隔离的构建前置逻辑，未运行完整发布、安装或实际用户项目打包。

证据：artifacts/r9-runtime-compilation-wYhDox/result.json 七组共享编译/热重载/构建前置检查；artifacts/r9-runtime-preparation-AXezqU/result.json 九组准备/导出检查；artifacts/r9-runtime-migration-VVi82q/result.json 八项既有回归；artifacts/r9-runtime-bundle-CTWLM2/result.json 隔离构建调用；artifacts/r9-dependency-boundaries-JIA7nd/result.json 13 条规则、18 项断言。P23 持续会话/共享投影检查、TypeScript 与定向 lint 通过。冻结历史调度脚本 SHA-256 保持原值。

当前仍 16/30；P56-02 尚待 replay/input-log 目标调用链中的同步校验核对及最终验收汇总。构建中其他文件整理/打包操作没有被宣称为整条后台构建任务；不扩展本轮为全仓构建系统重写。

## P56-02 完成：runtime 计算隔离与稳定会话入口

聚合验收 artifacts/r9-p56-runtime-isolation.json 核验七份通过证据及其当前源码哈希。runtime/session/index.ts 是统一应用入口，session-service 独占 Tick、generation、输入、事件、快照和在途生命周期；project-runtime 只提交共享计算，不再创建本地算法实例。旧 project-script-runtime.ts 和 runtime-session-service.ts 已删除。准备、编译、启动读取、完整项目 revision、输入记录校验及 Tick 计算均在受预算约束的 Worker 内执行；原生等待由进程适配器异步处理，关闭回执控制资源释放。

本次补齐 input-log 读取的 Worker 校验和工作区关闭取消，保留缺失、篡改与版本冲突拒绝；registry/MCP 当前调用方已迁移。收口审查另移除了 runtime.start/test.run/runtime.run_replay 与 step_tick 的两条旧格式同步内核运行回退及其专用结果投影；不支持的 Scene 版本现在明确拒绝。只用于旧格式行为的历史证据不代表当前支持承诺，P58 清理核对时继续区分历史记录与当前门禁。

13 项回归 artifacts/r9-runtime-migration-rl6A71/result.json 全通过，包括 P23 连续会话、P24 物理事件、P30 生命周期/有界推进、编译缓存、异步竞态、输入记录、热重载及 ChangeSet 隔离。真实 Worker/原生语义与取消证据 artifacts/r9-runtime-computation-vYHFH5/result.json，隔离构建 artifacts/r9-runtime-bundle-Qj5Cav/result.json，依赖门禁 artifacts/r9-dependency-boundaries-2uDt7W/result.json。TypeScript 和定向 lint 通过。

四条冻结性能场景 artifacts/r9-scheduling-performance-reih2g/result.json 全通过；runtime p95 91.67ms、最大 113.04ms，ChangeSet 87.58/92.14ms，模型 78.38/87.51ms，动画 79.11/81.55ms。冻结夹具和原始基线脚本哈希未改变。这是快照读延迟证据，不能替代 P56-05 的真实 Electron 输入与项目切换检查。

P56-02 勾选，总计 17/30（57%），P56 2/5；下一项 P56-03。普通 replay/test 定义的小型读取仍在编排层，构建的其他文件整理与打包不在本项重写范围。P56-03/04 计算文件归属及 P56-05 完整生命周期门禁继续保留；未发布、安装或重启用户 Studio。

17/30 看板补验：artifacts/round09-board-ui-S2tj4F 通过 57% 进度、六阶段条目、历史切换、文档下载与窄屏检查。独立 5189 预览已停止，未操作用户 Studio。

## P56-03 在途：ChangeSet 预计算归属迁移

通用提案从 model-import-preview-worker/executor 移到 changesets/preview-protocol.ts、preview-worker.ts 和 preview-executor.ts。preview-task 只依赖本领域协议与执行器，模型 Worker 的 changeset-preview 分支和原通用执行函数已移除。独立 changeset-preview-worker 构建入口已登记，隔离构建确实执行当前提案链路，不保留旧路由转发。动画专用审批等非通用提案处理仍在原领域路径，本次没有顺带改变审批提交语义。

runtime/adapters/preview-process.ts 是双方共用的进程原语，仅依赖 Node 子进程和 URL；不持有领域队列、模型算法或 ChangeSet 状态。身份、结果匹配与错误解码由领域适配器提供；计时、输出上限、取消和 close 回执由原语负责。ChangeSet 执行器独占新建临时副本目录，closed 必须包含进程关闭及副本删除；清理失败不能提前释放共享槽位。模型原有局部预算计数保留在模型适配器，并在返回结果前完成计数释放。

证据：普通提案哈希/文件差异、无审批应用、取消清理与基线冲突 artifacts/r9-changeset-preview-InU9tq/result.json；领域提案/反向提案和审批回归 artifacts/r9-changeset-domain-VfF7dU/result.json；通用进程 12 项生命周期 artifacts/r9-preview-process-x1eUyZ/result.json；动画后台及审批/回滚/取消 artifacts/p48-animation-background-T1p08Y；模型 P37 resource-preview 门禁通过。已中止的模型请求优先返回取消且不占槽位的定向检查通过。

独立构建调用 artifacts/r9-runtime-bundle-AAG7yi/result.json，以及实际服务强制退出、重启回收副本 artifacts/r9-compute-service-crash-HHuHfn/result.json 通过。依赖门禁 artifacts/r9-dependency-boundaries-zVgbfl/result.json 为 15 条规则、20 项断言；禁止进程原语载入领域实现，也禁止 ChangeSet 预览重新依赖模型 Worker/执行器。TypeScript 通过，抽取时出现的 unbound-method lint 已修复，最终定向 lint 通过。

进度保持 17/30。P56-03 还需以当前归属汇总提案、反向提案及事务固定回归，复验冻结性能后验收；不得把文件迁移直接当成完成。冻结历史基线脚本未改，未发布、安装或重启用户 Studio。

## P56-03 完成：ChangeSet 提案计算归属

通用提案协议、Worker 和执行器归 workspace/changesets，模型预览 Worker 中的 ChangeSet 分支与旧执行入口已移除；共享进程原语只持有子进程生命周期，不依赖领域服务。主进程保留一次性、不可由调用方修改的准备句柄，以及审批、审计、权威落盘与恢复。请求取消或所属项目关闭后，即使 Worker 已完成，也不得保存该句柄。

验收证据 artifacts/r9-p56-changeset-isolation.json：八组当前调用方和固定事务回归通过（r9-changeset-migration-WJGlVI）；24 项进程生命周期检查通过（r9-preview-process-E9tkzx）；隔离构建（r9-runtime-bundle-NLtEMY）、Windows 服务崩溃及启动前临时目录恢复（r9-compute-service-crash-TqBtMU）、15 条依赖规则与 20 项断言（r9-dependency-boundaries-bUla3Y）通过，聚合源码哈希核对通过。类型检查及定向 lint 通过。

复验曾发现模型预览包装器先发送 closed、后完成 result 的竞态，记录保留在 artifacts/r9-scheduling-performance-EwkpAY。现已调整为结果及计数清理完成后确认关闭，并加入成功/失败重复回归；未豁免失败。重新执行冻结性能场景（r9-scheduling-performance-gEk2Ms），runtime / ChangeSet / model / animation 的快速查询 p95 为 75.74 / 84.53 / 79.21 / 77.43 ms，最大值 93.54 / 111.49 / 82.35 / 83.31 ms，均通过 100/250 ms 门槛。冻结历史脚本和输入未修改。

P56-03 勾选，总计 18/30（60%），P56 3/5；下一项 P56-04。本项只迁移提案慢链路，不宣称普通审批/物化和所有文件 I/O 均已异步化；P56-04 的 3D 计算责任、P56-05 的完整 Electron 与项目生命周期仍待验收。未发布、安装或重启用户 Studio。

18/30 看板补验：artifacts/round09-board-ui-HHZW6F 通过 60% 进度、六阶段条目、历史切换、文档下载与窄屏检查。独立 5189 预览已停止，未操作用户 Studio。

## P56-04 完成：模型与动画计算责任

模型构建保持 ModelBuildJobs → model-scheduled-build → 共享服务 → model-task-adapter → model-build-worker 的单一路径；持久任务、缓存和发布归 jobs，数值几何运算归 Worker。动画后台查询的公开入口迁入 animation/animation-query-client.ts，固定进程执行器为 animation-query-executor.ts，入口为 animation-query-process.ts；算法仍在 animation-query-worker.ts，进度由注入回调报告，不再直接发送进程消息。原 model-import-preview-executor 的查询导出和 model-import-preview-worker 的查询分支删除，不保留转发。动画基础设施错误使用 ANIMATION_QUERY_*，领域诊断与 details 保留；调度预算仍由共享服务独占。

源码与构建后的真实动画查询通过（r9-animation-query-service-1P8f5Y、r9-animation-query-bundle-RlVisU），覆盖只读结果、修订保护、取消、超时、进度回调失败与迟到拒绝；模型任务源码及构建调用通过（r9-model-job-service-6eKcbB、r9-model-job-bundle-zFqISG）。依赖规则增至 18 条，23 项正反断言通过（r9-dependency-boundaries-yND8mI），禁止计算层反向依赖编辑/宿主、动画查询重新借用模型预览执行器，以及客户端经中间文件载入算法。

混合调度证据 r9-production-scheduling-nmeLvV：峰值两槽、16 个等待任务完成、取消回执 2.01 ms、停止 30.38 ms。冻结性能 r9-scheduling-performance-ahmgtC：runtime / ChangeSet / model / animation 的快速查询 p95 为 80.65 / 92.96 / 78.96 / 80.26 ms，最大值 87.54 / 132.95 / 85.30 / 92.45 ms，全部通过。冻结历史脚本与资产未改；性能运行器只更新当前动画入口。类型检查和定向 lint 通过。

聚合证据 artifacts/r9-p56-model-animation-isolation.json，源码哈希核对通过。总计 19/30（63%），P56 4/5；下一项 P56-05。此验收对应冻结的模型构建任务与动画后台查询，不宣称其他编辑校验、导入审批或瞬时资源预览均已迁入共享调度。完整项目切换/关闭和真实 Electron 生命周期仍需 P56-05 验证；未发布、安装或重启用户 Studio。

19/30 看板补验：artifacts/round09-board-ui-tGUUg0 通过 63% 进度、六阶段条目、历史切换、文档下载与窄屏检查。独立 5189 预览已停止，未操作用户 Studio。

## P56-05 在途：模型构建绑定工作区生命周期

核对发现 registry.dispose 已取消 runtime、ChangeSet 和动画工作，但 ModelBuildJobs 没有接收工作区寿命，关闭后仍可能完成缓存/状态写入。现由 modelJobCommands 将 registry.lifetimeSignal 传至任务所有者；abort 立即请求停止，结果持久化在锁内重新检查所有者，缓存命中的完成路径同样受保护。监听器随该次任务结束释放；关闭其他工作区实例不会按项目批量取消不属于它的任务。已关闭实例不能提交或恢复，重新打开后的新实例仍可显式恢复下一 attempt。

证据 artifacts/r9-p56-model-owner-lifetime.json：r9-model-workspace-lifetime-XyhDci 六项关闭/缓存/恢复/归属断言、现有模型任务回归 r9-model-job-service-esPvgP、构建调用 r9-model-job-bundle-Jod64y 均通过，源码哈希匹配。类型检查与定向 lint 通过，新增检查已登记为结项必跑项。

当前仍 19/30；P56-05 未勾选。下一步完成四条慢链路按冻结时点切换/关闭及真实 Electron 输入响应验证，不能用此模型局部回归替代整个生命周期门禁。未发布、安装或重启用户 Studio。

## P56-05 在途：runtime 关闭保护与四链路定时切换

关闭回归发现：已 dispose 的 registry 仍能再次启动 runtime；test.run/runtime.run_replay 直接运行路径没有工作区 AbortSignal。现已在 Runtime 命令入口拒绝关闭实例，独立执行携带寿命信号，结果捕获前再次拒绝关闭所有者。三条运行入口的迟到结果和关闭后再提交均通过回归（r9-runtime-workspace-lifetime-9hRUBm），13 组当前 runtime/物理/脚本/报告/ChangeSet 调用方回归通过（r9-runtime-migration-ujaCKw）。

新增 r9-workspace-switch-ghBr5z 使用冻结夹具和真实 StudioCommandRegistry，在预定 750ms 关闭旧工作区并替换为独立项目，四条链路均确认当时存在在途任务；旧工作分别在 10.34 / 13.23 / 38.53 / 10.98 ms 内停止，旧 runtime/提案状态稳定，新工作区可执行。模型夹具只清除该隔离项目内校验过文件名的派生缓存，让相同冻结输入持续经过计算，避免将缓存空闲切换误报成在途取消。第一次运行模型恰好空闲的较弱证据 r9-workspace-switch-Oj9FBd 未用于该断言。

聚合记录 artifacts/r9-p56-workspace-switch-progress.json，源码哈希核对、类型检查和定向 lint 通过；两项新门禁已登记。当前仍 19/30，P56-05 未勾选。剩余冻结 500ms 取消与端到端回执测量、真实 Electron 输入响应和宿主完整生命周期，不能用 headless registry 门禁替代真实应用验收。未发布、安装或重启用户 Studio。

## P56-05 在途：冻结时点的四链路取消

四链路生命周期运行器增加 --cancel 模式：预定 500ms 通过实际 runtime.stop、model.build.cancel 和提案/动画请求 AbortSignal 请求取消；750ms 模式保留工作区 dispose。分别记录本地取消调用返回与在途操作结束，不能把两者混为同一计时。两种模式均要求四条链路在计时点确有在途任务，旧状态稳定，新工作区可执行。

聚合证据 artifacts/r9-p56-timed-lifecycle.json：取消模式 r9-workspace-cancel-aNH7WE 的 runtime / ChangeSet / model / animation 本地返回为 4.86 / 0.27 / 16.24 / 0.26 ms，停止为 7.66 / 10.28 / 37.26 / 19.65 ms；当前切换模式 r9-workspace-switch-iHjxAm 同样通过。源码哈希核对和定向 lint 通过，新增取消模式登记为结项门禁。该返回时长尚未包括 Electron IPC/渲染排队，不能替代真实应用输入延迟。

当前仍 19/30，P56-05 未勾选。已完整读取 maintain-studio-ui 技能与 Studio UI 设计契约，为后续真实 Electron 门禁准备；尚未启动该真实应用门禁。剩余为实际 Studio IPC/输入响应与宿主项目生命周期。未发布、安装或重启用户 Studio。

## P56-05 在途：真实 Studio Electron 响应

新增 scripts/check-r9-electron-scheduling.mjs 与开发环境专用 scheduling-verification.ts，通过完整隔离构建的实际 main/preload/Workbench 测试。使用现有项目搜索输入框、不按 Enter、不登录或发送外部 AI 请求；显示不抢焦点的隔离窗口，四个场景执行后退出。每场景一次预热、至少两秒真实慢任务、100 次 20ms 间隔的 snapshot IPC 和 100 次真实字符输入；输入回执包含事件到达与下一帧确认。模型持续阶段仅清除当前隔离项目的派生缓存，使冻结输入继续进入计算层。

真实路径发现开发版 kernel 使用 bin、而计算服务要求与 script host 同目录的 target/debug，导致 ChangeSet 被固定路径校验拒绝。main 已统一 kernel/player/script-host 的宿主固定原生目录，打包布局仍为 bin，没有放宽任务输入允许路径。类型检查及包含 main 的定向 lint 通过。

初次隐藏窗口测量出现约一秒批次延迟（r9-electron-scheduling-YDH0Un）。主/渲染进程剖析 r9-electron-scheduling-rjtURu 显示大部分时间空闲；改用项目既有非抢焦点可见窗口方式后复验，门槛未改。未登录 Copilot 不提供输入框的探针定位问题改为使用既有搜索输入框。较早模型缓存命中结果 r9-electron-scheduling-nJP2AP 未用于证明持续模型计算。

当前完整四场景证据 r9-electron-scheduling-u5zu8l：runtime / ChangeSet / model / animation 的查询 p95 为 80.40 / 86.00 / 84.50 / 83.90 ms，输入 p95 为 18.80 / 20.91 / 26.59 / 18.80 ms，p95<=100ms、max<=250ms 全通过；实际 projectClose IPC 后 snapshot 拒绝旧工作区。WorkBench 截图已检查，源码哈希匹配；聚合记录 artifacts/r9-p56-electron-responsiveness.json，门禁登记为结项必跑。

当前仍 19/30，P56-05 未勾选。真实宿主在途取消/项目切换/迟到结果场景仍需补齐，空闲关闭 IPC 不替代在途生命周期。未发布、安装或重启用户 Studio。

## P56-05 完成：真实 IPC 生命周期与阶段验收

真实 Studio 门禁增加 --lifecycle，按实际先关闭再打开的项目 API 验证四链路的取消、切换与关闭共 12 场景。只有外部 Codex.start 端口为空实现，避免网络/登录；主进程、项目锁、工作区、preload、IPC、任务服务与执行器均为实际实现。测试只批准自身复制的项目目录。

证据 r9-electron-lifecycle-by1Ssl：500ms 取消回执全部小于 100ms，750ms 切换/关闭后旧操作结束全部小于 1000ms；旧在途结果拒绝、新项目快照稳定且无旧提案写入。模型的真实 IPC 场景明确使用八个冻结 ChangeSet 请求形成队列，验证排队取消与退出；不会把已经完成的小模型错误地要求为可取消。运行中/缓存迟到模型取消及新 owner 恢复由 r9-model-workspace-lifetime-qEkZ5T 证明；runtime 关闭/测试/回放由 r9-runtime-workspace-lifetime-68J2nY 与 13 组 r9-runtime-migration-ujaCKw 证明。

当前完整真实响应复验 r9-electron-scheduling-APny2Q：runtime / ChangeSet / model / animation 的查询 p95 为 81.20 / 90.50 / 85.80 / 79.40 ms，输入 p95 为 17.79 / 18.93 / 28.22 / 19.44 ms，固定 100/250 ms 门槛全通过。联合预算/背压/公平性沿用源码未变的 r9-production-scheduling-nmeLvV，Windows 子进程崩溃与临时目录恢复为 r9-compute-service-crash-TqBtMU；当前依赖门禁 r9-dependency-boundaries-9ysGBz（18 条、23 项断言）通过。聚合源码哈希核对、类型和定向 lint 通过。

验收汇总 artifacts/r9-p56-lifecycle-acceptance.json；P56-05 勾选，P56 5/5 完成，总计 20/30（67%）。当前阶段 P57，下一项 P57-01 DocumentSession。范围仍只含冻结四链路，不宣称所有编辑/导入/审批 I/O 已异步，也不宣称 Unix 进程守护完成。P57 状态切片与 P58 扩展/结项尚未完成；未发布、安装或重启用户 Studio。

20/30 看板补验：artifacts/round09-board-ui-GuioxG 通过 67% 进度、P56 完成/P57 活跃、六阶段条目、历史切换、文档下载与窄屏检查。独立 5189 预览已停止，未操作用户 Studio。

## P57-01 在途：DocumentSession 状态所有权

已建立 `studio/electron/renderer/features/documents/index.ts` 公开入口。DocumentSession 接管标签、活动文档、文本缓冲区、保存锁和文档代次；Workbench 改为订阅会话并提交领域编辑，原有同名 React 状态与保存锁已移除。保存回执和外部读取通过会话校验；关闭及重新打开后，旧读取不能复活缓冲区，旧保存回执不能改变新文档。材质写入仍通过原命令完成，保留规范化、草稿历史和冲突语义。

定向证据 `artifacts/r9-document-session-dEQzw7/result.json`：六组保存期间继续编辑、重复保存锁、放弃确认与活动标签、关闭/重开迟到读取及回执、外部冲突、卸载与 effect 重放、材质规范化断言通过。原有 P36 保存和 P43 材质草稿历史回归、类型检查、定向 lint、Studio UI 契约通过。依赖门禁 `artifacts/r9-dependency-boundaries-hazb2S/result.json` 为 20 条规则、25 项断言，加入会话禁止反向依赖宿主/Workbench 及消费者仅走公共入口的正反验证。

仍为 20/30，P57-01 未勾选。自动保存与外部订阅仍需迁移到切片；真实 Workbench 保存/关闭/重开及模型排队保存集成尚需验证。新增会话回归已纳入结项必跑清单；局部状态测试不替代整个切片验收。未发布、安装或重启用户 Studio。

隔离真实 Studio 构建与四链路响应复验通过（`artifacts/r9-electron-scheduling-Y4d6C6/result.json`）：查询 p95 为 79.00 / 87.50 / 81.70 / 74.90 ms，输入 p95 为 18.04 / 21.96 / 25.21 / 18.43 ms，均满足固定门槛。该检查证明新状态接入后的挂载和输入响应，不替代文档保存交互验收。当前进展聚合 `artifacts/r9-p57-document-session-progress.json` 保留会话及 Workbench 源哈希；P57-01 仍未验收。

## P57-01 完成：文档会话与同步归属

DocumentSession 经公开入口持有只读快照、标签/活动文档、缓冲区、保存锁、文档代次及模型校验后的排队保存。Workbench 提交领域编辑和工作区写入端口，移除对应 React 状态与可变引用；自动保存和外部订阅由 DocumentSynchronization 持有，重复通知串行合并、卸载清除监听和定时器，迟到 snapshot/read 不回填。保存仍保留期间新编辑、材质规范化、草稿历史及外部冲突语义。原 `renderer/editor-save-state.ts` 已迁入 documents 并删除旧入口，调用方及回归同步更新，无兼容转发。

聚合证据 `artifacts/r9-p57-document-session-acceptance.json`：会话七组回归 `r9-document-session-dfjp9z`、同步五组回归 `r9-document-synchronization-3xDKgc`、真实 Electron 文档交互 `r9-document-ui-wq2SwS` 通过。真实交互使用实际 Monaco 输入、工作区保存命令、关闭重开、外部文件变更、冲突提示和显式磁盘重载，截图已检查；所有项目及构建位于隔离 artifacts 目录。模型排队保存覆盖原路径绑定、一次消费、关闭失效与卸载清理；模型领域数值编辑不迁入文档切片。

源码哈希核对、类型检查、定向 lint、原 P36 保存/P43 材质历史回归通过。依赖门禁 `r9-dependency-boundaries-AaiuRW` 20 条/25 项断言通过；新增文档状态、同步和真实交互检查登记为结项必跑项。P57-01 勾选，当前 21/30（70%），P57 1/5；下一项 P57-02。四切片统一生命周期与完整项目切换仍由 P57-04/05 验收，不能以本项替代。未发布、安装或重启用户 Studio。

本次看板与下载文档一致性检查通过（21/30）；真实渲染、阶段任务、历史切换、文档链接及窄屏检查通过，证据 `artifacts/round09-board-ui-kGFhYT`。独立 5189 预览已停止，未操作用户 5174 预览。

## P57-02 在途：Copilot 会话状态与发送绑定

已建立 `features/copilot/index.ts`。CopilotSession 持有输入草稿、模式、附件引用/忙状态、发送状态、审批回执和 Goal 错误；App 的全局 Codex 订阅已移除，由项目 Workbench 对应的切片订阅宿主状态，初始 getState 不能覆盖较新的事件，其他项目状态不进入当前会话，卸载释放订阅并拒绝迟到发送结果。Workbench 保留当前模型/场景上下文数据提供职责，发送捕获原草稿、模式和附件，结果不会清除期间新输入。

发送接口现在必须带项目根路径和对话 ID；preload、宿主分派和当前原生探针同步更新，无无绑定回退。主进程在调用 CodexManager 前校验实际活动项目及对话，避免仅依靠渲染端预检留下 IPC 到达前切换的窗口。授权与实际发送仍归原宿主。其余停止、恢复、会话切换和审批动作尚待迁入统一切片，不宣称已完成所有动作绑定。

七组定向回归通过（`artifacts/r9-copilot-session-4twuPT/result.json`）：提交期间新草稿保留、重复发送拒绝、切换对话拒绝旧请求、卸载取消准备、事件优先于旧 getState、发送失败保留输入、宿主绑定校验。测试使用本地传输端口夹具，没有登录或发送真实 AI 请求。类型、定向 lint、UI 契约通过；依赖门禁增至 22 条/27 项断言（`r9-dependency-boundaries-OAowdT`）。实际隔离 Studio 文档交互复验 `r9-document-ui-JM5Szn` 通过，证明 App 订阅迁移未破坏工作台与文档流程，不能替代完整 Copilot 交互验收。

聚合记录 `artifacts/r9-p57-copilot-progress.json`，源码哈希已核对。当前仍 21/30；P57-02 未勾选。后续完成会话动作、面板入口与附件生命周期归属，以及实际 Copilot/宿主 IPC 验证。未发布、安装或重启用户 Studio。

## P57-02 在途：面板入口与会话动作

CopilotPanel 从 Workbench 提取到 `features/copilot`，Workbench 只提供上下文、发送和打开权限设置的组合端口。公共入口通过延迟加载保持会话核心可独立验证；没有复制旧 JSX 或保留第二套面板。附件输入、Goal 停止与恢复按钮迁入切片，三个旧 renderer 根文件删除；既有附件 UI 和静态契约检查更新到实际责任模块。

停止/恢复、重试、清除、会话切换/创建、历史读取和审批统一经 CopilotSession。actionsFor 捕获面板原对话身份，切换后的旧审批回调不得借用新对话提交相同审批 ID。相关 preload API 必须携带项目/对话绑定，主进程每个分派先校验实际活动项目与宿主对话，原停止确认、完成流程和审批校验保留，未添加无绑定回退。

当前证据：会话八组回归 `r9-copilot-session-HVVhyG`；真实 Studio `r9-document-ui-ZNGbBV` 验证提取后的 Copilot 未登录面板挂载，以及 11 个过期/缺失绑定请求均通过真实 preload/IPC 被拒绝为 CODEX_CONVERSATION_STALE，同时文档保存重开流程通过。没有登录、外网或真实 AI 请求。附件门禁 `copilot-attachments-ui-ZDABiV` 的选择/拖放/粘贴/移除/错误恢复和 100%/150% 缩放通过；类型、定向 lint、UI 契约、22 条依赖规则/27 项断言通过（`r9-dependency-boundaries-u7TvKX`）。聚合 `artifacts/r9-p57-copilot-actions-progress.json` 已核对源哈希。

当前仍 21/30，P57-02 未勾选。还需以本地 AI 端口夹具验证登录态面板完整动作，并确认共享模型/权限控件的边界；未登录挂载和过期请求拒绝不能替代成功路径。四切片生命周期、项目切换继续留在 P57-04/05。未发布、安装或重启用户 Studio。

## P57-02 完成：Copilot 编排与项目绑定验收

CopilotSession、公共面板入口、附件及 Goal 动作组件归 `features/copilot`；App/Workbench 不再持有独立会话订阅、输入草稿和面板 JSX。Workbench 提供模型/场景上下文与权限设置导航；权威对话、登录、授权、审批及执行仍归宿主。模型、推理和权限共享控件保留共享职责，写操作同样要求宿主校验项目及对话绑定；模型目录刷新为只读账户能力。过期调用没有无绑定兼容回退。

本次新增登录态本地 AI 端口夹具，使用实际 React CopilotPanel/CopilotSession 和 Electron 验证九组交互：共享模型/权限绑定、发送期间新草稿保留、停止重试、Goal 停止恢复移除、审批策略及回执、历史、会话切换创建、失败发送草稿保留和卸载订阅清理。证据 `artifacts/r9-copilot-panel-ui-ou8dNU/result.json`，截图已检查。该夹具替代外部 AI 传输，不模拟面板组件；没有真实账号登录或外部请求。

真实 Studio preload/IPC 回归 `r9-document-ui-eVfgUv` 补充 14 个过期/缺失绑定动作的拒绝验证，包括模型、推理和权限；同时保持文档保存/重开/冲突路径。会话八组回归 `r9-copilot-session-JUcKjy`、附件选择/拖放/粘贴/移除/错误恢复与 100%/150% 缩放 `copilot-attachments-ui-ZDABiV`、22 条/27 项依赖门禁 `r9-dependency-boundaries-rli9gs`、类型、定向 lint 和 UI 契约通过。所有聚合源码哈希核对通过；新增登录态交互门禁纳入结项清单。

验收聚合 `artifacts/r9-p57-copilot-acceptance.json`。P57-02 勾选，当前 22/30（73%），P57 2/5，下一项 P57-03。补齐验证清单中 P57-01 的既有聚合证据索引；不改变已验收内容。P57-04/05 的四切片资源所有权和完整项目切换、P58 扩展演练与固定结项门禁仍未完成。本项不声称验证真实 OpenAI 服务可用性，未发布、安装或重启用户 Studio。

本次 22/30 看板渲染、阶段任务、历史切换、下载文档及窄屏检查通过（`artifacts/round09-board-ui-TavS2G`）；独立 5189 预览已停止，未操作用户预览。

## P57-03 在途：资产任务状态与请求归属

新增 features/asset-jobs/index.ts 公共入口。AssetJobsSession 持有任务列表、供应商投影、视图、生成草稿、手动模型标记及候选预览；后台列表轮询与手动刷新共用请求合并机制。连接/关闭负责轮询与预览请求清理，旧读取和预览结果不能回填新生命周期。原 renderer 根目录的 asset-panel-requests.ts 迁入切片并删除旧入口，Workbench 和既有回归统一改用公共入口。

六组会话回归通过（artifacts/r9-asset-jobs-session-HPKvQb/result.json），覆盖草稿与默认参数、订阅释放、旧请求与旧 cleanup、路由回调更新及关闭失效、后台/手动刷新合并、迟到预览隔离。既有 P31 请求回归、类型检查和定向 lint 通过。依赖门禁增至 24 条/29 项断言（r9-dependency-boundaries-3yM1uq）；隔离实际 Studio 文档/Copilot 交互回归 r9-document-ui-DqpfAl 通过。新增会话检查登记为结项必跑项。

当前仍 **22/30（73%）**，P57-03 未勾选。设置切片、资产操作与面板入口仍待完成；本次会话测试及工作台回归不替代资产/设置完整交互验收。未发布、安装或重启用户 Studio。

## P57-03 在途：设置会话状态与异步读取

新增 features/settings/index.ts 公共入口。SettingsSession 持有设置作用域/快照、Studio/Agent/AI Tools 偏好、凭据摘要与草稿、供应商目录、模型目录及手动模型/工具路由状态。Workbench 不再维护对应重复状态和手动模型 ref，也不直接调用 settings API；模型目录结果用于资产草稿的跨切片组合仍由 Workbench 提供。生成工具定义、供应商标签和目录筛选移入设置切片。

按设置作用域和凭据记录请求版本；过期设置读取不能覆盖较新更新，切页后旧结果不能切换可见作用域，重置同时刷新实际偏好。关闭会话清除凭据输入，旧生命周期读取不回填；保存凭据仅清空原草稿，保留期间新输入；删除凭据后迟到模型目录不能复活其缓存。宿主仍拥有持久化与加密存储，未将秘密写入项目或证据。

七组定向回归通过（artifacts/r9-settings-session-RjvV2v/result.json），类型、定向 lint 通过；依赖约束增至 26 条/31 项断言（r9-dependency-boundaries-SwFd2G）。隔离实际 Studio 文档/Copilot 回归 r9-document-ui-A3NWim 通过。UI 契约和 Copilot 活动检查已跟随实际责任模块更新并通过，保留原能力与反馈断言；新设置会话检查纳入结项门禁。

当前仍 **22/30（73%）**，P57-03 未验收。资产操作与资产/设置面板尚未全部迁出 Workbench；完整交互与并发写入场景仍需后续验证。P57-04/05 的四切片生命周期与项目切换不能以本次纯会话检查替代。未发布、安装或重启用户 Studio。

## P57-03 在途：资产与设置面板入口

SettingsPanel 与 AssetJobsPanel 已分别迁入 features/settings 和 features/asset-jobs，并通过各自公共入口延迟加载。面板直接订阅既有 Session，不重新创建状态所有者。设置表单、凭据控件和六类生成路由，以及资产生成草稿、任务筛选、候选展示从 Workbench 移除；资源导入、文件打开、知识提案审核导航等跨模块行为通过显式回调组合。审批和持久化权威仍在宿主。

新增真实 Electron 面板检查 settings-assets-verification.ts，合入隔离 Studio 门禁。证据 artifacts/r9-document-ui-1CV8Bl/settings-assets-result.json：设置面板挂载、自动保存配置实际写入宿主、四个设置作用域切换、六类生成工具展示、设置重入、资产面板挂载和资产草稿重入七项通过；同次文档/Copilot 回归通过。两张面板截图已检查，未更改主题或布局规范。该检查没有提交资产或调用远程供应商，不能作为资产执行/审核成功路径证据。

类型、定向 lint、UI 契约通过；依赖门禁 26 条/31 项断言通过（r9-dependency-boundaries-QeHhUc），新增面板私有文件也要求外部通过公开入口访问。当前仍 **22/30（73%）**，P57-03 未验收；下一步集中资产任务动作归属、设置并发写入与完整交互。未发布、安装或重启用户 Studio。

## P57-03 在途：动作生命周期与设置写入顺序

AssetJobsSession 统一接收提交、执行、重试、取消、选择、拒绝、重新生成和超时核对命令端口。actionsForCurrentLifetime 捕获原会话所有权；对话框返回时会话已关闭则不调用宿主，宿主迟到结果不刷新新会话。提交捕获原草稿，仅在草稿未被后续输入替换时清空提示词。Workbench 保留候选选择后的工作区/审核投影刷新，并在回填前检查原会话仍有效。持久化任务和审批仍归宿主，不改变其规则。

SettingsSession 同一作用域的更新/重置按顺序执行，读取等待当前排队写入，避免仅忽略旧响应却留下磁盘写入乱序。请求捕获 patch 内容，关闭后未启动的旧操作不执行；失败不会阻塞下一次重置。资产会话九组回归 r9-asset-jobs-session-8nVyLw、设置会话十组回归 r9-settings-session-GCSE9d 通过。类型、定向 lint、原 P31 请求生命周期和 UI 契约通过；依赖门禁 26 条/31 项断言通过（r9-dependency-boundaries-6QXPjU）。隔离实际 Studio 文档/Copilot/设置/资产面板回归 r9-document-ui-VSisG8 通过。

当前仍 **22/30（73%）**。P57-03 尚待完整资产生成、候选审核与导入成功路径，以及设置交互边界验收；本次没有远程供应商调用或生成费用。P57-04/05 仍需四切片统一生命周期及项目切换验证。未发布、安装或重启用户 Studio。

## P57-03 完成：资产任务与设置状态入口验收

AssetJobsSession 与 SettingsSession 分别持有可丢弃 UI 状态和请求生命周期，公开面板入口及领域动作已接入 Workbench，旧资产请求根入口删除，无第二套实现。设置作用域写入串行化、读取等待写入；路由草稿不会被轮询或旧保存回执覆盖，磁盘确认当前草稿后恢复外部更新。资产动作捕获会话生命周期，提交保留新草稿，旧对话框与迟到结果不影响新会话。持久化、授权、审核和加密存储仍归宿主。

最终隔离 Studio 证据 r9-document-ui-LEOrHP：实际 UI 创建本地生成任务、执行、显示候选预览、选择候选提出导入；通过真实 preload/IPC 批准并应用 ChangeSet，资产任务显示 imported。没有付费或外部供应商调用；不将 IPC 审批声称为审批按钮交互验证。同次设置配置实际保存、四作用域切换、六类生成工具、设置重入和资产草稿重入通过，文档/Copilot 既有流程保持通过。

设置十一组回归 r9-settings-session-BKfDpO、资产九组回归 r9-asset-jobs-session-8nVyLw、26 条/31 项依赖门禁 r9-dependency-boundaries-ueKFUR、类型、定向 lint、UI 契约和原 P31 请求回归通过。聚合 artifacts/r9-p57-assets-settings-acceptance.json 已核对 690 项源哈希。P57-03 勾选，当前 **23/30（77%）**、P57 3/5；下一项 P57-04。P57-04/05 的四切片统一生命周期和完整项目切换、P58 扩展与结项门禁仍未完成。未发布、安装或重启用户 Studio。

本次 23/30 看板渲染、任务、历史切换、下载文档与窄屏检查通过（artifacts/round09-board-ui-Uvqxus）。独立 5189 预览已停止，未操作用户预览。

## P57-04 在途：重连清理与附件释放

DocumentSession 新增拥有连接身份的 connect/cleanup，React hook 改用该入口；旧 cleanup 不得关闭重连后的文档会话。SettingsSession 重连/关闭清除旧写入队列索引，新会话不会等待已经放弃的传输；旧操作仍由代次检查禁止继续写入或回填。凭据保存/删除的迟到失败在原会话关闭后不向新视图报错，关闭清除秘密草稿。

CopilotAttachments 卸载时释放忙状态、取消正在读取的 FileReader、清空并撤销预览 URL；导入回调携带组件代次，重挂载后旧结果不能被 alive 布尔值重新接纳。重复路径预览替换前撤销旧 URL。真实 Electron 附件检查新增卸载忙状态清理、迟到导入忽略和重挂载继续输入场景，连同选择/拖放/粘贴/移除/错误恢复及 100%/150% 缩放通过（artifacts/copilot-attachments-ui-u7fKSt）。

文档八组 r9-document-session-BXJCvF、同步五组 r9-document-synchronization-9RE8xV、设置十三组 r9-settings-session-UC73ev、Copilot 八组 r9-copilot-session-fmnutT、资产九组 r9-asset-jobs-session-gXEHhS 通过。文档 connect 修改后的隔离 Studio 完整当前门禁 r9-document-ui-CSN6Uw 通过；该次运行早于本段后续凭据错误隔离和附件修改，不冒充最后源码的全链路证明。最终类型与定向 lint 通过。

当前仍 **23/30（77%）**，P57-04 未验收。还需补足四切片资源计数与统一卸载验证，尤其 FileReader 取消和 URL 释放的明确断言，并在最后源码上汇总证据；完整项目切换由 P57-05 验收。未发布、安装或重启用户 Studio。

## P57-04 完成：四切片取消、订阅与资源所有权

四个切片统一遵守连接持有者清理契约：连接产生专属 cleanup，过期 cleanup 不清理新持有者；每次异步回填检查原生命周期，关闭后不继续排队写入或刷新。无法取消的传输可完成，但结果不得进入新视图；持久化任务归宿主，UI 卸载不代替用户取消授权任务。

| 切片       | 资源所有者                                | 关闭行为                                                                                  |
| ---------- | ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| documents  | DocumentSession + DocumentSynchronization | 失效保存/校验代次；释放自动保存、外部监听、blur 与轮询定时器                              |
| Copilot    | CopilotSession + 附件组件                 | 解除宿主状态订阅；拒绝旧发送结果；取消 FileReader、撤销 URL、释放附件忙状态               |
| asset-jobs | AssetJobsSession + AssetPanelRequests     | 停止轮询与预览队列；失效旧对话框动作及迟到结果；宿主持久化作业不受 UI 消失影响            |
| settings   | SettingsSession                           | 失效读取/写入代次、释放旧排队索引；新连接不等待旧传输；清除秘密草稿、忽略关闭后的凭据错误 |

联合生命周期门禁 r9-ui-lifecycle-Xh3OdD 连续三轮创建四个真实会话，挂起传输、统一卸载、投递旧回调：订阅与定时器均为零，迟到发布与错误为零，后台读取不再继续。实际 Electron 附件门禁 copilot-attachments-ui-IhZbgK 记录 4 个 URL 创建且全部撤销、剩余 URL/FileReader 为零、一次挂起读取被取消且未调用导入接口；普通读取使用真实 FileReader，取消场景用可控挂起读取边界夹具。

最终实际 Studio 全流程 r9-document-ui-oooBPf、登录态本地 AI 端口面板 r9-copilot-panel-ui-H7ntuK、各会话和同步定向回归、类型、定向 lint、UI 契约及 26 条/31 项依赖门禁通过。聚合 artifacts/r9-p57-ui-lifecycle-acceptance.json 核对 750 项源哈希。新增联合生命周期与附件资源检查登记为结项必跑项。P57-04 勾选，当前 **24/30（80%）**、P57 4/5；真实跨项目保存重开与四切片隔离仍由 P57-05 验收。未发布、安装或重启用户 Studio。

## P57-05 完成：真实项目切换与保存重开

隔离实际 Studio 使用 App 的关闭项目与最近项目入口执行 A→B→A，并由项目 root key 建立各自 Workbench。证据 r9-document-ui-nesiw9/project-switch-result.json：A 的文档保存/外部重载内容返回后正确，B 的同名文件保持独立；A 的临时资产描述不进入 B 或重开的 A，已导入任务与资源返回 A 后恢复；项目设置 A/B 各自保存，全局自动保存偏好跨项目保留。截图已检查。该运行同时通过原文档保存/关闭/重开、外部冲突、设置及本地资产生成导入流程。

实际 CopilotPanel/useCopilotSession 的登录态本地 AI 端口夹具 r9-copilot-panel-ui-krUtaF 执行项目切换与重开：旧草稿清理，新发送绑定 B，切换 C 后旧 B 订阅事件和发送结果不能清空或污染 C 草稿，返回原项目创建新 UI 会话，订阅保持单一并最终释放。证据显式记录 projectSwitchSend 的项目绑定。实际 Studio 门禁禁用外部 AI 启动，因此不声称验证真实账号重连或用空状态证明宿主绑定成功；该边界由类型化本地 AI 端口和已验收宿主过期绑定拒绝共同覆盖。

最终源码哈希 43 项核对通过，类型、定向 lint、依赖检查通过。聚合 artifacts/r9-p57-project-switch-acceptance.json。P57-05 勾选，P57 全部完成；当前 **25/30（83%）**，P58 从 P58-01 命令扩展演练开始。三次扩展演练、固定结项回归/清理和负责人最终确认仍未完成。未发布、安装或重启用户 Studio。

## P58-01 完成：只读命令扩展演练

隔离副本新增 model.build.limits，直接查询既有 MODEL_LIMITS。业务差异实际为 3 个文件：modelJobs 领域 handler、同领域公开输入/结果 DTO、model-job-schemas 工具注册，归属一个责任领域和一个注册点；DTO 明确计入业务变更。Electron、preload、workspace 与 MCP 桥接均未为测试命令修改。现有开发门禁中的验证器单独列为测试差异，不执行或分派业务命令；原工作区没有新增该命令，冻结 72 条清单保持不变。

演练前发现 MCP 只读提示硬编码旧命令名称，因此正式修正了两份生产文件：模型任务 schema 自带 annotations，MCP 直接使用该元数据。该基础修正单独登记在聚合证据，不隐藏在演练预算中；原有五条命令的标记逐一保持一致。

最终证据 artifacts/r9-command-extension-FtOLjf/result.json：隔离副本类型检查、实际 Studio 的 snapshot 发现与 preload/IPC 调用、MCP tools/list 与 tools/call 全部通过；三项限制值与底层常量一致，changed=false，非法字段得到 MODEL_JOB_ARGUMENT，未知命令和关闭项目后调用均被拒绝，项目作者文件与原 Studio 源码没有变化。记录逐文件修改前后内容、哈希及模块归属。

全仓类型、定向 lint、72 条领域命令回归 r9-command-domains-RipyNs、错误传输一致性 r9-command-errors-XPbArY 和依赖门禁 r9-dependency-boundaries-kG5E5B 通过。聚合 artifacts/r9-p58-command-extension-acceptance.json 核对 656 项源哈希。首轮隔离复制遗漏 generated 类型目录及验证器参数签名，修正测试夹具后复验；只读提示的基础修正后也重新执行完整演练。

当前 **26/30（87%）**，P58 1/5；下一项 P58-02 面板扩展。计算后端演练、固定结项回归/清理和负责人确认仍未完成。本证据只证明这类查询扩展的预算，不承诺所有跨领域业务都无需修改其他模块。未发布、安装或重启用户 Studio。

## P58-02 完成：设置工具文档面板扩展

生产基础修正：settings 切片通过公开入口导出 createSettingsToolPanels，由私有 settings-tool-panels.ts 拥有原 Studio/项目/Agent/AI 工具四个入口的导航、作用域选择及渲染。Workbench 统一组合导航和工具文档，仍复用 DocumentSession 的标签与关闭行为。该基础修正涉及 Workbench、settings 公开入口和新增注册表，单独登记；未修改保存、事务或计算算法。依赖规则将私有注册表纳入公开入口约束。接入说明见 docs/refactoring/ROUND-09-PANEL-EXTENSION.md。

隔离副本新增 SettingsInspectorPanel 和同切片一条注册，业务实际差异为 **2 个文件、1 个 UI 切片、1 个注册点**，壳层、持久化、事务和计算代码差异均为零。测试验证器和生成配置另列；面板只存在于副本，原 Studio 没有新增业务面板。类型检查与 Node 公开入口导入通过。

artifacts/r9-panel-extension-wIoXXt/result.json 证明实际 Studio 新增导航与中央标签、当前项目/设置作用域绑定、Enter 操作、100%/150% 下最小 960 CSS 像素视口与无水平溢出；切换、关闭标签及 App 关闭项目后，新增 resize 订阅归零；重挂载临时状态重置。两张截图已检查，项目作者文件和原 Studio 源码未变化。早期失败来自测试缺失字符/焦点模拟、直接宿主关闭未触发 App 卸载，以及缩放后读取上一帧；补足真实交互和 resize 完成等待后完整复验，未放宽最终断言。

既有实际 Studio 回归 artifacts/r9-document-ui-0sHCwZ/result.json 通过：文档保存/关闭/重开、外部冲突、四设置范围、本地资产导入和 A→B→A 项目切换。设置会话十三组 r9-settings-session-d3fBxS、依赖 26 条/31 项 r9-dependency-boundaries-HuyJe0、UI 契约、全仓类型与定向 lint 通过。聚合 artifacts/r9-p58-panel-extension-acceptance.json 核对 693 项源哈希。

当前 **27/30（90%）**，P58 2/5；下一项 P58-03 计算后端替换演练。此结论针对已演练的设置工具文档扩展，不是通用插件系统或任意 dock 布局保证。固定结项回归/清理和负责人确认仍未完成。未发布、安装或重启用户 Studio。

## P58-03 完成：模型计算后端替换与物理接入影响表

本次不修改生产实现；现有 model-task-adapter.ts 已形成有效替换边界。隔离副本只改该适配器的 execute 实现，内联 mock 逻辑并保留输入解析和 TaskExecution 契约；业务差异 **1 个适配器文件、0 个组合注册点**，领域命令、UI、调度和持久化改动为零。真实基线由测试 Electron 中的原始模型 Worker 生成，两份输入各含 200 部件。数值 JSON 与验证器单列，适配器的全部 mock 行为保留在实际差异中。

artifacts/r9-backend-extension-pBLgQ1/result.json：实际 Studio 使用原 preload/IPC、modelJobs 命令和共享计算服务完成构建。公开结果与完整 JSON 缓存产物一致；取消后的 ownerPid 释放、artifactHash 为空且无新缓存；原任务下一 attempt 恢复成功；不支持输入返回 MODEL_MOCK_UNSUPPORTED，未回退真实计算。执行跟踪为成功、取消、恢复成功、失败四次，各有 closed 记录，全部来自非 Electron 主进程。项目作者文件和原 Studio 源码未变化。

基线首轮使用普通 Node，因运行时标识与 Electron 不同被既有缓存校验拒绝；改为同一 Electron 的原始 Worker 生成。另一轮发现内存负零与 JSON 缓存正零的表示差异，按既有传输/缓存的完整 JSON 语义比较，而非声称传输保留负零符号。没有放宽产物哈希、环境身份、源修订或缓存校验。最终隔离类型、实际构建/交互、全仓类型和定向 lint 通过。聚合 artifacts/r9-p58-backend-extension-acceptance.json 核对 658 项源哈希。

未来物理影响表见 docs/refactoring/ROUND-09-COMPUTE-EXTENSION.md，逐项覆盖 Game IR/项目数据、命令与审批、运行时会话、适配器、UI、缓存/存档/回放以及验证迁移。明确当前 physicsStep 仍在 Rust 脚本宿主内嵌实现中，不存在已完成的独立 PhysicsWorld；后续新求解器需版本化身份、资源所有权与回放策略。本次只证明已有计算的 mock 替换预算，不证明完整物理或新后端性能。

当前 **28/30（93%）**，P58 3/5；下一项 P58-04 固定回归与目标模块清理。最终负责人确认仍未完成，Goal 保持 active。未发布、安装或重启用户 Studio。

## P58-04 在途：最终门禁与兼容清理

保持 28/30，尚未勾选。P32 当前隔离 bundle 已验证 proposalHash、审批与重复提交拒绝（artifacts/r9-p32-bridge-x9AYrl/result.json）。生成 JS 仅对精确产物路径免除手写格式规则，增加生成一致性、语法和 20 个真实输入的 lint（artifacts/r9-generated-quality-9rGMwF/result.json）；生成的动画 DTO 仍正常格式化与 lint，并将封闭空输入修正为 Record<string, never>。

资产任务已移除 audio 能力别名、旧路由别名、旧 store 自动补字段/候选迁移。当前 store 版本为 2.0.0，旧版本和不完整候选显式拒绝且不改写原文件。当前四类媒体能力、审批、重试、候选审核、导入恢复保留。P29 当前媒体场景通过，attempt 隔离五组通过（artifacts/r9-asset-attempts-3lpj1c）；领域门禁 artifacts/r9-asset-domain-DvCM6l 通过。11 个冻结退役入口均已删除（artifacts/r9-cleanup-CHJCf9/result.json）。

最终质量基线使用 P53 源码快照与当前工作区差异，不将 Git 中既有未提交工作归为本轮。固定 validation 已补齐所有待实现命令；命令矩阵和 UI 汇总只读取本次运行结果。完整固定回归和隔离干净构建尚待通过；新增门禁试运行中的超时、lint 报告保留，不计通过。

### P58-04 首轮固定回归与修复

完整首轮报告 artifacts/r9-check-UG6c1c/result.json：80/85 检查通过，源哈希前后未变，未勾选 P58-04。四个直接失败和一个依赖汇总失败均保留：运行时与资产 MCP 夹具复制了旧本地缓存；音频母带门禁读取旧 dist；Goal 竞争发现旧 Goal 迟到更新可覆盖当前线程选择。

当前修复：示例副本不复制 .aigame/.git/构建缓存，不改示例原件；资产 MCP 测试等待子进程 close 后清理自己的临时目录；音频检查使用新构建的隔离 bundle 和各自安装路径的计算服务（artifacts/r9-audio-master-77lQwS/result.json）；runtime 13 项组合通过（artifacts/r9-runtime-migration-hupOWK/result.json）。Goal 查询改为按创建身份而非可变活动时间排序，实际 MCP 提案归属、停止边界和迟到旧更新断言通过（artifacts/p38-proposal-identity-DUvAm3/result.json）。全仓类型通过。完整固定门禁将以当前源码重新运行，不拿首轮失败报告冒充结项。

## P58-04 验收通过：固定回归与清理

artifacts/r9-check-hIc444/result.json：node scripts/check-r9.mjs --verify，Windows x64 / Node v24.11.1，退出 0，85/85 必需检查通过，源码前后哈希一致。两项 NOT_RUN 仅为旧基线检查。三次扩展预算、真实 UI/MCP、事务恢复、调度、干净构建、变更质量与清理均通过；范围内登记缺陷全部关闭。聚合 artifacts/r9-p58-final-regression-acceptance.json。

P58-04 勾选，当前 29/30（97%），P58 4/5；唯一剩余 P58-05 负责人结项确认。结项材料、限制、回退和开发入口见 docs/testing/ROUND-09-CLOSEOUT.md；ownerClosure 仍为 null，Goal 保持 active。未发布、安装或重启用户 Studio。


## P58-05 负责人结项确认（2026-09-21）

负责人在当前会话明确表示：“同意验收r9，同时建立新goal盯住游戏施工，逐步在实际案例里完善studio”。确认记录：`docs/rounds/ROUND-09-ACCEPTANCE.json`。既有 85/85 固定回归、归档、限制与回退材料齐备，登记 P58-05，当前 30/30、100%，六阶段 completed。此前等待确认的段落保留为历史记录。此次仅登记对已归档 R9 版本的验收，不冒充重新执行85项，也不包含随后游戏施工新增的能力和缺陷。新 Goal 以完整《重连家园》交付和有限案例问题修复为边界。
