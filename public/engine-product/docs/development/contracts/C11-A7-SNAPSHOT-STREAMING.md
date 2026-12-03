# C11-A7：完整、共享快照与分区观察一致性

2026-11-07。实施前冻结。范围是 C11-A6 保留的两项原始快照失败及同链路的实际成员/驻留历史分歧；不改 IR、SDK、存档或公共原生协议版本。

## 快照语义

- 完整快照和已完成的共享快照是同一视觉提交的两种存储形式。对相同 session、execution revision、generation、sequence、tick、观察细节和同一驻留历史，展开后全部字段与序列化字节必须相同，不能删去 streaming、忽略额外字段或用容差比较。
- `full_observation` 只决定显式控制器观察细节；普通 display 继续使用轻量 frame-context，不为修复重建全部动画数据。raw shared header / deferred Job 是未完成内部输入，必须经实际 owner 完成和预算准入后才能作为画面发布。
- 可绘制对象与相机集合使用同一 Scene 的驻留成员选择；未绑定分区的对象仍可见。对象顺序为 order 的 total_cmp，再稳定语义 ID；选定渲染源的 drawable 排序继续为 layer、ID。完整和共享路径采用相同选择规则。
- lights、resources、streaming 由同一 Scene 输出实现提供。resources 是已准入资源目录，不冒称 GPU 驻留集合。streaming 只描述静态视觉资源，不把未驻留当作权威物理/导航查询为空。
- `payload.streaming` 在所有完成快照中保留，版本仍为 native-static-stream-observation/1。members、residentCells、residentMembers、metadataBytes 必须与该帧对应的 Scene 一致；无分区也输出精确零值报告。

## 状态归属与观察

- 视觉 Scene 持有分区定义、成员、驻留集合、滞回状态及 entered/left；已捕获的 Parts、顺序和报告与后续 Tick 脱离，旧帧不能从 live Scene 补字段。
- entered/left 是同一 Scene 生命周期内实际驻留集合的进入/离开次数；删除最后一个驻留成员同样累计离开。idle 不重新计数。新会话/替换 owner 从冷驻留开始；同会话的观察不是重新加载，不得清空历史。
- prepared 模式下显式完整 refresh 由已经拥有 Scene 的 preparation owner 在既有可靠队列顺序中完成；清退 simulation 侧为 refresh 冷重建 Scene 的路径。没有新增逐 Tick 交接、状态副本或游戏分支。
- 本地立即模式使用本地 Scene。不得在未交接 Scene 时把 prepared 执行静默切回立即模式；缺少 owner 的调用须在权威 Tick 推进之前拒绝。测试中需要同步对照时使用独立同步运行的相同输入参考，保留完整值/字节断言，不能拿实际结果生成期望。

## 预算、版本与失败

- deferred refresh 保留现有有界输出预留，Scene 完成之后再次按全部字段计量；超过现有配额就拒绝，不通过省略 streaming 或目录规避预算。
- 保留 Publisher 的提交身份、prepare owner 的序列/代际检查、可靠队列顺序以及取消/失败/退休规则。跨会话、旧代际、过期或重复控制回执不得安装；失败后不发布部分画面，不把已提交世界或外部 I/O 声称为可回滚。
- Scene 输出应复用当前共享 Parts、只在必要时捕获有界结果；删除原三处成员/顺序/灯光/资源的分叉编排，不引入每 Tick 全源重建。

## 断言与验收

- 冻结基线：`artifacts/snapshot-stream-contract-20261107/baseline.json`，普通程序为 C11-A6 ordinary-01、测试 test-02；两项失败及全部原断言保留。
- 保留原 frozen oracle 函数体和旧字段断言。其无分区 fixture 的新增 streaming 契约用独立、精确的零值期望显式扩展；不得读取生产报告来构造期望。原 `assert_eq!`、完整字节、排序和脱离后隔离断言继续实际执行。
- 新增三路径完成结果严格一致、真实相机进出/折返滞回、成员删除和空分区、旧捕获隔离、显式 refresh 保持历史及失败/预算/版本/取消验证。实跑相关原检查，不复跑无关整套。
- 使用同一 381 文件《荒野商路》fixture、原 high 1280×720 和 768MiB/8MiB/16 GPU 工作/64 CPU 部件额度，普通 Player/Studio 各约80秒自动回放，核验12条语义输入、跨区/折返、3存1读、暂停恢复、音频与资源回收。新鲜同 Tick GPU 画面对照保持实际画质；不得把分区字段归一化掉。
- 计划只登记实测限定结论，历史失败保留来源。稳定60Hz、物理输入到显示、完整资源恢复、设备/长时资格不因本轮通过自动关闭；checklist 继续只列实际未完成工作。
