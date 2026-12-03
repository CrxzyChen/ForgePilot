# P51 条目验收审计

P51-05 未蒙皮协议/采样基础（2026-09-19）：新增动画源 1.3 meshes 节点绑定（稳定绑定/节点/模型部件/顶点 ID 与可逆 bindMatrix），无需伪造骨架或权重。坐标顺序为模型空间变形后乘 sampledNodeWorld × bindMatrix；默认 bindMatrix 把模型空间转换为节点局部空间。共享/原生 14 组父级位移、子级缩放、循环与表情组合符合解析位置，11 类非法源拒绝，JSON 重建一致；证据 artifacts/p51-unskinned-source-mVM8Wi，原生测试 0.01 秒。模型依赖扩展 nodeMeshes 并检查完整顶点集合、模型修订/资源身份；真实 MCP 创建、query/dependencies/describe 和逆事务通过 artifacts/p51-unskinned-dependencies-uQGODG。旧附加层变形 61 tick 运行/恢复回归 artifacts/p51-morph-runtime-XzmqnL，原生 0.65 秒；TypeScript/定向 Lint 通过。当前仅源协议、依赖、采样基础，未蒙皮 GLB 导入、场景绑定、脚本与两端实际绘制尚未接入；不宣称可用播放能力完成。R8 24/30，未发布。

P51-05 重定向目标迁移（2026-09-19）：animation.morph.migrate_preview/migrate 扩展到源/接收表情目标映射，按显式 targetMap 更新配置中的目标 ID、实例覆盖及双方 morph/profile 修订。引用扫描纳入配置与使用配置的场景；旧覆盖、失效配置修订、重复接收目标、迁移后空配置及同身份另一份资源共用配置均拒绝。真实 MCP 验证源与接收两种迁移、两配置/两实例、四时刻采样不变、负权重迁移、预览不写盘与所有受影响文件的精确逆事务；证据 artifacts/p51-morph-retarget-migration-a57hwd。普通迁移回归 artifacts/p51-morph-migration-2uN6mA，TypeScript/定向 Lint 通过。空配置需显式解除引用后移除；动态脚本引用与导入所有权不自动迁移。未蒙皮变形、完整表情资产与 P52 尚待完成，R8 24/30，未执行负责人验收或发布。

P51-05 表情重定向 Workbench 闭环（2026-09-19）：真实 Workbench 从动画文档编辑表情倍率/偏移，验证预览取消不写盘、保存后场景刷新配置版本并保留播放状态/实例覆盖、定位到 60 tick 后实际绘制、关闭项目重开、配置精确撤销及重新刷新绑定。技术三角形轮廓变化 3,788 像素（排除选框/网格），重开后的几何轮廓精确一致；截图已检查。证据 artifacts/p51-morph-workbench-vaoqiU/app/artifacts/p36-model-document-ui-m4ew3H，隔离构建 4.51 秒、交互 14.41 秒，TypeScript/定向 Lint 通过。测试遵循保存后“继续编辑”操作，未修改此交互。当前仍为无灯光技术夹具，不代表正式表情质量验收；未蒙皮变形、完整表情资产、自动映射目标迁移及 P52 仍待完成。R8 24/30，未执行负责人验收、安装或发布。

P51-05 Studio 表情映射编辑（2026-09-19）：Workbench 动画文档新增“表情重定向”，可选择源动画及双方变形资源，必要时显式指定蒙皮，创建/读取配置并新增、移除目标对应关系，编辑倍率和偏移。同一源可驱动多个接收目标；共享规则拒绝重复接收目标、空映射与无效标量，预览及保存固定双方动画/模型/变形资源版本。现有 ChangeSet 确认和持久化历史接通创建、编辑、取消、保存重开、逐字节撤销/重做；100%/150% 隔离 Electron 验证通过 artifacts/p51-morph-editor-DeTsMJ（4.10/3.02 秒），几何/字体和截图已检查，TypeScript/定向 Lint 通过。完整 Workbench 的编辑→场景刷新→播放→项目重开组合、未蒙皮变形及完整表情资产仍待完成，不以组件测试替代完整验收。R8 24/30，未执行负责人验收或发布。

P51-05 Studio 表情重定向绑定（2026-09-19）：场景 Inspector 开放目标变形文件、源表情文件和表情映射配置选择，沿用骨骼动作源时钟，通过现有预览/审批事务绑定、刷新或解除。源蒙皮依据资源/部件及源骨架匹配，歧义时仅接受已有绑定的明确选择，不自动猜测。100%/150% 隔离 Electron 验证错误源拒绝后恢复、缺少配置禁用、预览/取消不写盘、待审字段锁定、配置保存、播放及实例覆盖保留、精确撤销、解除后新建绑定与组件重开；证据 artifacts/p51-morph-editor-fLEP2d，两组 3.29/2.31 秒。截图已检查（同一布局 artifacts/p51-morph-editor-aLZ1DF），控件几何/字体通过；普通变形创建/编辑/迁移回归 artifacts/p51-morph-editor-r2QwfN，TypeScript/定向 Lint 通过。映射配置可视化编辑、歧义源蒙皮的新绑定选择、完整 Workbench 组合、未蒙皮变形及正式表情资产仍待完成。R8 24/30，未执行负责人验收、打包或发布。

P51-05 重定向引用路径迁移（2026-09-19）：修复按资源身份引用的表情配置阻止合法路径迁移的问题。最终事务内容中必须保留逐字节一致的资源，且所有旧路径引用均已更新；仅复制身份但改动表达式内容不能作为迁移凭证。真实 MCP 分别迁移源表情和接收表情，覆盖两实例绑定更新、预览不写盘、删除旧文件、四时刻采样不变、配置文件原文不变及精确逆事务，证据 artifacts/p51-morph-retarget-relocation-1WTi7a。直接删除和内容不一致的替代资源仍拒绝；普通资源迁移/引用保护回归 artifacts/p51-morph-references-66gkYN，TypeScript/定向 Lint 通过。此次仅支持显式路径迁移，不宣称自动迁移映射目标、导入所有权或 Studio 操作入口已完成；P51-05 仍未勾选，R8 24/30，未发布。

P51-05 表情重定向运行闭环（2026-09-19）：scene.mesh.morph 开放 1.1 绑定，经真实 MCP 预览不写盘、应用、精确逆事务及重新绑定。共享/原生捕获目标资源与源表情配置，覆盖八项依赖；同一接收资源可同时用于普通变形及多套映射，扫描顺序无关。修复 JSON 恢复字段顺序导致的资源冲突误报。61 tick 双实例脚本权重控制、负权重覆盖/取消、tick 30 JSON 恢复，以及原生 observe/批量/逐 tick 一致通过；九项驱动字段篡改和四类驱动文件失效拒绝。证据 artifacts/p51-morph-retarget-runtime-QZp3Ze，共享/原生资源一致（0.03 秒），原生运行恢复（0.85 秒）；旧附加层变形运行回归 artifacts/p51-morph-runtime-OL8bhO，原生 0.66 秒。TypeScript/定向 Lint 通过。Studio 重定向编辑/绑定入口、携带映射引用的迁移、未蒙皮变形及完整表情资产仍待完成；P51-05 不勾选，R8 24/30，未执行负责人验收或发布。

P51-05 表情重定向两端绘制（2026-09-19）：资源预览和 Studio WebGL/原生 Player 绘制路径接入 1.1 表情绑定，验证与骨骼重定向的源修订一致，源权重映射后应用实例覆盖，再以目标部件坐标变形和蒙皮。原生资源/五时刻采样及实际绘制通过（artifacts/p51-morph-retarget-resource-QIrNzt/native-result.json，增量编译 12.05 秒、测试 1.67 秒）；WebGL 15,012 变化通道，解析权重覆盖、定位和重建精确一致，失效驱动拒绝。两端平均通道误差最高 0.02991，证据 artifacts/p51-morph-retarget-viewport-Ke31A7，截图已查看。既有附加层变形 WebGL/原生回归通过（artifacts/p51-morph-machine-viewport-ceEhtA、NgpSJ2），TypeScript/Lint 通过。仍为技术三角形；场景写入 schema、MCP 绑定事务、脚本捕获/恢复与 Studio 操作入口尚未接通，不宣称完整播放流程已完成。R8 24/30，未发布。

P51-05 表情重定向绑定资源（2026-09-19）：新增独立 1.1 绑定校验及资源读取器，目标保留自身变形/模型，retarget 记录源动画/蒙皮/模型/变形与映射配置修订，并要求与骨骼重定向共享源动画和目标动画版本。记录八项依赖（含资源清单）；七个显式固定版本文件逐项失效拒绝，源身份不一致/额外字段/路径逃逸拒绝，五个时刻使用源动作时钟，实例覆盖在映射后应用，JSON 重建一致。骨骼和表情配置由实际 MCP 创建，证据 artifacts/p51-morph-retarget-resource-QIrNzt，TypeScript/定向 Lint 通过。当前仍为独立资源准入/采样模块，尚未开放场景保存 schema，脚本捕获和两端绘制未接入；R8 24/30，未发布。

P51-05 表情重定向资源/MCP 增量（2026-09-19）：新增严格 1.0 配置校验，以及 animation.morph.retarget.preview/sample/write；保存路径 animations/morph-retarget/*.morph-retarget.json。源/目标动画、模型、变形资源和配置均锁定版本；使用源动画时间轴采样，再按显式映射输出目标权重。实际 MCP 在不同动画身份资源间验证创建、编辑、四个时刻采样、源版本失效拒绝、映射目标删除保护及精确逆事务，证据 artifacts/p51-morph-retarget-command-t9Nbs4；既有资源迁移回归 artifacts/p51-morph-references-9OyX2F 通过，TypeScript/定向 Lint 通过。配置引用进入移除检查；携带配置引用的资源路径搬迁仍采用保守拒绝，需继续完善组合迁移。场景绑定、脚本捕获、Studio 编辑及原生/Studio 实际表情重定向播放尚未接入；R8 24/30，未发布。

P51-05 表情重定向核心（2026-09-19）：新增共享/原生语义权重映射核心，显式 sourceTargetId→targetTargetId，可一对多驱动并使用 scale/bias；接收网格继续使用自身变形数据，未映射目标保留默认值。保留负值和超 1 权重，不隐式夹紧或按片段 ID 猜映射；重复接收目标、未知引用、非有限及超预算输出拒绝。67 组解析样本、7 类无效配置、序列化/顺序无关性和输入不变性检查通过，原生一致性证据 artifacts/p51-morph-retarget-UAqJRb；编译 29.14 秒，测试小于 0.01 秒，TypeScript/定向 Lint 通过。当前仅纯计算核心：版本化资源/绑定、源表情捕获、MCP/Studio 编辑、脚本及两端实际播放尚未接入，不计为重定向变形完成。R8 24/30，未发布。

P51-05 绑定场景重导入组合（2026-09-19）：实际 MCP 在同一 ChangeSet 中先 scene.mesh.morph 解除绑定，再 animation.import.reimport 移除上游已删除的变形资源。预览保持场景/资源原文，应用后保留骨骼播放绑定，更新的动画资源能经生产资源预览解析为非变形蒙皮；映射删除、后续重导入以及场景/资源/模型/描述符/清单精确逆事务通过。证据 artifacts/p51-morph-import-removal-BM2zKb，TypeScript/定向 Lint 通过。此次不宣称重导入后实际绘制或 Studio 导入面板组合验收；重定向变形、未蒙皮几何、完整表情资产及 P52 仍待完成。R8 24/30，未发布。

P51-05 重导入移除增量（2026-09-19）：上游删除变形数据时，允许移除未被引用且本地表达式未修改的导入资源，并更新导入映射/所有权文件；本地表达式修改或活动引用仍拒绝。移除变形不再将已采用 1.2 的动画文档隐式降为 1.1，后续再次重导入也保持兼容版本。真实 GLB/MCP 验证预览不写盘、两类冲突拒绝、资源及映射删除、后续重导入与精确逆事务通过，证据 artifacts/p51-morph-import-removal-8hwFkg；既有三方合并、冲突保留、失效拒绝及重建回归通过 artifacts/p51-morph-reimport-QVWZlV。TypeScript/定向 Lint 通过。仍待绑定场景与重导入移除的组合验收、重定向变形、未蒙皮几何及完整表情资产；不支持非变形身份的隐式删除或动态脚本引用迁移。R8 24/30，未执行负责人验收与发布。

P51-05 Workbench 迁移闭环（2026-09-19）：真实 Workbench 完成目标新增、保存、场景版本刷新、目标移除与映射预览/取消、确认迁移、自动场景绑定更新、项目关闭重开及多文件精确撤销/重做。技术三角形场景重开后资源就绪且无加载错误，截图已查看；两种缩放的实时几何/字体检查通过。证据 artifacts/p51-morph-workbench-QkdDeu/app/artifacts/p36-model-document-ui-5M5q3v，隔离构建 5.87 秒、交互 23.07 秒，TypeScript/定向 Lint 通过。截图仍为无完整灯光的技术资产，不作完整表情质量验收；隐藏窗口不同缩放截图仍可能复用绘制缓存，两种缩放的独立组件视觉证据见 artifacts/p51-morph-editor-N3F94C。导入所有权迁移、重定向变形、未蒙皮几何和完整表情资产待完成；R8 24/30，未执行负责人验收与发布。

P51-05 迁移编辑器增量（2026-09-19）：变形编辑器新增目标移除及实例覆盖迁移选择，显式丢弃或迁移到保留目标，并移除所选目标的关键帧；至少保留一个目标。未保存目标可在草稿内移除，已保存目标通过迁移预览和审批事务处理。历史面板支持以变形资源为入口整体撤销多文件迁移。隔离 Electron 100%/150% 检查覆盖显式选择、预览/取消不写盘、负权重迁移、绑定版本刷新、重开、末目标保护与精确逆事务；既有资源创建/编辑和场景绑定回归通过。证据 artifacts/p51-morph-editor-N3F94C，两组 9.55/8.25 秒，展开区域截图已查看，TypeScript/Lint 通过。完整 Workbench 迁移组合、导入所有权、重定向变形、未蒙皮几何和完整表情资产仍待验收；R8 24/30，负责人验收与发布未执行。

P51-05 目标迁移增量（2026-09-19）：新增 animation.morph.migrate_preview 与受 ChangeSet 管理的 animation.morph.migrate。调用方提交已校验替代资源，并为每个移除目标显式指定保留目标或 null；自动更新 Scene/Prefab 绑定版本和覆盖键，保留正负权重，拒绝映射遗漏、未知目标、覆盖碰撞、失效绑定和引用扫描变化。共享预览与实际 MCP 一致，应用及逐字节逆事务通过；0/15/30/60 tick 迁移前后顶点一致。证据 artifacts/p51-morph-migration-MdKrHE，测试约 7 秒，TypeScript/定向 Lint 通过。此为共享命令/MCP 能力，迁移 UI、导入所有权、动态脚本引用、重定向变形、未蒙皮几何和完整表情资产仍未验收；R8 保持 24/30，负责人验收与发布未执行。

P51-05 引用保护增量（2026-09-19）：事务提交及历史撤销/重做统一检查变形资源删除和目标移除；目标 ID 按资源路径归属，保留绑定须更新资源哈希并迁移已移除目标的权重。扫描不完整、未知引用及非规范 Windows 路径拒绝。实际 MCP 验证显式三步迁移（创建替代资源、更新场景绑定、删除旧资源）的预览不写盘、应用及精确逆事务；提案后新增引用由 ChangeSet 基线拒绝，直接历史逆事务新增引用由提交保护拒绝。证据 artifacts/p51-morph-references-o8edPb，定向检查约 10 秒，TypeScript/Lint 通过。自动目标迁移规划、导入所有权迁移、迁移 UI、重定向变形、未蒙皮几何和完整表情资产仍未验收；R8 保持 24/30，负责人验收与发布未执行。

扫描范围为 Scene、Prefab、Animation、Model JSON 的精确资源路径值，导入历史快照不参与活动引用扫描；脚本动态计算的路径不作静态保证。target-removal 的最终候选验证允许原子更新绑定哈希和覆盖键；现有 MCP 验证覆盖资源路径迁移，尚未提供自动目标迁移操作。此次不以事务测试替代迁移 UI 或导入重导入验收。

P51-05 部件变换闭环（2026-09-19）：场景资源预览保留精确部件/阵列实例的语义映射，从已校验模型源派生各自矩阵，Studio 和原生 Player 均传入变形核心。原创三角形夹具加入父级旋转/非均匀缩放、子级旋转、参数表达式、阵列副本以及位置/法线/切线偏移，通过 MCP 绑定、精确回滚、两端实际绘制、定位/覆盖/重建及失效资源拒绝。证据 artifacts/p51-morph-viewport-MFL3sb：5,885 变化像素，两端平均通道误差最高 0.03511，截图已查看；原生绘制 4.60 秒。既有附加层绘制回归 3.04 秒，TypeScript/定向 Lint 通过。重定向变形、未蒙皮几何、引用迁移和完整表情资产仍待完成，R8 保持 24/30，未发布。

原始部件和阵列实例的烘焙位置不同，因此资源预览不能仅按 sourcePartId 查变换；现保留导出语义映射中的 partId，按每个绘制部件传递 morphPartTransform。原生从同一版本锁定模型推导父子层级、参数运算及阵列步进，按原生 GLB vertex_mapping.part_id 查表。缺失实例映射拒绝，矩阵仍是派生状态。part-frames.json 保存本轮模型和共享预期矩阵。参数仅在隔离夹具构造中写入，派生 GLB 使用生产导出器；实际绑定操作走 MCP 原生事务。仅位置版本证据 artifacts/p51-morph-viewport-UsF2eI（4,955 变化像素）也保留。

首轮 Rust 过滤词 renders_morph 同时选中了需要另一个环境变量的分层绘制检查，缺少该夹具变量导致测试启动失败；直接片段检查已通过。之后使用完整测试名 --exact，变换夹具及既有附加层夹具均通过，不放宽门限。原生最初编译 23.74 秒，后续目标测试无需重新编译。新 helper 的规模化性能及更广泛异常模型清单尚未作为 P52 验收。

P51-05 部件坐标增量（2026-09-19）：确认局部 morph 偏移不能直接加到已烘焙部件变换的顶点。共享/原生变形核心新增可选派生仿射矩阵：位置偏移只使用线性部分；法线/描边先恢复局部单位方向，再叠加局部偏移并用逆转置变回；切线同步恢复/变换并正交化。旋转、非均匀缩放、剪切、平移不污染偏移、接缝、负/超 1 权重与不变蒙皮数据共 65 样本通过，证据 artifacts/p51-morph-part-transform-3AO9fR。原有 WebGL/原生 GPU 65 样本回归通过 artifacts/p51-morph-gpu-rtYgFY（原生 0.62 秒）。当前仅计算核心，场景部件/阵列实例矩阵捕获与两端实际绘制接入尚未完成，不宣称一般部件变换已修复。R8 保持 24/30，未发布。

解析矩阵线性部分为 [[0,-3,0],[2,1,0],[0,0,0.5]]，平移 [7,8,9]。局部 [1,0,0] 偏移应变为 [0,2,0]；同一夹具省略矩阵会在 X 方向错移。法线正确结果为 normalize([-w/3,0,2])，区别于把逆转置后的偏移直接加到已归一化世界法线。方向在各自接缝角点恢复，原始缓冲及影响权重字节保持不变。非法仿射和奇异矩阵拒绝；原生条件数拒绝与共享相对行列式阈值对齐。编译最终增量 17.54 秒，原生核心测试报告 0.00 秒。实际资源入口仍调用默认局部计算，因此下一步必须接入派生矩阵，不把核心结果替代场景验收。

P51-05 Workbench 创建闭环（2026-09-19）：真实窗口通过从零创建变形资源/目标、添加顶点偏移、原生事务保存、工作区文件发现、撤销删除/重做精确恢复、场景绑定及关闭项目重开。创建资源权重 1、顶点 X 偏移 2，场景实际绘制已观察；仍为无完整灯光的技术三角形。证据 artifacts/p51-morph-workbench-gr72Dd/app/artifacts/p36-model-document-ui-BTjDrM；构建 4.45 秒，交互 19.56 秒。两种缩放实时几何/字体检查与 TypeScript/定向 Lint 通过。重定向变形、未蒙皮几何、引用迁移及完整表情资产尚待完成，R8 保持 24/30，负责人验收与发布未执行。

本次增加实际 Workbench 的创建事务覆盖，而非用独立组件代替：确认之前文件不存在，撤销创建后不存在，重做文件原文一致；场景下拉选项必须出现新路径才继续。切换新资源的覆盖权重为空，保存绑定哈希等于新文件哈希。再关闭项目/打开/重新载入窗口，读取新资源名称与原文、场景原文并等待无绘制错误。完整截图已查看；此前隐藏窗口截图可能复用缓存的限制仍保留，不把缩放截图当作双份独立视觉验收。

P51-05 创建编辑增量（2026-09-19）：Studio 可在现有蒙皮源下新建变形资源和目标，按稳定顶点 ID 添加/移除位置偏移，并创建目标动画关键帧；限制重复顶点、目标/轨道/关键帧预算。同名文件创建由共享预览拒绝，草稿、预览和取消均不写盘。持久化历史支持“资源不存在”状态：撤销创建删除文件、重做精确恢复。独立 Electron 在 100%/150% 下通过创建、保存重开、目标回滚、资源删除/恢复及既有场景刷新回归，证据 artifacts/p51-morph-editor-Pr9Ptw（两组 7.25/6.14 秒）；截图、TypeScript 和定向 Lint 已检查。新建操作的完整 Workbench 组合、重定向变形、未蒙皮几何、引用迁移及完整表情资产仍待验收。R8 维持 24/30，未执行负责人验收与发布。

顶点候选来自已通过模型依赖校验的蒙皮顶点清单；输入采用语义 ID，建议列表最多显示 100 项。新资源先用 expectedMorphHash=null 校验路径、不存在基线及模型版本，再建立内存草稿，最终提案仍重新预览。空目标允许零偏移；没有从其他目标自动复制动作。AnimationHistory 的空文件哈希匹配真正的删除后状态，依据已应用事务的 afterHash 清理编辑草稿，避免撤销成功却尝试读取已删除文件。旧资源的撤销/重做回归仍通过。组件测试第一次创建调用未等待 React 挂载，补上可操作条件后通过；控件可访问性检查补齐建议选项文本和实例唯一 datalist ID。

P51-05 Workbench 增量（2026-09-19）：场景 Inspector 新增变形资源绑定/刷新版本/解除绑定，刷新保留实例权重覆盖及播放状态，仍走预览、审批、审计和回滚。独立组件两种缩放下的编辑、刷新、取消、精确撤销及解除/恢复通过（artifacts/p51-morph-editor-A3s2wR）。完整 Workbench 验证资源编辑、场景刷新、关闭项目重开及绘制无加载错误，证据 artifacts/p51-morph-workbench-KyJSF1；隔离构建 4.56 秒、交互 8.10 秒。截图检查发现并修复文件通知刷新遗漏 morph 绑定、导致视口持续加载的问题；定向加载器回归、TypeScript/Lint 通过。目标/资源创建 UI、重定向变形、未蒙皮几何及完整表情资产仍未完成；R8 保持 24/30，负责人验收与发布未执行。

完整窗口证据位于 artifacts/p51-morph-workbench-KyJSF1/app/artifacts/p36-model-document-ui-leCkfn。100%/150% 几何测量分别为 269/212px，无横向溢出，新增绑定段落和控件均为 10px；截图已检查。隐藏窗口的两张截图显示同一缓存画面，不能单凭截图声称两种缩放均获得独立视觉验收；对应缩放已运行实时几何/字体断言。当前三角形场景没有完整灯光/表情资产，不作为高质量视觉验收。

首次 Workbench 夹具漏声明 3d/perspective-camera/primitive-mesh 能力，补齐后 Inspector 显示。随后资源 ready 计数虽通过，截图仍提示加载，证明原断言不足：animation-resource-loader.refresh 解构时遗漏 morph，导致查找键与绘制目标不一致。现已保留 morph、计入资源内存预算，加载器回归覆盖失败后刷新仍保留版本及权重；完整窗口改为同时等待 ready 和加载/绘制错误消失。旧 JszxWa（目录实际名 JSzxWa）结果不作为绘制成功证据。

P51-05 编辑组件增量（2026-09-19）：已有变形资源可编辑默认权重、顶点偏移及关键帧插值，采用共享预览与原生事务，接入持久化撤销/重做。独立 Electron 组件在 100%/150% 缩放下验证预览/取消不写入、待审批锁定、默认权重/顶点偏移/三次插值保存、重开及精确撤销/重做；证据 artifacts/p51-morph-editor-wD0Of6。测试复用 Node 进程，仍逐请求建立真实命令注册表与事务服务，两组用时 2.66/1.77 秒，全程约 5 秒；TypeScript/定向 Lint 通过。尚未验收完整 Workbench 的变形编辑及场景绑定版本刷新，目标/资源创建、重定向变形、未蒙皮几何和完整表情资产仍待完成。R8 保持 24/30，负责人验收与发布未执行。

首次执行在事务尚未完成时读取撤销文件，测试等待条件改为历史组件实际进入可重做状态；未放松文件原文比较。原进程逐调用加载造成两组约 88 秒，复用进程后仍逐请求新建服务并读取磁盘，保留重开覆盖。旧接口单请求模式保留。100%/150% 截图已检查，当前是 360px 独立组件夹具，不作为完整 Workbench 或模型画面验收。

P51-05 分层闭环增量（2026-09-19）：1.2 绑定已接入变形资源、脚本和两端绘制。覆盖/附加层分别通过 MCP 从未绑定状态预览、应用、精确回滚，61 tick 双实例、参数更新、覆盖取消及 tick 30 JSON 恢复；原生 observe/批量/逐 tick 一致。运行证据 artifacts/p51-morph-runtime-EjWabM、artifacts/p51-morph-runtime-mi6YT0。实际画面证据 artifacts/p51-morph-machine-viewport-t7Cb2W、artifacts/p51-morph-machine-viewport-NgpSJ2：解析覆盖/重建精确一致，失效层时刻拒绝，两端附加层平均通道误差 0.03685，截图已查看。原生绘制约 3.2 秒，TypeScript/定向 Lint 通过。仍待重定向变形、未蒙皮几何、编辑器和完整表情资产；R8 24/30，未发布。

慢速基础片段在 tick 60 权重 0.5，快速覆盖层样本为 1，层权重 0.25：
覆盖结果 0.625；默认参考权重 0.2 的附加结果为 0.7。实际绘制按这些解析
权重覆盖得到相同像素。测试文件沿用 machine-viewport 命名，但本次夹具
snapshot 的 schemaVersion 为 1.2.0，原生读取真实 layerStack 资源。

P51-05 分层采样增量（2026-09-19）：变形标量通道复用已有混合树/分层代数，共享和原生 216 组合一致，覆盖独立时钟、无序阈值、覆盖/附加、默认值/参考片段、无遮罩/空遮罩/节点遮罩、JSON 恢复与无效权重拒绝。显式骨骼/节点遮罩不影响变形；无遮罩层包含变形通道。证据 artifacts/p51-morph-layers-Nt2zMH（原生测试 0.03 秒，编译 25.45 秒）。既有骨骼分层采样、MCP 应用回滚和实例时钟回归通过：artifacts/p49-layer-stack-mcp-zsajlU、artifacts/p49-layer-instance-XrG7Rx。当前仅分层采样核心，1.2 场景绑定、脚本捕获及实际绘制接入仍待完成；R8 24/30，未发布。

内部临时标量通道不写入源或公开协议；显式姿态遮罩只匹配其已有骨骼/节点目标。
附加层采用 sample-reference 的权重差，referenceTreeId=null 使用目标默认值。
混合后拒绝非有限值或超出 ±1e6 的结果。共享 TypeScript/定向 Lint 通过；
分层实例测试第一次调用遗漏夹具参数，补齐 native.json 后通过，未更改产品门禁。

P51-05 状态机闭环增量（2026-09-19）：MCP 从未绑定状态预览/原生应用/精确回滚、脚本触发 90 tick 过渡、双实例覆盖及取消、过渡中途 JSON 恢复已通过。共享/原生 61 tick observe/批量/逐 tick 一致，证据 artifacts/p51-morph-runtime-cEiUAI。实际两端混合绘制见 artifacts/p51-morph-machine-viewport-5L5ceC：混合与解析权重覆盖画面精确一致，区别于权重 0/1，重建一致且失效检查点拒绝；两端平均通道误差最高 0.03325，截图已查看。原生绘制测试 3.14 秒。仍是技术三角形夹具；分层/重定向变形、未蒙皮几何、编辑器及完整表情资产待完成。R8 24/30，未发布。

中性片段没有目标轨道，因此权重贡献为资源默认值 0.2；在 tick 60，
tick 1 开始的 90 tick 过渡结果为 1 + (0.2 - 1) × 59/90。
画面检查使用真实运行快照和资源预览，显式覆盖同一解析权重得到精确一致像素。
首次运行夹具把参数名写成带冒号 ID，被现有 schema 拒绝；改为规范的 neutral。
TypeScript 和定向 Lint 通过，不放宽协议或误差门限。

P51-05 状态机混合增量（2026-09-19）：变形权重新增独立片段采样后的线性过渡混合，缺失通道贡献目标默认值，实例覆盖在混合后应用。共享/原生 274 样本一致，覆盖不同速度与循环、三次过冲、零时长切换、默认值、JSON 重建及无效时钟拒绝；证据 artifacts/p51-morph-machine-FcNhwQ，原生测试 0.01 秒（编译 27.17 秒）。场景资源与绘制路径已接入 1.1 状态机绑定，但状态机 MCP/运行/恢复/实际画面组合尚待验收，不增加计数。分层、重定向变形、未蒙皮几何与编辑器仍待完成。R8 24/30，未发布。

本轮样本为两个独立时钟的过渡与稳定状态；用解析公式比较 LINEAR 和
CUBICSPLINE 标量权重。两个目标的默认值保留，不隐式归一化。直接资源
采样通过不等于状态机文件/检查点与真实场景的闭环，后续须补组合门禁。
TypeScript 与改动文件定向 Lint 通过。

P51-05 脚本控制与原生恢复增量（2026-09-19）：新增 ctx.setMorphWeight(objectId, componentId, targetId, weight)，按语义目标修改单实例覆盖，null 恢复采样值；拒绝未知目标、非有限和超预算权重。原创双实例夹具验证负权重、独立性和取消覆盖。artifacts/p51-morph-runtime-UZQ2aJ：共享/原生 61 tick、原生 observe/批量/逐 tick 结果一致；tick 30 销毁宿主并 JSON 恢复后场景与快照精确一致，原生测试 0.44 秒（编译 17.88 秒）。SDK、能力发现和定向 TypeScript/Lint 已同步。混合播放、未蒙皮几何、编辑器和完整表情资产仍待验收；R8 24/30，未发布。

player_morph_control_restore 实际创建 PlayerApp，比较 observe、61 tick 批量、
逐 tick，以及保存 scene/tick/started/randomState/pendingEvents/
pendingLifecycle/physicsContacts/activeScene 后新建 Player 的结果。
夹具没有输入或随机脚本；不扩大声称所有输入设备状态的通用存档验收。
脚本控制经共享 controlAnimationMorph 校验捕获资源，返回新绑定，不修改源文件。

P51-05 脚本资源增量（2026-09-19）：变形资源内容和版本已加入运行请求及执行修订，脚本宿主快照保留 morph，并以共享纯校验器拒绝未捕获/失效绑定。61 tick 连续运行与 tick 30 JSON 恢复的场景、渲染快照精确一致；资源改动拒绝，刷新绑定后修订号变化。证据 artifacts/p51-morph-runtime-J5iTUD；原生捕获与共享资源内容一致及失效模型拒绝见 artifacts/p51-morph-runtime-fvYVCe（定向测试通过，编译 15.41 秒）。当前无权重控制脚本 API，完整原生连续/恢复执行尚未验收；混合播放、未蒙皮几何及编辑器继续。R8 24/30，未发布。

运行夹具补充 3d/perspective-camera/primitive-mesh 能力声明；先前导入夹具的
组件能力表为空。产品端补上 morph 字段的版本化校验与脚本快照投影，
没有放宽未知组件/字段校验。共享执行结果不等于原生完整运行验收。

P51-05 原生绘制增量（2026-09-19）：Player 已接入版本锁定的场景变形资源，验证模型注册/源文件哈希后按绝对时钟采样，覆盖实例权重，再执行 CPU 顶点变形与 GPU 蒙皮。artifacts/p51-morph-viewport-5ZXOmY/native-result.json 验证 9,868 像素运动差异，定位/覆盖/重建精确一致及失效资源拒绝；两端平均通道误差分别 0.01985、0.03325，截图已查看。编译 23.39 秒，实际测试 4.77 秒。当前仅直接片段与技术三角形夹具；脚本资源捕获/恢复、混合播放、未蒙皮几何和编辑器尚待完成。R8 保持 24/30，负责人验收与发布未执行。

### 2026-09-19 当前增量：P51-05（未验收）

scene.mesh.morph 已接入原生审批事务和 Studio WebGL 绘制。证据
artifacts/p51-morph-viewport-5ZXOmY：实际变形差异 29,607 像素通道，
暂停定位、显式权重覆盖和资源重建结果精确一致；两张截图已查看。
夹具为原创三角形，不能替代表情模型验收。MCP 预览、应用、精确逆向恢复、
重新绑定，以及失效源/模型/变形哈希和未知覆盖目标拒绝通过。

原生 animation_morph_resource.rs 独立校验资源版本、身份与模型修订、
目标/顶点引用、全局语义 ID、插值切线及预算，复用绝对时钟和插值器。
artifacts/p51-morph-core-jnN7dB/native-fixture.json 包含 1,650 个共享样本、
10 类非法资源；matches_shared_morph_sampling 通过，编译 24.77 秒、测试
0.05 秒。覆盖 STEP/LINEAR/CUBICSPLINE、三次过冲、循环、半速、暂停和恢复；
另验证显式负权重覆盖和未知目标拒绝。TypeScript 和定向 Lint 通过。

原生 AnimationDraw 尚未接入 morph；原生计算通过不能视为 Player 实际画面。
脚本捕获/恢复、未蒙皮几何、混合播放及编辑器仍待完成。R8 24/30；
负责人验收、发布均未执行。以下为各时点历史记录。

2026-09-19：P51-01/P51-02/P51-03 基线通过，P51-04/P51-05 未完成。负责人验收与发布未执行。

| P51-01 要求 | 实现与权威证据 |
| --- | --- |
| 骨架创建、骨骼层级与局部姿态编辑 | animation-skeleton-edit.ts；p51-skeleton-edit-pyZXig 验证创建、删除、循环/奇异姿态/失效引用拒绝 |
| 显式重绑和跨骨架绑定 | 同一纯语义实现；完整一对一映射，保留权重数值和片段，重算逆绑定；上述真实 MCP 预览/应用/反向事务恢复原文 |
| 外部依赖诊断 | p51-skeleton-references-orpdhx：路径、转义 pointer、扫描完整性、版本与源守卫；预览后引用变化阻止提案，提案后变化阻止应用 |
| 事务候选依赖 | 同证据覆盖替换、新建、删除文档扫描；应用共享校验按最终候选内容检查 |
| Studio 编辑与重开 | p51-skeleton-full-gbY05L：骨骼姿态、增加骨骼、复制骨架、逐骨映射、缺失/重复映射限制、保存重开及精确撤销 |
| 原生运行 | p51-skeleton-native-Zvb29x：界面实际源经 MCP 保存；两个场景各三个 tick 原生矩阵与共享采样误差小于 2e-6；实际 GPU 渲染、可见性、运动/静止预期与重建像素一致 |

通用素材来自 scripts/fixtures/animation-demo-robot-glb.ts 的原创机械机器人，不绑定游戏。
已查看原生 edited-0.png、edited-16.png、mapped-16.png，以及 Studio 编辑/重开截图。

边界：跨骨架绑定不会隐式重定向动画；脚本动态引用不在静态扫描范围。窄窗口整体工作区仍有
横向滚动，局部表单几何通过不代表整个 shell 的窄屏验收。新建绑定骨架的连续动作适配属于
P51-04，自动权重/绘制/IK/morph 分别属于其后条目，不随 P51-01 标为完成。

本条未打包、部署或重启用户活动客户端。完整 R8 Goal 保持进行中。

### 2026-09-19 P51-02 权重镜像表单

权重编辑增加镜像平面轴、偏移、容差与方向，查询稳定顶点配对，显示缺失与歧义。
默认要求完整配对；不完整时须明确选择仅处理已配对顶点。骨骼映射默认留空，要求完整
一对一对应，可显式保持原骨骼或逐项设置左右互换。修改平面参数立即清空旧配对。
候选经共享预览、网格版本检查、ChangeSet 确认及持久历史撤销；不直接写源文件。

`artifacts/p51-weight-full-V80YRJ` 实际 Electron 检查通过：缺少骨骼映射不可预览；
修改偏移后旧配对失效；预览源不变；确认后逐一验证每个目标顶点权重等于映射源顶点，
动画片段不变，撤销精确恢复原文。此前 TlBuZQ 候选权重图已实际查看。
同门禁中绘制、键盘取消、自动权重、归一化、保存重开与 150% 局部布局回归通过。
定向 Lint 通过；本轮未跑全仓库类型检查、未打包或重启用户客户端。

P51-02 尚未完成：可见面过滤、连续网格屈肘与原生权重渲染验收仍待补齐。
上述 UI 门禁使用完整几何配对及显式恒等骨骼映射；不声称验证了不完整配对的交互分支。
R8 保持 21/30（70%），Goal 继续执行。

### 2026-09-19 P51-02 可见顶点笔刷

共享笔刷参数新增可选 centerVertexIds，与 centers 逐项对应；范围必须属于总体 vertexIds，
重复/未知 ID 和数量不匹配拒绝，空列表代表该次不修改。每次落笔固定语义顶点列表，避免
随后转动相机重新解释旧笔触。未提供该参数的旧调用保留原球形笔刷行为。

Studio 默认仅绘制可见顶点，也可显式关闭以穿透绘制。先筛选半径内已绑定顶点，再按
与表面拾取相同的相机投影和双面深度判断遮挡；每次查询最多 500 万个顶点/三角形组合，
超预算明确要求缩小范围。它是静止网格的顶点可见性，不是屏幕像素笔刷或动态姿态绘制。

`artifacts/p51-weight-brush-VtqQik`：独立落笔遮罩、空遮罩、非法遮罩、真实 MCP 应用结果
与纯计算一致、精确回滚通过。`scripts/check-p42-face-picking.ts`：前方可见、背后遮挡、
视口外、相机后方和三角形顺序无关检查通过。`artifacts/p51-weight-full-MMfkaD`：默认
可见模式实际绘制、键盘取消、预览、保存重开、镜像及历史撤销回归通过，已查看权重草稿图。
此门禁未单独断言 UI 中每个遮挡顶点；该覆盖仍需加强。定向 Lint 通过。

P51-02 保持进行中；连续网格屈肘、原生权重渲染及交互完整验收仍待完成。R8 21/30（70%）。

### 2026-09-19 P51-02 连续网格屈肘基准

新增原创 scripts/fixtures/animation-elbow-glb.ts：两骨骼、17 个共享顶点环、每环 12 顶点，
肘部渐变权重和 90° 屈肘片段。为开口套筒，不冒充完整角色资产；无外部素材。
scripts/check-p51-elbow.ts 通过真实 MCP 导入到隔离工程，检查 204 顶点及静止姿态，
以独立解析公式逐顶点核对屈肘结果，再通过权重编辑预览/应用改变肘部一环的权重。
验证关节变形改变、未选择顶点和动画片段不变、回滚精确恢复原文。

通过证据：artifacts/p51-elbow-UDpuq7/result.json。首次检查错误地把首个节点轨道 ID 当成
骨骼 ID，解析断言失败；修正为显式选择 bone 轨道后通过，没有放宽数值误差阈值。
此证据只证明共享采样/CPU 蒙皮和 MCP 编辑事务；原生 GPU 渲染与 Studio 连续网格实际观察
仍待完成。定向 Lint 通过。P51-02 未完成，R8 保持 21/30（70%）。

### 2026-09-19 P51-02 连续网格原生 GPU 验证

scripts/check-p51-elbow-native.ts 复用 UDpuq7 的连续套筒，分别创建原始/修改权重工程；
修改版本经 MCP 预览、提案、应用保存。原生测试 animation_elbow_test::continuous_elbow
在硬件 GPU 上对两个版本各 0/15/30 tick 采样、蒙皮并读回实际 Vertex3D 输出，按发布网格
语义映射逐顶点比对共享 CPU 结果，误差小于 1e-5。生成六张 640×480 原生渲染图，要求
网格可见、片段运动、权重编辑改变肘部画面，并验证重读重建后最终帧像素完全一致。

通过证据：artifacts/p51-elbow-native-sFWCBZ/result.json、fixture.json、native.log。
已实际查看 original-30.png 与 edited-30.png：均连续屈肘，修改权重后肘部轮廓变化。
原生定向测试 1 通过，84 个无关测试未运行；编译 50.38 秒，测试 4.87 秒。定向 Lint 通过。
这不是完整角色质量验收；套筒仍为开口低多边形资产。Studio 连续网格观察及 P51-02
整体条目审计尚未完成，不能仅凭此次 GPU 检查标记完成。R8 保持 21/30（70%）。

### 2026-09-19 P51-02 条目基线通过

| 要求 | 实现和通过证据 |
| --- | --- |
| 自动权重 | animation-auto-weights.ts 骨段距离初始化；p51-weight-edit-pEoSy4 解析样例、顺序/坐标不变性与 MCP；p51-weight-full-V80YRJ 表单预览取消、确认和撤销 |
| 权重绘制 | animation-weight-brush.ts 共享有序球形笔刷、显式回退骨骼、逐次顶点遮罩；p51-weight-brush-VtqQik MCP 保存/回滚；p51-weight-full-MMfkaD 鼠标、键盘、Esc、实际着色和重开 |
| 镜像 | animation-mirror-pairs.ts 几何配对与缺口报告；animation-weight-edit.ts 显式一对一骨骼映射、同时替换；pEoSy4 后端，V80YRJ 表单约束、参数失效和逐目标权重核对 |
| 归一化与影响数限制 | 稳定排序保留最大 N 个影响，归一化并报告丢弃比例；pEoSy4 零值/非法输入拒绝；V80YRJ 自动权重后限制为单影响、连续撤销恢复 |
| 连续网格及原生 Player | p51-elbow-UDpuq7 204 顶点解析屈肘、MCP 修改和回滚；p51-elbow-native-sFWCBZ 两个权重版本三时刻 GPU 顶点误差 <1e-5、实际图像变化与重建像素一致 |
| Studio 连续网格观察 | p51-weight-full-Ed0lkN 时间轴直立/屈肘画面不同、变形后权重着色与材质恢复、关闭重开后精确像素一致；已查看 elbow-bent.png |

最终定向 Lint、TypeScript 检查通过。开发文档、Checklist、路线图与看板下载同步。
P51-02 按上述明确能力基线勾选，R8 22/30（73%），下一项 P51-03 IK 与约束。

保留边界：自动权重为距离初始化；绘制为静止网格局部球形落笔，交互支持 1 万顶点、
256 次落笔及明确预算，不声称生产角色最优绑定或高密度性能验收。连续资产是原创开口
套筒，不是完整角色。镜像不完整配对须显式选择已配对子集，该 UI 分支尚无单独交互证据；
后台几何缺失/歧义拒绝已有验证。可见性 UI 尚无逐个遮挡顶点断言，解析算法与默认模式
实际绘制均已验证。笔刷按事件采样，未实现与输入频率无关的路径重采样。
这些作为后续交互/性能改进保留，不宣称不存在。P51 整体、负责人验收与发布仍未完成。

### 2026-09-19 P51-03 双骨链 IK 求解基础

新增 animation-two-bone-ik.ts 纯几何求解：在骨架空间保持两段长度，通过目标与极向量
确定关节平面，使用显式最小/最大弯曲角约束（0 为伸直、PI 为完全折叠）。不可达目标
按长度与角度约束截取，返回实际末端、误差、是否到达和是否使用退化平面回退。
共线极向量先沿用原关节平面，再使用确定性坐标轴；不依赖历史状态、时钟或随机数。
非法角度、非有限坐标、零长度及病态链拒绝，不静默生成无效姿态。

scripts/check-p51-two-bone-ik.ts 通过：解析 90° 双骨链、长度保持、过远/根部目标、
不等长链、最小/最大弯曲限制、极向量翻面/共线、平移不变性、序列化重放与输入不变。
定向 Lint 通过。当前未接入骨骼局部旋转、约束资源协议、运行管线、MCP 或编辑器，
不能视为 P51-03 完成；后续需以双骨链与机械臂完成跨端纵向验收。R8 保持 22/30（73%）。

### 2026-09-19 P51-03 IK 局部姿态转换

animation-ik-pose.ts 将双骨链几何解转换为根骨/关节的局部四元数旋转，执行位置为
采样/混合之后、蒙皮调色板之前。使用明确的 root/joint/tip 语义 ID，要求三骨连续父子关系；
在骨架空间指定目标和极向量。父级旋转通过共轭转换，保留所有局部平移、缩放及末端局部
旋转，输入源和采样姿态不被修改。IK 权重 0..1 对求解旋转进行最短路径混合，并返回
混合后的实际末端误差；低权重不承诺完全达到目标或完全满足满权重角度限制。

scripts/check-p51-ik-pose.ts 通过：解析到达、翻转/折叠/三维/不可达目标、父级旋转及
统一缩放、骨长保持、骨骼数组重排、零/半权重、源不变及非法链拒绝。
TypeScript 与定向 Lint 通过。当前链及祖先只接受正的统一局部缩放；非均匀或负缩放
明确报 ANIMATION_IK_SCALE，未声称支持。版本化资源、MCP、编辑器和跨端运行接线仍待
完成，P51-03 未勾选，R8 保持 22/30（73%）。

### 2026-09-19 P51-03 版本化约束资源与 MCP 写入

新增 schemas/animation-constraints.schema.json 1.0.0：资源 ID、动画 ID、显式有序约束数组，
每项含约束/骨架/三骨 ID、启用状态、骨架空间目标/极向量、弯曲上下限和权重。最多 128 条，
资源最多 256 KiB；未知字段/版本、重复身份、错误父子链或骨架引用拒绝，禁用项也须有效。
applyAnimationConstraints 依声明顺序执行，后项读取前项结果，输出各步末端和误差；
不保证重叠约束同时满足，不依赖源骨骼数组顺序。

新增共享/MCP animation.constraints.preview，返回 animation.constraints.write 操作；
正式写入经 ChangeSet，重新校验动画和约束资源散列，沿用审批、审计与反向事务。
未修改既有 animation-source 1.0/1.1 字段。约束仍是独立作者资源，运行绑定尚待接入。

scripts/check-p51-constraints.ts：版本/字段/引用/预算、禁用项、顺序执行和重放通过。
artifacts/p51-constraints-mcp-c8m69Z：真实 MCP 预览不写、过期源/错误骨骼拒绝、应用读取一致、
过期约束版本拒绝、回滚删除新增文件且动画原文不变。定向 Lint 通过。
P51-03 仍需运行绑定、脚本控制、Studio 编辑观察、原生求解及机械臂验收，保持未完成。
R8 22/30（73%）。

### 2026-09-19 P51-03 带版本校验的 MCP 约束采样

新增共享/MCP animation.constraints.sample：校验动画与约束文件散列，解析播放实例，
在指定安全整数 simulationTick 采样片段后执行有序约束，返回最终局部姿态、源 tick、
两份资源散列及各约束末端/误差报告。全过程只读；旧版本和非法 tick 拒绝。

artifacts/p51-constraints-mcp-FRoWyU：真实 MCP 固定 tick 重放结果相同，返回姿态重新
组成骨骼世界矩阵后末端与目标误差小于 1e-8；资源原文不变，过期散列/负 tick 拒绝，
原预览/应用/回滚测试仍通过。TypeScript 与定向 Lint 通过。
目前该采样入口支持片段播放实例；状态机/分层的最终姿态接入、场景运行绑定、脚本动态目标、
Studio 编辑观察和原生运行仍待实现，未将只读采样当成已驱动游戏。P51-03 未完成，
R8 保持 22/30（73%）。

### 2026-09-19 P51-03 每实例约束绑定基础

新增 animation-constraint-binding.ts 与无文件系统依赖的纯 JS parser。绑定 1.0.0 包含动画
源散列、约束资源路径/散列、每实例目标覆盖列表；覆盖项只允许明确约束 ID、目标、极向量、
权重与启用状态。路径限定 animations/constraints，未知字段、非法版本/数值、重复 ID 或
超过 128 项拒绝。绑定资源必须匹配路径和两份散列，未知约束覆盖拒绝。

resolve/apply 辅助函数复制覆盖值，不修改共享作者定义；可在最终混合姿态后调用同一求解器。
scripts/check-p51-constraint-binding.ts 通过两个独立实例目标、保存重放、深拷贝隔离、
非法路径/版本/重复项/资源修订/未知约束拒绝。TypeScript 与定向 Lint 通过。
这是运行绑定数据和共享应用基础；尚未接入场景组件、脚本 API 或渲染器，未声称游戏运行
已经应用约束。P51-03 继续未完成，R8 保持 22/30（73%）。

### 2026-09-19 P51-03 运行前约束资源读取

animation-constraint-resources.ts 从启用的场景网格组件读取约束绑定，验证动画绑定、
蒙皮/网格身份、约束定义与覆盖 ID，并捕获动画源及约束散列。读取遵守事务路径检查、
单源 4 MiB、单约束 256 KiB、总计 64 MiB 与 128 份约束资源预算；同资源复用读取缓存。
同时支持识别片段/状态机与分层绑定格式，尚未代替各图自身的完整运行校验。

artifacts/p51-constraints-mcp-6qUuIB：有效资源读取、两份修订记录、重复组件资源去重、
错误网格拒绝、禁用对象跳过、文件变化后旧绑定拒绝、已捕获定义不受后续文件变化影响；
原 MCP 预览/采样/应用/回滚测试通过。TypeScript 与定向 Lint 通过。
当前仅资源校验模块，场景写入命令、运行入口、投影和渲染调用点尚未接线，不声称已驱动
游戏。P51-03 保持未完成，R8 22/30（73%）。

### 2026-09-19 P51-03 场景约束绑定事务

新增 scene.mesh.constraints 共享场景命令与 MCP 描述/schema，将版本化约束绑定和每实例
覆盖保存到 render:mesh3d.data.constraints；null 可解除绑定。启用对象/网格及动画绑定为
前提，执行时经 animationConstraintResources 核对路径、两份散列、蒙皮网格和覆盖 ID。
命令进入既有场景变更预览、审批、审计和反向事务，不直接写场景文件。

artifacts/p51-constraints-mcp-1mYOns：过期约束散列提案拒绝、预览场景原文不变、应用后
绑定内容一致且可重新校验、撤销场景精确恢复；资源采样/应用/回滚测试仍通过。定向 Lint
通过。该增量只证明场景作者数据事务，运行投影、脚本动态控制、Studio/原生渲染接线仍待
完成，不能以保存成功替代实际 IK 验收。P51-03 未完成，R8 22/30（73%）。

### 2026-09-19 P51-03 Studio IK 运行投影与 WebGL

运行快照类型/Studio 场景投影传递 constraints，EngineViewport 加载目标和缓存键包含
约束路径及散列；每实例动态目标不重载共享资源。动画预览 worker 读取校验约束资源，
将定义及约束文件散列加入返回数据/依赖 receipt，主进程沿用 receipt 再校验。旧无约束
资源兼容。WebGL 在片段、状态机、分层及根运动处理后的最终局部姿态上执行约束，再生成
蒙皮矩阵；同 tick 的目标变化也参与帧缓存失效。加载字节预算包括约束定义。

artifacts/p51-ik-viewport-4aCDbP：MCP 创建真实约束资源，实际 Electron/WebGL 绘制原姿态、
IK 和动态目标姿态，图像有差异；重建渲染器后像素完全一致；过期约束散列拒绝。
已查看 ik.png、target-moved.png。初次测试假设 MCP 精简提案包含 afterText，断言失败；
改为经 MCP 创建测试资源并读取实际文件后通过，未使用空白/假资源替代。
check-p48-animation-loader.ts 加载取消/恢复/预算回归及动态目标不重载、资源修订换键通过。
TypeScript 与定向 Lint 通过。

当前画面验证为隔离渲染器测试；完整 Workbench 交互、原生运行投影与求解、脚本控制、
机械臂及 P51-03 整体验收仍待完成。R8 保持 22/30（73%）。

### 2026-09-19 P51-03 原生 IK 求解与实际绘制增量

原生双骨链求解与共享算法对照通过：40 个几何、48 个局部姿态用例，世界矩阵误差低于
1e-8，证据 artifacts/p51-native-ik-vgEs8l。约束资源严格解析版本、字段、稳定 ID、链、
目标范围与数量预算；禁用条目仍验证，绑定校验源/定义散列及路径，未知覆盖 ID 拒绝。
原生快照携带 constraints，Player 在片段/状态机/分层及根运动最终姿态后应用约束并蒙皮。

artifacts/p51-ik-viewport-zdXtFB：重新生成 Studio 实际 WebGL 证据及 native-fixture.json；
原生 animation_draw::tests::renders_constraints 通过。原姿态/IK/同 tick 目标变化实际绘制
有差异，重建像素完全一致；源/约束散列错误、非法路径和未知覆盖 ID 均拒绝。
已查看 native-ik.png、native-moved.png。原生编译 32.07 秒，测试 3.82 秒；定向脚本 Lint
通过。隔离测试未重启用户 Studio、未打包。复现：先运行 check-p51-ik-viewport.ts（参数为
p49-demo-project-pXaNNV/result.json 与 p51-constraints-mcp-1mYOns/result.json 的 artifacts 路径），
将 AIGAME_IK_DRAW_FIXTURE 指向输出 native-fixture.json，再执行
`cargo test -p ai-game-player animation_draw::tests::renders_constraints -- --ignored --nocapture`。

当前图像用例是单片段机器人；状态机/分层/根运动与 IK 组合尚缺专项证据。
脚本资源捕获与动态 API、骨骼挂点跟随约束后姿态、完整 Workbench 编辑及机械臂验收仍待完成。
P51-03 不勾选，R8 保持 22/30（73%）；负责人验收与发布未完成。

### 2026-09-19 P51-03 脚本运行资源捕获与恢复保护

ProjectScriptRuntime 在执行前读取并校验约束资源，把资源及修订纳入 executionRevision，
向沙箱传入捕获的定义。场景输出接受版本化 constraints 字段，并检查输出绑定仍匹配
本轮资源、动画路径、皮肤/网格及覆盖 ID，不能切换到未捕获资源。

check-p51-ik-runtime.ts 在隔离项目中通过实际脚本宿主验证：约束出现在渲染快照；四 tick
连续运行与二 tick 加恢复二 tick 的场景和渲染 payload 完全一致；定义字节变化而绑定
散列不变时拒绝；刷新绑定散列后执行版本改变。证据 artifacts/p51-ik-runtime-uaSdON。
首次运行发现 constraints 未被输出字段校验接受，已修复；另一次断言使用 JSON 字段
顺序比较，改为结构深比较后通过。定向 Lint 通过。脚本宿主增量构建 7.44 秒。

当前没有新增脚本动态目标 API；原生独立 Player 的脚本资源捕获仍需接线，挂点、组合
动画、Workbench 和机械臂验收仍待完成。P51-03 未勾选，R8 保持 22/30（73%）。

### 2026-09-19 P51-03 脚本动态目标控制

新增 `ctx.setAnimationConstraint(objectId, componentId, constraintId, control)`。
control 为完整 `{target, pole, weight, enabled}`，目标/极向量使用骨架空间；传 null 清除
实例覆盖并恢复作者值。控制函数校验捕获资源修订、语义 ID、有限向量与权重，复制状态并
按 ID 排序，不改共享定义。QuickJS 宿主接入同一纯 JS 函数；模板与三个示例 SDK 已声明。

artifacts/p51-ik-runtime-jVEYaB：真实编译项目脚本在 tick 0–3 设置目标，末帧目标为
[0.3,1.2,0]；连续运行与中途保存/恢复一致；携带已有覆盖的状态可通过 null 恢复；
非法权重 2 被实际沙箱以 ANIMATION_CONSTRAINT_BINDING_INVALID 拒绝。
共享函数另验证未知 ID、缺少资源拒绝及两实例覆盖互不影响。资源修订保护仍通过。
最初测试把四 tick 错当为 1–4，修正为引擎既有 0–3 时序。TypeScript 和定向 Lint 通过；
脚本宿主增量构建 2.90 秒。未重启用户客户端或打包。

独立 Player 的约束脚本资源捕获、约束后挂点姿态、组合动画、完整 Workbench 及机械臂
仍未验收；当前脚本测试证明状态与快照，不替代动态脚本画面验收。R8 保持 22/30（73%）。

### 2026-09-19 P51-03 独立 Player 脚本约束资源

原生 attach_script_resources 增加约束捕获：扫描场景/场景库/预制体中的启用网格，验证
源与定义修订、皮肤/网格、路径、稳定 ID、覆盖和资源预算，向脚本宿主注入与 Studio
相同形状的 animationConstraints。捕获失败不替换上一份约束资源映射。

artifacts/p51-ik-runtime-5EoNcW/native-fixture.json 为真实动态目标脚本编译产物及隔离项目；
`animation_constraint_resource::tests::player_matches_studio` 通过：原生 observe、Player
逐 tick、Player 批量运行与 Studio 四 tick 场景完全一致；约束快照一致；捕获定义与
Studio 完全一致；改动定义字节后拒绝并保留之前数据。原生编译 22.05 秒，测试 0.13 秒。
复现：AIGAME_IK_RUNTIME_FIXTURE 指向该 fixture，执行
`cargo test -p ai-game-player animation_constraint_resource::tests::player_matches_studio -- --ignored --nocapture`。
脚本定向 Lint 通过。此项为运行状态/资源证据，未新增画面验收；用户客户端未重启、未打包。

约束后挂点姿态、组合动画、完整 Workbench 和机械臂验收仍待完成。P51-03 不勾选，
R8 保持 22/30（73%），负责人验收与发布未完成。

### 2026-09-19 P51-03 IK 后的挂点联动

animation.sockets.sample 可接收版本化 constraints，在片段/状态机/分层与根运动采样后
应用 IK，再计算挂点矩阵；场景快照传递约束，prepareSocketRuntime 预先捕获定义及修订。
原生 SocketResource 同步在最终姿态后应用约束，保持无约束调用兼容。

artifacts/p51-ik-runtime-R7SQGN：实际动态脚本驱动分层机器人，挂点矩阵与去掉 IK 的
同帧结果不同；错误约束散列被拒绝；保存/恢复及定义修订保护继续通过。
原生 player_matches_studio 对原生/Studio 每个挂点世界矩阵验证误差小于 1e-8；
observe、逐 tick、批量场景及约束状态仍一致。编译 21.75 秒，测试 0.14 秒。
定向 Lint 与 TypeScript 通过；首次类型检查指出测试删除只读字段，已改成构造对照副本。
该增量验证矩阵，尚未新增附件实际画面验收；片段/状态机与 IK 组合仍需专项证据。

完整 Workbench 约束交互、机械臂场景、组合动画及实际画面验收仍待完成。
P51-03 不勾选，R8 保持 22/30（73%）；未重启活跃客户端，未打包发布。

### 2026-09-19 P51-03 原创机械臂与双端画面

新增 scripts/fixtures/animation-arm-glb.ts 原创确定性 GLB：肩/肘/工具三骨链、两段各
一米刚性臂、末端夹爪，全部顶点和单骨权重由代码生成，无外部资产。静止片段供运行采样。
check-p51-arm.ts 经真实 MCP 导入，检查六组目标（正反向、三维、过远、过近和根部），
每段长度误差小于 1e-8，弯曲角保持 30–150 度；可达目标残差小于 1e-8，不可达目标报告
clamped 与非零残差；骨架/约束 JSON 重建姿态精确一致。证据 artifacts/p51-arm-BIY0Hl。

artifacts/p51-ik-viewport-QW8sLq：使用该机械臂和上述限制，经真实 MCP 创建约束后，
Studio WebGL 与原生 GPU 绘制直臂、追踪目标及改变目标，画面有差异；渲染器重建像素一致，
资源错误拒绝。已查看 Studio ik.png、target-moved.png 和 native-ik.png，清楚显示两段
机械臂和末端夹爪转向。原生复用编译结果（0.21 秒），GPU 测试 3.95 秒。
类型检查、定向 Lint 通过。不可达/角度边界目前为几何证据，本轮未生成其专门截图。

机械臂尚未在完整 Workbench 中完成约束编辑、应用、重开和回滚交互验收；组合动画的
专项覆盖与附件实际画面也仍有缺口。P51-03 保持未勾选，R8 22/30（73%）。
未重启用户客户端、未打包发布。

### 2026-09-19 P51-03 Workbench 入口开发与编辑挂点修复

检查编辑链路发现 validateSceneSocketBindings 未向采样器传递 constraints，已修复。
check-p49-socket-editor.ts 使用带动态 IK 的隔离项目通过真实 MCP scene.sockets.read、
编辑/运行投影一致性、立即拖动投影、不可变输入及过期资源拒绝，证据
artifacts/p49-socket-editor-GPzyrt。

动画源页新增“IK 与约束”折叠入口，复用 animation-machine-editor、component-field、
model-part-actions 和 AnimationHistory。第一版提供新建/读取、添加删除双骨链、骨架/
关节选择、骨架空间目标/极向量、角度上下限、权重/启用，以及静止姿态末端残差报告；
保存经过 animation.constraints.preview 与 ChangeSet 预览、确认/取消，沿用文件历史。
明确显示当前静止求解范围，以及保存后需刷新场景绑定修订。

TypeScript、定向 Lint、Studio UI token contract 通过；修复 JSX 括号及可访问性检查。
尚未执行该新表单的实际 Electron 交互、960px/150% 几何、重开和撤销验收；尚无表单场景
绑定/修订联动，也未把该表单当成 P51-03 已完成证据。下一步补这些交互与集成。
R8 保持 22/30（73%），未重启活跃客户端或打包。

### 2026-09-19 P51-03 完整 Workbench 约束表单验证

新增 verifyAnimationConstraints，复用隔离 Electron Workbench gate 的 --constraints 模式，
使用原创机械臂项目。artifacts/p51-weight-full-ggAgZt：实际点击新建、添加双骨链、编辑
角度、预览、取消、确认；预览/取消均不落盘，待确认字段锁定；编辑目标再次保存，关闭
重开项目后值与文件精确一致；通过历史预览撤销并确认，文件精确恢复前一版本。
960×640 窗口在 100%/150% 下核对字段字号、控件宽度、面板无横向溢出；截图已查看。

初次测试误用“撤销”按钮文本，改为真实“预览撤销”；后续几何断言发现长 ID/动作行
溢出，已增加局部换行；截图发现复选框仍为系统外观，复用 directional-shadow-editor
样式并验证 appearance:none。最终全流程通过，定向 Lint、类型检查和 UI contract 通过。
复现：`node scripts/check-p51-weight-workbench.ts artifacts/p51-arm-BIY0Hl/project --authored --constraints`。
仅构建隔离验证应用，不安装、不发布、不重启活跃客户端。

本轮证明约束文件表单。场景绑定/修订联动表单、保存后直接驱动场景画面、复杂组合动画
与附件实际画面仍待补；不以文件编辑验收替代完整 P51-03。R8 保持 22/30（73%）。

### 2026-09-19 P51-03 场景绑定与保存画面联动

Inspector 场景动画区域新增 IK 文件选择、预览绑定/刷新修订和解除绑定；沿用同一
ChangeSet 确认、取消、继续编辑与撤销操作。刷新读取当前源/约束散列，同一路径保留
实例覆盖，换文件清空覆盖；正式验证由 scene.mesh.constraints 执行。

artifacts/p51-weight-full-aiBD67 完整 Electron Workbench gate 通过：表单创建机械臂约束，
选择场景网格并预览绑定时原文不变；确认后实际网格弯曲；撤销精确恢复场景原文；再绑定，
编辑约束目标不会悄悄重写场景；显式预览/确认刷新修订后场景画面改变；关闭重开项目后
场景原文和画面像素完全一致；解除绑定移除 constraints。已查看实际绑定和刷新后截图。
隔离机械臂场景移除了原机器人专用挂点对象，附件场景验收仍另做，不声称本 gate 包含。

测试首次切换面板后过早点击对象，补充真实 outline 就绪等待后通过。TypeScript、定向
Lint、UI contract 通过；延续约束文件表单及 960px/150% 断言。未重启活跃客户端或发版。
组合动画、约束后附件实际画面及 P51-03 综合审计仍待完成；R8 保持 22/30（73%）。

### 2026-09-19 P51-03 分层、脚本 IK 与附件实际绘制

check-p51-ik-follow-render.ts 使用已验证的真实脚本 tick 3 场景快照，载入同一分层动画、
约束覆盖与挂点矩阵，在隔离 Electron 中调用正式 WebGL 渲染器。隐藏附件的对照图具有
显著像素差异，重建渲染器像素一致。原生 renders_follow 对同一快照执行 GPU 实际绘制、
隐藏附件对照和重建一致性检查。证据 artifacts/p51-ik-follow-render-L7bCO5，已查看两端
follow.png，手部灰色附件随倾斜机器人姿态可见。原生编译 14.59 秒，测试 1.78 秒。
TypeScript 和定向 Lint 通过。

此证据补齐“分层 + 脚本 IK + 附件”的实际画面，不宣称跨渲染器逐像素相同。先前运行
检查已独立证明挂点矩阵跨端误差小于 1e-8。状态机/根运动与约束组合专项及 P51-03
综合审计继续进行，暂不勾选。R8 保持 22/30（73%），未重启活跃客户端或打包发布。

### 2026-09-19 P51-03 基线验收结论

| 要求 | 实现与检查证据 |
| --- | --- |
| 双骨链、限角、目标与极向量 | animation-two-bone-ik / animation-ik-pose；共享/原生 40 几何和 48 姿态用例，p51-native-ik-vgEs8l，矩阵误差 <1e-8 |
| 通用机械臂与不可达目标 | 原创 animation-arm-glb；p51-arm-BIY0Hl 六组目标、刚性段长度、30–150° 限制、残差/夹取与序列化重建 |
| 协议与受控写入 | constraints schema/parser/authoring/command；p51-constraints-mcp-1mYOns 真实 MCP 预览无写入、过期拒绝、应用、场景绑定与精确逆事务 |
| 动态脚本、恢复和原生运行 | setAnimationConstraint + captured resources；p51-ik-runtime-R7SQGN、5EoNcW 连续/恢复、observe/step/batch、修订拒绝和挂点矩阵 |
| Studio / Player 实际画面 | p51-ik-viewport-QW8sLq 机械臂两端变形、目标更新、重建一致；p51-ik-follow-render-L7bCO5 分层+脚本 IK+附件显隐对照，两端截图已查看 |
| Workbench 编辑与场景联动 | p51-weight-full-aiBD67：新建、预览、取消、应用、文件重开/精确撤销、绑定/刷新/解除、场景变形及重开像素一致，960px/150% 局部几何 |
| 混合/根运动求解次序 | p51-ik-combinations-Yffzrs：状态机过渡与分层，各自有/无根运动共四组；真实 MCP、重放和原生矩阵 <1e-8；提取根运动后末端达标 |

组合测试从既有两骨挂点夹具派生第三关节，保持平移/旋转/混合，仅把非均匀缩放改成
单位缩放以进入明确受支持的 IK 域；原始非均匀缩放确实被拒绝，没有声称支持它。
原生组合编译 10.58 秒，验证 0.01 秒。定向 Lint、TypeScript 通过。

边界：当前提供解析双骨链、极向量与弯曲上下限；要求正均匀局部缩放，不包含全身 IK、
物理关节约束、多目标全局优化。部分权重是局部旋转混合，不能保证完全到达目标或完全
满足全权重角度边界。文件编辑与场景修订刷新为显式独立事务；过期绑定拒绝使用。
窄窗表单验证不代表整个 shell 在所有 DPI 下已验收。性能/LOD/交付仍归 P52。

按 P51-03 原始“双骨链和机械臂”范围，本条基线通过并勾选。R8 23/30（77%），下一项
P51-04 动作重定向。负责人验收、阶段整体与发布未完成；完整 Goal 保持进行中。

### 2026-09-19 P51-04 映射协议与只读片段采样增量（未验收）

新增 `animation-retarget.schema.json` 1.0.0，使用源/目标动画、骨架和骨骼语义 ID，
显式逐骨位移倍率；正均匀静态缩放域内保留目标骨长，通过世界静止姿态校正旋转轴。
未映射附件保留局部静止姿态并继承父骨运动。当前拒绝非均匀静止缩放和动画缩放。
`animation.retarget.sample` 已注册共享命令与 Engine MCP，三份资源 hash 独立校验。
采样直接保留源 STEP/LINEAR/CUBICSPLINE 曲线，不生成有损重采样片段。

证据：`scripts/check-p51-retarget.ts` 姿态核心通过；
`scripts/check-p51-retarget-profile.ts artifacts/p49-demo-project-pXaNNV/result.json`
通过，实际 MCP 证据 `artifacts/p51-retarget-profile-itTVqF/result.json`。
包含不同骨长的 61 帧独立解析坐标对照、分数源 tick、循环/末帧停留、STEP 跳变、
三次位移曲线、JSON 序列化重放、输入不变、三资源过期拒绝与严格字段/预算检查。
此次实际 MCP 和本地检查合计约 4.91 秒；定向 Lint 和 TypeScript 检查通过。

仍缺映射编辑/预览写入事务与审计回滚、场景播放绑定、原生 Player 对照、两种体型
蒙皮资产实际画面及工程保存重开；JSON 重放不能替代工程重开验收。P51-04 未勾选，
路线图仍为 23/30（77%）；下一步接入修订绑定的映射创建/编辑事务。

### 2026-09-19 P51-04 映射创建/编辑事务增量（未验收）

`animation.retarget.preview` 与 `animation.retarget.write` 已接共享命令、Studio
事务注册表和 Engine MCP。新建要求目标文件 hash 为 null；编辑要求匹配既有修订，
两端动画均须匹配预期 hash，所有映射引用和数值在写入前重新校验。预览不写文件，
应用沿用原生 ChangeSet 审批、审计和逆事务；未增加独立权限层。

`scripts/check-p51-retarget-authoring.ts artifacts/p51-retarget-profile-itTVqF/result.json`
真实 MCP 通过，最终证据 `artifacts/p51-retarget-authoring-M9xBXt/result.json`。
验证创建/编辑、编辑后根位移倍率实际从 2 变为 3、修改与创建分别精确撤销，源/目标
动画字节保持不变。提案后目标动画改变时拒绝应用且没有生成映射文件。四次成功应用
审计均断言 Codex 原生审批来源、非空 approvalHash 及一致 proposalHash。
定向 Lint 与 TypeScript 通过；测试使用隔离工程，没有重启或打包用户客户端。

映射 UI、场景播放绑定、Player、实际两种体型蒙皮画面和工程重开仍待完成。
本次仅完成 authoring 事务增量；P51-04 继续未勾选，R8 仍为 23/30（77%）。

### 2026-09-19 P51-04 原生姿态重定向核心增量（未验收）

Player 新增 `animation_retarget.rs`，采用与共享端一致的世界静止姿态旋转差、
父坐标系位移转换和显式位移倍率，保留目标局部骨长及未映射附件。层级/循环、
一对一映射、预算、缩放和有限数验证保留。当前尚未接入绘制或场景播放绑定。

`scripts/check-p51-native-retarget.ts` 生成固定确定性夹具并运行定向 Cargo 对照。
证据 `artifacts/p51-native-retarget-Bh0kkJ/result.json` 与 `native.log`：78 组通过，
包含不同体型、静止骨轴、父级缩放、根与非根位移倍率、不同姿态、序列顺序变化、
未映射附件、其他骨架采样项及非法输入拒绝。共享与原生局部 TRS 和世界矩阵
逐项误差均小于 `1e-8`。本次原生编译约 63 秒，实际对照测试 0.01 秒；
TypeScript 夹具定向 Lint（含类型）通过。没有打包、发布或重启用户客户端。

本证据仅证明姿态核心跨端一致；资源准入、场景/脚本播放绑定、映射编辑 UI、
两种体型蒙皮实际绘制及工程保存重开仍待完成。P51-04 未勾选，仍为 23/30。

### 2026-09-19 P51-04 重定向实例绑定底层（未验收）

新增待集成的 `AnimationRetargetBinding`（1.4.0）：外层 sourcePath/skinId 指向渲染目标，
retarget.sourcePath 指向动作提供者；唯一 state 属于动作提供者，沿用既有实例绝对
tick、锚点、速度、暂停与循环语义。资源解析同时校验源/目标/映射修订、文件预算、
目标蒙皮与 mesh/skeleton 关系；采样输出目标所有节点/骨架，未重定向者保留静止姿态。
读取回调仍须由调用端提供项目范围与文件大小限制，目前尚未接入场景公共绑定协议。

`scripts/check-p51-retarget-binding.ts artifacts/p51-retarget-profile-itTVqF/result.json`
通过：源时钟倍速、暂停/恢复定位、循环、JSON 重放、状态独立、错误目标蒙皮和三份
资源过期拒绝、路径/字段拒绝。定向 Lint（含类型）通过。该测试使用合成蒙皮声明，
不能代表模型实际显示或工程重开；尚需场景注册、项目资源捕获、脚本和两端绘制接入。
保持 P51-04 未验收和 R8 23/30，不改变完整 Goal 范围。

### 2026-09-19 P51-04 项目资源捕获增量（未验收）

新增 `animationRetargetResources`：项目内路径检查，动画每份 4 MiB、映射每份
256 KiB、总读取 64 MiB 与 128 映射上限；文件字节与 SHA-256 修订在执行前捕获。
同一映射去重保存源/目标/映射资源，实例播放状态不进入共享资源目录；重复实例仍
检查播放状态、目标蒙皮和修订一致性。禁用对象/组件不加载资源。

`scripts/check-p51-retarget-binding.ts artifacts/p51-retarget-profile-itTVqF/result.json`
通过，证据 `artifacts/p51-retarget-binding-55hZiB/result.json`。覆盖两个实例资源去重、
三文件修订、错误模型与冲突修订拒绝、禁用跳过、捕获后文件改动不影响已有采样、
下次捕获拒绝旧修订及超限文件拒绝。定向 Lint（含类型）通过。
此加载器尚未挂入场景运行主链，不能据此声称场景播放完成；仍需协议注册、脚本、
两端绘制和实际观察。P51-04 未勾选，R8 继续 23/30。

### 2026-09-19 P51-04 项目加载与目标蒙皮矩阵增量（未验收）

`loadProjectAnimationBinding` 增加 1.4.0 分支：捕获动作源/目标/映射后，复用既有目标
模型和材质加载器；`AnimationRuntime.sampleRetarget` 将源姿态重定向后装配目标蒙皮
矩阵及既有顶点数据。三份动画资源和目标模型/材质统一进入修订记录及 assertCurrent。
未改变既有 1.0/1.1/1.3 加载分支。场景公共协议和视口仍未开放 1.4.0。

`scripts/check-p51-retarget-project.ts artifacts/p49-demo-project-pXaNNV/result.json`
通过，证据 `artifacts/p51-retarget-project-W7vaF8/result.json`。使用原有通用机器人
工程与其半尺寸动作骨架，目标模型仍从真实项目资源加载；6 个时间点验证动作确实
改变蒙皮矩阵，顶点数据不变，矩阵与目标参考动作误差小于 `1e-5`。重新构造项目
加载器后的采样和修订一致，源文件变化使缓存校验及重新加载均拒绝。
定向 Lint 和 TypeScript 通过。该证据不包含 GPU 实际画面，也不等同完整场景重开。
下一步继续公共场景绑定、视口/原生 Player 和脚本接入；P51-04 未验收，保持 23/30。

### 2026-09-19 P51-04 Studio WebGL 实际绘制增量（未验收）

资源预览附带重定向资源与源/目标/映射修订，视口资源键及内存预算包含映射与动作源。
WebGL 从目标姿态装配蒙皮矩阵，保留每个 drawable 独立的播放/定位缓存；错误映射
修订拒绝。拆分浏览器纯校验与纯采样，未放宽 Electron CSP；首次包含动态校验依赖
的隔离窗口未完成，拆分后实际窗口通过。没有修改 Studio 布局、样式或发布安装。

`scripts/check-p51-retarget-viewport.ts artifacts/p51-retarget-project-W7vaF8/result.json`
通过，实际图片 `artifacts/p51-retarget-viewport-vzzcOd/rest.png` 与
`retarget-motion.png` 已查看。固定 tick 动作产生超过 100 个像素通道变化，暂停定位
回初始姿态后像素一致，销毁/重建渲染资源后像素完全一致；旧映射 hash 被拒绝。
此处使用真实 drawWebGl3D 与资源预览，在隐藏隔离 Electron 窗口执行。
`check-p48-animation-loader.ts` 既有加载回归、定向 Lint 与 TypeScript 通过；
绑定校验 Node/浏览器有效与非法输入对照亦通过（`p51-retarget-binding-NCTJYN`）。

尚未通过公共场景编辑器创建该绑定；本次测试直接提供派生绘制快照，不能替代完整
Workbench 工程重开。原生 Player 绘制、脚本、映射 UI、根运动与约束组合仍待接入。
R8 保持 23/30，P51-04 未勾选；负责人验收与发布未完成。

### 2026-09-19 P51-04 原生 GPU 重定向绘制增量（未验收）

Player 新增重定向资源准入并在 `animation_draw` 处理 1.4.0：校验源/目标/映射 hash、
版本、路径、映射身份和骨架/蒙皮关系；按动作源的实例状态采样，再使用目标网格与
蒙皮绑定绘制。仍明确拒绝未接入的重定向根运动提取，未声称组合功能已完成。

`AIGAME_RETARGET_DRAW_FIXTURE=artifacts/p51-retarget-viewport-vzzcOd/native-fixture.json`
运行 `cargo test -p ai-game-player animation_draw::tests::renders_retarget -- --ignored --nocapture`
通过：原生 4 帧 actual GPU 绘制，运动像素变化、暂停定位恢复原帧、重建完全一致，
三份错误 hash 与非法映射路径拒绝。编译 22.22 秒，测试 3.88 秒。实际
`native-rest.png` / `native-retarget-motion.png` 已查看。

`scripts/check-p51-retarget-image-parity.ts artifacts/p51-retarget-viewport-vzzcOd`
对 Studio/原生 PNG 解码后的 RGBA 对照通过，证据 `cross-renderer.json`：静止/运动
平均通道差分别约 0.0303/0.0236（0–255 标度），差异超过 2 的通道分别为
2515/1856，占总计 1228800 通道不足 0.21%。不是跨渲染器逐像素完全相同；各自
重建则完全相同。测试脚本定向 Lint 通过。

公共场景绑定、脚本、映射 UI、两种完整体型模型资产及完整工程重开仍待完成。
P51-04 继续未验收，R8 23/30；不修改负责人验收或发布状态。

### 2026-09-19 P51-04 公共场景绑定与控制事务增量（未验收）

公共场景绑定解析器和 `scene.mesh.animation` schema 支持 1.4.0，浏览器重定向解析器
复用同一实现。`SceneAuthoringService` 验证目标模型依赖与三份重定向资源，实例控制
使用动作提供者的时钟，目标 skin 仍归属于渲染模型。无导入描述符的 1.4.0 按显式
null 处理，既有版本保持原分支。纯 schema 拆出，避免浏览器再次引入动态校验依赖。

`scripts/check-p51-retarget-scene.ts artifacts/p51-retarget-project-W7vaF8/result.json`
真实 MCP 通过，证据 `artifacts/p51-retarget-scene-z52wog/result.json`：绑定与暂停
分别预览/提案而不改文件，原生审批应用后读取实际场景，暂停在后续 tick 保持相同
蒙皮矩阵，重新读取/构造加载器结果一致；旧映射拒绝，逐步逆事务恢复绑定前字节。
TypeScript、定向 Lint 与共享绑定校验回归通过（`p51-retarget-binding-MV8VEA`）。

本次没有声称完整运行时观察、挂点/根运动组合、脚本控制或 Workbench 交互验收；
这些入口仍需接通。场景文件重新读取不能替代完整 Studio 保存关闭再打开验收。
P51-04 未勾选，R8 继续 23/30（77%）。

### 2026-09-19 P51-04 脚本控制与原生运行时对照增量（未验收）

重定向实例复用 `ctx.controlAnimation`，使用动作源路径查找时钟元数据；宿主核对
本轮捕获的目标蒙皮和三份修订，Studio 检查脚本输出仍匹配捕获目录。捕获的重定向
资源进入执行修订；原生 Player 提供同结构资源输入，映射冲突/预算/过期拒绝。

`scripts/check-p51-retarget-runtime.ts artifacts/p51-retarget-project-W7vaF8/result.json`
通过，证据 `artifacts/p51-retarget-runtime-BEy1Tp/result.json` 与 `native-fixture.json`。
强类型脚本四帧依次变速、定位、暂停、恢复，按源时钟独立计算最终位置；连续四帧
与两帧后 JSON 状态恢复再两帧的场景和派生快照完全一致。旧映射拒绝。

同夹具 `cargo test -p ai-game-player animation_retarget_resource::tests::player_matches_studio
-- --ignored --nocapture` 通过：原生 observe、逐帧、批量最终场景均与 Studio 一致，
渲染快照中重定向播放状态一致，资源目录完全一致；映射改动拒绝且保留此前捕获目录。
编译 22.40 秒，测试 0.08 秒；TypeScript 和定向 Lint 通过。

脚本控制夹具移除了原有挂点跟随对象，以独立验证播放控制；挂点、根运动、事件、
IK 组合以及映射编辑 UI 和完整工程重开仍待完成，不能把本次对照扩称这些项目通过。
P51-04 保持未验收，R8 23/30。

### 2026-09-19 P51-04 重定向挂点跟随增量（未验收）

共享 `animation.sockets.sample` 支持完整重定向绑定，先生成目标姿态，再应用目标
约束并采样挂点；编辑器校验与场景投影共用该分支。运行前捕获动作源/映射修订，
原生挂点投影接入同顺序。过期映射拒绝；重定向根运动组合仍显式未接入。

`check-p51-retarget-runtime.ts ... --sockets` 通过，证据
`artifacts/p51-retarget-runtime-BaWnau/native-fixture.json`。夹具保留原有附件，并改用
通用机器人挥手片段：最初只驱动腿部的片段没有改变手部附件，本次选择确实驱动
挂点骨骼的动作后验证附件矩阵变化。脚本分段重放精确一致，Node/原生附件矩阵
误差小于 `1e-8`，旧映射拒绝；原生编译 22.13 秒、运行时对照 0.11 秒。

复用 `check-p51-ik-follow-render.ts` 的通用绘制检查，输出
`artifacts/p51-ik-follow-render-N2714P`。Studio 附件可见性差异 2370 像素通道，
重建像素完全一致。原生 `animation_constraint_resource::tests::renders_follow`
复用相同快照通过（测试 1.71 秒），两端附件实际截图均已查看。测试文件名中的 IK
为既有检查器命名，不表示本次夹具含 IK。TypeScript 与定向 Lint 通过。

映射 UI、两种完整体型蒙皮资产及完整工程关闭重开仍未完成，组合边界保留。
P51-04 未勾选，R8 仍为 23/30。

### 2026-09-19 P51-04 完整体型资产与映射表单增量（未验收）

新增原创机器人比例变体生成器，保留来源记录，改变肢体尺寸、骨架偏移和逆绑定矩阵，
保持骨骼单位缩放。完整 GLB 通过正式导入和重定向事务；五个固定 tick 的目标蒙皮
与同体型原动作参考一致，重新加载一致。证据 artifacts/p51-retarget-proportions-ili1Qg。
Studio 实际绘制、暂停定位与重建检查通过，原生图片已生成并查看；跨端图片对照
artifacts/p51-retarget-viewport-qbUfo6/cross-renderer.json 通过，静止/运动平均通道差
分别约 0.03854/0.03996，不宣称跨端逐像素相同。原生调用回传曾被截断，未据此重跑。

动画源页新增动作重定向表单：动作源、源/目标骨架、逐骨一对一映射、位移比例、
映射文件读取/新建，以及正式 ChangeSet 预览、取消、确认和文件历史撤销。
复用既有紧凑表单与主题，不导入需要动态编译的服务端校验器。

真实 Workbench 证据 artifacts/p51-retarget-workbench-lWpHoO：首次新建和编辑的预览
均不落盘，取消不落盘，待确认输入锁定；正式保存后关闭重开工程，映射值与文件精确
一致；历史撤销精确恢复上一版本。960px、100%/150% 下字段字体和表单宽度断言通过，
两张截图已查看。隔离构建 25.421 秒、实际交互 6.199 秒；TypeScript、定向 Lint 和
Studio UI contract 通过。未重启用户活跃客户端、安装或发布。

当前表单验证只覆盖映射文件编辑，尚未覆盖全部骨骼人工映射、场景绑定表单联动或
重定向场景画面关闭重开闭环；长语义 ID 的可辨识性仍需改善。根运动/事件等组合边界
保留，P51-04 不勾选，R8 维持 23/30（77%）。
### 2026-09-19 P51-04 Inspector 重定向场景闭环增量（未验收）

新增 SceneAnimationRetarget：选择目标动画源、动作源、映射文件与动作片段，检查目标
骨架蒙皮匹配当前模型，读取最新三份修订并通过共享预览校验。绑定走已有场景 ChangeSet
确认/取消/撤销；刷新相同动作保留实例播放位置、速度与循环状态。

扩展实际 Workbench 检查，证据 artifacts/p51-retarget-workbench-YG4ash。
隔离项目使用比例变体完整模型，移除旧机器人附件以隔离本项。实际点击预览/取消均
保持场景原文不变；确认写入 1.4 绑定，撤销精确恢复原文；再次绑定并通过播放表单定位
到 tick 15，目标体型手臂实际旋转。刷新相同修订后播放状态不变；正式关闭重开工程，
场景原文和目标姿态截图逐像素一致。静止/定位/重开三张截图已查看。

隔离构建 4.574 秒、表单与场景交互验证 13.021 秒，TypeScript、定向 Lint 与 UI contract
通过。映射表单 960px/150% 检查沿用通过；尚未单独验证新 Inspector 区域的窄窗口几何。
本轮刷新测试使用相同映射修订，不能替代编辑映射后的过期绑定恢复测试；全骨映射由
既有正式事务夹具创建，不能扩称为全骨人工编辑流程。根运动/事件等组合和综合审计
仍待补齐。R8 23/30，P51-04 未勾选；未重启活跃客户端或打包发布。
### 2026-09-19 P51-04 映射过期与显式刷新验证（未验收）

扩展真实 Workbench 流程，通过映射表单读取正式全骨映射，移除当前片段驱动的手臂
对应项并正式预览/保存。场景文件完全不变；旧修订采样明确返回 ANIMATION_RETARGET_STALE
且指向 expectedProfileHash。随后在 Inspector 显式预览/确认刷新，映射散列更新、播放
状态精确保留，目标手臂画面改变；关闭重开后场景与刷新后的像素精确一致。

证据 artifacts/p51-retarget-workbench-EhGoct，隔离构建 4.648 秒、完整交互 15.170 秒。
新增 Inspector 960px/100% 和 150% 表单宽度、控件字体/宽度断言通过；刷新后画面与
150% Inspector 截图已查看。原映射表单保存、取消、撤销与场景绑定断言同时保留通过。
TypeScript、定向 Lint 通过；没有重跑原生编译或全阶段检查。

本证据补齐映射改动后的显式修订恢复与 Inspector 窄窗检查，不替代尚未完成的根运动、
事件等运行时组合或 P51-04 综合审计。R8 仍为 23/30，未发布或重启活跃客户端。
同轮视觉复核修正：查看 EhGoct 的 150% 截图发现折叠标题/说明段落继承过大字号，
此前只检查输入控件不足以发现此问题。为新区域加入局部 10px 主题字号，并将 summary/p
纳入几何断言。最终 artifacts/p51-retarget-workbench-gomzXT 完整流程通过，构建 4.525 秒、
交互 15.233 秒；UI contract 通过，修正后的 150% 截图已查看。旧证据保留作问题记录。
### 2026-09-19 P51-04 重定向事件组合增量（未验收）

修复 Studio 事件资源捕获、QuickJS 派发和原生 Player 资源装配：1.4 重定向绑定的
事件片段与时钟来自 retarget.sourcePath，事件源散列同时匹配动作源修订；目标模型
继续由目标动画源负责。Inspector 事件绑定也使用动作源散列。沿用原有事件资源协议、
采样与派发顺序，不创建第二套事件系统。

扩展 check-p49-event-dispatch.ts --retarget-fixture，对两种完整体型项目复用正式 MCP
事件绑定、181 tick 派发、暂停/定位/速度脚本控制、循环及多处边界分段恢复。最终证据
artifacts/p49-event-dispatch-9WPZU1：13 次事件，Studio 与原生事件序列、脚本响应后的
最终场景一致；原生逐帧/批量渲染快照一致，旧事件修订拒绝。原生编译 15.26 秒、测试
2.03 秒；宿主构建 3.89 秒，TypeScript 与定向 Lint 通过。

首次复用测试在 Studio 检查通过后因旧夹具 animationScriptTest.json 缺失而停止；
已改为重定向模式从当前项目资产清单构建原生请求，随后完整通过。保留此失败原因。
此项验证实际运行时事件和脚本结果，不声称事件 Inspector 新分支已做独立点击验收，
也未执行音效/视觉反馈组合。本轮不重复编译绘图测试。根运动组合及综合审计继续，
P51-04 未勾选，R8 仍 23/30；未重启活跃客户端或打包发布。
### 2026-09-19 P51-04 重定向根运动数学增量（未接通运行时）

新增 consumeAnimationRetargetRootMotion，先求目标骨架姿态，再以目标根骨的起始帧
提取刚体位移/旋转，并从蒙皮姿态移除已提取运动。复用普通根运动的连续循环积分，
不重采样或烘焙动画轨道。目标根必须已映射且为单位缩放；保留原动作源时钟。

check-p51-retarget-root-motion.ts 使用已有原创体型夹具的内存副本添加确定性根轨道，
验证比例 2 的解析平移、多个跨循环时刻、四圈转向闭合、逐帧与批量一致、暂停/变速/
单次截断、JSON 分段恢复、输入不变及非法根拒绝。检查通过；原普通根运动与刚体消费
回归通过，证据 artifacts/p49-root-motion-aXJuqz、p49-root-motion-consumption-kDQtRF。
初次回归发现公共函数提前检查改变 anchor 错误文本，已恢复原诊断路径。TypeScript
和定向 Lint 通过；未运行原生编译。

目前只完成纯计算接口，尚未接入 Studio 资源捕获、脚本宿主、场景启停重基准、挂点/
渲染和原生 Player 的重定向根运动消费，不能视作端到端支持。下一步接通这些消费者，
再用角色移动、碰撞与实际画面检查防止双重位移。P51-04 未验收，R8 23/30。
### 2026-09-19 P51-04 Studio 重定向根运动消费增量（未验收）

根运动资源捕获新增 1.4 分支，校验目标源、动作源、映射修订与目标根；QuickJS 消费
捕获的完整重定向目录，按当前播放状态提取目标位移，沿用已有角色碰撞约束路径。
生成宿主 bundle 并重建脚本宿主（2.74 秒），不放宽审批或资源限制。

check-p51-retarget-root-runtime.ts 原创体型内存运动夹具通过：121 tick 跨两圈，目标
比例 2 使角色沿 X 移动 8 米；47 tick 后 JSON 恢复再运行与连续运行的场景/快照精确
一致，映射过期拒绝。证据 artifacts/p51-retarget-root-runtime-sBPxnB。

Studio WebGL 重定向分支接入提取后的目标姿态；共享挂点采样也使用同一提取函数。
重用 viewport 检查，artifacts/p51-retarget-viewport-gQwvxi：纯根平移在提取后不改变
网格局部绘制像素，暂停定位/重建精确一致，旧修订拒绝；实际机器人画面已查看。
该绘图夹具验证避免重复位移，角色世界移动由上述运行时测试单独证明。
TypeScript、定向 Lint、宿主 bundle 与源码一致性检查通过。

原生 Player 的资源装配、根姿态提取与挂点还未接通；场景启停重基准、碰撞组合及
真实角色行走画面验收待补。本轮没有声称这些已通过。共享挂点代码已接入但未单独
验证根运动附件场景。R8 23/30，P51-04 未勾选，未重启活跃客户端或打包发布。
### 2026-09-19 P51-04 原生重定向根运动消费增量（未验收）

原生根运动资源装配支持 1.4；校验目标源修订、完整重定向资源、映射目标根和单位
缩放。RetargetResource::sample_with_root 复用重定向采样，将目标根恢复到片段起始姿态，
用于 GPU 蒙皮与挂点约束前姿态；角色位移仍由两端共用的确定性脚本宿主消费。

animation_draw::tests::renders_retarget 在根运动夹具下通过：静止/运动局部像素一致，
定位和重建精确一致，三份错误散列及非法映射路径拒绝。证据沿用
artifacts/p51-retarget-viewport-gQwvxi；编译 20.37 秒、GPU 测试 3.66 秒。
两端图片平均通道差 0.03854，图像对照阈值通过，原生实际图已查看。

扩展原有 player_matches_studio 支持夹具指定 tick 数。新证据
artifacts/p51-retarget-root-runtime-D1cSJ4/native-fixture.json：121 tick 的 observe、
逐帧和批量运行均与 Studio 最终场景一致（两圈目标比例移动 8 米），播放绑定一致，
捕获资源目录一致，映射变化拒绝且保留此前目录。编译 16.90 秒、测试 4.46 秒。
TypeScript、定向 Lint 通过，未执行全阶段门禁或发版。

原生挂点代码已接入相同根提取路径，尚未用根运动附件夹具独立验收；场景启停重基准、
碰撞组合及角色实际行走画面仍待补。P51-04 未验收，R8 23/30。
### 2026-09-19 P51-04 重定向根运动启停事务增量（未验收）

新增目标姿态重基准函数，将当前可见的循环内姿态与提取后的初始姿态作刚体差，
不重复应用历史循环位移。scene.mesh.root_motion 的 1.4 分支捕获源/目标/映射资源，
通过同一场景事务在启用/停用提取时调整角色变换；复用原变换有效性检查与欧拉角约定。

check-p51-retarget-root-rebase.ts 正式 MCP 流程通过，证据
artifacts/p51-retarget-root-rebase-PUDgHz：暂停在动作 tick 15，角色预先旋转 90°，
启用时角色按目标根位移补偿 1 米，启停前后世界根矩阵误差小于 1e-8；预览不写文件，
停用恢复角色位置，两个逆向提案按顺序应用后场景文件逐字恢复。
测试初次使用错误 MCP 回滚工具名及漏传提案散列，已改用 change.propose_rollback
和 expectedProposalHash；失败属于测试接线，未绕过回滚审批。
TypeScript、定向 Lint 和宿主 bundle 一致性通过；未重编译原生。

本次为正式场景事务和世界矩阵验证，尚未补此切换的真实 Inspector 点击/截图；
根运动碰撞、附件组合与 P51-04 综合审计继续。R8 保持 23/30，未发版或重启客户端。
### 2026-09-19 P51-04 重定向根运动薄墙碰撞增量（未验收）

扩展 check-p51-retarget-root-runtime.ts --wall，在通用体型夹具添加运动学箱体和 0.1 米
厚的静态墙。16 倍播放速度下每帧期望位移约 1.067 米，超过墙厚；扫掠约束仍将角色
中心停在起点前方 2.45 米，未穿墙。121 tick 内持续根运动不会越过墙面，47 tick 后
JSON 恢复的最终场景、派生快照及接触事件序列与连续运行精确一致；映射过期拒绝。

最终证据 artifacts/p51-retarget-root-runtime-YgZcvr。原生 Player 的 observe、逐帧、
批量结果均与 Studio 最终场景一致，接触事件序列精确一致；首次普通速度夹具
pzrmRG 也通过。原生首次编译 19.38 秒、测试 4.49 秒；16 倍夹具复用编译缓存，
准备 0.21 秒、测试 4.55 秒。TypeScript 和定向 Lint 通过。

本轮为运行时碰撞和恢复验收，未补墙体实际绘制/角色行走截图；附件、启停界面实际
点击和 P51-04 综合审计仍待完成。R8 23/30，未勾选新条目、未重启或发版。
### 2026-09-19 P51-04 重定向根运动附件组合增量（未验收）

扩展根运动运行时夹具 --sockets，保留通用机器人手部附件。121 tick 两圈角色移动
8 米时，附件矩阵平移也恰好增加 8 米，其他平移轴不变，未出现双重根位移；连续运行
与分段恢复的场景及渲染快照一致。证据 artifacts/p51-retarget-root-runtime-ief5YJ。
原生 observe/逐帧/批量场景与 Studio 一致，附件矩阵跨端误差 <1e-8；测试 4.60 秒。
该组合使用已有合成动作源与完整机器人目标，完整两体型资产的独立证据沿用此前记录。

复用真实绘制检查，摄像机按角色最终位置平移，避免走出取景范围。
artifacts/p51-ik-follow-render-zvL2Zr：Studio 附件可见差异 2181 像素通道，重建一致；
原生 renders_follow 通过（1.66 秒），两端截图已查看，灰色手部附件清晰可见。
文件名中的 IK 为历史命名，本夹具没有 IK 约束，不能声称本轮验证了 IK 组合。
TypeScript、定向 Lint 通过；原生均复用缓存，未重新编译。

该画面是最终姿态取景，不是连续行走录像；移动距离与挂点随动由固定 tick 运行时
证据证明。启停 Inspector 实际交互、约束组合与 P51-04 综合审计仍待完成。
R8 保持 23/30，未发版或重启用户客户端。
### 2026-09-19 P51-04 根运动 Inspector 实际启停增量（未验收）

新增 --root 隔离 Workbench 流程，复用比例变体与根轨道夹具，在动作位置 tick 15
暂停后实际点击启用、取消、确认、停用和撤销。预览/取消均不写场景；撤销停用后
场景原文精确恢复启用版；关闭重开工程后文件一致，模型可见位置一致。

证据 artifacts/p51-retarget-workbench-8eMMd7。为排除编辑器青色框和网格线影响，
画面断言提取琥珀色模型像素位置掩码，启用/停用/重开掩码精确一致；不宣称整个
编辑器截图逐像素一致。启用和重开截图已查看。构建 4.688 秒、交互 5.207 秒。
TypeScript、定向 Lint 通过，无产品 UI 布局变化，未重跑无关全阶段门禁。

首次夹具把 anchorTick 设成 15，而场景预览 tick 为 0，截图显示预期的早于基准拒绝；
现改为 Inspector 定位操作使用的 positionTick=15、anchorTick=0，保留渲染器校验，
未绕过时间约束。此项不声称已支持任意未来 anchor 的静态预览。
本轮补齐启停实际界面证据；IK 组合和 P51-04 综合审计继续。R8 23/30，未发版。
### 2026-09-19 P51-04 重定向、根运动、IK 与附件联合增量（未验收）

check-p51-retarget-root-runtime.ts 新增 --sockets --ik，目标骨架的双骨链约束在根运动
提取后应用，附件使用最终姿态。121 tick 角色移动 8 米；关闭 IK 的对照保持相同角色
位移，但附件矩阵发生变化，证明约束实际生效。连续与分段恢复的场景、快照一致。
证据 artifacts/p51-retarget-root-runtime-s55jxQ。原生 observe/逐帧/批量场景与 Studio
一致，附件矩阵误差 <1e-8，原生检查 5.50 秒，复用编译缓存。

两端实际绘制证据 artifacts/p51-ik-follow-render-bNqSTC：Studio 附件可见差异 1041
像素通道、重建精确一致；原生绘制与隐藏附件对照通过（1.76 秒）。两端截图均已查看，
机器人因机械双骨链约束倾斜，灰色手部附件随最终姿态。此夹具验证求解顺序与跨端
一致性，不是自然人体全身 IK 或游戏动画美术验收。TypeScript、定向 Lint 通过。

本增量补齐此前待验证的 IK 联合路径；下一步按 P51-04 要求逐项核对已有功能与证据，
补协议说明和最终缺口，综合审计前不增加验收数。R8 23/30，未发布或重启活跃客户端。
## 2026-09-19 P51-04 requirement-to-evidence audit — machine baseline passed

Scope: implement action retargeting and prove different-proportion skeletons share
motion, including shared commands/MCP, Studio/native runtime and rendering, normal
transaction boundaries, save/reopen and inverse rollback. Existing P47–P51 items
remain distinct; this audit does not count morph, LOD, release or owner acceptance.

| Requirement | Inspected implementation and evidence | Result |
| --- | --- | --- |
| Versioned semantic mapping, validation and exact sampling | animation-retarget.schema.json, retarget parser/core/profile; p51-retarget-profile-itTVqF analytic 61 frames, STEP/cubic, replay, three stale revisions; p51-native-retarget-Bh0kkJ 78 cases at 1e-8 | Passed |
| Real different-proportion skinned assets and provenance | animation-demo-robot-glb.ts + animation-proportioned-robot-glb.ts; p51-retarget-proportions-ili1Qg formal import/apply, five palette comparisons, reload; project docs/RETARGET_ASSET_ORIGIN.json | Passed |
| Shared/MCP preview, native approval, audit and rollback | retarget authoring/write registered in registry and server; p51-retarget-authoring-M9xBXt create/edit/stale rejection/exact inverse, approval authority/hash checked | Passed |
| Runtime target skin and independent donor clock | binding 1.4, immutable resource capture, project loader, script control; p51-retarget-runtime-BEy1Tp and BaWnau cross-end scene/replay/stale checks | Passed |
| Actual Studio/native GPU result | p51-retarget-viewport-qbUfo6 real two-proportion images, seek/rebuild, cross-renderer image threshold; screenshots inspected | Passed |
| Mapping editor and scene binding lifecycle | p51-retarget-workbench-gomzXT real preview/cancel/save/edit/explicit stale refresh/undo; project close/reopen exact scene and pixels; 960px and 150% controls/text geometry | Passed |
| Events follow donor timing | p49-event-dispatch-9WPZU1, 13 events over 181 ticks, controls/loop/restores and native tick/batch parity; formal MCP event binding | Passed |
| Root extraction, actor motion and lifecycle | root-runtime-D1cSJ4 8m across two loops plus native parity; root-rebase-PUDgHz rotated actor world-pose preservation/transaction inverse; workbench-8eMMd7 real Inspector toggle/reopen model masks | Passed |
| Collision and attachment composition | root-runtime-YgZcvr 16x speed thin-wall stop and 118 contacts; ief5YJ exactly-once attachment movement; native comparisons | Passed |
| Target IK after extraction, final sockets and rendering | root-runtime-s55jxQ with no-IK counterfactual, unchanged actor travel and changed socket; ik-follow-render-bNqSTC actual two-end images and reconstruction | Passed |
| Accurate discoverability/documentation | Updated capabilities remove obsolete unavailable rigging/retarget claim; real MCP p47-animation-mcp-eDMRHc passed; architecture 0026 defines 1.4 and boundaries | Passed |

Implementation/evidence files were inspected, including audit checks and actual
screenshots; fresh full suites were not repeated without a changed concern.
Latest changes passed TypeScript/targeted lint, and capability transport regression.

Known boundaries: one donor clip per 1.4 binding; automatic humanoid matching,
retargeted machine/layer graphs and friendly bone labels are absent. Uniform
positive rest scales only; sampled animated scales rejected. Kinematic axis-box
root collisions only. Some composition fixtures use a synthetic donor and complete
robot target; the separate complete two-proportion asset test proves that core
requirement. Actual draw frames are fixed-time observations, not owner gameplay
approval. Existing 2D blend-tree/freeform-canvas gaps remain disclosed.

Decision: P51-04 machine baseline passed. R8 becomes 24/30 (80%); next earliest
unfinished item is P51-05 morph targets and animation. P51 as a whole remains active;
owner acceptance and release have not occurred. The overall R8 Goal remains active.

## 2026-09-19 — P51-05 morph foundations (incomplete)

Added animation-morph schema 1.0 with explicit base mesh revision, semantic target
and vertex IDs, sparse position/normal/tangent deltas, and independent signed scalar
tracks. Deterministic sampling uses existing instance clocks and per-tick Hermite
tangents. Derived mesh deformation precedes skinning; tangent handedness is retained.
Resource admission rejects stale mesh revisions, duplicate channels/IDs, unknown
vertices, malformed keys and bounded-resource violations.

Evidence: artifacts/p51-morph-core-gjpF35/result.json checks 121 analytical frames,
STEP/LINEAR/CUBICSPLINE including overshoot, fractional speed, loop, pause/resume,
JSON restoration, direction normalization, immutable inputs and stable ID ordering.
artifacts/p51-morph-import-tLYjLR/result.json checks sparse binary deltas, two-target
cubic scalar layout, seconds-to-ticks tangent conversion, node/mesh/zero defaults,
and rejection of malformed binary and semantic mappings. Source fixtures pass the
existing animation source parser and include real TRS motion alongside expressions.

Existing P48 accessor regression passed (including 22 malformed inputs); TypeScript
and targeted lint passed. No broad phase gate, packaging or user-client restart.

These are core/adapter checks, not project import or actual rendering acceptance.
Existing source 1.1 requires nonempty TRS tracks; pure morph-only clips still need a
versioned protocol solution. Full import service, shared MCP authoring/approval/audit/
inverse, scene binding, browser/native deformation, actual expression observations
and save/reopen parity remain pending. P51-05 stays unchecked; R8 remains 24/30.

## 2026-09-19 — P51-05 pure morph clock and actual GLB import core

Animation source 1.2 now permits an empty pose-track array while preserving positive,
bounded clip duration and all source 1.1 skin binding semantics. This provides a
real clock for independent expression tracks without fabricating a TRS channel.
Old 1.0/1.1 shape rules are unchanged; explicit migration to 1.1 rejects downgrade
from 1.2. Versioned schemas are exposed by the shared discovery command.

Evidence: scripts/check-p51-morph-clock.ts passes fractional loop timing, unchanged
rest poses, expression weight sampling, serialization, legacy-version rejection and
downgrade prevention. Native animation_resource::tests::morph_clock_source12 passed;
incremental compilation 21.20s, test under 0.01s. This proves native clock/pose
compatibility, not native morph deformation or rendering.

artifacts/p51-morph-glb-f04Dan contains the original analytic GLB, admitted source
1.2, morph resource and result. Actual bytes pass hierarchy/skin/mesh/weight-channel
conversion. A 90-degree skinned triangle checks 61 frames against an analytical
answer, distinguishing morph-before-skin from incorrect post-skin displacement.
Missing or invalid explicit morph mappings fail rather than silently dropping data.

Existing import regression passed: p48-import-transaction-L9IUGm,
p48-snapshot-bUN7tE and p48-glb-gpu-ddSmtp. Existing source 1.1 migration/121 pose
samples/deformation/discovery regression, TypeScript and targeted lint also passed.

The core importer accepts explicit morph target IDs and returns converted morph
data. Automatic project identity reconciliation, persisted morph resources,
MCP editing/rollback, unskinned morph geometry, scene playback and both actual
renderers still need integration. No P51-05 acceptance increment or release.

## 2026-09-19 — P51-05 first project import transaction

Automatic GLB planning now creates morph-target identity candidates from semantic
geometry/deltas and names, carries expression channels in clip fingerprints and
persists assigned identities in the ordinary import snapshot. First resource import
adds revision-pinned animations/morphs/*.morph.json alongside source/model files.
animation.import.inspect returns addressable morph resource paths, IDs and hashes.

scripts/check-p51-morph-identity.ts swaps two targets and their scalar channels;
target IDs, clip ID, key IDs, defaults, vertex references and source remain identical.
No temporary GLB addressing survives in admitted source or morph resources.

artifacts/p51-morph-transaction-caYNkL/result.json proves actual MCP inspection is
read-only, stale staged bytes reject apply, native approval applies all import files,
the morph resource admits against the exact model hash, a fresh MCP process rebuilds
the snapshot, inverse rollback removes the import and restores manifest bytes, and
reapplication recreates exact morph bytes. Audit records were inspected: successful
apply records retain proposalHash, approvalHash and codex approval authority.

Existing import regression passed again after the project-planner changes:
p48-import-transaction-1DDVeY, p48-snapshot-TdMMnu, p48-glb-gpu-T1u185. TypeScript
and targeted lint passed. No release, broad phase suite or client restart.

Reimport involving morph resources currently rejects explicitly until semantic
three-way morph merge and live-resource guards are implemented. It must not reuse
the earlier model/TRS-only merge to overwrite local expression edits. MCP expression
editing, unskinned morphs, scene bindings, actual browser/native drawing and final
P51-05 acceptance remain pending. R8 remains 24/30; Goal active.

## 2026-09-19 — P51-05 shared MCP authoring and CPU query

Added animation.morph.preview and animation.morph.sample to shared discovery,
Studio registry and real Engine MCP transport; animation.morph.write is an ordinary
mutating ChangeSet command. Preview checks animation/model/morph hashes, stable
resource identity, mesh revision, vertex/track references and resource budgets.
The transaction retains animation and model inputs as unchanged guarded files.

artifacts/p51-morph-authoring-WSu3jb/result.json proves real MCP resource creation,
read-only preview, stale model rejection at apply, expression key and delta edits,
three stale input hashes rejected at sample, and exact inverse rollback of both
edit and creation. At tick 30, edited weight changes 0.5 to 1 and the selected
authoring vertex changes [1.5,0,0] to [1,2,0]. Undo restores sampled output and
original bytes. Source/model/imported expression remain byte-identical. All four
successful create/edit/undo apply records assert proposal hash, approval hash and
codex authority. TypeScript and targeted lint passed.

The query returns mesh-local authoring positions before skinning, not derived
corner normals/tangents or rendered acceptance. Capability discovery states that
scene binding, two-end morph rendering, unskinned geometry and three-way morph
reimport remain unfinished. P51-05 is not yet accepted; overall R8 Goal active.

## 2026-09-19 — P51-05 morph reimport three-way merge

Replaced the temporary blanket morph-reimport rejection with semantic merge of
targets, per-vertex deltas, tracks and keys. Each input is admitted against its own
source/model revision, then the merged resource pins the independently merged
model bytes. Reimport previews expose live morph hashes; commits require the exact
map and include morph resources in ordinary owned-file history and inverse rollback.
Removal still requires reference migration, matching existing identity policy.

artifacts/p51-morph-reimport-TzGkqs/result.json uses real MCP local editing,
upstream GLB default-weight change, explicit identity resolution and reimport.
Local key value 1.5 survives while incoming default weight 0.4 is applied. Competing
default edits yield a semantic /defaultWeight conflict without changing files.
Stale morph bytes reject apply. Fresh-process snapshot reconstruction succeeds;
inverse restores morph, model, source, descriptor and manifest exact bytes.

scripts/check-p51-morph-merge.ts additionally proves model-revision rebasing,
immutable inputs, local/upstream independent fields, precise conflict, new resource
admission, occupied destination, missing file, resource removal and ownership guards.
The planar geometry fixture updates its frame fingerprint after moving a vertex;
authored Z normals remain geometrically valid.

Existing import regression: p48-import-transaction-32DXqj,
p48-snapshot-SHLWJq and p48-glb-gpu-MJuy2N all passed. TypeScript/targeted lint
passed. Scene-bound morph playback, unskinned morph geometry, two actual renderers
and final visual acceptance remain pending. R8 remains 24/30; Goal active.

## 2026-09-19 — P51-05 render-corner deformation and two GPU computations

Added a compiled sparse-delta CPU stage for the existing 128-byte GPU skin input,
plus an independent native implementation. Repeated semantic vertices preserve
their separate render-corner normal/tangent frames. Morph position/normal/tangent
deltas precede skinning; normals and outline directions normalize, tangents are
orthogonalized to the changed normal, and tangent handedness is preserved.
Skin influences remain unchanged. WebGlSkinner accepts validated changing input
buffers, preserving GL state and rejecting influence replacement.

artifacts/p51-morph-gpu-xRKGFa/fixture.json and result.json cover 65 weights including
negative and greater-than-one values. The analytical 90-degree rotation checks all
16 GPU output fields for three corners, two sharing one semantic ID across a seam.
Real hidden Electron WebGL2 passed on Intel Iris Xe / ANGLE D3D11, including reset,
disposal/reconstruction, malformed inputs, immutable base data and state restoration.
Native animation_morph::tests::morph_corner_gpu_parity passed the same fixture:
independent corner results within 1e-6 and actual wgpu skin output within 2e-5.
Native incremental build 24.96s; test 0.63s. An initial test-only mapped-buffer API
type mismatch was corrected before the passing run.

Existing packet and WebGL regressions passed: p48-gpu-packet-L0QY1Q and
p48-webgl-skinning-YNRkK9 (3 samples, 4 frame cases, 8 influences, state/disposal).
TypeScript and targeted lint passed. CPU morph processing is not represented as a
GPU morph shader or completed performance acceptance. These are actual GPU buffer
computations, not rendered model screenshots. Scene binding, resource loading,
unskinned geometry and final visual observations are still pending; R8 stays 24/30.

### 2026-09-19 P51-05 未蒙皮 GLB 导入增量（未验收）

GLB 导入器与资源计划现将未蒙皮 primitive 保存为 AnimationSource 1.3 的
mesh-binding，保留节点、稳定顶点、变形目标和权重轨道；生成可编辑模型，
不创建虚拟骨架。导入源的局部坐标对应 identity bindMatrix，变形后应用节点世界矩阵。
重导入身份映射、源表语义合并及 morph 三方合并已支持 meshes；保留最高兼容协议版本。

证据 artifacts/p51-unskinned-glb-3C50LY：61 帧独立解析值、父节点旋转、
稳定身份重建、可编辑模型链接，以及上游默认值和本地关键帧合并/冲突保护。
该三方合并检查为共享核心检查，不代表未蒙皮编辑命令或完整重导入 MCP 已验收。
artifacts/p51-morph-transaction-gkKY9p：真实 MCP 导入预览、过期拒绝、应用、
新进程读取、精确逆操作及重新应用；metadata 使用 meshBindingId，不伪装为 skinId。
蒙皮回归 artifacts/p51-morph-glb-PVRfbm 通过；TypeScript 与定向 Lint 通过。

场景绑定、脚本控制、Studio/原生实际绘制及未蒙皮编辑命令仍待接通。
本增量不是画面验收；P51-05 保持未完成，R8 24/30，无发版或活跃客户端重启。

### 2026-09-19 P51-05 未蒙皮变形编辑与重导入 MCP 增量（未验收）

animation.morph.preview/sample/write 现接收 skinId 或 meshBindingId，严格二选一，
并通过对应模型顶点绑定验证资源。采样仍明确返回节点变换前的模型局部位置。
错误绑定、缺少绑定、同时提供两种绑定均拒绝；保留源/模型/变形文件版本钉住。

artifacts/p51-morph-authoring-pJoGTU：真实 MCP 新建、修改关键帧与顶点增量、
解析位置对照、过期拒绝、审批审计及两次精确逆操作通过。
artifacts/p51-morph-reimport-Wut9if：真实 MCP 保留本地关键帧并合并上游默认值，
显式身份冲突解决、同字段冲突保护、过期拒绝、新进程重建与精确逆操作通过。
这补齐上一增量仅验证共享三方合并核心的限制。TypeScript、定向 Lint 通过。

场景播放尚未接通：当前场景绑定解析与加载仍要求 skinId，需要独立版本的节点网格
绑定及相应共享运行时、Studio/原生绘制路径。不得将本增量当成场景/画面验收。
P51-05 未完成，R8 保持 24/30；未发布或重启用户客户端。

### 2026-09-19 P51-05 节点网格绑定加载与采样基础（未验收）

新增独立 1.5 节点绑定类型/纯解析器（meshBindingId，非 skinId）及项目加载器。
加载已注册可编辑模型、材质依赖和可选变形资源；采样顺序为局部变形、部件矩阵、
节点世界矩阵乘绑定矩阵。模型顶点位置查询不伪造绘制用的法线/切线。
固定 tick 采样不读文件；调用方可检查所有版本守卫。返回元数据与内部采样数据隔离。

artifacts/p51-node-binding-Rc34iB：61 帧独立解析值、负权重覆盖、JSON 重建一致，
错误资源及 6 类非法绑定拒绝；四种资源改动触发过期检查。
额外修改部件平移并加入父节点平移轨道，tick 30 的预期点 (1,3.5,0) 通过，
证明部件变换与动态节点变换次序正确。TypeScript 与定向 Lint 通过。

这是共享资源加载与采样基础，尚未接入场景 JSON admission、脚本宿主或绘制入口；
不代表用户现已能从场景 UI 使用 1.5 绑定，也不代表原生或画面验收。
下一步接场景事务/运行时捕获，然后接 Studio 与原生绘制。R8 24/30，未发布。

### 2026-09-19 P51-05 节点绑定场景事务与脚本宿主增量（未验收）

scene.mesh.animation / scene.animation.control 接受独立 1.5 meshBindingId，
验证源、模型链接与实例唯一性。场景可绑定普通 morph 资源；捕获校验使用节点网格
身份且包括资产清单守卫。投影协议能保留该绑定，脚本宿主加载同一纯解析器并支持
固定 tick 播放控制与变形权重覆盖。状态机扫描器正确跳过已校验的节点绑定。

artifacts/p51-node-scene-L8BWX7：真实 MCP 预览不写入、绑定动画/变形、tick 30
暂停、逐项精确逆操作；错误捕获身份拒绝。脚本 tick 10 暂停、20 恢复、30 设负权重，
61 帧与 30+31 分段 JSON 恢复场景及投影一致；最终 positionTick=10、anchorTick=20、
playing=true，权重=-0.5。原有蒙皮控制回归 artifacts/p51-morph-runtime-SEfXYF 通过。
脚本宿主增量编译 2.14 秒（格式同步后 1.35 秒）；TypeScript 与定向 Lint 通过。

注意：脚本宿主验证不是原生 Player 绘制验证。Studio GPU 资源与原生绘制尚未接通；
当前 GPU 入口对新绑定明确报告 ANIMATION_NODE_DRAW_PENDING，不能声称场景已经可见播放。
节点绑定的无 morph 资源捕获闭包、层/状态机组合也仍需后续综合验证。
P51-05 未完成，R8 保持 24/30；文档看板同步，无发布或活跃客户端重启。

### 2026-09-19 P51-05 未蒙皮 Studio 实际绘制增量（未验收）

资源 worker/请求/缓存接入 1.5 节点绑定，校验发布 GLB 与可编辑模型来源。
节点网格角点复用变形载体，关节/权重槽为零且不参与蒙皮；没有创建虚拟骨架。
新增独立节点帧变换及 drawable 私有缓冲，计算逆转置法线、正交切线及反射手性。
当前节点变换为 CPU 计算后上传 GPU 绘制，不宣称 GPU 节点计算或已达 P52 性能指标。
移除了此前 ANIMATION_NODE_DRAW_PENDING；骨骼约束/根运动组合仍显式拒绝。

artifacts/p51-morph-viewport-431hzk：隔离 Electron 实际 WebGL 绘制，带父子部件
变换和阵列的两个未蒙皮三角网格，17,995 像素通道变化；seek、覆盖、资源释放重建
画面精确一致，过期 morph 拒绝。两张截图已查看，确有几何变化；这是技术夹具，
不是正式表情资产或自然角色动画验收。原有蒙皮绘制回归 p51-morph-viewport-lGD6tT 通过。
check-p51-node-corners.ts：独立解析位置、非均匀缩放法线、切线、反射手性、
输入不变与非法数据通过（测试修正正负零比较）；动画资源缓存回归、TypeScript、
定向 Lint 通过。没有全量发布构建，没有重启用户活跃客户端。

原生 Player 节点绑定/绘制、无 morph 资源闭包、层/状态机组合、完整工作台入口及
正式表情资产仍待完成。R8 保持 24/30，P51-05 不增加验收数。

### 2026-09-19 P51-05 原生节点网格绘制与恢复增量（未验收）

原生 Player 通过独立 1.5 路径验证节点绑定、资产注册、可编辑模型身份与完整顶点表、
发布 GLB 来源和变形文件。使用真实角点数据做变形及节点矩阵变换，法线逆转置、切线
正交化并保留反射手性，然后上传绘制；不建立虚拟蒙皮。矩阵退化判断已与共享相对阈值一致。
原生 morph 资源捕获接入节点网格身份；脚本使用同一节点控制解析器。

artifacts/p51-morph-viewport-431hzk/native-result.json：实际原生绘制改变 5,885 像素，
seek、权重覆盖与重建精确一致，过期资源拒绝；与 Studio 平均像素通道误差最大
0.035111，差值大于 2 的通道占比最大 0.001168。两端 rest/motion 截图已查看。
首次编译 24.61 秒/绘制测试 4.51 秒；矩阵判定修正后编译 11.86 秒/测试 4.54 秒。
原有蒙皮实际绘制回归 p51-morph-viewport-lGD6tT 通过（缓存构建，测试 4.60 秒）。

artifacts/p51-node-scene-0HBSps：共享捕获与原生捕获资源相同，改错 modelHash 拒绝；
原生 61 tick observe、批量、逐帧及 30+31 JSON 恢复一致，场景动画与 morph 绑定同
Studio；native-runtime-result.json 通过，运行测试 0.25 秒。TypeScript/定向 Lint 通过。
这些是原生开发夹具验证，未打包、安装、发布或重启活跃客户端。

完整工作台选择/编辑入口、无 morph 脚本资源闭包、层/状态机组合、正式表情资产及
综合 P51-05 验收仍待完成。CPU 变形/节点变换不代表 P52 性能验收。R8 保持 24/30。

### 2026-09-19 P51-05 无表情节点动画资源闭包（未验收）

animationSources 对含节点网格的源新增 nodeMeshes 注册模型/部件/源文件版本目录及
nodeManifestHash。共享与原生读取都校验资产注册、模型身份及完整顶点库存，限制
读取字节数；同一源的后续实例仍逐个校验绑定，不能利用缓存绕过错误网格检查。
脚本控制、输出投影与 Studio 回收输出均对照捕获目录，覆盖没有 morph 的节点动画。

artifacts/p51-node-capture-DtTTwZ：无 morph 的 61 帧及 30+31 恢复一致；模型过期拒绝，
资产清单变化改变执行版本；合法网格赋值脚本可运行，相同脚本替换为错误网格被宿主拒绝。
纯校验器明确返回 NODE_CAPTURE 错误；宿主顶层异常目前只返回通用 SCRIPT_HOST_FAILED，
因此该负例同时保留合法脚本对照，不声称用户已获得详细错误提示。
native-capture-result.json：两端目录完全一致、错误网格及过期模型拒绝（编译 27.30 秒，
测试 0.01 秒）。native-runtime-result.json：原生 observe/批量/逐帧/分段恢复与共享
场景和绑定一致，测试 0.18 秒；格式同步后的增量编译 6.51 秒。
蒙皮 morph 控制回归 p51-morph-runtime-bnFLqk、TypeScript 和定向 Lint 通过。

本轮补齐无 morph 脚本资源闭包；工作台入口、节点层/状态机组合、正式表情资产及
P51-05 综合验收继续。R8 保持 24/30；未打包发布或重启活跃客户端。

### 2026-09-19 P51-05 节点网格编辑入口（增量，未综合验收）

AnimationMorphEditor 支持蒙皮与未蒙皮网格，按绑定种类提交 skinId 或 meshBindingId，
读取对应模型修订与顶点库存。场景可读取、预览、确认节点动画绑定及定位播放，刷新表情
版本时保留播放状态和权重。节点绑定暂不提供未接通的状态机、IK、根运动及骨骼重定向。

证据 artifacts/p51-morph-editor-z2V83b/result.json：隔离 Electron 的真实事务在 100%/150%
缩放均通过，耗时 10.38/9.88 秒；覆盖绑定/定位保存、取消和精确逆事务，以及变形资源和
目标创建、关键帧编辑、目标迁移、保存重开、撤销重做。场景及新建资源截图已查看。
已有蒙皮回归 artifacts/p51-morph-editor-d7XUww 同样通过（9.39/7.91 秒）。
TypeScript 与定向 Lint 通过。首次新增绑定检查因夹具未选择动画源超时，修正操作后通过；
不将该超时归因于 Studio 卡死。

这是隔离组件与真实事务的验证，完整 Workbench 的节点网格操作仍需验证。节点层/状态机
组合、完整表情资产及 P51-05 综合验收继续；R8 保持 24/30，未发布或重启活跃客户端。


### 2026-09-19 P51-05 节点 Workbench 闭环与 CSP 修复

完整客户端首次加载暴露 animation-node-mesh 引入 Ajv 动态编译，违反 renderer CSP 而空白。
现将纯采样拆至 animation-node-mesh-sampling，渲染器仅依赖纯采样；共享入口仍执行完整实例
验证，CSP 未放宽。隔离组件没有覆盖此依赖路径，不能替代完整客户端启动检查。

artifacts/p51-morph-workbench-qBRhli/app/artifacts/p36-model-document-ui-nUZJYz：
真实 Workbench 完成节点网格变形编辑、创建、发现、绑定刷新、目标迁移、预览取消、
多文件精确撤销重做和项目关闭重开。新建资源初始没有轨道，因此测试通过编辑器新增
0/30 tick 两帧后再定位；几何轮廓变化 6,770 像素，重开后轮廓精确一致，截图已查看。
隔离构建 4.51 秒，完整交互 25.42 秒；100%/150% 面板几何和字体检查通过。
这是无灯光技术三角形资产，不能作为完整表情质量验收。
解析源回归 p51-unskinned-source-FvSpSc、61 帧/恢复/过期保护 p51-node-binding-oTXz2H、
TypeScript 与定向 Lint 通过。节点层/状态机组合、完整表情资产与 P51-05 综合验收待续。
R8 24/30，未打包、安装、发布或重启活跃客户端。


### 2026-09-19 P51-05 节点分层共享采样基础（未接通场景）

节点网格现在可消费已完成混合的节点姿态，沿原层级计算 world × bindMatrix。
新增内部 sampleAnimationNodeLayers，在同一层实例 checkpoint 上采样节点姿态与表情权重，
保留覆盖/附加语义、显式节点遮罩及独立叶片段时钟；不伪造骨架或权重。
该函数尚未接入场景绑定、脚本捕获、UI 或原生 Player，不标记组合验收完成。

scripts/check-p51-node-layers.ts 对共享标准夹具执行覆盖/附加、全量/父节点遮罩四组合，
每组 61 tick；独立公式验证父级位移、子级缩放、表情顶点叠加后的最终位置。
附加缩放按现有乘法规则，遮罩只影响明确节点且不隐式包含表情。
证据 artifacts/p51-node-layers-Nd6I7Y：244 时刻解析位置、逐帧/批量一致、JSON 恢复、
输入未修改及错误资源拒绝通过。单片段回归 p51-unskinned-source-OmuDba 通过。
TypeScript 和定向 Lint 通过。R8 保持 24/30；后续接通节点组合运行闭环及完整表情资产。


### 2026-09-19 P51-05 节点层绑定加载基础（尚未开放场景命令）

新增内部 1.6.0 节点层绑定类型与纯结构解析器，使用 meshBindingId 和完整 layerStack
checkpoint，不借用 skinId 或单片段状态。项目加载器检查源/层修订、模型注册与顶点库存、
模型部件变换及表情依赖；采样先变形，再模型部件变换，再最终节点矩阵。
返回元数据隔离内部采样状态，只允许在 checkpoint tick 采样，所有读取受路径及预算保护。

artifacts/p51-node-layer-binding-fuLncA/result.json：五档覆盖权重符合单片段端点插值，
JSON 恢复精确一致，修改返回的层定义/参数不影响采样；错误网格、路径穿越、多余单片段
字段、丢失叶时钟及错误采样 tick 均拒绝。源、层、模型、表情与资产清单五类修改触发
assertCurrent 失败，恢复文件后重新有效。检查约 1.16 秒，TypeScript/定向 Lint 通过。

目前只有内部协议与资源加载；场景 JSON Schema/命令、MCP、脚本捕获、Studio 和原生
运行分发尚未注册 1.6.0，不宣称节点层运行闭环完成。P51-05 及 R8 仍为 24/30，未发布。


### 2026-09-19 P51-05 节点层场景/MCP 事务（运行分发待续）

共享 scene.mesh.animation schema 新增 1.6.0 节点层分支，要求 meshBindingId 与完整
layerStack checkpoint。编写服务校验层修订、叶时钟、节点模型依赖、既有表情与实例唯一性；
scene.animation.control 使用层控制更新各叶时钟，scene.mesh.morph 可校验并保存该绑定的
表情权重。原 1.2 蒙皮层保留；animation.describe 中层 schema 提取改为显式字段判别。

artifacts/p51-node-layer-scene-sY1l5P：真实 stdio MCP 绑定、定位 30 tick、负表情覆盖，
预览不写盘，变更应用后读回一致；绑定/控制/表情三种逆事务均逐字节恢复。
单片段节点场景回归 artifacts/p51-node-scene-JgYXmA 通过，含原脚本捕获与恢复。
TypeScript 与定向 Lint 通过。测试最初误用不存在的 change.revert，已改为真实
change.propose_rollback + change.apply，不更改审批语义。

目前 1.6.0 已可通过编写事务保存，脚本捕获与执行、Studio 绘制和原生 Player 分发尚待
接通，UI 仍不提供节点层选项；不将此增量视为节点分层运行验收。R8 保持 24/30，未发布。


### 2026-09-19 P51-05 节点层脚本宿主与恢复（Player 绘制待续）

共享资源捕获、场景输出验证及渲染快照协议识别 1.6.0。nodeMeshes 目录校验绑定的
模型身份、动画源版本及叶片段引用；层定义与 checkpoint 按原层资源规则验证。
QuickJS 宿主嵌入纯节点层解析器，推进完整层状态，支持参数、整体播放控制、单叶控制和
表情权重覆盖；叶控制使用节点实例协议，不伪造蒙皮/描述符。

artifacts/p51-node-layer-runtime-muoXMR：真实编译脚本及 Rust 脚本宿主执行 61 tick，
tick 5 改层参数、10 暂停、20 继续、30 负表情覆盖、40 单叶 seek；连续运行与 JSON
保存恢复 30+31 的场景和渲染快照完全一致。最终层 tick=60，参数=0.75，
被定位叶 positionTick=15/anchorTick=40；共享资源加载可采样最终状态。
错误网格/源版本捕获校验拒绝。初次测试缺少 3D 能力声明，补齐夹具声明后通过。
旧蒙皮附加层脚本/表情/61 帧恢复回归 artifacts/p51-morph-runtime-V8nYo5 通过。
宿主增量编译 2.03 秒，节点检查约 1.94 秒，旧层回归 6.58 秒；TypeScript/Lint 通过。

Studio 资源目标类型与缓存键已识别节点层，但绘制仍显式 ANIMATION_NODE_LAYER_DRAW_PENDING；
预览后端、原生 Player 的资源捕获/运行/绘制及 UI 继续接通。此证据是脚本宿主执行，
不能代替独立 Player 验收。R8 保持 24/30，无打包发布或活跃客户端重启。


### 2026-09-19 P51-05 Studio 节点分层实际绘制

预览请求识别 1.6.0，使用节点网格包和完整层定义，加入层文件版本 receipt。
WebGL 使用最终分层节点姿态计算 world × bindMatrix，按相同 checkpoint 混合表情；
移除 ANIMATION_NODE_LAYER_DRAW_PENDING，保留错误时刻/版本及不支持骨骼附加功能的拒绝。

artifacts/p51-morph-machine-viewport-UeGTw3：实际 WebGL 混合表情与显式权重逐像素相同，
释放重建相同，错误 checkpoint tick 拒绝。浏览器夹具增加节点位移轨道，混合姿态与按
独立时钟公式设置的静态姿态逐像素相同，移动改变 47,187 个通道；复原后原画面一致。
该节点轨道只注入隔离 renderer 测试数据，不声称通过编辑事务或原生读取了此轨道。
blend/node-motion 截图已查看，为技术三角形夹具。
夹具采用 script-src self 的 CSP，无 unsafe-eval；节点测试 1.46 秒，旧蒙皮附加层
实际绘制回归 artifacts/p51-morph-machine-viewport-RfFeNT 通过（1.85 秒）。
TypeScript/定向 Lint 通过。

原生 Player 1.6.0 资源捕获/运行/绘制、节点层 UI 及完整资产验收继续，R8 24/30。
未打包、发布或重启活跃客户端。


### 2026-09-19 P51-05 原生节点层资源、运行与绘制

原生资源捕获识别 1.6.0 并验证节点模型身份、层资源与完整 checkpoint；表情捕获支持
节点层并以层状态验证采样。原生节点绘制读取版本化层定义，消费最终节点姿态和表情权重，
再做部件变换/节点变换及法线切线处理；不引入蒙皮或合成骨架。严格拒绝混合播放字段、
多余层资源字段、错误时刻、版本和不支持的骨骼附加功能。

artifacts/p51-node-layer-runtime-31T5Jq/native-runtime-result.json：原生 observe、61 tick
批量/逐帧、30+31 JSON 恢复与共享场景/绑定一致，编译 20.60 秒、测试 0.44 秒。
artifacts/p51-morph-machine-viewport-UeGTw3/native-result.json：混合/显式表情/重建一致，
错误 checkpoint 拒绝；首轮绘制编译 22.08 秒、测试 2.97 秒。
artifacts/p51-morph-machine-viewport-quRiUL：复制测试项目并在动画源文件中加入节点位移，
更新夹具绑定的源版本后，由两端真实资源读取和绘制。原生与 WebGL blend/zero/one
平均通道差最大 0.035993，差值大于 2 的占比最大 0.001180；两端 blend 截图已查看。
这仍是隔离技术资产构造，不声称该轨道由 UI/MCP 创建。严格字段修正后编译 22.87 秒，
绘制测试 3.06 秒；旧节点单片段绘制回归 431hzk 通过（缓存构建，测试 4.51 秒）。
TypeScript/定向 Lint 通过。

节点层 UI/完整 Workbench 操作、节点状态机组合与完整表情资产继续；P51-05 未综合验收，
R8 保持 24/30。此为原生开发测试，不是独立发布包交付，未安装/发布/重启活跃客户端。


### 2026-09-20 P51-05 节点层 UI 与 Workbench 闭环

场景动画选择支持节点层栈，提交 1.6.0 完整 checkpoint；参数与全部片段播放/暂停复用
现有层面板及共享事务。节点表情刷新正确读取 nodeMeshes；骨骼约束/根运动/重定向继续
隐藏，尚未接通的节点状态机选项不显示。保持既有紧凑表单样式与原生确认/撤销流程。

artifacts/p51-morph-editor-v3FvFk：100%/150% 隔离组件真实事务验证节点层新绑定、
参数保存、播放全部片段、取消不写盘与精确逆事务，表情编辑/创建/迁移及恢复均通过，
用时 11.05/9.56 秒。旧节点单片段回归 eCF1bf 通过（10.49/9.34 秒）。
artifacts/p51-morph-workbench-qmprRj/app/artifacts/p36-model-document-ui-7lIODq：
完整工作台编辑/创建/迁移表情、刷新场景、添加关键帧、参数改为 0.75、实际绘制及项目
关闭重开通过。几何轮廓变化 1,715 像素，重开后轮廓精确一致；组件和重开截图已查看。
隔离构建 4.50 秒、完整交互 25.05 秒；100%/150% 面板几何/字体检查通过。
TypeScript/定向 Lint 通过。仍是技术三角形夹具，不代表完整表情资产质量验收。

节点状态机组合、完整资产及 P51-05 综合验收继续，R8 保持 24/30。未发布/安装或
重启活跃客户端。


### 2026-09-20 节点状态机采样与资源加载（未验收）

新增共享 sampleAnimationNodeMachine，最终节点姿态与 morph 权重使用同一状态机 checkpoint 和交叉淡入淡出时钟；没有构造虚拟骨架。333 个解析时刻覆盖 0/12/30 tick 过渡、无轨道默认值、进入/退出、过渡内 JSON 恢复继续、无表情采样和资源身份错误。证据 artifacts/p51-node-machine-FTkn8m/result.json。

内部 1.7.0 节点绑定保留 meshBindingId 和完整 machine 状态；纯结构入口与宿主源依赖校验分离。项目加载验证源/状态机哈希、注册模型和完整顶点、表情版本；返回元数据隔离，采样只接受 checkpoint tick。真实项目文件的过渡中点与两个独立片段端点均值一致，JSON 恢复一致，错误过渡时长/网格/额外 skinId/越界路径拒绝，源/资产清单/模型/状态机/表情五类变更使守卫失败。证据 artifacts/p51-node-machine-binding-XNomQ9/result.json。

类型检查（3.54 秒）及定向 lint 通过；资源加载测试约 1.5 秒（含格式化）。尚未注册场景协议、MCP、脚本宿主、Studio/原生 Player 分发和 UI，不代表端到端节点状态机完成；完整表情资产和 P51-05 综合验收仍待完成。R8 保持 24/30，无打包发布或活跃客户端重启。

### 2026-09-20 节点状态机场景与 MCP 事务（未验收）

共享 scene.mesh.animation schema 注册 1.7 节点状态机，场景命令加载完整机器 checkpoint 与模型/表情依赖，并按 machine.state.instanceId 检查实例唯一性。scene.mesh.morph 接受节点机器的 meshBindingId。参数通过更新完整绑定提交，沿用机器状态的严格校验；scene.animation.control 对状态机仍明确要求参数控制，不能直接 seek 破坏过渡时钟。

真实 stdio MCP 证据 artifacts/p51-node-machine-scene-GQnvIN/result.json：绑定、参数更改和负表情覆盖的预览不落盘，应用后读回一致，分别逆事务后场景文本精确恢复。错误过渡时长和过期机器哈希在预览阶段拒绝，场景不变。旧节点层绑定/控制/表情逆事务回归 artifacts/p51-node-layer-scene-W7iNM4/result.json 通过。TypeScript 与定向 lint 通过（合计约 4.2 秒），未编译 Player。

仅场景事务完成；脚本资源捕获、运行、Studio/原生 Player 绘制和 UI 尚未分发 1.7，完整表情资产及 P51-05 综合验收待续。R8 24/30，未打包发布或重启活跃客户端。

### 2026-09-20 节点状态机脚本与 Studio 绘制（未验收）

脚本资源捕获、运行快照/投影与表情捕获支持 1.7。每个节点机器校验 sourceHash、注册网格及过渡两端片段；机器定义和 checkpoint 仍由完整源依赖校验。真实脚本宿主沿用 setAnimationParameters，按固定 tick 推进；单片段控制拒绝机器绑定。

artifacts/p51-node-machine-runtime-zcJ00r/result.json 验证 61 tick 连续运行与 15+46 tick 过渡内 JSON 恢复的场景/快照精确一致、参数触发到 state:b、负表情覆盖和捕获资源错误拒绝。生成 native-runtime.json 供原生运行验证，但本轮没有执行原生 Player 测试。

Studio 资源 worker、请求解析、缓存键、资源回执及 WebGL 节点绘制接入机器 definition/checkpoint；源与机器版本和绘制 tick 一致后，最终混合姿态驱动节点网格，表情采用同一机器时钟。artifacts/p51-morph-machine-viewport-bGKZQH/result.json 使用过渡中快照和项目文件中的节点位移轨道；实际表情混合与显式权重画面相同、区别于两个端点，释放重建一致，错误 tick 拒绝。blend.png 已查看，仍是技术三角形，不宣称完整表情资产通过。

旧节点层脚本回归 hQ4e9B、旧蒙皮机器 tolYPO 通过；TypeScript 与定向 lint 通过。宿主单次编译约 1.9 秒，节点脚本测试约 1.9 秒，WebGL 检查约 1.6 秒。原生 Player 捕获/运行/绘制、UI 操作和完整表情资产及 P51-05 综合验收仍待完成。R8 24/30，无打包发布或活跃客户端重启。

### 2026-09-20 节点状态机原生 Player（未验收）

原生 source/machine/morph 资源捕获接入 1.7 节点机器；共享原生 read_node 严格校验五字段绑定、四字段机器资源，检查定义/源哈希并恢复完整状态。节点模型仍使用注册 meshBindingId，无虚拟骨架。绘制先采样机器最终姿态和表情，再按节点世界矩阵乘绑定矩阵转换几何与法线/切线，保持已有模型与发布来源验证。

artifacts/p51-node-machine-runtime-gxCs0Y/native-runtime-result.json：61 tick observe/批量/逐步一致，15 tick（过渡中）序列化恢复后继续 46 tick 精确一致；场景和动画/表情快照与共享宿主一致。测试 0.38 秒，复用编译。恢复验证器现在读取 fixture.restoreTick，旧夹具默认 30 不变。

artifacts/p51-morph-machine-viewport-bGKZQH/native-result.json：过渡中节点位移与表情的两端实际绘制通过，blend/zero/one 平均通道误差 0.029202/0.026887/0.035757，通道差大于 2 的最大占比 0.0011662；阈值分别 0.1 和 0.005。显式权重覆盖与资源重建精确一致，错误 tick、源/机器哈希、网格身份、过渡时长和额外 skinId 均拒绝。native-blend.png 已查看。首次编译 22.24 秒，实际绘制测试 5.01 秒。

旧节点层 31T5Jq 运行恢复回归（0.43 秒）、quRiUL 实际绘制回归（3.00 秒）通过，均复用编译；TypeScript 与定向 lint 通过。本轮未打包或重启用户客户端。仍为技术几何夹具；UI 机器操作、完整表情资产与 P51-05 综合验收待续，R8 24/30。

### 2026-09-20 节点状态机 UI 与 Workbench（未验收）

SceneAnimationEditor 对节点开放机器选择，使用 animation.machine.sample 的入口 checkpoint 提交 1.7 绑定；参数面板共用布尔/数字编辑并提交完整状态。SceneAnimationMorph 接受节点机器，骨骼专用控件不显示。保持现有 Midnight Workshop 组件和样式，没有新增视觉语言。

artifacts/p51-morph-editor-55UXBk/result.json 验证 100%/150% 下节点机器选择、入口绑定、参数预览取消/应用/精确逆操作，沿用表情资源编辑/创建/迁移/绑定的真实事务检查；分别约 10.34/9.24 秒。scene-1.png 已查看。旧节点分层 UI 回归 artifacts/p51-morph-editor-JEHOu8 通过（10.90/9.88 秒）。

artifacts/p51-morph-workbench-DnRV3I/app/artifacts/p36-model-document-ui-1UoUpK/morph-workbench.json：完整 Workbench 中参数保存后关闭项目重开，场景文本和参数值精确一致；表情编辑/创建/文件发现/迁移/跨文件逆事务及重开均通过。隔离构建 5.04 秒，交互 18.37 秒。100%/150% 变形面板无横向溢出。这里验证参数持久化；静态编辑态不推进机器，不把参数改变本身声明为运动像素证据。两端过渡运行和实际绘制证据见前一条。

类型检查与定向 lint 通过。未打包发布或重启用户客户端。完整表情资产与 P51-05 综合验收仍待完成，R8 保持 24/30。

### 2026-09-20 原创完整表情资产与导入修复（未验收）

新增可重建的通用风格化头像与来源记录，详见 docs/testing/P51-EXPRESSION-ASSET.md。最终来源 ZTGW5J，真实 MCP 导入/回滚/重新应用 Fn8Y0T，两端绘制及捕获 jVMTq3。所有三表情截图已检查，口唇初版遮挡已修正。资源加载、定位、覆盖、重建与失效拒绝通过；原生表情绘制测试 11.30 秒，目录捕获 0.86 秒，使用同次编译。构建 21.04 秒与测试分开记录。

密集几何暴露 planAnimationGlb 在每个顶点重复 digest(content) 的二次复杂度，现缓存部件内容哈希，不改变身份算法；直接诊断同一输入 56.780 秒降至 3.599 秒。旧身份映射检查（重排/冲突/显式修正/删除）通过。模型解析允许 16,000,000 字节，而动画依赖读取只有 4 MiB，实际约 9 MiB 头像无法运行；新增按模型路径取既有模型协议预算的共享函数，节点层/机器/源加载、脚本目录和场景依赖均使用，原生节点捕获同步，64 MiB 累计读取约束保留。真实完整模型两端捕获相同，错误网格/过期源拒绝。源动画等非模型预算不提高。

定向 lint、TypeScript、旧 GLB 采样 oBzE4r、节点机器加载 Q2oZuV 通过。首次资产过密触发 MODEL_SOURCE_BUDGET，保留 --dense 压力生成入口；正式资产按部位分配细分，并保留全部目标、五官与方向通道。默认纹理采样器用于固定调色板 texel 中心；自定义 sampler 导入持久化不在本轮伪称已支持。

完整资产 MCP 修正与项目重开组合、P51-05 综合审计仍待完成，R8 保持 24/30。未打包发布或重启活跃客户端。


2026-09-20 完整头像编辑组合：修复工作区模型读取与引用扫描的 4 MiB 旧限制，统一遵循模型 16,000,000 字节预算；引用扫描总预算与失败拒绝保持不变。时间轴接受动画源 1.2/1.3。完整头像 MCP 编辑、采样、原生审批审计及精确逆事务通过 artifacts/p51-morph-authoring-4YGGoJ。Workbench QHHjmY 已通过编辑、刷新、创建删除恢复、目标迁移与项目重开，但最终定位画面断言失败；截图显示头像裁切，旧黑色轮廓判定不适用于彩色头像，取景和断言需修正后重跑，不能记作完整通过。TypeScript 与定向 Lint 通过。R8 保持 24/30，未发布。


## 2026-09-20 — P51-05 machine baseline acceptance

Requirement: morph targets and animation, shared MCP correction, reversible writes,
Studio/native Player agreement, deterministic playback and project reopening with a
sourced complete face asset. The following evidence is complementary: analytic
fixtures prove transforms and edge cases; the complete head proves the asset path.

| Requirement | Inspected authoritative evidence under artifacts/ | Result |
| --- | --- | --- |
| Versioned sparse position/normal/tangent channels, interpolation, signed weights, deterministic clocks | p51-morph-core-gjpF35/result.json (121 frames); p51-morph-import-tLYjLR/result.json; schemas and sampling implementation | Passed |
| Morph before skin and render-corner seams/directions | p51-morph-gpu-xRKGFa/result.json (65 GPU samples); p51-morph-viewport-5ZXOmY/native-result.json (9868 changed pixels, seek/override/rebuild exact) | Passed |
| Original complete face and actual three expressions | p51-expression-head-ZTGW5J/provenance.json; p51-morph-transaction-Fn8Y0T/result.json; p51-morph-viewport-jVMTq3/native-result.json and native-capture-result.json | Passed |
| Native approval, correction, validation, audit, inverse | p51-morph-authoring-4YGGoJ/result.json and check-p51-morph-authoring.ts assertions | Passed |
| Local/upstream reimport merge, conflicts, stale rejection and exact inverse | p51-morph-reimport-7jcfcA/result.json; check-p51-morph-reimport.ts | Passed |
| Workbench create/edit/refresh/migrate/undo/redo/close/reopen and actual motion | p51-morph-workbench-pD2bR1/app/artifacts/p36-model-document-ui-8p6a4Y/morph-workbench.json; screenshots inspected; 914 geometry pixels changed and reopened mask exact | Passed |
| Unskinned node clip/layer/machine and script JSON recovery | p51-node-layer-runtime-31T5Jq/native-runtime-result.json; p51-node-machine-runtime-gxCs0Y/native-runtime-result.json (61 ticks, restore at 15 inside fade); p51-morph-machine-viewport-bGKZQH/native-result.json | Passed |
| Node layer/machine UI parameter persistence | qmprRj and DnRV3I Workbench evidence cited above; 55UXBk and JEHOu8 component interaction evidence | Passed |
| Explicit morph retarget mapping, runtime and renderer parity | p51-morph-retarget-runtime-QZp3Ze/native-runtime-result.json; p51-morph-retarget-resource-QIrNzt/native-result.json; p51-morph-retarget-viewport-Ke31A7/result.json (contains cross-renderer comparison) | Passed |
| Retarget reference migration and Workbench lifecycle | a57hwd/1WTi7a and vaoqiU evidence cited above, exact inverse and reopened geometry | Passed |
| Accurate discovery | Removed stale unskinned/retarget pending claims; real Engine MCP catalog/transaction check p47-animation-mcp-y3Th6w passed | Passed |

This turn fixed the remaining reimport model budget mismatch (4 MiB versus the
model protocol's 16,000,000 bytes). Generic document limits were not raised.
Workbench fixture now includes a camera matching the accepted face render and
selects a visible head silhouette vertex for the authoring-motion probe. The old
first blink delta was an eye pole producing a thin line; it did not provide a
reliable geometry assertion. BGRA palette masking excludes grid/selection colors.
The 100-pixel threshold remains unchanged. This exaggerated vertex stretch is an
editing probe, not a natural expression/art acceptance claim; the separate native
and Studio blink/smile/jaw images provide expression evidence. The failing QHHjmY,
oczJEI and 5IQChZ artifacts remain retained. Final isolated build 4.510 seconds,
Workbench interaction 65.583 seconds. TypeScript and targeted lint passed.

Limits remain explicit: CPU morph processing precedes GPU skinning; no claim of a
GPU morph shader or P52 performance acceptance. Static exact-ID reference scans do
not analyze script-computed references. Import ownership migration is unavailable;
unsupported deletion fails closed. Retarget mappings are explicit scale/bias, not
automatic facial correspondence. Custom texture sampler persistence and source
budget limits retain their declared behavior. No owner product/art acceptance,
packaging, installation or release was performed.

Decision: P51-05 machine baseline passed. R8 is 25/30 (83% rounded); P47–P51 stay
in validation, P52 becomes active, starting with compression/error reporting,
animation/bone LOD and batch updates. Overall Goal remains active.
