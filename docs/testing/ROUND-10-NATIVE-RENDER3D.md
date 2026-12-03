# R10 原生三维呈现接入

P61-04 / ED-11 与 P60-01 / ED-05：IN_PROGRESS。以下是已运行的基础呈现
切片，不是完整渲染、资源生命周期或性能资格通过。

## 已接通

显式 `native-project/7` 可选择 `render:camera3d`、`render:mesh3d` 和
`render:material`。旧清单拒绝这些原生 builtin，默认预设仍为 /3。
能力发现以 `data-and-3d-presentation` 返回当前范围及限制。

Studio 原生投影与独立 Player 消费同一 Rust 世界仿射矩阵；保留三级层级产生的
剪切、非均匀缩放和反射，相机使用完整逆矩阵。父节点改变时只转换受影响的有画面
后代；材质修改只转换对应对象，空 Tick 复用显示列表。相机、网格组件开关与对象
继承可见性进入增量路径。普通开发构建产生包含 /7 程序的独立 Player 包。

目前画面范围为立方体、颜色、介电材质粗糙度及透视相机。资源网格、材质资源引用、
贴图、其他基本体、半透明材质和灯光尚未接入，输入明确拒绝而非降级为立方体。
相机视场/裁剪范围、GPU 数值下溢/溢出、粗糙度及颜色校验在两端保持对应规则。
协议新增可选粗糙度；未指定的旧快照保持原有着色。

## 证据

冻结 `R10-NATIVE-RENDER3D-v1.json` 后运行：

- `artifacts/r10-native-render3d-v1/run-92vSZI/result.json`：普通项目初始化、
  真实 TS 编译、原生会话和开发构建通过。三个独立 Player 进程的检查点7与
  render payload 和 Studio 精确一致；隔离目录的 PATH 仅保留 System32，
  无 Node 运行依赖。真实 GPU 窗口执行到 Tick4 并捕获三网格画面。
- 转换计数为 `[4,4,6,7,7]`：初始化四个呈现对象；空 Tick 增量0，父移动2，
  单材质修改1，下一空 Tick0。全矩阵与原生观察精确比较通过。
- Studio 中故意写入非法粗糙度后，不将旧画面标成当前帧；修复后的下一 Tick
  恢复相同 payload。组件禁用/启用及父对象隐藏检查通过。此处仅证明 Studio
  的呈现恢复；独立 Player 当前仍将转换错误作为失败退出，不宣称其自动恢复。
- `artifacts/r10-native-render3d-webgl-v1/run-zDSErL/result.json`：隔离真实
  Electron 使用产品 `drawWebGl3D`，三个命中区域、无 GL 错误。同快照与 Player
  同分辨率比较，前景轮廓 IoU=0.998388（预先冻结下限0.98），交集52655、
  并集52740像素。两端捕获已人工查看。没有用轮廓一致替代完整着色效果资格。
- Rust `native_render3d` 定向测试通过：资源、透明、颜色、粗糙度、相机 FOV/
  近远平面及数值下溢拒绝，禁用网格不输出。构建、定向 TypeScript/lint 通过。

共享链路回归：

- 三维空间项目的冻结 v3 将历史 v2 的“打包必须拒绝”改为“空查询体场景可准备
  /7 包且渲染为空，不从查询体生成几何”；旧版失败与通过记录保留。
  `artifacts/r10-native-spatial3d-project-v3/run-H9E0Hj/result.json`。
- 二维项目：`artifacts/r10-native-spatial-project-v1/run-IcvADT/result.json`。
  二维独立 Player/GPU 窗口：`artifacts/r10-native-spatial-player-v1/run-ZNrkqJ/result.json`。
- SDK /2–/7 描述、MCP 一致性及隔离打包发现：
  `artifacts/r10-native-sdk-description-v1/run-ZvdjDw/result.json`。

## 仍需推进

资源驻留与失效、网格/材质/贴图导入产物、自动资源边界、动画、灯光/阴影、
透明子集与完整跨端效果仍需接入。普通默认模板、代表规模下 CPU/GPU/整帧及
生命周期预算、30分钟浸泡与最终独立交付未验收。R10 完成数仍为 1/15；
R8/R9 历史验收不变。
