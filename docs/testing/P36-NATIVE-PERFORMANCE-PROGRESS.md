# P36 原生拖动性能门禁进展

执行者：实现 Agent；不是独立观察者验收。

新增 `studio/electron/model-performance-verification.ts`，随
`npm run check:p36:model-document-ui` 执行，使用临时项目的 250 部件、
100,000 三角面、16 材质模型。通过 Electron 原生鼠标事件连续 Orbit，
记录每个 renderer pointermove 到完整同步 WebGL 绘制指令提交的耗时，
以及持续拖动期间提交帧的间隔。报告保留原始样本和截图。

门限：至少 40 个输入事件、20 个提交帧；每个事件必须产生提交；反馈
P95 ≤ 100ms，提交间隔 P95 ≤ 33ms。测试期间临时拦截 drawArrays，结束
恢复原方法，不在产品协议中暴露 GPU 句柄，也不增加产品性能埋点。

测量边界：不包含硬件输入排队、GPU 执行、合成器和显示器呈现延迟。
该门禁只覆盖 Orbit；不能单独代表部件 Gizmo、框选、资源构建全链路
性能达标，也不能替代独立人的交互观察。

当前状态：类型检查、lint、Studio 主题合同和真实 Electron 门禁通过。
日志 `artifacts/r6-p36-axis-keyboard-ui.log`，原始报告
`artifacts/p36-model-document-ui-56loUG/model-native-performance.json`。
100 个原生事件、100 个提交帧，输入处理至提交 P95 为 0.9001ms，
连续拖动提交间隔 P95 为 20.7001ms。已查看 `model-performance.png`，
显示真实球体阵列而非占位网格，250 部件及 100000 三角面状态一致。

结果仅对应本机本轮 Orbit 样本，不代表硬件呈现延迟、跨设备性能或
其他交互性能。最新源码全量回归及其他拖动情形仍待完成，不勾选 P36-05。
