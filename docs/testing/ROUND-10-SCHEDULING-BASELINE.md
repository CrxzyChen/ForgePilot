# R10 事件分发阻塞基线

2026-09-24 · 测量工具通过，分发预算三轮FAIL，完整输入资格NOT_RUN。

构建Release Player后运行：`node scripts/check-r10-scheduling-probe.mjs artifacts/r10-player-baseline-lbZMs1/static-world.player.json`。输入为512对象静态世界。`--smoke-scheduling-probe`只允许搭配有界实时smoke，不能搭配冻结Tick；默认关闭。没有增加游戏脚本时钟、延时API或修改玩法协议。

在首次达到Tick120后的模拟调用处停顿500ms；独立线程按10ms间隔发送4个Winit用户事件，使用同进程单调时钟记录发送到事件回调的时长。主循环恢复后仍按现有顺序推进模拟。最多保存4个回执，smoke保持原30秒超时及32帧边界。当前没有模拟工作线程，停顿发生在既有同步step调用处；未来迁移到工作线程后需要在同一模拟语义位置继续测量。

证据：`artifacts/r10-scheduling-probe-K0L4AG/result.json`与三轮原始报告。三轮回执序列均为1、2、3、4；最长分发延迟分别815.93ms、788.58ms、836.23ms，均超过100ms目标。500ms停顿后的step工作仍占用事件线程，因此分发延迟可超过停顿本身。工具不把预期性能失败包装成PASS：报告分别保存instrumentation=PASS、每轮dispatchBudgetResult=FAIL、qualification=NOT_RUN。

对照运行未启用钩子，恰执行2Tick，无停顿起点、无事件回执。无smoke时启用参数被拒绝。Release编译及执行器lint通过。

边界：Winit用户事件不是OS键鼠输入；尚未测输入接受/应用/呈现链、暂停单步、取消、关闭与队列容量。不能将这份调度分发证据当作P59-03或冻结档案slow-system-input的完整验收。后续必须保持这些缺项可见，而非仅用此探针转绿。
