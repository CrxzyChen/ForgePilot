# N10-01 第一纵切：运行会话所有权

冻结日期：2026-10-24。范围：普通原生 Player（包括 Studio 启动的同一 Player）的输入、单步执行、提交和存储结果准入。N10-01 实施中；本合同不代表 N10 全部完成。

## 状态、端口和实际依赖

`ai-game-runtime::session::GameSession` 独占 `NativeExecution<ComponentSchemas>`、会话身份、输入声明、待消费存储结果和最近一次提交的外部输入记录。执行器继续拥有 VM、组件世界、逻辑输入/RNG/脚本状态与各计算后端；它是被复用的执行能力，不包含 NativePlayer 或展示编排。会话不公开执行器、world 或 VM 引用。

Player 拥有的 components/transforms/metadata 是提交结果的派生投影；不能写回权威世界。初始观察为显式冷路径自有 DTO，普通推进只交付既有 TickReceipt 增量。绘制、UI/音频投影、资源与实际文件 I/O 此步仍留在既有实现，后续按 N10 计划迁移。

会话负责 open/restore、输入准入后执行 advance、接收存储结果、捕获待保存的检查点、提供有界姿态输入捕获和冷观察。暂停/截止时间/队列/窗口关闭仍由现有宿主控制；取消句柄沿用原执行器的单向终结语义。不增加线程、Cargo 边、公开 SDK、每 Tick 全世界复制或序列化。ADR 0029 的 runtime 与 Player 依赖上限保持；未来六个领域库尚未获本纵切的实施资格。

`native_session` 暂时保留其既有 native-session/6 有序传输、重试和过程适配用途。它不包入新的 Player 会话，不新增第二套玩法执行器；该传输入口的统一是后续未完成范围。

## 输入、提交与失败冻结

- 现有 Player 包版本、Game SDK 安装合同、输入布尔 0/1 兼容、向量/数值形状、256 转换容量、语义 ID、固定 dt 和随机种子语义不变。未知动作/错误形状在世界执行前拒绝，同 Tick 边沿保持顺序。
- `advance` 先完成声明准入，再调用真实受控脚本及后端执行，成功后清空待消费结果并登记提交记录。拒绝或脚本失败不提前吞掉外部结果、不推进已提交 Tick。测量回调仅用于保持原输入/执行分段，不参与世界逻辑。
- 外部存储结果绑定来源会话，校验请求身份/形状并拒绝重复排队；只有之后成功的 Tick 才进入权威状态。实际 I/O 的缓存回执继续由宿主维护，不能冒充世界已应用。
- 保存捕获在 runtime 内校验并投影尚待消费结果，返回自有检查点；不会修改活会话。文件格式、同槽行为、原子写入和恢复版本不变。
- 恢复先构建独立候选会话；Player 完成既有展示候选验证后才能替换。失败保留旧世界/身份；成功换新会话身份、旧结果不得入新会话。
- 执行器失败会话规则原样保留。组件回滚不保证求解器、VM 隐藏状态和外部 I/O 回滚。展示失败发生在提交之后，仍属于宿主的展示失败状态，不宣称回滚世界。取消/失败仍可关闭。

## 当步清退

| 原位置 | 新归属 | 本步删除 |
| --- | --- | --- |
| NativePlayer.execution / inputs / session_id | runtime GameSession | Player 直接执行器持有、重复声明、独立会话 ID |
| NativePlayer.step_profiled 输入转换与 step_with_persistence_input | runtime session advance | 旧转换循环、Player 清空提交邮箱的代码 |
| NativePlayer.persistence_inputs / last_persistence_inputs | runtime session | 两个 Player 字段、多个入口重复校验/入队 |
| NativePlayer.capture_save 修改检查点邮箱 | runtime session capture | Player 检查点内部修改循环 |
| Player 恢复时取消旧进程未完成请求 | runtime RestorePoint | Player 恢复邮箱修改循环；格式/来源准入继续由存储适配器完成 |
| Player SavedExecution | runtime session RestorePoint | Player 自定义执行恢复类型 |

保留的 Player 方法只组合会话结果与现有输出；禁止 Deref/公开 execution getter，禁止新会话包入完整 NativePlayer。此步不以整文件搬家或类型改名代替上述删除。

## 绑定的断言和验收

原断言身份保留：`native_player_rejects_mismatched_scene_and_bad_input_before_tick`、`native_player_live_steps_reuse_host_and_render_cache`、`native_worker_commits_ordered_ticks_and_closes_inflight_guest`；存档/场景/物理恢复与失败断言使用 `native_player::`、`native_player_worker::` 下既有测试。原设备/导出包忽略保持忽略，不计通过。用例级基线、源码哈希、工具版本与实跑日志保存到 `artifacts/engine-product/N10/session-ownership-20261024/`。

新会话测试必须执行真实模块：同输入/种子/固定 dt 的提交和检查点一致；未知输入、越权、容量、脚本错误、取消分别终结；存储结果在拒绝后仍保留，成功仅消费一次，冷捕获不修改活世界。普通 Player/Studio 入口用既有启动服务实际运行并验证身份/输入/暂停单步/关闭，不能只证明新类型可编译。

此步的基线与回归只覆盖所有权改变的会话路径。由于没有改变调度或算法，不重跑无关 GPU、60 分钟压力或全能力矩阵。原稳定 60Hz、输入性能资格、音频人工试听与设备暂缓结论不变；当前结构测试不构成这些性能资格。
