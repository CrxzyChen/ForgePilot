# R10 mixed 原生双空间索引

2026-09-28，P59-02 / P60-01 开发增量。复合验收仍未完成。
冻结定义：[R10-NATIVE-MIXED-SPATIAL-v1.json](R10-NATIVE-MIXED-SPATIAL-v1.json)。

## 已实现的合同

共享 `NativeProgram` 和原生进程 open/restore 接受
`spatial: "mixed-spatial-snapshots/1"`，检查点版本为 8。
一个语义对象图同时维护二维和三维仿射变换及索引。同一对象可分别拥有
二维形状和三维查询体；两个维度独立沿父链组合，缺少该维度的变换使用
局部单位矩阵，不做坐标换算或投影。

mixed 的 `querySpatialSnapshot` 请求必须指定 `space: "2d" | "3d"`，
结果回显 `space`。缺少维度报 `SDK_SPATIAL_SPACE_REQUIRED`，非法维度报
`SDK_SPATIAL_REQUEST_INVALID`。旧单空间请求仍拒绝额外 `space` 字段，
返回形状不变。查询继续读取最后提交的整 Tick 快照，不暴露索引或 ECS 句柄。
Rust 世界查询可使用 `spatial_index_in(SpatialSpace)`；旧的隐式索引访问
遇到双索引会明确拒绝，不默选其中一个。

两套变换/索引均先完成增量验证，再发布。任一空间的无效包围盒会拒绝
整个提交；回滚后两边缓存与源组件均保持上一提交状态。未变化的 Tick
两套变换计算数和索引更新数均为零。检查点保存源状态，冷恢复重建两套
缓存，模型与执行修订不匹配时拒绝替换当前会话。

## 实测证据

运行 `node scripts/check-r10-native-mixed-spatial.ts`：
`artifacts/r10-native-mixed-spatial-v1/run-vMuxCE/result.json` 为 PASS。
记录冻结文件、测试执行器、运行时源码与二进制 SHA256，并核对执行前后一致。

- 五项 Rust 定向测试覆盖双维度位置隔离、父链增量/全量重建一致、空 Tick
  零更新、两个方向的失败原子性、子树销毁、旧请求合同、值隔离、回调过期、
  检查点编码恢复和确定性续跑。
- 真实进程客户端在三次新进程中恢复检查点 8；后续三 Tick 的增量、脚本
  状态和随机状态与不中断执行精确一致，模块编译计数始终为每进程一次。
- 每个新进程分别提交二维、三维、未声明模式的错误恢复请求，全部拒绝；
  拒绝后旧会话检查点精确不变，并仍能正常续跑。

共享恢复回归：`node scripts/check-r10-physics-source.ts` 的
`artifacts/r10-physics-source-v1/run-0UkCyQ/result.json` 为 PASS，物理核心
37、脚本宿主 221、进程适配器 7、Player 存档 5 项通过。6 项既有外部夹具
测试仍忽略，不计通过；该检查不代替 mixed 的窗口或普通项目验收。

这里验证的是当时的编译程序底层链路。随后项目源清单 `/8`、SDK 发现和
声明、mixed 呈现及默认模板已接入，证据见
[原生 mixed 项目](ROUND-10-NATIVE-MIXED-PROJECT.md)；不能向普通项目加入
内部 `spatial` 字段代替编译器支持。未实现双物理求解器或物理存档。调试构建的正确性
和操作计数不证明参考负载 CPU、GPU、输入延迟或生命周期资格。
