# N16-01 存档演进项目与源码调试组合

后续工程更新（2026-11-17）：[N17-01](N17-01-ENGINEERING-QUALITY.md)已关闭原4个TypeScript、188个lint及Guest C1／Composition C4失败，三桌面普通功能复验通过。本文原行为合同、验收和当时失败记录保持，下文工程失败数量仅为当时历史；恢复输入时序、性能与设备资格仍独立。

后续组合更新（2026-11-17）：[N16-04](N16-04-DEBUG-WORLD-PERSISTENCE.md)已接通显式已提交World保存/同源新会话恢复，三桌面当前源验收通过。新/9不包含暂停栈/VM堆或Presentation瞬态历史；跨release仍仅读取原显式进度迁移。本文旧合同、默认拒绝和历史验收保持；下方完整World尚未接入的表述为当时范围。

后续组合更新（2026-11-17）：[N16-03](N16-03-DEBUG-PROGRESS-SAVE.md)已通过三桌面当前源验收。显式save/1保存最后提交进度到/8，普通恢复及显式load/2读取；准备可取消，commit后停止join，结果丢失报未确认。本文旧/7、load/1、默认拒绝及历史验收不变；完整World/暂停栈持久化和跨场景续栈仍未接入。以下未接调试写档等表述为当时范围。

后续组合更新（2026-11-17）：[N16-02](N16-02-DEBUG-PROGRESS-LOAD.md)已通过三桌面当前源验收。新显式命令只读加载/迁移原/7进度，旧暂停栈退休后在目标初态/Tick0的新会话继续源码调试。本文旧默认拒绝、旧入口和历史验收保持；调试写档、完整World/暂停栈恢复及跨场景续栈仍未接入。

状态：DONE（2026-11-17）；新增 A1–A3 均为 PASS。原 N15 七项及原 97 任务／291 条验收保持历史来源和原断言。外围暂停，性能／设备／SDK／签名发行独立。

## 选择与行为合同

在原 `native-script-debug/1` 探针、真实暂停栈和控制协议上，增加 Host 显式组合选择 `saveEvolution: native-save-evolution-source-debug/1`。该选择允许已通过 Compiler 准入的 `native-save-evolution/1` 项目从当前保存源启动源码调试，不删除或改写项目的 release、兼容表、schema、资源身份或源修订。旧调用未携带组合选择时，选入项目仍按原 `NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED` 拒绝；普通受控 `runtime.start` 不冒充 Application 存档宿主。

Studio 的源码调试按钮显式选入该组合；没有存档演进声明的项目保持原调试行为。未知选择、脱离源码调试的选择、未保存或混合来源、旧会话／停止身份必须拒绝。组合状态随 Host 会话退休，不能泄漏进普通编译、Development／Release、Game SDK 或下一会话。

本项接通“声明存档演进的项目可以调试当前源码”，不导入旧存档来构造暂停栈。调试从目标当前场景的初始状态与 Tick 开始；保存、读取、迁移、跨场景替换与暂停栈恢复继续使用原普通 Application 路径。新增组合在执行这些调试中不支持的操作前明确拒绝，不能将 /7 存档写成旧受控检查点，不能读取或覆盖真实槽位。普通 Application 的只读迁移候选、精确兼容和安全点安装不变。

## 职责、状态与身份

| 所有者 | 职责及状态 |
| --- | --- |
| 项目／DocumentSession | 唯一保存源、草稿和冲突；保存后的 release／兼容声明保持原字节和身份 |
| Compiler | 原完整项目准入；原模块和资源闭包验证后产生调试探针，不移除存档声明绕过验证 |
| Host／Control | 显式组合选择、会话代际、来源与停止控制；只读回执报告选中的 release 和调试范围；不解释或执行迁移 |
| Runtime／Guest VM | 原唯一事务和真实调用栈，断点／单步／只读变量；提交边界和取消保持；没有第二份玩法进度 |
| Application | 普通运行中的兼容身份、只读迁移候选与安全点安装；不接收调试暂停栈或调试模块作为可存档源 |
| Storage／Platform／Presentation | 原容器与文件 I/O、已提交投影；不新增调试存储、迁移 owner 或设备权限 |

身份区分：已保存项目修订包含演进声明；调试执行修订包含实际插桩模块；控制仍匹配会话／执行修订／停止序号及当前保存源。release 只作选择回执，不替代任何源摘要、schema、资源或存档匹配。更改脚本、release 或兼容表均要求重编译重启；旧停止不能控制新会话，重新编译不保留旧断点和执行状态。

## 实施与验收

1. 冻结原源、检查和失败；新增唯一计划 N16-01，保留原任务。复现旧拒绝，接入 Host 组合准入、回执和普通 Studio 按钮，复用原 VM／协议。
2. A1：新组合实际命中目标已保存源码，验证断点、变量、未提交 Tick、单步、继续、源／release 修改冲突、重编译与取消／退休；未知选择、旧入口拒绝、持久化／场景操作拒绝及真实槽位不变均有正反例。
3. A2：Windows／Ubuntu／macOS 实际 Electron 选择已声明项目、编辑保存／调试／构建／普通预览；普通 Player／Studio 与脱离源目录的独立 Development／Release，保留两版显式迁移、失败重试、原档不变、冷恢复、内容身份和退休断言。
4. A3：原检查／失败不改判，当前源码门禁和有风险路径通过；清退新选择下整体拒绝的旧接线，保留旧合同拒绝路径，更新架构、能力范围与唯一计划。准确列出调试中存读档／迁移和高级调试尚未实现。

原 TS4、项目标准 `npm run lint` 范围188、SDK 摘要／操作表两项失败、225 ignored 及其他历史失败保持。完全未变的 native／测试／工具身份可按原范围复用 Rust 证据；Host、Studio 制作和普通交付必须用当前来源验证。

## 当前来源验收与旧路径清退

N16-01见[组合合同](N16-01-SAVE-EVOLUTION-DEBUG.md)与[验收](../../../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)。Studio显式选择`native-save-evolution-source-debug/1`，复用原`native-script-debug/1`真实VM和停止身份；已声明项目从当前场景初态/Tick调试，无需删除release/兼容表。Host只持选择、会话与只读回执；Compiler仍准入完整保存源，Application独占普通存档迁移，Runtime独占真实事务/调用栈，Servers/Platform无新增玩法或调试状态。原默认Host拒绝保持；新组合在读写槽位或场景替换前拒绝。源/release更改要求重编译重启。三桌面完整Electron21组/9次普通预览、Host15组、普通交付36条（独立包24、Studio12）及实际玩法保存/加载/场景操作3项拒绝通过。原9398检查未改，2704 native/2507测试输入及工具身份未变时复用Rust1914通过/0失败/225ignored；本轮未重跑Rust。原SDK摘要/操作表两项失败、TS4和项目标准`npm run lint`范围188条保持。

三桌面均先保存并调试已选入演进的 v1，再构建/普通保存；实际审阅选入 v2，调试后普通迁移、失败重试和冷恢复。GUI构建与另行普通交付的同版本Development/Release内容核心完全一致；每版88个游戏输入跨桌面逐字节相同，附带delivery-notes.md仅保留原平台CRLF/LF差异。Windows/Ubuntu/macOS UI图像已检查；Ubuntu默认音频不可用提示保留，不据此提升音频设备资格。

新显式组合下的整体开场拒绝已替换为完整Compiler准入后的Host选择；旧默认拒绝是保留合同。没有删减项目声明、第二VM、Host迁移器、新存档格式或新平台权限。源码/版本变更、旧停止和重启断点退休均有负例；实际游戏保存/加载/场景请求在同一会话返回SCRIPT_DEBUG_RESTART_REQUIRED，真实槽位保持。

详细当前证据与新增失败尝试分类见[验收](../../../artifacts/engine-product/N16/01-save-evolution-debug/acceptance.json)、[输入/原失败核对](../../../artifacts/engine-product/N16/01-save-evolution-debug/input-preservation.json)和[剩余范围](../../../artifacts/engine-product/N16/01-save-evolution-debug/remaining-scopes.md)。后续调试中持久化与高级调试没有在本项中关闭。
