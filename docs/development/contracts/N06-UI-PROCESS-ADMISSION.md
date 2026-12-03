# N06 原生 UI 进程准入隔离

身份：`engine-ui-process-admission/1`，2026-10-17，实施前冻结。

失败基线：`artifacts/engine-functional/R16/studio-audio-journey-capture/run-VATK3S/result.json`。
其有界原始观测位于 `artifacts/engine-functional/r16-studio-audio-journey/run-eLSHTV/`。
CPU 采样将调度停顿窗口定位到 UI2 openWithResources 的同步 Windows spawn；
同窗采样约 98 ms，主事件循环间隔约 116 ms，原 100 ms 欠账限制触发。
这是具体失败样本的定位，不宣称所有历史失败都有同一原因。

- UI2 默认进程创建及管道 I/O 移到专属 Worker；主线程继续拥有原协议校验、
  有界请求队列、资源品牌、修订和发布。显式注入测试 transport 保持原行为。
- 不修改 Tick、欠账、超时或请求容量。保持 UI2 8 MiB 帧上限与 64 KiB
  stderr 上限；Worker 输出须背压，不把无界数据队列转移到 MessagePort。
- 退出/取消必须等待真实子进程终结，之后终结 Worker；启动失败、旧消息、
  超时和半开会话保持失败终结，不能假报可继续或已经退休。
- 源码执行和隔离 Electron 构建均交付固定 Worker 入口，禁止由项目选择
  Worker 代码或可执行文件。仅可信宿主提供现有后端路径。
- 回归覆盖真实 UI2 请求、启动失败、在途取消、输出边界和连续调度；最后
  重跑普通 Workbench 音频旅程。保存原失败，不把短功能成功写成 N08 资格。
