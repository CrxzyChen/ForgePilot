# R10 原生 mixed 项目与跨端呈现

2026-09-28。状态：定向开发证据 PASS；复合项与性能资格未通过，R10 仍为
1/15。冻结合同为 [R10-NATIVE-MIXED-PROJECT-v1.json](R10-NATIVE-MIXED-PROJECT-v1.json)。

## 已接通的普通入口

新建 `empty`（含省略 preset）默认组合共享 `core:native-sdk-v2` 与
`core:native-mixed`，选择 `native-project/8`、mixed 场景。2D/3D 默认入口
仍分别为 `/3`、`/7`；显式 `runtimeSdk: legacy-v1` 保留旧后端，既有项目
不自动升级。缺失原生清单仍报错，不静默回退。

`/8` 经普通项目编译器选择 `mixed-spatial-snapshots/1` 和检查点 8。
对象层级、启停与可见性共享，二维和三维变换、相机及空间索引独立。
同一对象可含两种受支持的绘制组件，输出使用组件语义 ID。3D 先绘制，
2D 后覆盖，二维 layer 即使低于 -1000 也不能移到 3D 之前。同层原生
矩形按语义 ID 排序，结果不依赖 Scene 数组排列。

SDK 声明与真实 MCP 发现已说明 mixed 查询必须提供 `space` 并回显；
单空间 `/6`、`/7` 拒绝附加 `space`。`/8` 与 mixed Scene 必须匹配。
资源沿用显式目录；物理只能选择一个二维或三维求解器，角色 API 仅在
选中三维求解器时可用。没有双求解器、物理存档或原生游戏 UI 的新增承诺。

## 当前修订证据

以下命令均退出 0，报告均为 PASS；路径相对仓库根目录。

| 范围 | 命令 | 报告目录（含 result.json） |
| --- | --- | --- |
| 默认 mixed、增量与独立 Player | `node scripts/check-r10-native-render3d.ts --mixed --default-template` | `artifacts/r10-native-mixed-project-v1/run-XS3iYq` |
| mixed OBJ 目录与 GPU 驻留 | `node scripts/check-r10-native-render3d.ts --mixed --resources` | `artifacts/r10-native-mixed-mesh-v1/run-7EqoGD` |
| 普通 mixed 项目制作与构建 | `node scripts/check-r10-native-template.ts --mixed` | `artifacts/r10-native-template-mixed-v1/run-u9FeFA` |
| 2D 默认入口回归 | `node scripts/check-r10-native-template.ts` | `artifacts/r10-native-template-v1/run-2WYVm9` |
| 3D 默认入口回归 | `node scripts/check-r10-native-template.ts --3d` | `artifacts/r10-native-template-3d-v1/run-JZRrEg` |
| mixed 两种单求解器项目 | `node scripts/check-r10-physics-project.ts --mixed` | `artifacts/r10-mixed-physics-project-v1/run-CcA1fw` |
| 实际 EngineViewport 与 Player 画面 | `node scripts/check-r10-native-mixed-viewport.ts artifacts/r10-native-mixed-project-v1/run-XS3iYq` | `artifacts/r10-native-mixed-viewport-v1/run-NTXhaL` |
| 共享 Rust 回归 | `node scripts/check-r10-physics-source.ts` | `artifacts/r10-physics-source-v1/run-z6i9su` |
| 类型声明与真实 MCP 发现 | `node scripts/check-r10-native-sdk-description.ts` | `artifacts/r10-native-sdk-description-v2/run-NusFlZ` |

九份报告的源码、二进制、项目源及声明的构建产物共 2509 条哈希复核通过，
见 `run-XS3iYq/verified-summary.json`。该复核保留各报告实际测试范围；
不把此前修订的耗时或生命周期结果提升为当前资格。

混合绘制夹具包含三个继承变换的立方体及同对象的洋红色矩形。连续转换
累计计数为 `[4,4,6,7,7]`，空 Tick 保留 payload 身份且不增加转换次数。
覆盖父变换、启停/隐藏、销毁、错误恢复，以及三次新进程检查点与绘制
payload 一致。OBJ 在 Player 预热后无重复读取、解码或上传。

图像冻结阈值为几何与覆盖层 IoU 均不低于 0.98。当前几何交集/并集为
56919/57001，IoU 为 0.998561428746864；覆盖层为 10800/10800，IoU 为 1。
Player 与 Studio 中心像素均为洋红，最终 `player.png`、`studio.png` 已查看。
Studio 使用隔离 Electron 中的真实 EngineViewport，提供无资源夹具所需的
订阅接口，未替换渲染器。此证据不是完整 Workbench 或实际用户输入旅程，
也未证明 mixed OBJ 在 Studio 的 GPU 资源生命周期。

普通模板检查经过 Doctor、类型化脚本、场景/组件命令、自定义类型、输入、
重开、启动事务及无 Node PATH 的独立开发 Player。物理项目覆盖 35 个拒绝
场景以及查询、速度/冲量、角色、物理 Prefab 创建/销毁与复用，不含物理存档。
共享回归核心 37、宿主 221、进程适配器 7、Player 存档边界 5 通过，6 项
既有外部夹具忽略，未计入通过。另执行 Player `mixed_` 过滤测试：3 通过、
1 个 GPU 专项忽略，包含本次两个相机/排序回归；该忽略项不是本次图像证据。

## 发现、修复与保留边界

早期 `run-tsbBV3` 的状态/对象数量断言通过，但人工查看发现覆盖层偏到左下：
Player 把 primary 3D 相机误用于 2D 相机选择。现已按维度选相机，并加入
中心像素与实际跨端图像断言；该早期记录不能作为画面验收。最终复核还修正
同层矩形按源数组顺序绘制的差异，改为借用源记录按 layer/ID 排序，未克隆
组件数据。最初两个视口探针因缺少 workspace 订阅接口而卸载，属于测试壳
问题；保留失败记录，补齐所需接口后重跑。

完整 AI 制作/修复旅程、原生音频/UI、完整资源矩阵、真实窗口输入及代表
负载性能/生命周期仍须各自验收。开发构建图像、工作量计数和无 Node 运行
均不能替代这些条件；P59–P63 复合项状态不因本次增量改变。
