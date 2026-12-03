# N11-06 Text Server

## 冻结边界（实现前）

本轮以 `artifacts/engine-product/N11/text-before-01/source.zip` 的实际工作树为基线，不以 Git HEAD 覆盖既有改动。字体文件、字号、DPI、generation 键、缺字错误顺序、断行/省略规则、alpha8 舍入、缓存预算及租约退休语义不变。

| 所有者 | 职责和状态 | 禁止承担 |
| --- | --- | --- |
| Core text 合同 | Flow、MissingGlyph、DisplayLayout、只读 Glyph 和显式 Metrics 函数端口 | 字体、缓存、设备、UI 节点 |
| Text Server | 两条既有字体路径、字体可用性/显式回退选择、字体验证、度量/分行/字形定位、UI2 CPU alpha8 LRU 与旧 HUD 扫描线缓存 | UI 树/布局/命中、文件与 OS 调用、GPU、World、Host |
| UI | 约束/padding/容器/可见性/命中、逐节点测量结果复用与精确重排；消费注入的度量结果 | 字体解析、光栅化、GPU 上传 |
| Presentation / UI Host | 准入、连接 UI 与 Text、持每个 Painter 的 TextServer 生命周期及绘制租约 | 重复字体/断行/字形算法 |
| Rendering | 文本图元适配、弱 CPU 来源记录、设备纹理、RGBA 冷上传、绘制和 GPU 退休 | 字体解析、CPU 字形缓存 |
| Resources / Platform | 通用 CPU 内容服务 / 设备与队列能力 | 文字排版、UI 语义 |

现有 Rendering 是独立 glyph texture cache，没有 atlas packing；不得把迁移描述为已实现图集。未来图集页分配/淘汰、UV、上传及 GPU 代际仍由 Rendering 管理；Text 只提供不可变 CPU 像素与度量，UI 不持图集或纹理句柄。旧 HUD 与 UI2 使用不同字体/光栅化策略，本轮保留两种显式策略，不合并造成行为变化。新 shaping、bidi、字体回退链和实际 192 DPI 设备资格仍未建立。

UI 库生产依赖仅 Core；原 UI 进程入口移到独立 UI Host。UI 原算法整合测试可通过唯一 dev dependency 接入真实 Text，实现不反向引用 UI。冷创建由注入的 `ai_game_text::select_metrics` 一次选择字体与 Metrics。UI 保存选择的 `Result`，仅在原 flow 测量时机将错误映射为原 InvalidLayout；准入层复用 Text 的 resolve_face 并保留诊断组装。UI 不再硬编码可用字体。Metrics 在冷创建注入，后续沿原 retained layout 失效路径调用，不新增每帧重测、线程、序列化或全树复制。

## 实施与验收

1. 冻结实际源码、依赖、断言、原测试结果和原普通入口/GPU 证据。
2. 迁移 Core 合同、Text 算法和真实缓存所有者，接通 UI 显式度量及 Host，删除旧文件；检查全部原断言和测试身份。
3. 分离旧 HUD CPU 字形与 Rendering 图元适配，保持逐图元容量失败时机和设备恢复租约；检查真实 GPU 文本/恢复路径与逐字节图像。
4. 使用最终源构建，验证普通 Player/Studio，各运行原 51 项检查；执行层级、Rust、source guard、composition、world 检查，逐项对照失败基线。
5. 同步架构、唯一计划与生成看板。其他任务验收、N08-09 性能资格及 C11-A1 不扩张。

原基线：UI 99 项 PASS；Player 626 项中 602 PASS / 1 原失败 / 23 ignored；Rendering 444 项中 250 PASS / 194 ignored。Player 原失败仍为 physics selected motion 的 21/17；完整 Rust 门禁另有此前 execution、restore-definition、缺少 static-resource 输出环境三项原失败。guard/composition/world 的既有阻塞不得改写为通过。

最终源码的限定验收证据和实测限制见下方；中间尝试及原失败记录保留。

## 最终验收

N11-06 已完成限定迁移验收：Text/CPU 缓存、Core 文字数据/度量端口、UI 布局和 UI Host、Rendering 字形纹理边界均接通；11 个旧算法/进程文件删除，25 个实际包与 52 项边界反例通过。原 1,169 个受影响测试逐项同结果（951 PASS / 1 原失败 / 217 ignored），新增度量注入、字体选择/延迟错误映射两项回归通过；14,399 条原断言保留。

真实 UI 协议进程 131 条回复逐条相同；三尺度文字冷/暖输出与 UI 恢复共 15 组跨构建 PNG 字节一致。换设备检查在 1×/1.5×/2× 离屏尺度保持 CPU alpha Arc、120 暖帧零新增上传，重新上传后像素一致、最终纹理/弱来源归零。GPU 上传测试保留原 shadow-matrix / shadow-fallback-instance 失败，未删断言。普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休归零。

完整 Rust 仍有原 4 个失败；source guard 3/4、composition 0/4，World 的 C1/C2 仍被全 Rust 前置失败阻断、C3 依赖通过。它们不是完整绿色门禁。新 shaping/bidi/回退链、atlas packing、192 DPI 实机、稳定 60Hz/240FPS、N08-09 与 C11-A1 资格均未建立。下一施工项 N11-07，尚未开始。

机器验收：`artifacts/engine-product/N11/text-acceptance-01/acceptance.json`；证据输入摘要、像素配对与普通成本原始数值在同目录。源码/职责逐项迁移见 `text-migration-map-02.json`，断言与测试对应见 `text-audit-05/`。

## 普通路径成本观察

| 路径 | 样本 | 活跃间隔 P50/P95/P99/max (ms) | 输入接受→应用 max (ms) | 读档决策→首个恢复呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-05 冻结 | 2.794 / 5.94 / 7.267 / 19.444 | 31.133 | 119.641 |
| player | N11-06 最终 | 2.463 / 5.359 / 6.587 / 45.328 | 32.247 | 122.114 |
| studio | N11-05 冻结 | 2.824 / 5.719 / 6.833 / 20.78 | 32.852 | 127.761 |
| studio | N11-06 最终 | 2.522 / 5.52 / 6.732 / 17.643 | 21.521 | 120.51 |

每种路径各一次同负载样本；不能由单次差值归因到分层、宣称性能提升或判定 N08-09 通过。读档指标不代表资源完整画面或物理屏幕可见时刻；完整分布、匹配回放输入及原始指针保存在验收目录 cost.json。
