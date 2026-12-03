# N14-10 游戏暂停与输入路由

2026-11-16 后续合同：N15-02新增显式[暂停组合 /2](N15-02-PAUSE-COMPOSITION.md)，接通高级玩法动画与控制域基础动画/音频。本文 /1 历史合同、拒绝及验收原样保留；当前实施状态以唯一计划为准。

2026-11-15，合同在实施前冻结；现已完成同源三桌面有界验收，修订133仅将原三条验收提升PASS，原条件全文不变。N14-09源码与261原库身份、225ignored、原失败已冻结在 `artifacts/engine-product/N14/10-game-pause/`。

## 选择与职责

显式 `game_pause.version = native-game-pause/1`。源必须完整声明每个System、输入动作和游戏事件的control/gameplay域；一个control System拥有暂停请求权限。只有0/1玩法速率，无任意timeScale或每对象时钟。原global Tick、调试暂停/单步、OS挂起、旧SDK时间和未选择合同不变。

Runtime的TickState持唯一可提交的暂停状态、gameplay Tick、路由修订及合法待玩法事件；这些是运行世界状态，与N14-08进度、N14-09阶段共用事务/检查点。World仍持组件和对象结构，不能把生命周期/设备状态复制到Host。Application只持调试/OS控制和原替换票据。Interaction持多来源按下态、释放屏障和已提交路由的派生副本；Runtime再次验证动作域、路由身份及有效输入。Presentation只转换已提交时钟和状态；Servers保持原纯领域运算/播放/渲染所有权，Platform不解释游戏暂停。

## 本轮有界合同

- 暂停请求随当前Tick提交，下一Tick使用新资格。全局Tick继续；该Tick开始时未暂停才推进gameplay Tick。恢复不追赶墙钟。控制/UI可更新；玩法脚本、物理、导航及已选玩法动画/音频时钟停止。
- 本轮Physics/Navigation以及所有已选Animation/Audio归gameplay，不混入control时钟。控制UI使用独立自定义schema/UI组件；控制System无创建namespace，不能写玩法组件、对象结构或调用玩法Server命令。写集合不得跨域重叠。跨域结构操作、活动分区/驻留、网络、移动/Web新合同明确拒绝。基础动画clock与完整clip/skin显示接入；依赖全局Tick的高级controller/root/action/event/deformation组合在本轮明确拒绝，后续单独接入，不能只停止脚本冒充支持。
- 定义、System、动作及事件分别服从原256身份和更小预算；源合同最多64KiB。原事件及N14-09生命周期记录与待玩法事件共用256条/1MiB，不增加独立无限队列。已提交玩法事件在暂停时保留一次；暂停期间control向gameplay新发事件拒绝。事件按源显式域投递，未声明事件拒绝；物理领域事件归gameplay。
- 每次暂停状态变化增加路由修订。输入采用当前会话/路由身份；旧路由输入拒绝，不排队到恢复后。转换清除玩法有效输入；被阻断的持续来源须释放后重新按下。Interaction有序释放全部相关来源，Runtime独立拒绝暂停/旧路由/未中性输入。旧呈现UI点击仍由原session/document/node/view准入处理。
- 存档保存暂停、gameplay Tick、路由修订和合法待事件，不保存物理设备按下态。恢复使用中性输入和新会话身份，已保存的游戏暂停不被调试恢复/OS恢复误解除。N14-09生命周期继续由Runtime负责，玩法实例回调遵从玩法暂停；待事实仍受原总预算，退出领域退休不依赖Guest。
- 动画/音频逻辑clock按gameplay Tick读取；Presentation在转换或时钟边界将其映射为原输出格式中的全局时间锚与暂停状态，保持输出/设备身份和版本。只处理已声明的时钟和实际失效项，不按Tick复制全World，不新增VM、线程或并列运行时。

## 实施与验收

顺序：源/SDK准入 → Runtime事务、双时钟、事件/生命周期资格 → 领域时钟与提交投影 → Interaction释放/路由及Host接线 → 原断言和新负例 → 三桌面普通双Host/无头 → 实际替换路径清退及计划同步。

验收保留原A1/A2/A3全文：菜单继续工作、物理位置/导航进度/动画音频时钟停止，恢复无追赶；覆盖持键、多来源释放、失焦/断连、旧呈现、场景替换、暂停存读档、事件饱和及重放。交错调试暂停/单步/OS挂起只解除各自原因。新旧合同分别验证输入拒绝、global/gameplay Tick、实际呈现和退出退休。

完整Electron菜单/调试集成归N14-04/05；外围继续暂停。N13/Web未完成项、原TS4/Control预算/SDK冻结表/GPU/静态矩阵/历史源证明、性能和实体设备资格分别保留，不能用本轮功能结果覆盖。

## 已确认的接线细节

Physics Server 的内部步序使用 gameplay Tick，World 提交仍使用 global Tick；恢复分别验证这两个时钟，原 solver Tick 冲突及姿态一致性检查不删除。暂停后的物理存档不伪造 solver 步数。Presentation 通过 Animation Server 的纯时钟重锚函数复用已验证的领域数学，因此增加 native-presentation → animation 依赖；不访问 Animation Runtime 驱动或 World。

## 验收、清退与独立缺口

[验收报告](../../../artifacts/engine-product/N14/10-game-pause/acceptance.json)绑定最终2685份原生、1622份Host源码和三桌面普通release。每个目标验证暂停旅程/退出读档4项、原场景交接4项、原行为生命周期4项、旧2D/3D双Host4项与旧入口拒绝4项；无头暂停6项、场景7项、行为8项。菜单持续更新、玩法状态冻结/恢复、暂停存档/退出后读档、真实呈现、零驻留和领域退休通过。普通路径由语义输入重放驱动；物理多来源/释放、旧呈现、事件预算、Physics/Navigation、基础动画音频时钟与调试/OS交错另有原断言及定向回归，不冒称实体设备或全部领域在同一画面完成测量。

完整Rust回归通过，Runtime376项；另补跑Interaction全部24项通过。261原库身份、225ignored及1073个受影响文件原assert调用保持；原90任务/270条条件不变，其余89任务保持。Layers、Guard、Contracts、Compiler、Host、World通过。Composition保留原冻结SDK名称表失败：原3个game-flow名称差异不变，本轮2个暂停接口在当前演进登记，冻结原断言不改；Control最终仍为原fixture budget失败，TS仍为原4诊断。第一次最终Control的C2在并行编译期间子进程未正常退出，原包装未记录根因；编译结束后原门禁/60秒时限复验C2通过，首次失败保留且不加入历史基线。原GPU、静态矩阵、历史来源证明及各失败尝试保留。

实施时原断言捕获SDK存档回执元数据不对称，现改为内部类型字段交付替换时钟，原SDK JSON形状保持。暂停后的Physics步序/恢复分别使用玩法/全局时钟；冷恢复按真实checkpoint组件复验控制写权限。新路由元数据计入原输入总字节预算，冷启动路由批次先完整验证再安装。开发阶段编译/夹具/旧输入声明/重放释放错误、来源变化构建和失败尝试保留，不能以最终通过删除。

实际清退是选入合同的原位替换：无条件玩法阶段推进、global Tick充当玩法时钟/solver步序、持键穿透恢复以及逻辑锚直接当作输出全局锚。原调试/OS暂停、未选入合同和受支持旧版本继续有效，没有转发壳、第二World、每对象VM、额外线程或逐Tick全World复制。详见[迁移核查](../../../artifacts/engine-product/N14/10-game-pause/migration-review.md)。

仍未实现：任意timeScale、每对象时钟、控制/玩法动画音频混合、高级动画controller/root/action/events/deformation与暂停组合、活动分区/驻留/网络组合、移动/Web新暂停合同；这些均准入拒绝。完整Electron菜单/调试和制作流程归N14-03–07。外围扩展暂停，原N13/Web缺口、缺SDK/设备的NOT_RUN、性能与实体设备资格继续独立。
