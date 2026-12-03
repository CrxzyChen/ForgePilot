# R10 普通项目动画投影与默认入口

2026-09-28。ED-10 / P61-03 开发证据，尚未完成该复合验收项。

冻结合同：
[受保护绑定](R10-NATIVE-ANIMATION-SKINS-v1.json)、
[两端投影](R10-NATIVE-ANIMATION-PROJECTION-v1.json)、
[默认入口](R10-NATIVE-ANIMATION-DEFAULT-v1.json)。

## 实现与成本

项目 `/7`、`/8` 可显式选择 `native-scene-animation/2`，用 source 指向
既有时钟源、skins 指向 `native-animation-skins/1`。编译器验证源哈希、
蒙皮与网格身份后生成 `render:animation`，并将绑定并入编译源
`native-animation-clocks/2`。这是派生数据，不修改作者场景文件。

原生宿主按完整源定义保护绑定：普通组件写入不能更改它，冷启动和恢复
均验证完整集合、启用状态及字段值。时钟源 `/1` 保持原有序列化与语义；
`/2` 必须有非空、有界绑定，显式 null、缺失时钟和重复地址均拒绝。

Studio 和 Player 冷启动建立时钟到网格的反向索引，生成含源哈希的
`1.8.0` 动画渲染绑定。控制命令只使受影响角色的部件重新转换；普通
播放通过快照 Tick 推进，不逐 Tick 改写时钟或重新转换所有网格。
默认 Studio 启动及场景切换改用 `presentation-components/2`；显式旧
`/1` 的过滤语义保持不变。

Electron 资源加载器将 `1.8.0` 源哈希纳入缓存键，播放状态不进入键。
源版本不符时在解码前报错；删除版本的迟到结果不会发布。该处检查覆盖
加载状态机，不能代替真实 Electron 窗口、资源设备生命周期或性能验收。

## 验证

最终运行：`artifacts/r10-native-animation-projection-v1/run-bvpv1z9z/result.json`
PASS。执行器：`scripts/check-r10-native-animation-projection.py`。

- 普通项目编译、SDK pause/resume/seek/speed、Studio direct/Worker
  与 Player 两实例 × 1/4/8 材质部件，推进 20 Tick。
- direct 和 Worker 在 Tick 5 保存恢复，Tick 0/3/4/20 的投影一致。
  每次控制只转换目标角色的 N 个部件；无控制 Tick 转换数为零。
- 默认 NativeStudioRuntime 通过公开命令启动、单步到 Tick 20、重启，
  关键 Tick 画面数据与 direct 相同。此项没有操作真实应用窗口。
- 实际 GPU 生成 24 张图像，两端逐像素一致；Tick 0 与 20 不同，暂停
  角色区域 Tick 3 与 4 一致。已检查 8 材质 Tick 20 图像，内容是中立
  蒙皮平面夹具，不是完整游戏或美术效果验收。
- Player 普通模块 10 个测试通过。宿主库 257 个通过、6 个忽略，二进制
  7 个通过、回放 1 个通过/1 个忽略、传输 2 个通过；宿主检查经 Cargo、
  源码和实际二进制哈希核对复用，来源链记录在报告中，不将忽略项计为通过。
- 资源加载回归覆盖版本键、状态复用、迟到响应取消和源不符拒绝。
- 夹具与加载回归的严格 TypeScript 检查通过。运行报告记录源码、二进制、
  全部生成输入及图像哈希，并核对执行期间没有变化。

## 未完成边界

### 后续 mixed 组合检查

2026-09-28，按 [R10-NATIVE-ANIMATION-MIXED-v1.json](R10-NATIVE-ANIMATION-MIXED-v1.json)
执行 `python -X utf8 scripts/check-r10-native-animation-projection.py artifacts/r10-native-animation-projection-v1/run-bvpv1z9z --mixed`。
结果 `artifacts/r10-native-animation-mixed-v1/run-ujbfyrjp/result.json` PASS。
同样两角色与 1/4/8 部件，改为普通 `/8` mixed 项目并加入独立 2D 相机
和洋红覆盖层。普通项目/Player 包编译程序一致，direct/Worker 的 Tick 5
恢复、默认启动/重启以及每 Tick 转换计数均通过；24 张 GPU 图像逐像素
一致，每张包含 52 个覆盖层像素。动画变化与暂停区域断言继续通过。
已检查 8 材质 Tick 20 图像，覆盖层及两个蒙皮夹具可见。
严格 TypeScript 检查通过；没有为 mixed 新增游戏特例或更改生产渲染代码。

这验证 mixed 数据和渲染组合，不等于真实 Electron 窗口操作或场景切换。

普通导出包依赖后续已完成定向验证，见[独立开发包证据](ROUND-10-NATIVE-ANIMATION-DELIVERY.md)。
尚未证明真实窗口预览/输入、场景切换矩阵、
动态绑定生命周期，以及混合/状态机/事件/根运动/挂点/IK
全部既有子集的原生普通项目接入。当前是静态绑定和基本播放控制路径。
完整帧、输入、内存和长期性能资格仍为 NOT_RUN。R10 保持 1/15。
