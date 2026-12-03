# P48 原生 GPU 蒙皮记录

## 2026-09-15：位置计算阶段

`crates/player/src/animation_skinning.rs` 与 `animation-skinning.wgsl` 提供
派生顶点槽、双组共 8 个权重及矩阵 palette 的 GPU 计算。源数据仍使用语义
ID，本模块只接收派生数组。编码前检查顶点/矩阵数量、有限仿射矩阵、归一化
权重、关节索引和设备存储预算。输出可作为 vertex/storage/copy-source buffer。

执行：`cargo test -p ai-game-player gpu_skin_positions_match_analytic_reference -- --ignored --nocapture`

结果：1 passed，44 filtered out；GPU 为 NVIDIA GeForce RTX 3060 Laptop GPU，
Vulkan，DiscreteGpu，测试明确拒绝 CPU adapter。65 个顶点跨工作组边界，
0/30/60 tick，8 项影响，镜像和非均匀缩放；读取实际 GPU buffer，逐分量与
解析参考比较，误差小于 1e-5。非法关节索引在提交前拒绝。

尚未接入游戏/Studio 画面：当前仅位置阶段，法线、切线、动画包围盒、源到
GPU 槽映射、实例与渲染集成仍待完成；不是完整 GPU 蒙皮或 P48 阶段验收。
未打包、发布或重启用户客户端。

## 2026-09-15：法线与切线阶段

GPU 输入新增单位法线和正交切线，输出为 48 字节 position/normal/tangent。
先构造加权仿射矩阵；法线使用其线性部分的逆转置方向，切线线性变换后对
法线正交化。镜像的 determinant 符号进入切线 handedness。矩阵缩放归一化
后判断退化，退化时保留有限原始方向并在 normal.w=0 明确标记；有效时 w=1。
此诊断还未连接渲染器/UI，不宣称退化帧的最终显示已完成。

同一显式 GPU 命令通过：RTX 3060 Laptop GPU / Vulkan，1 passed。新增实际
buffer 读回验证斜向法线经 (-1,2,1) 缩放为 (-2/sqrt(5),1/sqrt(5),0)，切线
handedness 翻转；半权重混合到奇异矩阵时方向有限且诊断标记为 0。原位置、
65 顶点、8 影响与 0/30/60 tick 回归仍通过，误差阈值 1e-5。

包围盒、源映射、实例、Studio/Player 渲染画面仍待接入。

## 2026-09-15：GPU 动画包围盒

`animation-bounds.wgsl` 在变形结果上做每组 64 项的最小/最大值归并，再多轮
归并到一个 mesh-local AABB，不把全部顶点读回 CPU 计算范围。返回 32 字节：
min.xyz、退化切线帧数量、max.xyz、无效位置数量。无效位置不参与范围，
其计数非零时不能用于裁剪；实际裁剪策略还未接入。Rust 编码接口检查输入
buffer 尺寸/数量/设备存储预算，中间 buffer 由本次编码持有。

显式原生 GPU 测试在 RTX 3060 Laptop GPU / Vulkan 通过（1 passed）：
4,161 顶点跨三层归并，0/30/60 tick 的 min/max 与解析结果逐值一致，逐个
检查范围包含实际 GPU 变形顶点；退化帧计数为 1、无效位置计数为 0。位置、
法线、切线、8 项影响和非法关节拒绝回归通过。

该范围位于蒙皮输出坐标系；实例变换、裁剪与 Studio/Player 动画渲染尚未
接入，不能将计算测试视为可见画面验收。

## 2026-09-15：原生顶点格式与实际变形画面

新增 `animation-render-vertices.wgsl`，GPU 直接把变形结果打包成既有 60 字节
Vertex3D，保持 UV，写入位置、法线、切线和独立变形的描边法线，无需 CPU
顶点回读再上传。内部 SkinnedVertex 现为 64 字节（新增 outline_normal），
包围盒 shader/stride 同步更新；不能再使用早期 48 字节内部布局。

执行：`cargo test -p ai-game-player animation_skinning::tests -- --ignored --nocapture`
结果 2 passed。RTX 3060 Laptop GPU / Vulkan 的 4,161 顶点计算、方向、UV、
描边和包围盒回归通过。新增灰盒条带直接使用原生 Renderer 网格绘制管线：
GPU 蒙皮缓冲与独立 sin/cos 解析参考分别渲染 0/30/60 tick。逐通道差值大于
2 的数量低于 100；0 与 60 tick 画面变化像素超过 1,000。

画面路径：`artifacts/p48-native-skin-44832/gpu-0.png`、`gpu-30.png`、
`gpu-60.png`，同目录保存 cpu 对照帧。已实际查看 0 和 60 帧：青色条带从
竖直变为上半段左弯。资产是测试代码生成的原始数学条带，无外部素材。

这是原生渲染测试路径，尚未连接项目动画源/实例、常规 Player 播放或 Studio
动画 viewport。不能作为完整 P48 或产品可用验收；不发布或重启活跃客户端。

## 2026-09-15：语义动画源到原生 GPU 数据桥

`animation-gpu-packet.ts` 将稳定骨骼/顶点 ID 解析为派生 little-endian 缓冲：
SkinVertex 128 字节、原生 Vertex3D 60 字节、palette 矩阵 64 字节。骨骼槽按
语义 ID 排序，渲染接缝的重复顶点按原 ID 复用权重但保留各自 UV。检查数量、
f32 有限值、单位正交帧、权重和关节引用；这些槽不写回动画源或公开为编辑 ID。

`node scripts/check-p48-animation-gpu-packet.ts` 从既有原创条带动画源/模型
读取真实语义顶点，采样 0/30/60 tick，生成 GPU 数据和 CPU 蒙皮预期；验证
骨骼/顶点表重排不改变 packet、缺失顶点 ID 拒绝。

设置 AIGAME_SKIN_BRIDGE_FIXTURE 为
`artifacts/p48-gpu-packet-yZf4aT/packet.json` 后执行原生 animation_skinning
显式 GPU 测试组，3/3 通过。新测试直接消费以上字节，不在 Rust 手工重建
权重或 palette；实际 GPU 输出位置与 CPU 预期差小于 1e-5，接缝 UV 一致。
GPU bounds/frame 回归仍通过，原生图片证据 `artifacts/p48-native-skin-41404`。
TypeScript 类型/lint 检查通过。

尚需连接项目运行时的源读取、实例时间控制、GLB 渲染顶点映射及 Studio；
此处的测试数据桥不构成常规产品播放接口。

## 2026-09-15：真实 GLB 渲染角点到 GPU

`animation-glb-gpu.ts` 从已验证 GLB 导入结果展开三角形角点，逐个核对渲染
位置与语义源顶点，按 sourceVertexIds 绑定权重，保持 UV、法线和 authored
切线。法线贴图缺少切线时复用既有 MikkTSpace；无切线且无 normal map 时
生成明确报告的正交方向。此模块只转换几何/权重，不替代材质渲染验收。

`check-p48-animation-glb.ts` 覆盖无纹理、颜色图片、法线图片三种真实 GLB
字节导入，角点 ID 顺序等于语义三角形顺序，MikkTSpace 分支通过；0/30/60
tick 共 9 组输出进入 `artifacts/p48-glb-gpu-iFaOo1/packet.json`。设置该文件
为 AIGAME_SKIN_BRIDGE_FIXTURE 后执行原生 gpu_skin_consumes_source_packet，
1 passed；实际 GPU 位置与 CPU 参考误差小于 1e-5，UV 一致。类型/lint 通过，
联合导入事务证据 `artifacts/p48-import-transaction-vySRpC`。

尚需在项目运行时接源/实例生命周期和已编辑模型的渲染映射，Studio 尚未
连接。本测试没有把导入服务输出宣称为常规 Player 播放。

## 2026-09-15：独立实例运行数据与控制

`animation-runtime.ts` 以一份已验证导入资源建立几何/权重缓存，分别保存
实例时间锚点，复用冻结的实例协议和控制函数。sample 使用显式仿真 tick，
按实例生成 palette，不使用墙钟；返回隔离字节视图。支持添加、播放/暂停、
定位、速度修改、状态快照、移除和清空。非法控制不会替换旧状态。

联合检查通过：两个同资源实例独立运行，第一个暂停仍停在 30 tick，第二个
继续；第二个调到 2 倍速并跨循环边界后到源 tick 15；第一个定位后恢复到
源 tick 20。快照重建输出完全相同，移除第一个不影响第二个，非法分母拒绝
且保留原状态。实例 ID 严格使用既有 animation-instance: 前缀。

实例输出证据 `artifacts/p48-glb-gpu-cYVUh2/instances.json` 交给原生 GPU
packet 测试，1 passed，两个受控实例均与各自 CPU 参考一致。类型/lint 通过。
这是可复用运行数据模块，尚未连接项目 runtime projection、场景组件、
MCP 控制和 Studio；不宣称普通游戏已能播放动画。

## 2026-09-15：当前编辑模型的运行映射

审查发现运行快照也在原生 script-host 中生成，不能仅修改 TypeScript
runtime-projection。接入前先补当前 ModelRecipe 的角点映射：buildModelGeometry
新增 opt-in includeSourceVertexIds，仅对未细分控制网格产生语义顶点对应，
默认产物不变。三角形换向同步调整 ID 顺序。

`animation-model-gpu.ts` 使用当前模型生成实际几何、材质及法线/切线，将
部件变换烘焙后的角点位置与原语义权重组装成 GPU packet；实例运行模块可
接当前动画源、模型及共享材质源，不必退回初始 GLB 快照。细分网格需要派生
权重插值，缺少对应时明确拒绝。

`check-p48-animation-model-gpu.ts` 修改源顶点与部件位移，验证新几何映射，
剥离 opt-in 元数据后与默认输出完全一致。
`artifacts/p48-edited-model-gpu-iPkgK1/packet.json` 在原生 GPU 测试通过。
P35 旧几何测试通过：5 类几何、7 负例、20 次重复和 3 个子进程；10 万三角
p95 134ms。类型/lint 通过。GLB 联合测试额外验证实例使用当前模型的 0.25
位移、缺失模型拒绝，证据 `artifacts/p48-import-transaction-cTqETu`。

场景绑定、投影、原生脚本宿主和 Studio 尚未连接，不计完整项目播放验收。

## 2026-09-15：项目资源修订与重新加载

`animation-project-runtime.ts` 按期望哈希重建受管导入快照，再验证当前动画
源和已注册模型依赖，读取共享材质，使用当前模型建立 AnimationRuntime。
派生 revision 来自排序后的文件路径/哈希；assertCurrent 检查导入快照、
当前动画、模型、材质和 manifest，依赖变化要求重载。单文本 4 MiB、累计
文本 64 MiB；文件读取复用项目路径安全检查。

联合导入测试验证项目加载后 tick 30 采样、模型字节变化拒绝复用、恢复
原字节后通过、相同文件重载 revision 相同、JSON 实例状态重建后 GPU 数据
逐字节相同，以及错误当前源哈希拒绝。证据：
`artifacts/p48-import-transaction-iYy0VP`；类型检查及两处改动文件 lint 通过。

此加载器还没有接入常规场景运行时。当前材质图片的渲染依赖闭包和已发布
GLB 的加载另行处理；assertCurrent 由调用者显式执行，不宣称已具备自动
热重载。Studio/原生 Player 的场景播放验收仍未通过。

## 2026-09-15：场景绑定投影与资源加载

render:mesh3d.data.animation 的可选 1.0.0 绑定包含 descriptorPath、sourcePath、
skinId 和既有 AnimationInstance state。运行快照保留相同结构，不传递 GPU
槽位、数组下标或缓冲句柄。JS 纯校验器同时导入 TS 投影和编译嵌入原生
QuickJS 宿主，拒绝多余字段、越界时间/速度、非语义实例 ID 和不安全路径。
无绑定时不增加 animation 字段，保持静态快照。

loadProjectAnimationBinding 按当前项目文件计算输入哈希，交给受修订保护的
加载器；额外核验 skinId 及 meshResourceId，添加经源引用校验的实例，输出
该绑定蒙皮。绑定不钉死作者文件哈希，加载后的运行资源修订仍检查变化。

`node scripts/check-p48-animation-projection.ts`：实际原生宿主与 TS 的静态、
播放、暂停投影相同；场景 JSON 重开和 8 个非法绑定拒绝通过。
`node scripts/check-p48-animation-glb.ts`：已导入项目的绑定输出与项目运行
数据一致，错误网格引用拒绝；事务证据 `artifacts/p48-import-transaction-WKSrNm`。
P37 网格投影及 P44 阴影回归、类型/lint 通过；开发构建 script-host 成功。

尚未提供绑定编辑命令/Inspector，也未把此快照字段接到普通 Player 与
Studio 绘制路径，不能以投影通过作为可见动画验收。

## 2026-09-15：独立 Player 原生采样基础

检查实际 Player 网格路径发现，其静态加载器不能调用 Node 项目加载器。
为避免以外部预采样帧代替独立运行，新增 animation_sampling.rs，直接按
f64 源 tick 计算 STEP、线性及 Hermite 三次插值，旋转执行最短路径 slerp、
近共线归一化及三次插值后归一化。端点保留源值；非有限输入、无序键、
缺少/多余切线和奇异四元数明确拒绝。该模块暂未接入普通绘制循环。

`node scripts/check-p48-native-sampling.ts` 生成可保存参考，调用实际 Rust
测试消费。216 组跨语言样本误差 <1e-10，覆盖三个属性/三种插值、旋转
半球及近共线分支、前后端点和小数 tick；证据
`artifacts/p48-native-sampling-botyNy/tracks.json`。类型/lint 通过。
完整源引用验证、层级矩阵、实例时间锚点和模型语义映射仍待接到原生端；
此结果不宣称已经实现普通游戏动画播放或 R52 采样性能优化。

## 2026-09-15：原生层级与蒙皮矩阵

animation_hierarchy.rs 实现按语义 ID 的迭代式父链展开，不依赖源数组顺序；
采用 f64 TRS 和世界矩阵。接受协议容差内的四元数并在派生矩阵中归一化，
与 TypeScript animationPoseMatrix 对齐。palette 支持 rest-pose 和
mesh-to-joint 两种公式，校验仿射/退化绑定、缺失骨骼及重复绑定。

`node scripts/check-p48-native-hierarchy.ts` 从通用 analytic-chain 源生成
20 组参考，实际 Rust 测试消费，元素误差 <1e-9。覆盖 0/15/30/59.5/60 tick、
两种绑定语义、源骨骼反序、负尺度/非均匀尺度、非零 mesh bind 位移和
四元数舍入归一化。证据 `artifacts/p48-native-hierarchy-VAOZJi/palettes.json`。
类型/lint 通过。该检查把 TS 采样姿态交给原生层级，不代表完整原生片段
采样链或实际画面；实例时间、完整源准入、当前模型映射和绘制集成仍待完成。

## 2026-09-15：原生实例到片段及 palette

animation_instance.rs 使用绝对仿真 tick、实例时间锚点和有理速度计算源时间，
循环用余数，非循环钳制到片段末尾。超出安全整数运算范围明确拒绝。
完整片段按语义目标更新节点/骨骼姿态，拒绝重复通道、重复目标及目标种类
不匹配，调用原生轨道采样器；支持源协议 1..48000 tick/s。

`node scripts/check-p48-native-instance.ts` 通过 51 组：播放、循环、暂停、
定位、变速、JSON 状态重建、60/48000 源时钟，及零分母/锚点前时间/精度
溢出拒绝。原生端直接消费源片段和实例，姿态与 TS 误差 <1e-10，再由原生
层级计算 palette，与 TS 误差 <1e-9。证据
`artifacts/p48-native-instance-SKkH4e/instances.json`。
控制状态由现有 TS 控制函数生成，尚非原生控制 API 验收；完整资源准入、
当前模型映射及正常绘制路径仍待实现。

## 2026-09-15：发布 GLB 的语义顶点映射

exportModelGlb 新增 opt-in includeSourceVertexIds，动画资源规划开启该选项；
普通导出默认不变。primitive extras.forgepilotVertexMapping version 1 保存
partId/sourcePartId 及每位置项的 vertexIds。该映射是源派生数据，不取代
ModelRecipe/动画源。原生 StaticPart 按实际三角形索引和反射换向展开映射，
校验版本、字段、ID 及位置数量，缺失字段明确失败；未带映射的静态资源可读。

法线贴图生成 MikkTSpace 切线前，同步按原索引展开 sourceVertexIds。
`check-p48-animation-vertex-mapping.ts` 验证此分支。最初测试条带的零 UV
触发预期退化 UV 拒绝；为此检查明确补建 XY 平面 UV 后通过。
`check-p48-animation-model-gpu.ts` 导出当前编辑模型 mapped.glb，实际 Rust
读取并逐项比较 ID；篡改映射数量拒绝。证据
`artifacts/p48-edited-model-gpu-zwCdjc`。联合导入/重导入/回滚检查通过，
证据 `artifacts/p48-import-transaction-dMW9TS`。

目前仅建立原生几何到源顶点的对应；权重读取、资源修订准入、动态缓存和
正常 Player 绘制接线仍待完成。细分等无法产生源顶点映射的几何仍需派生
权重策略，不宣称该路径已支持。

## 2026-09-15：原生几何/权重到 GPU

animation_mesh.rs 将原生 StaticPart 的语义角点 ID 映射到源权重，按骨骼 ID
排序生成私有 GPU 槽和 palette，支持每点最多 8 个影响。验证部件关系、
权重唯一性/归一化、缺失骨骼、计数和 f32 矩阵。保留原生渲染器的法线及
描边方向；无 normal map 且缺少有效切线时生成正交方向。

`check-p48-animation-model-gpu.ts` 现在把实际导出的编辑模型、源语义权重
和矩阵交给 Rust 绑定器，位置/权重字节和 palette 与 TS 逐字节一致。
随后使用硬件 GPU 蒙皮并打包现有 Vertex3D，0/30/60 tick 的读回位置与
CPU 参考误差 <1e-5。错部件、空权重和缺失骨骼明确拒绝。证据
`artifacts/p48-edited-model-gpu-gWcnpX/weights.json`；类型/lint 通过。

此检查中的 palette 仍由 TS 参考提供，原生实例/层级另有跨语言验证；尚未
把整套资源加载、原生采样和绘制周期合到正常 Player 场景播放，不据此勾选
完整 GPU/Player/Studio 验收项。

## 2026-09-15：原生源文件到硬件 GPU 的统一入口

animation_resource.rs 读取 animations/*.animation.json，限制 4 MiB，拒绝
路径穿越、链接/reparse point，检查根目录闭包。按源版本解码节点、骨架、
蒙皮和片段，检查主要预算/重复身份/层级及绑定版本；evaluate 按实例选择
片段，调用原生采样、层级、palette 和语义权重绑定。完整协议字段语义、
依赖闭包及哈希审计仍未全部覆盖，暂不作为完整资源准入验收。

`check-p48-animation-model-gpu.ts` 现在把实际源文件/实例/发布 GLB 交给
原生统一入口，而不是用 TS palette 驱动 GPU。三个固定时刻位置/权重字节
与参考一致，原生生成矩阵误差 <1e-6，实际 GPU 位置误差 <1e-5；路径穿越
拒绝通过。证据 `artifacts/p48-edited-model-gpu-OOvaSL`。类型/lint 通过。

首轮严格矩阵字节比较在 90° 旋转的接近零项出现约 4e-16 差异；这是独立
浮点采样计算的舍入差，现按矩阵数值误差检验，GPU 位置验收阈值不变。
普通场景绘制循环尚未调用该入口，不能据此宣称游戏或 Studio 已正常播放。

## 2026-09-15：常规 Renderer 动画绘制

animation_draw.rs 从绘制项绑定加载动画源和已发布模型，在匹配语义部件
执行原生采样与 GPU 蒙皮，将输出接回正常 MeshPartBinding 顶点缓冲。
材质、纹理、普通绘制通道沿用既有 Renderer；无动画项继续静态加载。
缓存键包含绘制实例身份，避免同资源两个实例互相覆盖；每帧重新读取/上传
仍待 R52 优化，不作为性能交付。

`check-p48-animation-player.ts` 使用实际 render_snapshot_png 正常入口，
未在测试中替换缓冲。0/30/60 tick 图片有可见变化，暂停在 tick 60 的输出
与 tick 0 首帧逐像素一致。同一 Renderer 处理同资源双实例（一个播放、
一个暂停），两份缓存独立；图片已查看。证据
`artifacts/p48-player-animation-Y6Uqdl`。静态 GLB 回归 12 passed、映射专用
测试默认 ignored；类型/lint 通过。此前映射专项另已显式验证。

当前绑定 descriptorPath 仅检查形状，测试夹具没有完整导入快照；完整
描述符、源/派生哈希、共享纹理闭包准入仍缺。动态包围盒/透明排序更新、
Studio 实际观察、运行脚本驱动和完整项目重开仍需验收。这是普通绘制入口
已接通的证据，不是 P48 完成或游戏交付验收。

## 2026-09-15：常规绘制动态范围与排序中心

animation_draw.prepare 在同一命令编码器里执行蒙皮、顶点打包和 GPU 分层
包围盒归约；每部件结果复制到统一读回缓冲。有限范围校验后更新
MeshPartBinding.animated_bounds 与 sort_center，现有透明绘制排序会经过
实例变换和相机投影使用此中心。非法位置计数非零、非有限或反向范围拒绝
该帧；静态部件保持原路径。没有新增视锥裁剪算法。

`check-p48-animation-player.ts` 从语义顶点和 CPU 蒙皮生成参考，正常
Renderer 的播放/暂停双实例在 tick 0/60 的 GPU 范围误差 <1e-5，排序中心
等于动态范围中心；原有 0/30/60 图片变化和暂停像素一致性回归通过。
证据 `artifacts/p48-player-animation-MQzrcs`；类型/lint 通过。

当前同步等候 GPU 读回，且仍每帧重建资源，尚不满足 R52 性能目标。
这里验证动态范围进入排序数据，不宣称复杂透明交叠画面已完整验收。
完整导入快照/资源修订验证、Studio 实际播放与编辑仍需推进。

## 2026-09-15：原生导入快照完整性模块

animation_snapshot.rs 验证受管目录由 importId SHA-256 派生，核对版本、
动画身份、时钟、法线策略；逐文件校验大小和 SHA-256，限定原 GLB、映射、
导入动画源及依赖路径。拒绝路径穿越、链接/reparse point、重复记录和
文件/总量预算超限。返回当前描述符哈希供后续缓存绑定。使用锁文件已存在
的 sha2 0.10.9，新加 Player 直接依赖；离线编译通过。

`node scripts/check-p48-native-snapshot.ts artifacts/p48-snapshot-y5wrSF`
先在 TypeScript 重建验证真实导入快照，再复制到隔离目录供原生检查。
正确文件通过，错误动画 ID 拒绝，修改源 GLB 后拒绝、恢复后通过。
证据 `artifacts/p48-native-snapshot-5bE04h`；类型/lint 通过。

该模块还没有接入 animation_draw.prepare；当前普通绘制测试仍未提供完整
导入快照。原生校验只证明记录与字节一致，尚不能替代 TypeScript 的 GLB
重新导入和语义源重建比较，也未覆盖当前模型/材质/发布产物的完整修订链。

## 2026-09-15：快照校验进入常规绘制

animation_draw.prepare 读取当前源后，按其 animationId 调用原生快照校验，
成功才继续模型加载和 GPU 计算。缺失描述符/被修改的原始快照文件不能再
通过正常绘制入口。

绘制测试不再使用虚构描述符路径。新原创数学夹具 animation-player-glb.ts
生成一关节三角形 GLB，包含权重、逆绑定和位移轨道；经
prepareAnimationImportSnapshot、planAnimationModel、exportModelGlb 产生
受管快照及发布资源，再用 TypeScript queryAnimationImport 重建持久化
文件核验。既有固定时刻、暂停、双实例缓存/范围测试全部通过。
正常 render_snapshot_png 对源 GLB 篡改和缺失描述符均报错。证据
`artifacts/p48-player-animation-lRBl8H`；首末帧已查看，类型/lint 通过。

此夹具是通用合成验证资产，不是成品角色。原生仍只校验快照记录与文件
完整性，完整 GLB 语义重建、当前模型/发布文件修订、Studio 实际动画观察
等仍需完成；本次不勾选 P48 复合验收项。

## 2026-09-15：运行快照与发布模型哈希一致性

AnimationDraw 携带既有 asset.derivedHash；prepare 使用受限文件读取器按
SHA-256 核验已发布 GLB，然后直接解码同一份已校验字节。动画绘制缺少或
不合法 derivedHash 明确拒绝，不退回无哈希静态加载；无动画资源路径不变。
此过程避免校验文件后再次读取模型造成内容不一致。

`check-p48-animation-player.ts` 通过正常截图入口检查错误派生哈希拒绝，
以及仅修改 GLB generator 元数据（仍可合法解码）的文件变更拒绝，均返回
Published animation mesh changed。正常固定 tick、暂停、双实例范围和
原始导入快照失败路径仍通过。证据
`artifacts/p48-player-animation-x0weJs`。原生开发测试编译通过。

当前动画源与 ModelRecipe、共享材质及 manifest 的完整修订关联仍未闭合；
本增量只证明渲染实际读取的发布字节与运行快照一致，不把哈希相符等同于
源语义正确或 Studio 整体验收。

## 2026-09-15：共享场景动画绑定命令

scene.mesh.animation 以 scene/objectId/componentId 定位 render:mesh3d，
animation 为版本化绑定或 null。通过同一结构解析器校验，受限读取当前源和
描述符，验证描述符身份、实例片段、蒙皮对应语义网格 ID及场景实例唯一性。
复用 SceneAuthoringService 与既有提案/原生审批/审计/撤销路径；MCP 注册
对应结构化入口。通用 component.update 的字段限制未放宽。

`check-p48-animation-authoring.ts` 在隔离项目验证提案不写现场、未审批
apply 拒绝、applyFromCodexToolCall 应用、场景 JSON 持久化、坏蒙皮/片段
拒绝且字节不变、移除与 history.undo。真实 stdio MCP 调用生成
awaitingApproval 提案，未直接修改场景。证据
`artifacts/p48-animation-authoring-vujMtX`；类型/lint 通过。

此命令只完成绑定编辑的共享入口；尚无 Studio 专用控件，也未验证命令
绑定后在完整项目中的导出/播放闭环。当前模型注册依赖与全资源修订守卫
还需补齐，不把绑定命令检查等同完整 P48 验收。

## 2026-09-15：绑定命令的注册模型依赖

scene.mesh.animation 调用 animationProjectDependencies，验证资产清单、
ready model-recipe 网格、模型身份/源哈希和权重覆盖的语义顶点；读取经过
项目路径检查并限制单文件 4 MiB、累计 64 MiB。移除绑定无需读取旧资源。

`check-p48-animation-authoring.ts` 补上当前模型源与注册信息，证明正常
绑定仍可经原生审批落盘；模型源字节变化后直接绑定被拒绝、场景不变。
另外在提案完成后修改依赖，applyFromCodexToolCall 被既有项目基线指纹
校验拒绝，恢复依赖后继续其他检查。真实 MCP 待审批、撤销/重开回归通过。
证据 `artifacts/p48-animation-authoring-T3823G`；类型/lint 通过。

此依赖校验针对编辑源；发布 GLB 与共享材质闭包、完整项目运行和 Studio
交互验收仍需完成。

## 2026-09-15：同项目共享绑定到正常绘制

`check-p48-animation-authoring.ts` 增加实际发布 GLB 的资产注册，通过共享
场景命令创建相机；动画绑定经提案/native approval 保存。重读该场景后，
projectSceneToRenderSnapshot 与实际 project-script-host 的 payload 逐项
一致。将这一投影交给正常 render_snapshot_png，直接使用同项目的动画源、
导入快照和发布文件，0/30 tick 图片变化超过 100 像素；图片已查看。
证据 `artifacts/p48-animation-authoring-nzm0bm/projects/binding/authored-0.png`
及 authored-30.png。类型/lint 通过，原有审批、坏引用、依赖变化、MCP 提案
和撤销回归保持通过。

此场景/绑定通过共享命令生成，但测试资产准备仍在隔离夹具中写入；不是
所有资源均经一次完整用户导入操作的产品验收。尚未验证 Studio 实际 UI
呈现/交互、脚本播放控制、完整包交付和全资源语义准入，不勾选 P48 复合项。

## 2026-09-15：共享场景播放状态控制

新增 scene.animation.control，以 scene/objectId/componentId、绝对仿真 tick
和 control(play/pause/seek/speed) 定位已有绑定。复用确定性实例算法及
绑定依赖检查，仍经共享提案/原生审批/审计/撤销。MCP 提供精确分支结构。
实例控制函数新增严格字段校验，未知种类/额外字段不再被当作无变化操作。

同项目 authoring 测试依次在 tick 15 暂停、tick 30 定位 7.5、改 2 倍速并
播放，保存状态在 tick 45 采样为 37.5；四次撤销恢复原场景字节。
未知控制、额外字段、零分母拒绝且场景不变；真实 MCP 返回待审批提案。
证据 `artifacts/p48-animation-authoring-mUWUTP`。原生 51 组实例回归
`artifacts/p48-native-instance-DmLpil` 通过；类型/lint 通过。

该命令持久化场景状态，不是实时 runtime session API。实时脚本控制、
Studio 交互、完整资源语义准入及 P48 产品验收仍待完成。

## 2026-09-15：权威脚本运行时控制

共享纯 JS controlAnimationSceneBinding 由 Node 和原生 QuickJS 加载，校验
绑定、宿主资源身份/时钟/片段、绝对 tick 和控制字段，再更新时间锚点。
authoritativeContext.controlAnimation(objectId, componentId, control) 只在
成功后替换运行组件状态，沿用固定 currentTick，不写项目文件。

animationScriptResources 为 Node ProjectScriptRuntime 从活动场景/场景库/
prefab 收集绑定源元数据，受限读取并解析动画源；sourceHash 和时钟/片段表
加入 executionRevision。独立 Player 的请求元数据接线尚未完成，SDK 类型
声明亦待更新，不宣称此 API 已在所有运行方式可用。

真实脚本宿主测试由一个 system 在 tick 15 暂停、30 定位 7.5、31 改 2 倍速、
32 恢复播放；输出状态在 tick 45 对应源 tick 33.5，项目场景字节不变。
测试通过生产元数据收集器注入请求，证据
`artifacts/p48-animation-authoring-Lmh4Nu`；类型/lint 和 script-host 构建通过。
完整 Studio 会话/脚本存档恢复与独立 Player 交付仍需验证。

2026-09-15 独立 Player 脚本接线增量：实时 step、verify 和 observe_runtime
从活动场景、场景库及 prefab 的动画源读取身份、时钟、片段表和内容哈希，
限制单文件 4 MiB、总量 64 MiB、128 个源并拒绝不一致身份。观察请求应用
续跑场景后再解析元数据。项目模板和三个示例 SDK 已声明动画控制及返回状态。
实际 Player 逐 tick、批量 46 tick、观察入口与 Studio 宿主输出场景一致；
原生/Node 元数据相同，重复源错误身份拒绝，普通生命周期回归通过。
证据 `artifacts/p48-animation-authoring-LYHwUi`，包含共享命令、原生审批、
保存重开、撤销和正常 GPU 绘制回归。完整 Studio 会话、脚本存档恢复、资源
准入语义及性能优化仍待完成；本增量不新增验收勾选，R8 保持 5/30（17%）。

2026-09-15 Studio 运行适配器与保存恢复增量：真实 ProjectScriptRuntime 暴露
render:mesh3d.animation 被普通字段校验器拒绝的问题，现对该结构字段使用
共享版本化绑定解析器校验，保留其他未声明字段拒绝。权威脚本控制拒绝实例
仿真频率与宿主 tickRate 不一致；Node 重复源绑定也逐个校验动画身份。
实际 TypeScript 脚本通过项目编译与 SDK 严格类型检查，无手动元数据注入；
连续 46 tick 与 31 tick 后保存 JSON、创建新运行器、重读并续跑 15 tick 的
场景、最终 tick 和执行修订一致，原项目场景字节不变。重复源错误身份与
时钟不匹配的负例通过。证据 `artifacts/p48-animation-authoring-iVSJX8`。
该联合检查同时重跑原生 Player 逐 tick/批量/观察和 GPU 场景绘制；全项目
类型检查、改动文件 lint 及 P18 编译缓存回归通过。此前时钟负例首次失败是
守卫编辑未匹配源文本，修正后通过；真实 Studio 首次执行失败保留在本记录。
这是运行适配器及文件级状态恢复证据，不等于真实 Studio UI 或产品存档入口
验收；完整导入交互、跨端实际观察等缺口仍在，R8 保持 5/30（17%）。

2026-09-15 完整 Workbench 场景动画绑定增量：render:mesh3d Inspector 新增
SceneAnimationEditor，读取标准导入源，筛选与当前语义网格 ID 匹配的蒙皮与
片段，校验导入记录身份并读取项目 tickRate，生成独立实例的初始循环播放状态。
预览/人工确认、移除、取消、继续编辑与撤销使用现有 scene.mesh.animation
ChangeSet 流程，保存后刷新场景与工作区。当前选择器仅列标准导入布局的源，
自定义路径仍可使用共享命令；尚无实时播放控制面板。
完整 Studio 隔离测试证据
`artifacts/p48-import-full-IFmxQj/app/artifacts/p36-model-document-ui-JnIg38`：
真实 UI 读取匹配片段，预览期间原场景字节不变，确认后动画绑定保存；移除
恢复绑定前字节，撤销移除恢复完整绑定。已有导入/打开/时间轴测试同时通过。
实际截图发现读取按钮遗漏样式，已复用 model-binding-entry 并补全按钮字体/
边框检查；选择框主题、紧凑字号、横向边界通过，截图已查看。
入口 `scripts/check-p48-animation-workbench.ts`；类型/lint 与 UI 契约通过。
这仍未验证 Studio 场景 GPU 蒙皮实际播放，独立 Player 与场景视口的端到端
对照继续推进。未提前勾选复合验收，R8 保持 5/30（17%），未发布或重启活跃客户端。

2026-09-15 Studio WebGL2 GPU 蒙皮执行器增量：确认现有 EngineViewport 的模型
路径仍为静态绘制后，新增 WebGlSkinner transform-feedback 执行器，复用原生
128 字节输入/64 字节输出及骨骼矩阵布局，支持八权重、位置、逆转置法线、
切线正交化/镜像手性、描边法线与退化标志。验证顶点/调色板预算、权重、骨骼
索引和仿射矩阵；显式释放 GPU 对象，恢复 VAO、feedback、纹理单元、上传缓冲、
翻转/预乘状态，避免污染后续绘制。CPU 读回仅作为显式观察方法。
真实 Electron WebGL2 使用 RTX 3060 Laptop / ANGLE D3D11，0/30/60 tick 变形
与 CPU 解析参考一致，另验证八个影响、非均匀缩放斜法线/切线、镜像与退化。
证据 `artifacts/p48-webgl-skinning-e4Rhn4`；共享包
`artifacts/p48-gpu-packet-VswS7t/packet.json` 同时通过原生 Player
`gpu_skin_consumes_source_packet`。字段/资源状态负例、释放后拒绝、WebGL 状态
恢复通过；类型/lint 通过。入口 `scripts/check-p48-webgl-skinning.ts`。
此执行器尚未被 EngineViewport 的资源加载和正常绘制调用，动画包围盒、阴影
与缓存接线仍需完成；不把 GPU 单元验证当作 Studio 可播放验收。R8 保持
5/30（17%），继续 P48，未打包发布或重启用户客户端。

2026-09-15 Studio 预览语义顶点映射增量：发布 GLB 的 forgepilotVertexMapping
经严格校验后保留到资源预览网格；法线/切线生成时按原始索引同步映射，覆盖顶点
数量相同但顺序改变的情况。映射仍属内部派生数据，不进入导入编辑文档；模型
资源缓存将语义 ID 纳入载荷预算。animationPreviewGpu 使用实际绘制网格的顶点、
UV、切线和描边法线生成蒙皮包，拒绝资源/部件错配、缺失映射及无权重顶点。
入口 `scripts/check-p48-preview-mapping.ts`；证据
`artifacts/p48-preview-mapping-SvU18S` 覆盖发布→读取→包生成、接缝、镜像、
索引重排、损坏映射拒绝及静态兼容。该包在真实 Electron WebGL2 上通过
0/30/60 tick GPU 与 CPU 对照（`artifacts/p48-webgl-skinning-UFanZc`，
RTX 3060 Laptop / ANGLE D3D11）。现有 P37 资源预览与加载器回归、类型和
定向 lint 通过。尚未接入 EngineViewport 正常动画绘制、阴影和包围盒；
不计复合验收完成，R8 保持 5/30（17%），P48 继续开发。未发布或重启活跃客户端。

2026-09-15 Studio 动画资源后台加载增量：新增 animation-resource-preview 私有工作进程
请求及 Studio IPC，复用模型预览的双进程预算、超时、取消、工作区归属与销毁机制。
准备过程校验绑定、当前动画源哈希、不可变导入快照、模型/材质依赖、发布 GLB 哈希
与其 sourceHash 来源；旧 GLB 即使字节哈希有效，也不能匹配已更新的模型源。
由真实发布网格构建语义蒙皮包，并返回当前动画源、稳定骨骼 ID、资源版本及依赖
回执。主进程异步重新核对回执后交付，防止后台计算期间的资源变化混入结果。
GLB 二次读取采用固定预算文件句柄，不向渲染器传递文件路径权限或 GPU 句柄。
`scripts/check-p48-animation-resource.ts` 证据
`artifacts/p48-animation-resource-acFsJB/project`：同步/异步结果一致、事件循环响应、
启动前/运行中取消、请求归属、工作区销毁、旧动画源/产物哈希和旧发布来源拒绝、
回执过期拒绝及原文件不变。生成包经真实 WebGL2 的 0/30/60 tick 解析参考对照通过：
`artifacts/p48-webgl-skinning-kBxU70`。完整 Studio 隔离实例通过 preload→IPC→
共享注册器→工作进程→回执验证，验证 TypedArray 字节传输与旧源拒绝，同时保留
导入、时间轴、场景绑定和撤销回归；证据
`artifacts/p48-import-full-4i9YGm/app/artifacts/p36-model-document-ui-WFHh4L/animation-resource-ipc.json`。
类型与定向 lint 通过。当前 EngineViewport 尚未自动加载该数据或调用正常动画
绘制；视口缓存版本失效、阴影与动态包围盒接线仍待完成。准备过程尚复用完整
AnimationRuntime 构建（含当前模型几何），后续需要减少重复构建并验证大资产性能。
R8 保持 5/30（17%），P48 active；未发布、部署或重启用户活跃客户端。

2026-09-15 Studio 视口动画自动加载增量：EngineViewport 现在从可见 GLB 的动画绑定
生成资源请求，先读取当前源哈希，再走已验证的后台 IPC。AnimationResourceLoader
按资源/发布哈希/源路径/描述符/蒙皮去重；不同实例及播放锚点不重复加载共享几何。
串行请求、请求身份检查、迟到结果抑制、源读取期间取消、重试、销毁、64 个资源
和 128 MiB 累计载荷预算已覆盖。工作区作者文件通知会使完整依赖缓存失效（通知
可能合并路径，不能只检查最后一个路径）；会话/代数变化和手动刷新也重新准备。
加载/失败/重试复用既有视口状态区域，移除绑定会释放对应载荷。
`scripts/check-p48-animation-loader.ts` 通过去重、播放状态独立、刷新后旧请求
拒绝、返回身份错配、重试、取消/销毁、数量及内存预算；完整 Studio 的真实绑定
自动加载、移除后归零、撤销后重新加载及已有导入/时间轴/IPC/事务回归通过。
证据 `artifacts/p48-import-full-SKihqw/app/artifacts/p36-model-document-ui-GToBgt`；
截图已检查，类型、定向 lint 和 Studio UI 契约通过。普通绘制仍为静态模型路径，
尚未把动画数据送入 WebGlSkinner 或更新阴影/动态包围盒，不据加载状态宣称动画
播放验收完成。后续性能还需细化缓存失效粒度。R8 保持 5/30（17%），P48 active；
未发布、部署或重启用户活跃客户端。

2026-09-15 Studio 正常视口 GPU 蒙皮接线增量：EngineViewport 将动画加载结果传入
正常 WebGL3D 绘制。每个 drawable 拥有独立 WebGlSkinner 输出，按资源修订/实例
状态/固定 tick 更新；静态材质和 UV 共享，位置/法线/切线/描边法线直接取 GPU
输出。阴影深度通道也读取变形位置，透明排序与选择范围改用当前动画包围盒；
移除对象/绑定、修订变化和视口销毁释放 GPU 实例。动画实例缓冲设独立 384 MiB
预算。包围盒当前通过 GPU 输出读回归约，几何绘制无 CPU 重上传；读回开销及
与静态资源合计预算、缓存失效粒度仍需 P52 性能验证。
真实绘制发现跨帧 ARRAY_BUFFER 绑定与 transform-feedback 输出冲突，已在蒙皮
期间解绑并恢复；测试覆盖连续帧。完整 Studio 首次测试暴露 Ajv 动态编译不符
CSP，已抽离 animation-instance-sampling 纯采样模块，渲染器使用已有纯绑定校验，
保留原 CSP，不引入 unsafe-eval。共享实例 API 重导出采样逻辑，255 个重开采样
与控制回归通过（`artifacts/p47-instance-2kBxXl`）。
`scripts/check-p48-viewport-animation.ts` 在真实 Electron、严格 CSP 下调用生产
正常绘制路径：0/30/60 tick 网格像素质心和选择范围连续移动，暂停/播放实例
不串用缓冲，阴影通道可消费变形缓冲，释放再创建通过且无 WebGL 错误；证据
`artifacts/p48-viewport-animation-6XN9Fr`，对应 tick 截图已检查。底层 GPU 解析
参考回归 `artifacts/p48-webgl-skinning-sQMUtw`，静态阴影接收器回归
`artifacts/p44-shadow-depth-O4I496`。完整 Studio 导入/时间轴/绑定/自动资源加载/
移除与撤销回归通过：`artifacts/p48-import-full-4F6Goa/app/artifacts/p36-model-document-ui-8MP44k`。
类型与定向 lint 通过。此证据不代替 Studio/原生 Player 同帧画面对照、动态阴影
画面、法线贴图/描边变形的专门验收及真实复杂骨骼资产测试；P48 复合项仍未
勾选，R8 保持 5/30（17%），Goal active。未发布或重启用户活跃客户端。

2026-09-15 Studio/原生 Player 同帧动画对照增量：扩展
`scripts/check-p48-viewport-animation.ts <project> --native`，将 Studio 实际绘制所用
快照逐帧保存，再由当前源码构建的原生 Player CLI 读取相同资源、相机、尺寸及
0/30/60 tick 截图。记录发布产物、动画源及 Player 二进制 SHA-256，分别比较模型
轮廓、质心、内部颜色和背景。首次严格轮廓 IoU 检查在 tick 0 为 0.854 失败；
经检查为 MSAA 边缘覆盖差异，改为双向一像素边界距离，并继续要求质心差小于
1 像素和内部平均通道差小于 4，未将几何错位放宽为可接受。
人工查看两端截图额外发现原生背景仍为硬编码颜色，尽管模型内部已一致；新增
背景检查，并修复 Player 实时 3D 与截图路径采用快照主相机清屏色（回退至首个
3D 相机），按既有 Studio 显示色语义转到原生 sRGB 目标的线性清屏输入。
最终证据 `artifacts/p48-viewport-animation-pQfRCh/native-parity.json`：三个时刻
内部颜色平均差 0，背景通道差均 0，质心差 0.306/0.257/0.257 像素，所有轮廓
差异位于一像素边界内；对应 PNG 已查看。原生正常动画/暂停/失效产物回归
`artifacts/p48-player-animation-kXzmV1` 通过；定向 lint、类型及 debug 构建通过。
保留此前失败证据 `artifacts/p48-viewport-animation-Z8CC65` 与背景不一致的
`artifacts/p48-viewport-animation-sXCB1f`，以最新修复验证为准。
本次仅证明原始解析单骨骼模型同帧一致，不代表多骨骼连续变形、动态法线贴图/
描边/阴影、复杂通用资产和性能验收完成。P48-04 不提前勾选，R8 保持 5/30（17%）；
下一步扩展多骨骼/混合权重资产并复用同帧对照。未打包、部署或重启活跃 Studio。

2026-09-15 双骨骼混合权重连续变形增量：新增原创解析 GLB 生成器
`scripts/fixtures/animation-chain-glb.ts`，10 个源顶点/8 个三角形，父子双骨骼、
非单位逆绑定、过渡区 50/50 权重，同时包含根平移、关节旋转和非均匀缩放。
来源与复现说明在 `tests/fixtures/animation/ANALYTIC-CHAIN.md`，无外部素材依赖。
独立闭式数学参考计算混合后的点，未复用生产采样/蒙皮求参考答案。
`check-p48-animation-resource.ts --chain` 通过源与映射持久化、双骨骼/混合权重
保留、同步/后台一致、取消/归属/销毁、过期源和旧发布拒绝；证据
`artifacts/p48-animation-resource-9A6LMI/project`。全部绘制顶点在 0/30/60 tick
的真实 WebGL2 输出符合闭式参考，证据 `artifacts/p48-webgl-skinning-rXv9Hr`。
Studio/原生 Player 相同快照画面对照 `artifacts/p48-viewport-animation-dSvdIm`：
质心差最大 0.412 像素，内部平均通道差最大 0.076，背景差 0，轮廓差异全部处于
一像素抗锯齿边界。图像显示真实弯曲而非整块平移，对应 PNG 已查看。
完整 Studio `check-p48-animation-workbench.ts --chain` 通过导入、六条轨道、
姿态/依赖读取、场景绑定和 GPU 资源自动加载、移除、撤销恢复；证据
`artifacts/p48-import-full-cbXXEm/app/artifacts/p36-model-document-ui-1zaz5g`。
类型和定向 lint 通过。仍需综合审查 P48 全部交付边界与动态材质/阴影、复杂
通用资产验证，不以单一解析用例完成复合验收；R8 保持 5/30（17%），未发布或
重启活跃客户端。


## 2026-09-15：真实动画阴影回归发现并修复静态缓冲读取

此前“阴影通道执行通过”只验证了调用未出错，不能证明动画投影正确。
新增 `check-p48-viewport-animation.ts --shadow`，使用来源已记录的双骨骼连续网格，
在 z=-1 的灰色接收面上分别拍摄 tick 0/30/60 的阴影开/关画面，对同一时刻接收面
变暗像素进行比较。初次发现网格弯曲但阴影仍为绑定姿态直条，失败证据保留于
`artifacts/p48-viewport-animation-CawtfR`。

根因：调用方传入 deformedBuffer，但 ModelShadowPass 的位置属性仍绑定静态
44 字节顶点缓冲。现改为读取蒙皮 64 字节输出中的位置，UV 继续读取静态缓冲；
未绑定动画时沿用原静态路径。修复后实际图像的影子跟随变形，三个时刻的阴影
中心 x=149.49/170.33/189.76，像素数 1130/1120/1002。证据与开关对照 PNG：
`artifacts/p48-viewport-animation-v7L3oT`，实际 tick 60 图像已查看。

`node scripts/check-p44-shadow-depth.ts --receiver` 静态接收、透明裁切及发光回归
通过，证据 `artifacts/p44-shadow-depth-yGRZPX`；定向 lint 通过。
本证据覆盖 Studio 正常 WebGL 场景通道的动态投影，不证明原生 Player 动态阴影
同帧一致，也未覆盖动态描边、法线贴图和复杂资产。P48 综合验收继续，R8 仍为
5/30（17%）；未发布或重启活跃客户端。


## 2026-09-15：蒙皮切线的实际法线贴图着色验证

`check-p48-viewport-animation.ts --normal` 增加真实 Electron/WebGL 场景对照。
入口校验输入快照 GLB 与 ANALYTIC-CHAIN 原始双骨骼资产完全一致，避免把专用
取样坐标用于其他模型。测试夹具在渲染资源层加入原创 1x1 倾斜法线 PNG
(RGBA 218/128/218/255)、对应 SHA-256/尺寸预算及解析可得的 +X 静止切线；
使用实际 GPU 蒙皮输出，比较贴图 scale=0/1 与 tick 0/30/60 的 3x3 内部像素。
关闭贴图时上下段绿色通道均为 211；开启后下段平移保持 238，上段旋转后为
238/232/215，证明切线空间光照随骨骼旋转变化。实际画面已查看。

证据 `artifacts/p48-viewport-animation-CumLEQ`；阴影与法线组合回归
`artifacts/p48-viewport-animation-5VTaiF` 通过。TypeScript、定向 lint 通过。
最初两次测试夹具分别遗漏图片预算记录和静态切线，被现有验证正确拒绝；
补齐真实 PNG 元数据与解析切线后通过，未放松产品校验。

范围：生产 Studio 场景渲染适配器的动态法线贴图效果。本次材质注入在测试
夹具层，不代表完整法线贴图导入、重导入或原生 Player 同帧验收；动态描边、
跨端材质/阴影、复杂资产及性能仍需继续。R8 保持 5/30（17%），未发布或重启
活跃客户端。


## 2026-09-15：Studio/原生 Player 动态阴影对照

新增 `scripts/check-p48-shadow-native.ts <project> <studio-evidence>`，复用 Studio
固定 tick 0/30/60 的阴影开/关快照，复制项目至独立证据目录，写入与 Studio
解析平面一致的原创接收面 GLB，原生 Player 实际输出六张 PNG。两端使用相同
相机、动画绑定、光方向和阴影参数，对灰色接收面因投影而变暗的像素比较。

证据 `artifacts/p48-shadow-native-yQaCbW/result.json` 记录 Player 二进制哈希、
逐帧阴影像素数、中心及交并比。三个时刻中心差约 0.500/0.045/0.027 像素，
IoU 为 0.9860/0.9964/0.9980；原生阴影中心随动作从 x=149.49 移至 189.77。
既定阈值中心差 <2 像素、IoU >0.85，已通过。tick 60 实际 Player 画面已查看；
TypeScript、定向 lint 通过。

Player 在绘制前将蒙皮输出替换实例网格缓冲，阴影通道读到的已经是变形结果，
本次无需修改原生产品代码。结果覆盖通用双骨骼网格和解析接收面的动态投影，
不等于完整材质、复杂资产或性能验收。动态描边、法线贴图完整导入与跨端画面
仍需推进。R8 保持 5/30（17%），文档与看板下载同步，未发布或重启活跃客户端。


## 2026-09-15：封闭双骨骼网格与动态描边实际检查

新增 ANALYTIC-CHAIN 封闭体变体，`check-p48-animation-resource.ts --solid`
通过导入、快照、资源准备、取消和过期拒绝；解析预期保留 z，继续覆盖平移、
旋转、非均匀缩放和混合权重。证据 `artifacts/p48-animation-resource-NVYHLK/project`。
GPU 实测 0/30/60 数值对照通过：`artifacts/p48-webgl-skinning-s2lbAU`。

`check-p48-viewport-animation.ts --outline` 在生产 Studio WebGL 渲染通道为测试
资源设置红色描边，比较 width=0 与 0.06 的三个固定时刻。关闭时红色像素为零，
开启后为 476/444/445；轮廓中心 x=115.71/141.42/165.61，随变形移动且接近
模型中心。tick 60 实际画面已查看，证据 `artifacts/p48-viewport-animation-90WwiO`。
TypeScript、定向 lint 通过。

范围仅为实际渲染适配器及原始 GPU 数据验证；测试层注入的描边材质不等于
完整材质持久化、导入或原生 Player 描边同帧验收。P48 综合验收继续，R8 保持
5/30（17%）；未发布或重启活跃客户端。


## 2026-09-15：普通材质编辑/发布保留动画身份与跨端描边

新增 `check-p48-animation-republish.ts` 在隔离项目使用 model.edit 的 material.set
修改描边，通过 ChangeSet 原生审批后执行普通 model.resource.publish。首次真实
复现发布 GLB 丢失语义顶点映射，动画资源重读报 Missing skin mesh。修复共享
ModelResourceService 的观察导出与发布导出，统一携带 includeSourceVertexIds，
保持模型/顶点身份穿过材质编辑和渲染顶点拆分。该元数据为派生数据，不改变源权限
或动画源；会增加 GLB 字节量，性能/资源预算验收仍需覆盖。

验证：材质编辑、原生审批、发布、ready 查询、动画资源重读、回滚和恢复通过，
证据 `artifacts/p48-republish-1cyomY`。实际保存的描边 GLB 经 Studio/Player 固定
0/30/60 同帧验证，`check-p48-viewport-animation.ts --native --outline-parity`
同时检查主体像素与红色描边。描边中心差为 0.004/0.241/0.168 像素，IoU 为
0.9916/0.9229/0.9451；证据 `artifacts/p48-viewport-animation-pBJBNC`。Player
实际 tick 60 画面已查看。静态材质发布回归 `check-p44-scene-material.ts` 通过：
`artifacts/p44-scene-YwG1mD`；TypeScript 与产品代码定向 lint 通过。

本增量补齐实际材质持久化、发布、动画重读和描边跨端画面；复杂资产、完整法线
贴图导入/跨端和 P48 综合验收仍待完成。R8 仍为 5/30（17%），未发布 Studio
安装包或重启活跃客户端。


## 2026-09-15：嵌入法线 PNG 的动画 GLB 与跨端实际画面

通用双骨骼 GLB 新增内嵌原创倾斜法线 PNG 变体，resource 检查新增 --normal-map。
真实导入计划保留 normalTexture、图片依赖与切线，快照重建、后台资源准备和
取消回归通过：`artifacts/p48-animation-resource-Ij7jfK/project`。

实际场景检查现在使用生产 loadImportedModelTextures 读取预览资源中的图片，
验证 SHA-256/预算、解码并上传 GPU；不再假设所有资源都没有贴图。新增 --lit
固定方向光，防止仅用无光场景的一致性误判法线效果。Studio/Player 实际对照：
`artifacts/p48-viewport-animation-WLrki3`，tick 0/30/60 内部 RGB 平均差
0/0.0527/0.1584，轮廓误差在一像素内。解析坐标处下段绿色通道保持 164，
上段为 164/161/153，符合平移稳定、旋转变暗；Player tick 60 画面已查看。

最初无方向光对照不足以证明贴图效果，保留记录后增加方向光重新验证。
修复检查脚本中上一轮新增可选 outlineParity 对象的推断类型问题后，TypeScript
与定向 lint 通过。范围是完整导入资源到渲染器/Player 的图片链路，尚不代表
复杂通用资产、性能及整个 P48 综合验收。R8 保持 5/30（17%），未发布或重启
活跃客户端。


## 2026-09-15：动画进入视口与选择包围盒

新增实际 WebGL --bounds 检查，将封闭双骨骼网格放在屏幕左侧，tick 0 完全不可见，
tick 60 随动画进入。首次发现 projectBounds 返回 left=0/right<0 的反向选择区域，
失败证据 `artifacts/p48-viewport-animation-fcUDtS`。现对裁剪后宽高非正的矩形返回
null，避免生成无效选择范围；静态和动画共用此逻辑。

复查 `artifacts/p48-viewport-animation-6ROUoS`：初始像素 0、选择区域 0；进入后
1891 个网格像素均在动态区域内（容许 1px 光栅边缘），溢出 0。静态模型处于上下
左右四个屏幕外方向时均无像素与选择区域。TypeScript、定向 lint 通过。

该检查覆盖视口平面边界，不证明穿越近/远裁剪面时的保守投影。该情况及 P48-02
综合核验继续，R8 保持 6/30（20%），未发布或重启活跃客户端。


## 2026-09-15：近/远裁剪面的保守包围盒投影

实际 --bounds 测试复现远裁剪面外模型无像素却仍返回选择区域，失败证据
`artifacts/p48-viewport-animation-3d9Mr8`。新增纯计算 projectClippedBounds，
将转换后的包围盒十二条边按 WebGL 近/远深度平面裁剪，再做透视除法及视口裁剪。
这样保留穿越近裁剪面的交点，避免只丢弃相机后方角点而缩小可选范围；完全位于
裁剪范围外或无正面积的区域返回 null。静态与动画共用投影，不改写权威几何。

实际 WebGL 证据 `artifacts/p48-viewport-animation-RhLN11`：近/远完全裁掉时
无像素与选择区域；近面穿越时 76800 个可见像素均在 320x240 区域内；动画进入
视口与四向静态离屏回归保持通过。`check-p48-clipped-bounds.ts` 使用独立解析
近面交点验证精确 45..55 像素边界，并覆盖相机后方、近/远拒绝、正交深度穿越、
离屏与非法输入。TypeScript、定向 lint 通过。

P48-02 的裁剪边界缺口已补齐，其他综合证据仍按条目审计核对；R8 保持
6/30（20%），未发布或重启活跃客户端。


2026-09-15 P48-02 条目核验通过：GPU 蒙皮、动画包围盒、裁剪边界、静态兼容及
异常恢复已逐项对应实际证据，详见 P48-ACCEPTANCE-AUDIT.md。新增四类渲染异常
清帧/恢复检查（p48-viewport-animation-yzO4k2）；原生 4161 顶点/多级 GPU bounds
与八项影响检查、实际 Player 快照、WebGL 和静态阴影回归通过。R8 更新为
7/30（23%），下一项 P48-03。实际看板证据 artifacts/round08-board-ui-0opL76，
类型检查通过。P52 性能、完整阶段、负责人验收及发布未计完成。


## 2026-09-15：双实例组合播放与跨端恢复画面

新增 viewport 检查 --instances：使用共享 controlAnimationInstance 为同一资源
生成两个独立实例，六个时刻组合验证播放/暂停/恢复、定位、1/2 与 2 倍速、循环
以及小数位置；期望源时间使用独立算术表验证。每组状态经 JSON 序列化恢复并重建
GPU 资源，Studio 图像须逐字节一致；原生 Player 使用保存的同组快照实际绘制。

证据 `artifacts/p48-viewport-animation-NJeUEC`：六组双实例及三个基础帧通过；
单实例中心误差最大 0.646 像素，所有轮廓在 1 像素对应范围，内部像素颜色一致。
实际双实例 tick 105 画面已查看。原生采样控制回归 51 例通过：
`artifacts/p48-native-instance-Z54S2S`。TypeScript 与定向 lint 通过。

初次用两实例合计像素质心比较失败（p48-viewport-animation-7g9Rps）：边缘覆盖
差异改变两物体面积权重，整图质心不足以定位单实例偏移。现对左右独立实例分别
比较，仍保留全轮廓 1px 和内部颜色检查。封闭体基础单帧质心检查另有 1.045px
失败记录（p48-viewport-animation-5hNTay），未作为通过证据；后续需核对其光栅
覆盖阈值与具体几何差异，不能由本次平面网格结果代替。

本次验证共享控制器、状态序列化和实际渲染器；完整 Studio 界面组合操作与项目
保存恢复仍待 P48-03 综合核验。R8 保持 7/30（23%），未发布或重启活跃客户端。


## P48-03 Studio 保存播放设置入口（2026-09-15）

场景动画绑定面板新增播放/暂停、循环开关、定位与有理速度输入；复用共享
scene.animation.control / scene.mesh.animation 命令和既有提案确认、审计、撤销。
操作修改选中实例的已保存播放基准（anchorTick），不是运行中实时遥控。

真实隔离 Studio 检查：暂停、定位 7.5、速度 1/2、关闭循环分别预览时不写入，
确认后场景状态正确，撤销后场景文本逐字节恢复；原有绑定、移除和撤销继续通过。
证据：artifacts/p48-import-full-uwjk0k/app/artifacts/p36-model-document-ui-Op072b，
含 animation-playback-controls.json 和 animation-scene-binding.png。
首次样式检查发现定位/速度按钮使用原生边框（p48-import-full-4hLrsC），已改为
现有操作组样式；复测按钮样式、面板无横向溢出通过，并实际查看 150% 截图。
TypeScript 和定向 lint 通过。

播放恢复按钮、完整多实例界面组合及项目重开仍待进一步验收，不据此勾选
P48-03。R8 仍为 7/30（23%），Goal 继续；未发布、未重启用户客户端。


## P48-03 综合核验通过（2026-09-15）

真实 Studio 双实例绑定生成不同 instanceId；对第二实例连续暂停、定位 17.5、
速度 3/2、恢复播放，每一步首实例状态保持不变，预览不写入。关闭工程工作区、
重新打开并重载界面后，场景文本逐字节一致；切换两个对象，位置及速度输入正确。
证据：artifacts/p48-import-full-7jhboV/app/artifacts/p36-model-document-ui-3w40il/
animation-instances-reopened.json。单操作循环开关及确认/撤销也在同次运行通过。
当前共享命令、真实 MCP 原生审批、运行时脚本、46 tick 与 31+15 tick 存档恢复、
原生 Player 回归：artifacts/p48-animation-authoring-YjvXiy。
结合 p48-viewport-animation-NJeUEC 六组双实例实际画面及 JSON 恢复、
p48-native-instance-Z54S2S 的 51 例控制检查，P48-03 按条目范围通过。

R8 更新为 8/30（27%）；下一项 P48-04 跨端固定时刻姿态和画面综合验收。
工程重开检查只证明保存状态与界面恢复，不替代重开后的跨端逐帧画面审计。
先前封闭体 1.045px 质心失败仍待 P48-04 解释。阶段整体、负责人验收、发布未完成。

另发现：通过命令给已打开场景新增对象，项目索引更新但场景树仍保留旧内容
（失败证据 p48-import-full-NGhTAC）。本次在打开场景前准备双对象，再通过真实
界面绑定/控制；未声称修复外部编辑刷新，后续需修正该共享场景同步问题。


## P48-04 封闭体光栅覆盖复核（2026-09-15）

原失败 p48-viewport-animation-5hNTay 的 tick 60 二值轮廓质心仍为 1.044876px；
该统计把所有超过色差阈值的边缘像素等量计数，受两端抗锯齿覆盖差异影响。
新增相对纯色背景的 RGB 距离加权质心（每实例独立），保留二值质心诊断，
继续要求双向轮廓 1px 对应、内部 RGB 平均差 <4、背景每通道差 <=1。
加权标准限于本测试的纯色背景/隔离对象场景，不能泛化到任意游戏截图。
check-p48-contrast-centroid.ts 验证解析中心、部分边缘强度变化、故意平移 2px
必须超过 1px 门槛、空图拒绝；未通过提高原门槛使失败消失。

当前真实复测：artifacts/p48-viewport-animation-ft0xTc/native-parity.json。
封闭双骨骼网格 0/30/60 与六组双实例控制画面通过，加权质心最大 0.105918px，
轮廓超出 1px 的像素为 0，内部平均通道差最大 0.090121。两端 tick 60 实图已查看。
此证据解释旧质心失败，不声称光栅输出逐像素相同；旧失败保留用于追溯。
TypeScript、定向 lint、解析与反例检查通过。渲染产品代码未改动。
P48-04 的完整工程重开后跨端帧对照尚待补齐；R8 保持 8/30（27%）。


## P48-04 综合核验通过（2026-09-15）

真实 Studio 双对象测试工程 p48-import-full-5VqlzB 完成动画导入、分别绑定、
连续控制及工程关闭/重开；对象位置通过共享变换命令持久化为 -1 与 1.3。
新增 --saved-scene 检查重新打开该工程，用生产 projectSceneToRenderSnapshot
读取保存的对象身份、变换和动画绑定。观察相机固定；未重新制造播放实例状态。
ProjectManager 关闭重开场景文本逐字节一致；GPU 释放重建同 tick PNG 一致。

跨端证据：artifacts/p48-viewport-animation-G7CTyp，包含 reopened-scene.json、
snapshot-instances-0/30/60.json、两端 PNG 和 native-parity.json。
保存实例的 0/30/60 三组画面：加权质心最大 0.133726px，双向轮廓均在 1px 内，
内部 RGB 平均差 0；两端 tick 60 实际图已查看。TypeScript、定向 lint 通过。

结合前述解析 GPU 顶点/姿态、平面和封闭网格多实例固定时刻帧、持久化描边
p48-viewport-animation-pBJBNC、真实法线贴图 WLrki3、阴影 p48-shadow-native-yQaCbW，
P48-04 按条目范围通过。此为现有支持子集及通用解析资产验证，不代表 P51 morph、
复杂角色、P52 性能或所有材质/硬件已验收。光栅边缘允许明确公差，不声称逐像素相同。
R8 更新为 9/30（30%）；下一项 P48-05。阶段整体、负责人验收及发布仍未完成。
