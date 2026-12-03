# P59-03 原生调度隔离实施

最新停顿窗口证据 `run-ziSwir` 及首次失败 `run-SQHfKG` 见
[窗口输入追踪](ROUND-10-NATIVE-WINDOW-INPUT-TRACE.md#真实窗口停顿与取消)。
修正诊断回调的已提交 Tick/待执行 Tick 偏移；真实按键在停顿内接受，取消
保留两条待处理输入、最终 Tick 119，正常退出。仅计正确性，不计时延资格。

当前原生窗口诊断增量见[窗口输入追踪](ROUND-10-NATIVE-WINDOW-INPUT-TRACE.md)：
真实 Windows 输入、两次单步、取消及正常退出通过，24 条追踪与 1,277 个输入
哈希已复核。仅计正确性证据，慢负载与输入到可见延迟资格仍未通过。

## 生产画布输入、满队列失焦与错误显示

后续订阅修正：Workbench 不再提取 onRuntimePublication 方法引用，而以
适配回调通过 workspace 对象调用；保留监听参数和取消订阅返回值。
此前 unbound-method 报错已消除，Workbench 与验证器 lint、定向 TypeScript
均通过。当前修订三轮生产画布回归及独立复核见
`artifacts/r10-workbench-canvas-release-v1/run-3wdong33/result.json`
和同目录 `verified-summary.json`：832 个输入哈希、位置、守恒计数、错误
文本及可见几何全部通过。以下先前运行及失败记录保留，不覆盖历史证据。

2026-09-29，新增 `R10-WORKBENCH-CANVAS-RELEASE-v1.json`，命令
`python -X utf8 scripts/check-r10-workbench-release.py --canvas`。
通过真实工具栏打开 Game，Chromium Right 按键经过 EngineViewport、Workbench
绑定映射、生产 preload/IPC 到原生宿主；只有填充 256 条拥塞输入使用 API。
DOM 焦点移到暂停按钮触发实际失焦释放，不直接调用组件回调。

首次有效旅程 `run-fjg0t3z0` 暴露真实缺陷：宿主已保留释放，Workbench 切换到
问题面板，却不显示错误；onError 只更新 App 状态，项目分支没有对应显示。
现已在 Workbench 保留当前会话最近一条输入错误，计入问题数量并展开面板；
复用现有问题行样式，可手动清除，重启后不显示旧会话错误，避免错误列表无界增长。
未改输入接受、释放或权威 Tick 语义。

当前证据 `artifacts/r10-workbench-canvas-release-v1/run-3zcz0dnx/result.json`，
同目录 `workbench.json`、三张错误截图及 `verified-summary.json`。
三轮排空/释放/后续 Tick 位置均 [2,2,2]，accepted=applied=258、rejected=1，
控制 pending=0、deferred=queued=1；迟到 keyUp 无新增输入，重新按下/释放后
位置为 3，accepted=applied=260。重启清除旧提示及最后一轮手动清除通过。
832 个输入哈希与原始计数、位置、错误文本和可见几何独立复核；第二轮
请求 960×640、实测内容区 960×641 的截图已目视确认错误换行、未越界。
独立复核最初对高度精确等于 640 的断言失败，已记录实际尺寸，不把该截图
称为精确 640 高度内容区证据。TypeScript（含 renderer 全局声明）
与新增验证器 lint 通过；Workbench lint 仍报订阅代码的 unbound-method，
不计该文件 lint 全通过。

保留测试准备失败 `run-ry9dusxw`（executeJavaScript 返回不可克隆的函数对象）；
修正返回值后才执行旅程。`run-rm3xtkqf` 行为通过但截图为旧帧；新增两帧等待
后 `run-3lq9y18k` 正常尺寸视觉通过，最终当前运行增加最小尺寸覆盖。
以上目录均在 `artifacts/r10-workbench-canvas-release-v1/`。
这是完整生产输入/错误处理正确性证据，仍非 OS 物理输入、时延、500ms 负载
或性能资格；P59-03 与 R10 总进度不提升为已验收。

## 生产 Workbench IPC 与状态发布验证

2026-09-29，`R10-WORKBENCH-RELEASE-v1.json` 通过隔离构建当前 Studio、
独立 userData 和复制的 512 drawable 中立项目验证生产 main/preload/IPC。
三轮均由渲染进程 API 注入输入；满队列释放的真实错误 details 保留
releaseControl=deferred，生产通知携带 pending=1，render.kind=reuse 且无
画面 payload。Workbench 状态栏由原增量订阅消费更新，没有注入命令返回快照。
排空/释放/后续 Tick 的位置为 [2,2,2]；accepted=applied=258、rejected=1、
queuePeak=256。重启后旧身份输入被拒绝，停止显示 stopped · Tick 0。

命令 `python -X utf8 scripts/check-r10-workbench-release.py`。
当前证据：`artifacts/r10-workbench-release-v1/run-h3mq81bm/result.json`，
同目录 workbench.json、构建/执行日志、截图及 verified-summary.json。
831 个列出的源码、隔离二进制和夹具输入哈希前后及独立复核一致；三轮原始
回执、位置、控制/输入计数均核对。首次 `run-1zf_1hbu` 的 DOM 检查通过，
但截图仍为前一帧，不能作为停止画面证据；验证器补充两帧绘制等待及截图前
状态断言后重新构建执行。当前截图已目视确认 stopped · Tick 0。
定向 TypeScript/lint 通过；未安装、打包或替换活动客户端。

这补齐生产 IPC 和 Workbench 状态消费链，不替代画布键盘回调到错误面板
的同一旅程、物理 OS 输入、延迟或性能资格；P59-03 仍 IN_PROGRESS。

## 实际 Electron 视口的满队列失焦

2026-09-29，`R10-NATIVE-ELECTRON-FULL-QUEUE-v1.json` 冻结实际 EngineViewport
与 Chromium 键盘事件检查。保持 Right 后填满 256 条已接受输入，将 DOM
焦点移到真实按钮；组件只发出一次释放。HTTP 测试适配器将真实拒绝回执
原样返回，渲染进程记录 NATIVE_INPUT_QUEUE_LIMIT / releaseControl=deferred，
不重试、不伪造接受，也不提前推进 Tick。旧帧排空时角色再移动 40px，
下一 Tick 应用框架保留的释放，随后一 Tick 仍静止；实际 Canvas 像素证实。
迟到 keyup 无额外输入，新按下/松开仍正常，最终权威位置 [5,0]。

命令 `node scripts/check-r10-native-render-electron.ts --full-queue`，三次通过：
`artifacts/r10-native-render-v1/electron-3rduWO/result.json`、
`electron-yZngxx/result.json`、`electron-S67CNL/result.json`（同一父目录）。
每轮渲染端尝试 8 次，拒绝 1 次；含队列填充与控制转交的 accepted=applied=264、
queuePeak=256，控制 pending=0/deferred=queued=1。原隐藏/静态对象检查保留。
`artifacts/r10-native-render-v1/full-queue-verified-summary.json` 独立核对原始
像素、回执、计数和列出的 11 个输入哈希；该清单不是完整传递依赖覆盖。
第一轮最终 PNG 已目视检查，黄金角色与青色静态物体可见，未出现隐藏物体。
定向严格 TypeScript/lint 通过，未修改生产代码。

这验证真实 Electron 组件通过测试 HTTP 桥的转发，不代表生产 Workbench
IPC/错误面板、Windows OS 输入、窗口失焦或 500ms 慢模拟时延资格。

## 待释放状态遇到 SDK 自动读档

2026-09-29，冻结 `R10-NATIVE-STUDIO-RELEASE-RESTORE-v1.json`；真实 mailbox/1
在 Tick 0 保存，确认保存后按住移动，接受 255 个移动事件和一个读档事件，
满队列时保留松键屏障。八 Tick 请求在自动世界替换处停止，不将剩余旧请求
套到新世界；新 session/generation、Tick 1、保存位置 x=0 均符合预期。
旧屏障 cancelled=1/pending=0，restore-sync 同步 move=0，随后两个 Tick
位置不变。旧身份输入被拒绝且审计不变；新按下/松开正常，存档哈希不变。

`node scripts/check-r10-native-studio-release-restore.ts` 三轮 PASS：
`artifacts/r10-native-studio-release-restore-v1/run-62kDHW/result.json`。
同目录 verified-summary.json 独立复核身份、控制状态、同步值、存档哈希、
审计守恒和列出的当前输入哈希。定向严格 TypeScript/lint 通过。
首次 `run-IsalBG` 因模板物理绑定包含未声明动作而在加载时失败；已明确
夹具仅绑定 move，不删除加载验证，保留该失败为夹具准备记录。

本轮未改生产实现，仅补齐自动读档与待释放控制组合证据。真实 Electron
满队列转发、OS 输入时延、变化动作目录及性能资格仍未由此证明。

## 释放屏障的多动作与场景替换边界

2026-09-29，`R10-NATIVE-STUDIO-RELEASE-MULTI-v1.json` 首次试图声明 257
个动作，项目加载即拒绝：`artifacts/r10-native-studio-release-multi-v1/run-x62QqD/result.json`。
这是夹具超出既有 256 动作声明上限，不是释放链路执行失败。v2 保留失败
记录并改为合法 256 动作及未声明动作拒绝，不放宽加载合同。

审查发现新增 held-action 扫描没有必要：全部动作本就经声明校验，释放屏障
按动作去重，因此至多 256 条。已移除每次物理按下时的冗余扫描；当前说明
为 `R10-NATIVE-STUDIO-RELEASE-CONTROL-v2.json`，公开控制版本仍为 /1。

命令 `node scripts/check-r10-native-studio-release-multi.ts` 三轮通过：
`artifacts/r10-native-studio-release-multi-v2/run-yFkS1a/result.json`。
256 个 number/boolean 动作，keyboard/pointer/gamepad 逆序释放两次，控制
pending/deferred 仍仅 256；automation 零值、显式 Tick 物理零值在满队列
时保持普通拒绝，不触发屏障。旧帧排空后按 ID 顺序释放，8 Tick 数量精确，
accepted/submitted/applied 均 768、queuePeak=256，后续新按下/释放正常。

`R10-NATIVE-STUDIO-RELEASE-WORLD-v1.json` 同轮覆盖带 256 条待释放控制的
手动场景替换：旧屏障取消，最新零意图通过 restore-sync 进入新会话，队列
仍至多 256；首 Tick 全部停止，旧会话输入拒绝且新会话计数不变。
独立复核见同目录 verified-summary.json，核对原始审计顺序、数量、身份、
控制状态和列出的当前输入哈希。定向严格 TypeScript/lint 通过；单动作
回归 `artifacts/r10-native-studio-full-queue-release-v1/run-Ip8GIM/result.json`
三次通过。本轮不含待释放时自动存档恢复、动作目录改变或 Electron/OS
满队列输入，亦非性能资格；P59-03 保持 IN_PROGRESS。

## 当前缺陷：Studio 满队列后丢失释放意图

2026-09-29，冻结 `R10-NATIVE-STUDIO-FULL-QUEUE-RELEASE-v1.json`。
真实共享 Studio 注册表及原生进程连续三次复现：先接受并应用键盘 move=1，
再填满 256 条输入；视口失焦所发的单次 move=0 被 NATIVE_INPUT_QUEUE_LIMIT
拒绝。排空后再推进两个 Tick，位置仍为 [2,3,4]，而预期是释放后停止。
`use-game-keyboard-input` 已清除本地 held 集合，Workbench 只报告错误，
因此不能依赖迟到 keyup 或每个游戏自行重试补救。

失败基线：`artifacts/r10-native-studio-full-queue-release-v1/run-oMsKhD/result.json`，
命令 `node scripts/check-r10-native-studio-full-queue-release.ts`，退出码 1。
三轮均 FAIL_HELD_INPUT；每轮已有 257 条输入全部 applied、释放 rejected=1，
已接受序号 2..257 保持连续，1039 个输入哈希独立复核一致。
这证明释放意图丢失，不是已接受输入被静默删除。定向严格 TypeScript 和 lint
通过；不是 Electron/OS 时延或完整调度资格。

修复已接入共享 Studio owner，版本合同为
`R10-NATIVE-STUDIO-RELEASE-CONTROL-v1.json`。满队列仍拒绝普通输入，
错误 details 明确 releaseControl=deferred；独立有界屏障保存已保持物理动作
的零值意图，重复释放合并，新输入不得越过。已有输入全部排空后，按稳定
动作 ID 顺序转成下一 Tick 的普通审计输入，权威队列上限仍为 256。
控制状态通过 summary.nativeReleaseControl 区分 pending/deferred/queued/cancelled；
queued 只表示转交输入队列，实际应用仍由 input audit 证明。

修复后 `artifacts/r10-native-studio-full-queue-release-v1/run-uTscXx/result.json`
三次 RELEASE_STATE_PASS，原位置序列变为 [2,2,2]；每轮 accepted=applied=258、
queuePeak=256。重复释放不增加 deferred，新按键被明确拒绝；屏障完成后新
按下/释放正常。8 Tick 请求保持精确数量，停止清除待释放控制，重启没有残留。
同目录 verified-summary.json 独立核对上述记录及当前输入哈希。
保持原 FAIL 报告，不将它覆盖成通过。

定向严格 TypeScript/lint 通过。当前回归：队列容量
`artifacts/r10-native-studio-input-capacity-v2/run-ilJD9B/result.json`，输入审计
`artifacts/r10-native-studio-input-audit-v2/run-BV2Ile/result.json`，存档输入
`artifacts/r10-native-persistence-input-v1/run-XRSUUK/result.json` 均通过。
仍需多动作边界、待释放时世界替换、真实 Electron 满队列及性能验证；不计
整个 P59-03 通过。宿主源码已变化，先前 CPU 方法锁与 v8 生命周期结果仅适用
原修订，不能自动赋予本修复性能资格。

## 当前视口卸载后的按键释放

2026-09-29 冻结 `R10-NATIVE-ELECTRON-UNMOUNT-v1.json`，扩展真实
EngineViewport → HTTP 测试桥 → Studio 注册表 → 原生运行时检查。
按住 Right 后通过 React 状态移除视口，恰好释放一次：Tick 6→7，角色
位置不变；重新挂载显示 Tick 7，迟到 keyup 不增加输入或 Tick。
重新按下/松开正常推进 Tick 8/9，角色只再移动 40px。每轮输入日志
精确为四组 press/release，最终权威位置 [4,0]；原焦点、静态对象和隐藏
对象检查保留。生产输入代码未修改。

命令：`node scripts/check-r10-native-render-electron.ts --unmount`。
三次独立通过：`artifacts/r10-native-render-v1/electron-hru7Ll/result.json`、
`electron-teQIQi/result.json`、`electron-umDpO6/result.json`（同一父目录）。
独立复核 `artifacts/r10-native-render-v1/unmount-verified-summary.json`
核对原始像素边界、Tick、输入顺序和报告明确列出的 7 个输入哈希。
哈希清单不是传递依赖全覆盖，不能扩展成当前全产品资格。

首次执行因新增组件 CSS 导入而在旧测试构建器处失败，尚未进入行为检查。
修复 esbuild 输出路径，分别提供 JS 与组件 CSS，不丢弃样式。
修复后的存档模式 `--persistence` 回归通过：
`artifacts/r10-native-render-v1/electron-lNeytA/result.json`。
定向严格 TypeScript、lint 和格式检查通过。
这补齐视口卸载/重新挂载正确性，不证明窗口失焦、文档隐藏、OS 输入时延、
完整 Workbench IPC、满队列释放或性能资格；P59-03 保持 IN_PROGRESS。

## Electron 默认消费迁移

主进程、preload和Workbench现已接入版本化发布通道，新增初次订阅/错配恢复
IPC；旧完整摘要API保留解码兼容。真实Electron边界的384条复用消息、故意
丢包恢复及取消订阅检查通过，见[迁移证据](ROUND-10-ELECTRON-RUNTIME-PUBLICATION.md)。
这是下述基础实现的后续进展；未将记录流测试称为完整实时Workbench或OS性能验收。

## 版本化发布通道基础实现（尚未迁移桌面消费者）

新增内部 `runtime-publication/1` 与注册表 `onRuntimePublication`。
订阅首次/会话或画面身份变化发送独立完整副本；同会话同代际、画面payload
身份未变且序号前进时只发送状态和快照头，携带精确baseSequence。
解码时拒绝缺少基线、会话/代际/基线序号不匹配的复用消息。旧onRuntimeUpdate
和显式snapshot保留独立深复制语义，新通道尚未接入Electron消费者。

实测 `node scripts/check-r10-native-input-publication.ts --publication`：
`artifacts/r10-native-input-publication-v2/run-S9M7XZ/result.json` PASS。
512对象、128输入、三轮各0次完整画面摘要复制、128条无payload复用消息；
模拟消息传递后解码状态与完整快照精确一致，基线缺失/错误拒绝。
定向严格TypeScript通过，源文件与二进制哈希前后匹配。

入口范围澄清：桌面物理输入原已使用queueRuntimeInput轻量回执。
上轮v1测量使用通用execute，所以同时计算了通知和命令完整快照两份。
本轮验证轻量入口加新订阅的组合；不能把新通道结果当作已迁移的桌面结果。
下一步必须迁移main/preload/renderer并验证实际消息和界面状态更新；旧通用
命令仍保留完整快照，原失败基线不改写成PASS。

## 输入发布的重复全画面复制：待修复基线

冻结 `R10-NATIVE-INPUT-PUBLICATION-v1.json`，真实注册表、原生宿主、
512个画面对象，暂停在Tick 1连续提交128次输入，重复三轮。
`node scripts/check-r10-native-input-publication.ts` 的证据为
`artifacts/r10-native-input-publication-v1/run-jVAeBn/result.json`：
**FAIL_WORK_BUDGET**，退出码1，correctness=PASS。

每轮128次通知但发生256次运行摘要深复制，每次携带512个未变化的
drawable，共131,072个条目复制。输入均保持queued，Tick及画面数据
未变；源文件/二进制哈希前后匹配。计数包装structuredClone后仍执行
原函数，不替换其语义；不把该计数解释为时延或完整Electron IPC成本。

当前两个出口都产生重复复制：注册表的onRuntimeUpdate通知，以及普通
命令返回快照。后续应以明确版本的增量/状态通知和输入回执接通实际
Studio消费者，保留旧快照的隔离语义、顺序、过期拒绝及显式全量读取。
不能只改其中一个出口就宣布输入路径不再有全量工作，也不能直接共享
可变副本或删除通知冒充优化。该失败仍待修复，不计验收完成。

夹具首次包含原场景额外装饰对象，数量断言为513而拒绝；随后明确只保留
相机和512个网格对象，再执行上述正式基线。定向严格TypeScript通过。

## 当前普通与存档推进的失败输入核对

冻结增量 `R10-NATIVE-STUDIO-INPUT-AUDIT-v2.json` 继承 v1 全部断言，
补齐普通 advanceSummary 与存档 advancePersistent 两条路径，各重复
三次真实失败批次。三个 Tick 在第二个 Tick 抛错时，只将第一个 Tick
的输入记为 applied，失败及未执行后缀两条保持 queued；停止后明确
记为 cancelled，且 accepted 守恒。审计逻辑没有为测试改动。

`node scripts/check-r10-native-studio-input-audit.ts`：
`artifacts/r10-native-studio-input-audit-v2/run-RRoJYJ/result.json` PASS。
原有顺序、256队列上限、4096事件环、重启身份、真实已提交回执的延迟
交付和丢失回执断言继续通过；定向严格 TypeScript 通过。
runner 现在在执行前后核对完整本地原生依赖、宿主和二进制哈希，并
记录 v1/v2 预期文件。旧 v1 报告的运行后哈希不追认为相同覆盖。

此证据是共享 Studio 命令的输入终态正确性，不是 OS 投递延迟、全部
取消竞态或性能资格。P59-03 保持 IN_PROGRESS。

## 真实慢模拟期间的 Studio 控制响应

冻结预期 `R10-NATIVE-STUDIO-SLOW-INPUT-v1.json`，执行
`npm run check:r10:studio-slow-input`。中立 512 对象/256 活跃系统夹具先
完成 Tick 0，再在 Tick 1 的真实 QuickJS 系统进入无限循环，使用已有
1 秒执行期限；没有用模拟回执或宿主睡眠代替原生负载。Windows 采样器
预热后核对原生进程 PID、启动身份和累计 CPU 时间，确认控制操作期间
原生推进仍未结束。三个预览分别启动原生进程，但共用同一 Node 检查进程。

证据 `artifacts/r10-native-studio-slow-input-v1/run-g3lfP9/result.json`
三次 PASS，源码及二进制哈希复核一致。推进待决 524.62–531.41ms，原生
进程累计 CPU 增量 515.63–531.25ms；每次另接受 255 条后续 Tick 输入，
第 257 条按总容量拒绝。单次入队最慢 0.104ms，容量拒绝最慢 0.526ms，
状态 trace 最慢 5.467ms，停止状态确认最慢 7.047ms，关闭完成最慢
14.757ms。停止后原生 PID 消失，待决推进拒绝；审计每次均为 accepted=256、
applied=0、cancelled=255、unconfirmed=1、queued=0、inFlight=0。

检查保留逐请求耗时、原始进程计数与各轮结果；失败轮显式记录 FAIL 及
异常，未运行轮单独计数。定向严格 TypeScript 和 lint 通过。
这是共享 Studio 命令控制层的开发态响应证据，不含真实 Electron 事件
派发、OS 输入、GPU 展示或 release 性能资格。进程累计 CPU 只证明负载
真实运行，不作为每 Tick CPU 预算证据；qualification 仍为 NOT_RUN。


## 工作区关闭后释放输入审计所有权

修复 StudioCommandRegistry.dispose：捕获原控制器并开始原有异步停止后，
注册表不再持有 nativeRuntime。打开工作区内的 runtime.stop 仍保留末次
审计供检查；关闭整个工作区则允许控制器和审计日志在清理完成后回收。
运行命令先检查工作区寿命，再读取后端选择，避免移除项目文件后绕过关闭
拒绝或重新创建控制器。只读 SDK 元数据发现的既有例外不变。

冻结预期 `R10-NATIVE-STUDIO-DISPOSAL-v1.json`。修复前
`artifacts/r10-native-studio-disposal-v1/run-YuSLqz/result.json` 为 FAIL：
保留三个已关闭注册表时，三个控制器和三个审计对象均仍可达。修复后
`artifacts/r10-native-studio-disposal-v1/run-HM9Lfs/result.json` 为 PASS：
每次真实原生预览接受并应用 1536 条输入、填满 4096 条审计环；普通停止
保留审计，工作区关闭后对象均回收。三次包含未先执行 runtime.stop 的直接
关闭；删除测试项目清单后，旧注册表继续返回 WORKSPACE_CLOSED。

命令 `npm run check:r10:studio-disposal` 使用 WeakRef 与测试进程强制 GC
检查引用所有权，不是 RSS 或 100 轮正式内存资格，也未给生产环境添加 GC。
共享 Studio/MCP 控制回归通过：
`artifacts/r10-native-studio-control-bNfRce/result.json`；定向严格类型和 lint
通过。P59-02/P59-03 的正式性能、生命周期与真实输入资格仍按各自档案验收。

## Studio 队列总上限对齐冻结档案

`native-studio-input-queue/2` 将此前未版本化的 1024 条总上限调整为冻结
档案已有的 256 条。总数包含未派发和已派发但尚未确认提交的输入；单 Tick
仍最多 256 条，目标仍限接下来 64 个未派发 Tick。跨 Tick 分散输入不能
绕过上限。拒绝新输入，不覆盖、合并或驱逐已接受事件；只有提交前缀确认后
释放相应容量。摘要通过 nativeInputPolicy 公布此限制，人工/MCP 同源。

修复前复现 `artifacts/r10-native-studio-input-capacity-v2/run-dK9IZk/capacity-observation.json`：
两个 Tick 各 128 条后，第三个 Tick 的第 257 条仍被接受；原始失败保留。
冻结预期 `R10-NATIVE-STUDIO-INPUT-CAPACITY-v2.json`；修复后证据
`artifacts/r10-native-studio-input-capacity-v2/run-8fktem/result.json`：跨 Tick
上限、迟到原生回执期间的容量、提交后复用、未来 Tick 边界和元数据隔离
通过。384 条累计接受输入最终为 256 条应用、128 条取消，队列峰值 256，
源码/二进制哈希一致。容量拒绝包含策略版本、限额、当前计数和目标 Tick。

审计、存档恢复和 Studio/MCP 回归分别通过：
`artifacts/r10-native-studio-input-audit-v1/run-Uglxja/result.json`、
`artifacts/r10-native-studio-save-control-v1/run-1xkAoO/result.json`、
`artifacts/r10-native-studio-control-h8uG2H/result.json`。定向严格 TypeScript
与 lint 通过。这是有意收紧宿主准入限制，未改变 guest SDK、输入排序或
检查点格式；不替代 500ms 组合场景、OS 输入和 release 时延资格。
下文 1024 上限为此前版本的历史记录，当前以本节策略为准。

## Studio 原生输入去向审计

新增 `native-studio-input-audit/1`。普通输入接受回执附带 auditId 和
inputSequence；同一次预览按序编号，重启建立新身份。审计不进入原生
InputAction、脚本状态或检查点。摘要只发布常量大小的计数；显式
`runtime.read_trace` 返回最多 4096 条环形日志及准确截断数，停止后仍可
读取最后一轮审计。日志记载宿主队列/回执观察，不是 OS 或 GPU 时间戳。

accepted = applied + cancelled + unconfirmed + queued + inFlight。
submitted 表示已向宿主派发，只有原生回执确认的提交前缀计 applied；失败
后缀恢复为 queued。停止前未派发输入明确取消；强制关闭使结果不可知的
在途输入计 unconfirmed，不能宣称从未执行。若真实回执在停止完成前到达，
仍解析其已提交前缀，修正旧审计后再返回停止结果，不改动新会话状态。
世界替换取消旧队列，并将宿主生成的按键同步记录为 restore-sync 新输入。

冻结预期为 `R10-NATIVE-STUDIO-INPUT-AUDIT-v1.json`，运行
`npm run check:r10:studio-input-audit`。证据：
`artifacts/r10-native-studio-input-audit-v1/run-lpSQjJ/result.json`，覆盖有界
日志及独立副本、顺序、容量拒绝、停止、重启、丢失回执、迟到回执及实际
失败 Tick 的提交前缀。真实原生进程执行，回执竞态用宿主受控延迟触发，
没有把该延迟当作 OS 响应时延测量。

共享 Studio/MCP 控制回归通过，停止摘要与停止后 trace 都能获得审计：
`artifacts/r10-native-studio-control-MKJPhP/result.json`。存档恢复取消/同步
断言通过，见 `artifacts/r10-native-studio-save-control-v1/run-NjPSad/result.json`。
定向严格 TypeScript 与 lint 通过。原有每 Tick 256、总待处理 1024 上限未变；
本项不证明冻结 256 容量性能档案、真实输入到呈现或完整 P59-03 通过。


## Windows 实际按键、单步与故障诊断

新增仅在`--native-debug-controls`下输出的JSON诊断：物理键及其动作映射，
控制/取消时的Tick、现有有界输入审计与当前呈现快照；普通运行不输出。
这些是显式调试时的同步观察，不用于时延资格，也不进入权威游戏状态。

`R10-NATIVE-OS-INPUT-v1.json`的方向键尝试未通过：computer-use的`Right`
实际被Winit识别成`Numpad6`，没有匹配`ArrowRight`。原始记录保留于
`artifacts/r10-native-os-input-v1/run-CSkNa4`及带键码日志的`run-cMPAzr`。
没有把Numpad6改映射成ArrowRight，也没有用Winit注入替代OS输入。

单独冻结的v2字母键案例通过一次实际Windows窗口流程：
`artifacts/r10-native-os-input-v2/run-kflhHd/result.json`。512对象/256活跃，
F6暂停时Tick1037、在途Tick1038完成；D按下/释放两条事件均以KeyD匹配，
按序接受、提交和应用。两次F7请求Tick为1038/1039，取消后Tick1040；
第一次单步将矩形x从0移至2，第二次不重复移动。取消确认2.3845ms，完成
7.1484ms，窗口保留并显示取消状态；实际截图`cancelled-window.png`已检查，
之后Alt+F4关闭、退出码0。此为单次开发版正确性证据，三轮重复、按住失焦、
方向键注入、500ms慢任务组合和release/GPU输入到可见资格仍未完成。

最初`run-7FyL6O`的测试脚本误把`inputEvents()`写成属性迭代，导致启动失败。
这同时暴露错误被退出期再次调度覆盖的问题：stderr只剩NATIVE_WORKER_UNAVAILABLE。
现已在Winit idle回调检查退出/致命错误状态，禁止后续工作覆盖根因。
冻结`R10-NATIVE-FAILURE-REPORT-v1.json`；三次独立真实窗口保留
SDK_SYSTEM_FAILED、fixture:movement及scripts/movement.ts，证据
`artifacts/r10-native-failure-report-v1/run-QRGpmG/result.json`。失败输入保留，
成功字母键夹具修正为调用方法。此修复不把P59-03或AI全流程计为完成。

13项native定向测试通过，7项既有资源/GPU测试仍ignored；开发构建及新增
脚本类型/lint检查通过。审计按最多4096条事件保留，调试输出只在明确操作时
生成，不是每Tick记录整个世界。
退出保护后的500ms等待、窗口投递、关闭及独立取消回归通过，证据
`artifacts/r10-native-worker-dispatch-v2/run-JQaLQZ/result.json`。

## 512对象真实窗口输入投递（2026-09-25）

冻结预期为`R10-NATIVE-INPUT-DELIVERY-v1.json`。三次独立开发版Player运行
通过，证据`artifacts/r10-native-input-delivery-v1/run-ltoZWk/result.json`。
512对象、256活跃系统，Tick121等待500ms期间投递257个Winit事件：256个
按序接受并在Tick122全部应用，第257个明确返回队列上限错误；无审计截断。
三轮最大接收时延分别为2.5812、2.8105、3.7824ms。最终位置消费值256，
三张实际GPU截图的金色矩形边界均为[900,480,1019,599]，中心与尺寸断言通过。
该测试是1920×1080开发版受控Winit事件，不是OS按键、720p发布档案或输入到
GPU可见时延资格。独立等待/关闭/取消回归亦通过，证据
`artifacts/r10-native-worker-dispatch-v2/run-TkgjW3/result.json`。P59-03仍未验收。

## 有界输入审计记录（2026-09-25）

窗口输入新增接受序号、提交/应用/取消计数及队列峰值；调试与探针模式保存
最多4096条事件，截断计数明确。失焦释放以独立来源记录，时间戳属于窗口侧
观察时间，不是guest时钟、GPU呈现时间或精确worker提交时间。序号不会进入
原生InputAction状态。

13项定向测试通过、7项既有GPU/资源测试ignored：258个接受序号逐个按序应用，
失焦释放不重复，取消帧与待处理队列数量守恒，日志容量与截断验证通过。
开发版构建及真实窗口等待/关闭/取消回归通过，证据为
`artifacts/r10-native-worker-dispatch-v2/run-uR7ujJ/result.json`及`unit-tests.json`。
该窗口探针没有注入玩法输入，不能替代OS输入及正常负载输入到画面的资格。
P59-03仍IN_PROGRESS。

## 独立取消定向验证通过（2026-09-25）

开发版Player编译成功；`cargo test -p ai-game-player --bin ai-game-player native_
--offline`为12通过、0失败、7项既有GPU/资源夹具测试ignored。新增用受控阻塞
证明取消确认不等待worker、未提交输入保留、取消帧输入进入明确回执；取消前
已提交回执仍可消费，空闲线程可退出。回收检查避免poll/线程退出竞争丢帧。

`node scripts/check-r10-native-worker-cancel.ts`通过，证据为
`artifacts/r10-native-worker-dispatch-v2/run-QMnH2e/result.json`及同目录
`unit-tests.json`。真实Winit窗口取消确认0.3372ms、完成2.9237ms；在途Tick
返回SDK_EXECUTION_CANCELLED，已提交Tick与呈现Tick均为120；150ms后验证
窗口和Renderer仍可用，之后才由测试结束窗口。完整500ms等待、四个有序
投递和关闭案例仍通过。该窗口取消案例没有输入；非空输入保留由定向测试
验证，不能据此声称完整输入应用日志或OS按键通过。

F8仅在显式`--native-debug-controls`下启用。取消后世界终止、窗口保留，
标题显示取消状态，F6/F7不能恢复该世界。P59-03仍需512对象release档案、
真实输入/呈现、完整接受与应用日志和过载验证，不计入完成项。

以下“待编译验证”段落为实现阶段记录，当前结果以上节证据为准。

## 独立取消实现中（待编译验证）

新增worker非阻塞request_cancel，关闭输入发送端以唤醒空闲worker；在途工作
通过取消句柄终止，并保留取消前已提交的回执。窗口的显式调试控制新增F8：
立即记录取消确认，异步轮询退出，保留最后已提交画面和未执行输入，取消后
拒绝新输入，窗口标题显示取消中/已取消。F6/F7不能重新启用已取消世界。
取消回执独立于暂停/单步回执，包含状态、Tick、耗时及待处理输入数量。

补充`--smoke-scheduling-cancel`与版本化探针
`R10-NATIVE-WORKER-CANCEL-v1.json`：真实Winit窗口在Tick120慢任务期间发出
独立取消，并于150ms后的事件验证窗口/Renderer仍存在、worker已回收及
已提交/呈现Tick不前进，随后才由测试退出窗口。运行器为
`scripts/check-r10-native-worker-cancel.ts`，保留原完整hold和close案例。
取消回收检查要求线程退出且在途回执已消费，避免poll与线程退出之间的竞争
丢弃已提交Tick。解析及运行器lint通过，编译/实际窗口执行仍NOT_RUN。

新增两个定向测试，分别以受控阻塞验证确认不等待worker、保留输入和画面，
以及取消与已提交回执的竞争和空闲线程退出。目前未运行，不构成通过证据。
v5生命周期实测仍在进行，为遵守不并行构建/基准测试的隔离要求，编译与运行
验证排在该实测终态之后。真实窗口独立取消、OS按键及完整P59-03资格仍待完成。

## 异常唤醒与慢任务关闭

worker输出通道现在由退出守卫持有：普通退出或panic均先断开回执通道，再
唤醒Winit，防止窗口读到Empty后永久睡眠。panic注入与既有顺序/关闭检查
通过（`cargo test -p ai-game-player --bin ai-game-player native_worker --offline`，
2项），故障返回NATIVE_WORKER_EXIT，join报告NATIVE_WORKER_PANIC。

新增测试选项`--smoke-scheduling-close`，要求原生smoke调度探针。在Tick120
的worker hold期间，四个10ms间隔事件后发起关闭，走与WindowEvent::CloseRequested
共享的关闭方法。先禁止继续调度、取消并join，再退出事件循环。计时分别记录
请求处理、worker完成，以及显式释放Renderer/Window/Audio后的总耗时。

`artifacts/r10-native-worker-dispatch-v1/run-St1fqT/result.json`通过：关闭时仍
有在途Tick，已提交Tick保持120；ack0.0345ms、worker1.9740ms、总计58.6453ms。
普通完整500ms hold与四次投递仍通过。首次关闭试运行仅计worker回收，保留
于`run-2P7nrt`，不能把其completedMs当作完整窗口清理时间。

这不是OS鼠标关闭操作或全部P59-03资格；独立cancel、真实键鼠、512对象档案
及输入接受/应用/呈现日志仍未完成。最新debug构建成功，无新增dead-code警告。

## 原生worker慢任务与真实窗口投递

`--smoke-scheduling-probe`现在对原生路径在worker的Tick120前注入500ms等待，
同时从独立发送线程向Winit投递四次事件。等待检查引擎取消句柄，不暴露游戏
时钟/延迟API。普通路径不注入等待；原有旧运行时探针保留其历史用途。
原生smoke只在hold完成且四回执齐全后计入目标帧数，避免在Tick120前提前退出。

新增`node scripts/check-r10-native-worker-dispatch.ts`，从中立2D项目走普通
开发构建并启动真实窗口。`artifacts/r10-native-worker-dispatch-v1/run-iyxuuI/result.json`
记录Tick120、hold500.0775ms，以及0.2810/0.1774/0.9116/0.1335ms事件投递延迟；
四个序号按序，窗口完成3帧。构建、定向类型及lint检查通过。

此为真实Winit事件投递的局部证据，不是512对象档案、OS键鼠、输入实际应用、
暂停/失焦/取消组合或输入到画面的完整资格。P59-03仍IN_PROGRESS。

最新增量：NativeSchedule已接入暂停/恢复/单步。暂停允许已在途Tick完成，
拒绝在其尚未完成时接受单步；单步待执行时拒绝重复请求。恢复只排除暂停
持续时间，保留暂停前已有时间债务；手动步进不把暂停期间墙钟时间算入追赶。
Player显式`--native-debug-controls`启用F6暂停/恢复、F7单步，默认不保留这些
键给调试器；操作结果记录nativeControlReceipt。两项定向测试通过，证据见
`artifacts/r10-native-pause-step-v1/result.json`。真实OS按键及500ms慢系统资格
尚未完成；以下早期记录中的待实现项以此增量说明为准。

状态：IN_PROGRESS，窗口事件循环已接入；冻结档案的完整交互及资格验证未完成。

## 已实现的底层边界

- `ExecutionCancellation` 是引擎持有的单向原子取消句柄，不进入游戏SDK或
  checkpoint。取消在QuickJS中断和Tick提交前检查；当前Tick通过原有事务路径
  撤销组件、结构、状态、随机和事件，返回SDK_EXECUTION_CANCELLED；会话需重建。
- `NativePlayerWorker` 在线程内部创建并持有VM。窗口侧提交一个有界输入帧，
  非阻塞poll读取已提交Tick；一个在途请求，第二次提交返回BUSY，不静默覆盖。
  超过256条输入拒绝。呈现仅在修订变化时生成，Value通过所有权移动跨线程，
  不进行JSON字符串往返。关闭先取消、断开通道，再join；重复关闭可用。
- Player窗口已使用worker。Winit收到模拟完成事件后读取已提交帧；等待中
  不执行脚本、不按毫秒轮询。接受一次Tick才移动调度时间，保留时间债务。
  窗口输入缓存最多256条，拒绝有计数及最近结构化回执；仅成功入队才更新
  按键/指针保持状态。完整输入接受/应用日志、暂停/单步、失焦释放、超载
  展示、500ms注入和真实窗口时限仍需完成。

## 验证

`artifacts/r10-native-cancellation-v1/result.json`记录命令与源码哈希。
执行层24项通过，包含在已有组件/状态/事件写入后取消并核对完整checkpoint
撤销、取消前不改变世界、取消句柄不污染新会话。测试以校验器同步证明写入
已发生，没有向冻结的guest globals注入测试接口。

Player线程宿主定向测试通过：8个Tick与直接原生执行逐帧比较，静态呈现不
重发，忙碌及257输入拒绝，重复关闭，运行无限循环时取消并join。这个测试的
局部关闭时间断言不能替代档案要求的真实窗口500ms慢系统输入/关闭测量。

本轮只构建debug测试，未替换P59-02内存v4实测锁定的release可执行文件。
P59-02仍为最早未完成验收项；此处提前实现其后续调度隔离所需的底层能力，
不据此跳过P59-02或计入任何完成项。

## 窗口接入验证

`cargo test -p ai-game-player --bin ai-game-player native_ --offline`：8项通过，
7项既有资源/GPU测试ignored。新增断言覆盖窗口侧慢脚本提交/轮询及时返回、
256/257条输入边界，以及捕获目标Tick精确停止；不是实际输入时延资格。
随后完成debug构建并运行`node scripts/check-r10-native-player.ts`，普通构建、
无Node PATH、三进程状态/投影比较及真实窗口通过。结果与源哈希见
`artifacts/r10-native-player-v1/run-eEUmD4/result.json`、`window-worker.json`；
`player.png`已目视确认两个矩形及背景，`smoke.txt`记录精确3Tick/3帧。

旧窗口线程hold探针在原生模式下明确返回NOT_IMPLEMENTED，不能当作worker
隔离的测量。原生stepTimings尚未采集，输出明确声明空数组不代表零开销。
本轮未重启用户Studio或发布安装包。内存v4仍运行，release文件未改动。

## 满队列失焦释放

原生窗口Focused(false)收集已保持的键盘/指针语义动作，清理物理保持状态。
若256条输入帧已满，以按动作ID合并的控制屏障保留释放；先提交已接受帧，
再按稳定ID顺序填充释放。新输入不能越过释放，重复失焦不会重复释放，
输入帧仍不超过256条。控制屏障只保存已保持动作集合，不复制输入帧。

定向`native_window_poll`测试通过：满队列前后内容不变、键鼠同动作去重、
重复失焦、恢复推进后角色仅再移动一次便停止、队列上限与非阻塞行为。
这尚非真实OS失焦事件测量；暂停/单步及完整慢系统档案仍未完成。

## Studio Game 视口焦点释放与恢复输入

Game 视口此前只有 keydown/keyup 转发，焦点离开后可能收不到 keyup。
新增 `use-game-keyboard-input.ts`，跟踪本视口按下的键，在控件失焦、窗口
失焦、文档隐藏及卸载时释放；迟到的 keyup 不重复发送。状态按视口保留，
不因存档恢复的新 session/generation 清空物理保持状态。窗口与卸载分支
尚未获得本门禁的单独覆盖。

`R10-NATIVE-ELECTRON-FOCUS-RESTORE-v1.json` 冻结定向预期；
`check-r10-native-render-electron.ts` 使用实际 EngineViewport、Chromium
输入事件、生产注册表和原生进程，核对焦点转移后只释放一次、角色停止。
`--persistence` 继续验证按住键加载后恢复 Tick 1、暂停保持、下一 Tick
移动 40px、松开后位置不变，以及槽位字节不变。状态、Canvas 像素和
截图分开核对，取像素前等待绘制提交，避免把 React 尚未绘制的旧画面
与新 Tick 混用。该测试通过 HTTP 测试桥接注册表，不代表完整 Workbench
IPC、Windows OS 输入、满队列释放或性能资格。

当前修订普通模式通过：`artifacts/r10-native-render-v1/electron-q3nFGM/result.json`。
恢复模式三次通过：`electron-vxkHmi`、`electron-FlS79F`、`electron-5oMmIn`
（同一父目录下各自的 `result.json`）。源码哈希及三张 PNG 的实际角色范围
复核见 `artifacts/r10-native-render-v1/focus-review-bxcfjgoq/result.json`。
定向 lint 和包含依赖的 TypeScript 检查通过；P59-03 仍为 IN_PROGRESS。
