# P37-04 — 静态模型显示推进记录

状态：进行中。本记录不关闭 P37-04；Round 06 仍为 13/40，P37-03 已通过。

## 2026-09-07：覆盖贴图异步失败与重试

已修复场景视口图片缓存的生命周期：加载成功和失败均通知当前画面；切换快照后绑定最新回调；移除、替换及关闭时释放旧图片；失效图片可显式重建，保留已完成和仍在加载的图片。沿用既有 Studio 状态条与按钮样式，增加覆盖贴图加载提示。

### 失败复现与通过证据

- 修复前：`artifacts/r6-image-retry-red.log`，会话 69574 exit 1。真实 Electron 注入一次浏览器图片解码失败，点击重试后未重新创建图片，`__overrideImageAttempts === 2` 超时。不是“错误提示从未出现”的证明；其他重绘也可能暴露该错误。
- 单元检查：`scripts/check-p37-viewport-images.ts` 验证最新回调、异步错误、显式重试、加载中保留、源替换、过期回调及销毁。已纳入 P36 门禁。
- 定向真实界面：`artifacts/r6-image-retry-ui.log`，会话 61880 exit 0；证据目录 `artifacts/p36-model-document-ui-TLDJv7`，错误截图 `resource-viewport-image-error.png` 已人工检查。失败通过开发测试注入，不能冒充外部供应商故障或独立 Copilot 观察。
- 完整 P36：`artifacts/r6-image-retry-p36.log`，会话 25956 exit 0；证据目录 `artifacts/p36-model-document-ui-2pLtMI`。实际加载提示、解码失败、点击重试恢复均通过；恢复后绿色像素 6538，红色及蓝色为 0。既有共享资源更新、独立副本像素保持及 GLB 损坏恢复仍通过。
- Studio UI 合同、lint、typecheck：`artifacts/r6-image-retry-contract.log`、`r6-image-retry-lint.log`、`r6-image-retry-type.log` 均通过。
- 全量回归：`artifacts/r6-image-retry-full-check.log`，会话 96683 exit 0；包含 P15 真实界面质量、原生 GPU、Pong/Collect/Tank 各 100 次重复性检查、干净解压安装、便携卸载及用户数据保留。

### 被测源码和包

回归期间冻结源码，结束后保存等内容隔离快照，原工作区未提交、重置或清理：

- 收据：`artifacts/r5-release-source-pUyUvI/SOURCE-SNAPSHOT.json`。
- 快照提交：`b7c3a6354cbb60ab0f359760a3c53913a5da5de8`。
- 内容 SHA256：`9660b9bddf9cacdf905683dd8667928eeb962ba1141ceff046724581cd60ba03`，1543 文件。
- Studio ZIP SHA256（直接重算）：`3689a8506c28a0d16ef3b26b12fb8c61ee320245c7cc3bc0ef36444308402cfe`。

测试在原工作目录执行，隔离 checkout 仅保存相同源码，未在其中重新构建。本记录在快照完成后增加，不属于该快照。该包不是 R6 最终公开发布。

## 2026-09-07：原生宿主 GLB 默认颜色一致性

检查缺失引用链路时发现另一处跨端差异：Studio 对没有有效对象颜色的 GLB 使用白色倍率，原生 QuickJS 宿主却仍使用灰蓝色默认值。已对齐原生宿主；GLB 内嵌材质不再被额外染色，显式对象颜色仍优先，OBJ 和内置方块保留旧默认颜色。本次没有修改 UI 样式或协议字段。

- 修复前实际宿主失败：`artifacts/r6-projection-parity-red.log`，第一项 GLB 返回 `[0.55,0.65,0.72,1]`，而非 `[1,1,1,1]`。
- 新增 `scripts/check-p37-projection-parity.ts`：运行真正的 `project-script-host.exe`，比较原生/Studio 投影；覆盖 GLB 默认色、大小写扩展名及无效颜色、显式带 alpha 颜色、OBJ 和内置方块。五项通过，已接入 `check:p23:runtime`。测试用资源元数据，不冒充资源解码测试。
- P23 Runtime 和原生 GLB 门禁：会话 18433 exit 0；`artifacts/r6-projection-p23.log`、`artifacts/r6-projection-native.log`。包含真实原生 GPU、覆盖贴图优先级、损坏 GLB 拒绝、资源预览和加载器检查。
- 增强原生像素断言：同一场景不设对象颜色与显式白色，解码后的每个像素相同；不再仅依赖宽松的红/绿像素数量。`artifacts/r6-native-glb-gd3rwv/gpu.png` 已查看；它和 `gpu-explicit-white.png` 的 SHA256 均为 `1e936f23f476f0844960b58a0b9358578e3a6dee9e6ef2a6bd59bbee7eab4a1f`。这是同一原生 Player 的颜色对照，不是编辑器与 Player 任意场景逐像素一致的证明。
- Typecheck、lint 均通过：`artifacts/r6-projection-type.log`、`artifacts/r6-projection-lint.log`。
- 全量 `npm run check`：会话 99483 exit 0，`artifacts/r6-projection-full-check.log`；包含真实 UI、原生 GPU、示例重复性和干净安装/卸载/用户数据保留。
- 被测源码回归后等内容快照：`artifacts/r5-release-source-x06oVw/SOURCE-SNAPSHOT.json`，提交 `fc80edd3cd759e603440c8446bca294a7068f5f2`；1545 文件，内容 SHA256 `ce85b3c4dead3a755c31005c0a57427f09471308bdbdbaf7d7b113654c62a109`。原工作区未提交或清理；测试在原目录执行，未在隔离快照重新构建；本段记录在快照之后增加。
- 当前 Studio ZIP 直接重算 SHA256：`b333501bc8c9cbaf9ba119e473e64c7640c12196f74837e5b1a84a2d69a95a73`，非 R6 最终公开发布。

P37-04 继续进行中，进度仍是 13/40。缺失引用问题仅完成定位，未借此修复宣称解决。

## 2026-09-07：失效资源引用不再冒充方块

明确填写的 mesh / 对象 texture 引用现在会检查缺失、重复匹配、未就绪、类型不符和元数据无效。无效引用不进入可加载资源列表；绘制项保留稳定组件 ID、字段、引用及原因的 `resourceIssue`，不更改源场景。空 mesh 仍使用旧内置方块行为。Schema 和 ADR 0025 已同步定义可选字段及旧严格消费者的兼容限制。

- Studio 沿用既有状态条显示诊断并清除旧 GPU 画面；修复引用、重读场景后恢复显示。
- 无窗口 Runtime 返回 `failed`，向运行诊断和 debug snapshot 提供错误；修复场景后，同一 Runtime 实例恢复为 `completed`。
- 原生 Player 在 `--verify` 和真实窗口的 step 路径拒绝失效引用，不回退为成功的立方体。
- `scripts/check-p37-projection-parity.ts` 增补缺失、重复、未就绪、错误类型、null/空/非法哈希和空路径检查；同时检查坏引用不再输出 asset。实际原生宿主与 Studio 一致；无窗口 Runtime 的 mesh 和对象贴图缺失/恢复通过。最终日志：`artifacts/r6-resource-issue-green4.log`。

### 真实界面及整批结果

- 最终顺序批次：会话 15173 exit 0。完整 P36、原生 GLB 及 `npm run check` 分别见 `artifacts/r6-resource-issue-p36-final.log`、`r6-resource-issue-native-final2.log`、`r6-resource-issue-full-final.log`。
- P36 证据：`artifacts/p36-model-document-ui-1D16Ro`。已查看 `resource-viewport-missing-reference.png`；错误条字号 10px、按钮 appearance 为 none、边界内且无横向溢出；修复后红/绿/蓝像素计数恢复原值，错误时 GPU canvas 为 1×1，旧模型未残留。按既有 UI rubric 对该错误状态复核为 9/10（紧凑字号的可读性 1，其余项 2），未进行视觉重设计。
- 测试直接调用 IPC，随后使用既有“刷新资源”动作重读场景，不能冒称已验证外部修改自动刷新或独立 Copilot 操作。
- 原生证据：`artifacts/r6-native-glb-tJGUdq`；篡改开发测试包移除 mesh 清单条目后，verify 和窗口 smoke 均返回 `RUNTIME_RESOURCE_REFERENCE_INVALID`；恢复包后其余 GPU/贴图/损坏资源检查通过。
- 全量回归包括既有 UI、原生 GPU、三个示例各 100 次重复性，以及干净解压安装、卸载和用户数据保留。未关闭 R6 验收项。

### 失败记录和源码绑定

- `artifacts/r6-resource-issue-red.log`：原投影没有结构化诊断。
- `artifacts/r6-resource-issue-p36.log`：测试直接 IPC 修改后未执行 Workbench 的场景重读，旧画面仍显示；补齐现有刷新动作后通过。不是自动刷新缺陷已解决的证明。
- `artifacts/r6-resource-issue-full-check.log`：架构说明修改后未同步看板文档副本，文档一致性检查失败；运行既有同步脚本后，最终完整检查通过。没有通过修改检查条件来绕过失败。
- 回归后相同源码隔离快照：`artifacts/r5-release-source-RnCQeu/SOURCE-SNAPSHOT.json`；提交 `9da04008045ff98f6427a1f724dd7f9b4ccedb9e`，1545 文件，内容 SHA256 `1b2a5eb09d07eb39be00cc01c0d01b68561a239edce7abc4ff039451158e12d8`。原工作区未提交、重置或清理。测试在原目录执行，未在隔离 checkout 重跑；本段记录在快照之后增加。
- Studio ZIP 直接重算 SHA256：`71dbefdf0a4333fc17b2db7b3f8dc2904c1339b7bdf7ce786f78971127af8ce0`，不是 R6 最终公开发布。

## 2026-09-07：四种网格、三种姿态的真实 GPU 对照

新增 `check:p37:rendering`，通过真实 Studio IPC 创建并发布凹 L 挤出体、球体、圆柱和平面，绑定到场景后，对普通姿态、旋转加非均匀缩放、负比例镜像分别构建 Development / Release 游戏包。比较实际 Scene 视口截图与包内 Player 的 GPU 截图，并核验原生脚本宿主与 Studio 的运行投影一致。

- 固定轮廓容差与内部像素颜色容差；填满凹 L 的矩形替代物必须被拒绝。此门禁不接受“渲染了某个方块”作为成功。
- 发现并修复 Player 无显式灯光时错误复用材质灰蓝色默认值的问题，默认灯光改为白色；显式灯光颜色保留，并增加 Rust 单元测试。
- 修复新门禁的 Cargo 参数：指定 `--bin project-script-host` 会遗漏 Player 重编译，改为对两个包使用 `--bins`。旧二进制复测失败的记录保留，不能作为修复后结果。
- 最终专项：会话 9619 exit 0，`artifacts/r6-shape-matrix-current-binaries.log`；证据目录 `artifacts/p36-model-document-ui-Dv71GK`。三姿态共六个游戏包对照通过；颜色绝对误差中位数均为 0，各姿态最大的 p95 分别为 9、12、14（预设上限 18）。已查看镜像姿态的 Studio / Player 截图。
- Lint、Typecheck 和默认灯光单元测试：会话 85629 exit 0；日志 `artifacts/r6-shape-matrix-lint.log`、`r6-shape-matrix-type.log`、`r6-shape-matrix-light-unit.log`。
- 原生完整 28 项测试、GLB GPU 与资源加载回归，以及全量 `npm run check`：会话 68689 exit 0；日志 `artifacts/r6-shape-matrix-native-regression.log`、`r6-shape-matrix-full-check.log`。包含真实 UI、三个示例各 100 次确定性运行、干净构建及安装验证。
- 本次 Studio ZIP SHA256：`a465525729e8283241d6760e5d2902a631b63c48a21368970b9878ae155fd815`；不是 R6 最终发布。未提交或清理根工作区。

范围限制：这是开发者控制的专项，不是内置 Copilot 独立制作。颜色和轮廓断言针对模型，不包括整个窗口、背景和编辑器覆盖层的逐像素一致；Runtime 此处验证实际宿主投影，尚未增加 Game 选项卡的截图对照。P37-04 不勾选，进度仍为 13/40。

## 2026-09-07：实际 Game 视口与中央面板边界

三姿态矩阵现在进一步通过实际顶栏“运行 → 暂停 → 停止”与文档选项卡切换操作，等待已发布模型载入，核对暂停时的真实工作区 Runtime 快照，并比较 Game、Scene 与包内 Player 的网格轮廓和颜色。不是将 headless 投影截图冒充 Game 选项卡。

首次截图发现 Game 内容被摘要网格的最小宽度撑开。补充边界断言后真实失败：中央区域宽 361.33px，Game 视口宽 510px，存在横向溢出。按既有 Studio UI skill 修复单列网格的最小宽度约束、直接子元素收缩、摘要/观察信息自动换列及标题换行；没有改变主题、按钮和游戏美术。

- 失败证据：`artifacts/r6-game-viewport-bounds-red.log`（会话 2681 exit 1）。早先 `r6-game-viewport-matrix.log` 的像素通过不足以证明界面边界正确；`r6-game-viewport-full.log` 在发现问题后主动中止，不记为通过。
- 修复后专项：`artifacts/r6-game-viewport-bounds-green.log`（会话 33332 exit 0），证据 `artifacts/p36-model-document-ui-clamuR/shape-matrix.json`。
- 960px 窗口 / 150% 缩放：三个姿态均 `inside: true`、`horizontalOverflow: false`；实际 Game 视口宽 303.33px，位于宽 361.33px 的中央区域内。检查前通过正常滚动将视口置于可见区，没有隐藏面板或修改截图来绕过越界。
- 实际 Game 暂停快照与原生脚本宿主投影一致；Game / Scene 模型颜色误差中位数均为 0，三姿态最大的 p95 分别为 7、11、14。Development / Release 六个包的 GPU 对照也通过。
- 已查看 `shape-matrix-oblique-game.png`，不再包含 Inspector 或底部面板。沿用既有 UI rubric，当前视口状态 8/10（紧凑字号可读性和完整页面截图覆盖各 1，其余 2）；本次不是全页面视觉重设计验收。
- Lint、Typecheck 和全量 `npm run check`：会话 60774 exit 0，日志 `artifacts/r6-game-bounds-lint.log`、`r6-game-bounds-type.log`、`r6-game-bounds-full.log`。包含 UI 合同、真实 Electron P15、原生测试、三个示例各 100 次确定性运行、干净安装/卸载/用户数据保留。

本次安装包直接重算 SHA256：`d3fa8c7da9d71a5f2ac9916a45b504b34830e813023d3e18de3dadb9488e1289`，不是 R6 最终发布。根工作区未提交或清理；本节记录在测试完成后添加。

上述新增证据补齐了前一节注明缺失的 Game 选项卡截图对照；仍不冒充内置 Copilot 独立生产或 A–F 独立观察。未关闭 P37-04，仍需整理静态网格与材质贴图的完整验收矩阵；R6 进度保持 13/40。

## 2026-09-07：共享贴图、渐变矩阵与 P37-04 结项

新增 `check:p37:texture-rendering`：四个材质共享非对称渐变图，三姿态分别经过真实 Scene、Game 与 Development / Release 包内 GPU；平面内部色阶变化检查会拒绝均匀颜色的负例。

首次真实载入失败为“重复的导入贴图绑定”，见 `r6-texture-matrix-first.log`、`r6-texture-matrix-diagnostic.log`。原因是 `buildImportedGeometry` 按材质重复输出相同 image hash / sampler 绑定。现按稳定绑定键去重，不同图片/采样器保持独立，源文档不改。单元红/绿记录及真实 UI 复测均保留。

最终贴图证据 `artifacts/p36-model-document-ui-OB4DBl/shape-matrix.json`：Game / Player 的最大 p95 误差按三姿态为 7、8、11；Game 平面内部色阶范围为 22、21、21，超过预设下限 12。纯色证据 `artifacts/p36-model-document-ui-ufJ6S3`，两组共十二个包的三端显示对照通过。已查看渐变模型 Game 截图，沿用既有 UI，没有视觉改版。

完整回归、资源发布/MCP、源码快照及 ZIP 哈希见 [P37-04 固定源码验收](P37-04-ACCEPTANCE.md)。本项现已通过，Checklist 与看板产品进度更新为 14/40，下一项为 P37-05。前述各节“13/40、尚未关闭”是对应增量时点的历史记录，不是当前结论；R6 整体验收仍未完成。

## 尚未覆盖

- P37-04 已通过声明的静态网格显示合同，但不承诺任意外部文件可导入或任意场景全窗口逐像素相同；三格式完整适配与往返仍由 P37-06–10 验收。
- 清单条目仍存在时，缺文件、传输未完成、缓存失效等所有路径的完整边界矩阵；本轮的引用诊断不替代加载边界的文件和哈希验证。
- 覆盖贴图与模型内嵌贴图合计 GPU 预算、上下文丢失恢复及 P37-05 其余边界场景。
- 外部格式完整闭环、内置 Copilot 独立制作、独立人类观察及 R6 最终验收。
