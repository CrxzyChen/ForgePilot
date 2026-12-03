# 导航与完整物理存档

2026-09-28，ED-07/ED-09 开发增量，复合验收未完成。

## 当前修订的有效复测

`node scripts/check-r10-navigation-project.ts --obstacles --save`：
`artifacts/r10-navigation-host-save-v1/run-mhVlEJ/result.json` PASS。
3D/mixed、direct/Worker、三个保存边界的12组恢复续跑，以及原有六次
501 Tick的到达/取消/换目标检查通过。

随后使用修正后的执行器：
`python -X utf8 scripts/check-r10-physics-prefab-player-save.py artifacts/r10-navigation-host-save-v1/run-mhVlEJ --navigation`，
`artifacts/r10-navigation-player-save-v1/run-l9v4l0ix/result.json` PASS，
failure为null，六组实际案例齐全。独立writer/reader、每组32 Tick续跑和
最终完整AIGEXEC2字节与两种Studio宿主一致，源/二进制/产物哈希保留。

新增独立复核器 `scripts/verify-r10-player-save.mjs`，重算当前显式输入、
原始产物摘要，核对矩阵、PID/退出码、逐Tick编号、最后完整检查点摘要及
两种Studio参考字节。执行当前目录通过，见同目录 `verified-summary.json`。
同一复核器验证物理定义拒绝六组通过，并对旧run-031og8bi明确退出1，
拒绝将空failure字符串当作无异常。复核不替代真实窗口或性能测量。
下文旧报告撤回仍有效，本节提供新的替代证据，不改写旧文件。

证据纠正：`run-031og8bi` 的Player报告虽然写了PASS，实际cases为空、failure
为空字符串。旧执行器将无消息AssertionError误判为成功；该报告不能证明
六组跨宿主续跑。执行器现已保留异常堆栈、按异常是否发生判断终态并检查
案例数量；已完成本页首节的新复测，下面保留原报告路径供追溯。

导航核心原有独立存档现已接入脚本宿主完整物理检查点。含导航的外部
封装使用 `AIGEXEC2` 与独立校验域；不含导航继续生成原有 `AIGEXEC1`。
传输与宿主文件封装保持其既有版本，内部导航格式为
`native-navigation-driver-save/1`，导航世界字节上限 512 KiB，代理上限 128。
普通组件检查点仍不能冒充物理/导航存档。

导航保存包含源绑定的世界、请求及搜索进度、障碍版本、跟随游标和脚本
读取的上一 Tick 结果。恢复从当前源保留几何、代理到物理体映射、速度、
锚点和写入权限，先由导航核心恢复候选，再校验观察结果与请求版本、状态、
迭代数及物理角色是否相容。活动 token 从已准入请求重建，不接受外部权限。
待提交导航/障碍指令、失败执行不能保存；所有候选完整准入后宿主才替换现场。
导航源几何保留在常驻驱动用于冷恢复；没有新增逐 Tick 全世界复制。

## 普通项目发现缺陷及修复

第一次普通项目运行失败：
`artifacts/r10-navigation-host-save-v1/run-41tru5/result.json`。
原因是 `inspectNativeRuntimeSelection` 仍无条件拒绝物理＋保存邮箱组合，
令 SDK 发现返回 `invalid-configuration` 和空操作列表，尽管 loader 已支持。
已删除这一过时拒绝，保留 manifest、物理、导航、声明类型及权限检查；
SDK 成本/能力描述与模板参考同步要求使用安装宿主的完整保存路径，未将
selection-checked 解释为性能或已安装 Player 资格。

## 冻结合同与证据

- [宿主核心](R10-NAVIGATION-PHYSICS-SAVE-v1.json)：
  `artifacts/r10-physics-execution-checkpoint-v1/run-33I1lH/result.json`，
  251 通过、0 失败、6 项既有外部动画夹具忽略。新增检查覆盖 20 个保存
  边界后各 9 Tick 完整续跑、障碍更新、取消、换目标、角色删除，以及
  伪造观察版本/跟随状态、源变化、格式混淆和待提交指令拒绝。
- [Studio/Worker](R10-NAVIGATION-HOST-SAVE-v1.json)：
  `artifacts/r10-navigation-host-save-v1/run-new5pS/result.json`。
  普通 3D 与 mixed 项目，在 Tick 11（障碍重规划）、202（取消并删除墙）、
  203（换目标）保存。直连/Worker 共 12 组；关闭 writer 后重开会话，
  逐 Tick 续跑 32 次，完整保存数据及组件投影与未中断参考一致。直连
  PID 不同；Worker 是新会话，不宣称复用 Worker 等于新 OS 进程。
  原有六次新进程 501 Tick 绕障、到达、取消与换目标断言也通过。
- [Player 新进程](R10-NAVIGATION-PLAYER-SAVE-v1.json)：
  `artifacts/r10-navigation-player-save-v1/run-031og8bi/result.json`。
  **无效历史证据**：未完成六组案例，不能证明每Tick轨迹或最终完整
  AIGEXEC2字节与Studio/Worker一致；不得据报告中的PASS标记计通过。
- 既有物理 Player 回归：
  `artifacts/r10-physics-player-save-v1/run-fdi9fn43/result.json`，25 通过、
  1 项既有导出包 actor 忽略，包含 AIGEXEC1 旧路径恢复。

导航核心 `cargo test --locked -p ai-game-navigation --lib` 23 项通过；
定向 TypeScript 使用项目的 allowJs 配置通过，两份技能结构与六种模板
初始化通过，初始化证据 `artifacts/p38-project-knowledge-uVe4Dj/evidence.json`。

当前宿主与Studio/Worker手动存档及有效Player复测共同覆盖声明的三条执行
路径一致性。仍需导航 SDK
保存邮箱完成/重试矩阵、真实窗口与输入/图像、AI 旅程、代表负载及发布资格；
独立测试进程不等于独立发布包验收。R10 保持 1/15，历史失败不改写。
