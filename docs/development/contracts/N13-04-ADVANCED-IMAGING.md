# N13-04：有界屏幕空间反射与 HDR Bloom

状态：DONE（显式有界SSR/HDR Bloom功能子集）。冻结及验收于2026-11-14；原条件不改，完整高级光照、性能与设备资格不随本项提升。

## 合同与职责

Project10 显式选择 `rendering-features/2`，保留原 tier/fallback/effects，并必须提供 `postProcessing`。旧 `/1`、`rendering-mobile2d/1` 和 Web `canvas-rectangles/1` 不隐式升级。Application 校验来源、场景目录一致性；Presentation 只传递冷配置和已提交视图；Runtime/World 不保存 GPU 状态，不新增每 Tick 效果调用。Platform 只报告格式、采样、尺寸和计算能力以及设备完成/失效；Rendering 独占策略、算法、纹理、命令依赖与销毁。

`postProcessing` 包含必填 `reflections` 和 `bloom`，均禁止未知字段和隐式默认值：

| 效果 | 参数（均为整数） | 固定边界 |
| --- | --- | --- |
| reflections | mode: off/optional/required；steps: 8–64；distanceMilli: 100–100000；thicknessMilli: 1–1000；strengthPermille: 0–1000 | 当前视图、全分辨率、不透明深度重建法线；均匀世界空间步进，屏幕外/天空/无命中贡献为零；无跨帧历史，无硬件光追或离屏场景查询 |
| bloom | mode: off/optional/required；radius: 1–8；thresholdMilli: 0–16000；strengthPermille: 0–2000 | HDR 亮度阈值提取、归一化三角核水平/垂直各最多 17 次采样，全分辨率；不支持镜头污渍、色差或任意后处理图 |

SSR 是全局不透明表面反射增强，不是材质粗糙度/PBR 的完整替代。源为不透明几何的 HDR resolve，不含天空、透明物体、粒子、天气或 UI；先合成反射，再执行原天空、透明层和天气，所以透明覆盖仍按原深度/混合执行。屏幕边缘衰减，深度不连续处拒绝法线；单层深度不能表达背面或多层遮挡。旧空间光照的 AO/一阶间接光、探针、天气和自动曝光继续由原所有者负责，不重复计为本轮新增 GI。

顺序：不透明几何 → SSR（显式启用时）→ 天空/透明/天气 → Bloom（显式启用时）→ 原曝光/色调映射 → 2D/UI。自动曝光计量 Bloom 后的线性 HDR，与最终显示使用同一输入；手动曝光行为不变。关闭两项时不创建新增 GPU 资源、不改变原 pass/采样/输出。

```mermaid
flowchart LR
  Source["Project10 rendering-features/2"] --> Admission["Compiler / Application 准入与目录闭包"]
  Admission --> Selection["Rendering 选择实际档位与效果"]
  Facts["Platform 格式 / 计算 / 尺寸事实"] --> Selection
  Selection --> View["每个 View 的 Imaging / Post"]
  Geometry["不透明 HDR / 深度"] --> SSR["SSR / 不透明合成"]
  SSR --> Scene["原天空 / 透明 / 天气"]
  Scene --> Bloom["HDR Bloom"]
  Bloom --> Display["原曝光 / 色调映射"]
  Display --> UI["原 2D / UI"]
  View -. "资源与命令依赖" .-> SSR
  View -. "资源与命令依赖" .-> Bloom
```

| 代码落点 | 本轮职责变化 | 原路径处理 |
| --- | --- | --- |
| `features.rs`、rendering-features schema/TS DTO/validator | `/2` 参数、required/optional 策略、逐效果降级原因；`selection/1` 输出字段集合不变，新增字段只见于 `/2` | 保留 `/1` 和 mobile2d 分支及原断言 |
| `imaging.rs` → 私有 `post_processing.rs`、三个 WGSL | 延迟创建每 View 目标、参数变化上传、实际 compute/composite、纹理预算与冷 inventory | Imaging 仍是唯一 HDR/最终显示所有者；没有第二 Renderer |
| `geometry.rs` | 只在 SSR 生效时 resolve 不透明输入并改用显式依赖版本 | 关闭时原 pass、目标、顺序不变 |
| `exposure.rs` | 从 Imaging 接收实际 HDR 依赖名，使计量与显示消费同一输入 | 原直读场景分支由统一的输入选择替代；曝光算法、时钟、历史及断言不变 |
| Application capabilities / Rendering declaration | 安装声明 `server:advanced-imaging@1`，EngineConsumed；实际支持仍须设备选择 | 不给 Guest 增加每 Tick 渲染 API，不改变 World 状态 |

本项新增能力，没有需要删除的旧 SSR/Bloom 实现。统一 HDR 输入选择替换了曝光贡献中硬编码的 `scene.color` 依赖；关闭路径仍解析为该原依赖。历史退休实现仍必须保持不存在。

## 状态、预算与降级

配置为项目冷选择，各场景一致，运行中的热改拒绝；每个 Rendering View 独占纹理和参数。每项使用两个 RGBA16F 全尺寸目标，按像素准确计费：SSR 16 B/pixel，Bloom 16 B/pixel，两项最大 256 MiB（原 enhanced 8,388,608 像素上限）；固定参数缓冲另记。驱动内部开销和原场景资源不包含在该新增纹理预算，设备资格另验。

只在 enhanced 实际档位启用。required 永不静默关闭；只有声明 optional 且显式选择 base 或允许原有 base 降级时才关闭，并分别报告原因。非法参数、未知版本、越预算、着色器错误、OOM 和设备恢复失败均失败，不触发自动降分辨率/减采样。选择结果必须记录实际效果。移动受限合同和 Web 合同不接入这些效果，也不因此获得高级图形支持。

尺寸/深度目标身份变更时一次性重建并替换绑定；设备代际变化通过原 Rendering 恢复路径重选能力并重建；释放使用原提交/退役链。无 SSR/Bloom 时间历史，因此相机切换不会复用前相机数据。

## 顺序和验收

1. 冻结当前源、原断言和失败；新增显式版本准入和负例，旧合同逐条保留。
2. Rendering 内实现有界所有者、依赖顺序、预算/退役；原路径只在新效果明确选中时分支。
3. 固定场景逐项验证关闭基线、实际像素、遮挡、透明覆盖、相机切换、尺寸替换、设备失效/恢复和资源预算；画面差异与成本分别记录，不以降低画质通过。
4. 当前源码绑定 Windows/Linux/macOS 普通 Player/Studio；浏览器原合同普通路径保持有效且拒绝新原生图形合同。更新 ADR 0029、分层/版本/隐私/变异检查与原失败保留报告。
5. 更新唯一计划和架构镜像。原 HDR/曝光/空间光照所有者保留；不建立另一渲染器或兼容转发路径。

独立未完成：N13-02 A1 与签名/实体设备；Web Text/UI/音频/3D/WebGPU 等能力缺口；Firefox/Safari/移动浏览器矩阵；N08/N09/C11 性能和完整设备/发行资格。本轮单 GPU 功能证据不关闭这些项。

参考：[Godot 环境与后处理](https://docs.godotengine.org/en/stable/tutorials/3d/environment_and_post_processing.html)；实现基于本仓库 wgpu/WGSL，非 Godot API/效果全集兼容承诺。

## 来源绑定验收（2026-11-14）

总记录：`artifacts/engine-product/N13/advanced-final-evidence-01.json`；迁移清单：`advanced-migration-01.json`；原断言/退休记录：`advanced-preservation-final-01.json`。当前2562项native、1581项host输入绑定Windows release、Ubuntu x86_64/Vulkan、macOS aarch64/Metal及WASI新构建；不从历史PASS推导本轮支持。

| 验收范围 | 结果与实际含义 |
| --- | --- |
| 新合同与实际GPU | 6组TS合同；4个新增Rust纯检查；1个新增实际GPU检查加5个原GPU检查通过。GPU测试单独显式执行，没有把ignored计为通过 |
| 画面与生命周期 | 固定192×192关闭/SSR/Bloom/合并；关闭零像素差异，SSR 8233、Bloom/合并28443像素变化。遮挡、透明覆盖、相机切换/返回、UI像素、自动/手动曝光、resize、in-flight退休、实际设备destroy/recover均通过 |
| 新增成本 | 关闭无新增资源；单项589824 B纹理，合并1179648 B，参数176 B；静态重复帧不重新分配。最大尺寸预算纯检查256 MiB，超限拒绝。未测完整帧率/显存/设备矩阵，不把像素变化量等同画质评分 |
| 普通三桌面 | 每目标新合同off/on × Player/Studio共4例、原base/enhanced共4例、原mixed共2例；实际双View、resize、暂停/恢复、退休与冷修改负例。Studio为NativePreviewService普通调用，不重算完整Electron壳验收 |
| Windows原业务 | 原51项/端全部通过，原采样/阈值/脚本不改；当前release源与构建绑定 |
| Web原路径 | 当前WASI重新构建和完整离线导出，真实Edge原13项通过；新原生高级效果合同被明确拒绝，Web不获得SSR/Bloom |
| 架构与编译边界 | ADR0029八组28项，原449+新增19依赖/变异控制，普通release88项编译正反例；SDK流程11、installed90均通过 |
| 原断言与失败 | Rust1778成功/0失败/224ignored（新增GPU测试独立通过）；原2958个历史Rust用例/17478断言顺序、72个TS测试字节、2185份Rust ignore来源、495条已退休路径保持。原TS4诊断、GPU7成功/1原失败及历史SDK数量/哈希失败保持原始FAIL；中途失败另留分类记录 |

支持只覆盖上述源码/合同/目标功能路径；声明 `server:advanced-imaging@1` 是EngineConsumed安装能力，不是Guest每Tick API，也不替代真实设备选择。N13-02任务对象/原条件/证据完全保持；Web Text/UI、游戏PCM、3D/WebGPU、纹理、物理、导航、动画、网络、Scene/Behavior及Firefox/Safari/移动浏览器矩阵仍独立。N08/N09/C11、实体移动设备、系统中断与正式签名不由本轮关闭。
