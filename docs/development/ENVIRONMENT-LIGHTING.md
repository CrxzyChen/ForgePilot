# V02 环境照明：冻结合同

属于 engine-product-development/1 的画质纵切。基线为 V01 / artifacts/hdr-imaging-20261027/acceptance.json；本轮证据写入 artifacts/environment-lighting-20261027。不改变 N08-09、稳定 60Hz 或人工听音的未完成状态。

## 状态与数据

`game-project/10` 显式选择 `render:environment`，作为同对象唯一启用方向光的环境照明 companion；一个场景最多一个环境，由原有单方向光准入保证。组件保留在 Game IR，展示输出为方向光 DTO 的可选 `environment`（`native-environment/1`）。字段：version、image（资源目录语义 ID）、intensity [0,8]、rotationDegrees [-360,360]、tint（线性 RGB [0,1]）。组件不继承方向光方向，环境旋转仅由自己的 Y 轴角度控制。未选择时保留已有环境基线，不改变旧项目合同。

图片为现有资源目录内有内容哈希的 PNG/JPEG，明确按全球等距柱状 UV 采样，sRGB 自动解码到线性值；尺寸 16..4096 × 8..2048，透明图片不提供额外遮蔽语义。普通图片不能恢复已丢失的 HDR 亮度。不得把目录路径或编辑器登记当作资源准入。

## 渲染所有权

源图片复用现有异步纹理解码、哈希验证、GPU 预算与取消通道，不新建线程。场景资源准备维护非 drawable 的纹理依赖。ScenePipeline 的环境模块持有一个当前版本的派生集合：16² 漫反射立方图（余弦半球积分，存 irradiance / π）、64² 七级 GGX 反射立方图、64² 分离求和 BRDF LUT。每个积分使用固定 128 个确定性样本。源图片变化才重新卷积；旋转、强度、色调只更新小 uniform。所有派生纹理计入资源观察。

预计算在统一管线中声明 environment 资源的生产依赖。其输入不依赖窗口图像，因此按 [V06 资源可用性调度](RENDER-DEPENDENCY-SCHEDULING.md)在获取输出图像前编码，不再绑定 BeforeAcquire 命令类型。GPU 指令同队列排序，不增加 CPU 等待/回读；仅成功提交后标记已准备，丢弃或获取窗口失败不能把未提交数据当作可用缓存。设备代际通过 Renderer 重建隔离。移除组件、会话退休和设备失效清退派生状态；失效或错误显式传播，不默默使用错误版本。

PBR 金属使用 GGX 预滤波和 BRDF LUT；非金属使用环境漫反射与镜面。环境启用时替代旧常数 ambient，避免叠加泛白；保留 AO、直射光、阴影与发光。水面复用同一环境的粗糙度反射和照明色，局部平面倒影仍作为空间细节合成。无环境组件的既有水材质继续按原合同工作。UI 不参与环境光。

## 验收

- 中立环境：恒定光的卷积守恒、方向/旋转、粗糙度层变化、金属与漫反射、错误版本/孤立组件/资源哈希失败。
- 稳态不重复读取、解码、上传或卷积；只改强度/旋转不重建；版本更换、移除、重开、设备所有权重建与中途丢弃结果有明确检查。
- 海滩普通 Studio NativePreviewService / Player 路径：相同输入下游戏状态一致，检查金属、水面、阴影、日夜切换、输入和停止回收；记录实际画面、冷准备和热态 CPU/GPU 分位数，不能以 GPU 单通道代替整帧资格。

方法参考 [Filament IBL](https://google.github.io/filament/Filament.html) 的漫反射/预滤波镜面/DFG 分解，代码在本项目实现。此处为有界单环境、单次散射近似，不是 GI、局部反射探针、动态天空捕获或多次散射 glTF 扩展实现。

## 实现落点

| 归属 | 实现与边界 |
| --- | --- |
| 创作与准入 | `schemas/native-environment-component.json`、`studio/resource-validation/native-environment.ts` 和 `player/native_environment.rs`；IR 保存语义图片 ID，编译和原生投影解析同一目录版本，拒绝错误所有者、范围和版本 |
| 源资源 | `platform/render_pipeline/preparation.rs` 声明场景纹理依赖，复用 `platform/resources.rs` 的读取、哈希、预算、取消和回收；没有独立环境加载器 |
| 派生 GPU 状态 | `platform/render_pipeline/environment.rs` 持有当前内容版本、立方图和设备 LUT；`environment-bake.wgsl` 执行一次预计算，`environment.wgsl` 供普通材质和水面消费 |
| 通道编排 | 既有 `ScenePipeline` 声明 environment producer 与颜色消费者依赖；主 Renderer 仅在成功提交后通知准备结果生效，不展开卷积算法 |
| 场景配置 | 海滩方向光同对象添加环境组件，旋转 180° 对齐现有天空球 UV，强度 0.8；日暮夜 tint 与天空素材一致，切换不更换或重新卷积图片 |

派生纹理的有界逻辑载荷为当前环境 274,416 字节，加设备黑色后备图和 BRDF LUT 32,816 字节；源图片另按普通资源预算计量。它们不是实际物理显存用量。源图移除时清退当前环境和读取依赖，设备 LUT 可在同一设备所有者内复用；设备销毁则释放全部句柄。

启用环境时清退同一着色分支中的旧常数 ambient 累加和水面单独天空结果；未启用环境的既有内容继续遵守原合同。没有海滩 ID、关卡或资源名条件分支。旧素材内嵌天空仍属既有水材质资源，不把选中环境说成所有内嵌贴图已经合并。

## 本轮结果

V02 按上述范围通过，证据为 [acceptance.json](../../artifacts/environment-lighting-20261027/acceptance.json)。17 项 TS 准入/投影断言、原生资源版本与缺失哈希拒绝、实际 GPU 卷积/材质消费/旋转/尺寸/设备重建与回收、通道依赖检查通过。六组同输入海滩回放的游戏系统状态与 V01 相同。日暮夜脚本切换用有界 GameContext 检查一次写入和后续复用，代表性投影截图检查色调，不冒充全部关卡通关。

普通 Studio NativePreviewService 窗口 16 条输入全部应用、无拒绝；窗口接受到模拟应用 P95 为 18.658ms，仅这 16 条事件，不是输入到画面延迟资格。宿主暂停/恢复、游戏暂停/恢复与重开、正常停止通过，音频、渲染、窗口及模拟全部释放。独立 `--package` Player 也检查了实际 HUD、开战、开火、重开和正常关闭，退出码 0、stderr 空。实际人工听音仍待验收。

1280×720、RTX 3060 Laptop Vulkan，30 帧预热、交错各 180 帧：环境关闭/开启时 GPU 主颜色通道 P95 为 1.425/1.502ms，CPU 提交墙钟 P95 为 1.889/1.787ms。不能把后者波动解释为提速。环境开启的 210 帧只发生一次读取、解码、上传和卷积；源图片及派生纹理在移除后释放。两组均使用本轮渲染器，两个此前的预览窗口仍在运行；颜色通道时间不包括阴影、水面捕获、环境预计算、GPU 排队或呈现。完整稳定 60Hz 资格保持开放。

开发 Player 与 Studio 构建已更新，无安装或发布。当前后续画质项为 V03；本轮未实现 GI、局部环境探针、HDR 天空素材、软粒子或新的烟雾光照。
