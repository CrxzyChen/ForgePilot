# N12-05 Rendering 字形图集

状态：已完成来源限定功能验收，2026-11-13 用户明确授权。原验收条件、原断言和失败记录不改；性能与设备资格独立。

## 冻结与边界

实施前快照为 `artifacts/engine-product/N12/atlas-before-01`，与 N12-04 最终 native/host 清单完全一致。Rust 起点1696通过、0失败、220原ignored，另有Interaction13项；原Player/Studio各51项、4个TypeScript失败保持。固定原上传路径像素见 `atlas-pixels-before-02/binding.json`：只新增测试模块，原实现字节未改；六幅固定字体、DPI1/1.5/2、双View、裁剪和半透明画面。

| 所有者 | 职责与状态 | 不持有 |
| --- | --- | --- |
| Text | 字体/回退、排版run、内容身份、不可变alpha8字形和CPU租约 | 页、slot、GPU代际、上传 |
| Presentation / UI | 文档/选择、布局、裁剪、View显示状态，传递定位字形和帧CPU租约 | 图集坐标、GPU页、分配策略 |
| Rendering | 按设备代际持页、分配、内容键映射、UV转换、批量上传、容量与在途页租约；多View复用同一设备所有者的页 | 字体解析、重排、OS字体发现 |
| Platform | 设备/队列执行、提交完成和设备丢失事实 | 字体、布局、图集分配策略 |

## 实施约束

1. 保持原RGBA8 sRGB、线性采样、绘制顺序与位置；页内边缘扩展等价于独立纹理ClampToEdge。冻结比较阈值为每通道最大差1、最多1%像素有差异，仅容许UV归一化浮点舍入；不改分辨率、覆盖或布局。
2. Rendering内部页按设备代际隔离，通常1024×1024，较大字形按设备上限分配适合的页；沿用UI 256 MiB与整体静态GPU预算，页/在途/上传占用实际计账，不以逻辑字形尺寸冒充页内存。
3. 相同内容键的绑定可共享页；DPI、字体或内容改变使用不同键。只有未被当前帧选中、且在途引用结束的页允许驱逐复用；新代际不能使用旧slot。CPU字形不随设备重建丢弃。
4. 冷字形拷贝合并成批量上传；暖帧不重复创建页或上传不变alpha。保留原逻辑纹理观察字段，新增物理页/上传/在途统计，明确二者含义。不能据计数声称速度或VRAM优势。
5. 先验证新旧像素、缺页/容量/驱逐/字体与DPI/设备代际，再验证普通Player/Studio文字及输入；清退独立字形GPU上传分支。图像纹理和旧HUD图元策略属于不同职责，保留原行为。

当前像素夹具的GPU测试为新增显式运行项；原220个ignored保持原身份。新增GPU用例在限定实际适配器上运行不表示设备矩阵资格。

## 调用与失效

普通路径：Text产出不可变alpha字形 → Presentation/UI布局、裁剪及CPU帧租约 → Rendering资源需求保留 → Atlas键查询/有界页分配 → 一次批量staging拷贝 → 字形局部UV插值/片元页映射与边缘钳制 → 既有Sprite绘制排序 → Platform队列提交事实 → completion回调释放页与暂存租约。

同一Renderer的多View共享设备页；不同Renderer/设备代际不互借GPU句柄。默认页1024²，最多64页、65536内容槽，每页最多4096槽。每页另有64KiB连续范围缓冲，GPU页预算包含此缓冲；没有逐字形纹理或逐字形范围缓冲分配。页容量/全局预算/待上传与在途暂存共同受限。单个大字形即使通过旧逻辑像素尺寸检查，也可能因真实页+范围+staging预算被拒绝，这不是缩小图片或降低字形质量。

暖字形仅查键和保留需求，冷字形采用有界shelf装箱；不做每帧整图重排。CPU键包含字体与DPI；新内容、DPI、字体导致新槽，旧页只有不在当前需求、无待上传且在途引用归零时可驱逐。页ID单调递增，旧slot/不同device generation拒绝。清退先取消未提交上传和解除槽/别名，已提交页/范围缓冲/暂存由completion租约保留；不把逻辑owner退休当成驱动物理显存释放。

wgpu30的[队列完成回调](https://docs.rs/wgpu/30.0.1/wgpu/struct.Queue.html#method.on_submitted_work_done)由后续submit/poll驱动，本步复用既有Platform设备和事件循环，不加热路径阻塞等待。功能测试显式poll以验证完成后的零计账；设备挂起、真实设备丢失矩阵和延迟资格保持独立。

## 兼容观察与旧实现

`uiTextureWork.uploads/uploadedBytes`和原`ui-glyph-texture`事件保留逻辑字形上传准入及原始RGBA内部像素计数；它们不是atlas实际分配/总拷贝量。新`renderService.staticResources.glyphAtlas`记录pages/entries、residentPageBytes（含范围缓冲）、retiringPageBytes、inFlightPageLeases、inFlightStagingBytes、pendingGlyphs，以及累计pagesCreated/evictions/glyphUploads/uploadBatches/glyphBytes/copiedBytes/boundsBytes/stagingBytes/cacheHits。`copiedBytes`包括边缘扩展，`boundsBytes`为每个冷槽16字节，`stagingBytes`还包括行对齐。afterRetirement也给出仍在途的真实账目；没有glyph的旧报告不新增此字段。

生产`ui_raster_v2::load`在alpha输入处进入Atlas；剩余独立create_texture只接受已准入图片。原alpha→RGBA辅助函数仅保留在test/inspection用于原字节断言。图像纹理、非glyph Sprite与旧HUD图元继续沿用各自语义；未新增Text字体发现、Presentation GPU状态、World字形状态或Platform图集策略。Rendering模块crate-private，并纳入普通构建负例与变异门禁。

## 过程失败分类

保留初次像素夹具路径错误、wgpu30映射API适配失败和atlas-focused-01/02像素失败。像素失败是新实现的采样回归：MSAA边缘越界及过早页UV转换；修复边缘钳制与片元阶段页转换，原像素、布局、容差和原断言不改。最终证据完成后追加验收结果，不能以中间通过替代全链路验收。


采样修复的最终形式：保持字形局部UV插值，片元阶段计算原字形像素坐标、钳制到原边缘，再将滤波位置规范到1/256 texel后加整数页偏移。该规范防止大页偏移损失原采样的亚像素精度，不改变字形alpha8、栅格尺寸、采样覆盖或布局；保留线性滤波。当前固定RTX3060 Laptop/Vulkan/592.00上六幅画面逐像素零差异；其他适配器过滤精度须继续在独立设备矩阵验证，不能据此声明跨设备像素资格。

ADR World/Guest/Composition首轮与全量Rust并行启动，来源校验正确拒绝尚未更新的Rust记录；这是执行顺序错误，保留失败，等待本轮Rust完成后重跑，不改门禁或原断言。

原GPU补充执行：首轮运行器缺少原夹具环境且错误使用文件名过滤，属运行配置错误；修正后8项原测试7通过，帧上传用例在原第427行阴影观察顺序处仍失败：shadow-matrix/期望shadow-fallback-instance。N11冻结GPU记录同样失败；该测试、阴影和事件实现与本轮冻结源相同，阴影算法自历史来源未改。保留原FAIL/ignored及原断言，来源分类见 `artifacts/engine-product/N12/atlas-original-gpu-classification-03.json`。不能把它报告为8项全通过，也不扩展本步修复阴影合同。


普通回放首次双端各49/51通过：原release/positive_payload_retires检查发现afterRetirement.payloadBytes仍计入queue-owned atlas页，属于新观察实现的合同回归。修复为Rendering的`observed_owned_bytes`只报告场景仍拥有的页/范围缓冲，保留原owner字段退休归零；预算路径继续用完整`payload_bytes`计算active+retiring+staging，`glyphAtlas`单独报告在途占用。新增确定性持租约检查证明：逻辑owner归零时在途预算仍大于零、低预算继续拒绝新分配，完成回调后才清账。没有把在途资源从预算中抹去，也没有加热路径GPU等待。原双端失败JSON和51条断言保留，最终须用新绑定重跑。

本步是现有alpha8栅格文字的Rendering执行能力，不新增作者可写GPU页/slot或SDK句柄，也不改变字体/字节/窗口的版本合同。SDF/MSDF、彩色字体、高级排版、跨独立设备共享和全局物理显存配额不在本步验收范围；能力档案沿用已安装的Text/Rendering基础能力，构建来源哈希随实现更新。


普通最终文字旅程实测：Player/Studio各41个不同字形，1个1024²页及64KiB范围缓冲、1个冷上传批次；glyphBytes30300、copiedBytes39732、boundsBytes656、stagingBytes181392，后续为暖键命中。退出采样时逻辑pages/entries/pending归零，但各仍记录1个在途页租约、4259840字节retiringPageBytes；该字段如实保留，不冒充队列已完成或物理VRAM归零。完成回调后的零计账由独立实际GPU/持租约控制验证。原普通场景双端51/51全部通过、原所有者字段退休为0；速度/物理VRAM优势不由上述计数推出。

## 最终验收

机器证据：`artifacts/engine-product/N12/atlas-acceptance-01/acceptance.json`。保留2845原Rust声明、16855断言及65原TS测试文件；Rust 1698通过、0失败、220原ignored加2个新增显式GPU执行项，Interaction13。ADR0029八组28项、29包227项负例、普通库Rendering52/提供者9/窗口8/字体6项、原Player/Studio各51项、字形图集双Host旅程、原窗口/文字输入20项及能力模板8项通过。原四项TypeScript失败不变。

六幅冻结原上传路径图像全部逐像素一致；4项Atlas检查与8项原GPU检查显式执行（7通过，1项历史阴影事件顺序失败保持）。原GPU ignored身份保留，新增两个GPU用例不在无设备环境中默认执行，本步有显式真实执行记录。退休统计区分逻辑槽解除、仍在途分配和完成后释放；物理VRAM不由这些计数推断。下一规划入口N12-06未开始，N08-09性能、物理IME/混合DPI及设备矩阵保持独立。
