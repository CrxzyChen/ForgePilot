# N12-04 项目字体与基础复杂文字

状态：已完成来源限定功能验收；2026-11-13 用户授权。原验收条件、原断言和既有失败基线保持不变；性能和设备资格独立。

## 冻结与责任边界

冻结目录：`artifacts/engine-product/N12/fonts-before-03`。实施前 native/host 清单与 N12-03 最终审计一致。此前 Rust 1689 PASS / 0 FAIL / 220 ignored、普通 Player／Studio 各 51 项及 4 项 TypeScript 失败仅作为本步起点，不能代替新源码验证。冻结 01/02 的不完整尝试也保留。

| 所有者 | 持有状态、职责与实际位置 | 调用边界 |
| --- | --- | --- |
| Core | `text_project.rs` 的 font-set/1、原文 UTF-8 簇、定位字形与光标边界；`text.rs` 的测量端口 | 只有值与注入端口；不解析字体，不持设备 |
| Platform | 既有文件、包、句柄和读取端口 | 提供不透明字节流；不选择字体、不处理缺字或排版 |
| Resources | `bytes.rs` 的有界读取、取消、大小/内容身份和不可变 Arc 字节租约 | 不理解字体表、Unicode、UI 或 GPU |
| Text | `project.rs` 的不可变字体集、face/variation、显式回退与有界 shaping-plan；`shaping.rs` 的 BiDi/script/itemization/OpenType；`project_flow.rs` 的文本行与簇；`server.rs` 的共享 alpha8 LRU | 只依赖 Core 和 CPU 库；无 OS、World、Rendering、UI 实现依赖 |
| UI | `document_v2` 保存原文、布局容器/宽高/选择与 retained 结果；注入同一个 Text 字体集的测量端口 | 不再以固定字体函数约束新版本；不自行 shaping |
| Presentation | `ui/bundle_v3.rs` 共用 bundle3/4 结构和资源准入，`styled.rs` 绑定同一字体集给布局及 Painter | Cold 读取通过 Host 端口；候选验证完成才构建 View；布局/字形失败不改原文 |
| Rendering | 原定位字形租约、纹理和 GPU 所有者 | 消费 Text 的 glyph index/position/alpha；新路径不按字符重排；GPU 图集仍在 N12-05 |
| Compiler / Application / Host | catalog6 的源文件/字体闭包进入项目修订；Application 验证版本/结构；普通 Player 冷预检及 View 准入验证实际字体；预览/导出复制并复核字节身份 | 不拥有字体缓存、文本排版或第二份 World/UI 正文 |

## 版本、状态与清退

- 显式选择 `game-project/10 → native-ui-catalog/6 → native-ui-bundle/4 → text-font-set/1`；文档仍用 document/2 的布局语法，字体 face 引用集合语义 ID。新 Schema 和独立 Rust 准入共同约束，不自动升级 catalog5。
- catalog5/bundle3 的内置 Noto、旧错误和 layout/1 结果继续执行原合同。保留的是版本兼容实现；项目字体路径清退固定字体解析、逐字符 kerning/字形查找假设，统一消费 layout/2 的定位字形。没有在 UI、Rendering 或 Platform 增建排版器。
- 字体集不可变；新候选失败或取消即释放。资源字节最多每 face 32 MiB、每集合 64 MiB，最多 16 faces；计划缓存每 face 最多 64 个 script/direction 项。字形共用原 2048 entries / 32 MiB alpha LRU；被帧租用的条目不能假释放，预算不足显式拒绝。
- 排版身份包含字体内容/face index/variation、回退顺序、language/direction/features；节点 retained 结果还受原文、flow、字号和容器尺寸失效。CPU glyph key 包含字体实例、glyph index、字号和 DPI。新项目字体 CPU 缓存不随 GPU 代际重建；旧版 generation 参数的原断言保留。
- 原文与显示串分别保留；缺字按完整 grapheme 选择回退或派生替代，拒绝不改正文。连字/组合字符只在 shaping 簇边界返回 UTF-8 光标位置，不伪造连字内部字形位置。CRLF 原文偏移不变；换行保留段落基础方向，最后一行省略使用派生的零宽源范围。
- UI 布局和 Player Painter 使用同一 Fonts Arc 和同一 shaped 结果；Rendering 仅上传现有 alpha 租约。关闭释放布局、字体集、Painter 和 CPU glyph leases，设备退休由原 Rendering/Platform 合同负责。

## 依赖、功能范围与验收方法

Text 独占并精确锁定 [HarfRust 0.16.0](https://github.com/harfbuzz/harfrust)（MIT）和 [unicode-bidi 0.3.18](https://github.com/servo/unicode-bidi)（MIT OR Apache-2.0）。Cargo.lock、分层注册表、ADR 0029 外部依赖允许表和 THIRD-PARTY-NOTICES 同步登记。固定 Noto Sans/Arabic/Hebrew 字体及 OFL 许可、原 CJK 字体内容身份和结果夹具位于 `fixtures/engine/text`；不是自动安装或 OS 回退。

实现基础水平 LTR/RTL 混排、OpenType 上下文/连字/组合字符、显式回退、换行/省略和簇光标映射。固定结果夹具属于本版本回归基准，另用原文边界、RTL 方向、连字/组合簇和真实 alpha 绘制断言验证语义。复杂文字的全语言覆盖、竖排、彩色字形、系统字体发现、高级文本编辑控件不由本步声称完成。

普通路径使用实际 release Player 与 Studio `NativePreviewService`，项目编译、字体暂存、真实窗口绘制和退休都参与，两个 Host 的保留原文与 layout/2 逻辑结果应完全一致。独立的 Studio UI 编辑器 session/2 仍明确接受 catalog5；本步的新版本用于项目 UI 与普通游戏预览，不将旧编辑器协议伪装为已迁移。GPU 图集是 N12-05；稳定帧率、输入到光子、物理 IME、多目标/设备矩阵继续独立。

## 验证记录

全部过程证据保留在 `artifacts/engine-product/N12/fonts-*`。初轮扩大编译期间的源文件时序不一致、默认并行 Resources 工作池测试的 8 项超时、未登记新依赖时的门禁失败均保留原日志；串行方法与既有 Rust 门禁一致，不修改原超时、断言或 ignore。最终结果必须核对来源、覆盖、失败与未验范围，而不是仅看进程退出码。

Compiler原精确结果门禁发现旧项目多了空fontClosure，这是实现兼容回归；现仅在实际使用项目字体时输出闭包。保留原断言和失败run-HN4tww，修复后三项Compiler检查及受影响Host门禁重新通过。

## 实施顺序与使用入口

本步按冻结原行为 → Core字体/定位合同与Resources字节租约 → Text字体集/排版/缓存 → Presentation共享度量及定位字形 → compiler版本准入/Host字体闭包 → 门禁与普通双Host验证推进。没有新增字体线程、World字体状态或Rendering排版器。各步替换仅作用于显式新版本；旧版字体错误、显示串和CPU缓存断言仍执行。

项目需要显式选用game-project/10的native-ui-catalog/6，catalog.font提供text-font-set/1，文档font.face引用其集合ID；所有字体必须声明项目相对路径、精确字节数和SHA256，fallback只引用集合内face ID。可声明server:text-project@1作为准入要求；Compiler及原生Text均验证，编辑器注册不代表新版本可执行。完整最小输入见 `scripts/engine-product/fonts/fixture.mjs`，编译输出bundle/4及fontClosure由Host复制验证，不能手工替换暂存文件而绕过内容身份。

## 最终来源限定验收

机器汇总：`artifacts/engine-product/N12/fonts-acceptance-01/acceptance.json`。完整Rust 1696 PASS / 0 FAIL / 220原ignored，新增 7 项通过；另跑Interaction 13 项。原2838 Rust声明、16790断言和65个TS测试文件保持，原四项TypeScript错误保持。ADR0029八组28项、29包213项分层负例、普通库Rendering51/提供者9/窗口8/字体6项控制、字体合同16项、原Player/Studio各51项、项目字体双Host旅程及能力模板8项通过。

普通最终构建与字体/Host源码绑定；真实窗口、字体字节闭包、原文/layout2同结果、GPU字形纹理退休均经检查。长文本与大量BiDi分段验证簇映射；字形边界查询改为排序边界搜索，固定结果未改变，不能将测试耗时当性能资格。候选build02因该审查主动取消，原记录保留；最终成功构建为build03。

文件端口沿用Presentation的历史 `ImageFiles` 名称，实际仅有canonicalize/open_read及不透明ReadStream，不含图片或字体语义；字体内容准入归Resources/Text。它不构成平台字体发现接口。旧catalog5/bundle3以及旧HUD的算法是仍受支持的显式版本路径；新项目字体路径不再调用旧逐字符定位算法。

下一规划入口N12-05字形图集，尚未开始；性能N08-09、物理IME/多DPI/其他目标设备及高级排版维持独立范围。
