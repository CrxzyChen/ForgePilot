# N16-03 调试会话保存已提交玩法进度

后续工程更新（2026-11-17）：[N17-01](N17-01-ENGINEERING-QUALITY.md)已关闭原4个TypeScript、188个lint及Guest C1／Composition C4失败，三桌面普通功能复验通过。本文原行为合同、验收和当时失败记录保持，下文工程失败数量仅为当时历史；恢复输入时序、性能与设备资格仍独立。

后续组合更新（2026-11-17）：[N16-04](N16-04-DEBUG-WORLD-PERSISTENCE.md)已接通显式已提交World保存/同源新会话恢复，三桌面当前源验收通过。新/9不包含暂停栈/VM堆或Presentation瞬态历史；跨release仍仅读取原显式进度迁移。本文旧合同、默认拒绝和历史验收保持；下方完整World尚未接入的表述为当时范围。

状态：DONE（2026-11-17），A1–A3 均 PASS。接续 N16-02；原 99 任务／297 条验收、9409 检查输入及旧失败冻结，外围暂停，性能和设备资格独立。

## 合同与提交边界

新命令 `runtime.script_debug.save_progress` 显式选择 `native-save-evolution-debug-save/1`，提供当前 session/revision/stop、槽位和明确的 replace 写入意图。只接选入存档演进的已保存源码调试会话，在 ready/paused 且 Host 暂停时捕获最后已提交的结构化玩法进度。UI 必须说明捕获 Tick；暂停 Tick 内尚未提交的 setGameState、局部变量、组件及外部效果不属于保存内容。保存不运行或提交暂停 Tick，不取消旧栈，不改变会话、停点或断点。

Runtime 在原提交点维护仅调试选中时存在的不可变进度观察，首次来自实际初态/已装入进度。后续仅在提交进度改变时复制有界 State；失败 Tick 不发布。捕获经独立有界进度通道校验原 session/revision/stop，旧调试快照通道的 32 KiB 上限保持。独立通道帧上限 256 KiB，捕获对象序列化上限 250 KiB（为协议封套保留空间）；不复制 World，不从 JS 局部值反推权威进度。

Application 重新准入当前完整普通源、目标场景和原 schema/资源身份，将捕获封装为 Storage dataVersion 8 / `native-player-progress-save/1`，包括身份、进度、捕获 Tick 和明确的 progress-only 语义，无 World/solver/时钟/调用栈。普通写档仍使用原 /1–/7；新 /8 只有严格匹配封套及已选入 save_evolution 的项目可读。它在同 release 下执行原精确身份约束，跨 release 执行原显式兼容规则；两者都按进度重建场景初态。旧 /7 同版本完整恢复和 N16-02 load/1 的仅 /7 拒绝不变；显式 load/2 才附加 /8 读取。未知格式、资源/schema/来源冲突、坏数据和预算超限仍拒绝。

写入分为三个阶段：

1. 准备：捕获已提交进度，Compiler 完整准入保存源，Application 校验并产生封套；子进程尚未接触写入。来源、停止、重复命令或取消冲突在此拒绝，原槽位和暂停状态保持。
2. 提交准入：Host 在 Application ready 后复核来源摘要、取消代际及原停点，发出一次 commit 消息。此后不能宣称取消成功；停止取消调试执行，但加入写入子进程并等待真实结果。进度快照此时已经脱离 live owner，停止不影响其内容。
3. 原子发布：Storage 复用原槽位租约、封套、容量、临时写入/sync/原子替换与清理；Platform 只执行文件端口。只有收到真实 saved 回执才报成功。中断/超时/协议丢失可能发生在发布之后，报告结果未确认，不伪造回滚，不自动重试。旧文件在原子替换前失败时保持；替换后以 Storage 实际结果为准。

一次只允许一个调试变更；准备/提交期间继续、单步、配置、另一次保存和加载互斥，read 和 stop 可用。新写档请求不进入 guest mailbox；回执是 Host 操作结果，不能伪装为游戏 Tick 已提交结果。源码提交后的改动不回溯撤销已准入写入。候选与回执不跨会话复用。外层沿原 30 秒命令截止，子进程也有 30 秒上限，输入 256 MiB、响应 256 KiB、stderr 8 KiB；超过外层期限的用户可见结果保持未确认。

## 职责与状态归属

| Owner | 职责与状态 |
| --- | --- |
| Runtime/VM | 唯一 Tick、进度和暂停栈；仅提交点发布进度观察，按原停点捕获 |
| Application | 普通完整源/身份/schema/迁移规则、新纯进度封套与持久化组合；无活跃 World 副本 |
| Compiler | 保存源和场景准入；不持进度或迁移器 |
| Host/Control | 可信进程、取消代际、准备/提交准入、结果确认及停止 join；不编辑进度 |
| Studio/DocumentSession | 保存源交接、槽位与写入意图、捕获 Tick/保存结果/未确认提示；无玩法权威 |
| Storage/Platform | 原封套/锁/原子写入与文件设备端口；不解释玩法或调试身份 |

## 顺序与验收

1. A1：冻结输入/失败；Runtime 捕获、Application 新封套与原迁移复用、Host 两阶段写入接通。证明未提交修改不落盘、提交后更新、同停点继续、坏身份/schema/源/格式拒绝、忙控、准备取消及提交后停止 join、写失败/未确认不误报；保留原 /7 和调试 save/load/scene 拒绝。
2. A2：三桌面实际 Electron 制作两版、调试加载/保存/观察/单步及普通保存恢复；新纯进度档在同 release、跨 release 和失败迁移重试中验证。普通 Player/Studio 和脱离源码目录 Development/Release 包检查内容身份、冷恢复、原档与退休。
3. A3：当前完整 Rust、相关原架构门禁/原测试、来源绑定和旧实现清退；原断言/失败不改判，更新唯一计划、架构和独立范围。

本项不含完整 World 或暂停栈保存、跨场景续栈、调试修改局部值、任意 World/资源迁移、通用 runtime.start 持久化或高级调试。外围 PAUSED，性能/设备/SDK/签名 NOT_RUN 或原未资格状态继续独立。

## 实际落点、清退与验证

| 位置 | 实际责任与旧路径处理 |
| --- | --- |
| `engine-runtime/script_debug/progress.rs`、`native_execution.rs` | 原成功提交点的调试专用观察；独立捕获帧，不复用局部变量快照，不引入第二个状态 owner |
| `engine-application/persistence/evolution/progress_save.rs`、`candidate.rs` | 新 /8 封套的严格准入与进度恢复；原 /7 分支和唯一迁移链保持 |
| `player/entry/debug_progress_save.rs` | 可信进程准备/commit 协议；Storage 原子写入唯一落盘路径 |
| `runtime-host/debug-progress-writer.ts`、`workspace/runtime-control-service.ts` | 准备可取消、复核后提交、停止 join、失败/未确认与迟到回执；没有 TS 迁移器 |
| `SourceDebugPanel.tsx`、`Workbench.tsx` | 原源码交接后保存，明确替换、捕获 Tick、保存结果和未确认；UI 不持进度权威 |

旧调试进度加载实现改为显式版本分派，复用候选和迁移，不保留平行旧副本。旧 load/1 仅 /7 的拒绝是继续支持的合同，不是待清退实现。普通持久化旧 /1–/7、guest 调试 save/load/scene 拒绝、32KiB 快照通道原断言保持。新 /8 不产生 guest mailbox 回执，不推进 Tick；普通运行也不创建调试进度缓存。原文件后端、锁和原子替换复用。

三桌面当前源码绑定原生2713/Host1665份输入。实际 Electron 各11组/3次普通预览，审阅保存两版工程、加载迁移进度、原停点保存、显式重载新会话；保存前后真实停止快照一致，64格背包/32任务/章节2保留。各目标18条普通交付加6条/8迁移拒绝重试，总计72条，其中48条脱离源码的Development/Release包、24条Studio服务。GUI与重新交付内容核心一致，普通/7、原档字节、冷恢复、画面和所有者退休断言保持。新增Host各6组，原组合/加载各5组；原guest持久化拒绝另外复验。

新增5项Rust测试证明提交/未提交/失败Tick、严格身份格式及原子替换失败；新增5项协议测试覆盖准备取消、提交后stop join、回执丢失/冒名和帧边界。当前完整Rust1924通过/0失败/225ignored，9409原检查未改，原TS4/lint188与两项SDK旧失败保持。原错误/断言/源位置不改；仅比较时归一可选Node异步调度栈帧，原始日志保留。

原N16-02持久化负例最初在行为执行前因固定旧候选摘要失败，属于检查前提过时。保留原脚本、旧候选和失败日志；本次适配器仅重新绑定当前证据/来源根与等价ESM导入，原断言逐行不变。复验save/load/scene仍返回原SCRIPT_DEBUG_RESTART_REQUIRED，原文件与会话不变；这不是修改原断言或把首次失败改判为通过。

详见[验收](../../../artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)、[失败尝试](../../../artifacts/engine-product/N16/03-debug-progress-save/attempts.json)、[独立剩余范围](../../../artifacts/engine-product/N16/03-debug-progress-save/remaining-scopes.md)。本次新增3条PASS不改原99任务297条记录，不扩大为性能、设备或发行资格。
