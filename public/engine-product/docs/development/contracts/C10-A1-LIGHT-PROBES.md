# C10-A1 · 版本化场景光照探针

2026-11-06，实施前冻结。C04-A2 最新限定交付已封存，性能/保存波动等欠账保留；本合同不恢复 R/D 计划。

## 目标与所有权

完成静态场景照明的显式烘焙、版本化资源准入、普通 Studio/Player 上动态对象按世界位置采样的纵切。现有全局 IBL、屏幕空间间接光及六轴环境遮蔽不是探针，不以更名代替实现。Game IR、选定静态贡献者、灯光、材质和烘焙设置为源；生成的探针数据是可重新生成的派生资源，不成为唯一编辑源。动态接收对象、开关门等动态遮挡不默认烘入静态贡献者。

离线计算归 Player 的无窗口视觉算法，输入已解析、世界空间的静态三角形/材质/纹理和固定光照，不访问 World、不使用墙钟或非种子随机数、不新增线程。编译器负责项目文件、依赖闭包、身份及版本准入；普通资源通道负责有界读取/解析/取消；渲染效果 owner 管理设备代的数据、绑定、计账和回收。运行时不重烘焙，不把大系数表复制进每 Tick 组件或回执。

## 创作和交付合同

- 新资源 kind `light-probes`，路径后缀 `.light-probes.json`，资源 catalog/4 才允许，旧 /1–3 明确拒绝。公开资源仅语义 ID、项目内路径及内容哈希，无 GPU/数组句柄。
- project/10 的 `rendering` 保持原 /1，新增可选且精确取值 `lightProbes: "native-light-probes/1"`。仅显式选择才准入新组件/资源；无选择的旧路径不改变。普通交付版本按真实入口冻结，不靠编辑器注册推断支持。
- `render:light-probes` 是唯一 directional-light owner 的可选 companion，字段精确为 `version`, `resource`, `intensity`；版本 `native-light-probes/1`，资源为语义 ID，强度有限 0–4。投影为 directional DTO 的 `lightProbes`，引用与目录内版本必须一致。禁用组件也校验结构与绑定，不能借禁用绕过准入。
- 首版固定烘焙与 scene 中 day-night/weather 不并用（包括禁用的动态照明组件，避免运行启用后静默陈旧）。《荒野商路》现有昼夜/天气普通路径保持；动态天空传输、时变烘焙和局部反射仍是后续工作，不能算本轮实现。

资源精确数据形状 `version: "native-light-probes-resource/1"`, `bakerVersion: "light-probes-cpu/1"`, `source`, `grid`, `coefficients`, `visibility`, `valid`。`source` 含 `contributors: [{id, signature}]`（静态 drawable 语义 ID 与内容签名）、`lightingHash`、`dependencies`（版本化资源引用），保留可复现烘焙输入的独立源记录。贡献签名覆盖启用、世界变换、几何/材质/纹理版本及实际覆盖设置；灯光签名覆盖固定天空和所有参与烘焙的灯。动态接收对象不进入该集合。变化、缺失、哈希/版本不一致不能继续使用陈旧数据；资源正常卸载和异常版本失效分别报告，不把未驻留当有效场景。

`grid={origin:[x,y,z],spacing:[x,y,z],counts:[nx,ny,nz]}`：世界坐标有限且绝对值≤100000，spacing 为0.1–100，轴 count 为2–16，总探针≤512，全部格点有限且在坐标界限内。顺序 `x + nx*(y + ny*z)` 仅为文件内规则，不向 SDK 暴露运行句柄。`coefficients` 为每探针9个 RGB（27个有限 f32），表示入射辐照度除以π的实 SH L2 系数；SH顺序为常数、y/z/x、xy/yz/(3z²−1)/xz/(x²−y²)，使用正交归一基，Lambert卷积各阶系数1、2/3、1/4。着色仅乘一次 diffuse albedo，不能重复除π或叠加同一环境漫反射。

`visibility={resolution:8,range,moments}`，每探针8×8八面体方向矩（meanDistance、meanSquaredDistance，归一化到有限 range，实际算法记录统一采样）；`valid`每探针布尔。超预算、未知字段、维度/长度不一致、非法矩或非有限系数拒绝。文件上限4MiB，源依赖≤128、贡献者≤1024，系数绝对值≤65504。GPU采用只读storage buffer，不增加已达16上限的sampled textures或第5bind group；必须计入实际padding、临时旧/新同时驻留以及设备代生命周期，容量上限1MiB。

## 烘焙与着色

有界确定性方向采样，三角形 BVH 和取消检查；遮挡与一跳漫反射，支持基础/发光纹理及 alpha mask。未支持的透明体、变形或材质模式必须明确拒绝作为静态贡献者，不能按白色实体静默烘焙。直接太阳/点光仍按原实时路径，探针替换覆盖区域内的环境漫反射并提供间接漫反射；不得重复烘入接收点直接光。镜面反射继续原环境管线。没有覆盖的点使用原环境；覆盖内所有探针不可用须显式处理，不能将漏光伪装为亮天空。

GPU最多8邻点插值，结合距离矩可见性及法线朝向；动态对象移动只改变采样坐标，不重传静态系数、不读文件、不重烘焙。场景源、资源版本或设备代变化有明确失效。与旧屏幕空间间接光组合时防重复能量；源/版本/容量失败沿既有失败退休，不静默使用旧会话/设备数据。

## 验证和后续

先冻结原始源码与失败基线。CPU检查真正烘焙的确定性、光传播/遮挡、非法值、预算和取消；TS检查新旧版本选择、资源依赖与普通编译；实际GPU中立场景包含房间/门洞/彩墙及移动灰色对象，比较内部/边界/外部/折返、直接光不变、防穿墙、暖帧不上传及源/设备/关闭回收。保留已有光照断言。

普通 Player/Studio 以研究站的静态照明纵切验证实际画面、移动采样、存读档、输入和资源回收；现有动态门明确排除。荒野商路继续跨区/昼夜无探针兼容验证。固定镜头与随玩家视角分别说明，不用旧商路轨迹代替采样证明。逐段实现可记录 PARTIAL，只有上述实际路径完成才记限定能力通过；动态天空、完整多次反弹/动态遮挡、三场景总质量、长时性能和设备资格未实现/未测保持开放。

参考：Godot 的[动态对象探针照明](https://docs.godotengine.org/en/4.6/tutorials/3d/global_illumination/using_lightmap_gi.html)将静态烘焙与动态接收对象分开；[预计算 Light Field Probes](https://research.nvidia.com/sites/default/files/pubs/2017-02_Real-Time-Global-Illumination/light-field-probes-final.pdf)说明几何感知插值的可见性矩方法。本实现能力按实际算法/证据界定，不声称复现完整系统。
