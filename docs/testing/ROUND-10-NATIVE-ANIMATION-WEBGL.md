# R10 原生动画在 Electron WebGL 视口中的验证

2026-09-28。冻结合同：[R10-NATIVE-ANIMATION-WEBGL-v1.json](R10-NATIVE-ANIMATION-WEBGL-v1.json)。

检查使用独立隐藏 Electron BrowserWindow，直接运行 Studio 的生产
`drawWebGl3D`、资源键与纹理加载器。动画数据经真实资源预览 Worker 生成，
父进程核对生产依赖回执后交给渲染器；不使用简化的替代绘图实现。
输入是此前普通原生会话记录的 1/4/8 材质两角色快照，Tick 0/3/4/20。
未重启或替换用户的活动 Studio。

## 结果

`python -X utf8 scripts/check-r10-native-animation-webgl.py`：
`artifacts/r10-native-animation-webgl-v1/run-quzk0mx_/result.json` PASS。

- 实际图形设备：ANGLE / Intel Iris Xe / Direct3D11。窗口内 WebGL2
  无错误，12 帧均显示两个角色，Tick 0 与 20 有画面变化。
- 暂停角色左半画面在 Tick 3 与 4 逐像素一致。
- 每帧姿态采样始终 2 次；1/4/8 材质的复用次数分别为 0/6/14，未随
  材质部件增加角色采样次数。该计数只描述当前渲染调用，不代表时延资格。
- 与对应 Player 参考图比较：前景轮廓最低 IoU 0.999286（门槛 0.98），
  两角色前景质心最大偏差 0.02996 像素（门槛 1 像素）。前景识别与阈值
  在执行前冻结，未因结果调整。
- 已检查 8 材质 Tick 20 图像，两个中立蒙皮夹具完整可见。
- 定向严格 TypeScript 检查通过；报告记录源码、资源准备所用 Player
  检查器、输入文件与参考图片哈希，并在结束时核对未变。

## 边界

这是实际 Electron/WebGL 生产渲染器的隔离检查；没有挂载完整 React
EngineViewport 或操作 Studio shell，也没有在此进程中启动并连续消费
原生会话。输入事件、场景切换、异步加载 UI、设备丢失和长时运行仍须
对应产品旅程验证。Player 参考来自已记录修订，比较证明本组快照与
资源的画面兼容，不追认所有此前证据为当前修订通过。

高级动画子集、动态生命周期及性能资格仍未完成。P61-03 未勾选，R10
继续 1/15。
