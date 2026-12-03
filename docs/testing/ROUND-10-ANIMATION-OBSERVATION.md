# R10 动画时钟的展示增量

合同：[R10-ANIMATION-OBSERVATION-v1.json](R10-ANIMATION-OBSERVATION-v1.json)。

原有 `presentation-components/1` 仅保留 render 命名空间和核心变换组件。
动画时钟属于 `animation:clock`，即使 SDK 控制成功，旧选择也不会把它传给
展示投影。新增显式 `presentation-components/2`：包含 `/1` 全部类型，再加入
`animation:clock`。`/1` 仍保持过滤时钟的原语义，全量选择也保持原状。

原生宿主的选择标记、初始化、Tick 增量，Studio direct/Worker 的入参、回执校验、
源准备缓存键、世界投影及保存恢复均支持 `/2`。展示端保留的是已提交时钟，
权威 Tick 状态不受选择影响。不增加每 Tick 时钟写入，播放位置仍由锚点计算。

这是当时的骨骼画面接入前置工作。后续默认入口与绑定投影已接入，见
[普通项目动画投影](ROUND-10-NATIVE-ANIMATION-PROJECTION.md)。以下保留原证据边界：当时 Studio 默认展示选择仍为 `/1`；待动画资源、
绑定、增量依赖传播和两端渲染适配接入后，再将普通预览切到 `/2`。此处没有
声称动画已能显示，也没有升级 P61-03 完成状态。

## 已执行检查

2026-09-28：

- Rust `native_animation_selection_is_versioned_and_does_not_filter_authority`
  通过，验证 `/1`、`/2` 成员差异、权威状态一致及无改动 Tick 的空增量。
- `scripts/check-r10-animation-project.ts`：
  `artifacts/r10-animation-project-v1/run-Av8L9K/result.json` PASS。
  direct/Worker × 全量、`/1`、`/2` 共六组。在 Tick 5 保存/关闭/新会话恢复，
  继续 20 Tick，每 Tick 完整存档一致；逐 Tick 检查组件增量数：Tick 0 两项，
  Tick 1–4 各一项，此后零项，旧 `/1` 始终不传时钟。direct 同时检查初始化
  与恢复后的投影驻留数为两项（`/1` 为零）。
- 旧选择回归：`artifacts/r10-native-selected-delta-v1/run-xzo81v` PASS。
  “未知版本”拒绝测试更新为 `/3`，保留 `/1` 成员、恢复和权威一致性检查。
- 初始化等价/预算检查：
  `artifacts/r10-native-projection-init-v1/run-Q5vPey` PASS。
- 定向 TypeScript 检查通过；宿主二进制已构建用于本次进程测试。

未执行 GPU、真实窗口或完整性能资格；保留 NOT_RUN。
