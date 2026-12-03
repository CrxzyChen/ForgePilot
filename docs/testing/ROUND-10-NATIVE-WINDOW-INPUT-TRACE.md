# P59-03 原生窗口输入追踪

当前结果：诊断链路正确性通过，性能资格 `NOT_RUN`，不计复合项通过。
冻结预期见 [trace v1](R10-NATIVE-WINDOW-INPUT-TRACE-v1.json)。

2026-09-30 增量：[Windows 定时输入](ROUND-10-NATIVE-WINDOW-TIMED-INPUT.md)
已补齐外部注入及窗口接收两端时间记录；+10/+20/+30/+40ms 取消和关闭
两条路径通过并独立复核，最终 Tick 119、两条待处理输入守恒。
Release、正常负载可见延迟及过载/失焦完整矩阵仍未验收。

## 实现与测量边界

Player 的显式诊断开关 `--native-window-input-probe` 要求原生运行时与
`--native-debug-controls`，初始暂停，拒绝与合成调度探针混用。
默认运行不分配该探针或序列化其追踪记录。

窗口键盘入口在 UI 路由之前记录接收时间；队列决定、权威 Tick 提交、
成功的窗口 surface present 提交与取消/关闭分别记录。跨线程使用同一
单调时钟和序号，最多 16,384 条普通记录；溢出后明确标记截断。
不能将窗口接收时间当作 OS 注入时间，也不能将 present 提交当作屏幕可见。

可选 `--native-window-input-hold` 在工作线程 Tick 120 前执行一次 500ms
等待，沿用取消句柄，不制造输入。当前窗口旅程未启用该开关；不能据此声称
真实慢负载输入、完整冻结时序或输入延迟验收通过。

## 暂停单步旅程证据（hold 边界修正前）

目录：`artifacts/r10-native-window-input-trace-v1/run-6dgUYA`。
当前 debug Player SHA256：
`7eca6bfd1839813e687ac0675c159dbfbbfa93457d99d4be27ab9cf664091433`。

- Windows SendInput 定向到独立测试窗口，依次执行 D、F7、F7、F8、Alt+F4。
  512 对象/256 活跃夹具保持原规模；游戏输入为普通语义动作。
- D 按下和释放获得序号 1、2，在 Tick 1 各应用一次；Tick 2 不重复应用。
  最终对象位置 `[2,0]`，accepted=applied=2，拒绝、取消输入与截断均为 0。
- `result.json`：24 条共享时钟记录顺序完整，实际 surface 提交在输入提交之后；
  取消完成，正常退出码 0；1,277 个输入文件哈希核对通过。
- `visual-review.json` 与 `cancelled-window.png`：首次单步向右移动约 80 个逻辑
  像素，第二次保持，取消后保留画面。截图只证明这些状态，未测可见时间戳。
- `flag-results.json`：缺探针的 hold、缺 debug 控制的探针、混用合成探针
  三种配置均在运行窗口前拒绝，退出码均为 1。

复核命令：

```text
node scripts/check-r10-window-input-trace.mjs artifacts/r10-native-window-input-trace-v1/run-6dgUYA
node artifacts/r10-native-window-input-trace-v1/run-6dgUYA/check-flags.mjs
```

`run-JO32YJ` 在两次单步后被测试 runner 的 300 秒看门狗终止，取消与关闭未完成，
以 `incomplete.json` 保留，不算通过。更早的 `run-ojDrMN` 使用路由后记录接收时间
的旧实现，仅作历史记录。当前运行验证的是移动到键盘入口后的实现。

## 真实窗口停顿与取消

冻结用例：[hold input v1](R10-NATIVE-WINDOW-HOLD-INPUT-v1.json)。首次实际运行
`run-SQHfKG` 失败：回调参数是已提交 Tick，探针错误地在 120→121 之前停顿，
而预期是 119→120。保留 `failure.json`、原始追踪、截图和源码哈希。
定向测试修正调用边界后，旧实现有两项断言失败；修正探针后 3 项全部通过，
包括无取消时完整等待 500ms。证据为同根目录 `hold-boundary-regression.json`、
`hold-fix-test.txt` 和 `hold-fix-build.txt`。只调整该显式诊断开关的边界，
未改变默认调度、SDK、队列容量或性能预算。

修正后独立窗口运行 `run-ziSwir`：

- `hold-result.json`：257 条追踪，1,277 个输入哈希及 3 个用例文件哈希通过。
  单次停顿发生在 Tick 120 执行前；两条输入在停顿开始后 118.671/121.075ms
  被接受，均早于停顿结束。这些数值是相对停顿的偏移，不是注入到接收延迟。
- F8 在 worker 在途期间取消；等待因取消在 194.3885ms 结束，最终 Tick 119。
  accepted=2、pending=2，submitted/applied/cancelled/rejected 均为 0。
  待处理输入按现有终止世界合同保留，不能把它们称为已应用或已取消输入。
- `visual-review.json`、`cancelled-window.png`：取消标题可见，金色方块保持
  初始中心位置；窗口正常关闭、退出码 0，无 worker 失败。

复核：

```text
node scripts/check-r10-window-hold-input.mjs artifacts/r10-native-window-input-trace-v1/run-ziSwir
```

当前探针源文件已改变，因此前述 `run-6dgUYA` 整体源码哈希校验在当前工作树
会拒绝旧证据；保留其原始修订，不将旧普通旅程报告声称为新二进制全项复测。
本次没有复用旧运行取得新的资格结论。CPU 方法锁的输入及证据哈希仍全部匹配。

桌面工具不能分别提供冻结档案要求的 +10/+20ms 按下/释放及准确注入时间戳；
本用例验证真实按键与停顿重叠及取消守恒，不替代 +10/+20/+30/+40ms 完整序列。
`qualification` 保持 `NOT_RUN`，P59-03 不计通过。

## 尚缺的验收

### 慢任务期间直接关闭窗口

[冻结关闭用例](R10-NATIVE-WINDOW-HOLD-CLOSE-v1.json)沿用相同 512/256 夹具，
在观察到停顿开始后由 Windows SendInput 发送 D、Alt+F4，没有先发送 F8。
`artifacts/r10-native-window-input-trace-v1/run-HlBym5/close-result.json`
与同目录 `hold-result.json` 均通过；255 条追踪、1,277 个源码输入及
5 个用例文件哈希匹配。复核命令：

```text
node scripts/check-r10-window-hold-close.mjs artifacts/r10-native-window-input-trace-v1/run-HlBym5
```

按下/释放分别在停顿开始后 113.805/116.005ms 被接受，窗口关闭请求在
194.479ms 到达，195.3518ms 时等待因取消结束。最终 committed Tick=119，
accepted=2、pending=2，未提交、未应用、未拒绝；没有假装消费待处理输入。
`native-close-probe` 的最终回执为 inFlight=true、ok=true：worker 完成
6.7412ms，包含 renderer/window 清理的 completedMs=66.123ms，退出码 0。
当前 Debug 单次诊断满足请求到清理的 1000ms 上限，不等于 OS 注入时刻到退出，
也不替代冻结 +40ms 时序或 Release 性能资格。完整运行记录保留原始时钟和回执。

### 剩余范围

普通运行三轮采样、真实输入注入到可见画面的计时、冻结 500ms 慢系统序列、
两种负载下暂停/取消/关闭时限及完整队列/失焦组合仍需各自证据。
已有合成事件或 Chromium 输入证据不能替代 OS 窗口输入与可见延迟测量。
