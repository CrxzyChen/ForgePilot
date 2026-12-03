# P49 条目验收审计

2026-09-15：P49-01/P49-02 基线通过；P49-03 至 P49-05 未完成。R8 12/30（40%）。
本页记录工程证据，不代表负责人验收、发布或 P49 整阶段完成。

## P49-01 状态机、参数、过渡和交叉淡入淡出

| 要求 | 已核对证据 |
| --- | --- |
| 严格版本协议、语义引用、参数类型、固定 tick 过渡与优先级 | `p49-machine-mcp-PJlpn8`：定义/检查点非法输入、十 tick 历史、原生结果与逐 tick 恢复一致 |
| 局部姿态混合后层级求值、四元数最短路径、独立实例 | `p49-machine-gpu-0bWGAb`：解析值、GPU 蒙皮和十三类原生交叉混合；`p49-native-machine-mesh-eOz5Lt`：发布网格五时刻 palette |
| 资源版本与持久化绑定 | `p49-machine-scene-zj7vW9`：1.0/1.1 公共 schema、实际 MCP 提案/原生应用/逆向回滚、过期定义拒绝、重新读取 |
| 脚本逐 tick、双实例、活动过渡恢复 | `p49-machine-script-Ubb1Ec`：原生宿主及 Studio 编译/运行适配器、中途恢复与连续运行一致，不写创作场景 |
| 原生 Player 自动发现状态机资源 | `p49-machine-script-sjed4J`：实际观察入口、PlayerApp 单 tick/批量步进与 Studio 结果一致；源/定义哈希、镜像播放状态不一致拒绝 |
| 实际脚本快照跨端画面 | `p49-machine-viewport-AE9B7G`、`p49-machine-player-94jbBV`：两个实例、五时刻、重建像素一致、轮廓误差 <=1px、最大加权质心偏差 0.1423px |
| 人工操作入口、参数、事务与窄面板 | `p49-machine-editor-Y0sPqS`：实际注册器/ChangeSet，绑定、布尔/数值编辑、空值拦截、确认与回滚；960×640、100%/150% |
| 完整 Workbench 运行与重开 | `p49-machine-full-dVMqjh/app/artifacts/p36-model-document-ui-YwEG2h`：绑定预览不写、确认参数、资源就绪、活动过渡运行/暂停/继续、暂停 tick 稳定、两检查点等于渲染 tick、无运行诊断、关闭打开及 renderer reload 后保存状态一致 |

实际查看过双实例中间帧、150% 参数编辑器与完整 Workbench 暂停画面。最后一项
会话的 tick 为 63，最近已完成的 renderSnapshot/检查点 tick 为 62，这是现有
“下一执行 tick / 最近完成帧”的约定，不是动画时钟不一致。

旧单片段回归 `p48-animation-authoring-SlHgbx` 通过；TypeScript、定向 lint、
UI token contract、能力发现 `p48-animation-discovery-FXCzqP` 通过。
所有证据目录位于仓库 `artifacts/`；详细实现及失败记录见
[P49 开发证据](P49-ANIMATION-CONTROL.md)。

补充审计发现原生 Player 原先未将状态机定义交给脚本宿主；已有快照绘制和
Studio 运行证据未覆盖该入口。`p49-machine-script-Yxo1NM` 在 tick 0 复现
`ANIMATION_MACHINE_RESOURCE_MISMATCH`，修复后上述新增入口回归通过；没有用
旧画面证据替代该项验证。旧单片段 46 tick Player 回归亦通过。

## 仍需交付

- 二维混合树未实现；当前混合树为可嵌套的一维树。
- P49-03：挂点、事件与根运动。
- P49-04/05：上述组合能力的循环、大步长、存档、上下身独立控制和回放。
- P50 图形状态机/时间轴编辑、P51 绑定适配、P52 性能与交付均未由本项覆盖。
- 当前活动过渡完成前不允许中断；参数为数值/布尔，不声称支持 trigger 或复杂中断策略。
- 外部命令新增场景对象的树刷新历史缺口仍待处理，不以此条目掩盖。
- 旧项目 SDK 声明迁移、负责人验收与发布仍未完成；未打包或重启用户活动客户端。


## P49-02 条目审计

原 Checklist 未指定二维算法；嵌套一维树满足当前混合树基线，二维保持明确能力限制。
图形定义编辑归 P50；通用角色和机械组合验收仍需 P49-05 独立完成。

| 要求 | 已核对证据（artifacts/ 下） |
| --- | --- |
| 嵌套树、端点、阈值、非法图 | p49-blend-tree-mcp-TL3QGu：MCP/schema、十组原生对照 |
| 覆盖/附加、局部 TRS、参考姿态、语义遮罩 | p49-native-pose-layers-IzAttI：解析旋转/缩放/遮罩；p49-layer-stack-mcp-Fp44Hm：四类栈 60 组结果、真实 MCP/预览/应用/冲突/回滚 |
| 发布网格与资源绑定 | p49-layer-mesh-HIZXKZ：45 组 GPU 读回；p49-layer-binding-ojeKG6：后台 IPC；p49-layer-scene-BkFPEC：场景事务/重开/回滚 |
| 独立实例、暂停/定位/变速、恢复 | p49-layer-instance-F1hdXL；p49-layer-script-fVTFsu：真实脚本和 Player 观察/单步/批量推进、6+6 恢复等于连续运行 |
| 实际跨端画面 | p49-layer-draw-SpcBlQ、p49-layer-viewport-ktXFlT：三模式九帧；p49-layer-script-render-MaMWIa、p49-layer-viewport-d436qH：六个实际脚本快照，轮廓 <=1px、质心偏差最大 0.27135px，重建像素一致 |
| 编辑器与完整运行 | p49-layer-editor-WIEyeO：100%/150% 参数控制事务；p49-layer-full-txp8iS/app/artifacts/p36-model-document-ui-ryTaF6：绑定/运行/暂停/继续/关闭重开，双实例实际画面已查看，无诊断且创作文件不变 |
| 发现与兼容 | p48-animation-discovery-mlO4h3；旧机器编辑器 p49-machine-editor-cvrFzw、场景 p49-machine-scene-OUBUfl；最新九帧原生回归通过 |

2026-09-15：P49-02 基线勾选，R8 12/30（40%）。不代表 P49 整阶段、P50 编辑、
负责人验收或发布。全部早期失败与限制保留在 P49-BLENDING.md。


## 2026-09-16 P49-03 边界复核（尚未勾选）

核心数据与运行链路已实现：挂点共享资源/MCP/场景跟随/两端最终姿态，片段/状态机/层栈事件与脚本反馈，片段/状态机/层栈固定 tick 根运动、角色补偿和运动学盒碰撞。最近联合证据为 p49-event-dispatch-vR8Yvd，根运动/挂点实际跨端画面为 p49-root-socket-CkKnNT 与 p49-layer-viewport-yaHA4R。

原始开发文档“人机同等能力”要求对应编辑器交互随能力交付。代码复核发现根运动和事件尚无 renderer 编辑入口，因此不能仅凭上述后台证据勾选 P49-03。当前正在补根运动 Inspector 开关；事件绑定编辑入口仍待实现。完整 Workbench 更新/重开观察仍需补齐新入口。

P49-04 的循环、大步长、暂停/恢复矩阵，P49-05 的通用角色/机械组合演示，以及 P50 的时间轴/图形状态机编辑分别保持原始条目责任，不重复列作 P49-03 独立完成条件。专用脚本挂点查询仍未提供，当前通过保存的挂点绑定自动投影；需在 P49-05 脚本操作场景中确认所需 API 并补齐，不能声称已支持专用查询。动态推挤、OBB 和移动障碍相对 CCD 是公开的根运动碰撞限制。


2026-09-16 后续：根运动 Inspector 事务证据 p49-root-editor-A9aPe6，最终密度证据 p49-root-editor-Cx5f3S；事件绑定 Inspector 事务与截图证据 p49-event-editor-0GFrMZ。两入口均接入 Workbench，但完整 Workbench 新入口运行/刷新/重开尚待观察，P49-03 不勾选。


## 2026-09-16 P49-03 最终条目审计

| 原始要求 | 证据（artifacts 下） |
| --- | --- |
| 挂点资源、语义骨骼、最终姿态跟随与查询 | p49-socket-mcp-w8CoQo；p49-layer-root-socket-f0Fgqx；p49-socket-runtime-4Ty5px |
| 片段/机器/分层固定 tick 根运动、姿态补偿 | p49-root-motion-consumption-YwBjNM；p49-machine-root-runtime-SL0tS3；p49-layer-root-runtime-WNnjpi；p49-layer-root-motion-prshZy |
| 预览、校验、原生应用、持久化、逆向回滚 | p49-root-motion-scene-vivR5m；p49-root-editor-A9aPe6；p49-event-editor-0GFrMZ；p49-socket-full-uIccKS |
| 事件脚本消费、音频与挂点/根运动联合运行、恢复 | p49-event-dispatch-vR8Yvd：181 与 61+120，4 事件/4 音频请求，原生 observe/step/batch |
| Studio 与原生实际绘制 | p49-root-socket-CkKnNT；p49-layer-viewport-yaHA4R：矩阵一致、轮廓误差 <=1px |
| 人工编辑入口及完整 Workbench | p49-animation-control-full-SuVAlX/app/artifacts/p36-model-document-ui-rQwXsA：开关/重绑/运行/暂停/重开，实际图像已查看 |

首次 Workbench 空画面证据保留，修复资源并发后重新验证，不能以原自动 PASS 代替视觉证据。P49-03 基线通过，R8 13/30（43%）。P49-04/05、图形时间轴 P50、绑定适配 P51、性能交付 P52 继续未完成；专用脚本挂点查询、OBB/动态推挤等未提供能力仍明确保留。负责人验收与发布未完成，Goal active。


## 2026-09-16 P49-04 条目审计

| 要求 | 已验证证据（artifacts 下） |
| --- | --- |
| 循环首尾边界、长区间与逐 tick 等价，不漏不重 | p49-events-p57I9F：解析值、0/16 倍、1/3 速、非循环及原生对照 |
| 暂停、定位、变速与存档切分 | p49-event-dispatch-HUit2K：分层根运动/挂点/事件，16 个切分点，14 事件严格一致 |
| 活动过渡开始/中间/结束两侧恢复 | p49-event-dispatch-MUa6YA：20 切分点、3 事件/3 音频请求；u91v8P 加根运动/挂点，原生逐 tick/批量一致 |
| 根运动循环与角色恢复 | p49-layer-root-motion-prshZy：35 tick、17+18、五组旋转混合；p49-machine-root-runtime-SL0tS3；p49-root-motion-runtime-nPBXL4（碰撞/控制） |
| 实际运行暂停/继续与重开 | p49-machine-full-dVMqjh、p49-layer-full-txp8iS；新控件/运行重开 p49-animation-control-full-SuVAlX |

P49-04 基线通过，R8 14/30（47%），下一项 P49-05。机器片段级 controlAnimation 仍明确不支持，机器暂停为整个运行会话暂停；不把拒绝接口当作通过的能力。后续通用组合演示、脚本专用挂点查询需求、P50–P52、负责人验收和发布保留原始范围。


### 2026-09-16 P49-05 静态挂点工具颜色修正

已定位并修正上条证据中的明暗差异：原生 Player 对盒体使用线性光照并输出 sRGB；Studio 的旧 primitive 分支未执行相同转换。webgl3d-renderer.ts 统一 primitive 线性光照，颜色纹理使用 SRGB8_ALPHA8 解码，保留原 UV 翻转与过滤方式。

新增 check-p49-primitive-color.ts：纯色/纹理盒体在有色环境光下与独立解析值比较，中心 12×12 像素最大 RGB 误差分别 0.251/0.388（8 位色阶，阈值 2），资源重建像素完全一致。证据 artifacts/p49-primitive-color-HiGhEM/result.json。

机器人六帧 Studio/原生对照重新通过，证据 artifacts/p49-layer-viewport-U8wgxv/comparison.json（原生参考 p49-layer-script-render-bNo4pt）。恢复亮度加权质心 <1px 断言，并新增平坦前景内部 RGB 误差 <=2 色阶的直接对照；几何轮廓 <=1px、重建一致及错误 tick/奇异矩阵拒绝仍保留。已实际查看修正后机器人抬臂与工具画面（前次同代码捕获 gu3P2m/layer-2.png）。该静态盒体视觉差异已解决；不将通过轮廓检查替代颜色检查。

定向 lint 与 TypeScript 检查通过。P49-05 仍待通用演示完整 Workbench、重开与回放条目审计；R8 保持 14/30（47%），Goal active。此轮未修改验收勾选，未发布、打包或重启用户客户端。


### 2026-09-16 P49-05 通用组合演示验收

P49-05 基线通过，R8 15/30（50%）。P49 进入 validation，下一项 P50-01 片段列表、时间轴、轨道、播放头和逐帧观察；负责人验收、P50–P52 与发布仍未完成，Goal active。

- 原创机械机器人资源：scripts/fixtures/animation-demo-robot-glb.ts，7 骨骼、LowerWalk/UpperAim 两片段，来源文件随项目保留；是刚性加权机械部件，不冒充连续有机蒙皮（连续网格基础证据见 P48，完整绑定编辑归 P51）。
- 真实 MCP 导入、分层、机械挂点、脚本创建：artifacts/p49-demo-project-pXaNNV/result.json。六检查点验证下身独立暂停/继续、上身瞄准权重以及手臂挂点解析位置；61 与 31+30 恢复一致。脚本控制动画，scene.mesh.socket 自动投影挂点；本条场景不需要额外专用脚本查询接口，不宣称该接口已提供。
- 原生逐 tick/批量：同目录 native-runtime.json/native-runtime.log；实际六帧绘制 p49-layer-script-render-bNo4pt 与 p49-layer-viewport-U8wgxv，轮廓、亮度、平坦内部颜色、资源重建与错误输入检查通过。
- 完整 Workbench：artifacts/p49-demo-full-QmWQeK/app/artifacts/p36-model-document-ui-JJRaAW。真实运行至 tick 66、暂停持有、继续、关闭项目/重开/刷新；角色/工具可见，挂点解析位置一致，原始场景字节不变。已实际查看 demo-paused.png 和 demo-reopened.png；资源就绪检查同时覆盖模型与动画。
- 真实 MCP 持久化回放：artifacts/p49-demo-replay-9c4723/result.json。回放文件通过 change.propose/change.apply 保存，61 tick 全量哈希；两个新 MCP 进程重开重放，最终场景及渲染快照完全一致。故意篡改 tick 30 哈希后得到 REPLAY_HASH_MISMATCH，证明比较实际生效。本演示为固定脚本/固定 seed，不声称录制了未使用的人类输入。

定向 lint/TypeScript 检查通过（回放测试 tuple 类型 lint 已修正）。上述组合证据补齐 P49-05；历史失败和已知限制保留。没有打包、部署、发布或重启用户活跃客户端。
