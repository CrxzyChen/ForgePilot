# P36 原生框选与多选变换性能进展

状态：历史增量记录；后续已完成 P36-05 验收，见 [正式验收记录](P36-05-ACCEPTANCE.md)。下文保留当时测量及复验安排，不作为最新状态。
执行者：实现 Agent 自动化验证，不是独立人类观察或内置 Copilot 制作。

## 实际执行

`npm run check:p36:model-editor` 退出 0，日志
`artifacts/r6-p36-box-feedback-recheck.log`。原始报告、截图与 Chromium
trace 位于 `artifacts/p36-model-document-ui-LQZvOv/`。已查看
`model-box-native-performance.png`，250 部件均选中，真实球体网格及
100000 三角面状态可见。源文件保持已保存，框选不提交模型修改。

参考机器：Intel i7-12700H，20 逻辑处理器，约 16 GiB 内存；
Electron 44.1.1 / Chromium 152.0.7977.65。参考模型为 250 部件、
100000 三角面、16 材质，窗口 960×640、150% 缩放。

- 20 次原生框选，pointerup 到选中结果及下一 renderer 帧反馈 P95：32ms。
- 框选持续拖动：DrawFrame 间隔 P95 24.618ms；Display::FrameDisplayed 间隔 P95 24.311ms。
- 250 部件移动/旋转/缩放，输入处理到完整 WebGL 指令提交 P95：9.3 / 7.5 / 7.9ms。
- 三种变换的提交间隔、Chromium 绘制与展示间隔均通过 33ms P95 断言；原始数据见 `model-group-performance.json` 和各模式 trace。
- 同轮执行主题、键盘、960×640/150%、十次 GPU 资源释放、上下文丢失与 Worker 恢复、桌子制作等已有组合检查。

## 测量修正及边界

首次框选测试失败，日志 `artifacts/r6-p36-box-feedback-gate.log`。
缺失原生鼠标移入与帧同步导致没有检测到选框；补充画布命中断言、
移入及事件间同步后通过。没有为此修改产品代码或放宽性能阈值。

此前 FrameSubscriber 的回调帧率不是合适的 33ms 门禁依据：Electron
44.1.1 实现限制采样最高 30fps。测试已改用有 renderer PID 与起止标记的
Chromium trace，并检查缺失/歧义流及样本数量。它仍不是物理输入到
显示器出光的硬件延迟测量，也不保证其他设备性能或替代独立观察。

## 固定源码复验

已生成隔离快照，用户工作区及暂存区保持不变：

- `artifacts/r5-release-source-UGicFZ/SOURCE-SNAPSHOT.json`
- commit：`f58b43ce6bfe40e4145c53a466ccb144f8144124`
- 内容 SHA-256：`3242e2543b20d7b90eb59d68565d494809aa31999f6d437de5f0650b62c32852`
- 1459 个源码文件。

正在顺序执行 npm ci、内核构建、P36 组合检查、npm run check。
对应日志为同目录的 dependencies.log、native-build.log、p36-editor.log、
full-check.log。未完成项不声称通过；本进展记录在快照之后添加，不在该快照内。
