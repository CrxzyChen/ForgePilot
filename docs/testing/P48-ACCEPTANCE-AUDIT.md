# P48 逐条验收审计（2026-09-15）

本审计以条目原文为准。P48 五项基线已通过；阶段整体仍为 validation，负责人产品验收未执行。
这不是整个 P48、R8、负责人产品验收或发布完成声明。

| 条目 | 当前判定 | 依据或下一步 |
| --- | --- | --- |
| P48-01 GLB 骨架、绑定姿态、权重、TRS 导入及源/映射保留 | 已通过 | 见下面的分解核对与当前回归 |
| P48-02 GPU 蒙皮、动画包围盒、静态兼容 | 已通过 | 见下方 GPU、实际绘制/裁剪、异常恢复与静态兼容核验 |
| P48-03 独立实例、循环、暂停、定位、速度 | 已通过 | 见下方双实例界面连续控制、工程重开及跨端脚本/画面证据 |
| P48-04 Studio/Player 固定时刻姿态与画面 | 已通过 | 见下方保存工程重开帧、解析姿态与材质/阴影跨端证据 |
| P48-05 MCP/脚本、取消、重导入、重开 | 已通过 | 见下方当前 MCP 重导入、取消/错误重试、持久化与脚本证据 |

## P48-01 分解核对

- 骨架及逆绑定：真实 GLB 字节导入，保留关节祖先/辅助节点及原始逆绑定矩阵；1.1 源明确绑定空间，旧版兼容；非法映射拒绝。
- 权重及几何：双组影响、归一化和语义顶点对应；连续双骨骼、混合权重、封闭体变体实际 GPU 变形有解析参考。
- TRS 片段：step/linear/slerp/cubic、导数时间单位、小数关键帧和语义目标展开，非法通道与格式显式拒绝。
- 原文件/映射/源保留：原 GLB、依赖图片、身份映射、源与描述文件作为可验证快照保存；哈希不符拒绝；独立重建和保存重开通过。
- 操作完整性：共享命令和真实 MCP 提案、原生审批应用、回滚和冲突保护；真实完整 Studio 文件入口检查、预览、确认导入、打开动画、绑定与撤销通过。

当前回归：

- `node scripts/check-p48-animation-glb.ts`：`artifacts/p48-import-transaction-IH30nK`、`artifacts/p48-snapshot-p72BW9`、`artifacts/p48-glb-gpu-JVhVtR`。
- `node scripts/check-p48-animation-workbench.ts --chain`：`artifacts/p48-import-full-pciSj2/app/artifacts/p36-model-document-ui-kaOVL6`。
- `node scripts/check-p48-animation-accessor.ts`：交错/稀疏/归一化/切片及 22 类非法输入通过。
- `node scripts/check-p48-animation-clips.ts`：插值、时钟、身份、重开及 10 类非法输入通过。
- 补充实际材质流程与画面见 P48-ANIMATION-GPU.md 最新记录；双骨骼资产来源见 tests/fixtures/animation/ANALYTIC-CHAIN.md。

导入支持边界仍以 animation.describe 为准：当前为 GLB 三角网格/蒙皮/TRS 与明确支持材质子集；不支持的通道拒绝，morph 属于后续 P51，压缩/LOD/规模性能属于 P52，不能因此宣称完整 R8 已交付。
身份删除迁移目前拒绝，不允许静默破坏已有引用。复杂通用角色及非骨骼对象仍需后续覆盖。

上一阶段的 P47 五项基线已通过但阶段整体验收状态保留 validation。当前仅增加 P48-01，计数为 6/30（20%）。

P48-02 增量：屏幕外到屏幕内动画及四向静态区域检查已通过（p48-viewport-animation-6ROUoS），修复无效矩形；近/远裁剪面投影仍待核对。

P48-02 近/远裁剪面增量已通过：p48-viewport-animation-RhLN11 与 check-p48-clipped-bounds.ts；修复完全裁剪对象仍可选及跨近面交点处理。


## P48-02 分解核对与通过记录

- GPU 蒙皮与动态包围盒：原生实际 GPU 检查 4161 顶点、多级 bounds 归约、8 项影响、0/30/60、镜像/非均匀缩放、奇异框架诊断和非法关节拒绝通过。执行 cargo test -p ai-game-player gpu_skin_positions_match_analytic_reference -- --ignored --nocapture，RTX 3060 Laptop GPU/Vulkan。
- Studio 实际 GPU 输出与状态/生命周期：p48-webgl-skinning-3cmZs7；封闭双骨骼解析参考、八项影响、状态恢复、释放通过。资源 loader 去重、刷新、迟到结果、取消、错误恢复和预算检查通过。
- 可见包围盒及裁剪：p48-viewport-animation-RhLN11；动态网格进入视口、像素覆盖、四向静态离屏、近/远裁剪和近面穿越通过；独立数学交点检查通过。
- 异常清帧/恢复：p48-viewport-animation-yzO4k2；loading/error、失效 clip/骨骼映射四类均拒绝并清除旧画面，恢复后同一 tick 可重新绘制。
- 静态兼容：p44-shadow-depth-p8GadE、p44-scene-YwG1mD；材质、透明裁切、阴影与模型发布回归通过。
- 原生实际绘制：p48-player-animation-f8N6Fo，0/30/60 及暂停一致；已保存的材质、描边、法线及阴影跨端证据见 GPU 记录。

当前计数 7/30（23%），下一项 P48-03。此条目验证正确性，不声称完成 P52 规模性能/LOD/压缩；当前逐帧 GPU 包围盒读回和资源开销仍保留为优化事项。整个阶段、负责人验收与发布未完成。

P48-03 增量：双实例六组控制、JSON 状态恢复及实际跨端帧通过（p48-viewport-animation-NJeUEC）；仍待完整界面组合操作和项目保存恢复。封闭体单帧质心 1.045px 失败保留在 GPU 记录，不计通过。


## P48-03 Studio 保存播放设置入口（2026-09-15）

场景动画绑定面板新增播放/暂停、循环开关、定位与有理速度输入；复用共享
scene.animation.control / scene.mesh.animation 命令和既有提案确认、审计、撤销。
操作修改选中实例的已保存播放基准（anchorTick），不是运行中实时遥控。

真实隔离 Studio 检查：暂停、定位 7.5、速度 1/2、关闭循环分别预览时不写入，
确认后场景状态正确，撤销后场景文本逐字节恢复；原有绑定、移除和撤销继续通过。
证据：artifacts/p48-import-full-uwjk0k/app/artifacts/p36-model-document-ui-Op072b，
含 animation-playback-controls.json 和 animation-scene-binding.png。
首次样式检查发现定位/速度按钮使用原生边框（p48-import-full-4hLrsC），已改为
现有操作组样式；复测按钮样式、面板无横向溢出通过，并实际查看 150% 截图。
TypeScript 和定向 lint 通过。

播放恢复按钮、完整多实例界面组合及项目重开仍待进一步验收，不据此勾选
P48-03。R8 仍为 7/30（23%），Goal 继续；未发布、未重启用户客户端。


## P48-03 综合核验通过（2026-09-15）

真实 Studio 双实例绑定生成不同 instanceId；对第二实例连续暂停、定位 17.5、
速度 3/2、恢复播放，每一步首实例状态保持不变，预览不写入。关闭工程工作区、
重新打开并重载界面后，场景文本逐字节一致；切换两个对象，位置及速度输入正确。
证据：artifacts/p48-import-full-7jhboV/app/artifacts/p36-model-document-ui-3w40il/
animation-instances-reopened.json。单操作循环开关及确认/撤销也在同次运行通过。
当前共享命令、真实 MCP 原生审批、运行时脚本、46 tick 与 31+15 tick 存档恢复、
原生 Player 回归：artifacts/p48-animation-authoring-YjvXiy。
结合 p48-viewport-animation-NJeUEC 六组双实例实际画面及 JSON 恢复、
p48-native-instance-Z54S2S 的 51 例控制检查，P48-03 按条目范围通过。

R8 更新为 8/30（27%）；下一项 P48-04 跨端固定时刻姿态和画面综合验收。
工程重开检查只证明保存状态与界面恢复，不替代重开后的跨端逐帧画面审计。
先前封闭体 1.045px 质心失败仍待 P48-04 解释。阶段整体、负责人验收、发布未完成。

另发现：通过命令给已打开场景新增对象，项目索引更新但场景树仍保留旧内容
（失败证据 p48-import-full-NGhTAC）。本次在打开场景前准备双对象，再通过真实
界面绑定/控制；未声称修复外部编辑刷新，后续需修正该共享场景同步问题。


## P48-04 封闭体光栅覆盖复核（2026-09-15）

原失败 p48-viewport-animation-5hNTay 的 tick 60 二值轮廓质心仍为 1.044876px；
该统计把所有超过色差阈值的边缘像素等量计数，受两端抗锯齿覆盖差异影响。
新增相对纯色背景的 RGB 距离加权质心（每实例独立），保留二值质心诊断，
继续要求双向轮廓 1px 对应、内部 RGB 平均差 <4、背景每通道差 <=1。
加权标准限于本测试的纯色背景/隔离对象场景，不能泛化到任意游戏截图。
check-p48-contrast-centroid.ts 验证解析中心、部分边缘强度变化、故意平移 2px
必须超过 1px 门槛、空图拒绝；未通过提高原门槛使失败消失。

当前真实复测：artifacts/p48-viewport-animation-ft0xTc/native-parity.json。
封闭双骨骼网格 0/30/60 与六组双实例控制画面通过，加权质心最大 0.105918px，
轮廓超出 1px 的像素为 0，内部平均通道差最大 0.090121。两端 tick 60 实图已查看。
此证据解释旧质心失败，不声称光栅输出逐像素相同；旧失败保留用于追溯。
TypeScript、定向 lint、解析与反例检查通过。渲染产品代码未改动。
P48-04 的完整工程重开后跨端帧对照尚待补齐；R8 保持 8/30（27%）。


## P48-04 综合核验通过（2026-09-15）

真实 Studio 双对象测试工程 p48-import-full-5VqlzB 完成动画导入、分别绑定、
连续控制及工程关闭/重开；对象位置通过共享变换命令持久化为 -1 与 1.3。
新增 --saved-scene 检查重新打开该工程，用生产 projectSceneToRenderSnapshot
读取保存的对象身份、变换和动画绑定。观察相机固定；未重新制造播放实例状态。
ProjectManager 关闭重开场景文本逐字节一致；GPU 释放重建同 tick PNG 一致。

跨端证据：artifacts/p48-viewport-animation-G7CTyp，包含 reopened-scene.json、
snapshot-instances-0/30/60.json、两端 PNG 和 native-parity.json。
保存实例的 0/30/60 三组画面：加权质心最大 0.133726px，双向轮廓均在 1px 内，
内部 RGB 平均差 0；两端 tick 60 实际图已查看。TypeScript、定向 lint 通过。

结合前述解析 GPU 顶点/姿态、平面和封闭网格多实例固定时刻帧、持久化描边
p48-viewport-animation-pBJBNC、真实法线贴图 WLrki3、阴影 p48-shadow-native-yQaCbW，
P48-04 按条目范围通过。此为现有支持子集及通用解析资产验证，不代表 P51 morph、
复杂角色、P52 性能或所有材质/硬件已验收。光栅边缘允许明确公差，不声称逐像素相同。
R8 更新为 9/30（30%）；下一项 P48-05。阶段整体、负责人验收及发布仍未完成。


## P48-05 综合核验通过（2026-09-15）

- 真实 MCP 能力发现、tools/list 与 animation.describe schema 一致：
  artifacts/p48-animation-discovery-6EOWuK。创建/重导入通过 change.propose 的共享
  语义操作公开，不能把它们描述成不存在的独立直接写入 MCP 工具。
- 同一真实 Electron 对话框连续执行活动 worker 取消、无写入、重试、缺法线错误、
  修正选项、预览、人工确认、导入和撤销：artifacts/p48-import-dialog-h4JAMv。
- 当前真实 MCP 事务回归：artifacts/p48-import-transaction-7B4tY7。
  重导入预览不写入，旧材质/图片版本冲突拒绝，恢复基线后原生审批应用；保留
  已有绑定、模型本地编辑、外部材质与贴图，资源重新加载 ready，绑定 sample(30)
  和 assertCurrent 通过；回滚恢复描述哈希及模型/清单。错误后可继续正常查询。
- 保存与重建：artifacts/p48-snapshot-cKVlQW；当前 GLB 字节管线和实例恢复通过，
  GPU 数据包 artifacts/p48-glb-gpu-VlyFxL。真实 Studio 工程重开及跨端帧见
  p48-import-full-5VqlzB / p48-viewport-animation-G7CTyp；脚本运行与存档分段恢复
  见 p48-animation-authoring-YjvXiy。

P48-05 按条目范围通过；R8 10/30（33%）。P48 阶段进入 validation，P49 active，
下一项 P49-01 状态机、参数、过渡和交叉淡入淡出。此结论不代替负责人产品验收
或完整 R8 交付；尚无发布。已知外部修改场景树刷新缺口继续保留待修复。
