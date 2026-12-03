# HDR 成像纵切（2026-10-27）

本项属于唯一计划 engine-product-development/1 的 X02 按需扩展，不改变 N08-09 或稳定 60Hz 的未完成状态。

## 冻结合同

- `render:camera-imaging` 是显式选择的 `native-camera-imaging/1`，只作用于同对象的一个启用 3D 相机。字段 `exposureEV` 有限且在 [-8, 8]，`toneMapping` 为 `linear` 或 `reinhard`。旧相机字段及默认显示保持不变。无组件等价 linear / 0 EV。
- 3D 不透明、透明、粒子、水面捕获在 Rgba16Float 线性场景颜色中合成。曝光乘以 2^EV；Reinhard 用 RGB 最大分量执行一致缩放 c/(1+max(c))，保留色相并压缩高光。它不是 ACES、自动曝光或 HDR 显示器输出。
- 最后输出到原有 sRGB 显示目标。2D painter/UI 仍在显示空间合成，不受 3D 曝光影响。旧直接写显示目标的 3D 编排清退。
- 场景管线持有 HDR 目标和显示变换；Renderer 继续只负责平台获取/提交。尺寸变更重建；会话退出释放派生目标；资源观察须计入新增目标。不支持格式/采样的设备明确失败。
- 项目编译、原生 descriptor、展示 DTO 与消费端都校验；不接受孤立组件、重复组件或非有限参数。异常不能默默退回默认成像。

## 验证边界

冻结基线是 artifacts/feedback-polish-20261027/acceptance.json；新证据使用 artifacts/hdr-imaging-20261027。需要检查大于 1 的亮度在混合前未被截断、曝光与高光压缩、UI 不变、非法配置拒绝、尺寸变更与回收，以及当前海滩普通入口的输入/停止。实际游戏截图和同负载 GPU 对比独立记录，不用离屏耗时宣称稳定 60Hz。

## 后续缺口

环境图漫反射/粗糙度分级反射、间接光与遮蔽、软粒子深度融合/烟雾受光、材质尺度标定、破损几何及水面交互分别验收。本轮不能关闭这些项。

参考成熟管线的场景线性颜色→曝光→色调映射→UI 次序：
[Unity HDRP Exposure](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%4010.6/manual/Override-Exposure.html)、[Tonemapping](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%408.0/manual/Post-Processing-Tonemapping.html)。环境光的后续边界参考 [Unreal Sky Lights](https://dev.epicgames.com/documentation/unreal-engine/sky-lights-in-unreal-engine?lang=en-US)。

## 本轮结果

V01 已按限定范围通过，完整证据在 `artifacts/hdr-imaging-20261027/acceptance.json`。13 项 TS 准入/投影断言、原生版本/范围校验、实际 GPU HDR/UI/尺寸/回收检查、通道依赖检查及六组海滩回放通过。相同输入的游戏系统状态与旧版逐项相等；新增两盏燃烧灯与原两盏灯共用四灯预算，沉没、暂停及重开后熄灭。

普通 NativePreviewService / Player 窗口接受并应用 14 个输入事件，无拒绝，宿主暂停/恢复与正常退出通过，音频、渲染器、窗口和模拟均已释放。窗口观察与编译并发，不能用于稳定帧率资格；人工听音仍待验收。

1280×720、RTX 3060 Laptop Vulkan，30 帧预热后交错采样各 180 帧：新游戏设置 GPU 颜色通道 P95 2.484ms、CPU 提交 P95 3.474ms。两组都使用新版 HDR 管线，分别装载旧场景配置和新曝光/燃烧灯配置，因此这不是旧 LDR 与新 HDR 的纯开销对比。新增持久颜色目标及水面目标逻辑 texel 负载约 38.71MB（36.91MiB），不含驱动布局/对齐，未冒充物理显存。静态资源预热后复用、移除后回收已验证。

默认开发 Player 与 Studio 开发构建已更新；保留此前运行的旧试玩进程。没有安装或发布。以上是 V01 的来源限定结果；随后 V02 环境照明已另行验收，见[环境照明合同与结果](ENVIRONMENT-LIGHTING.md)。V03–V04 与稳定 60Hz 仍未完成。
