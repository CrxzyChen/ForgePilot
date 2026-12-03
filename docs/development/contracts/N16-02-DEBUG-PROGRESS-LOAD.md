# N16-02 调试会话加载存档演进后的进度

后续工程更新（2026-11-17）：[N17-01](N17-01-ENGINEERING-QUALITY.md)已关闭原4个TypeScript、188个lint及Guest C1／Composition C4失败，三桌面普通功能复验通过。本文原行为合同、验收和当时失败记录保持，下文工程失败数量仅为当时历史；恢复输入时序、性能与设备资格仍独立。

后续组合更新（2026-11-17）：[N16-04](N16-04-DEBUG-WORLD-PERSISTENCE.md)已接通显式已提交World保存/同源新会话恢复，三桌面当前源验收通过。新/9不包含暂停栈/VM堆或Presentation瞬态历史；跨release仍仅读取原显式进度迁移。本文旧合同、默认拒绝和历史验收保持；下方完整World尚未接入的表述为当时范围。

后续组合更新（2026-11-17）：[N16-03](N16-03-DEBUG-PROGRESS-SAVE.md)已通过三桌面当前源验收。显式save/1保存最后提交进度到/8，普通恢复及显式load/2读取；准备可取消，commit后停止join，结果丢失报未确认。本文旧/7、load/1、默认拒绝及历史验收不变；完整World/暂停栈持久化和跨场景续栈仍未接入。以下未接调试写档等表述为当时范围。

状态：DONE（2026-11-17），A1–A3 均 PASS。接续 N16-01；旧 98 任务／294 条验收及原断言、失败记录保持。外围暂停，性能、设备、SDK 和签名发行独立。

## 显式合同与会话交接

新增 `runtime.script_debug.load_progress`，调用者明确选择 `native-save-evolution-debug-load/1`，提供当前 `session/revision/stop` 与项目本地存档槽位。只接已选择 N16-01 组合且处于 ready/paused 的当前保存源调试会话。它加载并迁移 `/7` 中的背包、任务等结构化玩法进度，不恢复旧 World、solver、行为实例、时钟或暂停调用栈。新会话使用目标当前场景初态、Tick 0、当前源码探针，清空旧断点和 watch 后停在首条可达语句。界面显示来源/目标 release、目标场景、只读槽位和新会话身份。

旧 `native-save-evolution-source-debug/1` 启动仍从初态开始；旧默认 Host 拒绝、`runtime.load/save`、脚本请求的存读档/场景操作、检查点和普通受控 runtime.start 合同不变。新命令不隐式升级旧 `/1`–`/6`，不保存调试暂停栈，不提供跨场景续栈、保状态热更新或任意迁移。普通 Application 同版本精确恢复和跨 release 迁移仍走原路径。新命令仅选 `/7`；跨 release 使用原精确迁移规则，同 release 先通过原精确身份/进度一致性校验，再提取进度重开目标初态，均不能当作完整 World 恢复。

交接分为三段：

1. **准备**：校验旧会话/停止、当前保存源与槽位；Application 使用原 Storage 容器读取、完整封套/进度一致性、精确兼容表、资源身份、schema 和预算校验，产生只读进度候选。目标必须是当前项目的已准入目录场景。Host 不解释迁移表达式，不自行抽取或改写存档。
2. **候选就绪**：Compiler 为目标当前保存源生成原调试模块；新 Runtime 只在未运行的候选内安装已校验进度，并复核目标 program 身份和 schema。候选不执行 Tick、不接受输入、不发布画面。旧暂停会话继续拥有原栈；准备、迁移、资源或来源失败关闭候选，旧会话/停止与真实槽位保持。
3. **切换**：再次复核旧身份、来源和取消代际，进入明确交接点；取消旧未提交 Tick 并完成旧 owner 退休，再发布新会话并启动首次单步。旧 stop、旧模块映射和旧观察不得控制或覆盖新会话。交接点后的失败报告为停止/失败，不伪造可回滚到旧暂停栈。用户停止调试会取消读取/候选并加入现有退休流程，晚到候选不得复活会话。

单次只允许一个加载事务；重复加载、继续、单步、配置与另一个变更互斥，读取状态和停止可用。候选只在该事务中存活，不落盘、不缓存进下一次重启。存档读取沿现有容量上限；返回的结构化进度沿 `native-game-flow-transfer/2` 原预算，消息/进程超时和取消明确有界。加载不修改槽位，后续普通预览也不会继承调试栈或调试探针。

命令沿原 owner 的 30 秒总截止时间；Application 候选子进程最多 30 秒，输入最多 256 MiB、响应最多 128 KiB，stderr 也有独立上限。子进程上限不延长外层命令截止时间；超时按失败/取消处理，不以增加预算代替本项验收或性能资格。

## 职责与状态归属

| 模块 | 唯一职责和状态 |
| --- | --- |
| DocumentSession／Studio | 草稿/保存冲突、槽位选择、加载中/失败/交接回执和新停止的只读展示；不持玩法权威 |
| Compiler | 完整普通项目准入、目录/资源/保存源身份和目标调试模块；不删减演进声明、不执行迁移 |
| Application | 原读取与迁移校验、目标选择、只读进度候选；复用普通迁移实现，持迁移语义与身份 |
| Host／Control | 可信 Player/Runtime 进程选择、有界传输、取消代际、原停止复核及候选会话交接；不解释迁移或持第二份活跃进度 |
| Runtime／VM | 候选的 Tick 0 安装、进度 schema 验证、唯一真实执行/事务/调用栈；旧栈取消与新会话/停止身份 |
| Storage／Platform | 原存档封套/校验与文件读取；不持迁移、进度或暂停状态，不新增设备权限 |
| Presentation／Servers | 原已提交投影与领域 owner；仅新会话正式接管后发布，旧租约照常退休 |

Application 保存源修订、Compiler program 修订和插桩后的执行修订分别校验；release、场景名、槽位或 UI 行号不能替代摘要。新进程适配只接 Application 的一次性候选，普通 Runtime open 和原调试控制协议不接受隐式进度注入。

## 实施与验收

1. A1：原来源/失败冻结；Application 共用迁移候选，Host 交接、Runtime 候选安装和取消退休接通。验证真实背包/任务迁移后的首条源码断点/变量/单步；旧令牌、坏档/资源/版本/schema/迁移、来源变化、取消/停止、重复加载、同 release 进度重开、旧入口和旧格式拒绝有正反例；准备失败保留旧停止，槽位逐字节不变。
2. A2：Windows、Ubuntu、macOS 实际 Electron 审阅/保存两个版本、普通预览生成旧存档、已选入项目调试中加载迁移进度、源码观察/单步/重启，再由同源构建和运行普通 Player/Studio 与脱离源目录的 Development/Release 包。保留失败迁移重试、原档、冷恢复、内容身份和退休断言。
3. A3：原断言与失败不改判，当前完整 Rust、受影响 ADR0029/分层门禁和普通路径验证；清退新选择下被替代的接线，保留旧合同拒绝；同步架构、唯一计划、证据和独立未完成范围。

当前未选入：调试中写档、同 release 完整 World 恢复、旧暂停栈保存/恢复、跨场景续栈、高级调试、任意 World/资源迁移、外围能力。原 TS4、标准 npm lint188、SDK 摘要/操作表两项失败、225 ignored 及历史失败不由本项转绿。

## 实际落点与来源绑定验收

| 位置 | 实现与旧路径处理 |
| --- | --- |
| `engine-application/persistence/evolution/debug_progress.rs` | 唯一原迁移路径产生只读候选；同release复用原精确校验后提取进度 |
| `player/entry/debug_progress.rs` | 可信无窗口进程适配，不持迁移或活跃World |
| `engine-runtime/bin/native-runtime/script_debug_progress.rs` | 仅显式调试进程、全新Connection安装；普通open拒绝 |
| `runtime-host/debug-progress-candidate.ts`、`workspace/debug-progress-source.ts` | 完整普通Compiler准入、一次性有界进程传输；无TS迁移器 |
| `workspace/runtime-control-service.ts`、`native-session-host.ts` | 共用原启动/退休；候选准备、来源复核、取消join与不入池 |
| `SourceDebugPanel.tsx`、`Workbench.tsx` | 保存源交接、槽位输入、停止取消、迁移回执和新停止只读展示 |

三桌面均在实际Electron中审阅/保存两版，再从普通预览存档加载跨版本及同版本进度；真实断点观察64格背包、32任务、末项数量64和章节2，首Tick未提交。新停止取代旧身份，缺槽位失败保留旧停点；独立Host补充来源变化、忙控、停止取消和重启不复用候选，原玩法save/load/scene拒绝不改。每个目标12条普通交付，其中8条脱离源目录的Development/Release路径，保留失败迁移重试、原档字节、冷恢复、画面与所有者退休断言。

原生2708/Host1660份输入、三桌面构建与GUI/交付内容核心相互绑定。当前完整Rust1919通过/0失败/225ignored，新增5项原生测试三桌面通过，9403原检查未改。原SDK两项失败的代码/断言/源位置保持，仅Node异步调度栈帧作比较归一；原始日志保留。详见[验收](../../../artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)、[失败尝试](../../../artifacts/engine-product/N16/02-debug-progress-load/attempts.json)、[独立剩余范围](../../../artifacts/engine-product/N16/02-debug-progress-load/remaining-scopes.md)。
