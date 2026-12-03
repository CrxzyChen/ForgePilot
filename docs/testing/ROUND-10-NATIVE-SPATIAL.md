# R10 原生空间索引进度

P60-01 / ED-05：IN_PROGRESS，完整验收未完成。依赖 ED-02 的原生世界接口已可用于开发，但其生命周期与性能验收仍未通过。

## 已实现及证据

`crates/script-host/src/native_spatial.rs` 提供引擎拥有的动态包围盒树，
采用稳定语义 ID，支持三维 AABB 与退化 Z 的二维区域、射线和最近候选查询，
层过滤、启停/隐藏过滤与确定性排序。输出仅为包围盒候选，不代表精确物理或网格命中。

相同数据写入不更新，标志变化不重建空间包围盒；位置变化删除并重插单个叶子，
只修复相关祖先与旋转节点。删除回收槽位，容量为65536对象，单次最多256结果。
索引是可重建派生状态，内部槽位不作为公共身份。

冻结预期见 [R10-NATIVE-SPATIAL-INDEX-v1.json](R10-NATIVE-SPATIAL-INDEX-v1.json)。
执行 `cargo test -p ai-game-script-host --lib native_spatial --offline -- --nocapture`：
6项通过，证据为 `artifacts/r10-native-spatial-index-v1/run-20260925-122729/result.json`
及同目录 `output.txt`，输入哈希运行前后相符。

- 512对象、512次确定性变更：查询与独立线性几何参考一致；每次核对父指针、包围盒、树高和平衡、活动/回收槽位。
- 4096对象顺序插入：树高12；局部区域查询访问13节点、1叶子；清空重建复用槽位。
- 65536对象：超容量写入不改变状态，已有对象仍可更新，删除后可添加且不扩展槽位数组。
- 同距离排序、2D区域、平行及起点在盒内射线、过滤、删除、非法数值及结果上限均有断言。
- 三层层级夹具由测试显式提供变更后的世界包围盒，结果与全量重建一致；这不是引擎变换传播的验收证据。

## 成本与剩余工作

### 二维常驻世界接入

显式引擎构造入口 `ResidentComponents::with_spatial_index2d` 已接入真实组件与
层级事务。按启用的 `render:shape2d` 矩形和继承仿射矩阵计算包围盒，支持反射、
剪切及同对象多形状合并；对象有效启停/可见性进入过滤。空间层暂为固定掩码1，
不把渲染顺序误作空间层。此入口尚未由默认清单或脚本调用。

构造时建立索引；普通提交只处理变换差量、形状组件和对象元数据触及的ID。
越界检查在源事务提交前完成，失败后旧索引和旧变换仍保持，源数据可回滚。
提交时先删除后添加，避免容量满时对象替换需要额外槽位；关闭释放索引。
事务期间拒绝查询，读取语义明确为已提交状态；脚本回调内的公共查询语义仍需另行版本化接入。
构造修订初始为 `native-spatial2d/1`；脚本快照接入后提升至 `/2`，检查点执行接入维护该身份。

冻结预期见 [R10-NATIVE-SPATIAL-WORLD-v1.json](R10-NATIVE-SPATIAL-WORLD-v1.json)。
三个新增世界测试验证父移动的3项空间更新、空Tick零更新、独立四角变换参考、
源快照重建、隐藏继承、形状尺寸/开关、子树销毁、关闭、越界回滚和两种提交路径。
运行脚本宿主库回归：**112通过、0失败、6忽略**；忽略项是原有需外部夹具的动画测试，
未作为本轮通过项。原始输出与输入哈希位于
`artifacts/r10-native-spatial-world-v1/run-20260925-123059`，哈希前后核验一致。
这是二维组件世界集成证据，不是产品入口验收。

### 执行器检查点与宿主查询

显式空间世界现在生成版本5检查点，要求对象元数据并绑定空间语义修订；
旧版本3/4保持原身份。恢复先校验代码/模式/调度身份，再从组件和对象源状态重建
变换与空间树，最后恢复Tick并创建VM。检查点不存树节点或空间工作计数。
宿主可调用有界的区域、最近、射线查询和工作计数接口；结果独立于内部存储。
这些宿主接口尚不是脚本SDK、MCP或Player协议。

冻结预期见 [R10-NATIVE-SPATIAL-RESTORE-v1.json](R10-NATIVE-SPATIAL-RESTORE-v1.json)。
真实QuickJS运行5个Tick后序列化检查点并恢复到新VM，再运行5个Tick，检查
回执、检查点与三种查询一致；恢复空间更新计数为初始4，而非旧会话累计19。
另验证版本降级/升级、代码变化、缺少元数据、越界源数据拒绝，及脚本提交失败后的
源状态、变换和查询回滚。库回归为**115通过、0失败、6项原有外部夹具测试忽略**。
原始结果 `artifacts/r10-native-spatial-restore-v1/run-20260925-123322/result.json`
及同目录输出记录执行命令、源码输入哈希和前后哈希一致性。

ID索引使用有序表；单对象插入、移动或删除沿平衡树路径修复。
查询可剪枝，但高重叠区域仍可能访问全部对象，不承诺所有查询都是对数复杂度。
结果堆有界，区域结果按ID截取，最近与射线按距离再按ID截取。
公开工作计数记录更新、祖先重算、旋转以及查询访问量；上述数量不是参考机耗时或整帧性能资格。

脚本快照绑定已实现，详见[空间SDK合同](../design/R10-SPATIAL-SDK.md)。三个新增测试验证无JSON文本往返、结果隔离、严格参数、作用域失效/不复活、非空间世界不暴露接口、同Tick跨回调快照不变，以及恢复后的状态/回执一致。
树工作计数只留在宿主，避免派生树布局影响玩法确定性；冻结预期v2取代v1的计数暴露草案。
库回归118通过、0失败、6项原有外部夹具测试忽略，证据为
`artifacts/r10-native-spatial-sdk-v2/run-20260925-123629/result.json`及同目录输出，输入哈希前后相符。

显式`native-project/6`现已接入项目加载器、常规NativeProjectSession、恢复命令和
Player共用NativeProgram合同；模板SDK声明该可选函数，SDK/MCP发现按最低清单版本6分流。
`scripts/check-r10-native-spatial-project.ts`使用真实新建项目验证严格TS编译、空间查询、
渲染投影初始化、不同原生进程恢复及后续回执一致、模式不匹配原子拒绝、开发包保留空间模式。
结果为 `artifacts/r10-native-spatial-project-v1/run-mAV2xn/result.json`。
SDK发现/MCP/隔离bundle检查通过，证据 `artifacts/r10-native-sdk-description-v1/run-Cc4GiF/result.json`；
旧/5对象模型回归通过，证据 `artifacts/r10-native-object-world-v2/run-ABkc7t/result.json`。
脚本宿主库119通过、0失败、6项原有外部夹具测试忽略，包含共享编译程序空间模式与非法模式检查。
定向TypeScript与lint检查通过。首次新夹具缺少真实内建形状的必填shape字段，加载正确拒绝；
补齐rectangle字段后通过，未放宽引擎验证。

### 独立开发Player验证

使用普通开发构建服务输出可执行文件与包，复制到独立临时目录，仅保留System32的PATH。
三次独立Player进程各运行4Tick，空间查询生成的系统状态、版本5检查点和画面payload一致；
同源Studio NativeProjectSession运行4Tick后与Player精确一致。未知空间模式拒绝，
删除空间模式后原脚本因缺少查询API失败，不静默回退。

首次`run-FMgdiY`发现颜色精度差异：Studio规范化至12位小数，Player保留原浮点值。
已修复Player在变更对象颜色转换时采用相同精度，未修改权威状态或放宽精确比较。
补充所有256种字节通道与已知色值检查，Player相关10项测试通过；TypeScript/lint通过。

复跑证据为`artifacts/r10-native-spatial-player-v1/run-AV24lo/result.json`，
真实GPU窗口执行到Tick4、呈现3帧、报告3个drawable；`player.png`已人工检查，
蓝色静态矩形位于左侧，红色父对象与绿色子对象位于右侧，三者均可见。
图像为1920×1080开发窗口捕获，包含GPU回读；这不是720p参考机性能档案，
也不是无依赖干净机器或发布资格。失败记录和三次原始观察输出均保留。

### 原生三维变换基础

新增显式`ResidentComponents::with_transforms3d`与`core:transform3d`派生缓存。
局部变换采用度数欧拉角，T*Rz*Ry*Rx*S，世界矩阵为列主序3×4仿射矩阵；
父子组合保留剪切及反射，不退化为世界TRS逐项相乘。
二维/三维共用`transform_cache.rs`的增量层级传播、阶段计划和发布算法，
只遍历触及ID及受影响后代。两维阶段计划都验证成功后才能提交，失败不会发布其中一维。

版本6内部检查点绑定`native-transform3d/1`并从源状态重建三维缓存；这是检查点版本，
不是`native-project/6`清单。当前进程清单尚不选择三维模式，因此进程恢复明确拒绝
内部三维检查点。三维与当前二维空间模式暂不能组合，未将缺少三维消费的项目标为可用。

冻结预期`R10-NATIVE-TRANSFORM3D-v1.json`已执行：三层旋转/非均匀缩放层级与独立
逐点旋转参考在1e-10容差内一致；32次父移动各重算3项，静态分支不变；相同值写入
零重算；重挂父节点、组件禁用、销毁与源快照全量重建一致。1024层链迭代处理并通过
执行器恢复；溢出/重复变换失败保持二维及三维派生状态，回滚恢复源数据。

脚本宿主库**122通过、0失败、6项原有外部夹具测试忽略**，原生进程构建和Player编译
检查通过，证据`artifacts/r10-native-transform3d-v1/run-20260925-125009/result.json`。
共享缓存重构后，真实二维/6项目加载/脚本查询/跨进程恢复回归通过，证据
`artifacts/r10-native-spatial-project-v1/run-DiTGS4/result.json`。尚未运行新三维画面或性能资格。

### 三维查询体与快照接入

新增显式`with_spatial_index3d`，消费`spatial:bounds3d`局部min/max及u32层掩码。
每对象至多一个查询体；完整继承仿射矩阵将其转换为世界AABB，包含剪切、反射与偏心体。
它是显式查询体，不是物理碰撞体，也未宣称网格资源自动生成边界。源与世界包围盒均检查
有限数和1e9坐标范围；非法、重复和超范围数据在事务发布前拒绝。

三维索引使用同一空间核心及`querySpatialSnapshot`回调绑定；父移动、局部体/层变化、
组件启停、对象有效状态和销毁驱动增量更新。宿主通用查询按所选空间模型读取；
回调仍读取上一个整Tick提交的快照，不暴露树计数。内部检查点7绑定空间与三维变换修订，
恢复从源状态重建并继续执行。进程清单尚未提供三维模型选择，明确拒绝内部检查点6/7，
不能以内部SDK测试宣称普通项目已获得三维空间功能。

冻结`R10-NATIVE-SPATIAL3D-v1.json`的4项定向测试通过：独立八角点参考与全量重建、
父移动3项更新、空Tick零更新、层过滤/边界尺寸/禁用/隐藏/销毁、非法数据原子拒绝，
以及真实QuickJS写后快照与新VM恢复的后续回执/状态一致。
库回归**126通过、0失败、6项原有外部夹具测试忽略**；原生进程构建与Player编译通过。
证据`artifacts/r10-native-spatial3d-v1/run-20260925-125426/result.json`及同目录原始输出，
输入哈希前后核验一致。二维/6真实项目共享链路回归通过，见
`artifacts/r10-native-spatial-project-v1/run-SOJGnD/result.json`。

尚需完成三维项目/能力发现/呈现消费、资源自动边界接入、细化静态分支工作计数及适用性能测量。当前二维空间能力需要显式/6项目，默认预设仍为/3，
不增加R10完成分子，整项验收冻结状态继续保留NOT_FROZEN。


### 显式 /7 三维项目入口

当前公共入口已取代上节“内部模式”的限制：`native-project/7` 选择
`bounds3d-snapshot/1`，加载器、进程宿主和共享 NativeProgram 均安装三维变换
与查询体。能力发现按清单区分 builtin，新增 `data-and-spatial-3d` 范围；
旧版清单不接收三维 builtin。恢复严格匹配空间模型，拒绝错误恢复时保留原会话。

`R10-NATIVE-SPATIAL3D-PROJECT-v1.json` 首次执行在普通 Player 打包处失败：
现有呈现门禁只允许二维。失败报告保留在同名 v1 artifacts 目录。v2 将该
门禁改为明确拒绝断言，只验证公共无画面运行入口；三维打包成功仍是未实现项，
不以此缩小 P60/P61 的最终要求。

v2 实测通过：四对象（三级层级加静态对象）、真实 TS 类型编译与 QuickJS 查询、
沿 Z 移动父节点的快照距离参考、三次独立进程恢复后 Tick 回执和检查点精确一致、
非法 min/max 与 u32 层拒绝、旧清单拒绝 builtin、错误空间模型恢复原子拒绝、
三维画面诊断与打包明确拒绝。源码/夹具/二进制哈希运行前后一致，证据：
`artifacts/r10-native-spatial3d-project-v2/run-6Af68C/result.json`。

宿主库 126 通过、0 失败、6 项原有外部夹具忽略；共享 NativeProgram 用例同时
执行二维和三维模型。原生进程构建、Player 编译、定向 TypeScript/lint 检查通过。
二维 /6 项目回归：`artifacts/r10-native-spatial-project-v1/run-na7SyW/result.json`；
SDK /2–/7 描述、MCP 一致性及隔离包检查：
`artifacts/r10-native-sdk-description-v1/run-PzKXdB/result.json`。
没有运行三维 Player 窗口或性能资格。下一步仍需三维呈现、资源自动边界与适用
工作计数/负载测量；P60-01 保持 IN_PROGRESS / NOT_FROZEN，R10 为 1/15。


### 三维矩阵观察传输与原子缓存

进一步补齐原生三维状态到 Studio 的通路：open/restore 返回三维世界矩阵，
原生 Tick 的三维矩阵增量进入独立派生缓存；`objectPresentation` 提供 `matrix3d`。
三维缓存和已有组件/元数据/二维矩阵共用整批原子发布边界，Node 不重新计算变换。
相关变化 ID 合并进呈现失效列表，为后续三维消费者提供正确更新输入。

冻结 `R10-NATIVE-TRANSFORM3D-PROJECTION-v1.json` 后执行：三级变换更新仅复制
3 项，静态项不复制，空 Tick 零复制；观察副本隔离；缺失/未知对象、重复矩阵、
长度错误、非有限及稀疏数组拒绝。批次后段非法时，前段组件新增、元数据改名、
变换及 Tick 都不发布。删除清除矩阵，错误模型增量拒绝，初始安装失败可重试。
证据：`artifacts/r10-native-transform3d-projection-v1/run-Is1mVo/result.json`。

真实 /7 项目补充初始、父移动、静态分支和三进程恢复后的观察矩阵精确断言，
通过：`artifacts/r10-native-spatial3d-project-v2/run-t2igDX/result.json`。
二维项目回归 `artifacts/r10-native-spatial-project-v1/run-dInHxX/result.json`、
整批组件投影回归 `artifacts/r10-native-projection-batch-v1/run-7xIVqi/result.json`、
对象初始投影 `artifacts/r10-native-object-init-v1/run-dchqBN/result.json` 通过。
原生进程构建及定向 TypeScript/lint 通过。没有重跑未改动的库全套测试，
没有验证三维渲染像素或性能资格。三维呈现/资源边界仍未完成，R10 继续为 1/15。

### 三维呈现消费者已接通

显式 /7 可选择原生 Camera3D、立方体与颜色/粗糙度材质。Studio 与嵌入式
Player 直接消费本项世界矩阵及增量，普通构建和三进程状态/画面数据一致性、
真实 GPU 窗口与 Electron 几何对比通过，详见
[原生三维呈现接入](ROUND-10-NATIVE-RENDER3D.md)。空间项目回归已冻结到 v3，
证据 `artifacts/r10-native-spatial3d-project-v3/run-H9E0Hj/result.json`。
资源自动边界、静态工作与代表负载性能资格仍未验收，不增加完成分子。
