# R10 导航后端试验

2026-09-28。P61-02 尚未实现或验收。本次完成后端对比与 Windows 实验，
不注册导航能力，不改变游戏 SDK、产品依赖或 R10 完成分子。

## 候选与接入约束

| 候选 | 许可与能力来源 | 本轮结论 |
| --- | --- | --- |
| Recast / Detour | 上游 Zlib；包含导航数据生成、运行时查询及可选 tile/crowd 模块 | 原生查询有 maxNodes 和切片迭代入口，符合有界调度方向；本次尚未编译验证 C++ 适配器。Rust 包需独立审核，不能把上游许可当作绑定许可。 |
| Rerecast 0.4.0 + Polyanya 0.17.1 | 两者均 MIT OR Apache-2.0；Rust 生成器与网格路径查询 | Windows 路径实验通过；转换和路径分步预算仍需引擎封装，不能把阻塞查询返回 None 一律当作不可达。 |
| Rerecast 0.4.0 + Landmass 0.9.2 | MIT OR Apache-2.0；生成、路径查询、代理期望速度 | Windows 查询及单代理实验通过；整套代理更新不能直接进入确定性 Tick，见下述随机性约束。 |

依据：[Recast 上游](https://github.com/recastnavigation/recastnavigation)、
[Rerecast 上游](https://github.com/janhohenheim/rerecast)、
[Polyanya 上游](https://github.com/vleue/polyanya)、
[Landmass 上游](https://github.com/andriyDev/landmass)。版本和解析后的依赖
由两个独立探针 Cargo.lock 固定，而非长期依赖浮动的 latest。

`recastnavigation-rs 0.1.0` 的本机 Cargo 元数据为 MPL-2.0，文档提供
[节点池与切片查询接口](https://docs.rs/recastnavigation-rs/0.1.0/recastnavigation_rs/detour/struct.DtNavMeshQuery.html)。
这只是另一绑定候选的接口调查，尚未给它 Windows 通过结论，也不沿用其
跨平台确定性宣传作为本项目保证。

## 冻结输入与实际结果

先冻结 [R10-NAVIGATION-BACKEND-PROBE-v1.json](R10-NAVIGATION-BACKEND-PROBE-v1.json)，
然后实现 `tools/navigation-backend-probe`。两候选使用相同的 12×10 源三角
几何、半径 0.3、高 1.8、cell 0.15×0.1、45° 坡限与 0.2 爬高。
生成前检查最多 240 源三角形、8192 平面格，生成后最多 1024 多边形。
这些只限定本次后端试验；生产内容的内存、几何退化与查询预算尚未建立。

命令 `node scripts/check-r10-navigation-backends.ts` 通过，证据：
`artifacts/r10-navigation-backends-v1/run-tIei9p/result.json`。
执行器顺序执行两个锁定 release 构建；各启动三个 PATH 仅含 Windows
System32 的进程，逐字节等价比较 JSON 中的路径、完整生成拓扑/高度及代理结果，
耗时另列，不参与确定性比较。每个探针的 stdout/stderr、构建日志均归档。

- 平地、带矩形洞地面、贯穿屏障、缓坡分别生成 1/16/8/1 个多边形。
- 两候选均绕过矩形洞；每段路径按 100 等分检查不穿入障碍，路径长度
  大于直达距离且低于冻结的 20。贯穿屏障返回无路，未用部分路径冒充到达。
- 缓坡各路点高度误差不超过冻结的 0.25，终点升高超过 2；陡坡源三角
  全部标为不可行走。该陡坡检查没有覆盖完整空网格加载流程。
- Landmass 单代理在 1200 个固定 1/60 步内到达目标 0.15 范围；再次设置
  目标后能产生速度，取消后期望速度归零。探针直接积分期望速度，**没有**
  接入本项目物理求解器或角色 SDK，不能作为游戏角色运动验收。
- 三个新进程在各候选内部结果一致。保留探索性生成/查询 elapsed 数值，
  没有热身、代表负载采样、CPU/GPU或生命周期资格结论。

首次试图放入同一个 Cargo 依赖图时，两个 geo 版本分别约束不相交的
i_overlay 4.x 区间，解析失败。探针已拆为两个独立 workspace，没有更改
产品 Cargo.toml/Cargo.lock 来强行解决比较工具的冲突。第一次 Landmass
构建的 trait 导入和枚举适配错误已修正；最终锁定构建通过。生成器
`cell_height_fraction` 实际以半径为分子，按源码设置为 3 得到冻结的 0.1，
未更改阈值迁就测试。

## 决策边界与下一步

后续增量已选择 Rerecast + 项目内修复的 Detour 作为常驻查询核心，见
[原生导航核心](ROUND-10-NATIVE-NAVIGATION-CORE.md)。下文保留当时两套
候选的判断边界。历史报告绑定当时哈希；共享夹具函数可见性随后调整，
不能将原报告宣称为当前源修订的重跑结果。整套代理后端仍未完成。

尚不最终选择整套代理后端。Landmass 依赖的 dodgy_2d 0.5.5 在重叠且
相对速度为零时调用 `rand::random()` 选择分离方向；见
[该版本源码](https://docs.rs/crate/dodgy_2d/0.5.5/source/src/lib.rs)。本次单代理
重复结果没有触发此分支，不能据此证明多代理确定性。源文件身份记录于
`run-tIei9p/source-review.json`。纯路径查询和代理避让必须分开评估；如采用
后者，需要显式确定性适配，不可隐藏系统随机源。

Polyanya 的 Recast 转换含重合顶点扫描，属于冷生成成本；阻塞查询带内部
循环限额，但没有将预算耗尽与不可达区分返回。需要验证有界分步入口，
或选择具有明确节点/迭代预算的查询适配器。多层重叠、区域过滤、动态障碍
修订、目的地版本、取消旧结果、保存恢复及真实物理跟随均未被此探针证明。

下一实现必须覆盖源几何/导航资源生成与加载、私有后端句柄到语义 ID 的
映射、有界查询与失败回执、引擎拥有的跟随状态和目的地/网格修订；之后
经普通 SDK、Studio/Player 和 AI 旅程验证。不能将本实验的点路径替代
B06 完整交付，也不能让游戏脚本补通用寻路或引擎缓存。
