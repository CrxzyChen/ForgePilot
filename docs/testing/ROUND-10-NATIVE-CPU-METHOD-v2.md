# 当前 SDK 诊断配置的 CPU 上界方法复核

后续空间诊断已改变当前实现和默认观察器组合。本页及 v2 锁保留为历史记录，
不可直接复用为当前资格；[v3 方法准备](ROUND-10-NATIVE-CPU-METHOD-v3.md)
目前 REVIEW_REQUIRED，尚未授权正式测量。

2026-09-29。方法为 [R10-NATIVE-CPU-BOUND-v2.json](R10-NATIVE-CPU-BOUND-v2.json)，
使用 [duration v4](R10-NATIVE-DURATION-v4.json) 和
[独立 v2 版本锁](R10-NATIVE-CPU-BOUND-v2.lock.json)。保留 v1 方法、锁和
历史实测；本次不是 CPU 资格通过。

## 依赖补齐后的当前方法审阅

2026-09-29，`artifacts/r10-native-cpu-method-review/run-MdvzW9` 保存旧锁、
新锁、result.json、selection-smoke.json 与独立 verified-summary.json。
旧锁原有 1239 条路径记录，归一化后为 1052 个唯一文件；新锁完整保留
这些文件，补入 48 个 Worker 静态传递依赖，共 1100 个唯一输入。
旧已列文件只有冷路径源清单与 NativeStudioRuntime 释放控制发生变化。

重新阅读 NativeSession 的 Instant 起止、NativeExecution 同步调用、
pending-job 拒绝及提交，以及冻结夹具的 manifest/脚本。Rust 计时与执行
输入哈希未变；夹具仍只选择自定义组件字段读写，不选择物理、导航、动画、
音频或异步驱动。新增 schema/动画及模型解析依赖属于准备与验证路径。
duration 直接使用 NativeSessionHost/显式 Worker，不实例化 Studio 释放
控制；共享源枚举仅在父进程测量前执行。因此保留同一选定线程的单侧上界
论证及全部原预算、窗口和环境条件，不将其扩展为整帧或并行 CPU 证明。

三个新 Release 进程经 Worker 验证 presentation/4、timing 和 SDK 计数
同时启用：8 Tick 时计数 16384/2048、时序连续且均提交，完整检查点一致；
恢复后下一 Tick 计数从 2048/256 重新开始。所有当前锁输入与二进制、三份
原始计时/计数回执已独立核对。此短检查没有正式热身/采样，不计算资格 P95。
初次 `run-1pLhmx` 因审阅脚本误读 tick_timing 字段失败，未修改方法锁；
修正为协议实际 timing 字段后重跑，保留失败记录。

当前状态 METHOD_REVIEWED，性能资格仍 NOT_RUN。没有重试同条件环境预检
或降低 10% 噪声门槛；正式计时仍需合格环境。

## 生命周期及方法复核后的负载变化检查

随后短时只读探测 `artifacts/r10-environment-recheck/run-tnki7T/result.json`
三个窗口均低于原门槛（8.5714%、9.5057%、5.5598%，AC 正常）。这只是
环境变化线索，不是资格或替代预检；据此运行了一次冻结 20 窗口预检。
`artifacts/r10-performance-preflight-v1/run-BLmaF8/result.json` 结果仍为
INVALID_ENVIRONMENT：6/20 窗口超限，整体未归属 CPU 9.659244%，AC 与
源码哈希通过。同目录 verified-summary.json 核对 21 个样本、20 个窗口、
失败数量与全部输入指纹；整体均值通过不能覆盖单窗口失败。
未启动正式三轮 CPU 计时，不修改门槛、不关闭用户程序，停止同条件重试。

## 本次修正

旧 duration v3 选择 presentation-components/1，未启用计数回执。当前
Studio 使用 presentation-components/4 和 SDK 访问诊断，v4 对齐这两项
配置，并逐 Tick 断言 readField=2048×nextTick、writeField=256×nextTick，
其他入口计数为零且无溢出。每轮保留最后的真实计数回执；完整检查点和
有界观察仍验证 256 活跃对象与 256 静态对象。

运行器记录实际 warmupElapsedMs，上界判定除连续 Tick、完整 60 秒采样外，
现显式要求热身至少 10000ms；不能仅靠 warmupTicks 大于零通过证据检查。
新增无效热身值拒绝用例通过。原 512/256、8 读/1 写、种子、10 秒热身、
60 秒采样、三轮、4ms CPU 上界预算、10% 背景 CPU 及中位数波动门槛均保留。
证据源清单补入共享原生依赖，避免只枚举脚本宿主目录。

## 同步路径审阅

审阅固定夹具、NativeProgram 的条件驱动安装、NativeSession 计时边界、
NativeExecution 同步回调/VM job 拒绝/事务提交、直接值绑定、single_write
验证与撤销以及访问 Cell 计数。夹具没有物理、导航、动画、音频或异步资源源。
调用仍在同一线程同步完成；计数器更新在 step 计时内，计数快照、JSON 回执、
传输和宿主处理在 Rust 区间外、宿主 RTT 内。

因此只对这条选定链路沿用 CPU ≤ elapsed 的单侧上界，不把墙钟当作直接
CPU 测量，也不扩展到其他引擎驱动、并行任务、渲染或整帧。

`artifacts/r10-native-cpu-method-review/run-jxvrjS/result.json` 记录复核：
1239 个输入，较 v1 锁 41 个文件变化、6 个新增；目录保存旧锁和新锁副本。
锁定依赖不代表本夹具运行过所有依赖。未来源码变化须再次审阅。

## 已运行与未运行

- `node scripts/check-r10-native-cpu-upper-bound.ts` 通过保守边界、单轮长尾、
  环境、时钟、源码、连续样本与新增热身不足拒绝检查；严格 TypeScript、
  定向 lint 通过。
- 同目录 `selection-smoke.json`：三个独立 Release 原生进程经 Worker
  运行当前 presentation/4 + timing + SDK 计数配置，8 Tick 计数精确，
  三份完整检查点一致，恢复后下一 Tick 从 2048/256 重新计数。
  这是配置组合短检查，未达到正式热身/采样窗口，不计算 P95 或资格。
- `artifacts/r10-performance-preflight-v1/run-p55xoK/result.json`：
  INVALID_ENVIRONMENT，10/20 窗口超限，整体未归属 CPU 10.6381%，AC 正常，
  源哈希一致。未启动新的三轮计时；没有修改系统配置、关闭用户程序或放宽预算。

P59-02 和 R10 完成度不变：IN_PROGRESS、1/15。后续正式测量仍需合格环境，
其余运行时、调度、能力和完整交付工作继续按既有验收范围推进。

## 生命周期长测后的环境诊断

2026-09-29，v8 三轮生命周期结束后，方法锁的 1239 个输入仍全部匹配。
短时可读取进程采样未见单个高占用进程，因而追加一次 20 窗口预检：
`artifacts/r10-performance-preflight-v1/run-TD9y2O/result.json`。
结果仍为 INVALID_ENVIRONMENT：10/20 窗口超限，整体未归属 CPU
10.767866%，AC 与源哈希通过；未启动正式 CPU 长测。

随后进行三组约 5 秒的只读系统/进程 CPU 差分诊断：
`artifacts/r10-background-cpu-diagnostic-6117b48c/samples.json` 及
`summary.json`。GetSystemTimes 的 kernel 增量减去 idle 后，系统忙碌占比
8.45%–11.05%，其中内核态占 6.28%–7.86%；身份一致且计数可读取的进程
合计为 2.73%–4.50%。记录了无法读取的进程，未关闭程序或改动系统设置。
进程枚举不是原子采样，且部分系统服务无读取权限；这是定位方向的诊断，
不能据此指认某个驱动/服务，也不能替代正式环境门禁或 CPU 资格。
停止同条件重复预检，后续先推进不依赖该环境资格的调度和正确性缺口。
