# N14-03 场景与玩法组装

2026-11-15，计划修订135，有界完成。实施前冻结的源身份、13,971份快照、90任务/270条原条件及失败记录位于 `artifacts/engine-product/N14/03-scene-gameplay/`。原A1/A2/A3仅在取得下列实际制作与运行证据后提升PASS；原条件全文不变，其他89任务不变。

## 有界合同与状态归属

- 项目源是场景、Prefab、模块、System权限、行为槽、输入域和场景目录的唯一持久定义。DocumentSession持编辑草稿/保存代际；SceneAuthoringService只产生有界变更，WorkspaceTransactions持来源检查、候选验证、提交与撤销重做。AI来源仍经过原ChangeSet预览/审批；不能用验证脚本直接写成品工程替代普通制作。
- 显式场景源操作 `native-scene-source/1` 通过原 `scene.duplicate` 的可选 `runtime` 参数选择；包含新场景语义ID及新运行清单路径。复制同项目内已选运行配置，保留版本、模块、资源引用、权限、game-flow、Behavior/2和game-pause定义；仅改变新场景路径/身份及目录项。不猜测新对象的写权限，不自动升级旧项目，不复制运行World或VM。
- 普通复制不选新合同，保留原文件复制语义。新操作必须沿原事务一次交付场景文件、运行清单和目录；源清单/目录作为来源守卫。目录沿原1–256项/1MiB，单运行清单沿原1MiB；冷操作读取元数据总量最多8MiB，并继续服从原事务、ChangeSet及项目更小预算。路径、重复ID、现存目标、缺失/歧义绑定、过时来源或超量在预检拒绝，不开始写入；写入期I/O中断沿下述原日志恢复合同处理。
- 场景路径重命名同步有类型的运行清单scene字段、项目/设置/构建入口；不搜索替换脚本字符串或对象ID。被运行目录引用的场景不能直接删除，避免留下静默断链。复杂入口重组、跨项目迁移、任意脚本重写与嵌套Prefab继承不在本轮范围；无法安全解释的组合明确拒绝。
- Runtime继续独占N14-08进度/交接、N14-09生命周期阶段、N14-10暂停/玩法Tick/事件，World持组件与对象结构。Application仍组合原单候选替换、存读档和调试/OS控制；Interaction持暂态输入及释放屏障；Presentation消费提交投影；Servers/Platform不增加制作或玩法权威。
- 原Compiler决定可运行性。制作阶段保持既有候选格式/选入验证，实际运行前复用完整编译、版本/资源闭包和N14-01来源交接，不把文件创建或命令注册当成已支持。显式组合game-flow/1、Behavior/2及game-pause/1，控制/UI继续而玩法冻结；活动分区/regions/网络、高级动画混用和移动/Web新暂停合同继续拒绝。
- 原事务的“原子”指来源核验、逻辑历史提交及日志恢复，不声称操作系统提供多文件瞬时替换。普通文件 I/O 中断仍保留 prepared 日志；下次打开/写入核对完整集合后恢复，外部冲突保留现场并拒绝覆盖。原 R17 部分文件替换失败断言与 P35 崩溃恢复合同保持。

## 实施顺序与验收

1. 冻结基线并复现场景路径/运行定义断链；实现冷源关系操作及原事务接线，保留普通复制和原断言。
2. 在既有Studio场景操作区接入显式复制运行场景；沿现有对话框、busy/error状态与源文件编辑工作流，不新建泛化玩法Manager或第二套编辑状态。
3. 从实际Electron普通创建入口制作两个场景、可复用对象和独立实例；修改参数、撤销/重做、关闭重开，在第二场景复用。脚本、注册表和运行配置通过真实文件编辑/预览审批交付；必须取得完整来源和真实界面证据。
4. 使用已支持SDK实现输入→目标推进→胜负/重开→关卡继续→UI反馈，接入行为初始化/退休及游戏暂停；同源Windows/Linux/macOS普通Player、Studio NativePreview和适用无头比较语义结果与退出退休。原入口另行回归，完整UI制作/调试/离线发行仍由N14-04–07验收。
5. 在既有较大工程隔离副本复核引用关系、刷新及ChangeSet容量：区别已修复的引用扩散/JSON展开、未独立归因的超时及真实容量拒绝。不得扩预算、截断引用或把历史失败删除；性能仅记录观察，不提升资格。
6. 实际清退被替换的单文件重命名/逐文件候选视图等路径；完成后更新唯一计划、架构、工作流、Checklist和镜像。原三条验收全文及其余任务状态保持。

外围扩展继续PAUSED_BY_OWNER；N13/CA/Web代码缺口、SDK/设备/环境NOT_RUN、原TS4、Control预算、冻结SDK差异、GPU/静态矩阵/历史来源证明及225 ignored分别保留。性能、实体设备和完整发行资格不由本轮功能证据提升。

## 实际职责与清退

| 模块 | 实际代码与状态归属 | 本轮替换、保留边界 |
| --- | --- | --- |
| Studio UI / DocumentSession | `Workbench.tsx`沿原对话框、busy/error及保存交接；源草稿仍只有DocumentSession持有 | 新增显式“复制运行场景”；未保存草稿先拒绝。普通新建JSON发送合法空对象，后端校验保持；未增加运行状态副本 |
| Scene制作 | `scene-authoring-service.ts`复用`scene-runtime-authoring.ts`，后者仅在一次冷操作内读来源并产生候选 | 复制保留版本、模块、权限、Behavior/2及暂停定义；新场景和清单独立。路径重命名替换原仅修补项目入口的逻辑；不重写脚本字符串或猜测权限 |
| 文件树与事务 | `studio-command-registry.ts`共用有类型的Scene关系操作及完整候选Map；`transactions/index.ts`检查全部before状态 | 清退文件树重命名/删除绕行与逐文件对旧磁盘校验。普通二进制移动仍按原32MiB/精确bytes处理；原R17部分写入失败与P35恢复/外部冲突断言保留 |
| JSON源格式 | `authoring-json.ts`持唯一原格式算法，Scene/Prefab及运行元数据共用 | 旧私有重复算法删除；compact/空格/tab/EOL/首尾空白保持；不借本轮展开大型源文件 |
| Compiler / Runtime / World | 原编译准入、来源交接和唯一运行实例 | 制作定义通过原编译；Runtime提交进度、行为阶段及暂停，World持对象/组件。2685份原生代码未改，没有第二套VM、World、调度或服务 |
| Application / Presentation / Interaction / Servers / Platform | 原候选安装、提交投影、输入释放屏障、领域与设备所有者 | 新制作操作不直接访问GPU、设备或活World；运行按原合同消费源定义，未知/regions/网络/移动Web混用继续拒绝 |

调用方向为：原UI/MCP命令 → Scene源关系候选 → WorkspaceTransactions来源守卫/完整候选校验/历史 → 保存源；普通预览再沿N14-01交接 → Compiler → Application → 唯一Runtime/World → Systems/Servers与Presentation/Platform。两条链只通过已保存且核验的源定义交接，不共享可写运行状态。

## 本轮验收与限界

总记录：[acceptance.json](../../../artifacts/engine-product/N14/03-scene-gameplay/acceptance.json)，来源及原断言保留：[preservation.json](../../../artifacts/engine-product/N14/03-scene-gameplay/preservation.json)。

- **A1 PASS**：Windows普通Electron新建表单、两个Actor与Prefab、参数修改/撤销重做、真实Monaco源编辑保存、显式复制运行场景、关闭重开、第二场景再次实例化及普通预览启动/停止，共6组；生成工程57个源文件逐项绑定。960宽/150%缩放与普通运行画面已检查。只接管系统目录选择，不直接写成品夹具替代制作；模板初始化实际带入生命周期/暂停说明及引用资源。
- **A2 PASS**：同一实际制作工程在Windows、Ubuntu、macOS各完成普通Player/Studio两条玩法纵切、无头6阶段及旧2D/3D入口4条/原拒绝4条。输入推进目标，继续携带进度，失败重开重置health并保留coins，Behavior/2初始化/启用各2实例；菜单继续、玩法坐标/时钟冻结、恢复并提交HUD反馈。运行报告无failure，有真实呈现帧，窗口/渲染/音频/worker退出退休通过。三端2685 native/1626 host及脚本hash一致。语义输入回放不代表实体按键或端到端延迟验收。
- **A3 PASS**：较大工程隔离副本复核原2条引用、实际Inspector重复选择2/4条引用及普通刷新；当前7790符号/13685边不再展开为单对象依赖。1,261,017字节源编辑保持原格式与字节量，重复预览/批准/应用、撤销/重做、过时批准拒绝及整源指纹恢复通过，原64MiB与16操作预算不变。历史刷新超时未独立归因，不宣称修复所有超时或取得大型工程性能资格。
- **回归**：24/24定向检查、Layers、Guard4/4、Contracts3/3、Compiler3/3、Host4/4、UI合同及历史恢复/源序列化通过。1515份已有检查文件逐字不改；TS原4诊断、Control2/3及原Workbench三条lint诊断保持。原生2685份完全未改，仅按来源复用上一轮完整Rust结果（376 Runtime、261原库身份、225 ignored），不声称本轮重跑完整Rust。
- **失败记录**：制作验证中遇到的SDK隔离包、剪贴板/定位器、测试源类型及普通空JSON创建问题均有失败日志和后续证据；Linux/macOS首轮误用旧debug程序的合同拒绝保留，最终三平台均用来源核对的release程序。原GPU、冻结SDK/static matrix及历史来源证明缺口不改判。

当前下一项为N14-04。完整UI制作/字体资源一致、调试、退出读档恢复、离线交付分别由04–07验收；本轮不代验Linux/macOS完整Electron创作界面、不扩展嵌套Prefab继承、跨项目迁移或任意脚本重写。外围扩展继续暂停，环境SDK/设备NOT_RUN、未实现代码与独立性能/设备/发行资格继续分账。
