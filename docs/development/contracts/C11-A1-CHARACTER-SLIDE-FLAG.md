# C11-A1 · 角色下坡滑动标记

2026-11-06，实施前冻结。前置失败为 `artifacts/c11-footsteps-20261106/footstep-physics-01/result.json`：六个真实 Player/physics 会话均退出0，八项组件条件中五项通过、三项失败。实际平地走动及落地后走动已接地且位置改变，但两个脚步 voice 的 playSequence 总和为0，粒子 startTick/seed未触发。该记录不含私有 FootstepState 或 slidingDownSlope，不能单凭它断言求解器标记的因果。

## 职责与边界

- Rapier `EffectiveCharacterMovement.is_sliding_down_slope` 的现有注释定义为坡度超过 `min_slope_slide_angle` 导致的下滑。引擎 `CharacterMovement.sliding_down_slope` 及唯一 Game SDK `readCharacterMovement().slidingDownSlope` 原样传递此求解结果；不由游戏输入、总位移Y或配方猜测重建。
- 现有 `handle_slopes` 的允许切向运动分支同时包括平地移动和上坡，却无条件置此标记为true。先以中立真实求解器保存失败，再授权修改标记；不能为了脚步测试改grounded、关闭滑坡保护或添加游戏专用分支。
- 正确标记只由本次实际碰撞响应中允许的向下切向运动、且命中坡度严格超过防滑角度共同建立。同一次求解若多次命中，已成立的下滑事实不因之后的非下滑命中被抹除。平地、可攀上坡、受防滑约束的缓坡不得标为下坡滑动。
- 最小修复只纠正该结果布尔值，不改变接触法线、碰撞过滤、循环上限、步进、贴地、坡度阈值、位移、grounded、碰撞集合、预算或查询计数。优先在拥有切向分解和坡度判定的vendor响应位置修正，不在adapter重复求解或增加查询。
- 原有SDK字段、存档字段与版本保持；存档中已经保存的历史结果仍按原值恢复，不追溯修写。新求解结果通过原路径保存。源码、实际二进制和本地vendor依赖必须重新绑定；旧通过证据不自动覆盖修复后的源码。

## 中立验证与失败保留

在现有 `character_slope_tests.rs` 追加一项五行真实 `three::World::character_motion` 检查，复用原box斜坡姿态与胶囊配置。原文件旧测试主体和断言逐字保留：

1. 平地水平运动：真实水平位移、接地，标记false。
2. 20度可攀上坡：真实正向及向上位移，标记false。
3. 20度缓坡仅向下请求：受防滑约束，不产生明显下坡切向路程，标记false。
4. 60度陡坡仅向下请求：真实负X、负Y的下坡位移，标记true。
5. 平地跳离：向上移动且不接地，标记false。

必须先收集全部行的position、desired、完整translation/grounded/collisions/标记、查询增量、无世界写入和恢复等价，再进行总断言；原生基线失败及其完整输出保留。可选可信环境变量 `AIGAME_CHARACTER_SLIDE_EVIDENCE` 指定只创建的新绝对JSON文件，不能覆盖旧记录。修复前后逐行比较除该标记及其期望判断之外的结果，实际数值或查询次数改变必须明确报告。

沿用现有character平地/墙/坡度/过滤/容量/恢复检查与Runtime deferred/result-expiry原断言。脚步实际研究站复验和普通双端存读档/音频可靠交付仍是另一层验收；中立测试不证明画面、设备听音、稳定60Hz或C04大图性能。当前仅冻结合同与测试，不授权由本次测试编辑同时修改vendor。
