# P37-05 — 资源恢复与碰撞边界进展

当前状态：P37-05 已验收通过，Round 06 为 15/40；见 [集中验收](P37-05-ACCEPTANCE.md)。下文保留各批次当时的状态、失败和限制，不将历史进展描述当作当前计数。

## 本批新增验证

- 新门禁 `npm run check:p37:recovery` 汇总碰撞、引用诊断、事务恢复、预览 Worker、资源加载器与图片缓存检查。
- `scripts/check-p37-model-collision-boundary.ts` 通过真实 ChangeSet 创建隔离项目，使用原生脚本宿主验证七个阶段：初始碰撞、视觉网格放大、显式放大碰撞体、撤销碰撞修改、撤销模型发布与编辑、旧式 primitive 绑定、恢复资源绑定。
- 正负方向的内侧/外侧探针、恰好接触探针和仅处于视觉网格范围内的探针分别验证接触边界。视觉网格从 2 放大到 200 不改变手工碰撞体；显式修改碰撞体才改变接触结果。每次三 tick 验证 enter/stay/stay。
- 撤销后比较场景字节、模型源文件、资源清单和产物哈希；并重新运行原生宿主，不只检查文件字段。
- `scripts/check-p37-resource-preview.ts` 新增 ready 清单仍存在、实际 GLB 文件被移走或变空的情况。真实 Worker 必须拒绝，进程计数归零，缺失文件不改写清单；恢复原始文件后预览与原结果一致。

## 执行证据

- 恢复专项：会话 38149 exit 0；`artifacts/r6-p37-recovery-gate.log`。
- 七阶段碰撞完整报告：`artifacts/p37-collision-boundary-WKkRrb/report.json`。
- Lint、Typecheck、完整 `npm run check`：顺序会话 39878 exit 0；日志 `artifacts/r6-recovery-lint.log`、`artifacts/r6-recovery-type.log`、`artifacts/r6-recovery-full-check.log`。
- 全量检查包含格式、UI 合同、真实 Electron、原生 28 项测试、真实 GPU 帧、示例确定性运行和 ZIP 干净解压安装/卸载/用户数据保留。
- 本批回归包报告 archiveSha256 为 `6627d5faa0c96caf4716e774313d250bcb197c891877ee17de32e40ebcf25d07`。这是开发工作区回归包，不是干净源码 R6 最终候选，也没有发布新的 GitHub Release。

测试执行期间源码保持不变；本进展文档在检查结束后补充。

## 证据边界与后续

碰撞证据仅覆盖轴对齐盒形触发器；恰好接触不算穿透，按现有物理合同断言。每个阶段独立启动模拟，不冒称连续运行中的资源热更新、旋转/层级碰撞或刚体响应已通过。

物理文件缺失新增用例证明实际预览 Worker 可恢复，尚不等于真实界面和原生 Player 的完整缺失/损坏文件恢复矩阵通过。资源加载器预算与迟到结果检查包含可控传输/解码替身，不冒充实际 GPU 压力测试。组合贴图预算、GPU 上下文丢失恢复、外部修改刷新及完整跨端错误恢复仍需继续验证或修复。

夹具由外部开发者编写，不计为 P39 Studio 内置 Copilot 独立制作；A–F 独立观察和负责人验收也未由本批替代。P37-05 保持未勾选。

## 后续批次：真实 WebGL 上下文恢复

已修复 EngineViewport 没有监听上下文丢失/恢复的问题。丢失事件允许浏览器恢复，释放无效 GPU 缓存，清除命中区域并使用现有错误栏提示；恢复事件重新创建着色器、网格和贴图绑定，从保留的解码资源重新绘制。底层渲染器拒绝在已丢失的上下文上继续绘制，避免将无效帧当作成功。

真实 Electron 测试使用 `WEBGL_lose_context`，不是伪造 DOM 事件：

- 修复前会话 39084 exit 1，`artifacts/r6-context-red.log`：GPU 已丢失但没有显示诊断。
- 修复后初验会话 75704 exit 0，`artifacts/r6-context-green.log`。
- 最终专项、恢复专项和全量 `npm run check` 顺序会话 60819 exit 0：`artifacts/r6-context-final.log`、`artifacts/r6-context-recovery.log`、`artifacts/r6-context-full-check.log`。
- 最终真实界面证据目录 `artifacts/p36-model-document-ui-fihXG6`。连续两次恢复后的红/绿像素计数均为 6520/6539，与丢失前完全一致；源模型、场景、清单及 GLB 文件逐字节不变。门禁同时继续验证损坏产物重试、共享实例更新、独立实例保持和对象覆盖贴图释放。
- UI 沿用 maintain-studio-ui / Midnight Workshop 现有错误栏和控件，无主题或布局修改。专项运行于 960px、150% 缩放；已检查初验恢复截图。全量 UI 合同、真实 Electron 质量门禁及原生/安装回归均通过。
- 本批回归包 SHA256：`9302f6a4f2da8baaf1f65c14b050f9515af439fe9fd77ac45505a60ea6f69acf`；干净解压、便携卸载、用户数据保留通过。仍不是 R6 最终候选或公开发布。

范围说明：产品修改位于 Scene/Game 共用渲染路径，但真实上下文丢失恢复用例目前仅覆盖 Scene；不能据此声称运行中的 Game、模型编辑器独立恢复路径、原生设备丢失或系统级 GPU 崩溃均已验证。此前“GPU 上下文丢失恢复仍需继续验证或修复”的记录由本节局部推进，不代表整项关闭。P37-05 保持未完成，计数仍为 14/40。

## 后续批次：原生 Player 物理文件故障

扩展 `scripts/check-p37-native-glb.ts`：保留有效包清单，仅将包内 GLB 移走、清空或替换为非法容器内容。真实打包可执行程序的 `--verify` 与 `--smoke 3` 均必须失败并输出模型错误，不能因超时或信号中断而被算作正确拒绝，也不能退回立方体。

每种故障后恢复原始 GLB，不重新构建包：清单字节保持一致，验证重新通过且 validatedMeshCount 为 1；实际 wgpu 截图逐像素等于故障前。错误分支使用 finally 恢复隔离夹具文件，不操作用户项目。

- 初验会话 2580 exit 0；`artifacts/r6-native-physical-recovery.log`；证据 `artifacts/r6-native-glb-7Cya2F/physical-resource-recovery.json`。
- 最终 `npm run check:p37:native-glb` 与 `npm run check` 顺序会话 71555 exit 0；日志 `artifacts/r6-native-physical-final.log`、`artifacts/r6-native-physical-full-check.log`。
- 最终证据 `artifacts/r6-native-glb-P98atq/physical-resource-recovery.json` 包含六次实际拒绝的入口、退出码和错误输出；同目录保留三次恢复截图。文件不存在输出具体 mesh 路径；空文件与本次短非法容器输出 `MODEL_GLB_INVALID: container size budget`。
- 全量包含真实 Electron、原生 GPU、三个示例各 100 次确定性运行及干净 ZIP 安装/卸载/用户数据保留。本批回归包 SHA256 为 `56d1fabc65a4d5a4271e880d8159a0ad43984c1d23d37adec9230f8978158600`，不是最终 R6 发布候选。

范围：本故障矩阵使用 Development 游戏包及新进程重启恢复，不证明运行中自动热恢复或 Release 配置的同一故障矩阵；短非法容器不是覆盖所有合法长度的损坏 GLB。测试由外部开发者编写，不计独立 Copilot 制作。P37-05 的跨端矩阵和组合资源预算仍需推进，完成计数不变。

## 后续批次：原生错误定位与等长损坏

修复原生 `read_model` 丢失资源定位上下文的问题：统一添加 `MODEL_RESOURCE_READ_FAILED: mesh <projectPath>`，保留底层错误码与原因。文件不存在、读取失败、预算与格式解析失败均经过同一边界；没有更改模型格式、加载权限或 Game IR。

真实 Player 回归新增等长 GLB 文件头损坏：保留文件总字节数，仅破坏 magic，验证及窗口入口均拒绝，输出具体资源路径与 `MODEL_GLB_CONTAINER: not glTF magic`。恢复后重新验证及 GPU 画面比较通过。现在矩阵为四类故障、八次拒绝、四次原文件恢复。

- 修复前：会话 6968 exit 1；`artifacts/r6-native-resource-diagnostic-red.log`，错误缺少资源路径。
- 修复后：Rust 格式检查、原生 GLB 专项及完整 `npm run check` 顺序会话 88155 exit 0；`artifacts/r6-native-resource-diagnostic-green.log`、`artifacts/r6-native-resource-diagnostic-full.log`。
- 最终故障及恢复证据：`artifacts/r6-native-glb-aF2hXg/physical-resource-recovery.json`，同目录包含恢复截图。
- 全量 UI、脚本/旧游戏、GPU、干净解压、卸载及数据保留通过。回归包 SHA256：`9002a832fe6c47b0e8b2c56a0701482b3d3c3bde7a22d780ee32529192bf20ac`；不是 R6 最终发布候选。

本节补强文件头损坏与诊断定位，不声称任意损坏均已枚举、运行中热恢复或 Release 故障矩阵已通过。P37-05 仍未关闭，Round 06 仍为 14/40。

## 后续批次：模型和对象贴图的组合预算

新增 `viewport-resource-budget.ts`，在实际 WebGL 对象上传/绘制前统一估算已就绪 GLB 网格、内嵌贴图和可见 3D 对象贴图的资源占用，使用现有 384 MiB 预览预算。模型按修订键去重；对象贴图按路径和采样方式去重，legacy 与 GLB 采样会形成两个绑定。超限或非法数值给出带资源引用的稳定错误码；绘制前先清除旧帧，避免失败修订看起来仍有效。资源减少后重新计算，不保留过期预算占用。

- `check-p37-viewport-resource-budget.ts` 验证单项分别未超限但相加超限、恰好边界、共享去重、采样区分、隐藏/2D/未加载图片排除、非法数值和移除覆盖后恢复；已接入 `check:p37:recovery`。
- 真实 Electron 专项会话 53218 exit 0，`artifacts/r6-combined-budget-ui.log`；证据目录 `artifacts/p36-model-document-ui-2yxs4W`。
- 该专项使用受控尺寸元数据使对象贴图估算恰好为 384 MiB，再叠加实际已载入模型；不是故意在用户 GPU 上分配巨量纹理。断言实际错误栏包含 `image:viewport-override`、960px/150% 下无溢出、原帧清除、没有新增对象贴图上传；恢复元数据后像素计数与原覆盖画面一致。错误截图已查看，沿用现有 Studio 错误栏与控件，无主题修改。
- 恢复专项及完整 `npm run check` 顺序会话 90202 exit 0；`artifacts/r6-combined-budget-recovery.log`、`artifacts/r6-combined-budget-full.log`。类型检查先行通过，最终全量包含 UI 合同/真实 Electron、原生 GPU、旧示例及干净安装/卸载/数据保留。
- 回归包 SHA256：`1f6297dc807eb290d8f9b3ce75e795188e90b597c91b82de798acd2b448206a5`。非 R6 最终发布候选。

此预算是单视口 GLB 资源及对象贴图的保守预检，不是操作系统/GPU 总内存测量，也不覆盖旧 OBJ 路径、帧缓冲或所有窗口合计。受控元数据检查不冒充显存耗尽压力测试。当前仍缺实际 GLB 文件移走后真实视口错误/修复的直接用例；现有损坏文件 UI、Worker 文件缺失及原生 Player 文件缺失不能相互替代。补齐后按 P37-05 原始五类要求集中验收，避免用扩大的额外测试范围替代原合同。Round 06 完成计数仍为 14/40。
