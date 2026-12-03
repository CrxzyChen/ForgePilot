# R9 迁移回退操作与固定测量条件

2026-09-20 · P53-05。回退用于撤销本轮开发变更，不要求运行时永久支持旧协议。

## 可恢复基线

- 源码：`artifacts/r9-rollback-tkvz2s26/workspace.zip`；SHA-256 `eba2238207f3c2148dfcce05a88ceda2ef4f743ba6f3b602fd81a81e7aeac394`。1,961 个文件在独立 `restore-verification/` 中逐一校验，清单保存在 ZIP 的 `R9-SNAPSHOT-MANIFEST.json`。
- 当前数据：`artifacts/r9-scheduling-baseline-RwsB74/{runtime,changeset,model,animation}-project-backup/`。各文件哈希记录在同目录 result.json 的 fixtures；四个独立 restored 副本经过模拟文本损坏、从备份还原、全文件哈希对照、真实 registry.snapshot 打开检查。
- 范围：快照声明的源码根及项目夹具，不包含外部用户工程、忽略文件、编译目录和 OS 凭据。实际编辑用户工程前必须另建其数据备份，不得拿这里的模板项目替代用户数据。

## 每阶段回退步骤

1. 在开始 P54/P55/P56/P57 前运行 `python scripts/r9/snapshot-workspace.py`，记录新 result.json 和该阶段将修改的文件清单。停止本任务拥有的测试 worker；不自动关闭用户 Studio。
2. 如果该阶段修改持久格式，把实际隔离夹具复制到新的、未占用的 stage-backup 目录，保存逐文件哈希。更改和恢复验证均对副本进行。
3. 失败时比较阶段前后文件清单及当前内容；后续用户修改须保留或逐处合并。禁止用 `git reset --hard`、整仓 checkout、整包覆盖恢复或按目录递归删除。
4. 从该阶段 restore-verification 选择需恢复的单个源码文件；验证源路径和目标路径在预期目录内，再复制。新增文件只有在本阶段创建、仍与本任务最后写入哈希相同时才允许逐个移除；共享文件按差异回退。
5. 重新构建受影响组件，运行该阶段门禁；涉及事务则重跑写锁/历史恢复和五缺陷相应项。更新证据与看板为真实未通过状态，不保留先前完成勾选。

单文件恢复操作示例（替换阶段快照目录和明确的目标文件后执行；不是现在要求执行）：

```powershell
$r9Root = (Resolve-Path -LiteralPath 'D:\game-creator').Path
$r9Restore = (Resolve-Path -LiteralPath 'D:\game-creator\artifacts\r9-rollback-tkvz2s26\restore-verification').Path
$r9Relative = 'studio\workspace\studio-command-registry.ts'
$r9Source = (Resolve-Path -LiteralPath (Join-Path $r9Restore $r9Relative)).Path
$r9Target = [IO.Path]::GetFullPath((Join-Path $r9Root $r9Relative))
if (!$r9Source.StartsWith($r9Restore + '\', [StringComparison]::OrdinalIgnoreCase) -or !$r9Target.StartsWith($r9Root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw '恢复路径越界' }
Get-FileHash -LiteralPath $r9Source,$r9Target -Algorithm SHA256
# 核对 manifest 哈希及阶段之后的用户修改，再执行：
# Copy-Item -LiteralPath $r9Source -Destination $r9Target
```

## 固定调度基线

命令：`node scripts/r9/scheduling-baseline.mjs`；本次固定输入保存在 `artifacts/r9-scheduling-baseline-RwsB74`。P56 重用其中四份 backup 与 model.json/animation.json，并核对哈希，不能以生成更轻输入替换基线。环境、规模、执行超时、队列等待、取消及项目切换计时均写入 `docs/testing/ROUND-09-VALIDATION.json` 的 performance。

每场景预热一次，在持续至少 2 秒的真实任务期间安排 100 次完整 workspace snapshot 查询，间隔 20ms。延迟从预定调度时刻算到响应结束，包含事件循环排队和查询本身；保存原始样本，而不只保存平均值。取消确认也从预定请求时刻计时，避免阻塞后才启动秒表。

四场景分别为：固定 seed 42 的 60Hz runtime 单 tick 推进；128×64KiB 文本文件项目的 ChangeSet 提案；200 个 box 的模型构建；128 节点/轨道的动画预览。场景和夹具是技术验证尺度，不代表复杂游戏性能上限。

本次测得 P95：runtime 6427.10ms、ChangeSet 6678.65ms、模型 4353.56ms、动画 4488.08ms，均未达响应目标。这里完成的是可重现的输入与基线记录。取消、项目切换、队列饱和、跨宿主预算和真实 Electron 操作延迟仍由 P56 验证，P53 不计为通过。重构后的查询必须返回同样语义的快照，不允许换成空函数、缓存旧数据或省略正确性校验来满足阈值。

P56 保持相同测量条件并另测取消/切换/饱和矩阵。原生 host 路径为 target/debug/project-script-host.exe，本次二进制哈希已记录；源码或必要构建产物变更必须记录新哈希及原因，不混用不同构建的性能数字。

## P55 阶段恢复点

`artifacts/r9-rollback-gg408h1d/workspace.zip`，SHA-256 `833aa7d77419f25bd3e22ce97e20cd0d8bc6322438d0b89006b796deff860863`；1,970 个源码文件在独立 restore-verification 目录逐一验证。首批变更清单见 `artifacts/r9-command-dto-move.json`、`artifacts/r9-command-input-move.json`，验证见 `artifacts/r9-command-dtos-pUYm0q/result.json`。恢复遵循上述逐文件审查流程，不能整包覆盖后续用户工作。

## P58 资产任务格式清理边界

R9 当前资产任务本地存储为 2.0.0；不再自动补写旧字段、合成历史 attempt 或把 audio 请求映射为 speechGeneration。旧版本明确拒绝且原文件保留。音频媒体/资产类型本身仍是 audio。施工仅创建隔离夹具，没有升级或删除用户项目数据。

回退代码时同时核对实际项目所用存储版本：保留当前作者数据、任务记录与审计的独立副本，选择匹配的阶段数据备份验证后恢复；不能用空任务列表覆盖用户记录，也不能将不支持版本重新解释为当前格式。源码快照不包含用户工程，本轮测试夹具不能代替其数据备份。
