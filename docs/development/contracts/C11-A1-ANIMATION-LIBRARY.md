# C11-A1 · 骨骼动画共享包

2026-11-06，实施前冻结。唯一计划仍为 engine-product-development/1 的 C11-A1。音频子范围已验收；本合同推进其剩余动画职责，不完成复合效果、C11-A2 或任何性能资格。不授权重新生成、上传、安装软件或对外发布。

## 权威数据与范围

库拥有明确选择的 AnimationSource 原字节、单个 skin 对应的已发布 model-recipe、其材质/贴图及明确来源闭包。包根为 animationId，不新增 runtime catalog 的 animation kind，也不把动画 JSON 伪装成模型资源。保留全部 clips、原浮点时长、局部节点/骨骼/部件/顶点身份。首个明确支持范围为一个 skin、一个关联 model-recipe、无独立 node-mesh 依赖；多 skin、独立 meshes 和高级控制器/重定向/运行机器组合不隐含交付，不得静默裁掉它们。源的静态 nodes 可以存在。将来扩展另有合同，不以此有限包冒充完整角色行为。

新 kind `animation` 仅使用 `shared-asset-release/5`。content.resourceId 为 animationId，content.assets 继续只有原 mesh/material/image 记录；content.animation 为严格字段：`{version:'shared-animation-package/1',sourcePath,sourceHash,skinId,meshResourceId,previewClipId}`。除此类型不得携带该字段，旧 release/1–4 语义不扩展。只有这份显式 animations/*.animation.json 可以进入该包路径范围；源守卫允许相同精确路径，不能放开任意 animations 文件。

AnimationSource 完整解析前限制4MiB，模型源维持16,000,000B，库256文件/256MiB、普通元数据2MiB不变。复用 parseAnimationSource、animationProjectDependencies/linkAnimationMesh 验证源、顶点和权重；已发布GLB/PBR由现 ModelResourceService 和共享静态闭包准入承担。capture 使用同一个 read/guard/include 递归，不再复制一套模型捕获。发布重读 blob 并重验动画与模型关联。库不保留姿态缓存、实例时钟、GPU缓冲、控制器状态或游戏脚本。

## 项目引入与生命周期

项目安装使用现 planSharedAssetInstall 和批准文件事务。要求目标已显式选择 Project7–10 的 native-scene-animation/2；/1 和 /3不静默迁移。复制动画资源本身不创建 clock/skins catalog 实例、scene对象、输入或玩法规则。模型/材质/贴图仍走现有ID映射和发布；仅类型化改写 animationId 和 skin.meshResourceId，保留源局部身份，再解析并关联到新模型源。改写后再检查大小与hash，不能复用旧动画hash。

lock/4 为动画安装增加明确状态归属：`animations/library/<slot>/*.animation.json`，并在 installation.animation 保留目标包描述（源路径/hash、skin、mesh、预览clip）；resourceId为目标animationId。其他安装不得把lock/4降到旧版本。animation条目不得拥有其他slot、任意animations目录或用户实例文件；模型/PBR文件沿用原归属。

替换之前比较旧源的被移除身份，保护仍被项目引用的clip/skin/bone/source。现引用检查扩展到animations目录，复用动画资源自己的尺寸规则，保持总扫描预算并绑定扫描的同一批字节到事务读守卫。过预算、损坏或无法安全判定必须明确失败，不能跳过检查。源/项目版本变化、批准前改动、目标冲突均不得留下部分安装。完整升级/回退/离库矩阵仍属C11-A2，不由本次安装设计自动完成。

## Studio 与预览

项目来源使用显式选择，不扫描和捕获全工程。`projectAnimationInspect`在现有有界后台预览通道读取所选sourcePath，返回精确sourceHash、animationId、skin/mesh及clip元数据；`projectAnimationDraft`提交resourceId与四字段selection `{sourcePath,sourceHash,skinId,previewClipId}`。项目上下文仅提供已存在的动画源路径候选，详细读取不在窗口线程。库内预览/选择无需活动项目。

preview/draftPreview可携带clipId；缺省取发布的previewClipId。预览返回animation类型、真实library/release/resource/source/skin/mesh/clip身份、全部clip列表与ticksPerSecond，以及所选clip的0/25/50/75%四张采样图。positionTick按原源浮点契约保留，不把运行Tick0当采样时间。首次实现是明确的姿态采样预览，不能写成连续动画播放。

使用私有临时中性场景、现编译准入、原生source/5和普通蒙皮/PBR管线；不借用户游戏的相机、世界变换、脚本/音频/存储。现会话不支持动画状态热重绑，逐相位顺序新建/关闭既有会话，承认完整冷准入成本，不绕过readmission。相机从已验证模型bounds拟合。仍在最多2个共享worker、现有60秒工作期限内执行；每图最多4MiB、当前clip四图总16MiB，不新增持久缓存或线程池。超时/取消等进程终态后清理私有目录，所有递归删除须核对目录归属。

沿用Studio主题和控件，提供动作选择、四姿态图、等待/错误和身份校验。新选择必须取消旧宿主预览，而非只丢弃UI返回；host维护每库预览请求生命周期，close/unmount显式previewCancel，库断开及项目切换沿用原owner取消。等待旧worker关闭后才处理后续，迟到结果不能恢复旧选择。禁止以无限重试、再加线程或放宽资源预算解决预览准备成本。

## 实施验证与未完成边界

使用中立源做闭包/缺失/损坏/错误skin/顶点/hash/预算/版本/陈旧事务/取消检查，保留旧静态及音频语义；有真实模型发布和源关联证据，不能只测格式。研究站已采用的Tripo探索者（1skin、2clips、三PBR图）作为实际候选，无需新生成或付款。通过真实库发布、原ChangeSet安装，另行明确项目绑定，再验证普通Player/Studio动作、输入、暂停/恢复/存读档、停止和资源回收。真正运行前冻结源、执行文件与输入轨迹；root独占原生/GPU/窗口测量。

同源资产的静态画质与动作样本实际观察；未测性能和设备明确保留。C04保存wall748.7807ms与读档相邻间隔约113–114ms、C10旧22通过/2失败与208B固定资源断言、44B旧断言、音频听音/设备/物理输入和稳定60Hz欠账不因这次能力交付关闭。动画子范围实际通过后才更新计划，C11-A1复合效果、C11-A2完整矩阵和其余Goal依然开放。
