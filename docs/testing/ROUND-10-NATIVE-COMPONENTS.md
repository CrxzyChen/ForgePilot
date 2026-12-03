# P59-02 原生组件存储与直接绑定

## 2026-09-25：普通读取消除临时视图

预期R10-NATIVE-DIRECT-READ-v1.json。readField/readBatch此前先构造ComponentView（复制对象和组件ID、查索引），再通过视图再次查索引。现在直接借用组件记录并构造独立JS返回值，只解析一次记录；借用不跨用户代码，绑定仍检查回调作用域。显式readView保留版本与生命周期校验，公共SDK及执行修订不变。

定向组件16项、系统执行22项、跨进程重放1项、传输1项及Player原生2项通过。补充断言覆盖缺组件与超长字段同时出现时的错误优先级、缺字段、超长字段和回调退出后的单次/批量读取拒绝；已有复制隔离、写后读、原型污染、getter重入与Tick撤销检查保持通过。Clippy仅保留旧lib.rs的2条警告。

release诊断使用同一512对象/256活跃/每对象8次读取，三轮各热身2秒采样5秒。优化前2684个RTT样本合并中位数5.5913ms、P95 6.2442ms；优化后2769个样本中位数5.3919ms、P95 5.8486ms。前测轮间中位数波动14.0%，且未记录电源/背景CPU，因此不能确证提升幅度，更不能将RTT当成模拟CPU或帧时间；资格保持NOT_RUN。完整样本和二进制/源码哈希分别保存在artifacts/r10-native-direct-read-v1/before与after，结果汇总result.json。以下为历史实现记录，不代表当前完整入口状态。

2026-09-25，状态 IN_PROGRESS。本次交付基础存储及 QuickJS 组件绑定，不是 P59-02 整体验收。冻结预期见 R10-NATIVE-COMPONENTS-v1.json；源码与检查输出哈希见 artifacts/r10-native-components-v1/result.json。

Rust `ResidentComponents` 按对象/组件稳定 ID 存储受校验数据。读取返回独立值，视图在组件更新、系统结束、回滚和关闭后拒绝访问，且不能跨世界复用。批量写入先完成能力、字段、容量及注册校验器检查，再提交；写后读立即可见，Tick 只保存被修改记录的旧值用于回滚。512组件中对一组件写两次，撤销记录仍为1，提交只返回变更ID。

`component_sdk` 提供 `readField`、`readView` 和 `writeField` 的直接 QuickJS 值绑定。测试禁用 JSON.parse/stringify 后读写仍通过；没有借助传入字符串执行。对象、数组及异常对象的原型处理防止用户原型 setter 在宿主借用期间重入。JS 数值越界、非有限数、循环对象和复制放大均明确拒绝。容量检查涵盖深度、节点、字段路径、批量及复制字节；这里的字节是保守数据收费，不冒充实际堆内存测量。

执行 `cargo test --offline -p ai-game-script-host --lib`：27通过、0失败、6个既有依赖动画夹具的测试ignored。新增9项包含原子拒绝、权限、生命周期、视图隔离、失败回滚、容量及实际VM绑定。`cargo clippy --offline -p ai-game-script-host --lib --message-format short`成功，新模块无警告；旧宿主保留2项既有警告。原始输出分别为test-output.txt和clippy-output.txt。

尚未接入普通ProjectScriptHost/Studio/Player入口。模块代码缓存、系统状态/随机/事件、结构变更安全点、整个Tick失败恢复、会话增量协议及存档仍待实现。当前测试只证明组件事务，不代表整世界事务；没有性能、跨进程重放或默认SDK门禁通过声明，P59-02保持未勾选，R10仍1/15。
