# N11-05：Rendering Server 提取

状态：DONE（限定迁移验收，原失败与未执行资格保留）。施工前实际源码、绑定二进制引用及失败资格冻结在 `artifacts/engine-product/N11/rendering-before-01/`。05.1 与完整 owner 两轮按实际来源分别验证；05.2–05.4 已共同满足 N11-05 的迁移验收，下一施工任务为 N11-06（未开始）。

## 职责和状态合同

Rendering 负责渲染语义：材质图编译、水面参数、画质和阴影策略、主/阴影/辅助视图选择、透明排序、通道依赖执行、语义资源驻留、GPU 输出与退休。Resources 负责通用 CPU 加载、不可变内容缓存、容量、租约和取消后的实际完成；不接管绘制选择或 GPU generation。Platform 负责设备/表面、OS 文件和实际设备完成；不解释场景、材质或角色。Presentation 负责已提交显示数据的绑定和视图，最终通过类型化 Rendering 操作访问服务，不能持有整个 Renderer 的可变内部状态。

首个迁移切片建立真实 `ai-game-rendering` crate，迁出通道计划及其执行游标、裁剪及两个固定视图缓存、静态驻留策略、材质图/水面解释、画质/阴影策略及私有 `gpu_wgpu` 的 MSAA 目标。保留普通调用者和原测试；Mesh/Part 仅通过静态类型的借用字段适配进入裁剪，不复制 World、网格或资源内容。该切片不声称 RenderScene、Renderer、完整 ScenePipeline、Content 和 DeviceResources 已迁完。

| 状态 | key / capacity | 失效与退休 |
| --- | --- | --- |
| 可见性 Cache | 原 bounds / matrix / outline；主视图、阴影视图各一个槽 | 数值改变重算；失败不写入；未知动画边界保持可见；辅助视图不污染缓存；随实例退休 |
| Residency | 原 mesh/texture 内容 key，1024 项，当前选中集合与使用年龄 | 原容量压力、选中保护、逐出/clear；无设备或 CPU 内容所有权 |
| Pass Plan / Execution | 原最多 32 通道、读写依赖、获取表面屏障、执行游标 | 原错误顺序与失败锁定；成功完成后由帧 owner 释放 |
| 材质 Program / Water | 原图/hash、结构/数值预算和生成 WGSL | 原解析/编译错误与顺序，内容版本更换后重建 |
| MSAA target | 原格式、宽高、4 samples | 原 resize/device generation 生命周期，GPU 实现私有；设备来自 Platform |

不新增线程、消息、逐帧 JSON、世界扫描、预算或画质变更。crate 的 dev 优化等级保持原 Player opt-level=3；所有外部依赖版本不变。保留原断言、原 ignored 和既存失败；源码与测试按实际移动/拆分逐项映射，不能通过减少覆盖换取通过。

## 实施与验收顺序

1. 冻结源身份和失败；迁出上述实际算法/状态并替换普通消费者，删除旧实现路径；登记真实 Cargo/源码边界及反例。
2. 原受影响 Player/Rendering/Resources 测试逐身份对照；明确执行原选择/材质/水面/阴影/设备恢复 GPU 用例，保留失败和像素断言。
3. 同一最终 release 绑定构建执行普通 Player、Studio 原 51 项检查，记录成本、退休和源稳定性；完整 R10 门禁逐一对照原失败。
4. 后续切片迁完整 RenderScene/ScenePipeline、Rendering 专属 Content/DeviceResources 和角色绘制；把 Presentation 的 Renderer 字段穿透收敛为服务操作，最后清退全部旧算法/缓存。只有该项完成并满足计划 A1–A3 才将 N11-05 标 DONE。

N08-09 的性能资格和 C11-A1 的交付独立；普通路径的有限样本不证明稳定 60Hz/240FPS 或完整设备矩阵。

### 已完成切片及原退出条件

| 顺序 | 要拆的当前职责与目标 | 此切片完成条件 |
| --- | --- | --- |
| 05.2 边界数据 | 从 `output::ControllerFrame`、`native_shared_presentation` 拆出 Rendering 所需的不可变绘制/资源版本输入；`Packet` 的 Scene preparation job、World 提交身份及宿主调度留在 Presentation。拆开 `visual` 的权威读模型转换与 `draw/snapshot/resources` 绘制消费，明确 UI raster 与诊断上下文的借用端口 | Rendering 无 Runtime/Player/World 依赖；共享 Arc 身份、原资源验证顺序和取消计费保留；无新增 JSON 往返或完整绘制项复制；原投影/姿态/缓存测试及普通双端通过 |
| 05.3 完整领域 owner | `platform/renderer`、`render_pipeline`、`drawing/mesh_resources/offscreen_*` 的场景/通道算法和根角色/材质 GPU 模块迁入 Rendering；`content` 的领域解析适配、`render_resources::{RenderResources,DeviceResources}` 随同迁入。设备/表面/队列/实际完成继续借用 Platform，通用 Pool/ReadLane/cache 保留 Resources | Rendering 独占 RenderScene、语义 GPU 缓存、上传/预算/退休；旧 GPU generation 不能安装，CPU 租约跨重建；主/阴影/辅助视图、多材质角色和原失败/像素/预算对照通过；旧实现文件与编译入口删除 |
| 05.4 上层收口 | 拆 `visual/render_output`、`visual/render` 和 `render_service_owner`：窗口、输入、提交匹配及呈现时机留上层；资源安装、场景提交、绘制、恢复、诊断快照和退休成为 Rendering 的有界类型化操作 | 上层不访问整个 Renderer、scene/resources/graphics 字段；同 owner 直接借用，不新增线程/总线；原普通生命周期、暖态零重复上传/管线、局部变更和实际完成后回收通过；A1–A3 证据齐备后才推进 N11-06 |

每个切片先固定其现有输入、状态、失败和源身份，完成普通双端验证再作为稳定起点；不能仅移动名称或用公开内部字段的 facade 作为完整 Server 验收。

## 首个切片验证记录

首个切片已验证，N11-05 整体继续 IMPLEMENTING。来源：`artifacts/engine-product/N11/rendering-slice-acceptance-01/acceptance.json`，输入绑定、102 组像素比较和成本见同目录 `inputs.json` / `pixels.json` / `cost.json`。

原 1,080 个测试身份/结果全部保持：862 通过、1 个原失败、217 个原 ignored；834 个原 Rust 文件的 14,399 条断言全部保留。9 个原实现/着色器路径删除；63 个原 Rust 文件发生迁移相关修改，Player 以外原 Rust 源未改。Cargo.lock 仅新增本地 Rendering crate 和 Player 引用，外部依赖不变。分层守卫 23 个实际包、37 个拒绝反例通过。

实际 GPU 配对共 21 项，两版均 18 通过、3 失败：两个原动画 residency/upload 失败继续保留，另一个原 ignored 清单测试在冻结二进制同样出现 14 项/期望 13 项。失败表达式与值相同，102 组生成 PNG 字节一致。原水面/材质暖态、静态驻留、取消、四代设备重建、CPU Arc 复用及显式释放断言通过。完整 Rust 为同四个原失败；源守卫 3/4、组合 0/4 仍为原 process-profile 缺失、streaming 差异及 Rust 前置失败。

同一最终 release 的普通 Player / Studio 各 79.5 秒、原 51 条检查各全部通过；跟踪载荷均 583,648,264 B → 0。首次 Studio 记录因回放前额外窗口 KeyG 输入形成 13 次决策而失败，12 条固定回放均完整；原失败记录和输入事件保留在 `rendering-input-contamination-01.json`，未改源码、运行器或断言，用相同绑定重跑通过。不能把首次运行改判为通过。

| 普通入口 | 活跃间隔 P95 / P99 / max ms | 12 条语义输入接受→应用 max ms | 读档决策→首次恢复呈现 ms |
| --- | --- | --- | --- |
| Player | 5.387 / 6.611 / 29.657 | 27.023 | 108.884 |
| Studio（重跑） | 5.568 / 6.609 / 32.093 | 26.313 | 116.864 |

成本记录保留 N11-04 同负载前值。该样本不证明因果加速、稳定帧率或全部资源就绪；GPU 功能测试的原计时/计数保留，未作为无干扰的性能基准。N08-09 和 C11-A1 资格不变。后续按 05.2 → 05.3 → 05.4 收敛完整服务，完成 A1–A3 后才推进 N11-06。

## 完整所有者迁移（本轮）

Rendering 已迁入完整领域所有者：`RenderingServer` 位于 `servers/rendering/src/gpu_wgpu/service.rs`，独占 Renderer、RenderScene、ScenePipeline、角色绘制、内容适配、设备代际资源和恢复/退休。原 Player 的对应实现已经删除，不保留转发模块。Presentation 的 `render_service_owner` 保留已有线程、窗口、提交匹配和呈现时机，`visual/render_output::Output` 只组合 Server 与宿主帧统计；普通路径使用 `install_shared`、`replace_scene`、`render_frame`、`poll_recovery`、`retire` 等操作，不能取得 Renderer 内部字段。

Resources 仍独占通用 ReadLane/Pool/不可变内容缓存；Rendering 的 `content::CpuContent` 持有领域租约和解析结果，私有后端的 `render_resources::DeviceResources` 持有 GPU 分配/上传/预算。设备恢复先取消旧代请求、移交 CPU owner，再释放旧 GPU 并接入新 wake。Platform 持设备/Surface/队列和实际完成依据，不解释场景、材质、角色或资源选择。固定 Tick 单位移到 Core；Rendering 没有 Runtime、World、Player、UI 或 VM 依赖。

共享输入为借用 DrawSource、不可变 Arc Drawables/Versions/ControllerFrame 和 Glyph 像素，不新建线程、邮箱、全场景副本或逐帧 JSON。UI 文档/图像准入与字形 CPU 缓存仍在上层，Text 分层属于 N11-06。Renderer 字段包内私有，GPU 后端模块私有；跨包旧测试通过仅 dev 依赖启用的 inspection 观察真实 owner。该特性不进入普通发行构建。完整源/断言/测试/普通路径及 GPU 配对证据见 N11-05 合同和唯一计划；性能与交付资格分别仍属 N08-09、C11-A1。

本轮施工起点为 `rendering-owner-before-01/source.zip`，对应上一切片已经验证的绑定二进制。接口变化保持原失败时机：角色/纹理准入闭包只在原版本检查之后调用；呈现时钟在原场景配置之后求值；缺快照路径仍保留原 demand/items 观察；诊断字体身份来自已准入 glyph key。有限离线诊断中的 GPU 等待留在显式命令，不进入普通运行。

| 所有者 | 状态／容量来源 | 失效、调用与退休 |
| --- | --- | --- |
| Presentation | Packet preparation job、已提交读模型、View/UI、窗口、提交匹配、宿主帧统计 | 原调度/邮箱/线程不变；只提交不可变输入和操作 |
| RenderingServer | RenderService、Renderer、RenderScene、ScenePipeline、场景绘制缓存、诊断请求、恢复状态 | 原 key/预算/缓存容量不变；明确 replace/render/recovery/retire 操作 |
| Rendering CpuContent | mesh/texture ReadLane、动画源/模型/selected、探针 CPU 内容与 UI 弱源 | 原内容/会话版本；跨 GPU 重建移交，实际读取结束后释放租约 |
| Rendering DeviceResources | 驻留/绑定/上传、管线/动态输出/代际请求 | 原 generation 栅栏；取消旧请求、实际提交完成、原预算/退休顺序 |
| Resources | Pool、ReadLane、源/模型不可变缓存与租约 | 通用容量、去重、取消和实际完成；无 Rendering/Animation 反向依赖 |
| Platform | 设备/队列/Surface、OS 文件/唤醒/时钟、设备完成 | 不持场景/角色/材质选择；向 Server 报告原实际完成与丢失状态 |

05.2 的不可变输入、05.3 的完整 owner、05.4 的上层接口均已实际迁移。原包测试、普通双端与原 GPU 用例及角色上传/UI 恢复配对已完成，A1–A3 按本轮来源通过，失败记录保留。


### 实际调用与持有关系

```mermaid
flowchart TB
    P["Presentation / RenderOwner
窗口 · 提交匹配 · UI 准入 · 原调度"]
    I["借用 DrawSource / UI items
Arc Drawables / Versions / ControllerFrame"]
    S["RenderingServer
场景替换 · 绘制 · 恢复 · 退休"]
    R["私有 Renderer / RenderScene / ScenePipeline"]
    C["CpuContent
领域内容 · CPU 租约"]
    G["DeviceResources
代际分配 · 上传 · 驻留 · 退休"]
    RS["Resources
Pool / ReadLane / 不可变缓存"]
    D["Platform Graphics / Files / Wait
设备上下文 · OS 操作 · 实际完成"]
    P --> I --> S --> R
    R --> C --> RS
    R --> G --> D
    R --> D
    C --> D
```

这里的 Platform 是设备实现边界，不是另一个全局设备 owner：Platform 定义的 `Graphics` 上下文由私有 Renderer 按值持有，随 Rendering 的恢复操作替换。Rendering 决定分配语义和逻辑退休，实际提交/设备完成仍由该 Platform 上下文报告；没有两份设备状态或新调度队列。

普通帧中 Server 就地消费借用输入并返回 `FrameExecution`（绘制结果、资源等待、表面状态和可选观察）；Presentation 再执行原提交确认及帧统计。诊断之外不把整份 DrawSource 转为 JSON。CPU 与 GPU 的生命周期不合并：`cancel_device_requests → take CpuContent → release old GPU → install CpuContent → retarget wake` 保持原顺序。


### 数值策略必须独立声明

第一轮独立 Server GPU 图像比较发现材质/水面存在像素偏差；代码未改数值算法，实际原因是原 Player 经 Physics 的 Cargo 特性合并启用了 `glam/libm` 与 `glam/scalar-math`，独立 Rendering 测试图原先没有这两项。现已在 Rendering 的正常依赖显式声明原数值策略，不引入 Physics 依赖、不修改图像容差。原失败图像保留在 `rendering-owner-gpu-after-01`；依赖图与修正前后相同的普通 release 二进制身份记录在 `rendering-owner-numeric-feature-02`。最终独立 Server GPU 对照必须重新通过原逐字节比较。

扩展帧上传首次调用缺少原 `AIGAME_FRAME_UI_PACKAGE`，该启动失败保留为运行配置问题；补入原 R16 fixture 并重跑前后版本，不把缺少参数视为产品既存失败。

## 完整 owner 验收结果

N11-05 已完成本次迁移验收，证据为 `artifacts/engine-product/N11/rendering-owner-acceptance-01/acceptance.json`。275 个旧 Player 源/着色器文件清退；839 个原 Rust 文件、14,399 条断言逐项对照，原 1,080 个测试身份/结果保持（862 通过、1 原失败、217 原 ignored）。独立数值策略修正后 30 个实际 GPU 用例前后同结果，25 通过、5 个冻结失败，122 组 PNG 字节一致；原 warm 上传/管线复用、局部更新、CPU 租约跨设备和释放断言保留。

42 个分层拒绝反例及 4 个真实发行库编译反例通过。普通 Player/Studio 使用同一最终 release，各运行 79.5 秒、原 51 条检查全部通过，跟踪资源均为 583,648,264 B → 0。未新增线程、消息队列或普通帧完整输入序列化。

完整 Rust 仍为同 4 个原失败；源守卫仍 3/4（缺 process-profile），组合仍 0/4（原 streaming 差异、完整 Rust 前置失败和 process-profile 缺失）。World 门禁 C3 依赖检查通过，C1/C2 被同一完整 Rust 失败阻断；World 源码未改，未出现新 World 测试失败。这些失败没有改判为通过。

首次独立 Server 像素差异、首次扩展帧上传缺 fixture 参数及两次验收前取消的构建尝试均保留。数值特性修正未改变普通 release 的二进制哈希；最终 GPU 比较未放宽像素条件。GPU 功能计时可能与 Rust 门禁并行，只作为功能/计数证据；普通双端按原进程预检单独执行。详细成本记录在 acceptance 目录 `cost.json`，不证明稳定 60Hz/240FPS、物理输入到光子或完整设备矩阵。

施工游标移至 N11-06（NOT_STARTED），本轮不实施 TextServer；N08-09 性能与 C11-A1 交付资格保持原状态。

| 入口 | 活跃间隔 P50 / P95 / P99 / max ms | 语义输入接受→应用 max ms | 读档决策→首次恢复呈现 ms |
| --- | --- | --- | --- |
| player | 2.794 / 5.94 / 7.267 / 19.444 | 31.133 | 119.641 |
| studio | 2.824 / 5.719 / 6.833 / 20.78 | 32.852 | 127.761 |

本次单轮成本存在上升，不能宣称性能改进：Player/Studio 活跃间隔 P99 从 6.611/6.609 ms 变为 7.267/6.833 ms；语义输入最大值从 27.023/26.313 ms 变为 31.133/32.852 ms；读档样本也上升，最大活跃间隔则下降。前后明细和范围见 `rendering-owner-cost-observation-01.json`。这些有限样本不足以归因重构或系统抖动，N08-09 仍需独立性能验收。
