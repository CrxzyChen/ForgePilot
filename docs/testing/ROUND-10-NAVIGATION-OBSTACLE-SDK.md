# 导航动态障碍 SDK 接入

2026-09-28。ED-09 开发增量；P61-02 未验收。冻结合同：
[R10-NAVIGATION-OBSTACLE-SDK-v1.json](R10-NAVIGATION-OBSTACLE-SDK-v1.json)。

## 游戏接口与权限

普通 `/7`、mixed `/8` 项目沿用显式导航选择及 3D 物理合同。
导航源可声明 `obstacle_writers: ["game:navigation-system"]`，只接受
已安装且不重复的系统 ID；省略时不授予障碍修改权限。此权限作用于
该导航世界的障碍目录，不从组件 writable 或对象命名空间隐式推导。

`ctx.readNavigationMesh()` 返回已提交的网格修订与最多 16 项独立障碍副本。
`ctx.updateNavigationObstacles({expectedRevision, changes})` 接收稳定 ID 的
盒形 upsert/remove。跨系统共享每 Tick 16 次修改预算，目录最多 16 项；
同 Tick 重复 ID、旧修订、非法边界、未知删除、越权与过期回调拒绝。
检查回调生命周期和权限后才读取传入对象的 JS getter。

脚本回调只完成有界准入并排队；全部脚本成功后先提交目的地和取消，
排除已删除角色，再以角色实际物理锚点应用一次障碍更新、推进查询并
生成角色运动。重规划保持目的地版本，替换活动网格 token。取消结果
保留为历史状态，退出活动跟随集合，不会因后续网格变化重新发起路径。
同内容更新不改网格修订、不重新生成；所有回调只读到上次提交结果。
脚本失败丢弃排队修改；引擎阶段失败禁用会话，不声称求解器整体回滚。

这些盒形障碍改变寻路区域，不创建物理碰撞体。游戏通过已有物理创作、
Prefab 和销毁合同处理碰撞体；不能把导航目录变化当成物理创建成功。

## 生成修正与成本

实际物理绕障测试首先发现：网格状态为 ready，但角色停在墙边，位置约为
`[1.7000003, 1.26, 1.2601]`。后端障碍标记测试单元中心，未覆盖所有与
盒边相交的单元。修正为盒形 XZ 边界扩展半格后标记，再执行角色半径
侵蚀。保持原 0.15 抵达容差、0.01 转角距离及固定 Tick，没有扩大容差。

生成源身份加入 `native-navigation-cook/2`，旧算法的核心存档不会冒充
同一派生资源继续使用。源 JSON 仍是权威；这是明确的生成身份变化，
不是旧存档迁移实现。

变化时复用静态紧凑高度场，最多 16384 cells/spans；有界复制、障碍标记、
生成网格与最多 128 个代理重规划均在模拟宿主中执行。没有源几何重复
栅格化，也不宣称瓦片局部重建。SDK 声明和发现合同注明成本、限制及
可见性；计数通过不等于耗时或输入响应资格通过。

## 验证范围

- `node scripts/check-r10-native-navigation-sdk.ts`：10 项 SDK 测试包括
  三个新建执行器的真实物理绕障、换目标、取消、删除、无效准入和隔离；
  同内容更新不增加生成计数，两次有效更新共生成三次、源栅格化一次。
  核心 23 项、共享宿主 231 项、进程适配器 7 项通过；6 个既有外部
  动画夹具仍忽略。记录 `artifacts/r10-native-navigation-sdk-v1/run-gmtAwr/result.json`，
  未将忽略项计为通过。全区域阻挡返回 NAV_NO_WALKABLE_SURFACE，
  未提交障碍更新或推进物理，后续 Tick 返回 SDK_SESSION_FAILED。
- `node scripts/check-r10-navigation-project.ts --obstacles`：普通 3D/mixed
  模板、实际类型声明与编译器，各三个新进程，1/8/8 Tick 批次，绕障抵达、
  无效源拒绝及取消后障碍移除通过。记录 `artifacts/r10-navigation-obstacle-project-v1/run-yN32NX/result.json`。
  静态模式 `artifacts/r10-navigation-project-v1/run-s4tEhy/result.json` 也通过。
- 核心运行 `artifacts/r10-native-navigation-core-v1/run-EfGPUh/result.json`
  包含修正后核心及三个新进程存档继续执行比较；SDK 发现/MCP/独立模块
  打包见 `artifacts/r10-native-sdk-description-v2/run-ytQ2IX/result.json`。
- 五份报告的 1060 项来源哈希及报告中的日志哈希与当前文件一致。
  首次墙边失败的工具输出摘录保存在
  `artifacts/r10-navigation-obstacle-project-v1/first-failure.json`，未捕获当时
  完整来源哈希，明确仅作问题历史，不作为资格证据。
- 新项目玩法技能新增按需导航参考，包含源格式、写权限和实际抵达验证。
  技能结构检查通过；源码和搬迁模板的 2D、3D、mixed 六种初始化组合
  逐字节传播通过，见 `artifacts/p38-project-knowledge-tYDR5n/evidence.json`。
  模板传播不等于真实 AI 制作旅程。

后续[独立 Player 与实际窗口验证](ROUND-10-NAVIGATION-PLAYER.md)已通过，
原生宿主投影与 Player 一致。尚不证明实际 Studio 渲染、完整窗口输入或 AI 制作
旅程、完整物理磁盘存档、代表规模性能和生命周期资格。状态 IN_PROGRESS，
qualification 为 NOT_RUN，不增加 R10 完成分子。
