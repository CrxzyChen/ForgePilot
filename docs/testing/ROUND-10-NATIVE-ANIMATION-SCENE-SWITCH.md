# R10 原生动画实际场景切换链路

合同：[R10-NATIVE-ANIMATION-SCENE-SWITCH-v1.json](R10-NATIVE-ANIMATION-SCENE-SWITCH-v1.json)。

在跨场景资源解析修复之后，本检查使用可完整准入的双场景项目：入口
只有相机，次级场景具有两角色及 1/4/8 个材质部件。入口不声明次级网格
或动画，不使用上轮故意写入错误哈希的元数据夹具。

通过生产 `prepareNativePlayerPackage` 准入场景与资源闭包，再通过
`NativeStudioRuntime` 的普通控制命令驱动真实原生 Worker：启动、带会话
和代际校验的切换、单步、重启、返回入口。预览输入直接来自切换后的
运行快照，未以手工快照替代切换结果。

## 验证

`python -X utf8 scripts/check-r10-native-animation-scene-switch.py`：
`artifacts/r10-native-animation-scene-switch-v1/run-x8xqpw5u/result.json` PASS。

- 当前源码的 debug 原生宿主和 Player 检查器依次构建成功；运行前后
  源码及二进制哈希一致，报告保存检查日志。
- 三种材质规模均通过完整包准备；入口无网格，切换后 Tick 0/3/4/20
  的 payload 与确定性动画参考精确一致，重启到 Tick 3 仍一致。
- 切换后的 13 个独立资源通过静态模型准备及真实动画预览子进程；
  父进程验证回执，回执包含选中次级清单。
- 上一代会话的切换请求拒绝；未知场景切换失败时，会话 ID、代际、
  Tick 和原画面 payload 保持不变。
- 切回入口后及继续单步均恢复无网格画面数据，未残留上一场景对象。
- 定向严格 TypeScript 检查通过。

初次运行 `run-4edcd_6x` 因复用的旧夹具没有 `settings/project.json`
而失败；夹具补入普通 60Hz 设置及空输入声明后完整重跑。生产逻辑未
为该夹具放宽准入，也未新增游戏专用分支。

此证据覆盖原生控制、场景替换与资源预览准备，不覆盖完整 Electron
shell、GPU 资源释放、物理输入、取消竞态或性能资格。P61-03 仍未验收，
R10 保持 1/15；这些边界不能由本轮 PASS 推断完成。
