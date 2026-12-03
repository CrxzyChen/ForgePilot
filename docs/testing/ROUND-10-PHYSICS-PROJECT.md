# 普通项目的原生物理编译

状态：P61-01 实现切片，完整验收未完成。P59-02 的类型权限依赖同步推进，
R10 仍为 1/15；不把源码选择、无头执行或包编译视为完整游戏能力。

## 作者入口

### 2026-09-28 从静止开始的运动命令交付验证

冻结夹具 `R10-PHYSICS-MOTION-PROJECT-v1.json` 在普通 /6、/7 项目中增加
静止、速度、非零冲量三组对照。初始 x=0.1、速度为零、质量 2、重力与
阻尼为零；速度组仅 Tick 0 设 vx=1，冲量组仅 Tick 0 施加 Ix=2，静止组
不发送命令。120 Tick 后静止仍为 x≈0.1，两组运动均为 x≈2.1，容差
0.00002。这样实际运动依赖 SDK，不能用组件初速度掩盖命令未执行。

证据 `artifacts/r10-physics-project-v1/run-gTpWlV/result.json` 与同目录
`motion-verified-summary.json`。六份游戏脚本均通过严格类型检查；新增
12 个 native 会话和 6 个独立 Player 进程，1/8 Tick 分批与 Player 的
所有绑定变换记录精确一致。Player 的 PATH 无 Node。二维运动终点
2.10000849，三维为 2.10001087；静止对照均为 0.099999994，满足容差。
另行从原始作者场景、脚本、包、观察及日志复核质量/初速度、数值结果、
文件哈希和当前 306 个实现/二进制来源哈希。原有编译、查询、重力和
32 个拒绝案例保留，原夹具文件在新增案例后恢复。

这是无头运动交付检查；角色控制、真实窗口、完整求解器存档及性能资格
仍未完成，不计 P61-01 全项通过。

`scripts/native-runtime.json` 的 `/6` 选择二维，`/7` 选择三维。显式添加：

```json
"physics": {
  "version": "native-scene-physics/1",
  "dimension": "2d",
  "gravity": [0, -9.8],
  "capacity": 1024,
  "layers": [{"name": "default", "collidesWith": ["default"]}]
}
```

在 builtin_components 选择对应 transform、collider、rigidbody 类型；刚体可选，
没有刚体的碰撞对象为固定体。结构 Schema 在
`schemas/native-scene-physics.schema.json`；跨字段与场景语义由共享编译器验证。
未选择该能力的清单仍不接纳物理内置组件。发现接口只声明
`initial-scene-physics`，并展示以下限制。

- 每个初始物理对象必须启用、无父节点，且有一个启用的对应 transform、
  一个 collider、至多一个 rigidbody。禁用、复合、跨维度和孤立刚体明确拒绝。
- 正缩放作用于 size 和局部 offset；box 使用半尺寸，circle/sphere 要求最终
  各轴尺寸相同。半尺寸/半径为 0.001～1000，偏移各轴 ±1000。
- 三维还支持本地 Y 轴 capsule。size 是包含两端半球的总外尺寸；缩放后
  X/Z 直径必须相同，半径=X/2，直段半高=Y/2−半径，直段半高至少 0.001。
  延用上述尺寸和正缩放边界；扁平、椭圆截面及二维 capsule 拒绝。
- static、dynamic、kinematic 分别对应固定、动态、速度型运动学体。动态质量
  0.01～1000，重力倍率 ±1000、线性阻尼 0～1000、速度每轴 ±1000。
  非动态体要求质量/倍率/阻尼保留 1/0/0；固定体速度必须为零。
- 未提供材质字段的现有组件采用密度 1、恢复系数 0、摩擦 0.5。isTrigger
  对应传感器。层名排序后分配最多 32 位，双方 filter 都允许才碰撞。
- 物理体用对象语义 ID（最多 128 字节），无句柄外露。位姿只来自变换组件，
  通过内部 native-physics/3 规范化，原始源文件不被修改。

编译器生成 `native-engine-write-policy/2`：保护物理实例和绑定变换，并保留
两种物理类型，禁止 guest 通用写入、启停/移除以及 add/spawn/Prefab 创建。
这防止数据记录和求解器状态分离；运行中运动命令、角色及刚体生命周期
还需专用 SDK。只读 `queryPhysicsSnapshot` 已接入，见下节。
完整求解器保存尚未接通，physics 与 persistence 组合拒绝，
不能借助普通组件存档宣称物理恢复。

## 生命周期和成本

只在冷编译读取场景，成本 O(C + L² + B log B)，L≤32、B≤8192。
定义缓存沿用全部源依赖哈希失效，Tick 不重新编译、不做 Node 物理计算。
Studio 完整观察投影在打开/切入时分批读取绑定变换的规范值（每批≤256），
避免固定体或首帧仍显示规范化之前的值；不读完整检查点，也不改变 Tick。
普通 Tick 仍消费增量。Player 冷投影沿用执行世界有类型快照。

Player `--observe-runtime` 对物理世界返回 `native-player-observation/2` 标记、
组件观察、`checkpoint: null` 及 `checkpointStatus.code=SDK_PHYSICS_SAVE_UNAVAILABLE`。
无头观察不再强制要求可保存完整求解器；实际保存仍拒绝。非物理观察输出保留。

## 定向证据

冻结预期：[R10-PHYSICS-PROJECT-v1.json](R10-PHYSICS-PROJECT-v1.json)。
执行器：`node scripts/check-r10-physics-project.ts`。
报告：`artifacts/r10-physics-project-v1/run-TmuatJ/result.json`。

普通模板创建后显式升级 `/6` 和 `/7`，分别运行两个新原生进程及一个独立
开发 Player；无 Node PATH 的 Player 在 120 Tick 后与 1/8 Tick 分批的组件
状态精确一致。位置速度误差≤0.00002；独立重力案例误差≤0.05。覆盖小数初始
姿态、三维奇异点、缩放/偏移、传感器/层掩码及第 32 位、质量、写保护、
32 个非法配置拒绝。初始本地观察与原生观察相等，保存仍拒绝。

早期失败保留：`run-3ppqUu`/`run-oR6HHu` 记录冷投影键的 JSON 属性顺序差异
及测试工程管理器未关闭前一工程的问题。前者改用 object/component 元组键，
后者关闭测试工程后创建下一项目；未放宽位置或状态断言。

原有二维/三维空间项目与能力发现回归通过（分别为 `run-AgSb46`、
`run-lzw4T1`、`run-BtRQKc`）。Player `native_player::` 定向回归 22 通过、
1 个需要导出包的外部夹具忽略；日志与补充验证汇总在
`artifacts/r10-physics-project-followup-v1/`。源、二进制、测试项目和包内容
哈希分别记录，不能将开发版结果外推为 release 性能。

这不是窗口/图形、完整接触旅程、角色 SDK、完整物理存档或性能资格证据。
开发 Player 不代表发布构建；ED-08 和后续依赖仍保持 IN_PROGRESS。

## 只读物理 SDK

选中能力后，回调的 `ctx.queryPhysicsSnapshot` 提供 ray 与 overlap 两类请求；
未选中时不存在。类型声明要求先判断可选函数是否可用，并检查维度对应的
二元/三元向量。射线结果带 distance/point/normal，重叠结果只包含语义 body
和 transform 键。overlap 的 box 为轴对齐；旋转字段拒绝，不自动忽略。

所有脚本回调查询 Tick 开始时的同一原生状态；引擎物理阶段提交后，下一个
Tick 才能查询推进后的结果。返回数组、向量和键均独立；捕获的函数不能越过
回调生命周期。未知排除 ID、错维度、非有限数、非法形状/范围和命中溢出
明确拒绝。原生查询不会复制整个求解器、重建对象或生成完整保存检查点。

成本、上限和冻结预期见 [R10-PHYSICS-SDK-QUERY-v1.json](R10-PHYSICS-SDK-QUERY-v1.json)。
这是只读查询，不能替代运动、角色控制或动态刚体生命周期命令。

新增查询链路报告：`artifacts/r10-physics-project-v1/run-tdGcLp/result.json`。
普通项目脚本经严格类型检查后，在新原生进程及独立开发 Player 中实际查询
射线和轴对齐 box 重叠并验证 body/transform ID、过滤和 snapshotTick。
宿主几何/作用域/失败回滚及 SDK 发现证据见
[物理核心实施记录](ROUND-10-NATIVE-PHYSICS-CORE.md)。前一节的报告保留为
引入查询之前的编译入口证据，不能混作当前完整资格。

## 2026-09-28 普通项目角色 SDK 与 Player

普通 `/7` 场景使用已有 Transform3D、Collider3D 胶囊和运动学 RigidBody3D，
脚本通过 `moveCharacter` 提交意图、`readCharacterMovement` 读取前 Tick
修正与状态。项目源码经过严格 TypeScript 检查，由常规编译和打包入口
生成原生程序，没有手改内部物理程序。

五种对照各运行 120 Tick：静止、墙面滑移、起跳、20° 可行斜面、60°
不可行斜面。每种均使用两个新宿主进程（批次 1/8）及无 Node PATH 的
独立开发 Player；所有 Transform 观察精确一致。滑移终点 x=0.640044、
z=1.179014，墙前阻挡且沿墙前进；起跳 y=1.76 且下一 Tick 离地。
20° 斜面从 x=-1 前进到 -0.133102 并向上，60° 斜面 x=-1.000052，
未向不可行斜坡上穿行。具体容差和输入见冻结项目合同。

`R10-PHYSICS-CHARACTER-PROJECT-v2.json` 修正 v1 的接触列表假设：
返回的是该次求解报告的碰撞，不是持续接触集合。失败案例 Tick 86 仅
报告地面修正，位置仍在墙前；验收改为旅程内必须实际报告墙接触，并
保留原定最终位置、沿墙前进和未穿透界限。v1 和失败报告保留，没有把
失败改写为通过，也没有放宽轨迹界限。

正式定向报告：`artifacts/r10-physics-project-v1/run-DI2ACU/result.json`；
原生库报告：`artifacts/r10-physics-source-v1/run-46RZHe/result.json`。
`run-DI2ACU/character-delivery-verified.json` 独立复核三份报告共 638 条
来源哈希以及五种场景/脚本/包/Player 观察哈希和两端 Transform 一致性。
其中 SDK 发现报告为 `artifacts/r10-native-sdk-description-v2/run-mRF3X9/result.json`。

这是公开角色 SDK 的普通项目与无头 Player 执行证据，不等于真实窗口、
输入旅程或发布性能资格；动态物理生命周期、完整物理存档和后续复合
验收仍待完成，P61-01 保持 IN_PROGRESS。

## 2026-09-28 角色窗口、暂停与重放

新增 `scripts/check-r10-physics-character-window.ts`，按冻结合同
`R10-PHYSICS-CHARACTER-WINDOW-v1.json` 创建普通 `/7` 项目并开发打包。
运动学胶囊采用尺寸匹配的 OBJ 网格，地面、墙和相机走既有呈现入口。
不修改内部程序、不使用离屏图代替窗口帧，也不重启用户现有客户端。

当前报告 `artifacts/r10-physics-character-window-v1/run-7RSy1n/result.json`
通过；图像复核为同目录 `visual-review.json`，独立来源与结果复核为
`verified-summary.json`。Tick 1 与 120 的实际 Winit/wgpu 窗口各呈现
三帧并捕获 GPU 表面，均有三份可见网格。胶囊颜色区域中心从约
(822.44,550.58) 移动到 (1062.16,598.87)，画面完整，地面与墙可见；
宿主和 Player Tick 120 的呈现 payload 精确相同。每个窗口进程的
OBJ 读取、解码与 GPU 上传各一次，不以捕获帧耗时作为正常帧性能。

手动样板只向自有主窗口投递 Win32 消息。F6 暂停后允许一条在途 Tick
结束；F7 的已稳定观察 Tick 为 1、2、3、4。按住 D 时移动，释放后单步
不移动；恢复后继续推进，再暂停和取消，最终停在 Tick 64。四条输入
全部按序接受、提交和应用，拒绝/取消/截断计数为零。将这些已提交输入
按其真实 Tick 放入新 Player，最终呈现 payload 与窗口精确一致；自有
进程正常退出。诊断接收只在显式 debug-controls 下启用。

早期测试曾未打开宿主 render 投影、未关闭隔离 ProjectManager 的前一
项目，以及选中 Winit 辅助 HWND；均已修正测试驱动，失败产物保留。
此证据覆盖一个实际角色窗口和暂停/单步/恢复旅程，不证明物理键盘输入、
输入延迟、完整 Studio 窗口矩阵、发布性能或物理存档。P61-01 未勾选。

## 2026-09-28 物理对象销毁与画面同步

新增可选 `destroyPhysicsObject(objectId)`，由所选物理合同暴露给普通
`/6`、`/7` 项目。根对象须绑定刚体，系统 namespace 必须拥有整棵子树；
组件、对象图和引擎写权限在回调结束时一起移除，求解器在全部脚本成功后
才移除。查询仍读前一个已提交的求解器快照。同体运动/角色意图与删除
互斥，删除的每个刚体计入共享 256 条命令预算，子树最多 256 个对象。

引擎所有权采用常驻有序集合及受影响键的撤销日志；物理绑定采用常驻
有序映射和对象到刚体索引。删除不扫描/复制完整绑定世界，不再保留已
删除对象的移动写回键；没有移动对象时也不分配空写回批次。客体脚本失败
恢复组件/图/权限并丢弃删除命令，求解器阶段失败仍禁用会话，不宣称完整
求解器回滚。当时公开物理创建与完整存档尚未接入；创建后续进展见文末。

冻结合同为 `R10-ENGINE-STRUCTURAL-OWNERSHIP-v1.json` 和
`R10-PHYSICS-SDK-DESTROY-v2.json`。保留 v1：最初多刚体层级测试触发
既有 `SDK_PHYSICS_TARGET_UNSUPPORTED`，证实物理只接受根对象。v2 明确
普通子节点随根删除、多个物理根通过独立绑定删除；未放开子对象物理准入。

当前源码回归 `artifacts/r10-physics-source-v1/run-HX4W4W/result.json`：
物理核心 33、宿主 205、适配器 7、Player 存档边界 5 项通过；6 个既有
外部夹具测试仍忽略。新增 3 项所有权事务测试及 5 项真实 guest SDK 删除
测试覆盖回调可见性、旧查询快照、命名空间、超限、运动/角色冲突、失败
回滚、独立 body/object ID 与对象 ID 复用。

普通项目报告 `artifacts/r10-physics-project-v1/run-Gph8OF/result.json`
同时重验已有物理/运动/角色样例。新增二维与三维删除样例各运行 8 Tick：
先删动态根及子节点，再删固定根。批次 1/8 的新宿主与无 Node PATH 的
独立 Player 剩余 Transform 精确一致，删除对象观察为不存在，碰撞查询
在后续 Tick 不再返回它们。SDK 发现/类型检查报告为
`artifacts/r10-native-sdk-description-v2/run-NDOhp7/result.json`。

真实窗口合同 `R10-PHYSICS-DESTROY-WINDOW-v1.json` 的报告为
`artifacts/r10-physics-destroy-window-v1/run-mrGQfZ/result.json`。
正常开发构建包在独立窗口捕获 Tick 1/5/8：可绘制对象数为 3/2/1，
胶囊先消失，墙及子网格随后消失，地面与相机保持。三张 GPU 表面图已
实际查看，见同目录 `visual-review.json`；宿主/Player 最终呈现 payload
一致。首次窗口测试的颜色掩码未覆盖光照后的墙面 RGB(149,122,84)，
失败产物 `run-gZhSV2` 保留，修正识别器后重跑；对象数和删除断言未改。

同目录 `verified-summary.json` 复核四份报告共 1000 条来源哈希、两种
项目的归档场景/脚本/包/观察、独立 Player 结果、打包二进制和三张图像。
本增量完成销毁链路，不证明物理创建、物理层级、存档、完整窗口输入矩阵
或性能资格。P61-01 仍 IN_PROGRESS，R10 保持 1/15。

完整配置插入接入后，当前普通项目报告更新为 `run-N33hxZ`，实际销毁
窗口为 `run-PbgDxo`。原报告保持历史修订；新原语的计数、回归范围和
来源复核见[物理核心实施记录](ROUND-10-NATIVE-PHYSICS-CORE.md)的
“完整配置一次插入”一节。该原语本身不提供公开运行时物理 Prefab 创建，后续接入见下节。


## 2026-09-28 普通源码 Prefab 的物理生命周期

在已有 `/6`、`/7` 物理清单中显式添加
`"physics_prefabs": "native-physics-prefabs/1"`，并在 `prefabs` 列出源码文件。
编译器从同一份已观察源码复用场景物理编译规则，不重复读取或信任另一份
姿态数据。目录必须包含至少一个物理 Prefab，指定根必须有物理体；每个
物理对象仍须启用且无父节点，普通视觉子节点受支持。

```ts
if (!ctx.instantiatePhysicsPrefab) throw new Error('Physical prefab capability missing');
const ids = ctx.instantiatePhysicsPrefab({
  prefab: 'asset:projectile',
  instance: 'game:projectile-1',
  translation: [2, 0, 0],
});
```

维度必须匹配；平移每轴 ±10000，平移后的物理根坐标也须在 ±10000 内。
返回源码到实例 ID 映射；物理体 ID 等于实例对象 ID，非指定根用稳定哈希
生成子 ID。创建需要命名空间权限，组件和求解器分别在回调退出与引擎阶段
出现。下一 Tick 可通过 writable 变换键或新生体的匹配命名空间发运动/角色
命令，并通过 `destroyPhysicsObject` 销毁。已有场景体权限保持原合同。
创建、运动、角色和销毁共享 256 意图预算；待删除体不抵扣容量预留。
通用 `instantiatePrefab` 仍拒绝保留的物理类型。

新增检查入口：`scripts/check-r10-physics-project.ts` 的 physical Prefab 对照，
以及 `scripts/check-r10-physics-prefab-window.ts`。后者冻结于
`R10-PHYSICS-PREFAB-WINDOW-v1.json`，从仅存在于 Prefab 的胶囊资源开始，
核对真实窗口的出现、角色运动与消失。

当前普通项目证据：`artifacts/r10-physics-project-v1/run-PEtshr/result.json`。
新增二维/三维各三个独立进程，严格脚本类型检查通过，批次 1/8 和无 Node
PATH 的 Player 变换结果精确一致。新生体初速度为零、质量 2；x 平移后
为 5.1，Tick 1 施加冲量 2，Tick 3 回调前 x=5.1+2/60，容差 0.00002。
通过命名空间控制，没有预声明新生对象 writable 键；销毁后相同 ID 可复用。

真实窗口证据：`artifacts/r10-physics-prefab-window-v1/run-StUY8l/result.json`
及 `visual-review.json`。1920×1080 的实际 wgpu 表面 Tick 1/5/8 分别有
2/3/2 个可绘制对象；青色像素 0/13254/0，墙面像素保持 34518。已逐张
查看胶囊出现/消失，地面、墙和取景保持。普通角色 SDK 三次 x=.02 移动后
到 x=-.94（容差 .0001），之后销毁；宿主和独立 Player 最终 render payload
精确一致。胶囊资源最初只存在于 Prefab，未用初始场景中的替身表示创建。

SDK 声明、MCP 发现和隔离发现包通过：
`artifacts/r10-native-sdk-description-v2/run-ker1a5/result.json`。
`artifacts/r10-physics-source-v1/run-dm38SH/physical-prefab-verified.json`
复核五份报告的 1233 条当前来源哈希、259 项通过/6 项忽略的套件日志、
新 Prefab 两维项目归档与包、跨进程结果、窗口二进制和三张图。
物理完整存档、物理子层级、完整窗口/输入矩阵及性能资格仍不在本增量
完成范围，P61-01 与 R10 完成分子不变。
