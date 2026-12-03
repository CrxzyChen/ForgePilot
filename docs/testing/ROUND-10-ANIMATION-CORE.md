# R10 共享无头动画计算库

合同：[R10-ANIMATION-CORE-v1.json](R10-ANIMATION-CORE-v1.json)。

## 代码边界

新增 `crates/animation`（`ai-game-animation`），提取 Player 已有的轨道采样、
层级/蒙皮矩阵、实例时钟/交叉淡化、姿态层混合和混合树五个纯计算模块。
Player 原模块现在重导出共享实现，保留原测试模块和外部夹具测试名称，
避免历史 R8/R9 测试命令失效。没有保留第二套生产算法。

共享库只依赖 glam、serde、serde_json；生产代码不读取文件、不依赖窗口、
GPU、QuickJS、音频设备、系统时间或随机数。资源准入、文件版本、事务、
事件发布和预算仍由宿主负责。开发模式保持 opt-level 3，避免代码迁移后
计算退回未优化构建。

Rust 可见性为跨引擎 crate 调用调整，类型仍为引擎内部值，不是公共游戏
SDK，也不允许脚本拿到可变宿主对象。公共协议没有新增字段，原生项目
loader 和 capability discovery 尚未声称支持动画。

此次先建立脚本宿主可复用的代码边界。原生 SDK 仍需动画源准入、实例生命周期、
命令权限、固定 Tick 推进、事件/存档以及渲染投影适配；不能把“有共享 Rust
库”写成“游戏可调用完整动画 SDK”。状态机资源准入和层资源仍在 Player。

## 验证

```powershell
node scripts/r10/animation-core-fixture.ts artifacts/r10-animation-playback-input-v1/fixture.json artifacts/r10-animation-core-input-v1.json
python -X utf8 scripts/check-r10-animation-core.py artifacts/r10-animation-core-input-v1.json
```

独立 crate 检查不启动 GPU：解析时钟、暂停/循环、独立实例、父子变换和
非法身份/速度；再以两 Tick、两实例、1/4/8 材质共 12 组中立数据，比较
TypeScript 交叉淡化姿态（1e-12）及蒙皮矩阵（1e-10）。依赖树单独检查
不存在 Player、wgpu、winit、rquickjs 或 rodio。

随后串行运行当前 Player 状态机/分层采样及非阻塞包围盒 GPU 检查。三份
已有动画 runner 的来源记录补入共享库源文件及 Cargo 清单；旧证据仅保留
历史含义，不能继续把 Player 文件哈希当作全部算法源身份。

当前未执行的历史外部夹具仍标记忽略，不因模块迁移宣布其重新验收。
本项不增加 R10 的已完成验收数。

## 当前结果

2026-09-28：`artifacts/r10-animation-core-v1/run-7al073k3/result.json` 为 PASS。
无头库两项测试实际执行通过（包含 12 组跨语言姿态/矩阵数据），独立依赖树
符合边界。夹具生成器定向 TypeScript 检查通过。报告关联当前 Player 的
状态机/分层及非阻塞 GPU 重跑结果，普通动画回归仍为 13 通过、83 忽略，
保留历史测试名字和未执行状态。没有发布或更换用户正在使用的 Player。
