# N12-10：渲染功能档位与有界效果接入

状态：DONE（来源限定功能验收）。2026-11-13用户明确授权实施；源码、计划修订84、原断言和失败基线冻结于`artifacts/engine-product/N12/rendering-tiers-before-01`。性能N08-09和实体设备矩阵保持独立。

## 冻结合同

- Project10显式`renderingFeatures: {version: "rendering-features/1", tier: "base" | "enhanced", fallback: "reject" | "base", effects: {automaticExposure: "off" | "optional" | "required", spatialLighting: "off" | "optional" | "required"}}`。独立档位可作为Project10原生显示选择，不要求同时启用UI/Audio；仅缺该新选择的既有Project10仍保持原准入断言。不声明者继续原语义；不根据质量选项或运行耗时隐式选择。
- Platform报告中立格式支持、计算能力和限额，管理device/surface及实际完成。Rendering解释功能档位、效果依赖、预算、选择结果及设备代际；上层只声明项目需求、传递已提交相机/效果参数和读取语义结果，不持GPU效果状态。
- 基础档保留现有原生HDR/4x MSAA/深度/立方数组和计算管线最低要求，不承诺兼容低端/Web。每View最多2048边长、2097152像素；增强档最高4096边长、8388608像素，并开放既有自动曝光与屏幕空间光照。原low/medium/high仍是独立显示质量选择。既有效果还有更严格预算，例如High空间光照半尺寸最大1920×1080，档位不会放宽这些限制。
- 增强档缺能力时，只有项目声明fallback=base且没有required效果才可选择基础档。基础档optional曝光明确退为0EV及原toneMapping，optional空间光照关闭；off禁止相应源组件和运行时效果输入。required不可降级；缺基础要求、未知版本、预算超限、shader/管线失败均终止，不黑屏继续。缩放/DPI超预算不偷偷改分辨率。
- 档案是冷项目合同，场景目录必须一致；场景替换及恢复不得更换档案。每个View分别解析实际设备事实，保存请求、实际档位和降级原因。曝光历史、屏幕空间目标和管线属于Rendering，每次设备恢复重新准入，不能沿用上代结果。
- 复用原ScenePipeline、模块输入/输出依赖图、曝光历史、半分辨率光照及资源预算。没有新RHI、脚本每帧配置通道、World存档中的GPU状态或普通inspection出口。旧分散的设备格式检查收敛到唯一Rendering合同验证，旧内容行为与断言保持。

## 实施与验收顺序

1. Platform事实与Rendering纯选择/预算合同，覆盖缺特性、required/optional/off、非法版本及无自动质量降级。
2. Compiler、Application、普通Host的冷选择闭包；Rendering设备创建/恢复和现有效果所有者接入，记录实际选择，验证真实离屏像素、透明/深度/曝光/效果组合及尺寸/退休。
3. 普通Player／Studio及多View，shader失败/设备丢失及在途退休；原Rust/ADR0029/分层/隐私门禁，保留原TS错误和GPU阴影断言失败。证据通过后更新唯一计划、架构文档和镜像。

高级GI/SSR、任意后处理插件、全部后端或设备支持不属于本轮。功能通过不代表稳定帧率、物理显存预算或设备资格通过。

## 实际职责、状态与调用

| 实际位置 | 职责和状态 |
| --- | --- |
| Platform `api/src/graphics.rs`、`drivers/src/graphics/mod.rs` | 中立Facts，翻译HDR/深度/计算/限额；持device/queue/surface、实际完成和设备代际，不认识项目档位或效果 |
| Rendering `features.rs`、`gpu_wgpu/{service,renderer,device_recovery}.rs` | 验证显式请求、选择实际档位、预算和原因；每View独立设备选择，恢复重验原请求，无隐式切换或动态质量算法 |
| Rendering `render_pipeline/{owners,imaging,spatial}.rs`、`pipeline.rs` | 原效果输入版本和依赖顺序、曝光历史/重置、空间光照目标/绑定/退休；只有实际准入的效果参与执行 |
| Rendering `gpu_wgpu/feature_guard.rs` | 冷GPU构造和尺寸目标更新收集Validation/Internal/OOM；无每帧错误域等待。新选择错误以Result终结，未选择内容保留原行为 |
| `schemas/rendering-features.schema.json`、Studio contracts/validation/compiler | Project10显式源合同，可独立于UI/Audio选择；仅Player15/16携带`rendering_features`；所有目录成员必须同请求 |
| Application `source/rendering_features.rs`、`capabilities.rs` | 独立版本/组件/目录闭包准入；安装`server:rendering-features@1`代表实现存在，不代表当前设备通过 |
| Player bootstrap/window router、RenderOwner和Presentation | 传冷请求和已提交相机/效果参数；冷语义选择报告含代际/实际质量，跨线程只复制结果，GPU资源仍只在Rendering |

调用：项目manifest → Compiler/目录闭包 → Application准入 → Host逐View传请求 → Platform提供事实 → Rendering选择并构造管线 → Presentation提交参数 → 原效果所有者准备/提交 → Platform实际完成。Host窗口状态和普通观察报告可读`renderingFeatures`，没有Renderer字段/资源句柄；设备丢失清空实时报告，完成重建后发布新代际。存档不保存GPU历史/目标，重建只沿用原冷请求。

## 清退与边界

Renderer原内联cube/HDR判断已移入唯一`features::legacy`并由新旧入口复用；旧构造器只是未选择入口，没有第二套GPU实现。项目离屏截图和原生源预览也使用同一`from_snapshot_selected`，返回实际档位；预览的state/rebase不能换冷档案。旧raw snapshot入口没有项目声明，仍保持原语义。新选择全部经过`create_selected`，恢复也使用它。Imaging/Spatial原无条件效果准入已由冷Selection约束；未声明新档案的旧源继续原合同。保留原通道图、生命周期、alpha-mask源限制及效果预算；没有扩大源PBR半透明支持，也没有把新档位混进World或quality枚举。

Selection中的automaticExposure/spatialLighting表示该View经准入后允许执行的能力；相机无对应输入时不分配/运行效果，逐帧活跃状态仍属于原效果所有者。`engine-capability-requirements/1`负责已安装API准入，新档案的fallback只负责设备档位选择，两者不能互相替代。

分层门禁原来把所有Platform图形引用都视为设备依赖；N12-10仅允许`features.rs`导入中立`graphics::Facts`。原284项负控未删改，另补设备驱动、wgpu句柄、其他API、组合/通配导入及错误所有者的6项拒绝控制，避免把事实准入扩大成设备访问。Rendering新增公开声明经过增量清单审查；内部请求、实际后端和终结错误仍私有。

基础档2048/2097152、增强档4096/8388608是每View边长/像素上限，仍须满足设备创建和各效果更严格限制。空间光照原半尺寸/四分之一尺寸最大1920×1080；曝光仍256 bins/9216 samples/1088 bytes。缺基础管线能力、required缺失、off仍提交效果、目录冲突和非法版本均拒绝；不能把shader失败当可选降级。resize超预算保持终结错误，合法后续resize不会偷偷恢复会话。

本机功能证据覆盖两个档位；缺特性选择使用中立Facts，未声称已有第二块低能力物理GPU资格。跨显示器真实DPI切换、全部后端/驱动/操作系统、实际显存和稳定帧率另验。Studio这里指普通NativePreviewService/原生窗口；原生离屏源预览与带包截图也接入档案；编辑器静态WebGL视口不取得这个原生档位的运行资格。旧专用Controller/UI GPU探针及静态反射捕获未接新档位，遇到新声明分别报`RENDER_FEATURE_LEGACY_PROBE_UNAVAILABLE`/`RENDER_FEATURE_STATIC_CAPTURE_UNAVAILABLE`；普通运行、verify和无头observe不受此工具范围限制。

## 最终验收

证据：`artifacts/engine-product/N12/rendering-tiers-acceptance-01/acceptance.json`。完整Rust 1745通过／0失败／223忽略（222原项＋1新增真实GPU项，新增项已显式运行PASS）；原2900声明、17217断言及72个TS测试文件保持。原ADR0029八组28项、Interaction23、分层29包/309负控及原82项API隐私控制通过，新增6项普通API控制通过。原Player/Studio各51项通过，另4条两档×双Host旅程各运行两个真实窗口；5项显式GPU用例覆盖新档位及原曝光/空间光照/HDR/深度像素和生命周期。

冻结的4个TS诊断及GPU7通过/1个shadow-matrix次序断言失败保留，原日志未改。新增测试/接线的失败尝试及修正分类写入验收报告，不计作旧失败已修复。性能仍为N08-09，实体设备矩阵独立；下一规划项N12-11未启动。
