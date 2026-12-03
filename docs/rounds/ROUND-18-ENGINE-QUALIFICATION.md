> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# R18：整体验收、性能资格与开发规范

2026-10-17 专用端口控制器元数据复用：完整首包与布局变化仍发送原包；稳定布局以明确基线序号复用，重建后逐帧执行原完整校验。6份32角色快照的重复骨骼字段组32→0，每包224256字节姿态数值完整保留；每端单份元数据逻辑容量≤256KiB，超限回退完整包。5项新单测、真实Electron两项门禁（保留15项原始断言，另加畸形原包刷新检查并确认压缩消息）、11项原回归、4项依赖守卫和类型/lint通过。未更改旧订阅通道，未宣称整帧、内存趋势或60Hz资格。正式33/48、R18范围17/24不变。见[控制器端口布局核验](../../artifacts/engine-functional/r18-controller-port-layout/review-884flczf/record.json)。

2026-10-17 专用端口控制器元数据复用：完整首包与布局变化仍发送原包；稳定布局以明确基线序号复用，重建后逐帧执行原完整校验。6份32角色快照的重复骨骼字段组32→0，每包224256字节姿态数值完整保留；每端单份元数据逻辑容量≤256KiB，超限回退完整包。5项新单测、真实Electron两项门禁（保留15项原始断言并确认压缩消息及非法数值刷新）、11项原回归、4项依赖守卫和类型/lint通过。未更改旧订阅通道，未宣称整帧、内存趋势或60Hz资格。正式33/48、R18范围17/24不变。见[控制器端口布局核验](../../artifacts/engine-functional/r18-controller-port-layout/review-0kpzabns/record.json)。

2026-10-17 渲染分组复用修复：对私有消息接收链路中的不变对象复用原分组字符串；普通调用者和不安全记录保持原序列化。6份672对象快照重复序列化672→0，真实Electron两次尺寸重绘1090→0；4组跨版本及2组设备恢复像素完全一致，GL对象全部释放。缓存使用弱对象键，最多4096次准入及4MiB逻辑容量；不把该容量视为RSS限额或内存资格。新增5项、原序列化回归1项、实际依赖守卫4项、类型及定向lint通过；原渲染文件已知lint规则例外保持披露。正式33/48、R18范围17/24不变。见[分组复用核验](../../artifacts/engine-functional/r18-primitive-group-reuse/review-wy2vlgk3/record.json)。

2026-10-17 渲染热路径修复：私有消息接收后冻结的同一材质对象，仅首次执行完整结构校验；普通调用者、新对象和非法材质保持原校验。完整672材质快照重复校验由672降为0，真实Electron两次尺寸变化重绘由1344降为0；4组跨版本像素及2组设备恢复像素一致，GL对象全部释放。新增4项、原传输回归6项、依赖守卫4项和类型检查通过；原渲染文件第1230行lint告警在修复前也存在，其他定向规则通过。最初检查器误把序号刷新视为必然重绘的失败已保留，未重跑原始成功捕获。正式33/48、R18范围17/24不变，不宣称60Hz或内存资格。见[材质校验复用核验](../../artifacts/engine-functional/r18-material-admission-reuse/review-5j8ky0oa/record.json)。

2026-10-17 原交付报告案例 P92-02-C4 已通过：10类能力分别列出内部、编译准入、guest、Studio、Player五层；24个原案例、1705个原矩阵绑定产品输入及28个源码变化均明确列示，12个错误报告负例被拒绝。R18范围计数由16/24增至17/24；正式仍0/6，总体33/48。负责人确认仍未完成，未授权安装或发布；历史执行没有升级为当前性能通过。剩余原案例为P90-02-C4、P91-01-C3、P91-02-C1/C3、P92-01-C4、P92-02-C1/C2。见[交付报告验收](../../artifacts/engine-functional/r18-final-delivery/verified-rss6k4fp/record.json)。

2026-10-17 交付瓶颈修复：原生姿态解码器现接管新建私有数值缓冲区，每个32角色包少复制224,256字节，完整校验及公共复制语义保留。6份完整捕获、26个损坏输入、实际Release运行时17包/16Tick和5个原客户端回归案例通过；类型与定向lint通过。修复前失败保留。先前30秒分段采样的5项恢复均通过，但该采样早于本次解码修复，不能作为修复后帧率；仍未完成60Hz、GPU/输入、内存趋势资格。R18范围16/24、正式33/48不变。见[本次修复与范围](../../artifacts/engine-functional/r18-pose-decoder-ownership/review-3iEaVd/record.json)。

2026-10-17 原案例证据核对：P92-02-C3 已通过独立证据维度核验，R18 范围计数由 15/24 增至 16/24；正式仍为 0/6，总体 33/48。原始失败、忽略及源码变化均保留，历史功能结果没有因此升级为当前修订通过。见[证据核对结果](../../artifacts/engine-functional/r18-evidence-acceptance/verified-cxxswk1o/record.json)。剩余原案例为 P90-02-C4、P91-01-C3、P91-02-C1/C3、P92-01-C4、P92-02-C1/C2/C4。

2026-10-17 当前产品修复：私有 MessagePort 接收链已移除 32 角色完整包的第二次数值缓冲区复制，每包复制量由 224,256 字节降至 0；完整数值、负零、失败刷新、普通调用者隔离和真实 Electron 接收路径已核验。新增 5 个案例、原有 19 个回归案例及 6 次刷新回归重复通过。证据见[接收所有权核验](../../artifacts/engine-functional/r18-renderer-controller-ownership/review-3odzexuj/record.json)。下文 18 窗口约 34 Tick/秒、宿主 P95 约 32ms 是修复前基线；本次不宣称修复后已达 60Hz 或内存资格通过。正式仍为 33/48，原案例范围计数保持 R17 21/24、R18 15/24。

2026-10-17 当前交付状态：R18 已完成 15/24 个原案例的独立范围核验，正式仍为 0/6，总体 33/48。三预设各三次创作旅程，以及 Studio/Player 六个单元的 60 分钟功能时长矩阵均已完成；不再将这些事项列为待运行。Studio 提交账本、连续 4,200 次绘制采集和三预设开关功能一致性已完成。本次进一步完成三预设各三次开关对照，共 18 个真实窗口、75,600 次绘制，其中 64,800 次为固定热身后的样本；逐重复的绘制段、间隔、运行批次开销及真实工作量见[数值测量核对](../../artifacts/engine-functional/r18-studio-collector-cost/review-ft2qb6ew/record.json)。本次共同探针条件下，3D/mixed 的开关两端均约 34 Tick/秒，单 Tick 宿主处理 P95 约 32ms；这条运行路径是待处理的实质性能缺口。这是共同探针条件下的采集器开销测量，不是完整帧/GPU/物理输入或内存资格通过。

仍需完成：独立内存趋势校准与同修订资格；完整帧与物理输入的可信关联、原参考机数值资格及实际超预算项的产品修复；原案例证据和两端交付矩阵收口。第二物理音频输出和管理员 GPU 采集维持暂缓，真实 192 DPI 尚无覆盖。R16/R17 正式前置依赖未解除，预算和原案例身份保持。当前机器可读状态见[施工状态](../testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json)。

以下保留较早施工记录；其中的“待完成”描述只代表记录当时状态，当前剩余项以上文及施工状态 JSON 为准。

2026-10-16 交付收口更新：复用当前绑定的真实运行结果，重新执行原断言，P91-01-C1（完整产品旅程）与P92-01-C2（人工/AI审批和冲突保护）通过功能范围核验。共核对20,321个文件绑定，9次完整旅程、72次批准、6个Player窗口，以及24份完整MCP审阅、15次拒绝审计和18个事务；未重新运行应用。R18独立范围由7/24增至9/24（4合同、3基线、2功能），正式仍0/6、总体33/48。见[原案例收口结果](../../artifacts/engine-functional/r18-delivery-case-closure/run-k6gdjshi/result.json)。下一实测项是尚未启动的60分钟失效运行；内存趋势、Release数值资格和外部设备条件仍未完成。本次未新增产品功能或放宽预算。

2026-10-16 三次完整旅程已核对：第二、第三次使用当前私有Studio及新的项目副本，均完成原8项完整审阅/人工批准、源码对照、保存重开、真实可见Game运行/暂停/停止、GUI开发构建及源目录不可用时的独立Player运行。合并首轮已核对证据，共三预设各3次旅程、72次批准、原生与Player各1296Tick、9次正常工作台退出和9次正常Player退出；三次源码及可复现构建核心逐预设一致。6张新暂停画面已检查且Tick与运行状态匹配。见[三次旅程核对](../../artifacts/engine-functional/r18-workbench-journey/three-journeys-bm6i2xtx/record.json)。首轮可见Game沿用其单独重开补证，不把原概览截图当画面；三处后续源码变化的适用性单列。60分钟失效覆盖、内存趋势和数值/物理设备资格仍未完成，正式计数不增加。


2026-10-16 独立窗口及资源生命周期补充已核对：复用原完整游戏包，三种预设各执行普通窗口和受控设备销毁/重建，共6个真实wgpu窗口，均在Tick144完成4帧并正常退出；1152/1153/1152绘制项保持，UI字形与控制器输出退休。三张普通PNG已检查，三个重建后PNG分别逐字节一致。另在3D/mixed资源准备的真实项目读取边界取消4个进程并确认关闭，容量拒绝保持，随后4个未修改默认worker成功恢复。见[窗口与资源核对](../../artifacts/engine-functional/r18-standalone-player-window/verified-nekvggom/record.json)。读取见证来自仅增加进度事件的私有源码派生worker，不伪造资源或延迟结果；不证明所有嵌套原生I/O阶段均可中断。窗口采集固定Tick且无输入，受控设备重建不代表物理GPU拔除、管理员轨迹或第二音频设备；数值资格与60分钟仍未完成。


2026-10-16 MCP组合创作恢复已核对：6个单元共24份完整分页审阅、15次拒绝、18个审阅后事务和9次正常MCP进程关闭；三个完整预设经普通人工命令得到的全部源码与MCP首次应用一致。缺凭据、跨进程/取消凭据和源码过期均拒绝并审计；逐文件逆操作恢复原场景并保留无关本地规则。修复了回滚提案冲突只返回错误却缺持久化审计的问题，三个受影响单元在新私有构建复验通过；未改正常审批、原错误码或源码保护。4项身份/审计隐私控制、当前协议适配的原5项审批检查和8个原事务崩溃恢复场景通过。见[MCP创作恢复核对](../../artifacts/engine-functional/r18-mcp-authoring-recovery/verified-cDW5Ob/record.json)。检查器遗漏独立大文件正文的首轮失败、旧审阅协议与请求元数据预期失败均保留并解释适用范围。只覆盖源码所有权恢复，不证明求解器或外部I/O回滚，也不自动提升原案例或正式计数。


2026-10-16 组合源码审批失败补充：三个完整预设各验证真实审批worker在途取消、审批计算后源码冲突和项目关闭，共9个单元；9次未审批应用均拒绝并落审计，3个在途worker取消均等待退休确认。旧提案无成功审批，失败边界源码保留，后续9次正常审批/应用/撤销均恢复相应源码。见[审批恢复核对](../../artifacts/engine-functional/r18-authoring-failure-baseline/verified-9ypqa9yd/record.json)。范围是当前普通源码服务与实际worker；不冒充新增Electron/MCP遍历，不证明求解器或外部I/O回滚。审批准备异常记录于原始观察，不宣称已有持久化拒绝审计。此补充记录之后，组合MCP冲突/回滚审计和资源读取边界worker取消已另行完成，见后续记录；长时设备失效仍待执行。


2026-10-16 固定输入四路径补充：2D/3D/mixed在同一种子、Tick0无输入及Tick1–143共143条输入下，原生运行时、实际Studio公开IPC、MCP和独立Player于Tick144的全部2378/3926/3930组件分别一致。实际Studio三张Game画面已检查，三应用及独立Player均正常退出；累计1728个逻辑路径Tick，复用已通过的2D和完整原生参照，没有重复构建。保留大场景摘要缺审计字段导致的两次检查器失败，计数断言移至同一审计身份的正常停止回执。见[四路径核对](../../artifacts/engine-functional/r18-host-parity/verified-bi1bariq/record.json)。这不证明像素/求解器跨宿主等价、独立Player窗口、物理输入或数值资格，也不替代三次旅程与60分钟；原案例和正式进度未提升。


日期：2026-09-30；施工状态更新：2026-10-16。计划身份 `r18-engine-qualification/1`。**正式0/6；2D/3D/mixed原生与独立Player组合基线已执行，性能资格 NOT_RUN。** 已纳入 R11–R18 功能施工 Goal；R17正式依赖保持，发布仍未授权。

当前独立施工状态见 [R18施工记录](../testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json)。三个预设均保持1024个静态对象、32个动画角色、每角色4个材质部件。3D/mixed使用蒙皮材质，2D使用每角色4个独立纹理精灵部件和原生动画时钟，不宣称3D蒙皮/PBR/控制器等价。mixed使用其真实模板，含2D相机/形状与3D内容。三预设单步/8Tick批次各运行144Tick，共864Tick；UI、音频及所选运动/动画组件状态一致。

三个完整组合均经保存源文件重新编译和普通开发构建，独立Player在构建源码暂不可访问、空工作目录、无Node/Studio依赖的环境各运行144Tick，共432Tick。2D/3D/mixed分别核对202/138/142个组件与原生基线一致；Player实际返回2378/3926/3930个组件。这里只确认headless组件语义，不证明窗口画面、物理输入、真实声音或求解器私有状态一致。见[当前交付基线核对](../../artifacts/engine-functional/r18-combined-baseline/current-delivery-registration-r63nu1xl/record.json)。

可执行入口：

- 3D/mixed：`node scripts/engine/check-r18-combined-baseline.ts docs/testing/R18-COMBINED-BASELINE-v2.json`
- 2D：`node scripts/engine/check-r18-combined-2d-baseline.ts`
- 保存源与独立Player：`node scripts/engine/check-r18-combined-portable-baseline.ts`
- 完整求解器存档、关闭重开与继续运行：`node scripts/engine/check-r18-combined-restore-baseline.ts`

三个预设的完整存档恢复补充基线通过：144Tick保存后关闭原进程，新进程恢复并继续到288Tick，与不中断运行的完整求解器存档一致。累计1296Tick、18个拒绝/关闭场景、6次正常进程退休；不包含外部I/O回滚、设备重建或60分钟资格。见[恢复证据核对](../../artifacts/engine-functional/r18-combined-restore-baseline/verified-40y281bs/record.json)。

完整规模工作台交付补充旅程已执行：三预设24次完整审阅/批准、关闭重开、GUI构建以及独立Player各144Tick全部组件对照通过。新增实际Game视口检查发现并修复了动画资源工作进程漏传宿主字体路径的问题；源码模式的开发路径曾掩盖该缺陷。当前打包模式资源回归与三预设可见运行/暂停画面通过，6次工作台退出和3次独立Player退出正常。见[交付旅程与适用性核对](../../artifacts/engine-functional/r18-workbench-journey/verified-eaqczz7g/record.json)。当前仍是每预设一次旅程；取消/超载/失效等剩余断言、三次重复、60分钟、独立Player窗口及参考硬件资格继续保留。

可见视口补查命令：`node scripts/engine/check-r18-workbench-visible-preview.mjs docs/testing/R18-WORKBENCH-VISIBLE-PREVIEW-v2.json`。旧审批/构建旅程记录依据精确四文件差异审查复用，不将旧源码绑定冒充当前。两个修复的针对性入口为 `check-r18-controller-initial-parameters.ts` 和 `check-r18-controller-preview-backend.mjs`，位于 `scripts/engine/`。

最初两次3D检查器失败及原断言版本保留；新检查器的类型修正经擦除类型后运行代码相等核对，并以短功能复验更新源码绑定；此前运行记录保留。现P90-01四个合同案例及P90-02前三个基线案例已完成独立范围验证，共7/24。完整组合观察开关对照864Tick，完整物理存档一致；稳定Tick无新增编译或全量快照，冷初始化两次校验单列。见[原案例基线核对](../../artifacts/engine-functional/r18-baseline-assembly/run-lkag1k9e/result.json)。P90-02-C4独立数值方法、完整产品旅程、负例/失效、长时及参考硬件资格仍未完成。

## 交付范围

当前组合恢复补充证据见[6个宿主/预设单元核对](../../artifacts/engine-functional/r18-runtime-revision-integration/verified-n8q4qrql/record.json)：资源、录制、回放、失效会话和旧请求恢复均执行，共48个结构化拒绝；3D/mixed资源队列的受控交付取消与容量恢复通过。MCP现在可用 `section:"observation"` 在完整1MiB响应预算内读取选中原生组件，不再依赖大场景的整张渲染追踪。默认摘要与原分页保持。尚缺同输入/同Tick完整宿主对照、剩余未授权/冲突写入、真正的在途打断、三次旅程与60分钟覆盖。当前逐案例部分执行和精确缺口已写入施工记录，旧失败保留。

- 普通SDK中立2D/3D/mixed纵向样例与跨模块回归。
- ADR0027工作量门禁、冷热/失效/长时测量、固定参考机性能档案。
- 能力/后端/guest/两端宿主交付矩阵，AI开发全流程与开发指南。

映射能力：B13。归属域：engine-runtime, compiler, runtime-host, presentation, player, control。前置轮次：R17；不是重复实现整个引擎，已有功能须按当前SDK/后端和同修订证据核对复用。

## 固定任务与依赖

| ID | 任务 | 前置项 |
| --- | --- | --- |
| P90-01 | 能力合同与交付边界 | R17 |
| P90-02 | 中立夹具、失败基线与测量预算 | P90-01 |
| P91-01 | 跨模块普通SDK与产品旅程验收 | P90-02 |
| P91-02 | 参考硬件性能资格和能力档案 | P90-02, P91-01 |
| P92-01 | SDK、两端宿主与人工/AI接线 | P91-01, P91-02 |
| P92-02 | 整轮功能与性能验收 | P92-01 |

## 夹具、性能与验收

固定中立夹具初始规模：

```json
{
  "id": "neutral-engine-profile-v1",
  "presets": [
    "2d",
    "3d",
    "mixed"
  ],
  "gameplayObjects": 1024,
  "animatedActors": 32,
  "materialsPerActor": 4,
  "warmupFrames": 600,
  "sampleFrames": 3600,
  "repetitions": 3,
  "longRunMinutes": 60,
  "resolution": [
    1280,
    720
  ],
  "simulationHz": 60,
  "seed": 1801
}
```

首阶段冻结具体Schema/API子集、支持后端、CPU/内存/队列/工作量阈值与采样方法。未决定值是前置交付任务，相关实现不得绕过；失败基线只要求诚实记录，不要求尚未实现功能先通过。性能计数、失效和两端验证随本轮功能实施，不延期到R18；R18执行整套参考硬件和组合旅程资格。

本轮固定6项、24案例，案例身份与逐项可观察结果见 [验收标准](../testing/ROUND-18-CRITERIA.md)。已实现合同与组合基线runner，7个原案例完成独立范围验证；其余17个原案例仍未完成，正式0/6。规划检查命令只检查文档/依赖/状态，不执行功能验收。

## 开发责任与AI闭环

遵循ADR0028/0029：世界拥有状态，guest拥有VM和基础绑定，runtime安装后端适配器，Player消费运行库DTO；Game IR保持创作权威。人工与AI共用语义命令/权限/审批/事务，不参与每Tick调度。每个能力交付同时包含编译准入、公开SDK或原生消费、两端宿主、诊断、取消/失效、适用保存重建及模板指令。未实现端口不可用，禁止假成功。

SDK与内容语义变更须显式版本化；不兼容历史SDK，不恢复旧源码入口。缓存必须定义归属、键、版本、容量、失效和回收；全量维护仅在有地址/预算的显式触发下允许。组件、求解器及外部I/O恢复分别说明，失败会话隔离保持。

## 非目标与完成规则

- 只实现本轮冻结子集；旧实现逐项复用，当前partial/NOT_BOUND不继承为PASS。
- 背包/战斗/剧情/胜负等游戏业务规则不进入引擎。
- 功能、工作量、参考硬件和真实交互证据分别验收；不把headless当GPU/设备资格。

性能验收不得删内容、跳Tick、改变玩法速度或静默降低目标；缺原始样本、必测失败/忽略均不能完成。规划/文档和旧PASS不计功能完成；证据通过后再更新看板，负责人确认单列。

[Checklist](ROUND-18-CHECKLIST.md) · [总规划](ENGINE-FUNCTIONAL-ROUNDS.md) · [机器计划](../design/ENGINE-FUNCTIONAL-PLAN.json) · [实际框架入口](../ENGINE-FRAMEWORK-WORKFLOW.md)
