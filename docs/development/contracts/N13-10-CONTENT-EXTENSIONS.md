# N13-10 扩展插件与内容导入

状态：DONE（内部受信任内容导入子集），2026-11-15。原计划修订115及源码、断言、失败冻结于 `artifacts/engine-product/N13/extensions-before-01`；原三条条件文字保留，在下述功能子集验收；计划修订117，其他79任务不改。

## 有界合同

本轮实现受信任、随引擎源码交付的内容导入扩展。`content-image-import/1` 是内部 TypeScript 值接口，不是原生动态库 ABI 或 Game SDK。扩展清单固定 ID、整数修订、ABI、导出符号、许可证、输入 MIME 和权限。注册只由工具组合层传入已导入的函数；项目 JSON 不能提供模块、路径、可执行文件或函数。重复安装、不同修订冲突、未知 ABI/符号/许可/权限均明确拒绝，不自动升级或回退。

首个扩展为 `engine:qoi` 修订1：QOI v1、RGB/RGBA、sRGB（colorspace=0）转 RGBA8，再由编译工具生成 PNG。支持全部 QOI 数据操作，拒绝线性色彩声明、损坏/截断/尾随数据和越界 run。最多2048×2048像素、输入24MiB、RGBA16MiB；转换发生在既有素材 Worker 冷路径，不增加运行 Tick 工作。依据 [QOI v1规范](https://qoiformat.org/qoi-specification.pdf)；仅参考格式，不引入第三方解码器源码。

注册表最多16项、单次同步调用，令牌绑定实例/代际；卸载撤销入口、释放函数引用，在途返回重新检查代际，退休后不可再安装或调用。已产生的 PNG 是独立内容，不携带插件对象；卸载不伪称已经回收由 Resources/Rendering 持有的内容/GPU租约。引擎内受信任函数不是第三方不可信代码沙箱，权限清单限制声明及传参，不宣称能沙箱化任意 JavaScript。

## 职责和实际落点

| 所有者 | 位置 | 状态和边界 |
| --- | --- | --- |
| Contracts | `studio/contracts/content-extension.ts` | 清单、选择、预算和回执；无I/O、插件实例或设备 |
| Validation | `studio/resource-validation/qoi.ts` | 纯有界 QOI 解码；不读文件、不注册插件 |
| Compiler | `studio/compiler/content-extensions.ts`、`builtin-content-extensions.ts` | 注册/代际/准入/调用/卸载；产物编码和哈希；不持World、GPU或运行会话 |
| 工具组合 | `studio/asset-library/source-import.ts` | 既有 sourceDraft 入口选取安装档案、读取已选择文件、保留来源/许可和转换回执、finally退休；仍生成待审草稿 |
| Resources/领域Server | 既有CPU内容、Rendering图像解释与GPU租约路径 | 消费原PNG合同；不持插件注册表，运行期间无需QOI解析或Node |
| Platform/Application | 既有文件、会话和生命周期端口 | 不加载内容插件、不解释格式，不取得新权限或玩法状态 |

调用：Studio sourceDraft → 有界读取 → 工具安装受信任清单 → Compiler准入/调用 → 纯QOI解码 → PNG产物 → 原Player实际解码检查 → 素材草稿及来源回执 → 原审批/应用流程 → 原编译包 → Resources/Rendering普通消费。可选扩展选择必须精确匹配；省略时仅按引擎固定的QOI安装档案选型，不从内容加载代码。

不新增Server、Guest SDK、原生运行库、兼容转发器或GPU入口。已有PNG/JPEG/模型/音频分支和检查保持。本轮无旧扩展所有者可清退；替换的是sourceDraft对QOI的一律拒绝，错误格式仍拒绝；原495条退休路径继续检查。

## 实施顺序和验收

1. 冻结清单/符号/权限/版本及原断言、失败；实施仅授权N13-10。验收后lastCompletedTask为N13-10，计划游标指向未启动的N13-11，不自动授权或执行下一项。
2. 实现注册表、QOI及PNG冷产物，测试全部数据操作、边界、版本/符号/许可/权限错误、伪造/过期令牌和卸载后调用。
3. 接入既有素材Worker sourceDraft，记录源哈希、插件身份、输出哈希及退休；正常草稿路径和异常清理均验证。仅在测试隔离目录演练安装声明与草稿；不发布到用户库，不变更用户项目。
4. 三桌面普通Player/Studio原生预览消费导入产物，验证呈现、暂停、恢复、退出与资源退休；保留原普通功能、架构和失败基线。Web复验既有矩形运行合同，并确认含导入PNG资源的项目仍按原合同明确拒绝；当前Web不支持贴图，也不能安装插件。
5. 按实际来源归档并更新计划/架构/文档镜像；原240条验收文字和其他79个任务保持。

## 独立范围

动态原生插件、第三方代码隔离/签名/在线安装、热替换运行后端、Godot插件ABI兼容均不由本轮内部导入接口证明。实际用户安装/发布仍按当次授权。更多格式逐项扩展，不扩写为通用格式兼容。N13-02、N13-08、N13-09未完成项，Web能力、完整Electron/移动、性能和设备/签名/发行资格继续独立。原TS4诊断、GPU7成功/1原失败、历史SDK失败及Rust225忽略保留。

## 当前验收与迁移结果

总证据：`artifacts/engine-product/N13/extensions-final-evidence-01.json`。来源为2604 native／1600 host；9个工具/合同/UI源文件新增或调整，原2604 native输入逐项不变，未新增Rust依赖或运行Server。

| 阶段 | 实际证据与验收标准 | 结果 |
| --- | --- | --- |
| 清单/注册/版本/权限 | 7项合同测试覆盖全部QOI操作、极限尺寸、坏数据、ABI/符号/许可/权限/修订冲突、伪造令牌、重入退休与独立PNG像素 | PASS；三桌面执行 |
| 普通素材入口 | 实际sourceDraft子进程生成不可变PNG待审草稿及来源回执；错修订/坏数据/多余代码字段拒绝且不新增草稿，scratch清空；原PNG仍可导入 | PASS；每目标Player/Studio夹具分别执行 |
| 内容消费和退休 | 导入PNG哈希与实际catalog/库blob一致，原场景两物体实际提交；暂停/恢复、成功呈现、关闭且所有退休标记为真 | 三桌面各2例PASS |
| 原功能回归 | 各目标原22项音频/导航/物理/mixed/高级光照，加字体2项及媒体2项；原脚本及断言保持 | 各26例PASS；Ubuntu字体初次缺python命令，隔离PATH映射现有python3后原脚本通过，失败保留 |
| Studio界面 | Windows完整Electron构建；真实系统文件对话框包含qoi，表单提示sRGB QOI，选择后名字checker、文件checker.qoi，缺来源许可仍禁止准备 | PASS；show-only测试启动辅助未模拟业务；非三端完整发布旅程 |
| Web | Edge原13项、合同10项；导入PNG资源项目按原WEB_CAPABILITY_UNSUPPORTED拒绝 | PASS；浏览器贴图、导入器安装仍不支持 |
| 门禁与清退 | ADR0029八组28项、原632+新增21=653边界反例、SDK96/11；74原TS测试与全部2248 Rust文件字节相同，495退休路径仍不存在 | PASS；没有旧扩展所有者或兼容转发层可删除 |

原生输入未变化，因此原Rust1828通过/0失败/225忽略、92项编译隐私门禁和GPU7通过/1原失败按精确来源复用；本轮不伪称重新全跑Rust或设备。TypeScript原4诊断仍为失败，历史SDK失败保留。额外误调用的R10 P64旧静态依赖矩阵仍按原断言失败；当前ADR0029实际代码检查和N11分层门禁通过，未将旧矩阵失败改判成功。新夹具两次接线失败、Web启动夹具错误及汇总字段/证据收集错误均分类保存，不改生产准入或原断言。

清退边界：sourceDraft原来对QOI一律拒绝的分支已替换为有界导入；其他格式路径继续唯一。注册表仅在导入Worker安装/调用后finally退休，Resources/GPU依旧只消费PNG及其内容版本，未引入第二资源所有者。CPU预算、PNG编码吞吐、峰值内存与任务取消时延尚未做性能资格验收。

独立未完成：N13-02移动设备/签名和原A1；N13-08 Linux/macOS采集适配与XR运行/实机及原A1；N13-09 Mac外部AX/读屏/高级文本/列表/TTS及原A1；Web原贴图、Text/UI/音频/物理/网络等缺口；N08/N09/C11性能、设备矩阵和发行。三端完整Electron审阅发布、移动导入以及真实用户扩展安装/发布均NOT_RUN，不由本轮普通原生预览推导。

计划门禁首次失败保留于 `artifacts/engine-product/N13/extensions-planning-01.log`：已完成项仍占用当前游标，属于计划元数据不一致。依据原断言将游标指向NOT_STARTED的N13-11，保留N13-10完成记录和仅N13-10实施授权，未修改门禁或其他任务状态。
