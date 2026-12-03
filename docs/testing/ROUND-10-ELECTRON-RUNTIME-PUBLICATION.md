# R10 Electron 运行状态增量发布

## 刷新确认期间的恢复需求保留

冻结 `R10-PUBLICATION-REFRESH-OWNERSHIP-v2.json`，补测收到完整基线后、
刷新确认前再次发生错配，随后没有新消息的情形。旧实现丢失恢复需求，
失败基线 `artifacts/r10-publication-refresh-ownership-v2/run-gIaJOB/result.json`：
确认后仍只有1次请求，预期为2次。

订阅器现在合并待恢复需求，在已有请求结束后补发一次；有效消息清除需求，
取消订阅取消后续恢复，单纯请求拒绝不会自动无限重试。保留单请求所有权。

`node scripts/check-r10-publication-refresh-liveness.ts` 三轮通过：
`artifacts/r10-publication-refresh-ownership-v2/run-XTQlms/result.json`。
原v1回归 `artifacts/r10-publication-refresh-ownership-v1/run-cbhlAq/result.json`
及真实Electron记录流回归
`artifacts/r10-electron-runtime-publication-v1/run-fZ5qe4/result.json` 均通过。
严格TypeScript检查通过。覆盖暂停期间消息恢复活性，不是物理OS输入或时延
资格；没有新消息的独立刷新失败仍等待后续事件触发，不承诺断线自动重试。

## 刷新请求所有权修复

冻结 `R10-PUBLICATION-REFRESH-OWNERSHIP-v1.json`。确定性延迟刷新确认时，
旧订阅器在收到replace通知后提前清除了requested标记；再次错配会发起
第二个并发请求。失败基线为
`artifacts/r10-publication-refresh-ownership-v1/run-TS7ysO/result.json`，
请求数2而预期1。修复后只由请求finally释放标记，通知不改变请求所有权。

`node scripts/check-r10-publication-refresh-ownership.ts`：
`artifacts/r10-publication-refresh-ownership-v1/run-y6D3i5/result.json` PASS。
三轮均验证确认前不重叠、结束/拒绝后可重试、恢复后继续消费及取消订阅
不再触发发布/刷新。真实Electron记录流/丢包恢复回归
`artifacts/r10-electron-runtime-publication-v1/run-fJfQSN/result.json` PASS，
384条无payload复用消息、故意丢包后恢复及取消订阅仍通过。
源文件哈希一致，定向严格TypeScript通过；本修复不升级OS时延资格。

## 完整 Studio 默认链路验证

新增开发门禁 `R10-WORKBENCH-PUBLICATION-v1.json`，复用既有仅开发环境
启用的调度门禁入口，模式native-publication。隔离构建当前Studio到本轮
artifacts/app，独立userData与复制的项目，不替换活动客户端。

`python -X utf8 scripts/check-r10-workbench-publication.py`：
`artifacts/r10-workbench-publication-v1/run-tq8d7ajj/result.json` PASS。

实际生产main、preload、Workbench、编译Worker和原生执行参与三轮检查。
每轮512个drawable、128次轻量输入，128条通知都是reuse且没有payload，
回执序号连续且不携带工作区snapshot。单步后128条输入全部applied。
Workbench状态栏依次显示paused Tick 1、paused Tick 2、重启后的paused
Tick 1、停止后的stopped Tick 0；测试没有将命令返回快照写入React状态，
因此状态栏检查覆盖实际增量订阅消费。

保留workbench.json、独立构建/运行日志及workbench.png；已视觉检查停止后
的完整界面及状态栏。源文件/所用二进制执行前后哈希一致，门禁模块定向
严格TypeScript检查通过。构建只用于查看和测试，没有打包、安装或发布。

外部AI端口按既有门禁隔离，输入仍通过真实桌面API注入；未投递物理OS按键。
截图处于项目概览，未据此声明游戏视口像素、整帧延迟或性能资格通过。
P59-03及R10复合验收状态不变。下文测试桥和记录流是先前的分层证据。

## 实时原生会话补充验证

冻结 `R10-ELECTRON-LIVE-PUBLICATION-v1.json`，运行
`node scripts/check-r10-electron-live-publication.ts`：
`artifacts/r10-electron-live-publication-v1/run-3lVd1P/result.json` PASS。

独立Node宿主执行真实StudioCommandRegistry和原生会话，测试桥将其通知
即时送入隐藏Electron窗口的生产preload及订阅器。没有用记录流替代模拟。
512个画面对象，三轮各128次输入：每轮128条reuse且无payload，renderer
保留原payload引用，输入回执没有工作区snapshot。单步到Tick 2时128条
输入全部applied、queued归零且画面数据确实变化；重启后输入审计归零，
停止后renderSnapshot清除。宿主关闭会话、关闭空闲Worker后退出码0。
执行前后源文件和原生二进制哈希一致，定向严格TypeScript通过。

这里使用实际IPC和实时原生执行，但注册表放在测试拥有的Node进程，
Electron主进程是专用转发桥；未加载完整Workbench shell，也未投递物理
OS输入。不将其作为最终客户端、时延或性能资格。下面记录流的故意丢包
恢复证据仍保留其独立范围。

合同：[R10-ELECTRON-RUNTIME-PUBLICATION-v1.json](R10-ELECTRON-RUNTIME-PUBLICATION-v1.json)。

默认主进程订阅已改用 `onRuntimePublication`。生产 preload 提供原始版本化
消息接口，Workbench 使用共享订阅器，在 renderer 内保存基线并复用未变化
的画面payload。输入回执继续走原有 `queueRuntimeInput`，无需全工作区快照。
旧 `onRuntimeState` API 在 preload 内解码后提供完整摘要，保持兼容；旧通用
execute/snapshot 仍按原隔离语义返回完整副本，不声称其成本已经消失。

初次订阅通过新 refresh IPC 请求独立完整基线。复用消息的基线不匹配时，
丢弃该消息并请求完整基线；恢复期间不把旧世界拼到新状态上。取消订阅移除
监听器并清除基线。Workbench 的协议基线独立于命令结果中的工作区快照，
同会话同代际时不以较旧序号覆盖已展示状态。界面布局和视觉样式没有变更。

## 实测

`node scripts/check-r10-electron-runtime-publication.ts artifacts/r10-native-input-publication-v2/run-mWfBBa/stream.json`：
`artifacts/r10-electron-runtime-publication-v1/run-i6XYuu/result.json` PASS。

使用独立隐藏 Electron 窗口、生产 preload、真实 IPC/contextBridge 和
Workbench 使用的生产订阅器，重放真实注册表生成的三组512对象/128输入
消息。384条reuse消息均无payload；最终512个画面对象、128条排队输入
正确保留。故意丢弃一条消息后触发完整基线恢复；共3次refresh（初始化、
恢复、取消订阅后测试），取消订阅后回调数不再增长。renderer记录382次
payload引用复用。源文件与输入消息哈希执行前后匹配。

主进程/preload/订阅模块及Workbench分别定向严格TypeScript检查通过。
最初检查命令缺少renderer全局声明和dom.iterable；随后混合两种环境的
检查出现WebGL只读数组声明冲突，分开检查各入口后通过，不据首次失败
改动无关绘制代码。没有重启用户客户端或打包发布。

该测试覆盖真实Electron边界和生产消息消费逻辑，使用记录流代替实时
原生会话，不是完整Workbench交互旅程、OS输入延迟或整帧性能资格。
完整客户端的实时模拟/项目切换仍需对应验收；P59-03未完成，R10仍1/15。
