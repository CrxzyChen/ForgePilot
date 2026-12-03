# P59-03 Windows 定时输入与两端时间记录

2026-09-30。两条开发版真实窗口路径通过定向检查和独立原始数据复核。
性能资格 NOT_RUN；屏幕可见时间 NOT_MEASURED，P59-03 仍 IN_PROGRESS。
冻结方法见 [timed input v2](R10-NATIVE-WINDOW-TIMED-INPUT-v2.json)。

## 已完成的实际路径

保留 512 对象、256 活跃及 Tick 119→120 前 500ms 工作线程停顿。
外部 Windows SendInput 只向独立测试 Player 注入；每次注入前验证前台 PID。
按停顿开始时间安排 D 按下 +10ms、释放 +20ms、F6 暂停 +30ms，最后
F8 取消或 Alt+F4 关闭 +40ms。没有通过游戏 SDK 制造输入。

| 路径 | 原始目录 | 最大注入开始偏差 | 两条接受时间上界 | 控制时间上界 |
| --- | --- | --- | --- | --- |
| 取消 | `artifacts/r10-native-window-input-trace-v1/run-2ZLHL2` | 0.04625ms | 0.6505/0.5598ms | 请求回执 1.2041ms |
| 关闭 | `artifacts/r10-native-window-input-trace-v1/run-j0C4zb` | 0.33705ms | 0.7512/0.5036ms | 所有权清理完成 52.5169ms |

以上为共享宿主 UTC 区间及单调时钟相关性检查后的诊断区间上界，未替代
Release 档案或输入到可见反馈测量。Player 时钟相关残差范围均为 0.0011ms；
外部 UTC/QPC 残差范围分别为 0.0018/0.0005ms。

取消/关闭两条路径的最终 Tick 均为 119，accepted=2、pending=2，
submitted/applied/cancelled/rejected=0；对象保持 `[0,0]`，正常退出码 0。
暂停在释放之后、停顿结束之前被接受。两条追踪分别 263/260 行，
每条路径 1,296 个源/用例输入哈希复核，失败与截断均为零。
`timed-verified-summary.json` 由独立 Python 检查器从原始记录重算时序、
校准残差、输入守恒及回执，额外核对注入操作完整顺序和修饰键释放成功。

## 测量实现与修正

Player 默认路径没有探针。显式开关的事件包含 Instant 时间及两次 SystemTime
UTC 读数，纳秒使用十进制字符串保存；这些时间不进入权威模拟。
外部注入器用 QPC 等待截止时间，记录 SendInput 成功数、调用前后两组
独立 UTC/QPC 校准区间。检查器拒绝时钟跳变、校准区间过宽、错过截止、
窗口错误、看门狗退出和输入丢失。

原 v1 两次运行 `run-fZ01xP`、`run-SxCKHU` 均保留 FAIL：
首次使用 Sleep(1) 的等待错过 10ms 时序；检查器还把整个 SendInput 调用
区间误当时钟校准宽度。v2 将校准区间与系统调用耗时分开，以注入开始时间
计算截止偏差；只在 40ms 注入窗口等待精确截止时间。原 workload、
1ms 方法截止容差、100ms 输入/取消及 1000ms 关闭预算均未放宽。

窗口循环返回后保存最终输入审计，释放 renderer/window/audio 后另记
`owned-close-completed`，避免将窗口循环返回或 worker 完成当作全部清理。
探针 3 项 Rust 测试通过，Player 重建与实际两条窗口路径通过；C# 注入器
在 Windows PowerShell 5.1 编译通过，JS 定向 lint/格式检查通过。

检查器拒绝覆盖另见
`artifacts/r10-window-timed-input-review/rejections-nee1ag6e/result.json`：
序号缺口、倒退时钟、错过截止、输入审计不守恒、看门狗终止五种故意损坏的
记录副本均拒绝。它们是验收器负例，不能算五次真实窗口执行或性能样本。

复核命令：

```text
node scripts/check-r10-window-timed-input.mjs artifacts/r10-native-window-input-trace-v1/run-2ZLHL2
node scripts/check-r10-window-timed-input.mjs artifacts/r10-native-window-input-trace-v1/run-j0C4zb
python -X utf8 artifacts/r10-window-timed-input-review/verify.py artifacts/r10-native-window-input-trace-v1/run-2ZLHL2
python -X utf8 artifacts/r10-window-timed-input-review/verify.py artifacts/r10-native-window-input-trace-v1/run-j0C4zb
```

## 未完成条件

仍须完成真实窗口 257 输入/256 容量的过载、暂停单步与失焦释放矩阵；
普通负载三轮各 60 秒输入到可见反馈、Release 与完整 Studio 客户端资格
仍待测量。本记录不计 P59-03 或 R10 复合项完成。
