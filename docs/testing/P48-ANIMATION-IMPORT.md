# P48 动画导入实现记录

## 当前实现摘要（2026-09-15，历史记录之后不代表当前仍缺失）

已通过证据：GLB 导入及源/映射持久化、保守重导入合并、场景绑定和脚本控制、
Studio/Player GPU 蒙皮、双骨骼混合权重固定 tick 画面对照、取消/重开/回滚。
当前能力发现已与这些实现对齐；详见最新 P48 GPU 记录及 animation.describe。
重导入保留外部材质及其图片闭包已通过事务和重开验证。
仍待综合验收：动态法线贴图/描边/阴影画面、复杂通用资产与性能；身份删除迁移明确不支持，后续动画编辑/混合/IK/morph/LOD 仍未交付。
以下内容是按时间追加的历史记录，旧条目的“尚未实现”不覆盖较新的验证结果。


## 2026-09-15：二进制动画 accessor 读取基线

当前 P48-01 进行中，尚未勾选；R8 保持 5/30（17%）。

新增 `studio/animation/animation-gltf-accessor.ts`，读取时间、TRS、
关节索引、权重和列主序 MAT4 逆绑定矩阵。支持浮点、规定用途的归一化
整数、交错顶点属性、稀疏替换和带偏移的缓冲切片。读取前限制表大小、
计数和字节范围；拒绝非有限数、越界、不合法步长、错误用途、未知扩展、
重复/越界稀疏索引，以及不递增的时间。时间 min/max 必填并与最终数据比较。

转换依据为 [Khronos glTF 2.0 规范](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)
的 accessors、animation samplers 与 skins 定义。此层只解码源数据，
不负责骨骼引用、权重总和、四元数有效性或逆绑定空间语义校验；这些必须由
后续导入转换和冻结的 AnimationSource 校验完成。

验证（Windows，Node 24.11.1）：

- `node scripts/check-p48-animation-accessor.ts`：TRS、MAT4、归一化分量、
  交错/稀疏/切片缓冲，以及 22 个非法输入通过；数学数值由测试脚本构造，无外部资产。
- `node scripts/check-p37-gltf-accessor.ts`：原静态读取器回归通过。
- 两个新增 TypeScript 文件的 oxfmt、oxlint 与 `npm run typecheck` 通过。

未执行/未交付：GLB 动画完整导入、骨架及稳定身份映射、蒙皮空间转换、
源与映射持久化、导入预览/审批/审计/回滚、GPU、实际动画画面和原生 Player。
现有静态导入器仍明确拒绝动画/蒙皮，未因底层读取器增加而放开。

## 2026-09-15：TRS 片段转换与采样

新增 `studio/animation/animation-gltf-clips.ts`，使用显式节点目标和片段身份映射，
把 glTF 通道转成 v1 AnimationClip。轨道 ID 由片段、目标语义身份和属性派生，
关键帧 ID 由轨道身份和源时间派生；重排通道不会改变身份。支持一个源节点
映射到多个骨架目标，展开后检查总轨道与关键帧预算。

时间从秒换算为源 tick，保留小数而不量化；三次曲线切线从每秒导数转换为
每 tick 导数。固定零秒单帧片段扩展为一个源 tick，并在 conversions 中明确
报告；不支持的 morph、扩展、重复目标、无效映射及输出数量不符会失败。

`node scripts/check-p48-animation-clips.ts` 通过：LINEAR、SLERP、STEP、
CUBICSPLINE 的解析姿态；59 Hz 小数关键帧和切线换算；通道重排身份稳定；
多目标展开；常量片段；转换结果通过冻结 v1 源校验和序列化重开；10 个非法
输入。两个新增文件的格式、lint 与全项目类型检查通过。

此转换器仍是内部纯函数，不等于 GLB 导入功能可用；源快照、持久身份映射、
骨架/绑定空间、连续网格权重、事务及 UI/MCP 接入仍在 P48-01 后续工作中。

## 2026-09-15：保留祖先链的骨架转换

新增 `studio/animation/animation-gltf-hierarchy.ts`。通过显式节点/骨架语义映射，
生成普通节点和每个 skin 的骨架。骨架保留关节到根的全部祖先，包括非关节辅助
节点；动画目标映射包含普通节点及各骨架副本，避免丢失中间节点运动。骨骼 ID
由骨架和节点语义身份派生，源节点重排后不变。源 joint 顺序仅保留在内部映射中。

矩阵节点转换为 TRS，并重组比较；支持镜像/非均匀缩放，拒绝剪切、奇异矩阵、
矩阵与 TRS 混用、层级循环、多父节点、重复关节及非法 skeleton 根。扩展不静默丢弃。
此处得到的是源节点默认姿态，不宣称已解释 glTF inverseBindMatrices 的绑定空间。

`node scripts/check-p48-animation-hierarchy.ts` 通过：辅助节点/祖先链、多 skin、
语义映射重排、默认姿态世界矩阵、v1 源校验、五种镜像 TRS 矩阵及 10 个非法输入。
片段转换回归、相关文件格式/lint 和全项目类型检查通过。普通节点加 128 个
骨架副本最多 129 个目标，与片段转换的展开预算对齐。

后续接入：真实 GLB 容器、逆绑定矩阵转换和网格权重、持久身份映射及源快照，
再接入导入事务和人机入口。P48-01 保持未完成，未增加验收计数。

## 2026-09-15：网格顶点权重转换

新增 `studio/animation/animation-gltf-weights.ts`，将源 JOINTS_0/1 与 WEIGHTS_0/1
转换为骨骼和顶点语义 ID。两个属性组统一合并/归一化，返回发生合并或归一化的
顶点 ID；保留最多八个源影响，不静默裁剪额外属性组。零权重槽也检查关节引用。
顶点身份必须对应源顶点顺序，后续几何拆点需显式传播权重，不能按新数组位置猜测。

`node scripts/check-p48-animation-weights.ts` 通过：语义映射、双属性组、重复骨骼
合并、统一归一化、量化整数/交错缓冲和 8 个非法输入；序列化与无副作用重读一致。
相关格式、lint 和全项目类型检查通过。权重转换尚未接入完整导入事务及实际变形
验收；逆绑定矩阵空间转换仍是后续工作，P48-01 未勾选。

## 2026-09-15：逆绑定保留与协议兼容性证据

新增 `animation-gltf-bindings.ts`：按 joint 语义映射保留原始逆绑定矩阵，缺省
使用单位矩阵；允许 accessor 多于 joint 数量，检查仿射及可逆性，单独报告与
默认节点姿态不互逆的骨骼。不会用默认节点姿态重算、覆盖原始逆绑定矩阵。

`node scripts/check-p48-animation-bindings.ts` 通过原值保留、额外矩阵、缺省单位
矩阵、默认姿态不匹配的解析变形、序列化及 5 个非法输入。格式、lint、类型检查
及冻结 v1 schema 哈希检查通过。

发现需要显式演进的协议限制：v1 强制 defaultBoneWorld * inverseBind = identity，
但 glTF 默认姿态可以不同于绑定姿态。测试中默认位移 2、逆绑定位移 -1、顶点 x=3，
正确结果为 x=4；用默认姿态重算逆绑定会错误得到 x=3。另见上文链接的 Khronos
规范：蒙皮节点自身变换不应用于蒙皮结果。

下一步新增版本化绑定语义并保留旧 v1 行为、加入明确迁移和发现信息，之后接通
完整导入；不得修改冻结 schema/hash 或将有效 GLB 数据静默重写以通过旧校验。
当前 reader 仍限制可逆仿射逆绑定矩阵；完整 GLB 支持范围需在导入报告中明确。

## 2026-09-15：1.1 绑定协议与迁移实现

新增独立 1.1 schema，要求每个 skin 指定 rest-pose 或 mesh-to-joint。
旧模式保留原逆绑定一致性要求；新模式保留源网格到关节矩阵，CPU 调色板不再
额外右乘网格绑定矩阵。两种版本共用源读取、查询、预览和采样实现，describe
返回两个 sourceSchemas；旧 schema、实例协议和原生审批路径未改变。

`migrateAnimationSourceTo11` 是显式纯迁移，不自动写文件或改变历史源。
`node scripts/check-p48-animation-source11.ts` 通过 121 个采样姿态及动态蒙皮
调色板的迁移一致性、GLB 默认姿态不等于绑定姿态的正确 CPU 变形、输出空间、
重开和非法版本/模式拒绝。冻结 v1 哈希与旧 skinning 回归通过。
真实 stdio MCP 原生准入/多文件回滚回归通过：`artifacts/p47-animation-mcp-yJf2O3`。
这些证据尚未覆盖新模式的完整 GLB 导入、GPU 或原生 Player；P48-01 未勾选。

## 2026-09-15：真实 GLB 字节转换链

`animation-glb-import.ts` 串联严格 GLB 容器、嵌入缓冲、层级、TRS 片段、
逆绑定和双组权重读取，输出验证后的 1.1 动画源、原 GLB SHA256、按皮肤/顶点
语义 ID 组织的位置与转换诊断。所有蒙皮 primitive 必须有显式顶点身份映射；
缺失、多余、重复映射或位置数量不匹配均拒绝。源索引仅用于内部适配。

`node scripts/check-p48-animation-glb.ts` 通过实际 GLB 字节端到端 CPU 检查：
原始逆绑定不等于默认姿态的三角形，在 tick 0/30/60 的顶点 x 分别为 4/5.5/7，
蒙皮网格节点位移 100 不叠加，序列化重开和重复导入一致；非法映射/截断拒绝。
测试资产由脚本生成、数学原创，无外部授权依赖。格式、lint 和类型检查通过。

这是内部无写入转换核心，尚非项目导入交付：实际可编辑几何/材质生成、源文件
和身份映射持久化、场景选择与依赖闭包、预览/审批/回滚、UI/MCP 入口、GPU/Player
仍需接入。当前仅单嵌入 BIN、无扩展、无 morph 的三角形蒙皮；未校验三角形索引、
材质和图像，调用方必须通过模型导入器完成这些验证。P48-01 仍未勾选。

## 2026-09-15：语义三角形与可编辑控制网格

GLB 转换核心现已读取索引/非索引三角形，校验数量、源顶点引用和总三角形
预算，输出保留绕序的语义顶点三元组。此前“未校验三角形索引”的限制已解决。
新增 `animation-control-mesh.ts`，生成稳定边/面 ID 并调用现有控制网格校验；
不焊接、不拆点、不移动带权重顶点。循环旋转同一面顶点顺序不会改变面身份。

`check-p48-animation-glb.ts` 新增索引绕序、越界/残缺索引拒绝、控制网格
3 顶点/3 边/1 面、身份保留、循环顺序稳定和退化拓扑拒绝，原实际字节/动画
变形检查仍通过。相关格式/lint、类型检查通过。材质/法线/UV、复杂拓扑转换、
完整模型资源注册、原文件与映射持久化和导入事务仍未交付；P48-01 未勾选。

## 2026-09-15：复用模型属性与材质校验

动画 GLB 核心现复用 `readStaticGltfPrimitive` 和 `inspectStaticGltfMaterial`，
检查法线、UV、切线、PBR 因子及纹理所需 UV。缺失法线默认拒绝，必须显式选择
generate-flat，并返回转换记录。renderMeshes 保留检查后的几何和材质描述，
每个渲染顶点记录源顶点语义 ID，覆盖平面法线拆点和索引重排；后续 GPU 不能
按渲染数组下标直接读取源权重。

GLB 联合检查新增渲染顶点映射、法线策略、PBR 颜色保留、非法金属度和非单位
法线拒绝，全部通过；格式、lint、类型检查通过。纹理图像解析、模型注册和
可编辑模型属性存储仍待接通，未宣称模型导入完成。

## 2026-09-15：可保存的重导入身份协调

`animation-import-identity.ts` 为节点、骨架、片段、蒙皮、顶点、部件和材质
提供纯身份协调与版本化映射数据。源位置和内容分别记录摘要；重复导入保留 ID，
内容唯一且位置变化时仍保留 ID。同位置内容变化或多候选歧义返回冲突和候选旧 ID，
只有显式一对一同类型映射才能解决；有冲突不产生可提交映射。移除身份单独报告，
由后续依赖检查决定是否可删除。此模块不写磁盘，也未接入自动候选生成和事务。

`check-p48-animation-identity.ts` 通过重复导入、节点重排、内容变化、重复内容
歧义、显式解决、移除报告、序列化及非法归属/引用拒绝。格式、lint、类型检查
通过。映射与原 GLB 需在后续同一事务持久化；P48-01 仍未勾选。

## 2026-09-15：身份协调接入真实 GLB 准备流程

新增 `animation-glb-plan.ts`：先通过实际导入核心验证/解码，用节点姿态与层级、
骨架关节、片段轨道内容生成身份候选，再协调历史映射并重新生成采用稳定身份
的动画源。临时 ID 不进入最终源；存在冲突时 result 为 null，不产生可提交结果。

真实 GLB 联合测试已覆盖此流程的重复导入、节点重排后节点/骨架/片段 ID 不变，
以及内容变化阻止产出。格式、lint 和类型检查通过。部件/顶点映射目前仍由调用方
显式提供，尚待自动候选生成；文件持久化和完整导入事务尚未交付。

## 2026-09-15：自动部件、蒙皮与权重顶点身份

新增 `animation-glb-parts.ts` 有界生成校验阶段的临时部件/顶点引用；
`planAnimationGlb` 可接收 meshResourceId 自动建立部件、蒙皮和顶点候选，
以解码后的几何及语义化权重内容协调历史身份，再生成最终动画源。显式 parts
和自动资源映射互斥；临时 ID 不进入最终源。顶点/三角形变化需按协调结果处理，
不会无条件沿用旧数组位置。

真实 GLB 检查新增全自动身份生成、重复导入、tick 30 正确 CPU 变形、节点
重排后蒙皮/部件/权重顶点身份一致及冲突参数拒绝，全部通过。格式、lint、
类型检查通过。材质身份/图像、模型资源注册和原 GLB/映射持久化事务仍待接通。

## 2026-09-15：纹理图片与依赖快照

GLB 核心及准备流程接受已经授权的 imageDependencies 字节快照，复用
`readStaticGltfImages` 和配置的原生图片检查器。返回实际图片 bytes、尺寸、
哈希与解析后的材质引用；缺失图片、损坏数据、非法 URI 和超限仍由已有检查拒绝。
不自行访问外部路径或网络。除原 GLB sourceHash 外，返回包含外部依赖路径、
大小、SHA256 的 dependencySnapshot 与 snapshotHash，供后续事务防止依赖过期。

真实 GLB 联合检查已验证 PNG 实际解码、材质与 UV 对应、缺失/损坏图片拒绝，
以及 GLB 字节不变但外部纹理改变时快照哈希变化。使用现有 debug Player 图片
检查器和脚本原创 PNG；格式、lint、类型检查通过。未新增发布或重启活跃 Studio。
项目图片资源注册、快照落盘及完整导入事务仍待接入，P48-01 未验收。

## 2026-09-15：项目所属快照文件组与磁盘重建

`animation-import-snapshot.ts` 生成 models/imports 下的原始 GLB、外部依赖、
身份映射、导入时动画源快照及描述文件。每个文件记录路径、大小、SHA256，
复制输入字节避免别名修改；元数据和整体文件组有预算。动画快照使用
`.animation-source.json`，与后续 animations 目录的可编辑源区分。
验证器面向本模块生成的内存文件组，不是任意外部描述文件解析器。

GLB 联合检查通过文件组完整性、篡改拒绝、输入不变；在独立
`artifacts/p48-snapshot-aXrMK7` 实际写入/重读文件，校验哈希并由原 GLB 与
已保存映射重建相同动画源。格式、lint、类型检查通过。这是测试目录持久化，
生产项目 ChangeSet 准入、资产注册、原子提交和回滚尚未接通，P48-01 未完成。

## 2026-09-15：基础可编辑 ModelRecipe 生成

`animation-model-plan.ts` 将语义控制网格、UV 和材质因子转为现有 ModelRecipe，
默认 glTF 金属/粗糙度通过显式 PBR 字段保留。生成后执行模型协议校验和全部
动画部件/顶点依赖解析。测试确认实际 buildModelGeometry 得到预期三角形。

当前仅能无损表达平面法线：任意 authored normals/tangents、纹理资源未注册
或其他不支持材质返回 limitations 且 model=null，不丢弃数据。测试覆盖这些
限制和基础模型 PBR 因子保留；GLB 联合测试、格式/lint、类型检查通过。
完整法线/切线存储、纹理注册、资产注册和生产导入事务继续推进，未新增验收计数。

## 2026-09-15：控制网格 authored frames 保存与实际几何

ModelRecipe 1.1 控制网格新增可选 frames，内部数据版本 1.0，按面/顶点语义 ID
保存完整法线和可选切线。模型 parser 与 JSON schema 同步；旧无 frames 文件不变。
frames 带规范化网格 SHA256，顶点/拓扑变化使旧 frames 失效，不允许与细分或
重新生成 smooth 法线组合。共享内容哈希无 Node 专属依赖，可用于 renderer。

实际 buildModelGeometry 使用逆转置法线和变换后正交化切线，保留 handedness。
动画 ModelRecipe 准备已接入此字段，任意导入法线不再仅返回限制。纹理资源注册
限制仍保留，尚未宣称完整导入完成。

`check-p48-control-frames.ts` 通过源/schema、磁盘格式重开、实际几何、非均匀
缩放、切线手性、过期几何及非法帧拒绝；共享 SHA256 与 Node 在标准、Unicode、
分块边界及百万字符输入一致，浏览器 bundle 通过。GLB 联合测试确认模型还原
导入法线，P35 几何回归通过，相关格式/lint/类型检查通过。实际 GPU/Studio
画面和原生 Player 尚未覆盖新 frames。

## 2026-09-15：带纹理模型与图片注册候选

`animation-image-plan.ts` 生成内容寻址的图片资源 ID、assets/images 路径、
注册候选记录和复制后的 PNG/JPEG 字节，规划前重新核对 SHA256；相同图片去重。
`planAnimationModel` 将材质纹理通道关联这些资源，保留 normal scale 和 occlusion
strength，返回 imageResources 与模型源。候选的 ready 是提交后的目标状态，
本函数没有写入 manifest 或注册实际资源。

GLB 联合测试通过纹理模型生成、材质到图片 ID、原始字节、实际几何构建和
过期图片拒绝。当前支持 UV0 和现有 ModelRecipe 的 repeat/linear 采样行为；
其他采样方式返回明确限制，仍需源码/渲染支持，不能静默转换。格式、lint 和
类型检查通过。资产清单合并、源文件写入和原子提交/回滚尚未接通。

## 2026-09-15：首次导入资源与文件候选

`animation-resource-plan.ts` 将快照、可编辑模型、animations 源、图片候选、
现有导出器生成的静态几何 GLB、settings/provenance 与资产清单串成 before/
after 文件计划。首次创建拒绝已有模型或占用目标；内容寻址图片只有元数据和
实际字节匹配才复用，清单中无关资产保留。

候选集合通过 animationProjectDependencies 重新检查模型源哈希、部件及权重
顶点。GLB 联合测试验证候选依赖、导出 GLB、无关资产保留、当前清单不变和
重复创建拒绝；格式、lint、类型检查通过。GLB 仍是静态几何产物，不表示 GPU
动画已发布。共享注册器、原生审批、原子提交/回滚和重导入更新仍待接入。

## 2026-09-15：共享注册器首次导入事务验证

新增 `animation.import.inspect` / `animation.import.create` 共享命令：读取项目内
暂存 GLB、校验调用方 SHA-256 和显式法线转换策略，生成资源事务，并携带源
文件不变守卫。使用现有 ChangeSet 预览、原生工具审批入口、历史和回滚。

隔离项目证据 `artifacts/p48-import-transaction-Y6d4EE`：检查和提案不写盘，
普通未批准 apply 被拒绝，源字节变化拒绝旧提案；恢复源后原生入口应用成功，
回滚恢复原资产清单与暂存源字节。联合导入与快照重建测试通过。

这是共享注册器的首次创建切片。MCP 专用 schema/工具暴露、外部图片依赖参数、
重导入、非默认采样与 GPU/Player 动画播放仍未接通；静态 GLB 不代表动画发布。
P48-01 保持未勾选，R8 保持 5/30（17%）。

## 2026-09-15：MCP 动画首次导入与外部图片

`animation.import.inspect` 已通过真实 stdio MCP 暴露，共享发现返回检查/创建
参数 schema；检查结果包含 `animation.import.create` 提案操作，创建仍只通过
ChangeSet，不提供直接写入 MCP 工具。能力描述区分已实现的受限首次导入与
尚未实现的完整导入/重导入、GPU/Player 播放。

外部 PNG/JPEG 使用显式 `imageDependencies`：GLB URI、项目内暂存路径、
expectedHash。检查路径、重复 URI、哈希和总大小预算；原始 GLB 与图片均
作为不变文件守卫进入事务。没有任意目录或网络读取，也不接受调用方指定
图片检查器。

证据 `artifacts/p48-import-transaction-fge6Bx`：真实 MCP 检查与注册器结果
一致、工具发现与创建操作可达、过期哈希失败、MCP 创建提案；含外部图片的
项目通过原生入口应用和回滚，GLB 或图片变化均拒绝旧提案。联合导入和磁盘
快照重建通过。仍需重导入、完整格式保真和 GPU/Player 验收；P48-01 未完成。

## 2026-09-15：持久化快照查询和重建校验

新增共享命令与 MCP `animation.import.query`，输入固定 owned descriptor 路径
和 expectedDescriptorHash；导入检查结果现在返回 descriptorHash。查询限制
描述文件、源 GLB、图片、映射和派生动画的路径、文件大小和总预算，核对每个
文件的哈希，再从源与保存映射重新构建，逐字节比较派生快照。返回源、映射、
描述文件和转换记录，供后续重导入使用。此接口查询不可变导入快照，不宣称
验证后续编辑的模型/动画或运行时播放。

证据 `artifacts/p48-import-transaction-H4NtRS`：真实 MCP 保存后读取与共享
注册器一致；旧描述哈希、损坏图片被拒绝；同时修改派生动画与描述哈希仍被
重建比较拒绝。恢复原字节后事务回滚通过。GLB 联合测试及快照重建通过。
完整重导入和 GPU/Player 尚待实现，P48-01 保持未勾选。

## 2026-09-15：生产重导入身份预览

新增共享/MCP `animation.import.preview_reimport`，先校验已保存快照，再读取
新源与明确图片依赖，保持 import/animation/resource 身份。返回稳定映射、
保留/新增/变化 ID、删除候选与身份冲突，可提供一对一显式 resolution。
未解决冲突不生成候选动画。源、图片读取复用首次导入的路径/哈希/预算检查。

此为重导入的身份与源预览，明确 `canApply: false`，没有生成写入操作。
用户后续编辑合并、删除引用验证及原子重导入提交尚未完成。

2026-09-15 后续证据：重导入身份预览已接通共享命令与真实 MCP；相同源保留
ID、源变化返回冲突、显式映射解决冲突均通过，类型和 lint 检查通过。
证据：`artifacts/p48-import-transaction-RGF6Yr`。预览不写入，后续编辑合并、
删除引用检查和重导入提交尚待实现；P48-01 未勾选，R8 保持 5/30（17%）。

## 2026-09-15：重导入动画源三方合并

重导入预览现在读取现有动画源并返回其哈希，将已保存导入基线、用户当前
编辑与新导入源做三方合并。节点、骨骼、蒙皮、片段、轨道、关键帧和权重
表按稳定 ID 匹配；数值向量/矩阵作为整体处理，避免拼出未经批准的新姿态。
独立字段编辑保留，相同字段双边变化及删除对编辑返回语义路径冲突；合并
候选重新经过动画源校验，拒绝悬空目标。身份、协议版本或时间基准变化要求
显式迁移，不隐式合并。

`check-p48-animation-merge.ts` 验证独立修改、表顺序、向量冲突、删除冲突、
悬空目标和时间基准。真实 MCP 证据 `artifacts/p48-import-transaction-A7T6lH`
验证当前片段时长编辑在重导入候选中保留、磁盘不变，既有导入/回滚通过。
类型与 lint 检查通过。模型编辑合并、外部引用检查和重导入原子提交尚未完成。

## 2026-09-15：模型编辑合并与蒙皮引用复核

重导入预览现从已验证快照重建模型基线，将当前可编辑 ModelRecipe 与新源
生成模型做三方合并。材质/部件按语义 ID 匹配，独立属性修改保留；几何和
参数整体处理，同一字段双边修改返回冲突。模型协议再次校验，且与动画合并
结果逐个 skin 复核资源、部件和完整权重顶点引用。当前模型路径和哈希随预览
返回。内部源重建结果与公开 query 报告分离，MCP 不返回二进制中间数据。

定向测试通过材质修改与部件变换独立合并、材质冲突拒绝；真实 MCP 证据
`artifacts/p48-import-transaction-9OspcG` 验证用户当前材质颜色保留、预览
不写盘，既有动画编辑和事务回归通过。类型/lint 通过。外部引用检查及原子
重导入提交仍未完成，P48-01 未勾选。

## 2026-09-15：重导入删除项的作者数据引用扫描

重导入预览新增 removedReferences：按项目配置的场景目录以及 prefabs、
animations、models 扫描作者 JSON 的精确 ID 值，返回文件、JSON pointer、
匹配 ID、文件哈希、集合 revision 与扫描诊断。跳过历史导入快照和由合并
结果替换的当前源/模型。路径、大小、深度、文件数和 JSON 节点数设有预算；
损坏文件或不完整扫描不会返回 complete=true。脚本动态计算的引用不在范围内。

定向证据 `artifacts/p48-animation-references-ywhl0y`：配置场景目录、精确
匹配、历史/候选排除、新增文件导致 revision 改变、损坏 JSON、越界路径。
真实 MCP 证据 `artifacts/p48-import-transaction-2jLav2`：新 GLB 删除片段，
项目播放记录仍引用旧 clip ID，预览报告其路径和 ID。联合导入/回滚及类型、
lint 检查通过。扫描是提交前的证据，不是写入授权；原子重导入尚未实现。

## 2026-09-15：保留身份的重导入事务

共享写命令 `animation.import.reimport` 已接入 ChangeSet；animation.describe
公开参数 schema，重导入预览返回 commitCommand/commitGuards。执行核对
旧描述、当前动画、模型、清单哈希，重新校验快照及合并，更新合并后的模型、
动画、静态几何产物、settings/provenance、清单与原始输入快照。旧快照中
不再需要的依赖文件随同事务处理；共享图片保留。原始导入快照与用户合并
结果分开保存，重建查询保持可验证。

当前只提交保留既有语义身份的更新；删除 ID 因脚本引用迁移未完成而明确拒绝。
用户更换为导入范围外图片的材质仍需完整图片闭包处理。preview 的 canApply
仍为 false，完整资源验证由 change.propose 运行；随后使用原生审批入口。

证据 `artifacts/p48-import-transaction-ly6PHe`：真实 MCP 创建重导入提案，
提案不改清单；原生入口应用后新描述哈希变化、MCP 从新快照重建成功；用户
材质颜色在实际写入中保留。回滚恢复原快照哈希、原清单和用户已编辑模型
字节，再回滚首次导入通过。测试编辑模型时同步清单源哈希，保证回滚基线
有效。联合导入/快照检查通过。完整删除迁移与 GPU/Player 尚未完成。

## 2026-09-15：重导入保留项目纹理依赖

资源计划按最终合并材质引用收集纹理。除新导入图片外，允许引用项目清单中
已就绪的 PNG/JPEG：校验资源身份、类型、项目图片路径、字节数及 SHA-256，
交由既有图片检查器和 GLB 导出器处理。设置/来源记录列出实际使用的图片，
项目图片作为不变守卫纳入事务；图片数量和总字节设有预算。

证据 `artifacts/p48-import-transaction-e0Nq81`：用户将材质改为独立项目
图片后，实际 MCP 重导入提案与应用保留引用，GLB 中包含该图片原始字节；
settings.textureDependencies 指向该资源。提案后修改图片会拒绝应用，恢复
后应用、快照重建和回滚通过。类型/lint 检查通过。非默认纹理采样、共享
材质引用和删除身份迁移仍需继续，GPU/Player 动画播放未完成。

2026-09-15 动画导入后台检查增量：Studio executeAsync 的 animation.import.inspect
已使用既有受限模型预览子进程，复用最多 2 个进程、512 MiB JS 堆、30 秒默认
超时、取消、项目关闭终止和结果身份校验。Worker 仅返回候选元数据与输入
哈希回执，不跨 IPC 传递生成的 GLB/图片字节；宿主异步复核回执后才返回结果。
真实进程检查与同步命令候选完全一致，宿主计时器持续响应；检查中取消、预先
取消、项目 dispose、错误源哈希均验证，进程归零且项目文件/清单不变。
证据 `artifacts/p48-animation-background-WzXiNp`，入口
`scripts/check-p48-animation-background.ts`；类型检查与改动文件 lint 通过。
这解决了接入 Studio 入口前发现的主线程同步检查问题。导入对话框尚未新增，
提案构建/提交的后台执行仍待完善；现有同步命令保留。未新增复合条目勾选，
R8 保持 5/30（17%）。

2026-09-15 动画导入提案后台生成增量：Electron changeSetPropose 对单项
animation.import.create 使用 proposeAsync，候选仍由同一 ChangeSet 预览逻辑
在隔离副本中生成。Worker 不保存/批准提案；宿主收到候选后复核项目基线，
保存 awaitingApproval 并记录原有审计。其他命令和原生审批/应用规则不变。
取消与项目关闭沿用受限后台进程，临时副本目录由宿主创建并在进程退出后清理，
避免强制终止跳过 worker finally 而留下副本。
证据 `artifacts/p48-animation-background-38sQXv`：后台/同步 proposalHash、
操作和文件差异相同，主线程计时器继续响应；未批准 apply 拒绝、原生入口应用
及回滚通过；预取消/关闭不保存新提案，构建开始后取消回收进程和临时目录。
检查入口 `scripts/check-p48-animation-background.ts`。导入对话框仍待接入；
基线指纹复核、审批与应用的其他同步工作仍存在，本增量不宣称全流程性能已
完成，也未执行发布。R8 保持 5/30（17%）。

2026-09-15 Studio 动画导入对话框增量：项目文件区新增“动画”入口，复用
Midnight Workshop 对话框/表单样式。可选择项目内 GLB、设置资源名、时间精度
和缺法线策略，后台检查、后台预览文件变更、人工确认导入、打开动画源及撤销；
导入/撤销后刷新工作区。AI 仍走原生审批，不因该人工入口改变权限。
只读 inspect 可省略 expectedSourceHash，由受限读取绑定实际源哈希并返回
完整 create 操作；共享 MCP 发现同步更新。create 仍强制要求哈希。此界面
目前仅支持内嵌图片，外部图片仍需共享命令显式映射；没有新增外部文件选择器。
真实 Electron 隔离宿主使用生产 preload、共享 registry/ChangeSet、后台检查/
提案 worker 与项目互斥 worker，完成缺法线失败/重试、待审批预览、确认应用、
撤销及工作区刷新回调。960x640 与 150% 缩放控件字体和边界检查通过，实际截图
已查看。证据 `artifacts/p48-import-dialog-mPukSy`；初次测试宿主遗漏互斥 worker
而拒绝提案，补齐依赖后通过，未绕过锁。完整 Workbench 入口仍需实际观察。
导入回归 `artifacts/p48-import-transaction-7Rv45C`、快照 `p48-snapshot-eDamLY`、
GPU 数据 `p48-glb-gpu-5OxT8z` 通过；后台与缺省哈希/无哈希创建拒绝证据
`artifacts/p48-animation-background-ZyHZWe`。UI 契约、类型/lint 检查通过。
这不等于完整 P48 验收：场景绑定交互、跨端实际动画观察、导入取消交互与
全流程性能仍有缺口。R8 保持 5/30（17%），未重启活跃客户端或打包发布。

2026-09-15 完整 Workbench 导入观察与时间轴适配增量：隔离完整 Studio 实例
通过真实项目文件区入口完成检查、预览、确认、文件刷新、打开导入动画源，
继而读取片段、采样姿态和校验蒙皮依赖。首次检查发现旧中央时间轴只读
tracks/keyframes，把新版 clips/tracks/keys 错显为空；现支持 1.0/1.1 片段
选择、源 tick 到秒换算、语义轨道/关键帧和点击定位。保留旧格式显示；源协议
是否合法仍由共享检查命令判定。显示预算为 256 轨道、每轨 1000 键并提示截断。
截图检查发现旧时间轴原生灰色控件、默认大字号和长 ID 溢出，已在动画编辑器
范围复用主题令牌修正。960px、100%/150% 字号、appearance、横向边界通过。
关键帧点击检查还发现旧滑块固定步长量化精确时间，版本化时间轴改为保留原值。
证据 `artifacts/p48-import-full-wsBOS8/app/artifacts/p36-model-document-ui-Ej6EJ6`；
入口 `scripts/check-p48-animation-workbench.ts`，使用单独构建输出与用户数据目录，
未替换当前 Studio。轨道测试曾把导入产生的节点/骨骼两条轨道误写成一条，
读取实际动画源确认后修正预期；实际旧格式兼容问题同时已修复。
`scripts/check-p48-animation-timeline.ts` 覆盖时钟转换、片段选择、已移除片段
回退、旧格式及非法展示输入；类型/lint 和 UI 契约通过。真实画面已查看。
这仍不是场景 GPU 动画或完整 P48/P50 验收；场景绑定交互和其后各阶段继续推进。
R8 保持 5/30（17%），没有发布或重启活跃客户端。

2026-09-15 P48 能力发现核对增量：发现 animation.describe/capabilities.list 仍以
早期 CPU 基线声称 GPU、Player 和场景控制不可用，且 inspect 错用创建操作的
必填哈希 schema。现修正为已实现的实验性导入/骨骼播放范围，保留未实现的
混合/编辑/IK/重定向/morph/LOD 和性能验收限制；说明保守重导入、外部图片映射
与场景控制只持久化播放锚点的边界。能力修订为 p48-runtime-preview-1，不改动
冻结源 schema 版本。新增 invocation 区分只读工具、创建提案的场景工具与仅可
通过 change.propose 提交的 import.create/reimport 操作，避免尝试不存在的 MCP
入口。场景绑定/控制 schema 由共享文件同时提供给 tools/list 和 describe，完整
暴露实例状态字段并声明必填字段；实际写入仍经过原生审批、审计和回滚。
`scripts/check-p48-animation-discovery.ts` 使用真实 stdio 验证发现一致性、无需
读取项目源、inspect 可解析哈希/create 必须携带哈希、场景字段及实例状态校验，
证据 `artifacts/p48-animation-discovery-4lMjGV`。既有 MCP 源/事务回归
`artifacts/p47-animation-mcp-zEEA5C` 与场景绑定/原生审批/移除/撤销回归
`artifacts/p48-animation-authoring-F6Zf2Z` 通过；类型与定向 lint 通过。
同时修正开发文档仍写 P47 开发中的过期页首，并标明历史记录与当前摘要的区别。
R8 仍为 5/30（17%），P48 综合验收继续；未发布或重启活跃客户端。


## 2026-09-15：动画导入检查的界面取消

导入对话框增加“取消检查”。检查经请求 ID 归属管理接入现有后台 worker；
取消后等待检查结束再允许重试，丢弃取消或项目切换后的迟到结果，卸载对话框时
取消未完成检查。该入口仅执行 animation.import.inspect，不增加写入命令或审批层。
变更预览、确认应用和撤销保留原流程；本增量没有增加提案生成或应用阶段的取消按钮。

验证：`node scripts/check-p48-animation-dialog.ts` 在真实 Electron 对话框、生产
preload 与真实共享命令下通过检查中取消、无写入、重试、错误恢复、哈希绑定提案、
人工确认和回滚，以及 960px/150% 布局检查。证据：
`artifacts/p48-import-dialog-CFj9XP`。
`node scripts/check-p48-animation-background.ts` 通过请求归属、重复请求拒绝、
取消后进程回收及重试、项目切换后迟到结果拒绝和非法请求 ID；既有后台提案、
原生审批、回滚和临时文件清理回归通过。证据：
`artifacts/p48-animation-background-qXaC3b`。TypeScript 与定向 lint 通过。

P48 综合验收尚未完成，R8 保持 5/30（17%）；未发布或重启活跃 Studio。


## 2026-09-15：重导入保留外部材质与图片闭包

修复重导入合并保留 sourceMaterialId 后，GLB 导出未解析该材质而失败的问题。
现在解析已注册材质源，再从解析后的材质收集五种受支持贴图通道；导出 GLB
嵌入实际图片，设置与来源记录保存 materialDependencies 和 textureDependencies。
模型源保留语义材质引用。材质与图片以原字节进入事务前后保护，审批前变更会
拒绝应用；外部共享文件不由重导入删除。材质按唯一 ID、项目路径、类型、状态、
SHA-256、声明长度、单文件 1 MB、合计 16 MB 和最多 256 项校验。

证据：`node scripts/check-p48-animation-glb.ts` 通过真实 MCP 提案、原生审批应用、
材质及贴图变更拒绝、恢复后应用、GLB 内嵌贴图、依赖清单、重新读取资源 ready、
动画绑定重开采样及事务回滚。结果位于 `artifacts/p48-import-transaction-kG0aIk`，
快照重建 `artifacts/p48-snapshot-c4b4pi`，GPU 数据回归 `artifacts/p48-glb-gpu-8ht7LP`。
本次未执行动态材质/阴影实际画面对照；复杂资产和性能仍待综合验收。
R8 保持 5/30（17%），未发布或重启活跃客户端。


## P48-05 综合核验通过（2026-09-15）

- 真实 MCP 能力发现、tools/list 与 animation.describe schema 一致：
  artifacts/p48-animation-discovery-6EOWuK。创建/重导入通过 change.propose 的共享
  语义操作公开，不能把它们描述成不存在的独立直接写入 MCP 工具。
- 同一真实 Electron 对话框连续执行活动 worker 取消、无写入、重试、缺法线错误、
  修正选项、预览、人工确认、导入和撤销：artifacts/p48-import-dialog-h4JAMv。
- 当前真实 MCP 事务回归：artifacts/p48-import-transaction-7B4tY7。
  重导入预览不写入，旧材质/图片版本冲突拒绝，恢复基线后原生审批应用；保留
  已有绑定、模型本地编辑、外部材质与贴图，资源重新加载 ready，绑定 sample(30)
  和 assertCurrent 通过；回滚恢复描述哈希及模型/清单。错误后可继续正常查询。
- 保存与重建：artifacts/p48-snapshot-cKVlQW；当前 GLB 字节管线和实例恢复通过，
  GPU 数据包 artifacts/p48-glb-gpu-VlyFxL。真实 Studio 工程重开及跨端帧见
  p48-import-full-5VqlzB / p48-viewport-animation-G7CTyp；脚本运行与存档分段恢复
  见 p48-animation-authoring-YjvXiy。

P48-05 按条目范围通过；R8 10/30（33%）。P48 阶段进入 validation，P49 active，
下一项 P49-01 状态机、参数、过渡和交叉淡入淡出。此结论不代替负责人产品验收
或完整 R8 交付；尚无发布。已知外部修改场景树刷新缺口继续保留待修复。
