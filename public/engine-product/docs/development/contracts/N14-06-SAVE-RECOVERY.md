# N14-06 · 保存、恢复与失败退休

2026-11-16 冻结；用户已授权实施。原 90 项任务、270 条验收原文及既有失败不变。外围扩展暂停，性能与设备验收独立。

## 有界合同与状态归属

| 所有者 | 权威状态与职责 | 不越过的边界 |
| --- | --- | --- |
| DocumentSession／UI | 文档代际、草稿、已保存文本和 baseHash；仅以实际写入回执确认保存；保存期间的新编辑仍为 dirty | 不把运行 Tick、存档或 GPU 状态写回制作源；保留排队校验与保存行为 |
| WorkspaceTransactions | 源文件 before/after、pending 日志、历史游标、事务回执；重开恢复、冲突拒绝、撤销／重做 | 只退休本次临时文件；外部改动及无法恢复的日志保留，不宣称多文件断电原子性 |
| Runtime／World／Servers | 当前世界、玩法／行为实例、动画和 UI 状态及各自求解器；保持原失败会话合同 | 组件回滚不代表求解器或外部 I/O 回滚 |
| Application | 在已提交 Tick 捕获完整存档；离线准备并校验候选世界与资源闭包；成功后才安装 | 不在失败／过期修订／不足预算时发布半成品；不添加跨修订迁移 |
| Storage Server／Platform | Storage 持存档容器、版本、完整性和顺序；Platform 实施文件读写／替换 | 无场景、玩法、资源选择逻辑；原版本、权限、求解器、字节预算不放宽 |
| Host／Build | 选择运行存档根；持子进程与 staging 生命周期；等待 close 后退休本次输出 | 复用 selectedOutput.retire，禁止创建第二输出 owner 或删除其他代际／旧成功产物 |

制作持久化以项目源路径、内容哈希、文档代际和事务历史为身份；游戏持久化以 gameId、源修订、场景及存档版本为身份。两者不可互换。保存游戏不修改制作源，制作撤销也不回滚已经提交的游戏存档。保存中止不等于撤销已提交文件。

恢复范围为已选择、已实现的合同：场景／玩法进度、行为实例、动画、UI、同一修订的模型／材质／纹理／字体闭包。使用原生普通窗口确认重开后重新呈现资源及继续运行；只观察计数或无头 checkpoint 不足以宣称完整画面恢复。性能长尾、磁盘断电、实体设备、全目标发行认证不在本项功能 PASS 内。

## 实施顺序与验收

1. 冻结当前源码、原检查、失败与原 N14-06 三条验收；核查制作事务的失败写入与临时文件退休，补齐真正缺失的错误路径，保留主要失败及清理失败的定位信息。
2. 实际制作界面编辑／保存、撤销／重做、冲突拒绝、关闭重开；沿用 DocumentSession 与唯一事务 owner，不增加另一个保存入口。运行保存与制作历史独立。
3. 同一制作来源通过普通 Player／Studio 保存，退出进程后启动新进程并恢复场景、玩法、动画、UI 和资源画面；验证损坏、源修订冲突、预算不足及失败候选不安装，保留原断言。
4. 沿 C11-A2 合同，在真实纹理 blob 头声明的长度尚未写完时才触发取消；记录观察长度、声明长度、子进程 close、无成功发布、scratch 退休与重试。未命中仍为 NOT_CAPTURED，不用人为延迟、文件存在或任意等待冒充。
5. 运行受影响的原检查和普通路径，按实际证据更新唯一计划和架构文档；清退被替换的旧写入路径。原失败、独立性能／设备、N13 未完成项和 Web 缺口不被本项覆盖。

实施前证据：`artifacts/engine-product/N14/06-save-recovery/`。冻结时状态为IMPLEMENTING；最终状态与有界证据见下节。

实施核查补充：Linux/macOS 文件锁在新源树尚无 `.aigame/local` 时直接 `open(wx)` 失败；锁 owner 负责创建该父目录，现存／未知锁仍拒绝抢占。Windows OS mutex 合同不变。这一修复属于制作首次保存准入，不扩展旧锁自动回收能力。

失败退休补充（修改 native 前冻结）：普通 Linux 组合场景重放在替换屏障期间发送旧输入，原 `NATIVE_INPUT_REPLAY_REJECTED` 拒绝有效，不能改成接受。其后立即失败关闭，RenderOwner 已退休旧 painter 但替换回执仍在队列；join 丢失这份退休证明，触发次生 `NATIVE_UI_PAINT_RETIREMENT_REQUIRED`。RenderOwner 必须保留本 owner 最近已完成的 painter 退休证明供终结 join 使用，新的 painter 关闭失败不可借用旧证明。不得为通过测试伪造 paintClosed、安装失败候选或弱化原 UI 租约断言。普通功能输入须避开已明确拒绝的场景交接区间；原失败输入另作拒绝／退休负例保留。

## 2026-11-16 有界验收结果

N14-06三条原验收已完成，见[机器可读验收](../../../artifacts/engine-product/N14/06-save-recovery/acceptance.json)和[原断言保全](../../../artifacts/engine-product/N14/06-save-recovery/preservation.json)。Windows真实Electron四组制作流程通过；同98份来源的Windows/Linux/macOS普通Player与Studio各四条保存/新进程恢复路径通过，完整角色、模型纹理、项目字体和HUD已显示。三端事务失败/重开检查各三组通过。新增原生退休检查修复前复现失败，修复后两组通过；Linux原180ms输入仍拒绝且终结退休完整。完整Rust重新执行：1873通过、0失败、225原忽略；261原覆盖身份保持。

Linux真实blob取消在2,097,152/16,777,232字节时触发，child close时8,388,608字节仍未完成；包未发布、scratch退休、同98份源使用最终release重试成功。Windows/macOS观察未命中仍保持NOT_CAPTURED；原C11历史记录不改。复用selectedOutput退休，原失败构建清理与同service重试10/10。CPU纹理写入与Host取消实现未变，捕获所用旧release和最终新release重试分别绑定。

R17旧源恢复检查在修改前后均1/2失败：Windows锁定文件的预检先拒绝，未到pending创建；原断言保持。TS4、Workbench lint3、Control2/3、SDK/组合3/4及其余历史失败不被局部PASS覆盖。性能长尾、断电可靠性、设备矩阵、N13/CA/Web和完整非Windows Electron制作仍独立；外围扩展暂停。下一个计划项为N14-07，本轮未开始发行工作。
