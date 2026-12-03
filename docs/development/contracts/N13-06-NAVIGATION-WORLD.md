# N13-06：有界区域导航、动态共享入口与网格驻留

状态：DONE（显式有界区域图／派生导航网格驻留功能子集）。2026-11-14完成冻结、实现与来源绑定验收；原计划80项/240条件不改。

## 本轮合同

显式选择 `native-scene-navigation/3` → `native-navigation/4`（仅3D）与 `native-navigation-regions/2`。原导航/1–3、区域/1、旧存档和2D/避障选择保持严格原策略，不隐式升级。

- 最多256个冷声明区域、1024条双向共享入口连接；最多1–8个驻留网格，沿用原单次advance最多一次冷构建、64个查询工作单元、128代理、4096原生迭代。新区域路径最多512点；旧路径仍128。总冷几何保留65536顶点/131072三角形，坐标沿用有限±100000范围。预算超限明确拒绝，不声称无限世界或稳定帧率。
- 连接两端仍是同一个位于两区包围范围内的共享入口点。支持移动该点、删除冷声明连接以及切换冷声明区域可用性；不动态添加区域/连接、变更几何或重写连接端点所属区域。移到不可走位置时真实局部查询失败，不伪称成功。跨空隙跳跃、传送、移动平台搭乘和任意off-mesh link未交付。
- 每Tick至多64项拓扑变更，带精确 `expectedRevision`；一批内同一对象不能重复。所有预检完成再提交；无变化不递增版本。有变化递增地图版本、先清除全部原生查询/route引用，再退休禁用区域网格、更新邻接并从Physics当前位置重排未取消请求。取消状态保留，不因拓扑变化复活；旧Token明确过时。禁用起终点报告区域不可用；中间断路报告路由不可用。
- SDK `updateNavigationRegions` 只排队 `navigation-region-update/1`，`readNavigationRegions` 读取已提交版本/数量/驻留摘要。新选择要求至少一个System同时具备全部声明代理的写权限；调用方也必须同时拥有所有代理绑定transform权限，不能拼接多个System的权限。源和SDK作用域、guest失败丢弃、求解阶段失败终结沿用原Runtime。导航位移仍由Physics在原共享256命令预算中执行。
- 新区域完整存档 `/2` 保留不可变源哈希、地图版本、当前连接/可用性、查询/取消/跟随状态、精确FIFO及网格LRU。区域子存档沿用524288字节上限；代理数和单路径点数上限不能推出任意组合都可保存，超限返回`NAV_SAVE_LIMIT`，不截断状态。恢复先校验冷目录与预算，再重放同一查询器到保存工作量并核对结果；先丢弃原生引用再恢复驻留。候选失败不得替换会话。待提交拓扑意图禁止捕获。组件回滚不代表求解器或文件I/O回滚。

## 职责、状态与依赖

| 所有者 | 责任与唯一状态 |
| --- | --- |
| Schema / Compiler | 冷区域/入口/几何、版本、预算与Physics代理闭包；只输出语义DTO |
| Navigation Server | 区域图、地图版本、可用性/连接当前位置、查询Token/FIFO/路径、网格/查询引用与LRU；复用现有Detour查询与区域所有者 |
| World Systems | 代理组件绑定、全代理权限、待提交有界拓扑意图、已提交观察；从Physics采样重规划起点并交付运动意图，不复制地图或网格 |
| Runtime / Scene | 固定Tick/提交/失败、活动权威、完整保存及候选安装；本轮不把导航网格逐出当作World实体卸载 |
| Physics | 最终碰撞与权威位置；无导航网格/路线所有权 |
| Resources / Storage | 原冷内容字节与租约、实际存储事务；区域几何仍是已准入冷源，不新增隐藏文件读取或后端句柄 |
| Presentation / Platform | 消费普通已提交实体变换；Platform仅提供原设备/文件事实，不参与路线、可用性或世界分页策略 |

调用方向：冷源→Compiler/Runtime准入→Systems排队/权限→Navigation变更与查询→Physics权威运动→World提交→普通Presentation。Topology只在成功guest阶段后提交；旧静态区域路径与新动态选择复用同一网格驻留、局部查询及恢复实现。

本轮的“驻留”限定于派生导航网格。完整ECS/Physics/Behavior权威分页、跨内容包异步几何流送、原点重定位、更大规模邻居查询/人群吞吐不在本轮交付，原Scene活动与Resources租约合同不改。

## 实施与验收

1. 冻结2569 native/1587 host输入、计划105、原断言和失败；先跑当前Rust基线。
2. 提取区域图策略，接共享入口移动/删除、可用性、版本原子预检、引用先退役与完整区域存档；旧静态算法不复制。
3. 显式Schema/Compiler/SDK、Systems全代理权限/延迟提交/失败丢弃、Runtime恢复准入与能力档案。
4. 中立长距离跨区（超过旧64区）、移动/删除/不可用/重启用、旧Token、查询中取消、预算/越权/失败、暂停/退休、完整存档精确续跑；同时保留原静态区域、2D、避障、物理、渲染断言。
5. 当前源码三桌面普通Player/Studio NativePreviewService、Windows原51项/端、浏览器原13项及新能力明确拒绝；全Rust、ADR0029八组、分层变异、SDK与普通编译边界。支持只按实际源码/构建/目标记录。
6. 清退重复静态专用路由/恢复假定，保留旧显式版本与历史495条退休路径；更新架构、唯一计划、迁移/证据及文档镜像。

独立未完成：N13-02 A1与移动设备/签名；Web物理/导航等缺口和其他浏览器；N08/N09/C11性能、规模/长时稳定性及设备矩阵。本轮不重算完整Electron壳或移动二进制资格。

参考：[Godot NavigationServer3D](https://docs.godotengine.org/en/stable/classes/class_navigationserver3d.html)、[NavigationLinks](https://docs.godotengine.org/en/stable/tutorials/navigation/navigation_using_navigationlinks.html)。Godot的任意距离链接及专用穿越行为不等同于本轮有界共享入口。

## 来源绑定验收（2026-11-14）

总记录：`artifacts/engine-product/N13/navigation-world-final-evidence-01.json`；28项生产输入迁移见`navigation-world-migration-01.json`。独立未完成档案见`navigation-world-open-qualification-01.json`，门禁文本修正见`navigation-world-validation-amendment-01.json`。当前2574 native/1592 host输入绑定三桌面release和WASI构建；历史PASS不替代本轮证据。

| 验收 | 结果与边界 |
| --- | --- |
| Navigation Server | 原60+新增4共64项通过；96区域/单网格驻留、查询引用先退役、原子拒绝/版本/取消、移动删除/不可用、精确FIFO/LRU恢复及篡改拒绝 |
| Systems／Runtime | 新增4项通过；958单位真实Physics运动、查询中外部完整恢复与2501 Tick续跑一致；延迟提交、取消不复活、expired callback、全代理权限、64预算、raw f64越界、重复命令及guest失败丢弃。2501 Tick是功能场景，不是长时/性能资格 |
| Compiler／SDK | 原4+新增2共6组Compiler测试；单一SDK流程11、安装原93+新增3共96项通过；两个readonly可选语义方法只在显式3D graph选择开放，旧版/2D不升级 |
| 普通三桌面 | Windows x86_64、Ubuntu x86_64、macOS aarch64，各18例：区域图2、原导航4、原物理4、原混合2、原高级物理2、原高级渲染4。新场景实际958单位运动、连接/可用性、取消、暂停、真实文件保存/加载回退及继续呈帧、进程/资源退休均通过；Studio为NativePreviewService，不重算完整Electron壳资格 |
| Windows原业务 | 原51项/端通过，原输入、阈值、分析器和断言保持 |
| 浏览器 | 当前WASI与离线包，真实Edge原13项和原10项合同通过；有效navigation/4源明确拒绝Web导出，Web未获得物理或导航能力 |
| 架构门禁 | ADR0029八组28项；原499+新增27共526依赖/变异控制；普通release88项编译正反例；无新增Platform导航策略、重复查询器或Host转发 |
| Rust／保留检查 | 全量1796成功/0失败/224ignored，原261项覆盖；上一轮2958用例/17596断言、历史2958用例/17478断言序列保持，当前冻结73份及历史72份TS测试保持，2185份ignore来源和495条历史退休路径保持 |
| 原失败与迭代 | 原TS4诊断、GPU7成功/1原shadow顺序失败、历史SDK哈希/数量FAIL保留；新增夹具边缘终点不可走、过早到达断言、SDK夹具配置与远端shell换行等失败逐次留档，未放宽原检查 |

旧路径清退：原`new_regions`与区域恢复通过单一显式版本策略复用网格/局部查询/FIFO/LRU；新增`topology.rs`只持Server状态。Compiler原几何/代理验证提取为单一函数，两种源复用；Systems只新增有界待提交意图和授权，不复制地图。保留旧显式合同不等于保留旧平行实现。实际迁移位置、前后哈希与职责见迁移记录。

独立未完成保持：N13-02 A1及移动二进制/系统中断/实体设备/签名；Web未开放能力和Firefox/Safari/移动浏览器；N08/N09/C11及人群吞吐/规模/长时稳定性；完整ECS/Physics/Behavior分页、异步内容几何流送、原点重定位和任意off-mesh穿越。本轮不提升这些项目的资格。
