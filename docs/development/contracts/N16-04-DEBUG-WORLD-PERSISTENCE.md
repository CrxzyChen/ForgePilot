# N16-04 调试会话的完整 World 保存与恢复

后续工程更新（2026-11-17）：[N17-01](N17-01-ENGINEERING-QUALITY.md)已关闭原4个TypeScript、188个lint及Guest C1／Composition C4失败，三桌面普通功能复验通过。本文原行为合同、验收和当时失败记录保持，下文工程失败数量仅为当时历史；恢复输入时序、性能与设备资格仍独立。

状态：DONE（2026-11-17），A1–A3 均 PASS。接续 N16-03；原100任务300条验收、原检查与失败冻结。外围暂停，性能/设备/SDK/签名独立。

## 保存的状态与执行边界

显式 `native-save-evolution-world-debug/1` 选入现有源码调试与存档演进组合。完整 World 指原 Runtime 完整检查点覆盖的对象/组件/结构、行为实例生命周期、系统持久状态、输入/随机数/事件、玩法进度、游戏暂停及动画/音频逻辑状态，以及已支持的完整物理/导航检查点。继续沿用原模型、预算、solver与未支持能力拒绝；不扩大为任意引擎状态的序列化。

暂停的 JS 调用栈、局部变量、VM 堆和原合同未持久化的模块全局变量不属于 World。Rendering/Presentation 的瞬态效果历史、GPU资源、窗口/设备流、网络或正在执行的文件I/O也不属于 World；恢复重建派生显示和设备状态，未完成外部请求沿原恢复规则终结。普通 /7 的原完整恢复及视觉补充语义不变。

`runtime.script_debug.commit_tick` 明确完成当前暂停 Tick；继续执行真实剩余代码与原 Systems，暂时越过该 Tick 的源码断点，成功后停在已提交边界。它可能产生正常游戏效果，不能被描述为只读、回滚或自动保存。失败沿原失败会话规则，不生成可用检查点。配置保留；下一次 continue/step恢复原断点行为。UI 必须提供单独、有明确文字的动作，保存本身不隐式推进 Tick。

`runtime.script_debug.save_world` 只接受 World 模式的当前 ready/Host-paused 提交边界及匹配session/revision/stop、有效槽位、显式replace。语句断点下拒绝并提示先完成Tick。按需调用原Runtime完整检查点，无每Tick全World复制或常驻第二份World；原纯进度save/1继续可在语句断点保存最后提交进度、不推进Tick。

World模式以普通编译程序建立/恢复唯一Runtime，随后由可信Compiler提供同源、同模块身份的调试插桩执行体。普通执行修订、权限与源身份不被存档声明覆盖；调试观察源图仍校验插桩代码摘要。旧源码调试模式保留原身份与拒绝。不能把旧插桩执行修订强改为普通修订来接受历史档案。

## 文件、加载和提交

新增 Storage dataVersion 9 / `native-player-world-save/1`，明确 `committed-world`、普通Runtime封套、捕获Tick与同一检查点的兼容身份/玩法进度。复用原检查点编码、完整源/schema/resource/solver准入、Storage封套/锁/容量/原子替换。文件不承诺保存Presentation瞬态历史；不伪装为旧/7或/8。

`runtime.script_debug.load_world` 显式选入 `native-save-evolution-debug-world-load/1`，读取普通/7或新/9的完整World。仅同release、精确源码/场景/资源/schema与执行模型匹配；/8纯进度档及跨release拒绝，不能悄悄退化成进度加载。显式load_progress/3附加/9读取并只迁移玩法进度，旧load/1、/2拒绝/9的边界保持；跨release玩法迁移仍复用普通Application原演进合同，新/9在普通运行下同样沿原显式演进规则。没有新的World迁移器。

Application准备并完全校验候选，Host复核当前来源/停止/代际后才退休旧暂停栈，安装全新会话。恢复保留存档Tick与World状态，序列号与调试停止身份重新分配，不恢复旧调用栈/局部值/断点绑定。准备失败保持旧会话；stop取消并join候选，候选不进入空闲池。

写入沿N16-03准备/提交/发布三阶段：准备与来源冲突可取消；Host复核后发一次commit；commit后停止等待真实写入结果，超时/丢失回执为未确认，不自动重试或虚构回滚。load/save/commit_tick与原调试变更互斥，read/stop仍可用；不发guest mailbox成功回执。大检查点走独立World通道与原256MiB程序/检查点边界，旧32KiB调试快照、256KiB进度通道不变；文件仍由原Storage容量拒绝，声明与真实限额一致。

## 职责和状态归属

| Owner | 责任 |
| --- | --- |
| Runtime / World / Systems | 唯一活跃World、真实Tick、VM、行为与solver；显式提交边界、原完整检查点和恢复验证 |
| Compiler | 普通完整源准入及可信同源调试插桩；不持World或迁移状态 |
| Application | /9语义、原身份/兼容/恢复准入、读写候选；没有活跃World副本或TS迁移器 |
| Host | 会话、停止、来源、互斥、写入commit、取消join和候选交接 |
| Studio | 模式/槽位/替换意图、显式完成Tick、保存/加载/未确认结果；无玩法权威 |
| Storage / Platform | 原原子文件合同与文件端口；不解释World或暂停栈 |
| Presentation / Servers | 按恢复World重建派生显示/声音；领域所有者自行退休，不把设备句柄放入档案 |

## 实施与验收

1. A1：冻结原检查/失败；接通显式World模式、提交边界、原检查点与同源调试执行体、Application新格式/严格恢复、Host写入与交接。验证World与进度共同恢复、暂停栈不恢复、原Tick/对象/行为/动画/音频/solver边界；坏源/身份/schema/档案/超限、忙控、取消和失败保留原断言。
2. A2：实际Electron制作两版并进行进度/World保存加载、真实断点与变量观察；三桌面普通Player/Studio、脱离源目录Development/Release包验证完整World同版本恢复、原迁移/失败重试、内容身份、冷恢复与退休。旧进度与普通/7路径不改。
3. A3：当前完整Rust、相关原架构/层级/TS门禁，区分实现回归与过时检查前提；清退替换实现、同步唯一计划与架构。原100任务300验收记录不改，外围暂停，性能/设备独立。

本次不实现暂停栈/VM堆持久化、任意World跨版本迁移、跨场景续栈、保状态热更新、通用runtime.start持久化或高级调试。

## 实际验证与清退

N16-04见[完整World调试合同](N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](../../../artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

准备/提交/加载停止使用真实Runtime和Application子进程，分别确认准备取消不发布、commit后stop等待真实结果、加载候选及旧栈退休；原未知回执与原子替换失败断言保持。普通/7精确恢复、新/9完整恢复、跨release进度迁移和原/8拒绝重试均经过普通Player/Studio及脱离源码包。检查只证明所选原检查点模型，未扩展到暂停栈、任意World迁移或设备资格。

失败尝试包括新增测试构造/方法错误、Mac临时目录与磁盘不足、原生剪贴板异步粘贴、新增检查目录冲突、普通恢复输入/暂停时序和原门禁子进程超时；详见[失败记录](../../../artifacts/engine-product/N16/04-debug-world-persistence/attempts.json)。原脚本9419份按字节保持；重绑旧检查仅切换当前输入证据与等价导入，原断言逐行不变。未把首次失败改判为通过。

共享Runtime编码、Application恢复/写入与Host候选/两阶段写入替代重复分支，旧合同的版本拒绝继续保留。来源清单与[剩余范围](../../../artifacts/engine-product/N16/04-debug-world-persistence/remaining-scopes.md)可独立核查。

## 实际代码落点

| 位置 | 权威与清退结果 |
| --- | --- |
| `engine-runtime/src/script_debug/world.rs`、`script_debug.rs` | 提交边界、按需完整检查点；普通源建VM后装入可信同源插桩，无调试专用World副本 |
| `engine-runtime/src/persistence/mod.rs`、`engine-application/src/persistence/capture.rs` | 原检查点编码与普通封装成为唯一共享路径，不复制组件/solver编码器 |
| `engine-application/src/persistence/evolution/debug_world.rs` | /9及/7严格完整恢复；旧身份/schema/resource检查和原进度迁移继续共用 |
| `player/src/entry/debug_world.rs`、`debug_progress_save.rs` | CLI适配复用原两阶段写入，原Storage/Platform实现保持唯一 |
| `studio/runtime-host/native-project-session.ts`、`debug-progress-candidate.ts`、`debug-progress-writer.ts` | 原会话owner统一World/进度候选与写入；准备取消、提交join和旧栈退休 |
| `studio/workspace/debug-world-source.ts`、`runtime-control-service.ts`、`SourceDebugPanel.tsx` | 来源复核、动作路由和明确的制作意图，不持第二份玩法权威 |

表中Rust位置相对`crates/`；UI面板位于`studio/electron/renderer/`。
