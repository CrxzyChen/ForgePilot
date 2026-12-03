# N12-08：2D 导航与有界局部避障

状态：DONE（来源限定功能验收）。用户于2026-11-13授权继续N12-08；计划修订82、当前源码、断言及失败基线冻结在 `artifacts/engine-product/N12/navigation-before-01`。本项不推进性能N08-09、设备矩阵或跨平台交付资格。

## 所有者与调用

Navigation Server独占地图、路径请求/mesh代际、跟随进度和有界避障工作区；不读取World，不调用Physics，不持设备或时钟。World Systems持代理到刚体的语义绑定、写权限、冷源恢复定义与待提交目标/障碍意图。NavigationSystem在固定Tick读取实际物理锚点，向Server请求路径/避障，再交PhysicsSystem统一提交；Physics Server做最终碰撞修正，Runtime负责失败隔离、暂停、存档组合及候选安装。Presentation只消费结果，Platform无导航职责。

## 新合同与有限子集

- 显式 `native-scene-navigation/2` 与 `native-navigation/3` 选择2D地图及可选有界避障；旧选择/1与源/1、/2保持原3D准入和行为。新能力独立声明，不把后端潜在功能算作支持。
- 2D输入是真正的XY世界坐标，Server内部才映射到复用网格的XZ平面；不使用像素、显示层或隐藏高度作为公共输入。地图为有限简单多边形及严格位于内部、互不相交的洞，最多128顶点、16多边形；拒绝自交、退化、接触/重叠轮廓。区域层1–15映射为导航过滤位，与物理碰撞组及渲染层无关；未选择的层不提供路径。
- 3D继续复用现有网格、区域驻留与静态步行portal。2D离散岛之间不自动连通；任意跳跃、爬梯、传送、动态跨层连接和战术编队不在本次支持子集，非法或未支持的选择显式拒绝。
- 避障是有界、确定顺序的平面速度采样，不宣称最优解或无限人群。沿用最多128代理，邻居上限16、每代理固定候选预算、障碍上限16；饱和报告必须可读。静止/取消代理仍可作为邻居，实际碰撞由Physics兜底。3D处理水平XZ并按高度隔离，2D处理XY；不扫描任意World对象。
- 输出绑定Server实例、mesh/request代际和固定Tick，不跨Tick保存或异步消费。暂停没有导航推进；恢复重建新上下文，分区清退不得保留后端引用。规划预算耗尽及持续堵塞沿用明确终态，禁止无限Searching/Moving。
- 新2D物理运动仅支持居中的非传感器运动学圆形，使用有界扫掠/滑动并复用原共享256命令队列。3D胶囊继续原角色控制器。导航不能直接改组件或以避障替代碰撞求解。
- 冷存档保留路径/进度和来源合同；避障的临时输出不入档。新版本包装显式校验2D/避障选择，原导航存档策略不放宽。失败不承诺外部I/O回滚。

## 实施与验收顺序

1. Server增加2D地图准入/查询/坐标转换及避障、饱和和结果有效期；复用既有寻路/区域/障碍算法。
2. Physics增加2D有限扫掠；World Systems收敛3D专用绑定与提交分支，接入显式新源、Schema、Compiler、唯一SDK与能力发现。
3. 中立带洞地图、交叉行走、窄门、运动障碍、取消/改目标；越权、旧结果、预算/持续堵塞、暂停/存读和分区退出反例。原路径与恢复断言全部保留。
4. 完整Rust、ADR0029、分层、原51项每Host及新增普通Player/Studio场景。实际失败/忽略保留；最后更新唯一计划、架构文档与镜像。

基础合同满足后方可标记DONE；规模、吞吐、帧率、实体设备与其他目标平台均另行验收。

## 已落地的模块与退役路径

| 模块 | 职责与状态 | 下游调用／禁止项 |
| --- | --- | --- |
| `studio/compiler/native-navigation-selected.ts`、新源Schema | 冷准入：维度、地图拓扑、层、身体类型、预算与显式版本 | 生成声明；不求解运动、不以能力发现替代执行 |
| `servers/navigation/map2d.rs` | XY简单轮廓/洞验证、冷三角化、坐标投影、2D查询结果 | 复用现有mesh/分区/路径算法；不持Physics或World |
| `servers/navigation/avoidance.rs`、`steering.rs` | 有界邻居/候选、饱和统计、实例/帧/Tick/mesh/token有效期；每驻留mesh复用表面查询 | 输出建议位移，沿可走表面滑动；不提交位置 |
| `servers/navigation/extensions.rs` | `native-navigation-selected-save/1`绑定map源hash及避障选择 | 保留旧单网格/区域存档验证；瞬时输出不入档 |
| `systems/navigation.rs`、`navigation/physics_port.rs` | 冷源定义、agent→body绑定、实际锚点、意图/已提交观察；同一运行阶段适配2D/3D | 共享Physics的256命令预算，最终求解交Physics |
| `systems/navigation_binding.rs`、`navigation/checkpoint.rs` | 唯一SDK作用域/权限/提交可见性；组合恢复与快照核对 | 新driver-save/2明确选源；旧/1保持旧规则 |
| `servers/physics/planar.rs`、`systems/physics.rs` | 2D居中运动学圆形的扫掠与最多3次滑动，碰撞组、最终pose和计数归Physics | 沿用原命令提交/失败隔离；没有第二套World位置状态 |
| Application／Platform／Presentation | Application准入能力档案；Runtime持Tick/暂停/失败/存档安装；Presentation消费提交状态 | Platform没有导航/邻居/路径状态；不增加设备端导航实现 |

旧NavigationSystem中仅匹配`PhysicsSystem::Three`的运行循环和内联角色命令入队已替换为统一语义端口；旧2D空角色队列分支由Physics实际扫掠提交替换，原空队列断言保留在消费后。没有保留另一套目标/路径/位移写回流程。原3D源、SDK和存档入口是保留的版本合同，继续使用相同Server，不是遗留实现。

## 有界成本和限制

2D地图最多16多边形、128总顶点；每环3–64顶点、每多边形8洞。冷三角化仍受4096顶点/8192三角形以及原Recast栅格预算约束。地图层1–15，代理过滤为15位掩码；禁止重叠/嵌套层、接触轮廓和未声明连接。

每次避障最多128代理，空间网格最多128条目；单代理邻居候选最多128，取最近最多16个，固定34速度候选；16个已声明障碍。邻居饱和时停止并报告`saturated`，不把截断当作空旷。表面查询复用每mesh缓存，访问数组32个polygon；超限停止。区域每次避障批最多冷载入1个mesh，已有path advance仍最多1个；存在活动切片查询时禁止为避障淘汰其mesh。未能载入或地图约束造成的调整在`mapLimited`中可见。所有预算是工作上界，不是吞吐或帧率验收。

首次带洞实际运动测试暴露了直线裁剪在拐角处堵塞的问题；实现已改成沿可走表面滑动，复用同一缓存查询。最终仍由Physics处理真实碰撞；无法通过的窄门按原`NAV_FOLLOW_BLOCKED`终结。没有最优人群、ORCA、自动让路调度或任意门宽通行保证。

新SDK为可选`navigate2d`、`cancelNavigation2d`、`readNavigation2d`、`updateNavigationObstacles2d`、`readNavigationMap2d`和`readNavigationAvoidance`；2D输入/障碍/观察均为XY，不接受第三个隐藏高度。后者提供前一提交Tick的有限统计，不提供可跨Tick重用的运动结果。旧3D方法的维度与原签名不变。

## 最终验收

证据：`artifacts/engine-product/N12/navigation-acceptance-01/acceptance.json`。完整Rust 1729通过／0失败／222原忽略；Interaction23；ADR0029原8组28项；分层29包／271负控；原普通Player、Studio各51项及新增4条2D/3D真实场景通过。原2876 Rust声明／17078断言及70 TS测试文件完整保留；4 TS错误、GPU7通过/1历史阴影断言失败保持原分类。

本轮新增窄门测试最初被原有初始pose一致性检查拒绝，原因是测试源中不可精确表示的小数；改为精确二进制坐标后验证真实窄门阻挡与原堵塞终态，未放宽准入或通行断言。旧mesh结果在障碍重规划后、旧request在取消/改目标后均拒绝；实例恢复、分区清退和普通暂停也有独立反例/实际路径证据。

性能入口仍为N08-09；实体设备、Linux/macOS及后续平台资格不由本次功能通过推出。下一规划项N12-09尚未启动。
