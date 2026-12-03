# R18 连续原生内存观察与主动验收适配

2026-10-17：已接入 Studio、Player 原长跑驱动。启用 `--memory-v3` 后，在原功能断言之外采集独立 100ms 原生进程树，并绑定固定 600 个成功帧发布的预热、原事件、源码/二进制、精确 PID/FILETIME、日志封存和全部已观察进程的退出。帧发布不是 OS 呈现资格。原 Studio 57 条和 Player 64 条断言的内容与顺序保持不变。

当前方法为 `R18-MEMORY-v3-CONTINUOUS-v2.json`。v1 和第一次 Studio 退出核验失败保留：已退出 PID 被系统复用后，逐个 OpenProcess 可能拒绝访问；v2 使用原生系统快照按精确身份核验，不把拒绝访问当作退出，也不需要管理员权限。

两端当前混合预设接入预检均通过。Studio 907 次、Player 263 次原生采样；缺样、漏槽、超时均为零；封存完成，分别核验 280、1 个精确进程身份全部退出。28 项数值边界检查、10 项原生/写入/退出检查、2 项原断言保留检查通过。

**这不是 60 分钟资格通过。** 两端主动策略适配器均返回 `INCOMPLETE_EVIDENCE / PREFLIGHT_NOT_SIXTY_MINUTES`，不提升原案例或正式进度。Studio 短预检 RSS 峰值 1599.789 MiB，超过原 1536 MiB 硬上限，私有提交峰值 1128.121 MiB；Player 分别为 345.605、536.184 MiB。Studio 峰值发生在压缩事件间隔的回放阶段，不能直接推广到完整 60 分钟事件表，也不能从报告中删除。短预检不能用来判定增长额度通过。

## 已接通的判定

- 原生查询、所有权与计数器沿用已验证的 R16 v4 实现；R18 仅扩展运行上限到 7200 秒并绑定独立方法。保持 100ms 调度、漏槽拒绝和有界写入队列，绝不插值旧 30 秒快照。
- 资格窗口必须有 36000 个原始槽位以及完整结束边界。保存启动、预热、恢复、过渡和结束采样的所有已观察峰值。
- 预先固定持久进程身份。原事件分钟及下一分钟不参与趋势，但保留峰值；事件超出该固定区间就拒绝，不自适应移动或扩大区间。其余同负载/96DPI 分钟使用中位数，保留端点、真实时间斜率和逐持久进程正增长之和。
- 辅助进程名称不能用来隐藏持续整窗的进程，精确身份消失后再出现也拒绝。未声明的后续持久进程拒绝；没有把后来出现的 Electron utility 进程直接豁免。
- 源码漂移、原驱动失败/跳过、错误案例或预设、未封存日志、退出身份不完整、旧策略或旧方法绑定均不能入场。

## 执行入口

当前 Studio 私有构建配置：
`artifacts/engine-functional/r18-memory-workbench/prepared-XFgoTL/profile.json`。
它重新构建了当前 main/preload/renderer/session worker 和 debug game-runtime；其他继承文件仅绑定字节，不宣称完整 Release 资格。仅源码变化导致该配置失效时，使用 `node scripts/engine/prepare-r18-memory-workbench.mjs` 生成新配置。

```powershell
node scripts/engine/check-r18-workbench-long-run.mjs artifacts/engine-functional/r18-memory-workbench/prepared-XFgoTL/profile.json --preflight --memory-v3
node scripts/engine/check-r18-player-long-run.mjs docs/testing/R18-PLAYER-LONG-RUN-RELEASE-v1.json --preflight --memory-v3
```

移除 `--preflight` 并指定 `--preset mixed|3d|2d`，即执行原 3600 秒事件表；不得将短运行回执当作长跑回执。两宿主/预设顺序运行，不并发制造内存负载。

```powershell
python -X utf8 scripts/engine/evaluate-r18-memory-v3.py --receipt <memory-observation.json> --actor <原驱动的result.json>
```

该命令使用已采用的 v3 预算。即便返回 `WITHIN_NATIVE_NUMERIC_ENVELOPE`，也只表示该原生数值子检查通过；原工作量、资源容量、生命周期、构建适用性和观察开销仍要独立满足。

## 关闭交付项前还要完成

1. 绑定后续 Electron utility 辅助进程的实际启动职责与有限生命周期。当前 Studio 预检确实出现这些进程；直接开始全矩阵长跑仍会触发严格的未声明进程拒绝。不能根据进程名称或退出时已消失就忽略其预算。
2. 完成 R18 负载下采样器/预热观测的开销等价与当前 Release/硬件适用性。现有原生计数器、原采样算法和写入故障验证不替代此项；不以预检 CPU 时间直接宣布等价。
3. 上述方法缺口关闭后执行每个规定宿主、预设及重复的 60 分钟窗口，将原功能/资源断言与当前数值结果合并入原案例。已有 30 秒快照长跑保留为历史功能证据，不重标为新内存资格。

本次关闭的是连续采集、原驱动接线、主动策略判定及精确退出核验的实现缺口；P90-02-C4 和整轮资格仍未关闭。正式 33/48 保持，不通过删断言、调预算或把预检当验收来增加进度。
