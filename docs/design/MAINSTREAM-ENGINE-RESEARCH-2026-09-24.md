# 主流引擎调研与开发内容决策

日期：2026-09-24。类型：官方资料调研 + 项目差距分析 + 开发计划。研究已完成；下列实施项均为 PLANNED，未执行资格验收。

## 结论与范围

保留文件权威、Rust Player、TS/QuickJS玩法与Studio/AI控制面方向；优先重构通用运行成本，再补齐有限场景游戏所需基础系统。此次不决定替换为Unity/Godot/Unreal宿主，不决定更换QuickJS，不自研通用JIT或物理求解器。后端库的具体选择通过独立技术验证确定。

首个交付范围：Windows桌面单机、有限2D/3D场景，对齐基础游戏制作与运行闭环。沿用[B01～B13范围](ENGINE-CAPABILITY-SCOPE.md)，不宣称主流引擎全功能或同等性能。不受旧游戏兼容约束；版本化SDK，旧游戏可迁移或新建。

本文保留当时15项工作和后续模块的研究依据；原R10功能施工映射已废止，不作为当前计划或验收入口。2026-09-30起采用新建的 [R11–R18 总规划](../rounds/ENGINE-FUNCTIONAL-ROUNDS.md)及[机器计划](ENGINE-FUNCTIONAL-PLAN.json)，当前功能交付0/48。本文ED编号保留研究身份，不自动映射新P编号或继承历史PASS。lib/roadmap.ts仍是交付状态源，R8/R9及框架R10的历史验收保持独立。

## 调研方法和证据边界

仅采用官方引擎/包文档，来源与结论见末尾。Unity参照明确包版本，Godot stable和Unreal动态文档以检索日为准；后续基准必须记录实际安装版本，不能混用不同版本成绩。

本次未安装三个引擎、未执行同场景性能比较、未跑项目全量测试。资料证明功能与设计方式，不能证明我方效率已接近它们，也不能证明它们支持AI自主完成一切工作。

项目依据：[完整性审查](../audits/STUDIO-CAPABILITY-COMPLETENESS-2026-09-24.md)、[性能诊断](../testing/RECONNECT-PLAYER-RESPONSIVENESS-2026-09-24.md)、[ADR0021](../architecture/0021-capability-registry-and-copilot-control-plane.md)、[ADR0027](../architecture/0027-framework-owned-runtime-performance.md)。本次再次定位script-host的组件JSON读路径、全场景normalize、整请求JS表达式，以及Player追赶Tick、姿态缓存和阻塞GPU等待入口。并非逐个模块完整代码审计。

“12/13有基础”仅是类别覆盖；不能计为92%完成。“持久runtime session”也不等于原生世界与VM数据已经常驻高效。

## 三个引擎的可借鉴能力

| 主题 | Unity参照 | Unreal参照 | Godot参照 | 本项目开发决定 |
| --- | --- | --- | --- | --- |
| 高频计算 | Burst + Jobs [S01] | 原生玩法与依赖任务系统 [S04/S05] | 场景之下的Servers [S09] | 原生系统承担通用密集计算；脚本可每Tick执行，接口成本受约束 |
| 世界与玩法 | 组件式开发（见官方手册） | Actor/Component/Controller [S04] | Node/Resource与底层Server [S09] | 稳定语义ID+类型化组件；不对外复制内部指针或RID模式 |
| 资源生命周期 | Addressables [S02] | Asset Manager [S06] | 场景/Resource组织 [S09] | 稳定ID、依赖、异步请求、引用回收、版本失效和预算必须成套 |
| 导航 | NavMesh/Agent/Obstacle/Link [S03] | 玩法框架组合导航/控制器 [S04] | Agent辅助路径与避障，移动仍由调用者完成 [S10] | 我方提供标准移动适配，避免每个游戏重复通用跟随逻辑 |
| 创作自动化 | 包与组件接口、编辑器扩展体系 | Editor Python [S07] | 命令行导入/脚本/导出 [S11] | 复用注册表、语义命令与事务，不能依赖AI鼠标操作 |
| 验证与交付 | 需独立构建与测量 | Gauntlet编排运行验证 [S08] | headless/命令行导出 [S11] | 构建、运行、行为测试、视觉检查分别提供结构化证据 |
| 进阶玩法 | 按模块组合 | GAS [S12] | 基础节点/系统之上组合玩法 | 可选标准库，不能把技能伤害/阵营/胜负规则固化进内核 |

Unity基础功能索引：[Unity 6手册](https://docs.unity3d.com/6000.0/Documentation/Manual/UnityManual.html)。

重要差别：我们要求“默认SDK无需作者维护引擎缓存”是本项目产品选择，不是三家共同保证。Godot Agent不自动移动角色；Burst不是所有C#都能编译；Gauntlet不自动创建构建。不能从“提供工具”推导“自动高效”或“AI流程完整”。

## 分层职责与保留资产

- 创作源：项目、场景、模型/材质/动画文档、脚本、输入与资源配置是持久权威。运行世界、索引、GPU产物派生且可重建。
- 原生运行：组件/空间/物理/动画/导航/资源的通用计算与生命周期；线程和缓存不暴露给普通玩法作者。
- 脚本：规则、目标选择、交互、UI行为和表现请求；权威状态纳入可保存组件。允许自定义组件与每Tick逻辑，受预算保护。
- Studio：编辑、导入、调试、构建与任务编排，Node.js保留在工具侧。
- AI：通过和人工一致的能力注册、命令、事务、观察与证据工作；不参与实时Tick，不绕过授权审查。

复用已有R8动画/模型、R9命令和任务治理、资源导入、存档、测试和Windows打包。复用不等于不改实现：正确语义保留，低效路径替换。预览/Player可有不同图形后端，但消费同一能力合同与运行语义，避免两个玩法执行实现分叉。

## 必做开发内容

A建立底座；B形成数据生命周期；C补运动与画面；D完成交互和AI旅程；E做资格验证。依赖见JSON，能力发现从A开始，不等到最后才补AI接口。

### ED-01 / A / 性能基线与中立夹具

- 目标：B13；处理方式：新增；依赖：无。
- 入口：crates/player/src/main.rs; scripts。
- 开发：建立普通SDK组件读写、静态场景、多材质角色、慢脚本输入和资源失效夹具；采集计数、分段时间、内存和修订。
- 验收：现有失败如实记录；热身/冷启动分开；报告可定位系统、对象、资源；固定规模和硬件后才批准性能档案。

### ED-02 / A / 原生运行世界与版本化SDK

- 目标：B01、B02；处理方式：重构；依赖：ED-01。
- 入口：crates/script-host/src/lib.rs; studio/runtime/runtime-session-protocol.ts。
- 开发：原生组件存储、稳定ID索引、字段/批量读写、模块常驻、自定义组件、结构变更安全点；定义读写可见性和视图有效期。
- 验收：普通Tick无整项目传输；稳定修订不重编译；读取不做JSON往返；跨批次和新进程重放一致，越权/过期视图拒绝。

### ED-03 / A / 输入与模拟调度隔离

- 目标：B03；处理方式：重构；依赖：ED-02。
- 入口：crates/player/src/main.rs; studio/runtime/session。
- 开发：窗口输入不等待模拟批次；有界队列、顺序固定Tick、暂停单步、失焦释放、超预算取消。
- 验收：慢系统时关闭和输入可响应；不丢权威输入、不跳Tick；积压有上限和明确过载结果，回放顺序一致。

### ED-04 / A / AI能力合同与命令一致性

- 目标：B13；处理方式：扩展；依赖：ED-01。
- 入口：studio/capabilities/capability-registry.ts; studio/commands/registry.ts; studio/server。
- 开发：扩展已有注册表：版本、限制、SDK/命令、成本、测试、诊断、构建元数据；共享人工/AI命令和事务。
- 验收：新增能力缺Schema/命令/验收不得注册为完整；同一操作人工和AI结果一致，过期修订冲突拒绝，审批字节与应用字节一致。

### ED-05 / B / 增量变换与空间索引

- 目标：B04；处理方式：补齐；依赖：ED-02。
- 入口：crates/script-host/src/lib.rs; crates/player/src。
- 开发：父子变换、脏版本、射线/区域/最近候选、过滤与稳定顺序；只更新受影响数据。
- 验收：父变换影响子对象；增量结果与全量重建一致；静态未变更数据不做全场景规范化，销毁对象从查询移除。

### ED-06 / B / 资源驻留与导入产物生命周期

- 目标：B09；处理方式：重构；依赖：ED-02。
- 入口：crates/player/src; studio/model; studio/workspace。
- 开发：资源ID/内容哈希/设备代际缓存；依赖、异步加载、取消、引用回收、容量预算；沿用现有格式子集。
- 验收：预热资源重复解码和静态上传为0；修改只失效相关内容；项目切换、取消、缺失和设备重建无旧结果/泄漏。

### ED-07 / B / 存档与场景恢复接入新世界

- 目标：B12；处理方式：接入；依赖：ED-02。
- 入口：studio/runtime/player-save-store.ts; studio/runtime/player-save-requests.ts; crates/player/src。
- 开发：复用版本化原子存档；接入原生状态、场景切换、挂起任务取消和明确完成回执。
- 验收：新进程恢复全部声明状态；损坏档不部分覆盖；旧场景异步结果不能污染新场景；兼容范围明示。

### ED-08 / C / 基础物理与角色控制

- 目标：B05；处理方式：补齐；依赖：ED-03、ED-05。
- 入口：crates/player; crates/script-host; studio/runtime/adapters。
- 开发：评估成熟物理后端；2D/3D刚体/碰撞层/触发/形状查询；角色滑移、斜面、地面检测。
- 验收：2D碰撞触发及3D绕障/斜面中立场景通过；暂停恢复和稳定事件通过；锁定后端/平台的确定性范围。

### ED-09 / C / 有限场景导航

- 目标：B06；处理方式：新增；依赖：ED-08。
- 入口：原生导航适配器（待建）; studio/capabilities。
- 开发：导航数据生成、路径、可达性、跟随、取消、目的地版本及有界障碍更新；不含战术编队。
- 验收：角色A到B无需脚本自写寻路；障碍变化重规划或明确失败；取消不接收旧结果；路径和耗时可观察。

### ED-10 / C / 动画实例与共享姿态

- 目标：B08；处理方式：重构接入；依赖：ED-05、ED-06。
- 入口：crates/player/src/animation_draw.rs; studio/animation。
- 开发：复用R8采样/混合/状态机等；角色拥有时钟和事件，兼容材质部件共享姿态；挂点、根运动及既有高级子集接入。
- 验收：1/4/8材质同骨架计算不按材质重复；独立角色状态不串；事件不重不漏；声明CPU/GPU路径无默认阻塞回读。

### ED-11 / C / 有限渲染与相机完整性

- 目标：B07；处理方式：补齐优化；依赖：ED-05、ED-06。
- 入口：crates/player/src; studio/electron/renderer。
- 开发：既有精灵/网格/PBR/Toon接入；基础局部光、阴影预算、裁剪、LOD、透明子集；相机参数一致。
- 验收：预览与Player声明效果一致；材质修改不重建世界；相同画面负载的CPU/GPU/整帧预算通过，不删内容达标。

### ED-12 / D / 音频生命周期

- 目标：B10；处理方式：补齐验证；依赖：ED-03、ED-06。
- 入口：crates/player/src; studio/workspace。
- 开发：复用现有解码与播放；总线、并发上限、空间衰减、暂停与场景退出。
- 验收：真实听音与结构化状态一致；并发/循环/退出无重复与泄漏；独立包资源可用。

### ED-13 / D / UI与输入完整交互

- 目标：B11；处理方式：补齐；依赖：ED-03、ED-06。
- 入口：studio/capabilities; crates/player/src; studio/electron/renderer。
- 开发：布局锚点/DPI、文本回退、列表滚动、焦点、命中、字段增量更新；键鼠完整链路。
- 验收：中立菜单/列表在多窗口尺寸可操作；中文可读；开关UI不重复/吞掉游戏输入；单字段不重建全UI。

### ED-14 / D / AI制作、观察与故障恢复

- 目标：B13；处理方式：补齐；依赖：ED-04、ED-07、ED-09、ED-10、ED-11、ED-12、ED-13。
- 入口：studio/server; studio/tasks; studio/workspace/transactions; studio/runtime。
- 开发：能力发现→提案→校验→授权事务→运行→观察→修复；统一task/revision/session/trace，取消、重试、恢复和分页。
- 验收：从空项目构建中立2D及3D样板；注入缺资源/脚本错误/取消/过期修订后能定位并恢复；只用公开工具、不手改私有状态。

### ED-15 / E / 默认入口性能门禁与独立交付

- 目标：B01、B02、B03、B04、B05、B06、B07、B08、B09、B10、B11、B12、B13；处理方式：资格验证；依赖：ED-14、ED-08。
- 入口：scripts; studio/workspace/studio-game-build-service.ts; templates。
- 开发：落实FPG-01~03；默认模板、预览、无头与Player共同测试；绑定包身份、能力版本和性能档案。
- 验收：普通入口无特例加速；固定硬件长期运行通过预算；保存重开及获授权独立包在无Node/Studio环境运行；失败不得标完成。


## AI完整开发能力的统一完成条件

每个ED能力项都要满足适用的Schema→源文档→语义命令→SDK/运行消费→观察→测试→保存恢复→构建闭包，不适用项写明原因。不能用仅有Inspector或仅有MCP名称代替。

扩展现有能力注册表，不新增平行注册中心。候选字段包括capabilityId、schemaVersion、sdkVersion、status、supportedLimits、commands、runtimeApis、diagnostics、acceptanceFixtures、costProfile、migration；字段尚待ED-04正式定义，不宣称已有。

工具请求/回执统一携带项目/执行修订、taskId、sessionId、对象/资源语义ID及错误定位；有副作用操作有幂等键和授权身份，观察可分页、有容量上限。运行注入输入是受控测试能力，不可绕过项目写事务。

AI旅程验收：从空项目创建场景/资源/脚本/UI/声音→运行→注入故障→定位并修正→保存重开→申请并执行授权构建→独立包验证。覆盖2D与3D两条最小流程；允许不同类型资源由已有供应商或本地文件获得，记录来源和授权，不要求每次都生成付费素材。

测试判断分开：行为/引用/状态由确定性检查判断；图像/声音/操作由实际呈现验证；艺术品质和需求取舍保留负责人评价。不得把“AI说完成”当验收。

## 后续标准模块：基础资格通过后开发

以下是本轮研究提出的后续扩展，不扩大B01～B13首版验收。每项仍要遵守上面的AI和性能合同。

| ID | 模块与范围 | 最小纵向验收 |
| --- | --- | --- |
| SM-01 | 镜头跟随、避障、震动、切换混合与有限时间轴；编排现有动画/音频 | AI配置走廊镜头与短演出，运行中跳过/中断后恢复控制，预览与Player一致 |
| SM-02 | 可序列化状态机、定频感知、行为调试；不先自研完整行为树编辑器 | 巡逻/发现/追逐/丢失目标，保存恢复和感知预算通过，AI可解释当前决策 |
| SM-03 | 可选属性/技能效果库：冷却、消耗、叠加、取消和事件；不含固定伤害公式 | 两技能互相取消/叠加、保存恢复与事件计数正确，可由AI通过源文档修改 |
| SM-04 | 有界粒子、轨迹与有限后处理，对应X01 | AI配置效果，暂停/场景退出正确回收，效果预算与实际截图通过 |
| SM-05 | 完整手柄导航/重绑定、语言资源与扩展排版、基础无障碍，对应X03 | AI配置菜单，键鼠/手柄切换与语言切换后焦点、布局、文字和绑定持久化通过 |

## 延期与非目标

本轮不开发多人复制/回滚、服务器权威、开放世界地形流式、移动/Web/主机导出、影视级GI/光追、任意Shader图、车辆/布料/软体全套、商城/云协作、Unity工程兼容。高级输入/表现通过SM或X项按需扩展。未计入首版不等于永不支持。

具体游戏的背包、任务、经济、编队战术、关卡和胜负仍是游戏或示例库。可选技能/AI框架不能侵入原生内核成为强制游戏模型。

## 后端与脚本引擎的技术决策门槛

- 保留wgpu、winit、QuickJS以及已有音频/导入库为当前基础，不因为对标就全部更换。
- ED-08/09实现前用相同中立夹具评估成熟物理/导航后端与现有实现。比较正确性、固定步长、结果稳定范围、查询能力、取消与线程限制、维护、许可、Windows交付、调试可见性；记录版本和可复现结果后选择。不在没有试验时指定库。
- 确定性合同绑定后端/版本/平台；跨CPU或跨版本一致性没有证据就不承诺。异步工作结果在明确安全点提交，禁止线程完成顺序改变玩法结果。
- QuickJS是否替换在ED-02/03后按纯玩法脚本耗时决定。分别计绑定成本与解释执行成本；只有脚本仍是主要瓶颈才立替换试验，比较包体、启动、内存、沙箱、预算中断及存档/回放。
- 通用热点进入原生系统；特殊热点未来可走受控原生扩展，但扩展生命周期、版本、审计和测试未完成前不对普通项目开放任意本机代码。
- 不把并行化当首要修复：先消除重复工作，再并行无依赖任务。AI工具可串行安全写入，不能为吞吐牺牲事务一致性。

## 性能验证与对标方法

沿用[性能门禁计划](../testing/FRAMEWORK-PERFORMANCE-CONTRACT.json)，执行器仍未实现；本计划不把runner:null改成通过。

1. ED-01建立五类夹具：组件读写、静态世界、多材质动画角色、资源修订/设备生命周期、慢脚本输入。增加保存/重放与观察开关对照。
2. 固定版本、参考CPU/GPU/驱动、电源模式、720p、构建配置、对象数/组件数/活跃比例/骨骼数/材质数/顶点数；数量在夹具建立时测量并冻结，不能根据失败临时缩水。
3. 初始候选仍为60Hz、整帧P95≤16.7ms、输入到可见反馈P95≤100ms，均未资格验证；P99/最大停顿、CPU/GPU分段、加载及内存另设实测预算。输入可见反馈必须测端到端，窗口Responding不是替代。
4. 建议热身10秒、采样60秒、顺序运行至少3轮；资源冷启动单测；生命周期浸泡30分钟。ED-01可根据噪声修订并冻结方法，保留原始样本和失败。
5. 硬件无关门禁：稳定修订重复模块编译0、普通Tick整项目传输0、默认组件读取JSON往返0、预热未变资源重复解码/静态上传0；允许动态输出，单列计量。缓存命中和失效正确性同时验收。
6. Unity/Godot优先制作同功能小样，Unreal用于对应3D/系统项参照。匹配资产、可见角色、阴影/灯光、分辨率和输入轨迹；使用独立优化构建，说明不能完全等价的渲染项，不拿编辑器FPS作比较。
7. 先测数据访问/动画/查询等子系统，再测整帧；各引擎均走普通推荐用法，不拿刻意低效脚本做对手。记录绝对预算及比值，没有实测就不宣称追平。
8. 性能报告按框架、脚本、资源、GPU分开归因；超预算不跳Tick、不删输入、不改游戏速度。观察模式不能改变权威状态。

## 第一项执行内容与退出条件

下一项是ED-01：创建版本化中立夹具、工作计数和失败报告；同时完成ED-02的状态/SDK合同设计和ED-04注册扩展设计。先有可复现的失败与正确性基线，再实施原生世界重构。不是继续优化旧游戏，也不是直接新增更多组件名称。

A退出：常驻世界/SDK/调度在中立夹具通过语义与工作量门禁，AI命令合同可用。
B退出：空间、资源和存档生命周期闭环。
C退出：移动/导航/动画/渲染组合可用且成本可归因。
D退出：音频/UI完整，AI通过正式工具完成两条制作与恢复旅程。
E退出：默认入口、固定硬件性能、干净独立交付证据齐全，才更新交付状态。

## 官方来源与采用依据

以下全部访问于2026-09-24；每条仅用于所列事实，不将研究推论描述为厂商承诺。

- S01：[Unity Burst 1.8](https://docs.unity3d.com/Packages/com.unity.burst@1.8/manual/index.html)。受支持C#子集可编译原生代码，并配合Jobs；高频不等于必须改写C++。
- S02：[Unity Addressables 1.21](https://docs.unity3d.com/Packages/com.unity.addressables@1.21/manual/index.html)。按地址加载资源及其依赖，支持异步资源管理；作为生命周期设计参照，不据旧包版本推断最新功能。
- S03：[Unity AI Navigation 2.0](https://docs.unity3d.com/Packages/com.unity.ai.navigation@2.0/manual/index.html)。导航网格、Agent、障碍和链接组成可用导航能力。
- S04：[Unreal Gameplay Framework](https://dev.epicgames.com/documentation/unreal-engine/gameplay-framework-in-unreal-engine)。Actor/Component、控制器等构成可扩展玩法基础。
- S05：[Unreal Tasks System](https://dev.epicgames.com/documentation/en-us/unreal-engine/tasks-systems-in-unreal-engine)。依赖任务图与工作线程调度；并行执行需要明确依赖。
- S06：[Unreal Asset Manager](https://dev.epicgames.com/documentation/en-us/unreal-engine/asset-management-in-unreal-engine)。Primary Asset ID、依赖资源、加载/卸载和内存审查。
- S07：[Unreal Editor Python](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python)。编辑器自动化与游戏运行脚本有不同作用域，不能把编辑器Python当作运行时玩法接口。
- S08：[Unreal Gauntlet](https://dev.epicgames.com/documentation/unreal-engine/gauntlet-automation-framework-overview-in-unreal-engine)。编排运行会话、监控和验证；本身不负责创建构建。
- S09：[Godot Servers](https://docs.godotengine.org/en/stable/tutorials/performance/using_servers.html)。高层场景系统建立在渲染/物理/音频Server之上，密集场景可采用低层接口。
- S10：[Godot NavigationAgent](https://docs.godotengine.org/en/stable/tutorials/navigation/navigation_using_navigationagents.html)。支持路径、跟随状态和避障辅助；明确不自动移动父节点，需要移动代码配合。
- S11：[Godot command line](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html)。命令行导入、脚本、无头导出可支持自动流水线；需要对应编辑器/导出模板。
- S12：[Unreal Gameplay Ability System](https://dev.epicgames.com/documentation/unreal-engine/gameplay-ability-system-for-unreal-engine)。技能、属性、效果可做可选玩法框架，不意味着具体游戏规则应写死进引擎。
- S13：[Godot internationalization](https://docs.godotengine.org/en/stable/tutorials/i18n/index.html)。国际化是独立能力域，不能以中文字体可显示代替完整语言支持。

## 本次验证

仅文档与清单一致性检查：ID唯一、依赖存在且无环、13类基础能力均有工作项、所有工作项PLANNED且无通过证据、链接目标存在。没有产品代码修改、安装、构建、性能对标运行或正式路线图状态变更。

