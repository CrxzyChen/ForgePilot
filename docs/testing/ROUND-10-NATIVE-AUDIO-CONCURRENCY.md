# 普通原生项目的声音数量边界

## 当前 v4：保存提交故障与重试

冻结 `R10-NATIVE-AUDIO-CONCURRENCY-v4.json` 后，18 组继续保留全部 v3
检查。在 Tick 12 覆盖旧 Tick 8 槽时，分别于测试 Node 进程内替换
fsyncSync、renameSync 并注入一次异常，finally 恢复原函数及 ESM 绑定。
真实保存服务完成前序步骤；36 次失败均返回 SAVE_WRITE_FAILED，旧槽
字节、完整世界和音频载荷不变，目录没有残留临时文件。故障解除后每组
另存 recovered 槽，新宿主加载该槽得到预期 Tick 12 完整状态。

证据 `artifacts/r10-native-audio-concurrency-v4/run-BXszoR/result.json`，
独立复核见同目录 `verified-summary.json`：36 个合法磁盘槽的信封哈希、
目录清理、跨分批检查点及输入哈希通过；类型与 lint 通过。注入只影响
本检查进程的同步文件函数，没有更改生产实现或系统设备；不模拟进程
被强杀、断电、真实磁盘耗尽、目录刷盘持久性或 cleanup 自身失败。
因此不将此增量称为完整存档故障/生命周期资格，R10 保持 1/15。

## 当前 v3：实际磁盘保存与读取拒绝

冻结 `R10-NATIVE-AUDIO-CONCURRENCY-v3.json` 后，18 组矩阵保留全部 v2
断言，改由生产 `savePersistent` / `PlayerSaveStore` 在隔离目录写入
Tick 8 声音状态，关闭写入宿主后用新 PID 的宿主 `loadPersistent` 读取。
读取回执哈希与保存回执一致，恢复检查点全等，续跑到 Tick 12 与直接
执行一致。每组缺失槽返回 missing；截断及校验和错误分别返回
SAVE_CORRUPT，完整世界/音频快照不变，读取没有改写传入的损坏文件。
恢复原合法字节后仍能载入并继续执行。

证据 `artifacts/r10-native-audio-concurrency-v3/run-qR541Z/result.json`：
18 对进程身份、18 个实际存档、36 次损坏读取拒绝、18 份最终检查点。
独立复核重算槽文件与包含格式/游戏/数据版本及 payload 的信封哈希，
核对保存回执、15 次跨分批/重复
检查点比较及全部源/夹具哈希，见 `verified-summary.json`。类型/lint
通过。首次独立复核遗漏信封身份字段，哈希断言失败；按生产签名合同
补齐后通过，未改动存档或产品验证。存档在宿主选择的隔离路径，不来自游戏可控文件系统权限。
尚未覆盖保存中断/磁盘写失败、Player 独立包格式、场景切换或完整音频
输出资格；不据此完成 P60-03/P62-01，R10 仍为 1/15。

## 当前 v2：分批、进程身份与错误恢复

冻结 `R10-NATIVE-AUDIO-CONCURRENCY-v2.json` 后，当前执行器扩展为三种
项目 × 1/8 Tick 分批 × 三次重复，共 18 组。证据：
`artifacts/r10-native-audio-concurrency-v2/run-0iBwbK/result.json`，以及
同目录 `verified-summary.json`、18 份完整检查点、源与夹具哈希。
每组记录非零且不同的 writerPid/readerPid；写入会话关闭后才打开恢复
会话。将合法检查点中的一个声音音量改成 2，明确收到
SDK_AUDIO_STATE_INVALID；被拒绝后完整检查点与声音快照均不变。
随后合法恢复继续执行，结果与不中断执行一致，六种分批/重复结果逐
项目精确比较。v1 容量、共享资源和播放状态断言全部保留。

定向类型与 lint 通过；独立复核确认 18 组矩阵唯一、18 对 PID 不同、
15 次完整检查点比较及全部记录输入哈希。独立复核最初使用路径通配符
使 empty 匹配到其他模板，计数断言失败；改为按固定矩阵列举文件后通过。
此处为宿主检查点恢复，不替代磁盘保存故障矩阵、真实输出或性能资格。
当前命令仍为 `node scripts/check-r10-native-audio-concurrency.ts`。

## 历史 v1

2026-09-28。冻结 `R10-NATIVE-AUDIO-CONCURRENCY-v1.json`，执行
`node scripts/check-r10-native-audio-concurrency.ts`。普通 2D、3D、mixed
音频项目各三次，共九组通过。证据：
`artifacts/r10-native-audio-concurrency-v1/run-xKLkdQ/result.json`。

每个隔离夹具在场景源中声明 128 个语义声音组件、一个共享 WAV，清单
选择原生音频并为控制系统赋予各绑定写权限。普通项目编译器和原生 SDK
执行 Tick 0 全部播放、Tick 4 全部暂停、Tick 10 全部恢复。Tick 8
检查点的声音均暂停，Tick 12 均播放。关闭写入会话后重新打开原生会话，
恢复 Tick 8 再执行至 12，完整检查点与音频载荷精确一致。
检查点文件按案例保存；本执行器没有额外记录 OS PID，因此不将此报告
用作需要逐项 PID 回执的跨进程资格验收。

将相同夹具增加至 129 个声音，普通编译入口均以 NATIVE_AUDIO_INVALID
拒绝；检查具体 Schema 路径 /voices、maxItems 及 limit=128，未以任意
异常当作容量拒绝。首次执行器错误地从错误字符串寻找结构化错误码，
已改为读取 ProjectError.code 与诊断详情。源、Schema、宿主二进制及
实际生成夹具哈希前后核对；定向类型和 lint 通过。

这是预声明声音池边界，不是动态声音创建/抢占策略，也没有声音设备、
Player 窗口、信号输出或性能测量。声音输出消费者并发证据另见
[Studio 实际并发信号](ROUND-10-STUDIO-AUDIO-CONCURRENCY.md)。两份证据
不拼接为同一端到端制作旅程；P62-01 与 R10 1/15 保持未完成。
