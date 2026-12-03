# R10 中立脚本基线（首批）

日期：2026-09-24；归属P59-01 / ED-01。状态：正确性诊断通过，性能资格NOT_RUN，验收项未完成。

## 复现

先运行 `cargo build --release --offline -p ai-game-script-host --bin runtime-benchmark`，再运行 `node scripts/check-r10-script-baseline.mjs`。诊断程序直接链接当前ProjectScriptHost，未使用复制修改的宿主，也未替换Player。

512对象、256活跃对象、每活跃对象每Tick 8次get和1次set；对照场景512静态对象、0活跃。32Tick，1/8Tick两种批次，各3个新进程。snapshotTicks为空，使用普通公开ctx.get/set及系统查询。该输入是宿主协议级夹具，尚未覆盖项目模板/TS编译/Studio调用链。

| 场景 | Tick/批 | 三次均值范围（ms/Tick） | 正确性 |
| --- | --- | --- | --- |
| component-access | 1 | 64.04–64.27 | PASS |
| component-access | 8 | 31.29–31.84 | PASS |
| static-world | 1 | 42.12–42.26 | PASS |
| static-world | 8 | 10.03–10.11 | PASS |

每次检查所有对象更新次数、32Tick终点，规范世界/随机/事件/生命周期/碰撞状态在不同批次及新进程下哈希一致。计时范围是host.run宿主调用，含内部数据编码/执行/结果处理；不含GPU、窗口和外层启动。均值不是逐帧P95。

## 证据与限制

原始请求、12份输出/样本、stderr、二进制及源码哈希：`artifacts/r10-script-baseline-5BaE2C/`。机器配置：`artifacts/r10-reference-hardware/environment.json`。实际渲染适配器未测。

静态负载仍有显著每批/每Tick成本，后续需工作计数拆分模块装载、世界复制、规范化与投影。活跃与静态之差同时包含查询、复制、脚本读写等成本，不直接归因于QuickJS解释器速度。

本次证明中立输入也存在成本问题，没有证明游戏帧率、输入可见延迟或内存合格。还需60秒采样、CPU/GPU分段、输入响应、角色多材质、资源失效、全进程/GPU内存和冻结档案，P59-01保持IN_PROGRESS。

## 第二批：实际工作计数与观察隔离

证据：`artifacts/r10-script-baseline-6l1diG/result.json`及`work-totals.json`。新增宿主只读观测接口，默认关闭，固定字段计数私有捕获；每请求结束单次传回Rust，未给项目脚本增加时钟、句柄或可访问的观测全局变量。异常退出清空上一请求结果。

两场景×两批次×三次关闭观察+一次开启观察，共16次运行通过。相同批次下比较完整运行输出，不仅比较组件；跨批次比较权威状态。观察输出独立于游戏结果。

| 场景（32 Tick） | Tick/批 | 模块编译 | 组件读取/解析/冻结快照 | 组件序列化 | 全场景规范化 | 被规范化对象 |
| --- | --- | --- | --- | --- | --- | --- |
| component-access | 1 | 32 | 65536/65536/65536 | 8192 | 32 | 16384 |
| component-access | 8 | 4 | 65536/65536/65536 | 8192 | 32 | 16384 |
| static-world | 1 | 32 | 0/0/0 | 0 | 32 | 16384 |
| static-world | 8 | 4 | 0/0/0 | 0 | 32 | 16384 |

这些计数直接确认：相同模块每批仍编译，组件缓存仅减少部分stringify而没有消除每次parse/freeze；静态世界仍每Tick处理全部512对象。sceneClones仅计主场景入口复制，不能当所有嵌套/场景库复制总数；freeze计快照数，不是递归节点数。计时沿用短诊断口径，不声称所有计数对应的耗时已被单独测量。

脚本宿主回归：18项通过、0失败、6项既有依赖外部夹具的动画测试ignored。ignored未计通过，也不作为R10动画验收证据。新观察隔离与异常清理两项通过。P59-01仍IN_PROGRESS，其他三类夹具和最终档案未完成。
