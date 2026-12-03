# P60-03 原生持久存档

状态：IN_PROGRESS；已实现 NativeProjectSession 与 NativeSessionHost/Worker
存档链，不勾选复合验收。

## 物理恢复关闭矩阵（2026-09-28）

新增 `R10-PHYSICS-RESTORE-CLOSE-v1.json` 和实际磁盘/求解器检查。复用
具名普通 2D/3D 项目夹具的场景及清单，在隔离副本中换成记录 Tick 的脚本；
生成输入均记录哈希。每维度观察开/关各三轮，共 12 组：保存 Tick 0，
推进至 1，加载时延迟实际 restore_physics 成功回执，先关闭再释放回执。
全部拒绝 `NATIVE_LIFECYCLE_CLOSED`，本地 Tick 保持 1，原存档不变，
投影清空且 PID 退出。另两组无关闭对照恢复至 0 后续跑一 Tick，完整
物理存档与不中断执行精确相同。

最终证据 `artifacts/r10-physics-restore-close-v1/run-ZAcMVk/result.json`，
矩阵、当前输入哈希独立复核；定向 strict TypeScript、lint 通过。沿用前轮
生产修复，无额外运行时改动。仅证明已列出的回执交付竞态；不代表整个
应用重启、全部异步阶段、Player 窗口或 100 轮生命周期验收。

## 关闭与恢复回执竞态（2026-09-28）

继场景切换修复后，真实原生恢复路径也复现关闭期间发布旧结果：捕获
Tick 0，推进至 Tick 1，延迟成功 restore 回执并先发起 close，旧逻辑仍
返回成功并把宿主 Tick 改回 0。六组（观察开/关，各三轮）基线见
`artifacts/r10-native-restore-close-v1/run-771UsU/probe.json`，拒绝断言退出 1。

恢复共用的身份/投影发布边界现检查 closed，关闭胜出时返回
`NATIVE_LIFECYCLE_CLOSED`，不改变本地 Tick，close 继续释放投影并结束
进程。原生端已执行的恢复不承诺撤销；此约束针对已关闭宿主的成功发布。
冻结 `R10-NATIVE-RESTORE-CLOSE-v1.json`；最终六组证据
`artifacts/r10-native-restore-close-v1/run-oFdwlr/result.json` 通过。
场景关闭三轮 `run-Wv0zok`、普通磁盘存档 `run-plkpbc` 分别位于
`artifacts/r10-native-scene-close-v1`、`artifacts/r10-native-persistent-save-v1`，
均通过。定向 strict TypeScript 和 lint 通过。尚未单独验证物理恢复的
投影回执竞态、整个应用重启或全生命周期资格，不计复合项完成。

## 关闭与场景替换回执竞态（2026-09-28）

实际宿主发现：原生 replace_scene 已成功，但回执延迟交付时先调用 close，
旧逻辑仍发布新场景元数据并返回 switched。三轮失败基线见
`artifacts/r10-native-scene-close-v1/run-jpRVjv/probe.json`，新拒绝断言退出 1。

`NativeProjectSession` 现于替换回执处理入口和异步投影之后、状态发布之前
检查 closed；关闭胜出时拒绝 `NATIVE_LIFECYCLE_CLOSED`，不更新本地场景。
这不撤销已发生的原生切换；close 负责结束该进程，禁止把其成功回执发布
到已经关闭的宿主。原有正常切换和校验失败语义不变。

冻结 `R10-NATIVE-SCENE-CLOSE-v1.json`；最终证据
`artifacts/r10-native-scene-close-v1/run-ssJsqn/result.json` 三轮通过，记录
真实 PID、关闭错误、场景不变、观察释放及进程退出，包含夹具和源码哈希。
这是人为延迟真实回执的确定性竞态检查，不是物理投影阶段的独立竞态矩阵
或 OS 延迟资格。普通场景派发回归
`artifacts/r10-native-sdk-scene-dispatch-v1/run-IChMzA/result.json` 通过。
定向 strict TypeScript（allowJs、ESNext 库）通过；首次独立命令遗漏项目
的 JS/标准库选项而报错，修正检查配置后通过，未修改无关源文件。
完整请求终态矩阵、Player 窗口及生命周期资格仍未完成。

`savePersistent(store, slot)` / `loadPersistent(store, slot)` 与 advance、restore
共用会话有界顺序队列。存储由可信宿主传入，游戏不能选择路径。复用
PlayerSaveStore 的版本化哈希封装、临时文件写入/fsync/rename 和 4MiB 槽位
限制；超限失败，不截断状态。没有每 Tick 自动 checkpoint 或存档。

存档内容 `native-persistent-save/1` 包含项目依赖修订、启动 Scene 路径和
checkpoint JSON。依赖修订使用现有原生加载器对实际输入文件及注册表的
哈希；保存前后核对它仍等于会话打开时的修订，加载前核对存档与会话。
当前只允许完全相同的源依赖，不提供跨修订迁移。Rust 继续校验 checkpoint
执行修订及状态合法性，成功后才安装新世界。资源依赖属于该加载器修订链，
但资源丰富场景的持久化验收仍待新增夹具。

checkpoint JSON 与恢复请求显式保留 `-0`。特殊数字编码仅用于显式恢复；
普通 Tick/Open 继续使用默认编码，不增加一次 encode/parse 往返或新建世界
副本。该行为已在真实原生进程的直接恢复和持久恢复中验证。存档中的负零
不等于已经证明所有 QuickJS 运算或 SDK 转换都会保留负零。

成功返回 `native-save-receipt/1` 的 saved/loaded/missing、slot、tick 及适用
哈希；失败以现有 ProjectError 拒绝 Promise。它还不是游戏 SDK 的请求 ID、
逐请求终结事件或跨场景异步回执协议。

## 当前证据

冻结预期 `R10-NATIVE-PERSISTENT-SAVE-v1.json`；执行
`npm run check:r10:persistent-save`。当前结果：
`artifacts/r10-native-persistent-save-v1/run-J4fSjF/result.json`。

| 字段/行为 | 验证 |
| --- | --- |
| 两系统状态、随机状态 | 恢复后两系统键存在；随后 Tick 回执及完整 checkpoint 与原进程相同 |
| 输入、待处理事件 | 保存 Tick3 的 held input=2、一个待处理事件；继续两 Tick 不重新注入输入仍一致 |
| 对象、组件、Tick | 完整 checkpoint 比较；save 排在 advance3 和 advance2 之间，回执 Tick3 |
| 负零 | 注入合法组件 checkpoint 的 -0，直接恢复及持久恢复精确相同 |
| 进程独立 | 两个真实原生进程 PID 不同，第二进程使用新 Store 实例读取磁盘槽位 |
| 原档与世界不变 | 截断、错误校验和、未知版本、Scene/依赖不符、非法 JSON、执行修订冲突及源修改时逐次检查 |

当前是新原生进程恢复，同一 Node 宿主管理两个进程；尚未验证整个应用重启。
九项拒绝案例通过，证据记录生成夹具及实现文件哈希。

定向回归通过：
- 原子存储边界：`artifacts/player-save-store-d5mqpe`。
- 恢复所有权和排队修改隔离：`artifacts/r10-native-restore-ownership-v2/run-rSiikh`。
- 常驻 Host：`artifacts/r10-native-session-host-v1/run-YvqDep`。
- 预编码 Open：`artifacts/r10-native-prepared-open-v1/run-oGGoN3`。
- 独立 Host/Worker bundle：`artifacts/r10-native-host-bundle-v1/run-U7F3nO`。

严格类型与 lint 通过。开发中曾将恢复临时接入预编码请求计数，触发 Open
缓存断言；最终改用直接请求的显式数字编码选项，保持原缓存与计数语义。
未重跑或宣称通过 P59-02 私有内存门禁。

## Worker 通道与独立宿主恢复

NativeSessionHost.open 的可信宿主选项 `persistence: { root, gameId }`
在打开时确定存储位置；savePersistent/loadPersistent 只接受槽位 ID。
Worker 内创建 PlayerSaveStore，执行原生会话的同一有界队列，父线程只收到
小型结果回执及既有增量呈现，不搬运完整 checkpoint 来执行磁盘写入。
此选项不属于项目清单、MCP 参数或游戏 SDK。目录与 gameId 同时进入 Worker
池键，复用时重新创建 Store；无配置返回 NATIVE_SAVE_NOT_CONFIGURED。
宿主仍负责为不同游戏选择适当的存档根目录，不把游戏 ID 当作路径授权。

冻结预期 `R10-NATIVE-WORKER-SAVE-v1.json`；命令
`npm run check:r10:worker-save`。当前源码证据：
`artifacts/r10-native-worker-save-v1/run-xD7stD/result.json`。
使用实际 JS Host/Worker bundle 重跑同一检查也通过，证据为
`artifacts/r10-native-worker-save-v1/run-00pPCm/result.json`，记录所用两个
bundle 的哈希，构建位于 `artifacts/r10-native-host-bundle-v1/run-J6GflV`。

检查包含排队 advance3 → save → advance2、关闭并复用 Worker 后从磁盘恢复、
再推进两 Tick 的完整 checkpoint/呈现对照；非法槽位、不同根目录、错误
gameId 和未配置存储均按合同返回。另启动独立 Node 宿主进程，仅传项目和
存档路径，从磁盘读取后恢复到相同 Tick5 checkpoint；记录 Node 与原生 PID，
不传内存快照。这证明独立宿主进程读取，不等于整个 Studio 应用重启验收。

慢 Tick 后排队的 save，在关闭时与 Tick 请求一同拒绝；关闭完成后原槽位
字节相同，Worker/原生进程/待请求计数为0，原生 PID 已退出。这里只证明
尚未提交的排队保存取消，不能承诺撤回已完成的原子 rename；提交与关闭竞态
的最终状态查询仍需游戏请求 ID/回执协议处理，不能据此宣布场景切换完成。

常驻 Host 回归 `artifacts/r10-native-session-host-v1/run-6ETQne`、严格类型
和 lint 通过。全套性能与发布资格未运行。

## Rust Player 内部持久化

`NativePlayer::save_persistent/load_persistent` 复用 Rust `player_save` 的
4MiB 原子槽位，保存原生完整 checkpoint。`NativeProgram::restore` 统一校验
编译程序标记、输入声明、对象/空间模型及执行修订。Player 使用 checkpoint
组件重建缓存，恢复运行时新增对象的元数据与派生变换/呈现，候选 VM 和
呈现均建立成功后才替换当前 Player；失败不替换旧世界。

Player 无请求队列时使用 `native-player-save/1`，启用队列时使用下述 `/2`，绑定编译程序、原始 Scene 和
资源描述目录的 JSON 哈希及 Scene ID。它与 Studio 宿主的
`native-persistent-save/1` 不互通，未实现迁移，不把两者默认为同一格式。
资源描述中的内容哈希参与绑定，但加载时重新核验实际资源文件字节仍未接入。
完整源哈希在打开/恢复时计算，不进入 Tick；未据此声称性能资格通过。

冻结预期 `R10-NATIVE-PLAYER-SAVE-v1.json`；执行
`npm run check:r10:player-save`。当前证据：
`artifacts/r10-native-player-save-v1/run-s3h6jdy1/result.json`，保存实际 Cargo
输出及测试二进制 SHA256。3 项新增检查和 10 项既有原生 Player 回归通过，
无失败、无忽略；新增范围包括：

- 两系统状态、随机状态、待处理事件、held input 和运行时生成对象恢复，
  随后三 Tick 的完整 checkpoint 与呈现 payload 对照相同。
- 槽位缺失、gameId 不符、Scene/资源目录修订变化、截断以及执行修订非法
  时，当前世界、会话呈现和适用槽位字节不变。
- 编译程序标记、输入、对象模型、空间模型错配分别拒绝。

这里运行的是链接真实 Player 实现的 Rust 测试二进制，未执行独立 Player
跨进程恢复或窗口交互。方法已接入下述 Player Worker 宿主通道，窗口菜单
尚未调用；SDK 请求的 Worker 派发见下文，不标为普通项目已可用。

## Rust Player Worker 持久化通道

Worker 的有界通道一次接受一个 Tick 或存档请求；存储根目录和 gameId
由窗口宿主打开 Worker 时传入，请求只带请求 ID、槽位及保存/加载操作。
存档回执使用独立类型和轮询入口，不能被当成 Tick 提交；成功加载发布
新会话快照及恢复后的 Tick，保存和失败加载不产生呈现快照。
坏档、缺少存储配置等失败返回关联请求 ID 的回执，原世界可继续运行。

恢复替换 VM 后同步更新取消目标；关闭若先发生，取消标记也传递到新 VM。
取消句柄替换使用短临界区，不在锁内执行脚本或磁盘操作。尚未测量该同步
成本，不据此声明性能资格。已提交保存与关闭竞态的持久结果查询及幂等
协议仍未实现，不能承诺关闭撤回已经写入的槽位。

冻结预期 `R10-NATIVE-PLAYER-WORKER-SAVE-v1.json`；命令
`npm run check:r10:player-worker-save`。6 项检查通过（含下文 2 项 SDK 派发检查），证据为
`artifacts/r10-native-player-worker-save-v1/run-i24b3eqd/result.json`，包含
保存/恢复后的连续推进、回执分离、有界忙拒绝、坏档后继续 Tick，以及
新 VM 慢脚本取消和先取消后替换句柄。新增跨进程检查由相同 Rust 测试
二进制启动独立 writer/reader：writer 保存 Tick3 并记录继续到 Tick6 的
结果，退出后才启动 reader。reader 仅接收存储路径，从盘中恢复并推进
至 Tick6；完整 checkpoint 及三个继续 Tick 的呈现与 writer 一致。
断言覆盖两系统状态、随机状态、待处理事件、held input 和运行时生成对象。
两子进程 PID、退出日志、原子槽位及文件哈希保留在同次证据的
`cross-process/` 下。未运行窗口操作或独立交付 Player 包；不能据该检查
宣称无开发环境交付验收。

同修订原生 Player 回归共 13 项通过，包含原有取消、唤醒及 Tick 顺序检查：
`artifacts/r10-native-player-save-v1/run-s3h6jdy1/result.json`。
以上历史证据产生时窗口仅提供存储配置；目前自动派发、时钟及输入队列
处理已接入，分别见下面的控制器检查与真实窗口旅程。

## Player Worker 的游戏请求派发

成功 Tick 的 CommittedFrame 携带已提交的 `persistence_requests` 和外部
结果输入轨迹；只有存在这些活动时才附带 session 字符串，普通 Tick 不为
存档额外分配会话字符串。可信宿主调用 `submit_sdk_persistence(session,id)`，
Worker 从当前请求记录取得槽位和操作，不接受游戏传入根目录或任意存储数据。
脚本失败的 Tick 不发布新请求，也不执行磁盘写入。

保存、缺失和失败结果排入下一成功 Tick 的显式输入，脚本可消费自己的结果。
成功加载构建并替换世界，清除旧世界结果输入并更新取消句柄；加载终结回执
交给宿主，已结束的调用世界不再运行。其余尚未执行请求收到
NATIVE_SAVE_SCENE_REPLACED 取消回执。坏档或未配置存储保留原世界，失败结果
在下一 Tick 可见。最近 16 条 `(session,id)` 回执在 Worker 所有者内缓存；
重试返回原结果，重复 loaded 回执不再换世界或发布恢复快照。缓存不持久化，
未知旧 session 拒绝；这不是跨崩溃的提交结果查询或持久幂等日志。

`native-player-save/2` 使用 dataVersion 2，保持四字段包络。显式保存时将
已知结果及该保存自身的成功结果投影到待写 checkpoint，当前世界仅在下一
Tick 消费实际 I/O 结果；写入失败不改变现有槽位。读档时把文件中其余 pending
记录变为 NATIVE_SAVE_RESTORE_CANCELLED，不重新派发旧请求。这个规则只适用
游戏持久存档 `/2`；原始 checkpoint 恢复仍保留 pending 状态，不能混用两种
恢复流程。`/1` 不允许携带请求队列，`/2` 必须携带；尚无 Studio 格式互通。

冻结预期 `R10-NATIVE-PLAYER-SDK-SAVE-v1.json`。上述 Worker 证据的
`sdk-dispatch/` 保留槽位、回执、检查点和子进程日志：保存→下一 Tick 消费→
加载→取消旧写入→继续执行通过，重试保存/加载未再次写盘或回退 Tick。
独立 Rust reader 仅接收存储目录，读取 SDK 生成的 `/2` 槽位后达到相同完整
checkpoint，未创建已取消槽位。未配置存储、坏档和失败脚本均有定向检查。
该次证据仅覆盖 Worker；后续窗口接线与证据见下节，尚未达到完整游戏 SDK 验收。

## Player 窗口控制器自动派发

窗口收到已提交的请求帧后，在下一 Tick 前交给持有世界的 Worker 顺序
执行存档 I/O；暂停期间仍派发请求，存档回执不推进 Tick。加载成功替换
呈现与会话、重置墙钟调度前沿并保留暂停，旧世界排队输入写入取消审计，
按当前物理输入状态重新生成映射的标量动作输入。磁盘操作不计为在途 Tick。
关闭请求先确认取消，再异步排空 Worker 回执；已提交的保存仍报告 saved，
未派发请求报告取消。这里没有承诺磁盘操作可中断或关闭耗时有界。

冻结预期 `R10-NATIVE-PLAYER-WINDOW-SAVE-v1.json`，命令
`python -X utf8 scripts/check-r10-native-player-save.py --window`，证据
`artifacts/r10-native-player-window-save-v1/run-azgtesi_/result.json`：3 项通过。
检查直接驱动生产 PlayerApp 控制器，使用真实 Worker、QuickJS 和磁盘，
验证恢复后呈现使用新输入、输入接受/应用/取消守恒，以及关闭回执排空。
没有创建 Winit/GPU 窗口或发送 OS 输入，不构成真实窗口验收。
接入控制器时的 Worker 6 项及 Player 13 项回归分别见
`artifacts/r10-native-player-worker-save-v1/run-txo5nf17/result.json`、
`artifacts/r10-native-player-save-v1/run-d4_jbbs5/result.json`；
`cargo test -p ai-game-player --bin ai-game-player native_schedule:: --offline -- --nocapture`
另有 2 项调度检查通过，包括恢复后清除旧债务/单步意图并保留暂停。

## 真实 Player 窗口保存与新进程恢复

冻结预期为 `R10-NATIVE-PLAYER-PERSISTENCE-WINDOW-v1.json`；命令
`python -X utf8 scripts/check-r10-player-persistence-window.py`，证据
`artifacts/r10-player-persistence-window-v1/run-8zybb0lf/result.json` 为 PASS。
使用当前源码构建的开发版 Player 和显式声明 persistence 的中立编译包，
在隔离目录、仅含 System32 的 PATH 下先后启动两个真实 Winit/wgpu 进程。
首进程收到 missing/saved 并写入 Tick 2 存档；第二进程只收到 loaded，
从磁盘恢复并消费存档内 saved 结果。两进程均继续至 Tick 6、呈现 3 帧、
捕获 GPU 画面，最终语义呈现一致，角色 x=5，槽位字节未被第二次启动修改。
进程、会话身份不同；源码/包/二进制/截图哈希、回执及存档保留在证据目录。
已查看 reader 截图，两个中立矩形正常显示；没有据此宣称图像质量资格。

此测试尚未通过普通项目清单或正式构建服务启用存档能力，也未发送 OS
键鼠输入；完整状态矩阵由前述 Worker 测试覆盖，该窗口旅程只检查自身
声明的脚本状态及呈现，不替代场景/资源丰富夹具或干净环境交付验收。
首轮 runner 因 Windows 环境变量键的大小写读取失败，未启动窗口；修正后
重跑通过，失败记录 `run-1j9jhtjs` 保留。未放宽任何预期。

## 原生请求事务底层

### 项目清单传递

`scripts/native-runtime.json` 可显式声明
`"persistence":"native-persistence-mailbox/1"`；该可选能力自身版本化，
不改变 `/2`～`/7` 原有默认含义。字段缺失保持未启用，null、未知版本及
非字符串值拒绝。加载器将选择传递至 open、restore 和 Player 编译包；
移除声明后不能恢复包含邮箱的检查点，也不会部分替换当前世界。

预期为 `R10-NATIVE-PERSISTENCE-PROJECT-v1.json`，命令
`node scripts/check-r10-native-persistence-project.ts`。结果
`artifacts/r10-native-persistence-project-v1/run-RZx0w4/result.json` 为 PASS：
清单负例、实际原生进程 checkpoint 恢复/拒绝、从项目 TS 源码准备的
Player payload 在两个真实窗口中保存/加载并继续至同一语义呈现通过。
修改文件定向 lint、既有 `check-r10-native-project.ts` 回归通过。
该测试调用正式包准备函数，不是完整发布服务或干净环境交付验收。
类型声明和能力发现已补齐，见下文；后续默认控制器接线已完成，
其独立证据见文末，不能用本段源清单测试代替实际磁盘旅程。

新原生模板提供可选 requestSave/requestLoad/takePersistenceResult 及判别式
结果类型。发现接口为每项附带 requiredCapability、O(Q) 成本、可见性和
宿主限制；未声明为 requires-manifest-upgrade，有效声明为 available，
错误声明为 invalid-configuration。没有修改默认项目的能力选择。
`node scripts/check-r10-native-sdk-description.ts` 的证据
`artifacts/r10-native-sdk-description-v1/run-sHMXDI/result.json` 为 PASS，
包含安装后的 TS 正反例、发现/MCP 一致性、独立打包及声明选择。
共享组件发现回归 `artifacts/r10-runtime-capability-discovery-v1/run-bIlLW5/result.json`
及六种模板初始化 `artifacts/p38-project-knowledge-7zsV2u/evidence.json` 通过。
这些证据不替代实际 Studio 磁盘旅程或真实 AI 会话评估。

新增 `native-persistence-mailbox/1`，由 Rust 可信宿主在首 Tick 前显式
启用。requestSave/requestLoad 只提交槽位请求，不在脚本内执行磁盘 I/O；
请求 ID 单调生成，待处理和未消费结果合计有界 16 条。请求、结果输入和
结果消费随整个 Tick 提交/回滚，已消费结果不能重复取出，其他系统不能
消费；未改变队列的 Tick 不复制或输出队列快照。

宿主结果作为下一 Tick 的显式输入，先验证整个批次，再与脚本一同提交；
`persistence_inputs` 保留原始结果用于轨迹记录。未完成和未消费的完成记录
都能随 checkpoint 恢复，重放相同输入产生相同 Tick 回执和 checkpoint。
这仅证明确定性队列语义，不证明磁盘副作用的幂等执行。

冻结预期为 `R10-NATIVE-PERSISTENCE-MAILBOX-v1.json`，命令
`npm run check:r10:persistence-mailbox`；证据
`artifacts/r10-native-persistence-mailbox-v1/run-vu_5whoe/result.json`。
5 项新增队列检查及编译程序声明/恢复模型检查通过；脚本宿主库共 132 项通过，另有 6 项原有依赖外部
动画夹具的测试忽略，未计为通过。进程适配器 5 项检查通过，包含
未声明恢复注入拒绝、显式声明、结果批次预校验、只注入首 Tick、相同请求
重试、冲突重试及恢复后旧会话拒绝。新会话重放相同结果达到相同完整
checkpoint；该检查运行 Rust 适配器测试二进制，并非独立磁盘派发旅程。
全部原始输出和两个测试二进制哈希已保留。
启用队列与其版本也参与执行修订哈希；去掉队列而保留旧身份的恢复被拒绝，
未启用世界保持原修订规则。无效请求被脚本捕获时也不复制或输出未改队列。

编译程序、项目源清单与进程 open/restore 支持显式版本化 persistence
声明，并核对恢复状态；类型、发现及 Studio 默认控制器派发已接入，未声明不自动启用。
Player/进程适配器拒绝未声明或缺失队列的 checkpoint，防止恢复隐式改变
能力。进程 advance 结果数组只注入首 Tick，并参与重试一致性和 session/
修订检查；旧会话结果拒绝，相同最近请求返回原回执。Player 显式 I/O 派发见
上文；下一步需要真实输入/场景窗口旅程、持久记录结果输入，以及跨崩溃的
已落盘结果查询，不能直接
重派 checkpoint 中的 pending 请求。详细成本及接口见原生 SDK 合同。
Player 13 项及 Worker 6 项（含 SDK 派发及跨进程保存/恢复）的回归证据见上文；
后续真实窗口证据单独记录，不构成性能资格或完整游戏 SDK 旅程。

## Studio 结果输入通道

NativeProjectSession、NativeSessionHost 与实际 Worker 现支持可信宿主传入
`{session, inputs}`，将存档结果显式送入批次首个 Tick。最多 16 个唯一的
生成请求 ID，结果严格区分 saved/loaded/missing/failed；字段、整数范围
和错误码在宿主校验，原生世界继续校验请求存在性和操作匹配。结果参数在
排队前独立复制，并在队列实际执行时核对 session，恢复不能把旧结果映射
到新世界同名请求。无结果时沿用原请求形状，没有新增全世界采集。

冻结预期 `R10-NATIVE-PERSISTENCE-INPUT-v1.json`；命令
`node scripts/check-r10-native-persistence-input.ts`；证据
`artifacts/r10-native-persistence-input-v1/run-1m5TWd/result.json` 为 PASS。
覆盖真实原生进程和 Worker、9 类非法输入、仅首 Tick 注入、参数后改隔离、
重复/未知结果拒绝、恢复后旧 session 拒绝，以及新 session 的完整检查点
重放一致性；Worker summary 路径也验证通过。原持久化 Worker 回归见
`artifacts/r10-native-worker-save-v1/run-tAEoEo/result.json`。

修改文件 lint 及包含依赖的定向 TypeScript 检查通过。全仓 `tsc --noEmit`
未通过：输出包含旧示例使用 get/set 等接口与 NativeContext 的类型冲突，
及两个模型测试夹具缺少 sourceReads；不能把定向通过描述成全仓通过。
这仍是显式宿主结果通道，不是自动磁盘派发。

### 显式批次提交边界

原生 advance 增加可选 `persistence_boundary: "yield/1"`，要求世界已启用
持久化邮箱；未选择时保持原完整批次行为，不新增回执字段。选择后，提交
Tick 产生待处理请求即返回 `persistence_yield`（native-persistence-yield/1），
包含有界 pending 列表与 remaining_frames。结果不足时允许零 Tick 回执，
世界和结果输入均不提交；调用方保留全部未执行帧与尚未提交的结果。
结果齐全才续推；结果仍只进入首个 Tick。失败 Tick 的请求随事务回滚，
不发布外部工作。重试缓存包含边界选项，不能更改同序号请求的策略。

Studio 会话、Worker 和 summary 路径支持显式选择并验证回执版本、请求
结构、数量、重复 ID、剩余帧数及失败互斥；未选择边界却收到 yield 会拒绝。
冻结预期为 `R10-NATIVE-PERSISTENCE-BOUNDARY-v1.json`。
Rust 门禁 `python -X utf8 scripts/check-r10-native-persistence-mailbox.py`
证据 `artifacts/r10-native-persistence-mailbox-v1/run-jd4jpq1f/result.json`
通过 139 项（包含 2 项新增边界检查），原有 6 项外部动画夹具忽略未计入。
真实进程/Worker 门禁 `node scripts/check-r10-native-persistence-input.ts`
证据 `artifacts/r10-native-persistence-input-v1/run-4KBFAK/result.json` 通过，
覆盖三帧在首 Tick 返回剩余两帧、零 Tick 等待、恢复身份及完整状态续推；
定向类型、lint、原生项目回归通过。

这是宿主可选的调度边界；Studio 默认控制器对声明邮箱的世界已选择
自动派发/续推。同队列自动入口及控制器替换消费分别见下面两节。

## Studio 显式自动派发入口

`NativeSessionHost.advancePersistent(frames)` 在拥有会话的 Worker 内调用
NativeProjectSession 的同名操作。一次队列操作持有最多 8 帧输入，经
yield/1 边界顺序派发可信存储，再注入结果续推；常规 Tick 不做 checkpoint，
只有保存请求才执行冷路径全状态导出。回执 native-persistent-advance/1
区分 advanced/replaced/failed，含初末身份、提交帧数、分段摘要、结果输入、
终结回执、失败剩余帧和替换取消帧。加载成功不会把旧输入继续应用到新世界，
已排队的旧 session 自动调用也返回取消帧且不推进新世界。

SDK 保存采用 `native-persistent-save/2`，将已知结果及本次 saved 结果写入
独立存档检查点；实时世界仍在下一 Tick 注入。加载 `/2` 将文件中未完成
请求标记 NATIVE_SAVE_RESTORE_CANCELLED，不重发旧写入。原手动 `/1`
保持原合同，两类入口不隐式混用格式，亦未实现 Player 格式互通。
若存在待注入的已知磁盘结果，原始 advance 拒绝混用，要求继续自动入口。
原始 checkpoint/restore 仍是低层精确状态协议，不是重放磁盘副作用的授权。

冻结预期 `R10-NATIVE-STUDIO-SDK-SAVE-v1.json`；命令
`node scripts/check-r10-native-studio-sdk-save.ts`；证据
`artifacts/r10-native-studio-sdk-save-v1/run-xnREN9/result.json` 为 PASS。
真实 Worker/磁盘/两个独立原生进程验证了 6 帧跨 missing/saved 边界续推、
保存后新进程加载至相同完整 checkpoint 与呈现、已排队输入取消、不重复写盘、
恢复 pending 取消、坏档、未配置存储和失败脚本无 I/O。存档原字节及前后
checkpoint 保留在证据目录。定向类型及 lint 通过；结果输入、手动会话/Worker
回归分别见 `run-ZYGbqO`、`run-dVhMvk`、`run-vdouyS` 对应测试目录。

该段证据仅为宿主 API，后续默认控制器接线见下节，不构成 Studio UI/AI
全流程验收。跨崩溃幂等及提交/关闭结果查询仍待完成。

## Studio 默认控制器接线

NativeStudioRuntime 按打开会话返回的 persistenceEnabled 选择自动入口，
不在每 Tick 重新加载清单。宿主采用项目 gameId 与固定
`.aigame/local/player-saves` 目录。加载后递增 generation、更新会话身份、
清除旧世界未来输入；已接受的即时 keyboard/pointer/gamepad 标量状态
与有绑定但当前未按下的动作，在恢复 Tick 生成同步输入。未来 automation/
replay 帧不带入新世界，取消及同步明细可由 runtime.read_trace 获取。
暂停状态保持，包括加载进行中收到的暂停。未声明邮箱仍使用原推进路径。

预期为 `R10-NATIVE-STUDIO-SAVE-CONTROL-v1.json`；命令
`node scripts/check-r10-native-studio-save-control.ts`；证据
`artifacts/r10-native-studio-save-control-v1/run-pmism6/result.json` 为 PASS。
测试经正式 StudioCommandRegistry 调用实际 Worker、原生进程和磁盘，
验证保存、同会话加载、旧 session/generation 拒绝、未来输入取消、加载中
按键值/释放值同步和暂停竞态。输入由测试调用源标签模拟，没有真实 OS
键盘或 Electron 画面证据，不冒充端到端交互验收。

非存档启动/步进/计时/取消及 MCP 路由回归见
`artifacts/r10-native-studio-control-ORS2xp/result.json`；显式自动入口回归见
`artifacts/r10-native-studio-sdk-save-v1/run-bYJR40/result.json`。
发现/MCP/类型检查见 `artifacts/r10-native-sdk-description-v1/run-Ox7jlS/result.json`，
六种模板初始化见 `artifacts/p38-project-knowledge-Q70vMv/evidence.json`。
修改文件 lint 与包含依赖的定向 TypeScript 检查通过；没有声称全仓检查通过。

## 保存替换的文件操作故障

冻结预期 `R10-SAVE-IO-FAULTS-v1.json`，命令
`npm run check:r10:save-io-faults`。每个用例在独立 Node 进程和存档目录中
调用实际 PlayerSaveStore，在部分写入、flush、close、rename 以及组合
清理失败处注入 EIO，另有正常替换对照。测试恢复注入函数并释放测试句柄。

失败基线 `artifacts/r10-save-io-faults-v1/run-o2G2fH/result.json` 显示
close、rename+unlink、write+close 三种情况的清理错误会覆盖
SAVE_WRITE_FAILED。修复将清理操作分别捕获，保留主错误和稳定错误码，
将额外失败写入 cleanupFailures；正常提交不再执行可能误报失败的 finally
清理。没有改变存档格式或用删除旧槽位替代原子重命名。

修复后 `artifacts/r10-save-io-faults-v1/run-XluONr/result.json` 七例通过，
源码哈希前后一致；所有失败保留旧文件原字节，新 Store 读取旧数据成功，
组合错误包含原始原因及相应清理失败，正常替换读取新值。
unlink 被拒绝时保留临时文件并报告，不宣称清理成功。定向严格 TypeScript
和 lint 通过。实际两个原生进程的保存恢复回归
`artifacts/r10-native-persistent-save-v1/run-uLLZbp/result.json` 通过。

这些证据覆盖宿主文件调用抛错，不覆盖断电、强制进程终止、目录元数据
持久性或 Rust Player 的存储实现；不计为 P60-03 全项验收。

## 宿主场景切换事务

`NativeSceneSession` 提供可信宿主层的 `native-scene-catalog/1`：稳定场景 ID
映射到项目内原生清单。目录最多 256 场景，路径沿用工作区边界检查，加载器
继续验证规范路径和内容。目录复制为宿主持有映射；尚未开放给游戏 SDK 或
MCP，不能据此宣称 Studio/Player 已有场景切换体验。

切换返回 `native-scene-transition/1`，包含 switched/failed/cancelled、目标、
原代次和最终代次。目标完全打开才替换当前世界并关闭旧进程；无效目标不改
旧世界。宿主队列最多 64 个操作，每个操作绑定提交时的场景代次；排在切换
后的旧输入、保存及重复切换被明确取消。加载存档同样更新代次。关闭会取消
正在打开的目标及排队切换。普通 Tick 不进行场景文件扫描或完整世界观察。
这是冷路径的双会话切换，瞬时内存和资源丰富场景性能尚未验收。

`NativeProjectSession.open` 新增可信组合参数 manifestPath，并在保存修订
验证和恢复时始终使用该清单，默认路径兼容现有调用。此处没有改变游戏的
清单版本、执行身份规则或存档格式；跨场景读档仍受原有场景/修订校验约束。

冻结预期 `R10-NATIVE-SCENE-TRANSITION-v1.json`；命令
`npm run check:r10:scene-transition`。实际原生进程证据
`artifacts/r10-native-scene-transition-v1/run-eMV8Wn/result.json` 通过：
失败前后完整检查点不变、成功从 Tick 0 开始、旧 PID 退出、旧输入与磁盘保存
请求取消、独立清单保存恢复一致、打开期间关闭、队列过载及越界路径拒绝。
代码/二进制前后哈希一致，定向 TypeScript 与 lint 通过；默认会话的原生
保存恢复回归 `artifacts/r10-native-persistent-save-v1/run-S9Esw5/result.json`
通过。这是直接进程版本的历史证据；当前 Worker 接线见下节，不计为
P60-03 全部通过。

### Worker 隔离及场景画面投影

当前场景控制器改用 `NativeSessionHost`，复用现有进程所有权、Worker
取消/释放和增量画面桥。清单路径纳入 Worker 池的配置键，传入原生会话，
不会将另一个场景的旧 Worker 配置当作目标配置。场景准备、脚本编译、
原生请求处理和磁盘 I/O 均在 Worker 内执行；宿主只排队控制操作。
存储配置由可信组合层一次指定，save/load 仅接收槽位 ID。可选 render
返回当前场景代次的画面快照，未启用时不建立完整观察投影。

冻结预期 `R10-NATIVE-SCENE-TRANSITION-v2.json`；同一检查命令的当前证据
为 `artifacts/r10-native-scene-transition-v2/run-kXH1hd/result.json`。
真实 Worker/原生进程/磁盘验证了失败保留完整检查点及画面、切换后的目标
场景与角色坐标、不同 session 和 generation、旧进程退出、旧输入及保存
取消、跨 Worker 存档恢复、再次切回两场景的全状态和画面一致、关闭与过载。
测试结束清空隔离进程的 Worker 池，idle/retiring 均为 0；前后显式源码、
测试项目文件及二进制哈希一致。定向 TypeScript/lint 通过。
默认 Worker 保存恢复回归见
`artifacts/r10-native-worker-save-v1/run-h4eVT2/result.json`。

此处是后台宿主与画面数据证据，没有真实窗口绘制、OS 输入延迟或发布性能
资格。Studio/MCP 命令后续接线见下节；游戏 SDK 场景请求、Player 操作入口
和旧场景异步资源任务取消仍待接线，不据此宣称场景全流程完成。

### Studio 共享命令与真实 MCP

新增 `runtime.switch_scene`，参数为 sceneId、sessionId、generation 和
expectedTick。仅暂停且无操作进行中的原生会话接受切换；冲突或重试拒绝。
`scripts/native-scenes.json` 采用 `native-scene-catalog/1`，Schema 为
`schemas/native-scene-catalog.schema.json`。Worker 验证目录版本、未知字段、
1–256 条稳定 ID 映射、1 MiB 文件上限及规范路径边界，再读取选中清单。
调用者不能提交任意 manifestPath，宿主也拒绝同时指定 sceneId 和 manifestPath。
目录/清单改动仍通过既有项目文件事务进行；切换命令本身不修改游戏源码。

目标打开失败保留旧世界、画面和输入队列；成功后停在新场景 Tick 0，递增
代次并关闭旧进程。旧未来输入记为 world-replaced 取消；实时 keyboard/
pointer/gamepad 状态仅在目标保留相同标量类型时同步，自动化输入不跨场景。
暂停推进要求新身份。`runtime.restart` 保留当前所选场景；停止中断打开过程，
拒绝晚到世界发布。成功提交后的旧进程释放错误标记在 switched 回执中，
不会错误宣称目标未提交。最近切换回执和输入取消/同步可经 trace 查询。

冻结预期 `R10-NATIVE-STUDIO-SCENE-v1.json`；命令
`npm run check:r10:studio-scene`；证据
`artifacts/r10-native-studio-scene-v1/run-kDhyFc/result.json` 为 PASS。
真实 StudioCommandRegistry 与独立 stdio MCP 对同一中立工程执行相同操作，
目标画面数据与继续推进结果一致；验证未知/缺失目标、失败保留、旧 PID 退出、
未来输入取消、实时输入同步、过期切换及推进拒绝、当前场景重启、打开中停止。
显式源码/二进制/夹具哈希前后一致，定向 TypeScript 和 lint 通过。
共享存档控制回归为 `r10-native-studio-save-control-v1/run-Njmzhn`，宿主场景
回归为 `r10-native-scene-transition-v2/run-otZU21`，均在 artifacts 下有结果。

本段没有新建 GUI 场景切换控件，没有真实窗口、游戏 SDK 自主切换、独立
Player 旅程及异步资源取消证据。P60-03 保持 IN_PROGRESS。

### 原生场景请求邮箱 v2：原生协议阶段

本节记录最初原生实现与证据；当前 Studio/Worker 自动派发见下一节。

Rust NativeExecution 和 NativeProgram 新增显式
`native-persistence-mailbox/2`，在原有存档邮箱事务上增加
`ctx.requestScene(sceneId)`。请求使用 operation=scene 和独立 scene 字段，
不携带 slot；v1 的 save/load 序列化与执行修订保持不变，v1/未启用邮箱没有
requestScene。请求 ID 是系统所有、会话限定的不透明 ID；沿用共享单调序号
和 16 条总额度，不能用场景请求绕过存档请求上限。

请求随 Tick 提交或回滚，宿主只能派发已提交项；会话 yield 返回
`native-persistence-yield/2`，未处理请求阻止消费后续输入帧。旧的 yield/1
调度策略仍需显式选用，不能把请求未派发当作场景已切换。失败结果通过原有
takePersistenceResult 在后续 Tick 消费，系统隔离与失败 Tick 消费回滚不变；
saved/loaded/missing 结果不能满足 scene 请求。成功切换的终结回执应由宿主
保留，旧世界销毁后不向新世界重放旧邮箱。

检查点包含 v2 标记，恢复核对选定能力版本；未知版本仍返回原有状态错误，
不改变 v1 错误分类。Rust Player 尚无场景派发实现，对此请求明确返回
NATIVE_SCENE_DISPATCH_UNSUPPORTED，保留旧世界并回送失败结果，不执行文件 I/O。
该阶段 TypeScript 项目加载器、模板和 SDK 发现尚未准入 v2，仅可信原生
编译协议可选择；当时尚不能宣称游戏已经可自动完成场景切换。

冻结预期 `R10-NATIVE-SCENE-MAILBOX-v1.json`。证据汇总
`artifacts/r10-native-scene-mailbox-v1/result.json`：136 项原生定向测试与
1 项 Player 定向测试通过。首次回归发现未知版本错误分类改变，已修复，
失败日志 native-tests.txt 和修复日志 native-tests-fixed.txt 均保留。
实际三个独立原生进程的协议、跨进程恢复、错误回执拒绝及失败 Tick 无派发
证据为 `run-wR8ETQ/result.json`，命令 `npm run check:r10:scene-mailbox`。
测试脚本严格 TypeScript/lint 通过。Debug native-runtime 已重建，原有
Studio/MCP 切换及默认存档控制回归分别在 `run-eh0vQk`、`run-ff34NX` 通过，
完整路径见汇总。没有重建 Release 或执行性能资格验收。

### Studio/Worker 的 SDK 自动场景派发

当前 TypeScript 清单、SDK 声明及发现准入显式 mailbox /2，默认模板不隐式
升级。`requestScene(sceneId)` 通过已提交的 v2 yield 进入宿主队列，按与
save/load 相同的请求顺序派发。目录由 Worker 读取，目标定义通过现有验证
及缓存准备；原生 replace_scene 校验旧 session/revision 和已提交场景请求
ID，再构建并验证目标执行世界，全部成功才替换。沿用原生进程，世界获得新
session identity；不通过关闭旧世界后再尝试打开实现切换。

未知 ID 或无效目标保留原世界，以失败结果进入后续 Tick。成功返回 switched
终结回执，并取消旧批次剩余输入和后续邮箱项；已完成的前置保存不被撤销。
排队的旧会话自动推进只返回取消帧。v2 存档恢复仍将挂起请求标为取消，
不会重放场景切换或磁盘副作用。Worker 在替换时更新场景 ID/路径、种子、
输入声明、邮箱选择及画面元数据；普通 Tick 不重复传输这些元数据。
Studio 同步新 generation 和选中场景、保持暂停/运行控制，重采样有效实时
标量输入，并让 restart 重启新场景。目标未选择邮箱时转回普通 Tick 路径。

冻结预期 `R10-NATIVE-SDK-SCENE-DISPATCH-v1.json`；命令
`npm run check:r10:sdk-scene-dispatch`；证据
`artifacts/r10-native-sdk-scene-dispatch-v1/run-Vphhxk/result.json` 通过。
夹具实际执行 unknown scene → invalid target → save → scene → trailing save：
前两项失败回送原脚本，前置保存成功、场景成功替换、尾部保存取消且无文件。
验证旧帧及排队推进取消、v2 存档不重放挂起场景、失败 Tick 无副作用、
目标无邮箱仍可推进，以及 Studio 输入声明、画面、暂停和重启的变化。

原生协议负向检查在
`artifacts/r10-native-scene-mailbox-v1/run-Z4O2X1/result.json`：无已提交请求、
过期身份和无效目标程序不能替换世界，跨进程恢复仍一致。
SDK 发现/MCP/隔离构建为 `r10-native-sdk-description-v2/run-KjvKWt`，
yield 输入验证为 `r10-native-persistence-input-v1/run-CpCdim`，旧存档及手动
切换分别为 `run-FCpgIJ`、`run-0zy41t`，完整路径见 ED-07。定向严格
TypeScript/lint 通过。原 SDK 发现测试按三项邮箱操作计数导致失败，已改为
核对四项操作及各自能力版本要求，再验证 v1 不提供 requestScene、v2 兼容
原三项操作。

原生进程适配器 5 项回归全部通过，日志为
`artifacts/r10-native-sdk-scene-dispatch-v1/native-runtime-tests.txt`。

上述 Studio 证据不包含独立 Player 派发；Player 的新增实现与验证见下节。
GUI/OS 输入旅程、异步资源取消和发布性能资格仍未获证，P60-03 保持 IN_PROGRESS。

### 独立 Player 的编译场景目录与派发

导出时若声明 `scripts/native-scenes.json`，包使用 `native-player/4`：
入口 program/resources 外附平面 `scene_catalog`，每个稳定 ID 对应
`{native, scene}`；子 bundle 限 `/2` 或 `/3`，不得嵌套目录。最多 256 个
目标，编译 bundle 的 JSON 编码最多 64MiB。旧 `/2`、`/3` 包不变且拒绝
附加目录；旧包中的场景请求继续返回 NATIVE_SCENE_DISPATCH_UNSUPPORTED。
导出包含所有目标的编译模块、场景和资源路径闭包；资源按稳定 ID 去重，
相同 ID 的冲突描述拒绝。这里验证了目录目标 OBJ 的复制和哈希，不代表
完整资源丰富场景、GPU 上传或异步资源取消验收。

Player 的窗口 Worker 在 Tick 提交后派发。构建目标程序和呈现数据全部成功
后才替换世界，未知场景/编译失败保留旧世界并回送结果；成功回执为 switched，
带新 Tick 0，取消旧世界后续邮箱请求，并缓存终结回执。目录用 Rc 在场景
替换和存档恢复间共享，普通 Tick 不复制目录。切换的编译/世界构建属于冷
路径；性能资格和冷切换预算尚未测量。

Worker 保留当前场景的编译定义，后续 save/load 不再误用入口程序。
存档兼容修订同时绑定当前源与目录内容；目录改变时拒绝旧存档。窗口控制器
只在替换时接收输入声明，作为派生状态保存，不改动编译源包；取消旧队列，
保留仍兼容的 held 值，按新动作表接收输入，并保持暂停状态。

冻结预期：`R10-NATIVE-PLAYER-SCENES-v1.json`；执行命令：
`npm run check:r10:player-scenes`。该检查分别覆盖导出/包准入、真实 Rust
Worker 和无窗口的控制器合成输入。隔离目录只保留包及可执行文件，项目
源码临时移走，PATH 不提供 Node；工作进程仍从入口切换到目标并将角色
x 从 100 推进至 104。它不是实际 OS 键盘、GPU 或完整窗口旅程的替代。

当前证据：`artifacts/r10-native-player-scenes-v1/run-N5KwTa/result.json`
通过，含源码/二进制/包哈希、隔离进程身份和状态结果。7 项 Rust 定向检查
通过；外部包 actor 在常规测试中显式 ignored，由检查脚本提供实际交付包
后独立运行通过。存档及 Worker 回归分别 10/10、6/6（存在重复覆盖，不能
相加为独立测试数），日志在同目录父级 `persistence-regression.txt` 和
`worker-regression.txt`。SDK 发现/MCP/隔离构建证据为
`artifacts/r10-native-sdk-description-v2/run-HwKtdn/result.json`；定向严格
TypeScript、lint 与两份修改技能的结构校验通过。

验证过程修正了探针误用的 `--validate` 参数（实际为 `--verify`）及资源
夹具由 /2 转 /7 时缺少 builtin 选择、未分离自定义 registry 的问题；这些
失败没有记为通过。目录资源去重按字段值比较，JSON 字段顺序不同不造成
误报冲突，正反例均已覆盖。

## Player 跨场景存档恢复

含编译目录的 `/4` Player 现在写入 `native-player-save/3`，字段为
`version`、`sourceRevision`、`sceneId`、`sceneKey`、`checkpointJson`。
`sceneKey` 为目录的稳定 ID；`null` 明确表示包入口，不要求作者把入口重复
列为目录别名。存档不携带可执行代码或可自由解析的文件路径。

新进程可在入口通过 `requestLoad(slot)` 直接恢复目标场景。先校验宿主
当前来源，再从不可变编译目录解析保存的场景，校验来源修订、场景 ID、
检查点和完整目标呈现，全部通过才替换世界。目标变更同时沿用旧请求/输入
取消与资源任务边界。入口定义与目录均参与兼容修订，单独修改入口也不能
沿用旧目标存档。恢复后保留目录及当前场景选择，后续保存不会误写入口。

普通 `/2`、`/3` 包仍使用原 save /1、/2 的同场景合同。此前开发阶段 `/4`
包写出的旧来源修订不自动迁移为新 save /3；不兼容时保留存档并明确拒绝。
Studio 与 Player 存档仍不互通，崩溃/断电恢复与迁移资格未获证。

冻结预期：`R10-NATIVE-CROSS-SCENE-SAVE-v1.json`；命令：
`npm run check:r10:cross-scene-save`。证据
`artifacts/r10-native-cross-scene-save-v1/run-dIeewr/result.json` 通过。
固定编译包通过 PlayerPackage 解析，两个不同进程分别写入和读取；读取
进程在入口发起 SDK load，直接到目标 Tick 3，再运行至 Tick 6。两个系统、
随机状态、待派发事件、保持输入、生成对象及整个继续执行检查点一致，
画面 payload 一致而 session ID 不同；旧入口的尾部保存被取消。
另验证目标返回未列别名的入口、未知/非字符串 selector、来源/场景 ID
不匹配、坏检查点及仅入口变更；失败不改当前画面或存档字节。2 项新增
测试、3 项旧持久化及 6 项 Worker 回归通过。该固定包夹具没有独立执行
作者工具到导出的完整旅程，也不代表 OS 输入或性能资格。

普通构建与隔离包场景回归也通过，见
`artifacts/r10-native-player-scenes-v1/run-JPu3Ct/result.json`；该独立检查
覆盖作者项目导出与包场景执行，不冒充本节固定包的完整作者存档旅程。
SDK 发现已说明 Player /4 的 save /3 跨场景恢复及来源不兼容拒绝；发现、
MCP 一致性及隔离包检查通过，见
`artifacts/r10-native-sdk-description-v2/run-DNsszR/result.json`。

## 普通项目导出后的跨进程恢复

冻结预期 `R10-NATIVE-EXPORTED-SAVE-v1.json`；运行
`npm run check:r10:exported-save`，证据
`artifacts/r10-native-exported-save-v1/run-wxHIX6/result.json` 通过。
从 ProjectManager 普通模板创建两个场景，经 StudioGameBuildService 导出
编译包及 OBJ 资源；临时移走源码目录，并从独立进程 PATH 排除 Node。
普通 Player 执行包校验，另两个探针进程驱动生产 Worker 和离屏 Renderer：
通过 SDK 切场景、保存目标 Tick 3，再从入口 SDK 加载并继续到 Tick 6。
两系统状态、随机、事件、保持输入、生成对象和完整检查点一致；旧请求取消，
保存结果仅消费一次。资源哈希一致，实际 GPU 图像逐像素相同。

此检查发现并修复原生包 `--verify` 回执硬编码 `sceneSpace: 2d` 的问题，
回执现在取实际入口场景空间，夹具断言其为 3d。包校验不因此声称验证了
完整目录或资源；资源呈现由上述独立探针检查。证据不覆盖真实窗口/OS 输入、
完整 AI 创作事务、Studio 格式互通、断电恢复或性能资格。

## Rust Player 写盘故障边界

冻结预期 `R10-PLAYER-SAVE-IO-FAULTS-v1.json`；运行
`npm run check:r10:player-save-io-faults`，证据
`artifacts/r10-player-save-io-faults-v1/run-4EsIBy/result.json` 通过。
生产存档代码在真实临时目录运行；仅测试构建中启用线程局部的故障点，
分别注入部分写入、sync、rename，以及 rename 与临时文件清理同时失败。
各请求恰有一个带原请求及槽位身份的 SAVE_WRITE_FAILED 回执，原档字节和
哈希不变，随后读取及正常替换成功。截断和载荷完整性损坏也被拒绝，文件
未被重写。清理失败现在保留原错误并附加诊断，不再静默忽略；该情况留下
的临时文件不会被当作有效槽位读取，也不会阻止下一次正常保存。

2 项新测试涵盖上述 4 个故障案例与 2 个损坏案例；另 3 项原生存档及
6 项 Worker 回归通过，共 11 项实际执行、无忽略项。源文件和测试二进制
哈希随结果归档。此证据是确定性 I/O 错误注入，不是实际磁盘耗尽、系统
崩溃、断电持久性或性能资格；失败清理残留不宣称自动回收已实现。

## 写盘故障的 SDK 回执与失败 Tick 重建

`R10-PLAYER-SAVE-IO-FAULTS-v3.json` 将上述四种写盘故障接入真实原生 SDK
派发路径。证据 `artifacts/r10-player-save-io-faults-v3/run-wYbvDV/result.json`
通过；同一命令 `npm run check:r10:player-save-io-faults` 现在执行该版本。
失败请求重复派发得到同一缓存回执，移除故障点后也不会再次写盘；随后消费
失败回执的 Tick 故意抛错，画面和 Tick 保持原值，原档不变。

失败 VM 按既有隔离合同拒绝直接重试（SDK_SESSION_FAILED）。通过宿主
保存回滚检查点、创建新 VM 并加载后，失败回执已在恢复邮箱中；游戏脚本
恰好消费一次，并显式发起不同 ID 的新保存请求。新请求成功且结果只消费
一次；重试成功请求也不会重复 I/O。恢复后的旧结果不是新的外部完成事件，
因此不应伪造一条新的 persistence input trace。

3 项存储/SDK 测试加 3 项原生存档及 6 项 Worker 回归，共 12 项通过。
最初 v2 错误地假定失败 VM 可直接重试，失败证据保留于
`artifacts/r10-player-save-io-faults-v2/run-b44Eob`；v3 首次执行误将已恢复邮箱
结果计为新外部输入，失败保留于 `artifacts/r10-player-save-io-faults-v3/run-bw1jal`。
修正仅涉及验证路径和断言，未放宽引擎的回滚或隔离合同。此检查使用原生
宿主 API 显式重建，不代表失败 Worker 自动重建、真实窗口恢复或完整 AI
修复旅程已经实现。P60-03 仍为 IN_PROGRESS。

## 故障 Worker 保留宿主恢复通道

Player Worker 原先收到任意 Tick 错误便退出，宿主无法再保存回滚状态或加载
有效存档。现在错误仍原样报告，但 Worker 保留世界并进入故障状态。后续
Tick 和 SDK 派发返回 SDK_SESSION_FAILED，禁止继续执行损坏 VM；宿主保存、
加载和关闭仍可用。缺失/损坏存档不解除故障，成功加载才更换 VM、session
和取消句柄并允许继续模拟。取消和 panic 的退出语义保持原样，没有自动重试
失败输入或隐式修改项目源文件。

冻结合同 `R10-NATIVE-WORKER-RECOVERY-v1.json`，执行
`npm run check:r10:worker-recovery`；证据
`artifacts/r10-native-worker-recovery-v1/run-cbP7oM/result.json` 通过。
2 项恢复检查覆盖失败回滚、SDK 拒绝无写盘、宿主保存、缺失/损坏加载、成功
加载的 session 替换及 3 Tick 后完整检查点与控制运行一致，另检查故障状态
可取消关闭。3 项线程生命周期、3 项原生存档及 6 项 Worker 回归通过，共
14 项实际执行。首轮夹具错误地使用不符合 session 格式的 ID，被入口验证
拒绝；随后改为读取实际初始化回执的身份，未放宽生产验证。

这是生产 Worker 的宿主恢复能力；该步实施时窗口事件循环仍在模拟错误时
退出，后续窗口接入见下一节。自动故障修复和完整 AI 修复旅程尚未接通，
不能以本节替代真实产品旅程或 P60-03 全项验收。

## 独立 Player 窗口显式恢复

脚本异常或执行超时现在暂停模拟并保留最后提交画面，窗口标题显示恢复
操作。F9 加载本次会话已观察到的最近成功保存槽位，Esc 关闭；未完成任何
保存时明确显示无可恢复存档。不会扫描目录猜测槽位，也不会在故障时自动
覆盖存档。加载期间重复请求被拒绝，坏档保留停止状态并显示重试提示。

失败 Tick 的已提交输入和后续队列显式记录取消；故障期间玩法输入被拒绝，
恢复后清空旧按键状态并同步释放，需重新按键。有效加载替换 session，恢复
故障前的暂停/运行模式并重置时间积压。panic、线程断开及协议错误保持致命
错误处理，不当作可继续执行的脚本故障。

冻结预期 `R10-NATIVE-WINDOW-RECOVERY-v1.json`；控制器命令
`npm run check:r10:window-recovery`，实际窗口命令
`npm run check:r10:window-recovery-winit`。窗口检查使用独立开发 Player、
隔离用户数据目录和 PATH 无 Node 的环境，通过 Win32 PostMessage 投递按键，
验证三轮失败/F9 恢复、损坏档拒绝后重试及 Esc 关闭。它证明真实 Winit 事件
分派和窗口标题/回执，不代表硬件键盘输入延迟、像素对比或性能资格。

当前修订的控制器证据为
`artifacts/r10-native-window-recovery-v1/run-IgX9xq/result.json`：6 项窗口持久化
与恢复、2 项 Worker 恢复、2 项调度、3 项线程生命周期，共 13 项通过。
实际窗口证据为
`artifacts/r10-native-window-recovery-winit-v1/run-xejdiktp/result.json`，三轮恢复
及关闭通过，包含二进制/包/源码哈希和真实错误、加载回执。普通 Player
构建、定向 TypeScript/lint 和文档一致性检查通过。

首轮窗口夹具误用 64MiB VM 预算，被生产入口要求的 256MiB 合同拒绝，失败
保存在 `artifacts/r10-native-window-recovery-winit-v1/run-z4bjjf7e`；修正夹具后
通过，未调整引擎预算。故障后的保存选择目前限于本次进程已成功完成的槽位，
不宣称提供全局存档选择器、跨版本迁移、自动脚本修复或完整 AI 旅程。

## 仍待完成

Player 世界替换已新增静态资源任务边界：回执处理时取消旧读取和释放
不再引用的 GPU 缓存，保留共享的已上传内容。实际 Worker/控制器与离屏
GPU 的场景生命周期证据见 `ROUND-10-STATIC-RESOURCE-RESIDENCY.md`；
该范围不覆盖 OS 输入或动画/音频任务。

新增 Electron 组件恢复证据见
`artifacts/r10-native-render-v1/focus-review-bxcfjgoq/result.json`：三次按住
Chromium 按键加载、世界替换、暂停保持、同步输入后推进和松开均通过，
截图角色范围与 Canvas 记录一致。具体范围与限制见
`ROUND-10-NATIVE-SCHEDULING.md` 的视口焦点释放章节；不代表 OS 输入或
完整 Studio 应用旅程。

游戏 SDK 和默认 Studio 控制器已有上述定向证据；仍需完整 Workbench/AI
入口的端到端终结回执、Rust Player 输入/场景窗口旅程及
完整 Studio 应用重启、资源丰富夹具、崩溃及断电恢复验证，以及未覆盖的
动画/音频异步任务边界。独立包跨进程恢复、场景切换及静态资源取消已有
上述限定范围证据；Studio/Player 格式互通尚不支持。4MiB 槽位对代表负载
是否足够也需相应规模验证。
P60-03 尚未达到全部验收要求，P59-02 的未通过性能证据保持不变。
