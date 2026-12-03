# N11-15：Rendering API、Host 遗留与当前文档收尾

状态：DONE（本次三项架构遗留清理，性能与设备资格独立）。2026-11-12 用户明确要求处理 architecture-recheck-2vd405yk 的 AR01/AR02/AR03。只关闭这三项职责问题；性能、设备、听音、长期稳定和完整产品资格保持独立。

## 冻结与合同

实施前快照为 `artifacts/engine-product/N11/api-cleanup-before-01/`：真实工作区来源、原测试/断言/ignore、唯一计划 revision 70，以及 N11-14 完整 Rust 1888（1668 PASS、0 FAIL、220 ignored）和普通双端证据。此前55任务及165条验收保留。历史失败报告不覆盖，任何新增失败必须记录并修复。

- AR01：Rendering 独占 RenderScene/GPU owner，但公开模块别名泄漏 GPU 分配/上传/缓存实现。保留明确的数据、服务操作和工具诊断；普通构建拒绝 backend module/type/field 路径，跨包原测试只能经显式 inspection 能力访问。Platform 装配的窗口/Surface 能力继续按原合同传递，不重造 RHI，不改变算法、资源预算、画质、线程或 ordinary Tick。
- AR02：Player SocketResource 无生产调用者，仅原内部三个夹具测试使用。按测试夹具归类并移出生产位置，原测试模块身份/函数体/assert/ignore 不改，不把未交付 socket 能力冒充新 Server 功能；旧生产文件与声明清退。
- AR03：修正 M10 当前状态、Behavior 当前实现范围和门禁过时描述；历史步骤及失败保持来源范围。实际 per-glyph textures、限定 Scene 和单窗口产品入口不扩张为未实现能力。

## 实施顺序与验收

1. Rendering：划清公开数据/服务/诊断与私有 GPU 实现；补源码导出路径负例和真实无 inspection release 编译负例。原私有根/owner 字段/inspection 不可用负例继续成立；正例证明普通服务和 detached 数据仍可编译。运行受影响 Rust、分层/ADR 0029检查及当前 release 普通 Player/Studio 各51检查。
2. Socket 夹具：只移动测试实现并条件编译，记录旧/新映射和全部原断言/ignore。运行原测试编译/执行范围，最终完整 Rust及八组门禁；第二次绑定 release 并验证普通 Player/Studio各51检查和生命周期/无头。
3. 文档：当前架构/唯一计划/镜像同步并运行 planning check。通过后更新本任务，恢复 N08-09 游标；原性能与设备状态不改判。

每个切片都在普通运行期间冻结源码，完整保留实际退出、来源、51条原断言、资源归零和进程退休。未测 GPU/听音/最低设备/60分钟不得计作通过。源码保留审计与真实运行结果分别计数。

## 切片一接口审查补充（实现后、运行验收前）

25 个 GPU 实现模块收为 crate-private；明确的 data 子接口只导出逐项审查的 CPU 数据/操作。visual::render/resources 作为内部所有者不再公开，Presentation 删除无消费者的 RenderService 再导出。Renderer 的 raw device/surface 构造收为内部方法，原闭合的窗口/离屏服务和 Platform surface 交接保留。

原 Player 的 controller GPU delivery/residency 诊断曾直接持 Resident。其 GPU 分配/回读移入 Rendering diagnostics，Host 仍负责来源准入、SimulationRunner 推进/退休；诊断端口仅传 detached 输出和显式回调，不进入普通 Tick。还发现独立 window-gpu-profile-probe 原本引用已删除的 Player 文件（原 --all-targets 编译失败）；将其 GPU 容量探针原函数体迁入 Rendering，产品入口仅调用诊断操作。此失败在 check-tests-02.log 保留；只修正来源/所有者，不宣称实际设备探针或性能资格通过。

门禁同时检查公开声明清单与别名/类型/嵌套重导出负例，并用无 inspection 的同源 release 库实际编译旧四项负例、25 模块别名、GPU Batch/缓存字段、visual owner、raw 构造与正例。声明清单不替代 Rust 类型解析或实际普通运行。

## 切片二门禁补充（第二轮运行验收前）

Socket 原文件按字节移入 test_support，cfg(test) 保持原模块身份；旧路径加入退休清单，并增加去掉条件编译和另起别名引入的负例。Rendering 声明清单同时覆盖公开 diagnostics 目标文件及 data 重导出的定义来源，登记145个来源文件；扫描补入 const/static/trait 及隐式公开的 trait 端口。最终分层门禁保留原93个负例，新增7个公开API负例、2个夹具隔离负例，共102个。第一切片的133文件/98负例门禁及其声明清单单独保存，不追改其结果；两个切片均实际编译原35项release正反例。


## 最终实现和验收

AR01 关闭：普通 Rendering 的 25 个 GPU 模块别名、visual render/resources 所有者和 raw device/surface 构造已收为内部 API。公开 data 逐项导出 detached 数据/CPU 操作；工具走 diagnostics 操作，原跨包测试走显式 inspection。Player controller delivery/residency 的 GPU 所有者与 window capacity 探针实现迁入 Rendering；Host 仅保留来源准入、SimulationRunner 推进和退休。普通 Tick 没有新增接口转发、JSON、全场景副本或线程。

AR02 关闭：旧 `crates/player/src/animation_socket_resource.rs` 已移到 `crates/player/src/test_support/animation_socket_resource.rs`，主模块声明只在 cfg(test) 编译。文件体原字节保留，三个原 fixture 测试的模块身份、断言和 ignore 原因不变。该代码没有生产消费者，不登记为已交付 socket 业务或新的 Server 功能。原 500 条退休记录继续不存在，新增旧生产路径后合计501条。

AR03 关闭：M10 的 CPU 延后状态、已完成任务 remainingTasks/旧路径，以及 Behavior“待建设”叙述已纠正。Behavior 当前是 native-object-behavior/1 对声明 system 的对象绑定，使用 ctx.behavior；持久状态仍按 schedule entry 管理，实例状态在组件中，不声称任意对象脚本实例或独立 VM。阶段旧失败和当时下一项保留并标明历史来源；当前游标恢复 N08-09。

| 验证 | 实际结果 |
| --- | --- |
| 原源码合同 | 2,815 原测试声明、16,614 原断言、全部 ignore 保留；Socket 仅物理路径移动 |
| 诊断实现迁移 | 7项函数体token核对通过，仅内部导入与显式advance/active/close端口调整；GPU算法及Host推进/等待顺序保留，不代替设备运行 |
| 完整 Rust，两次最终切片 | 各 1,888 = 1,668 PASS + 0 FAIL + 220 原 ignored；实际用例身份/状态逐项相同，261 原基线通过，无隐藏过滤 |
| ADR 0029 | 每个切片八组原28/28用例通过；实际29包依赖门禁与新增出口/测试隔离负例通过 |
| 无 inspection release | 两个切片分别35项真实 rustc 正反例通过，包含原4项私有访问断言与25模块别名 |
| 普通路径 | 两个切片各自绑定release，Player/Studio共4次79.5秒，每次原51/51；跟踪载荷归零、实际进程退休 |
| 最终生命周期 | 暂停/单步/恢复、替换、关闭和同包headless 3 ticks通过 |

首轮完整 Rust 因残留的无消费者 Presentation 资源重导出编译失败，修正后重跑；原失败报告留在 `api-cleanup-slice1-validation-01`。独立容量探针引用已删除文件的原 all-targets 编译失败及修正日志也保留，不当作设备探针通过。两次实现切片报告、来源、编译控制、运行日志见 [机器验收](../../../artifacts/engine-product/N11/api-cleanup-acceptance-01/acceptance.json) 及同目录 gates.json / rust-preservation.json / sources.json / inputs.json；文档与计划最终收据为 `api-cleanup-final-receipt-01.json`。

本次关闭指定三项架构遗留。历史失败、220 ignored 和 N08/N09/C11 状态保留；60Hz/240FPS、60分钟稳定、内存/驱动VRAM、最低设备矩阵、192DPI、人工听音和第二实体音频设备未由本轮验收。没有运行性能对照或实际容量设备探针，不声称性能改善。
