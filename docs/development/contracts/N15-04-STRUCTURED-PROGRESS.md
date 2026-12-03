# N15-04 结构化玩法进度交接

状态：DONE；2026-11-16 原三项验收通过，唯一计划修订149。见[最终验收](../../../artifacts/engine-product/N15/04-structured-progress/acceptance.json)。实施前源、原检查与失败见 `artifacts/engine-product/N15/04-structured-progress/before.json`。外围暂停，性能、设备及环境资格独立。

## 版本、数据与边界

源显式选择 `native-game-flow/2`，沿用 mailbox/2、schema 身份与唯一普通 system 所有者。每个根字段声明 `{shape, default, carry_on_restart}`；shape 为带 kind 的 boolean、number、string、record 或 array。string 声明 max_bytes；record 精确声明 fields；array 声明 items 和 max_items。不接受未知成员、缺失成员、null、非有限数、非安全整数、循环、稀疏数组或任意资源／活动句柄。旧 /1 的 kind 标量字段、SDK 默认类型、序列化、签名与失败断言保持；只改版本字符串不会迁移旧源。

新交接载荷明确使用 `native-game-flow-transfer/2`，与源定义版本分开；旧载荷继续使用原 /1 标识。签名包含全部嵌套形状、字符串／数组限制及根字段重开策略，排除默认值。跨场景必须匹配源版本、schema 和签名。continue 携带全部值；restart 只携带选中的完整根字段；new_game 使用目标默认值。精确读档继续校验完整源定义，不混合新默认值，也不做存档迁移。

新合同分别计量：根字段最多256；每层记录1–64字段；schema 总节点最多256、字段 shape 深度最多8；单数组最多256项且受其 max_items 限制；一个状态最多4096个值节点、1024个数组元素；字符串声明最多8192 UTF-8字节；状态中键与字符串文本合计最多32768 UTF-8字节；定义、状态与交接载荷各最多65536 JSON UTF-8字节。键为1–128个 ASCII 字母、数字或下划线，结构化版本拒绝原型保留键。所有限制均为拒绝边界，不能截断或静默丢字段。第一项制作工作负载为64格背包、32项任务及嵌套目标；容量及成本通过实际源观察，不据此宣称性能资格。

## 唯一权威与调用

| 所有者 | 职责与状态 | 禁止事项 |
| --- | --- | --- |
| 项目、共享合同、Compiler | 类型形状、默认值、根字段重开策略及唯一 system；源／交接 DTO 的一致准入 | 不保存活进度，不以发现能力代替资源或目标验收 |
| Runtime | 原 TickState.persistence.game_flow 中唯一已提交树；读取副本、整体写入校验、回滚、签名、候选安装及恢复 | 不新增全局状态、第二 World 或并行交接协调器；未调用时不遍历进度 |
| World | 继续持有对象组件和结构事实；UI 组件仅为进度的展示投影 | 不维护第二份跨场景权威 |
| Application | 原来源／会话／Tick／请求／目标票据及不可变 Transfer；复用现有候选准备和安全点安装 | 不改进度字段、不运行候选 Tick、不复制整个 World |
| Storage、Platform | 既有存档容器与文件 I/O | 不解释背包、任务、schema 或场景规则 |
| Presentation、Interaction、Host | 消费已提交 UI 状态；原替换期间输入失效与会话退休；普通制作、预览、导出接线 | 不持独立进度，也不授予脚本额外权限 |

普通玩法 → getGameState／setGameState → 同一 Runtime 事务 → requestGameFlow → 原 Application 候选链 → 目标默认值和获准字段 → 已提交 UI。保存／恢复沿原 Storage 和 Runtime 检查点。旧 requestScene、标量 /1、单 system 状态、动态行为实例权限及暂停控制域保持。

新版本的 JS 值转换按树结构、节点、文本和 JSON 字节分别校验，不复用将每个节点统一估成32字节的旧标量转换预算；旧转换保持。操作成本与实际访问的进度树有关，只在显式读、写、请求、保存或恢复发生；不新增每 Tick 无条件扫描、VM 或全 World 复制。

## 顺序与验收

1. 冻结合同和基线；接通 Rust、TS、SDK、发现及 Host 交接准入，保留旧版本正反例。
2. 使用普通源制作背包和任务列表，验证跨场景、重开、新游戏、保存退出后恢复及 UI；覆盖未知字段、类型、循环、各项超量、旧代、候选失败和退休。
3. 实际 Studio 完整审阅、编辑保存、构建／预览；同一保存源三桌面普通 Player／Studio NativePreview及无头复验。全部构建结束后刷新完整 Rust 与依赖它的架构证据，避免调试产物被后续构建覆盖。
4. 清退新版本被替换的标量假设与准入分支；不删除旧 /1。同步唯一计划、架构、实现、基线和验证文档；其他任务、原断言和失败保持。

N13／CA／Web 代码缺口、SDK／设备 NOT_RUN、完整非 Windows Electron 制作、旧文件树刷新、400ms 冷读档时序、性能和设备验收继续独立；不由本项推定完成。

## 实施证据与独立限制

N15-04见[结构化进度合同](N15-04-STRUCTURED-PROGRESS.md)与[验收](../../../artifacts/engine-product/N15/04-structured-progress/acceptance.json)。64格背包、32项任务、嵌套目标；continue全部携带、restart按根策略、new_game用目标默认值，精确读档不迁移schema。深度、节点、数组元素、UTF8文本和JSON字节独立限制；新版本不再使用标量转换的32字节/节点估算。25文件实际审阅/取消/事务、Monaco保存/构建按钮、同一88文件源三桌面30条新旧普通路径及48项无头检查通过；Rust 1900通过/0失败/225 ignored。Mac原TMPDIR链接路径导致新旧测试拒绝，任务真实目录复验通过，原失败保留。嵌入式无头磁盘存档仍要求调用方选择保存场景；普通Application从目录自动恢复，单独实测。SDK冻结摘要/操作表、TS4、历史失败及性能/设备资格不由本项转绿。

嵌入式 NativeSessionHost 磁盘存档沿原完整场景身份合同：新进程调用方明确选择保存场景后恢复；不会猜测或跳过source/scene校验。三桌面普通 Player／Studio NativePreview 使用 Application 目录候选链，分别验证从默认入口自动恢复到保存场景。完整非Windows Electron制作仍未由服务测试代替。
