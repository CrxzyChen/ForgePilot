# N14-01 制作来源与运行交接

2026-11-15，有界实现与本机普通路径验收完成（计划修订126）。总证据：`artifacts/engine-product/N14/01-source-handoff/acceptance.json`。N14-08/09/10仍按独立依赖推进，外围扩展暂停，性能/设备/环境独立。基线：同目录`sources-before.json`与`before/`；原DocumentSession八组、同步五组重新通过，原断言未改。原CA01普通路径/TS4/GPU1/ignored及历史失败保留，不将历史证据当本项完成。

## 有界合同与状态归属

- DocumentSession独占草稿、保存基线hash、校验/保存任务及文档代际；保存回执仅确认提交文本，不覆盖较新草稿。新增交接协调器只持一个在途操作和取消信号，不复制项目/运行世界。
- 普通运行/重启/Development/Release共用交接。存在脏文档、待校验/保存时给出“保存后继续／使用已保存版本／取消”；干净文档直接验证已保存hash。暂停/继续/单步/停止不触发保存或重编译。取消不得发启动/构建请求。
- 保存选择有界等待已在途保存与校验（最多60秒），检查校验失败、文档/项目代际和期间编辑，逐文档走原事务/冲突检查。等待或保存期间变化不能被旧回执消除；未确认的更新须重新发起操作，不无限自动重试。部分文档保存成功不等于整体交接成功，不承诺跨文件回滚。
- `studio-source-handoff/1`只传项目身份和至多256项路径/hash（最多64KiB），不传源文本或设备/运行句柄。消费方检查相对路径、重复项、sha256、项目一致性及磁盘hash；准备前后继续使用现有projectRevision及资源hash保护，匹配失败不启动错误版本/发布成功。旧未携带交接的显式磁盘API保持，普通Studio按钮统一采用新交接；不能保留第二套无条件启动分支。
- Compiler仍只读取已保存来源，Host持准备/进程/构建及退休，Runtime/Servers/Platform不接编辑草稿。预览与构建使用同一文件身份校验；现有projectRevision报告证明实际准备来源，文件hash证明确认文档版本。外部修改、过时回执、关闭/换项目、重复操作均有明确拒绝。
- 新建2D/3D继续原模板版本与显式能力组合；记录manifest、runtime选择、目录与绑定的源身份，未知/未选入能力沿原编译拒绝。不自动升级到UI2/新动画合同，不把创建文件当支持能力。

## 实施与验收

先落实DocumentSession等待/代际和共享交接器，再贯通预览/构建消费校验及Studio对话框，清退按钮直发启动/构建分支。保持原保存/自动保存、只读动作及原Player实现。分别验证纯合同并发/失败、真实文件/准备服务、新建2D/3D和实际Electron点击链；普通Player/Studio及退出退休使用来源绑定证据。A1/A2/A3文本保持原计划，证据齐备才更新状态。

覆盖autosave off/delay、已有保存、模型校验、期间继续编辑、保存失败/外部冲突、取消/旧回执；新旧消费者、错误hash/路径/项目/预算与重复提交；真实运行/重启/两种构建取得匹配来源。完整人物、运行轨新语义、完整GUI制作闭环之外的任务不由本项自动通过；目标环境不足单列NOT_RUN。功能与架构检查不提升性能或设备资格。

## 实际落点、调用与清退

| 位置 | 责任、状态与变化 |
| --- | --- |
| `studio/electron/renderer/features/documents/document-session.ts` | 仍独占草稿/保存基线/校验/代际；新增可取消、有界的保存与校验完成屏障。原保存回执和观察规则不变 |
| 同目录`source-handoff.ts`、`use-source-handoff.ts`、`SourceHandoffDialog.tsx` | 单个交接操作；选择、等待、冻结已确认文件身份、拒绝变化及取消。材质格式化仅接受实际保存回执，新草稿不会被归并；项目切换清理等待及对话框状态 |
| `studio/electron/renderer/Workbench.tsx`、`use-native-preview.ts` | 所有普通启动、两种重启、Development/Release入口交给协调器。暂停/继续/单步/停止仍走原控制路径。保存事务提取为同一个persistBuffer供手动/自动/交接复用 |
| `studio/contracts/source-handoff.ts` | 纯DTO及路径/hash/数量/UTF-8字节预算；复用纯`utf8ByteLength`，不依赖DOM或Node宿主全局 |
| `studio/electron/contracts.ts`、`preload.ts`、`main.ts` | 冷请求携带可选交接；Workbench文档写入和保存后读取显式绑定项目，主进程在事务之前拒绝错项目身份 |
| `studio/workspace/source-handoff.ts`、`native-preview-service.ts`、`player-diagnostic-worker.ts`、`studio-game-build-service.ts` | Host在真实准备边界验证文件hash/项目根；继续原projectRevision前后核验、资源hash、构建候选清理和进程退休。Compiler只读已保存来源 |
| `studio/workspace/studio-command-registry.ts` | 原预览独占检查误拦截所有文档写入；现先分类，只有runtime/debug/test会请求运行owner并受该检查约束。普通保存后重启通过；`runtime.start`仍按原`NATIVE_PREVIEW_OWNS_GAME`断言拒绝 |

调用关系：制作编辑器 → DocumentSession → 交接选择/屏障 → 原文件事务及保存回执 → 已确认路径/hash → 预览/构建Host → 原Compiler/准备包 → 原Player。交接只发生于冷启动/重编译/构建边界，不进入逐帧或固定Tick路径；不新增World、Server、Platform状态。

清退的是Workbench直接启动/重启/构建分支，以及把制作文件事务误当作运行实例操作的全局阻拦。原手动保存、autosave/saveAll以及未携带交接的显式磁盘服务API仍有独立用途，保留其原合同。没有新增转发别名或另一套保存、Compiler、Player实现。

## 当前证据与限制

- `unit-4yVIdi/result.json`：21组，含等待中保存、校验失败、保存失败/拒绝、超时、重复提交、旧代回执、保存期间新编辑、格式化回执、错项目/路径/旧hash及预览/构建前拒绝。
- `electron-rwwJ33/electron-result.json`：10项真实Electron操作，autosave off/delay、取消/磁盘版本、保存后运行/重启、原生实例独占、外部冲突、模型待校验时取消/继续编辑/保存运行、Development/Release、错项目写入。真实待校验状态有断言；延迟保存回执与保存期间键入用DocumentSession并发用例单独证明，不冒充GUI采集。
- `ordinary-MUuLdk/result.json`：新建2D/3D各普通Player/Studio服务共4项，另4项未知版本/未选能力拒绝。记录模板、manifest、所选组件、registry/SDK hash、场景/模块/系统/输入绑定；资源目录未选择时记null，不隐式选择新版本。
- `electron-rwwJ33/package-ordinary.json`：两种真实导出包逐文件/ZIP hash核验、普通Player启动/暂停/单步/继续/退出，worker/audio/renderer/window退休确认。完整游戏离线交付仍属N14-07。
- ADR0029纯合同3/3、真实依赖/负例4/4、层级门禁、Studio UI合同通过；纯合同曾因新增TextEncoder依赖失败，已修复实现为纯UTF-8辅助函数，门禁断言未改。Host门禁4/4通过。扩跑Control门禁为2/3：C3制作生命周期夹具在16操作预算处提前拒绝、未进入原取消断言；隔离加载精确恢复的旧registry后同样失败，事务/夹具实现未改，见`control-failure-classification.json`。此原路径失败保留给N14-03复核，不放宽预算或改原断言。全量TS仍为原4项失败；未用测试通过覆盖这些事实。
- 本项新运行证据来自Windows。Linux/macOS本项交接与GUI未重新执行，记NOT_RUN；原三桌面CA01证据只保留原来源范围。Rust/native 2669项输入与基线一致，使用对应冻结普通Player，不宣称重跑Rust全量或取得新三平台资格。N13-02/08/09/11、Web缺口、SDK/设备NOT_RUN、GPU1/ignored225及历史失败、稳定帧率与设备/签名/分发资格继续独立。

下一项为N14-02；运行08→09→10保持独立，08不依赖完整人物02。N14-01完成不表示这些运行语义或整个游戏制作流程已完成。
