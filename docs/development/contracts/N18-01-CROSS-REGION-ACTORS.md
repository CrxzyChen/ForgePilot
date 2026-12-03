# N18-01 大地图中的跨区动态角色

玩家在 A 区生成一名同行角色，和它一起前往 B 区，在 B 区存档、退出，再打开游戏并返回 A 区。该角色在各段保留同一 prefab 来源、对象 ID、代际和业务状态。A、B 各有自己的区域系统，可从已提交的计数判断当前哪些系统正在更新。

## 制作约定

在既有原生项目的活动区域来源中显式选择 `native-activity/2`，使用原有 `focus`、`cells` 和 `systems`。在同一场景中选择 `native-object-behavior/3`，通过原有 prefab 模板创建动态角色。一个区域系统可以管理本区的工作；动态角色自身的模板系统保持全图活动，因此把模板系统列入区域系统表会在准入时报告冲突。

焦点使用已提交的 3D 世界位置。进入与离开活动区只影响所列普通系统的 fixed update。跨区本身不会触发角色销毁、重建或再次初始化。角色位置和业务数据继续由组件持有，生命周期沿用 World 的原始来源与代际。普通存档保存完整已提交 World，恢复校验活动来源、行为来源与原有权限。区外休眠、按区从磁盘装卸角色、物理驻留和多人同步各有独立语义。

## 验收

1. 同一制作源通过 Compiler 与 Runtime。旧活动版本加动态模板、新版本缺少正确模板、把模板系统映射到局部区域，以及原有未实现的组合仍被拒绝。旧版本的字段、摘要和原有检查保持。
2. 角色与焦点的实际位置越过两个不相交的活动区。两区普通系统按区域更新。角色在往返、B 区保存及新会话恢复后仍只有一个，代际、来源、组件数据和初始化次数连续。错误的恢复来源被拒绝。
3. 保存并重新打开项目，通过普通 Studio 和独立 Player 执行上述玩法。保留所用制作源、机器输入、存档和失败记录，区分功能回放与帧时、设备资格。

## 可运行样例

在本次构建的 Studio 中打开[已审阅并保存的项目](../../../artifacts/architecture-review/region-campaign-14b78833/authoring-UPQHzr/project/project.aigame.json)，或解压运行 [Windows Player](../../../artifacts/architecture-review/region-campaign-14b78833/authoring-UPQHzr/project/out/windows-release/Complete-character-budget-acceptance-1.0.0-release-win-x64.zip)。按 **B** 或使用游戏内的 **Travel with companion**，在相距 20,000 个世界单位的两个营地之间往返。

地图声明 101 个活动区。角色、技师焦点和相机从西营行至东营，东营完整存档在新进程中恢复，随后一同返回。Studio 和独立 Player 的 12 份存档均记录了同一对父子节点、代际 1 和 2、每个节点一次初始化，以及跨区持续增长的步数。独立包在项目源目录移开期间运行。[双端存档与构建记录](../../../artifacts/architecture-review/region-campaign-14b78833/summary.json)
