# P49-02 混合树与分层进展

2026-09-15：内部纯采样核心首轮通过。P49-02 未完成，R8 保持 11/30（37%）。

## 局部姿态分层

`studio/animation/animation-pose-layers.ts` 提供顺序覆盖层与附加层。层有语义 ID、
权重和显式骨骼/节点遮罩；null 覆盖全体，空遮罩不影响任何目标。遮罩不自动
扩展到子骨骼，各骨骼先合成局部姿态，再交给既有层级与蒙皮求值。

- 覆盖层：平移/缩放线性插值，旋转复用最短路径球面插值。
- 附加层：平移使用 sample-reference；缩放使用 sample/reference 比例；旋转
  使用 base * slerp(identity, inverse(reference) * sample, weight)。
- 同一数组中的层顺序决定叠加顺序；不依赖对象枚举顺序。
- 检查目标集合、重复 ID、权重、有限值、奇异四元数与附加参考缩放；禁用层也
  校验参考姿态，避免开启时才暴露错误。层数最多 32，单姿态集最多 16384 目标。

`scripts/check-p49-pose-layers.ts` 已执行通过：上身遮罩不改变骨盆、骨骼权重、
覆盖端点、空遮罩、零权重、非交换轴旋转叠加、参考平移/缩放、层顺序、JSON
恢复、输入不变与非法数据拒绝。首次端点测试误用浮点严格相等，改为 1e-12
旋转容差；平移和缩放仍严格相等，没有更改采样结果来迎合断言。

## 嵌套一维混合树

`studio/animation/animation-blend-tree.ts` 按稳定节点 ID 求值，片段叶子保留独立
播放时钟。一维节点用数值参数在两相邻阈值间插值，范围外钳制到端点，可嵌套。
所有叶子必须使用同一源和模拟 tick 频率；节点/子项声明顺序不改变输出。
整图检查循环、引用、重复阈值、参数与预算（256 节点、每节点 64 子项、深度 16）。

`scripts/check-p49-blend-tree.ts` 已执行通过：两层树解析结果 17.5、tick 7 时为
24.5；边界钳制、节点/阈值倒序、序列化恢复、输入不变、循环、时钟冲突、重复
阈值和缺失/NaN 参数拒绝。TypeScript 和定向 lint 通过。

## 后续验收

这两个模块尚未进入公开资源协议或能力发现，不能据此宣称 Studio 已支持完整
分层动画。下一步补严格 JSON 协议与资源依赖、共享命令/MCP、状态机/脚本接入、
原生同义求值、GPU 姿态和真实上下身分层画面、保存重开与审计回滚。
二维混合、图形编辑以及性能优化未由本次一维核心证明；完整 P49-02 仍待验收。

## 混合树协议与只读 MCP（2026-09-15）

animation-blend-tree.schema.json 为 1.0.0 严格闭合结构，嵌入既有播放实例协议。
宿主 parseAnimationBlendTree 验证 2 MiB、节点/叶子实例唯一性、实际片段引用、
速度与共同模拟时钟、阈值重复/溢出、未知边与全图循环/深度；错误保留 JSON
字段路径。AJV 仅在宿主，未进入 renderer 的纯求值模块。

animation.blend_tree.sample 已接入共享命令、真实 Engine MCP、animation.describe。
参数为源路径/hash、树路径/hash、模拟 tick 和数值参数；树路径固定在
animations/blends/*.blend.json。返回版本对应的局部姿态与皮肤 palette，工具不写
项目或产生画面。能力发现标记只读树采样，未将完整 blend-trees/layers 宣称可用。

证据 artifacts/p49-blend-tree-mcp-2G0TNu/result.json：解析结果、十一类字段级
拒绝、非法 JSON/超预算、真实 MCP 与内部采样一致、过期树与越界路径拒绝、
源/树内容不变。能力发现回归 p48-animation-discovery-aDmorU、TypeScript 与
定向 lint 通过。分层资源协议、树/层写入事务、原生求值和完整实际画面仍待补，
P49-02 未勾选，R8 11/30（37%）。

## 统一树/分层资源与蒙皮采样（2026-09-15）

animation-layer-stack.ts 将基础树、覆盖/附加层、权重参数和显式遮罩连接到同一
纯采样流程。附加层可使用源静止姿态或独立参考树；完成局部合成后直接进入既有
animationSkinPalette，不另造层级或逆绑定路径。跨树要求共同模拟时钟及唯一
叶子实例 ID，合计最多 256 节点、32 棵树和 32 层。参数权重要求有限的 [0,1]。

animation-layer-stack.schema.json 与宿主解析器检查闭合结构、内嵌树、跨树引用、
实例/层身份、源中的语义遮罩目标与重复条目；4 MiB 文档预算，错误保留字段路径。
不把采样后的姿态缓冲当成创作源；JSON 保存树、播放实例、层与引用关系。

scripts/check-p49-layer-stack.ts 执行通过：在 tick 30 基础树让骨盆移动至 x=3，
上身覆盖层独立以 0.5 权重旋转手臂；手部蒙皮结果为
(3-sqrt(0.5), 1+sqrt(0.5), 0)，误差 <1e-12。静止参考附加层结果一致；
零权重、序列化恢复、输入不变、缺失/越界参数、时钟和基础引用拒绝通过。
严格解析另通过十类字段级拒绝和超预算输入。TypeScript、定向 lint 通过。

尚未公布层栈 MCP/写入事务，也未接原生求值/GPU/完整 Workbench。此结果仅证明
组合后的内部资源协议与 CPU 采样链路，不代表 P49-02 完成。R8 保持 11/30（37%）。

## 层栈共享命令与受控写入（2026-09-15）

animation.layer_stack.sample 接入共享注册器与实际 MCP，严格限定
animations/layers/*.layers.json 路径，校验源/层栈双哈希后返回 CPU 姿态和蒙皮
palette。animation.describe 公布层栈协议和采样/预览命令；没有宣称原生分层
播放、GPU 分层画面或 P49-02 已完成。

animation.layer_stack.preview 校验完整层栈与当前源，返回语义 write 操作；
animation.layer_stack.write 仅作为 ChangeSet 受控变更，执行时重新校验资源。
支持 expectedStackHash=null 新建及已知哈希更新，沿用原生审批、审计和逆向回滚。
没有新增 Studio 权限或直接写入 MCP 工具。

证据 artifacts/p49-layer-stack-mcp-C0V4vx：实际 MCP 采样匹配解析姿态与 palette；
源/栈过期、路径越界、缺失/越界权重拒绝；预览不写；预览后源变化使 apply 拒绝；
重新预览后原生 apply、逆向提案/apply 精确还原、新文件创建通过。
首次过期测试错误地提交了完整提案返回对象，复核后改为仅 id/proposalHash 并
重跑以上全部检查，最终证据证明资源变化拒绝，不使用早期参数错误作为证明。
TypeScript、定向 lint 和能力发现 p48-animation-discovery-YdsKn1 通过。

下一步仍需原生层栈求值、GPU/Studio 场景绑定、脚本控制与实际画面验收。
P49-02 未勾选，R8 保持 11/30（37%）。

## 原生局部姿态分层合成（2026-09-15）

crates/player/src/animation_pose_layers.rs 实现原生覆盖/附加层合成，复用 Player
四元数最短路径插值；附加差旋转按 inverse(reference)*sample 计算，再右乘基础
姿态。显式语义遮罩、层顺序、参考缩放比、预算/有限值/奇异参考检查与 TypeScript
一致。此模块接收已采样姿态，尚不是原生层栈资源解析或场景绘制入口。

scripts/check-p49-pose-layers.ts 产生共享 JSON 夹具并执行实际 Rust 测试。
证据 artifacts/p49-native-pose-layers-IzAttI：十组组合逐目标、逐 TRS 分量与
TypeScript 误差 <1e-12；包括空层、空遮罩、零/完整权重、覆盖顺序、附加参考、
非交换 X/Y 轴旋转和反号四元数。五类非法权重/重复层/未知遮罩/不完整目标集/
禁用层奇异参考均拒绝。TypeScript 与定向 lint 通过。

仍需原生混合树/层栈资源加载、脚本/场景绑定、GPU 与完整 Studio 分层画面。
没有据低层合成测试宣称 Player 已支持完整层栈播放；P49-02 未勾选，11/30（37%）。

## 原生嵌套混合树（2026-09-15）

animation_blend_tree.rs 接入嵌套一维图求值，片段叶子通过现有 native
sample_instance 采样，节点混合复用已验证的原生局部姿态合成。保留独立播放
锚点与共同模拟时钟，阈值排序不依赖声明顺序，检查节点/实例身份、未知边、
重复/溢出阈值、循环和深度预算。此接口由资源层提供叶子采样回调，尚不执行
项目文件读取或源/树哈希加载。

证据 artifacts/p49-blend-tree-mcp-TL3QGu/native.json 与 native.log：实际 Rust
测试在 tick 0/7/30/60/73、原顺序和倒序图共十组中，逐目标 TRS 与 TypeScript
误差 <1e-12；含循环边界后的片段采样。三类原生非法图（循环、重复阈值、时钟
冲突）拒绝。该脚本内的严格协议与实际只读 MCP 回归也通过。
TypeScript 与定向 lint 通过。尚缺原生完整层栈资源、场景/脚本绑定和跨端画面；
P49-02 未验收，R8 11/30（37%）。

## 原生树与层栈联合求值（2026-09-15）

animation_layer_stack.rs 组合原生 Tree 与局部姿态层，使用现有 AnimationResource
执行真实叶子采样。校验全栈节点预算、独立实例 ID、共同模拟时钟、树引用、参数
权重、覆盖/附加模式与参考定义；保留创作层序，附加层可引用源静止姿态或独立树。
该模块是无设备求值层，尚未承担文件路径/哈希准入或场景绑定，不能据此声称
原生 Player 已支持完整层栈播放。

scripts/check-p49-layer-stack.ts 新增共享原生夹具；证据
artifacts/p49-layer-stack-mcp-Gkdk72/native.json 与 native.log。四种栈（覆盖、
静止参考附加、顺序叠层/独立树参考、嵌套树基础）×五个 tick（0/30/60/73/10000）
×三种权重（0/0.5/1），共 60 组逐目标 TRS 与 TypeScript 误差 <1e-12。
原生非法定义拒绝检查通过。此前双骨链解析手部位置/层级 palette 断言保留；
当前原生对照测的是局部姿态，不将其扩大成原生 palette 或画面验收。

同次实际 MCP 只读采样、预览不写、原生应用、过期源拒绝、逆向精确回滚、新建
层栈均通过。TypeScript 与定向 lint 通过。下一步是资源加载准入、场景/脚本
绑定以及 GPU/完整 Studio 分层画面。P49-02 未勾选，R8 保持 11/30（37%）。

## 原生层栈资源加载（2026-09-15）

animation_layer_resource.rs 将源文件与层栈定义按各自 SHA-256 配对，层栈路径
限制为 animations/layers/<name>.layers.json，检查链接/reparse point、项目根目录
归属和 4 MiB 字节预算。读取后解码严格结构，采样时通过联合求值器完成图、
参数、遮罩和真实叶子校验；evaluate 复用现有 source.bind_poses 入口。
AnimationResource 新增语义目标的静止姿态访问，不暴露运行时句柄。

artifacts/p49-layer-stack-mcp-Fp44Hm/native.json 与 native.log：60 组用实际文件
读取后的姿态与直接求值结果分别对比 TypeScript，分量误差 <1e-12；源/层栈旧哈希、
路径穿越、4 MiB 超限和非法定义经加载及采样路径均拒绝。实际 MCP 采样及预览/
应用/过期拒绝/回滚/新建回归通过。共享 AnimationResource 的状态机 Player
三入口回归（p49-machine-script-sjed4J/project）重新通过。

evaluate 的原生网格/palette、场景绑定、脚本层参数以及 GPU 跨端画面尚未验证，
本项不能替代完整播放验收。下一步接实际发布网格与场景运行；P49-02 未勾选，
R8 11/30（37%），未发布或重启活动 Studio。

## 层栈实际网格与原生 GPU 顶点（2026-09-15）

scripts/check-p49-layer-mesh.ts 使用已有来源记录的双骨链发布 GLB（复制自
p49-native-machine-mesh-eOz5Lt），通过同源独立播放偏移构成上身覆盖、静止参考
附加和顺序覆盖/独立参考附加三种栈。五个 tick ×三种权重共 45 组，每组由
LayerResource 从版本配对文件加载，并执行 evaluate 的实际网格绑定。

artifacts/p49-layer-mesh-PHecu6/fixture.json 与 native.log：原生 palette 与
TypeScript 层栈矩阵误差 <2e-6；真实非 CPU wgpu 设备计算并打包所有蒙皮顶点，
读回位置与“TypeScript 矩阵 × GLB 原始位置 × 源文件语义权重”逐顶点对照，
误差 <1e-5。验证顶点数量一致、错误 mesh 身份拒绝，权重零/一确实产生不同矩阵。
TypeScript 与定向 lint 通过。此处验证 GPU 顶点，不声称完成屏幕画面验收。

下一步为场景/脚本层栈绑定、GPU 跨端画面与完整 Workbench 播放/重开。
P49-02 仍未勾选，R8 保持 11/30（37%），未发布或重启活动 Studio。

## 层栈运行实例与恢复状态（2026-09-15）

场景绑定前补充 animation-layer-instance.ts：每个对象保存独立实例 ID、栈 ID、
当前 tick、参数和全体语义叶子的播放状态，避免用单片段状态替代整个层栈。
采样从不可变定义构造实例树；校验完整叶子集合、源/片段/时钟/循环模式身份，
复用现有片段时钟控制。支持统一或指定叶子的播放、暂停、seek、分数速度；
恢复解析限 1 MiB，并在接受状态前实际采样校验参数与图。

artifacts/p49-layer-instance-lJZoXD/result.json：嵌套树和叠层实例与直接采样一致，
暂停到 tick 10000 姿态不变，JSON 恢复后继续十 tick 与原时间线一致，1/2 速度
与半时刻采样一致，单叶 seek 不修改其他叶子；缺叶子、错引用、未来锚点、
倒退时间、越界权重、未知控制目标及超限状态拒绝。定义和输入不可变。
TypeScript 与定向 lint 通过。

此模块尚未接入公共场景绑定、原生脚本宿主或 Studio 播放入口；下一步仍需
上述接入和跨端运行/画面/重开验证。P49-02 未勾选，R8 11/30（37%）。

## 跨端实例恢复与网格采样入口（2026-09-15）

AnimationRuntime.sampleLayer 使用层栈运行实例生成现有网格 palette/vertex 数据。
原生 animation_layer_instance.rs 解析有预算的实例状态，校验原始叶子与恢复叶子
的身份/片段/时钟/循环模式、完整集合、参数、当前 tick 和锚点；LayerResource
新增 sample_instance/evaluate_instance，沿已校验源和定义采样并绑定网格。

artifacts/p49-layer-instance-ObQzIG/native.json、native.log：十种保存状态包括暂停、
tick 10000 恢复、继续运行、分数速度和独立叶子 seek，原生与 TypeScript 局部姿态
逐分量误差 <1e-12；五类非法状态及 1 MiB 超限拒绝。

artifacts/p49-layer-mesh-HIZXKZ：45 组实例经实际项目 AnimationRuntime.sampleLayer
输出的 palette 字节与 TypeScript 参考的 f32 编码相同；原生恢复实例生成的
palette/蒙皮输入与直接层栈一致，再实际提交 GPU，读回顶点误差 <1e-5。
该证据覆盖覆盖/附加/顺序叠层。TypeScript 与定向 lint 通过。

这些是资源/网格采样入口，公共场景绑定、脚本 API、完整 Studio 播放、跨端屏幕
画面和重开尚待接通及验证。P49-02 不勾选，R8 11/30（37%）。

## 层栈绑定协议与项目加载（2026-09-15）

新增 animation-layer-binding.ts 的 1.2.0 绑定封套，包含导入描述路径、源路径、
skin ID，以及层栈路径、源/栈哈希和完整运行实例；不使用单片段状态镜像。
animation-layer-project-runtime.ts 通过路径/字节预算、源/栈版本和完整实例校验，
复用项目 AnimationRuntime 加载当前网格/材质，生成含栈哈希的资源校验记录。
采样要求状态 tick 匹配；重新使用资源时 assertCurrent 同时校验导入依赖和栈文件。

artifacts/p49-layer-binding-GKXRVu/result.json：覆盖、附加和顺序叠层三种绑定，
实际项目加载后的 f32 palette 与参考编码完全一致，写入绑定 JSON 后重新读取/
重新加载的结果和资源版本相同。未知封套字段、路径穿越、源哈希错误、不完整
叶子状态、错误 skin 和采样 tick 拒绝；栈字节变化后旧资源及重新加载都拒绝，
恢复文件后正常。绑定文件未被采样改写。TypeScript 与定向 lint 通过。

当前是绑定封套及项目加载器验证，不是完整场景关闭/重开。尚未注册到共享场景
命令、原生脚本宿主、renderer 分发和 Studio 操作入口；后续必须补实际事务、
脚本运行和跨端画面。P49-02 未勾选，R8 保持 11/30（37%）。

## 原生场景层栈绘制（2026-09-15）

animation_draw.rs 的共享 live/snapshot 绘制准备加入 1.2.0 层栈分支，拒绝在
层栈绑定混入旧 state/machine 字段；检查完整实例 tick 等于渲染 tick，通过
LayerResource.evaluate_instance 生成实际蒙皮输入，复用 GPU 顶点、包围盒和
材质上传。旧 1.0/1.1 播放状态改为按版本必需，保留原生分发。

artifacts/p49-layer-draw-SpcBlQ：两个实例、覆盖/附加/顺序叠层三种模式及
0/0.5/1 权重，共九张真实 render_snapshot_png 画面。各模式非零权重与关闭层
的画面存在实质像素差异，三种零权重画面一致，释放重建后中间帧完全一致；
错误 tick、混入旧状态字段和过期 stackHash 拒绝。已实际查看 layer-0.png、
layer-2.png、layer-32.png：左侧骨链分别直立、覆盖弯曲、叠层更大弯曲，右侧
独立实例保持直立。旧单片段 authored 项目两时刻绘制回归通过；TypeScript 与
定向 lint 通过。

这是原生快照绘制验证，不代替脚本驱动 live Player、Studio renderer 对照、
公共场景事务或完整编辑器运行验收。下一步继续接这些入口。P49-02 未勾选，
R8 保持 11/30（37%），未发布或重启活动客户端。

## Studio 预览和 WebGL 层栈绘制（2026-09-15）

animation-resource-preview.ts 加入 1.2 绑定加载，返回已校验栈定义、路径/哈希及
依赖记录。AnimationResourceLoader 的共享键纳入栈版本，保留实例时钟独立性；
响应验证检查栈和源身份，内存预算包含机器/层栈定义。WebGL 动画资源使用完整
层栈实例生成 palette，并将完整绑定纳入每实例帧缓存。

真实 Electron 初次检查 p49-layer-viewport-MWFxdu/B7dhsT 暴露 schema 编译器
随采样导入 renderer，违反现有严格 CSP。已将 animation-layer-instance-sampling.ts
纯采样从主进程完整 schema 校验分离，保留叶子字段/引用/时钟及参数校验；没有
加入 unsafe-eval 或放宽 CSP。

artifacts/p49-layer-viewport-ktXFlT：生产 drawWebGl3D、三种模式、三档权重和两个
独立实例，共九帧。与 p49-layer-draw-SpcBlQ 原生 PNG 双向轮廓误差 <=1px，最大
对比度加权质心误差 0.2714px；每帧释放重建后 PNG 完全相同，错 tick 拒绝。
已实际查看中间覆盖与完整叠层截图。层栈预览/绑定加载证据
p49-layer-binding-vZQjyv，实例/原生恢复回归 p49-layer-instance-F1hdXL；旧加载器
取消、去重、重试、版本与预算回归通过。TypeScript 与定向 lint 通过。

上述为实际 renderer 绘制入口，尚未把 1.2 绑定注册进公共场景命令、场景投影、
脚本 API 和 Inspector。完整 Workbench 运行/重开及事务验收仍待完成，P49-02
未勾选，R8 11/30（37%）。

## 公共场景事务与投影（2026-09-15）

共享 scene.mesh.animation schema/authoring service 接受严格 1.2 层栈封套及完整
实例状态；写入前校验源/栈版本、导入描述、网格依赖和语义 skin，并在单片段、
状态机、层栈之间统一检查场景实例 ID 唯一性。scene.animation.control 对层栈
应用全部叶子的统一播放控制；RuntimeRenderSnapshot 与场景投影保留 1.2 绑定。

artifacts/p49-layer-scene-BkFPEC：实际 MCP 预览不写、原生应用、逆向精确回滚、
过期栈拒绝、新提案应用和重新读取；六种错误公共 schema 输入拒绝。保存场景
投影的完整绑定与输入一致，另执行共享暂停提案/应用，确认所有叶子停止，逆向
回滚后恢复，再回滚初始绑定。原状态机公共事务回归
p49-machine-scene-OUBUfl 通过。TypeScript 与定向 lint 通过。

当前还缺脚本宿主逐 tick/参数控制及 Inspector 层栈入口和完整 Workbench
运行验收。不可把场景投影等同于脚本可运行；P49-02 仍未勾选，R8 11/30（37%）。

## 脚本层栈资源发现（2026-09-15）

animationScriptResources 识别 1.2 绑定的叶子源身份，animationScriptMachines 跳过
层栈类型；新增 animationScriptLayers 校验路径/字节预算、源/栈哈希、完整定义和
实例状态，按栈路径去重并拒绝版本冲突。原生 attach_script_resources 对 1.2
加载 LayerResource、实际验证保存状态，并输出同结构 animationLayers 表。

artifacts/p49-layer-script-resources-Pu9Yaq：两份场景、独立对象实例共用源和栈，
TypeScript 与原生资源表完全一致，源/栈旧哈希均拒绝，输入场景未改写。旧状态机
脚本、Studio 适配器及原生 Player 三入口回归 p49-machine-script-uZnNfk 通过。
TypeScript 与定向 lint 通过。

当前只补齐脚本资源提供层；TS 调度请求、QuickJS 的 1.2 绑定解析、固定 tick
推进和层参数/叶子控制尚待接入，不据此宣称脚本可运行。P49-02 未勾选，
R8 保持 11/30（37%），未发布或重启活动客户端。

## QuickJS 层栈执行与 Studio 运行适配器（2026-09-15）

绑定结构解析提取为可与 QuickJS 原样共享的 animation-layer-binding-parser.js；
animation-layer-step.js 负责当前/下一固定 tick、参数更新、完整叶子身份/时钟
校验。脚本宿主识别 1.2 绑定，接收 animationLayers，使用已有
setAnimationParameters 更新数值混合参数、controlAnimation 控制整栈叶子，
每次 engine:snapshot 前自动推进一次。资源哈希与所有叶子模拟频率必须匹配。
Studio ProjectScriptRuntime 将层栈资源加入请求及执行版本，并接受层栈快照。

artifacts/p49-layer-script-rYkqc0：实际 QuickJS 两实例、12 tick，第一实例修改
参数并在 tick 3 暂停/tick 6 继续，第二实例独立运行。全程与 TypeScript 期望
状态一致，6+6 tick 恢复与连续执行场景相同；旧资源、跳 tick、越界权重拒绝。
原生 Player 观察、逐 tick 和批量执行均通过；Studio 编译 SDK 脚本、自动资源
发现、分段恢复结果亦一致，创作场景未被运行改写。六个真实运行快照保存在
render-fixture.json，尚未作为实际画面验收。旧状态机全路径回归
p49-machine-script-QZB5wH、TypeScript 与定向 lint 通过。

首轮检查发现宿主的绑定分发函数放在执行局部作用域，投影函数无法访问，已移到
共享 prelude 作用域。原生共用回归夹具原先将空 machine 表也视为机器实例，
修正条件并增加 layer 表对照，未删除原先状态机断言。

待完成：SDK 的层栈控制返回类型/独立叶子控制接口、Inspector 层栈选择与参数
入口、真实运行快照跨端画面和完整 Workbench 运行/重开。P49-02 仍未勾选，
R8 11/30（37%），未发布或重启活动客户端。

## SDK 独立叶子控制（2026-09-15）

模板及三个示例的 SDK 新增只读 AnimationLayerState；controlAnimation 的返回值
准确声明为单片段或层栈状态，调用方可用 'playbacks' in state 区分。新增
controlAnimationLeaf(objectId, componentId, leafInstanceId, control)，使用创作栈
叶子的语义实例 ID，只更改指定叶子，返回只读 AnimationPlaybackState；未知叶子
或非层栈绑定拒绝。支持原有 play/pause/seek/分数 speed 控制。

artifacts/p49-layer-script-fVTFsu：在完整层栈运行测试中增加 tick 8 的单叶 seek、
tick 9 的单叶 1/2 速度；最终全部叶子及第二实例均与 TypeScript 期望一致，
返回值身份/字段及冻结状态通过，未知叶子拒绝。Studio 用模板 SDK 实际编译
并运行类型收窄后的脚本，分段恢复和 Player 三入口继续通过。TypeScript 与
定向 lint 通过。旧用户项目的 SDK 迁移属于 P52 待办，未批量改写用户项目。

接下来补 Inspector 层栈绑定/参数/控制入口、真实脚本快照跨端画面及完整
Workbench 运行/重开验收。P49-02 未勾选，R8 11/30（37%）。

## Inspector 层栈绑定与参数事务（2026-09-15）

SceneAnimationEditor 的控制方式选择加入已有层栈文件，按定义创建完整叶子状态，
初始化参数为 0 并检查项目模拟频率，通过只读采样校验和已有 ChangeSet 提案绑定。
SceneAnimationLayerParameters 使用原有紧凑字段/动作区，提供数值参数预览、全部
片段播放/暂停；既有确认、拒绝、撤销流程共用，未改动全局视觉语言。

artifacts/p49-layer-editor-WIEyeO：真实 Electron + IPC + 注册器/ChangeSet，960×640、
280px 面板、100%/150% 缩放。读取并绑定栈，空数值禁用，参数预览不写、确认保存
0.5、撤销恢复 0；全部暂停后实际读取所有叶子 playing=false，撤销恢复播放。
字体/几何/无原生 outset 检查通过，150% 实际画面已查看（同实现前次 jKU4e7）。
旧状态机编辑器回归 p49-machine-editor-cvrFzw 通过。

补查发现主进程 ModelImportPreviewRequests 仍使用旧绑定解析，已加入 1.2 分发。
p49-layer-binding-ojeKG6：通过真实注册器后台 worker 的三种模式预览，其栈定义、
网格输入和资源校验记录与同步加载完全一致；混入旧字段和过期工作区请求拒绝。
TypeScript 与定向 lint 通过。测试只构建隔离验证窗口，未发版或重启用户客户端。

下一步是实际脚本快照跨端画面、完整 Workbench 绑定/运行/暂停/重开，以及按
P49-02 完整需求审计剩余混合能力。P49-02 未勾选，R8 保持 11/30（37%）。


## 完整 Workbench 与真实脚本快照（2026-09-15）

`check-p49-layer-workbench.ts artifacts/p49-layer-script-fVTFsu/project`
通过完整隔离 Electron 绑定预览/确认、参数 0.5 保存、运行/暂停/继续、双实例
参数隔离、单叶子半速控制、无诊断、创作文件不变、关闭打开与 renderer reload。
最终证据 `p49-layer-full-txp8iS/app/artifacts/p36-model-document-ui-ryTaF6`，
已检查实际暂停画面：两个连续蒙皮网格分别弯曲/直立。初次 q3e8it 虽逻辑通过，
窗口截图未清楚展示画布；最终测试补显式相机、足够窗口尺寸、滚动定位和画布
尺寸断言。未修改用户项目或重启活动客户端。

`check-p49-layer-script-render.ts artifacts/p49-layer-script-fVTFsu/render-fixture.json artifacts/p49-layer-draw-SpcBlQ/fixture.json`
使用六个真实脚本快照（tick 0/1/3/5/6/11），保持动画检查点原样，仅提供固定
观察相机、光源及分开对象的位置。实际原生渲染与生产 WebGL 绘制通过；两个
实例独立、暂停时另一实例继续、重建像素完全一致、错误 tick/哈希/额外旧 state
拒绝。原生证据 `p49-layer-script-render-MaMWIa`；Electron 证据
`p49-layer-viewport-d436qH`：双向轮廓 <=1px，最大加权质心偏差 0.27135px。
已查看原生 tick 1 实际画面；完整 Workbench 有独立现场截图。

能力发现改为准确公开层栈绑定/脚本/GPU/Inspector，明确一维树和 P50 图形编辑
边界；真实 MCP/schema 发现检查 `p48-animation-discovery-mlO4h3` 通过。
TypeScript 与新增验证脚本定向 lint 通过。文档/Checklist/工程说明及下载副本同步。

完整 P49-02 审计仍进行中，不将这些证据替代通用组合场景和后续条目验收。
二维混合树尚未实现；图形定义编辑归 P50，事件/挂点/根运动归 P49-03。
R8 保持 11/30（37%）；负责人验收和发布未执行。
