# P49 动画控制实现与证据


## P49-01 交叉混合采样基础（2026-09-15）

新增 animation-crossfade.ts：版本化过渡状态保存 from/to 两个播放实例、起始 tick、
持续 tick；按绝对模拟时钟计算权重，不积累墙钟时间，不修改源或实例。平移/缩放
线性插值，旋转复用 animation-sampler.ts 提取的最短路径球面插值。两实例必须
来自同一动画源和相同模拟频率；零持续时间直接到目标，结束后权重固定为 1。
本模块输入为已验证源和实例，不是已发布的状态机或 MCP 协议。

check-p49-crossfade.ts 使用仓库原创解析双片段：线性位移、180 度转动与 1→3
缩放；验证端点/中点、最短弧、独立暂停/循环/速度时钟、零持续时间、大步长、
JSON 恢复、非法时间及不可变性。检查通过；TypeScript、定向 lint 通过。
共享旋转提取后的 P47 回归通过：artifacts/p47-animation-q6ifi0，181 组恢复样本。

尚待状态机参数/条件/过渡选择、协议校验、共享命令/MCP、Studio/Player 接入及
真实混合画面；P49-01 不勾选。R8 保持 10/30（33%），未发布或重启活跃客户端。


## P49-01 固定 tick 状态机核心（2026-09-15）

新增 animation-state-machine.ts：定义入口状态、数字/布尔参数、片段状态及
带条件/优先级/持续 tick 的过渡。每步先更新参数、结束到期混合，再选择一个
过渡；同优先级按语义 ID 排序，与声明顺序无关。当前混合结束前不接受新过渡，
每 tick 最多启动一次；零时长立即切换。目标片段从过渡开始 tick 起独立播放。
这些是当前内部运行语义；中断策略、触发参数及外部 schema 尚待后续实现。

状态保存当前 tick、参数、状态 ID、播放实例和进行中的完整交叉混合；纯函数
返回新状态，不修改输入。内部定义检查引用、类型、有限数值、身份唯一性与预算。
step 只接收下一个固定 tick；大步长调用方必须依次推进，尚未实现批量推进接口。

check-p49-state-machine.ts 原创常量位移片段验证逐 tick 双向淡入淡出、优先级、
同优先级声明顺序反转、零时长切换、混合中途 JSON 恢复、非法参数/时钟/引用。
检查通过；crossfade 回归、TypeScript 和定向 lint 通过。
外部协议校验、共享命令/MCP、脚本、Studio/Player 接入和真实混合画面仍待完成；
P49-01 保持未勾选，R8 为 10/30（33%）。


## P49-01 外部状态机定义校验（2026-09-15）

新增 schemas/animation-machine.schema.json 与宿主侧 animation-machine-parser.ts。
定义版本 1.0.0，严格拒绝未知字段，限制状态 256、过渡 1024、参数/条件 128，
文档最大 2 MiB；稳定语义 ID 与参数名称有格式限制。校验入口、片段、过渡状态、
条件参数引用，重复身份及数字/布尔条件类型，返回具体 JSON 字段路径。
AJV 仅位于宿主解析模块，纯采样/状态机不引入它，避免影响 renderer CSP。

check-p49-state-machine.ts 增加合法往返与 8 类字段错误、非法 JSON/文档预算
反例；全部通过，既有状态机解析姿态与恢复检查继续通过。TypeScript 与定向 lint
通过。外部运行态存档 schema/版本引用检查、命令/MCP 和两端接入尚未完成，
此定义未宣称已在工具发现中发布；R8 保持 10/30（33%），P49-01 未勾选。


## P49-01 运行态恢复校验（2026-09-15）

新增 animation-machine-state.schema.json 与宿主侧恢复解析器，严格校验版本、
字段、256 KiB 文档预算、实例播放结构；对照已验证定义检查状态/片段/参数类型。
进行中混合必须匹配过渡 ID、目标、持续时间、来源片段及循环设置，存档 tick
必须位于混合区间，时钟/实例身份一致，目标播放与当前播放相同且起点合法。
恢复使用现有实例解析与安全时间计算，错误带字段路径。尚无定义内容哈希绑定，
此检查不宣称发现所有保留身份的定义语义变化；接入资源协议时仍需版本约束。

check-p49-state-machine.ts 验证完整 11 个状态快照恢复、中途恢复后下一步一致，
以及 12 类损坏状态。反例经 JSON 序列化构造，避免对象共享引用影响测试。
全部通过，TypeScript 与定向 lint 通过。共享命令/MCP、脚本和两端实际混合仍待
接入；P49-01 未勾选，R8 保持 10/30（33%），Goal 继续。


## P49-01 共享采样命令与真实 MCP（2026-09-15）

新增 animation.machine.sample：读取项目内动画源和 animations/machines/*.machine.json，
严格校验 expectedSourceHash/expectedMachineHash。创建默认状态或恢复检查点后推进
下一个固定 tick，返回局部 CPU 姿态和带双资源哈希的检查点；参数更新不写文件。
检查点版本与当前源/定义不符即拒绝，避免仅保留相同 ID 的定义变化静默改变存档。
工具发现公布定义/状态 schema 和精确只读范围；未宣称运行中渲染/写入已支持。

真实 stdio MCP 初测发现服务器分发缺少新工具，已补齐 engine-mcp-server 分支。
当前 check-p49-state-machine.ts 全部通过，含真实 MCP 初始化、参数过渡、旧源拒绝、
文件不变；证据 artifacts/p49-machine-mcp-uPSE6G/result.json。共享命令另检验路径
穿越拒绝、定义变化后的旧检查点拒绝。能力发现/schema 回归 DA08RP 通过；
TypeScript 和相关 lint 通过。定义写入提案、脚本、Studio/Player 混合仍待接入。
P49-01 未勾选，R8 10/30（33%），Goal 继续。


## P49-01 定义预览与受控写入（2026-09-15）

新增 animation.machine.preview 只读 MCP/共享命令，返回 animation.machine.write
语义操作；该操作仅经 change.propose/原生审批/apply 执行。新建使用 null 基线，
更新携带定义哈希；执行时重新检查动画源版本和定义版本，再以既有事务保存。
工具发现公布写入操作 schema，不将它暴露为直接写入 MCP。

check-p49-state-machine.ts 当前真实 MCP 与 ChangeSet 流程通过：预览不写入、
未审批拒绝、源变化后应用拒绝且定义不变、重新预览后审批应用、更新撤销原样恢复，
新建审批应用和撤销删除。证据 artifacts/p49-machine-mcp-r5gJtC；事务记录保留在
测试项目内。能力发现回归 hndXf0 通过。新建反例首次因测试遗漏 existsSync 导入
失败，已修正后重跑。脚本和 Studio/Player 混合渲染仍未接入，P49-01 不勾选。
R8 保持 10/30（33%），Goal 继续。


## P49-01 混合姿态到 GPU 蒙皮（2026-09-15）

新增 sampleAnimationMachineSkin：先混合局部 TRS，再复用既有层级与逆绑定矩阵
计算，按骨骼语义 ID 返回 palette。animation.machine.sample 同步返回每个 skin
的骨骼矩阵，供观察与后续渲染接入；CPU 姿态与 palette 来自同一状态机。

check-p49-machine-gpu.ts 使用原创解析双骨链和一个完全绑定肘关节的顶点，
从 0 到 90 度混合，五个 tick 预期位置由 sin/cos 独立计算；真实 WebGlSkinner
输出误差 <2e-5，资源释放、GL 状态恢复检查通过。证据 p49-machine-gpu-mI94FO，
实际 GPU 子证据 p48-webgl-skinning-epyoHq（RTX 3060 / ANGLE D3D11）。
源/状态机/packet 均保存于证据目录，JSON 状态恢复后骨骼矩阵完全一致。
共享采样、定义预览、真实 MCP/原生审批/回滚回归 m8NXbH 通过，定向 lint 通过。

这是实际 GPU 顶点验证，不是三角网格画面或场景绑定完成；原生 Player、脚本及
两端可见混合仍待接入。P49-01 未勾选，R8 10/30（33%）。


## P49-01 原生交叉混合采样（2026-09-15）

原生 animation_instance.rs 新增严格反序列化 Crossfade 与 sample_crossfade，
复用既有独立实例时钟/片段采样，再混合局部 TRS。animation_sampling.rs 提取
共享最短弧四元数插值，供轨道及混合复用；无窗口、GPU 或墙钟依赖。
输入校验源/片段身份、模拟频率、起点、持续时间、安全 tick 范围。

check-p49-machine-gpu.ts 扩展生成同一来源的跨语言夹具；13 例原生/TypeScript
对照覆盖五个过渡时刻、零持续时间、暂停来源与变速目标、大 tick、错误时钟，
姿态误差 <1e-12。证据 artifacts/p49-machine-gpu-0bWGAb/crossfade.json、native.log。
同次实际 WebGL 五姿态解析顶点检查继续通过；原生非法轨道回归、TypeScript、
定向 lint 通过。仅原生采样已接通，状态机推进、场景绘制与脚本仍待集成，
未声称 native Player 已播放混合角色。P49-01 未勾选，R8 10/30（33%）。


## P49-01 原生固定 tick 状态推进（2026-09-15）

新增原生 animation_machine.rs，复用同一状态定义/检查点字段：参数先更新，
混合结束后选择下一过渡；按优先级及语义 ID 排序；目标片段从过渡 tick 起播，
每 tick 最多一次过渡。函数不依赖墙钟或设备，不修改传入检查点。
此核心接收已校验的资源/检查点，尚未替代宿主完整 schema/版本准入；原生资源
加载路径仍需接上完整准入后才能把该函数用于项目运行。

当前真实 Rust 检查使用 TypeScript 生成的双向过渡 10 tick 完整检查点历史，
每步 JSON 保存重开后推进，逐字段相等；声明顺序反转、跳 tick、错误参数类型
与未知参数检查通过。证据 artifacts/p49-machine-mcp-kpEXo6/native-history.json、
native-history.log。同次真实 MCP/审批/回滚回归、TypeScript 与定向 lint 通过。
场景绑定、脚本控制及两端可见混合仍待集成，P49-01 不勾选，R8 10/30（33%）。


## P49-01 原生状态机定义准入（2026-09-15）

Machine::parse 新增字节哈希、2 MiB、严格 serde 字段、版本、稳定 ID、集合预算、
入口/片段/过渡引用、参数条件类型检查。片段 ID 集由已准入动画源提供；当前测试
显式提供已知片段列表，不声称已接通完整场景加载。
Machine::read 限定 animations/machines/<name>.machine.json，逐段拒绝链接及 Windows
重解析点，规范化后核对项目边界，限量读取后再校验哈希/定义。

Rust 当前测试通过：真实测试工程定义读取、错误哈希、4 类非法路径、未知字段、
失效引用；同一 TypeScript 10 tick 历史经原生严格准入后逐步恢复/推进保持一致。
日志 artifacts/p49-native-admission.log；夹具 p49-machine-mcp-kpEXo6/native-history.json。
链接/重解析点拒绝逻辑已实现，但本次未创建实际链接验证。原生运行态完整准入、
源/定义联合加载、场景与脚本仍待接入，P49-01 未勾选；R8 10/30（33%）。


## P49-01 原生检查点恢复准入（2026-09-15）

Machine::restore_checkpoint 加入严格字段反序列化、256 KiB 限制、源/定义双哈希，
核对状态/参数集合与类型、实例身份/时钟、片段/循环、进行中过渡的起点/持续时间/
目标一致性；逐实例调用原生采样准入回调，拒绝非法播放时间。显式要求 transition
字段存在，避免 serde Option 将缺失字段当作 null 而偏离 TypeScript schema。

同一源与历史中 10 个合法状态恢复通过；8 类损坏检查点和缺失 transition 均拒绝，
逐 tick 保存恢复/状态推进仍与 TypeScript 一致。最新原生日志
artifacts/p49-native-restore.log；完整夹具 p49-machine-mcp-1dCrBA/native-history.json。
同次 MCP/提案/回滚回归、TypeScript 与定向 lint 通过。此入口已实现，场景加载器
尚未调用；原生资源联合加载及两端场景/脚本接入仍待完成。R8 10/30（33%）。


## P49-01 原生联合资源加载与恢复（2026-09-15）

新增 MachineResource：从项目受限路径读取动画源原始字节并校验哈希，原生解析
源后提取真实 clip ID，再读取并校验状态机定义，最后对照双资源版本恢复检查点。
AnimationResource 新增统一播放/混合采样入口，供恢复校验和资源运行复用。
资源 advance 先生成候选状态并采样验证，再提交，失败保留原检查点；checkpoint
返回源/定义哈希与完整状态。资源对象持有已验证快照，不在运行时静默热更新。

实际测试项目文件链路通过：混合中点位置 5、下一 tick 7.5；错误 tick 不改变状态，
保存后重新读文件恢复完全一致；错误源哈希拒绝。日志 artifacts/p49-native-resource.log，
使用 p49-machine-mcp-1dCrBA 真实项目及历史夹具。原有 10 tick 跨语言检查同时通过。
源读取、定义、检查点与采样已连通；场景绑定和绘制尚未使用该资源对象，脚本仍待
接入，不计 P49-01 完成。R8 10/30（33%），Goal 继续。


## P49-01 原生状态机到发布网格绑定（2026-09-15）

AnimationResource 提取 bind_poses，单片段 evaluate 与 MachineResource::evaluate
共用同一层级/逆绑定/语义顶点绑定路径；状态机资源可输出 BoundMesh GPU 输入。
不会把局部姿态简单混成世界矩阵；先局部混合，再计算骨骼层级和绑定变换。

新增 check-p49-native-machine-mesh.ts，复制已有原创封闭双骨链测试工程到独立
证据目录，读取实际发布 GLB，使用两个不同播放起点的状态过渡。五个时刻的原生
骨骼矩阵与 TypeScript 误差 <2e-6，输出顶点数与发布网格一致，错误 mesh 引用拒绝。
证据 artifacts/p49-native-machine-mesh-KNGT3A/fixture.json 与 native.log。
原有实际单片段绘制回归通过：artifacts/p49-single-clip-regression.log。
TypeScript 与定向 lint 通过。尚未扩展场景绑定协议并调用新路径，因此不声称
已在完整 Studio/Player 场景显示混合。P49-01 未勾选，R8 10/30（33%）。


## P49-01 1.1 场景绑定宿主基础（2026-09-15）

场景绑定纯解析器识别内部 1.1 格式：保留既有源/导入记录/蒙皮和播放状态，增加
machine.path 与双资源哈希检查点；要求检查点播放状态与外层 state 一致。
1.0 维持兼容。普通片段控制明确拒绝状态机绑定，避免覆盖参数驱动状态。
宿主项目加载器验证定义/检查点、增加定义哈希依赖和缓存失效检查，复用既有
AnimationRuntime 的网格数据生成混合 palette，仅接受检查点对应 tick。
场景写入服务也检查机器资源版本和状态；公共 scene.mesh.animation schema 尚未
扩展公布 1.1。WebGL 入口暂显式拒绝状态机绑定，防止错用单片段绘制。

证据 p49-native-machine-mesh-eOz5Lt：1.1 合法解析、宿主加载、混合 palette 与目标
片段独播不同、错误 tick 拒绝、普通控制拒绝、状态不一致拒绝、定义变化使缓存和
新加载均失效。尚未完成 1.1 两端绘制与脚本集成，不计可见动画验收。
R8 保持 10/30（33%），P49-01 未勾选。


## P49-01 Studio 状态机实际绘制入口（2026-09-15）

动画资源预览携带已校验状态机定义/路径/哈希，资源缓存键纳入定义路径和双资源
版本；每实例 GPU 帧缓存键纳入完整检查点，播放时钟仍不重建共享资源缓冲。
WebGL 入口使用检查点混合姿态计算 palette，并核对定义/源版本与绘制 tick；
不一致即拒绝。仅支持对应 tick 的已推进检查点，场景运行推进仍待脚本接入。

新增 check-p49-machine-viewport.ts，真实封闭双骨链 GLB、生产 drawWebGl3D 和严格
CSP 实际绘制五个过渡时刻。混合期间与目标片段独播画面不同，结束后画面一致；
每帧释放重建 GPU 后 PNG 完全一致，错误 tick 拒绝。中间帧和对照片已实际查看。
证据 artifacts/p49-machine-viewport-U7YtZ4（machine/target-16.png、result.json）。
TypeScript、定向 lint、旧动画 loader 去重/取消/预算等回归通过。
首次检查修正测试导入路径和预览字段可选类型；未放宽行为断言。
原生 Player 场景绘制、公共绑定 schema、脚本参数推进和完整 Studio 操作仍待接通，
不据此勾选 P49-01。R8 保持 10/30（33%）。

## P49-01 原生场景绘制与公开绑定协议（2026-09-15）

原生 Player 的场景绘制支持 1.1 状态机绑定，保留 1.0 单片段兼容。
加载时验证源/定义哈希、检查点状态与外层播放状态、绘制 tick；复用既有
绑定矩阵、语义顶点、GPU 蒙皮和绘制路径。错误 tick 检查点明确拒绝。

check-p49-machine-player.ts 使用 Studio 同一组五帧快照实际调用原生 Player。
证据 artifacts/p49-machine-player-jfEUGt：全部轮廓在 1 像素对应范围内，
最大背景对比度加权质心偏差约 0.1191 像素；内部平均 RGB 误差 <0.023。
player-16.png 已实际查看。旧版真实场景绘制回归通过，见
artifacts/p49-player-binding-regression.log；本次仅构建调试 Player，没有打包发布。

公开 scene.mesh.animation schema 增加严格 1.1 分支，保留 1.0/null；内联
检查点 schema，避免嵌入 MCP 文档后的相对引用和重复 schema ID 冲突。
check-p49-machine-scene.ts 验证合法两版、六类非法结构、实际 MCP 提案/应用/
逆向提案应用、过期定义拒绝、重新读取和服务回滚。
证据 artifacts/p49-machine-scene-zj7vW9；fixture 创建使用隔离的空 3D 项目，
避免原生绘制 fixture 不含项目 manifest 的限制。能力发现/schema 对齐回归
artifacts/p48-animation-discovery-7u1K1V 通过，TypeScript 和定向 lint 通过。

仍缺脚本逐 tick 推进与 Studio 状态机操作闭环；固定快照绘制不等于连续场景
运行验收。P49-01 保持未勾选，R8 10/30（33%），Goal 继续 active。

## P49-01 脚本参数与固定 tick 推进（2026-09-15）

状态机推进函数提取为 animation-machine-step.js，TypeScript 与原生 QuickJS
脚本宿主加载同一份实现。纯 JSON 检查点不依赖 structuredClone 宿主扩展。
宿主 ctx.setAnimationParameters 合并同 tick 参数，在 engine:snapshot 前统一
推进一次；无脚本调用的实例也推进。初始检查点 tick 只保存参数，下一 tick
评估过渡；活动淡入淡出完成前不启动另一过渡。参数类型、资源双哈希、时钟和
跳 tick 均检查。场景状态保存完整检查点并保持外层播放状态一致。

Studio 运行适配器从项目安全读取有预算的状态机与源，验证检查点，并将定义/
资源哈希纳入执行版本。模板和已有示例 SDK 增加类型化 setAnimationParameters。
旧项目若未更新其 SDK 声明仍需更新声明后使用新 API；本轮未批量改用户游戏。

check-p49-machine-script.ts 证据 artifacts/p49-machine-script-PLEX9w：实际原生
宿主 32 tick、两个独立实例、活动过渡中途 JSON 恢复与连续运行完全一致、初始
参数更新、资源过期/跳 tick/参数类型错误拒绝；真实 Studio 编译/运行适配器
自动发现资源，重建运行对象后继续一致，运行不写创作场景。
此检查是实际脚本宿主与适配器运行，尚不代表完整 Studio 交互入口验收。

回归：p49-machine-mcp-PJlpn8 状态机/检查点/MCP/原生历史一致；
p48-animation-authoring-SlHgbx 旧单片段脚本及存档恢复；能力发现同步为
p49-machine-script-binding-1，p48-animation-discovery-5a2Sj5 通过。
TypeScript 与定向 lint 通过。本轮仅重建测试脚本宿主，没有重启活跃 Studio。
后续需完成 Studio 状态机操作入口及脚本驱动实际画面观察；P49-01 未验收，
R8 继续 10/30（33%），Goal active。

## P49-01 脚本真实快照跨端画面（2026-09-15）

脚本夹具增加场景相机、两个错开位置的实例与不同播放起点；Studio 运行适配器
实际运行到 tick 1/8/16/24/31，输出原始 renderSnapshot（含两个实例与相机）。
check-p49-machine-viewport 支持直接绘制这些快照，不再为该场景重建 drawable。
绘制/资源重建后像素一致；混合期间与只播目标片段画面不同，过渡完成后一致。
原生 Player 绘制同一批快照，五帧轮廓均在 1 像素对应范围内，最大加权质心偏差
约 0.1423 像素、内部平均 RGB 误差 <0.034；错误 tick 拒绝。双实例中间帧已查看。

证据：p49-machine-script-Ubb1Ec/render-fixture.json，
p49-machine-viewport-AE9B7G，p49-machine-player-94jbBV。
首次混合/单播对照测试遗漏第二实例的资源键而失败；补齐测试资源列表后通过，
没有改变生产资源加载行为或放宽像素断言。R8 仍 10/30，完整 Workbench 接入待验收。

## P49-01 状态机绑定与参数编辑组件（2026-09-15）

SceneAnimationEditor 在读取动画源后可选择已保存状态机，通过共享只读 sample
创建入口检查点，再使用原有预览/确认/撤销流程保存 1.1 绑定。机器实例显示当前
状态和检查点，参数可编辑；不显示不适用的单片段播放/循环控制。布尔与数值控件
复用 component-field，参数预览复用 model-part-actions，没有增加全局视觉 token。

新增 check-p49-machine-editor-ui 与隔离 Electron 夹具。界面操作通过真实 IPC
桥接到 Node 的 StudioCommandRegistry/StudioChangeSetService，非伪造事务结果。
证据 artifacts/p49-machine-editor-UC0qyz：选择源和状态机、生成/确认绑定、修改
布尔参数、确认、回滚恢复，在 960×640 和 100%/150% 缩放下通过；280px 面板
控件无横向溢出，字号 <=12px，拒绝原生 outset 按钮。150% 截图已实际查看。
数值控件实现及有限值校验已有，数值 UI 操作断言仍待补。

首次启动器顶层 await 等待 app ready 导致测试超时；终态确认后改为事件回调。
第二次 data 页面缺少 crypto.randomUUID，改用正常 file 页面。截图又发现参数
按钮缺少动作区域样式，修正后新增视觉断言并重新通过，没有改动用户活动客户端。
TypeScript、定向 lint 和 Studio UI token contract 通过。

完整 Workbench 连续运行、重开及界面刷新联调仍待验收；上述组件测试不代替整窗
运行证据。P49-01 保持未勾选，R8 10/30（33%）。

## P49-01 完整 Workbench 验收（2026-09-15）

完整隔离 Studio：p49-machine-full-dVMqjh/app/artifacts/p36-model-document-ui-YwEG2h。
真实 Inspector 绑定与参数保存、预览不写、Game Runtime 资源就绪、活动过渡期间
运行/暂停/继续、暂停 tick 不变、两个检查点与渲染 tick 一致且无诊断，关闭项目/
重新打开/renderer reload 后参数与创作场景一致。暂停截图已实际查看。
测试夹具将过渡延长到 120 tick，避免初始运行 60 tick 批次越过过渡而只验证末态。
数值参数空值禁用、2.5 输入和应用/回滚补充证据：p49-machine-editor-Y0sPqS。

P49-01 基线据完整证据通过，详见 P49-ACCEPTANCE-AUDIT.md。R8 11/30（37%），
下一项 P49-02 混合树、分层、骨骼遮罩和附加动画。P49 阶段、负责人验收与发布
均未完成。旧记录保持原样，不覆盖本次审计结论。

## 原生 Player 脚本资源入口补充（2026-09-15）

P49-02 联调时发现 attach_script_resources 仅注入 animationSources，未注入
animationMachines；直接宿主与 Studio 适配器有资源，原生 Player 自动运行没有。
新增实际入口回归先在 p49-machine-script-Yxo1NM 的 tick 0 复现
ANIMATION_MACHINE_RESOURCE_MISMATCH。现复用已校验 MachineResource 序列化定义，
校验源/定义哈希、检查点与外层播放状态镜像、同路径资源冲突及数量/字节预算。

p49-machine-script-sjed4J：实际观察、PlayerApp 逐 tick 和批量步进均与 32 tick
双实例预期场景一致；包含过渡中恢复、源/定义哈希和播放状态镜像异常拒绝。
旧单片段 p48-animation-authoring-SlHgbx 的 46 tick 三入口回归通过。
TypeScript 与定向 lint 通过。没有发布或重启用户活动客户端。
R8 仍为 11/30；此修复不新增验收计数，下一项保持 P49-02。
