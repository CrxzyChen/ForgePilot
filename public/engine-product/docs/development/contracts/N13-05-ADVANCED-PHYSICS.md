# N13-05：有界布娃娃、弹性节点软体与高级约束

状态：DONE（显式有界3D骨段布娃娃／节点弹簧软体功能子集）。2026-11-14完成冻结、实现与来源绑定验收。原计划80项/240条条件不改；前置N12-07。

## 合同与支持子集

显式选择3D `native-scene-physics/4` → `native-physics/6`，保留原复合体、固定/铰链/定距，增加球铰和阻尼弹簧；必须携带 `assemblies`，允许空数组以只使用高级关节。旧创作/1–3、Runtime/1–5与外部solver存档/2–3保持严格原策略，不能塞入新关节或整组状态。新solver存档/4包含完整原后端状态、关节连接/impulse及整组定义/模式，仍受32MiB限制和来源权限验证。

- 布娃娃 `ragdoll`：2–32个实体骨段，每段绑定同一Scene内一个已声明dynamic刚体及transform；内部固定/铰链/球铰构成连通树。整组以 `driven` 或 `simulated` 唯一驱动。driven采用运动学体和显式完整世界空间姿态，内部约束暂时断开；simulated恢复动力学和全部内部约束。切换保持当前姿态，清零线/角速度，不隐式推算释放速度或重置到绑定姿态。再次输入速度/冲量须在下一已提交Tick，避免同Tick双驱动。
- 软体 `soft_lattice`：4–64个球形节点，dynamic节点与可选fixed钉点，全部内部边为显式弹簧；连通图最多256边，禁止重复端点边和自边，至少一个dynamic节点。弹簧采用仓库固定Rapier0.36的ForceBased隐式求解，rest length 0.001–1000、stiffness 0.01–10000、damping 0–1000；不改变原60Hz求解策略。节点碰撞体必须无本地偏移，半径为原Ball范围；边锚点为各节点中心，邻接碰撞关闭。其他节点/刚体接触仍按原layer/mask求解，属于球节点接触，不是连续三角面碰撞。
- 最多16组，累计512个成员、1024条组内边；成员与组内关节不能跨组共享，不允许组内成员连接组外关节。全World原8192刚体/8192关节预算继续有效。声明只能在冷准入建立，不动态增删拓扑/改变材料。新指令与旧运动/关节/创建/删除共用256命令预算；单组指令工作量受成员上限约束，且一个Tick内同组不允许重叠控制。
- 提供版本化 `physics-assemblies/1` 命令（mode、drive）、已提交模式查询和整组销毁；全部成员必须属于同一System写权限，callback作用域、取消和失败隔离沿用原机制。驱动输入必须恰好包含所有成员、语义ID唯一、位置有限且在原±10000边界、单位四元数。simulated拒绝drive；软体仅simulated，不提供本轮动态钉点/材料修改。组内关节不允许借旧连接API绕过整组策略；成员不允许角色/root-motion控制或单体删除。本轮整组销毁要求成员对象没有子对象；含子对象明确拒绝，不隐式级联。整组销毁一次准入所有对象/成员，清退组索引、关节、求解器和World绑定。

布娃娃实际可见输出是各实体骨段，软体实际可见输出是各节点实体的已提交transform，沿用普通Presentation/Rendering路径；不创建检查专用显示路径。自动蒙皮骨骼重定向、部分动画/物理混合、表面网格蒙皮/布料、FEM/体积守恒、撕裂/塑性、多体关节、完整车辆/轮胎/悬架模型与任意规模均未交付。后端存在SoftBody/FEM类型不代表此处开放其合同；本轮选用明确的节点弹簧模型，保留原后端soft_bodies为空的严格策略。

## 职责、状态与调用

| 所有者 | 唯一状态及责任 | 依赖/禁止事项 |
| --- | --- | --- |
| 创作Schema/Compiler | 冷组定义、节点/骨段/关节语义关系；尺寸、拓扑、唯一性、版本与Scene闭包准入 | 生成DTO，不持求解器或用编辑器模拟替代运行支持 |
| Physics Server | 刚体/关节、组定义与当前模式、成员索引、实际姿态/速度/impulse、完整solver检查点 | 整组原子预检后变更；复用同一Rapier World，无World/VM/Host或Platform依赖 |
| World Systems | 组→组件绑定、全部成员权限、待提交意图/共享预算、提交后的transform写回和恢复来源授权 | 不复制第二份可变模式/求解器，不逐Tick重新构建组或关节 |
| Runtime | 固定Tick顺序、guest成功后提交、失败隔离、暂停/恢复、完整存档组合与候选安装 | guest异常丢弃尚未应用意图；求解器阶段失败终结会话，不声称组件回滚能恢复solver或外部I/O |
| Animation/上层 | 驱动模式下提交完整语义姿态；项目决定何时释放/接管 | 本轮不新增蒙皮骨架共享写回；角色/root-motion与整组Physics驱动冲突明确拒绝 |
| Presentation/Rendering | 消费已提交实体变换，普通材质、相机、窗口和GPU资源仍归原所有者 | 不持软体/骨段物理模拟，不反写World权威 |
| Platform | 原设备/文件/时钟端口事实 | 不新增物理策略、组状态、专用线程或硬件依赖；无头仍不需要窗口/GPU |

```mermaid
flowchart LR
  Source["Schema / Compiler 冷定义"] --> Runtime["Runtime 准入 / Tick / 存档组合"]
  Intent["SDK / 上层语义意图"] --> Systems["World Systems 全成员权限 / 有界待提交"]
  Runtime --> Systems
  Systems --> Server["Physics Server 组 / 约束 / 唯一求解器"]
  Server --> Commit["World 已提交transform"]
  Commit --> Display["Presentation / Rendering 普通显示"]
  Server -. "完整solver状态 / 来源授权" .-> Runtime
  Runtime -. "Storage执行外部I/O" .-> Platform["Platform 文件 / 设备事实"]
```

新能力声明 `server:physics-assemblies@1` 依赖原 compound-joints/1；安装、Compiler准入、SDK可见与真实目标支持分别记录。Web仍不支持物理，受限移动合同/旧内容不隐式升级；本轮三桌面普通Player/Studio与浏览器原路径分别验证，N13-02原缺口和移动二进制资格独立。

## 恢复与清退

每个完整存档包含原求解器全部数值/质量/岛/接触/缓存/约束状态；新格式先验证组拓扑、模式与后端body type/连接一致，再执行原校验链、规范往返和冷源权限检查。恢复时不可改变组定义、冷形状/材质/钉点或私自获得驱动权。整组删除只允许全部成员消失，变更模式必须有单一System拥有所有成员权限。组与成员使用语义ID，禁止公共后端索引。

组创建/切换/关节修改后未完成solver step，不可捕获可恢复存档；待提交guest命令存在时同样拒绝。允许普通保存流程在提交求解后捕获；失败候选不替换现有会话。组件回滚、完整solver恢复和实际文件提交分别记录。

本轮没有旧布娃娃或软体所有者可删除；需要替换的是/3-only关节准入、旧固定关节种类分派、单体模式不可变假定和曝光于恢复校验的硬编码格式路由。保留旧版本原分支，新的统一策略/索引必须接入实际Server/Systems，不保留平行求解或Host兼容转发。历史495条清退路径继续检查不存在。

## 实施与验收顺序

1. 冻结当前2562 native/1581 host输入、原断言、计划103和失败；明确模型、预算、版本、恢复与准入。
2. Server高级关节、组所有者/完整批量预检、模式切换/驱动、软体弹性响应、整组退休与/4完整检查点。
3. Schema/Compiler、Runtime准入、World Systems/SDK权限与事务、来源恢复验证、能力档案及普通可见内容。
4. 固定中立骨段人偶和弹性节点体：驱动→释放→接管、地面/刚体接触、软体受力/回弹/钉点、暂停/恢复/销毁、保存重建精确续跑、越权/畸形/超预算/失败终结。原角色/触发/复合体/基础关节断言保留。
5. 当前源码绑定三桌面普通Player/Studio和原Windows51项/端；浏览器原13项及新物理明确拒绝。完整Rust、ADR0029八组、分层/变异/普通编译边界及SDK；记录实际失败与ignored。
6. 清退替换路径，更新唯一计划、架构、迁移/验收证据及镜像。原N13-02任务与性能/设备任务不改。

独立未完成：N13-02 A1、系统中断/实体移动设备/签名；Web Text/UI/游戏音频/3D/物理等能力及其他浏览器矩阵；N08/N09/C11性能；设备/发行资格。本轮有界模型功能通过不代表完整高级物理、性能或设备资格。

参考：[Godot布娃娃](https://docs.godotengine.org/en/stable/tutorials/physics/ragdoll_system.html)、[Godot软体](https://docs.godotengine.org/en/stable/tutorials/physics/soft_body.html)、[Rapier关节](https://rapier.rs/docs/user_guides/rust/joints/)。对照职责与能力，不承诺Godot模型/API兼容。

## 来源绑定验收（2026-11-14）

总记录：`artifacts/engine-product/N13/physics-advanced-final-evidence-01.json`；39项生产输入迁移：`physics-advanced-migration-01.json`；断言/退休：`physics-advanced-preservation-final-01.json`。当前2569 native/1587 host输入绑定三桌面release及WASI重新构建；历史PASS不替代本轮证据。

| 验收 | 结果及边界 |
| --- | --- |
| 关节／组所有者 | Physics Server 109项通过，其中新增4项：模式/完整驱动/释放零速度/接触/重新接管、弹性响应/回弹/钉点、预算/越权/部分删除原子拒绝、完整solver续跑/篡改拒绝 |
| Runtime／Systems | 新增6项：显式版本、callback作用域、全部成员权限、同Tick双向冲突、共享256预算、guest失败丢弃、整组销毁/恢复及单一System来源授权；组件回滚与solver恢复继续分开 |
| Schema／Compiler／SDK | 3组Compiler检查（保留原复合体检查）；单一SDK流程11、安装合同原90+新增3通过，只有显式3D physics/4开放3个readonly可选方法；旧版本和2D不升级 |
| 普通三桌面 | Windows x86_64、Ubuntu x86_64、macOS aarch64，各12例：新组Player/Studio 2、原2D/3D物理4、原混合场景2、原高级渲染4。实际呈现、暂停/恢复、驱动/释放/接管、整组销毁、真实文件保存/重载回退并继续、进程/资源退休通过；Studio为NativePreviewService普通路径，未重算完整Electron壳资格 |
| Windows原业务 | 原51项/端全部通过，原输入、阈值、分析器和断言不改 |
| 浏览器 | 当前WASI/离线包，真实Edge原13项、原10项合同通过；有效新原生物理源单独验证Web明确拒绝。Web没有获得Physics能力 |
| 架构边界 | ADR0029八组28项；原468+新增31共499依赖/变异控制；普通release88项编译正反例。没有新增Platform物理状态、独立求解器或Host转发 |
| Rust与原断言 | 全量1788成功/0失败/224ignored，261项历史覆盖。冻结前2948用例/17537断言与历史2958用例/17478断言序列保留，72份原TS测试和旧/3 Schema字节保留，2185份ignore来源及495条退休路径保持 |
| 原失败 | TypeScript4诊断、显式GPU7成功/1原shadow顺序失败、历史SDK哈希/数量失败保留原始FAIL。编译迭代/门禁旧证据失败另分类留档，未改原断言获得PASS |

实现拆分：`assemblies.rs`持组状态/原子批量策略；`joints.rs`复用原关节所有者；`checkpoint_advanced.rs`执行原完整校验链与新增模式一致性；`physics_assemblies.rs`只排队/鉴权；`systems/physics/checkpoint.rs`验证冷源不变及单一System授权。原Pose和整组drive共用唯一`set_pose`，没有重复的布娃娃/软体仿真。新能力显式准入；原版本、失败与ignore保持原意。

以上不关闭蒙皮/布料/FEM/完整车辆等更广模型，不证明稳定60Hz、规模吞吐或设备矩阵。N13-02任务对象及A1、Web未开放能力/其他浏览器、N08/N09/C11、实体手机/系统中断/听音/签名全部独立保留；本轮未重编译或验收移动目标。
