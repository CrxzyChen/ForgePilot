# 原生组件访问 CPU 耗时上界

2026-09-28，P59-02 的补充测量方法与实测证据；不改变原 4ms 预算。

## 方法及适用范围

[冻结方法](R10-NATIVE-CPU-BOUND-v1.json)及
[源版本锁](R10-NATIVE-CPU-BOUND-v1.lock.json)限定普通组件访问夹具：
512 对象、256 活跃、每对象每 Tick 8 次根读取与一次写入。只执行同步
QuickJS 与组件事务，不选择物理、导航或异步资源工作。

经核对的 `NativeSession` 计时包围输入复制及同步 `step_with_input`，包括
事务提交/上下文清理；排除协议预验证、序列化、IPC 与呈现。该路径没有
并行或异步模拟工作。对同一 Tick 的单线程 CPU 占用 C 和墙钟时长 W，
有 C ≤ W；最近秩分位数保序，故 P95(C) ≤ P95(W + 时钟余量)。这是单侧
上界推导，绝不将墙钟数值标为直接测得的 CPU 时间。

Windows 的 Rust Instant 使用 QPC，依据
[Rust 标准库说明](https://doc.rust-lang.org/std/time/struct.Instant.html)和
[Microsoft QPC 文档](https://learn.microsoft.com/en-us/windows/win32/sysinfo/acquiring-high-resolution-time-stamps)。
记录高精度时钟频率，低于 1MHz 拒绝；本机为 10MHz，每样本加入两个
计数周期及 1µs 余量，共 0.0012ms。零、负数、非有限时长、断续 Tick、
不完整三轮或源版本变化拒绝判定。该余量不声称防御损坏硬件/虚拟化时钟。

上界满足预算且全部环境条件通过时才能记 `BOUND_SATISFIED`。上界超限
仅为 `INCONCLUSIVE`，不能推断实际 CPU 失败；AC/后台负载或三轮中位数
跨度不符合原档案时记 `INVALID_ENVIRONMENT`。其他前置不满足为
`INVALID_METHOD`。此方法不衡量并行引擎、整进程总 CPU、渲染或完整帧。

## 当前实测

执行 `cargo build --locked --release -p ai-game-script-host --bin native-runtime`
完成后，执行 `node scripts/measure-r10-native-cpu-upper-bound.ts`，无并发
构建/基准。沿用原 duration-v3，三轮新宿主进程，每轮 10 秒热身、60 秒
采样；未改变优先级、亲和性、电源计划或关闭用户应用。

| 轮次 | 样本 | Tick 墙钟 P95 ms | CPU P95 上界 ms | 后台超限窗口/总数 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 15425 | 3.9090 | 3.9102 | 13/60 |
| 2 | 15548 | 3.9143 | 3.9155 | 32/60 |
| 3 | 15743 | 3.8591 | 3.8603 | 30/60 |

46,716 个原始样本全部保留；组件计数、查询、模块编译数、源码和二进制
身份断言通过。三轮墙钟中位数跨度 1.94%。AC 全程抽样正常，但后台未归属
CPU 最大窗口分别 12.88%、23.31%、24.28%，超过冻结的 10%。第二、三轮
整体窗口也略超限。因此**结果为 INVALID_ENVIRONMENT，qualification=NOT_RUN**，
不能将表内低于 4ms 的数值记成正式性能通过；原窗口 CPU 的精确归因仍缺失。

证据：

- `artifacts/r10-native-cpu-bound-v1/run-FgrnJY/result.json`：方法结果、
  修订锁、Release 二进制与原始证据哈希。
- 同目录 `identity.json`、`environment-analysis.json`、`run.log`。
- `artifacts/r10-native-duration-v3/run-Eiz447`：三轮原始时长、环境窗口和
  源码身份；原 duration-v3 仍明确为 elapsed 诊断，未重写历史含义。

`node scripts/check-r10-native-cpu-upper-bound.ts` 的定向判定检查通过，
覆盖保守边界、单轮长尾不能被合并掩盖、环境/源版本/时钟和无效样本拒绝；
定向 TypeScript 检查通过。首次有效性能资格仍需符合噪声档案的实测，
还需其余工作计数、生命周期及适用入口证据。R10 保持 1/15。


## 同步路径复核记录（2026-09-29）

旧方法锁中 29 个输入已变化，旧计时结果不能用于当前修订。重新检查
冻结 native-access-fixture：512 对象、256 活跃、每 Tick 各 8 次 readField
及 1 次 writeField；无内建组件、物理/导航/动画/音频源或存档请求。
NativeProgram 仅在声明相应源时安装这些驱动。

NativeSession 仍在调用前启动 Instant，在同步 step_with_input 返回后
记录 elapsed；该调用包含输入克隆、QuickJS 系统调用、字段读取/事务
写入、选定增量提交及上下文清理。系统回调必须同步返回，待处理 VM job
拒绝跨 Tick。当前 single_write 和 field_pointer 优化仍在调用线程上
完成，没有把夹具的工作转移到其他线程。因此只对这一选定链路保持
CPU ≤ elapsed 的保守上界推论；协议预校验、传输和呈现仍不在该区间。

更新方法锁时保留旧锁，并加入当前共享原生依赖清单中的新模块和本地
依赖文件；锁定文件不表示它们均被本夹具执行，也不扩展上界证明到物理、
导航、GPU 或并行工作。4ms、10% 背景 CPU、采样时长和规模均未修改。
这是方法复核，正式测量仍 NOT_RUN，不能将方法记录当成性能通过。

## 测试入口变更与后续复核

测试入口变更后，v3 锁曾保持 `REVIEW_REQUIRED`，未直接刷新旧输入哈希。此次
[依赖复核](../../artifacts/r10-native-cpu-method-review-v3/cold-tests-7dAHpk/review.json)
记录 4 个既有输入变化、11 个新增输入；913 个原生输入（含 Release 程序）
与旧锁一致。宿主/Worker/项目会话的静态依赖图有 113 项，其中 3 项是
新增或变化的元数据，不能将整个依赖图描述为未变。

`package.json` 唯一变化已通过精确重建旧 SHA256 证实：增加安装配方检查
命令；其余字段包括版本与依赖未变。另两个例外是固定配方目录与原生能力
合同，它们提供元数据，不启动测试。实际项目/引擎测试执行器、SDK 编译
Worker 不在上述依赖图中。其余 110 项及原生输入也与已完成的生命周期
v9 报告相符，但这不是整份历史生命周期证据的自动复用批准。

后续未豁免旧输入，而是重跑原 v9 生命周期三轮各 100 次：
`artifacts/r10-native-lifecycle-v9/run-eWCIc1` 全部通过；当前三进程选择验证
`artifacts/r10-native-cpu-selection-v3/run-FAzIgo` 也通过并独立复核。
方法锁的审阅状态与后续环境结果见 [CPU 方法 v3](ROUND-10-NATIVE-CPU-METHOD-v3.md)。
这些结果不代表 CPU 性能通过；4ms、512/256、三轮 10 秒热身/60 秒采样及
10% 环境限制均未放宽。
