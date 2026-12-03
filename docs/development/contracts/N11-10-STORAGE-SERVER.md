# N11-10 Storage Server（用户续办标签 N11-08）

## 实现前冻结 · 2026-11-12

唯一计划 N11-08 是 WorldRuntime / Scene / Behavior，Storage 的既有编号为 N11-10 / M15。上一轮的 implementation 描述误写“N11-08 Storage”，本次按用户明确指定的 Storage 目标推进，保留任务编号与全部原验收条件。已有 GameSession 自有捕获、候选恢复和版本化 Presentation History 足以支撑本步，不需要提前实现 Scene/Behavior 或多 View；实际前置改为已完成的 N11-02、N11-04。之后回到仍未完成的 N11-08。

实际脏工作树冻结：`artifacts/engine-product/N11/storage-before-01/source.zip`，2,284 个 native、1,499 个 host 来源；普通 release 对应 N11-07 最终绑定。原断言基线为 14,421 条，不以 Git HEAD 替代实际基线。受影响测试冻结于 `tests-storage-before-01`。

| 所有者 | 状态与职责 | 边界 |
| --- | --- | --- |
| Runtime / World | 权威 Tick、组件/solver 状态、未完成请求；自有捕获 DTO、检查点编码/语义解码、恢复和取消未完成外部请求 | 无文件、窗口、存储队列或显示历史依赖；捕获不提前提交存档成功 |
| Host persistence | 来源/场景 admission、捕获 Tick/来源元数据、组合显示附件、候选程序/World/output 准备、边界安装、可靠完成输入和迟到回执处理 | 只调 Storage 公共 API；安装失败不声称外部写入或部分安装已回滚 |
| Presentation | `native-detached-history/1` 自有显示历史、验证与恢复投影 | 非权威可选附件；空历史保持旧格式；保留原 Runtime 错误优先级 |
| Storage Server | 容器格式/校验/预算、同槽租约、不可变分区 pack、原子发布、实际 I/O 回执、16 项幂等账本、有界顺序作业所有者 | 不导入 Runtime/World/Player/Presentation；不解析 solver 语义、不安装候选，不持活 VM/World |
| Platform API / Drivers | 中立 Files 能力、原生文件句柄/路径校验、读写/sync/rename/cleanup/lease | 不含游戏、slot、容器版本、检查点或重试策略 |

顺序作业仍使用一个 `native-storage-prepare` 线程、容量为 1 的双向通道和原 busy 规则；Host 提供只含自有数据的作业，Storage 只控制顺序/生命周期。Context 静态注入 Files 和原观测回调，无额外线程、逐 Tick JSON 或全世界副本。默认根目录、4 MiB 完整预算、最多 8 packs / 256 regions、已有格式 1–6、哈希和字节顺序、回执及错误顺序不变。

兼容边界：Storage 的私有分区适配仍识别既有 `native-player-save/5/6` 包装和 `native-physics-transfer/2` 的 region 定位字段，以原字节布局拆装 opaque ranges；它不解码 Base64、组件或 solver 语义，也不解释显示历史。这里提取的是现有格式的实际所有者，不宣称已经实现任意格式的通用分区协议。Runtime 的 `decode_save_observed` 接收 Host 已完成来源/版本准入的载荷，保持原检查与错误先后顺序。

## 实施与验收

1. 冻结原源码、测试身份/断言/失败和普通双宿主证据。
2. 迁移真实容器、文件策略、账本和顺序 owner；保留 Platform 原生实现，删除 Player 旧存储算法。
3. Runtime 自有 DTO/编码解码与 Host 捕获/候选/安装分离；显示历史仍由 Presentation 所有。Host 暂住 Player 的明确 persistence 目录，N11-11 才提取公共 Application，不创建空壳包。
4. 保留全部原断言和 ignored；检查真实 Cargo/source 边界、禁止反向依赖和旧路径回流。运行受影响全部测试及完整 Rust → guard / composition / world。
5. 最终绑定 release 下普通 Player / Studio 各 79.5 秒、原 51 项，覆盖存读档、候选替换、退出和载荷退休；同步唯一计划、架构和开发看板。

原失败必须保留：Runtime execution observation、restore definition，Player selected motion 21/17；完整 Rust 缺少 static-resource 环境的第四项失败。guard/composition/world 原缺文件、streaming 差异和前置阻塞不算通过。Audio 冷解码 trace 顺序不稳定有上一轮冻结配对证据，若再次出现须原样报告，禁止重试替换结果。辅助 GPU probe 的非 test 路径错误保持原范围。N08-09 性能与 C11-A1 交付资格不由本步推断。

## 最终验收

N11-10 Storage 已完成来源绑定的迁移验收；用户续办标签 N11-08 按原计划纠正为 N11-10/M15。Storage 拥有真实容器/pack/完整性/预算、16 项回执账本与原单线程有界顺序 owner；Runtime 拥有自有检查点 DTO/编码/语义解码，Host persistence 组合来源/显示附件并准备安装候选，Platform 负责原生 Files。18 个旧文件已删除，无实现转发；没有新增线程、逐 Tick JSON、World 副本或 SDK/存档格式。

14,421 条原 Rust 断言全部保留，38 个迁移生产函数的规范化函数体与冻结版本一致。受影响测试为 913 PASS、3 原 FAIL、25 原 ignored；958 个原测试目标身份全部映射，17 项容器测试原来同时编入 Player 主程序与文件探针，现在在 Storage 执行一次，实际共 941 项，并非删除逻辑测试或断言。三个原失败的断言输出逐项一致。

完整 Rust 的 1,623 项原测试身份一一保留，仍为原 4 个失败：execution observation、restore definition、selected motion 21/17、缺少 static-resource 环境。guard 3/4、composition 0/4、world 1/3，与原缺文件、streaming 差异和 Rust 前置阻塞一致，不能称全绿门禁。实际依赖/源码检查为 27 包、69 个禁止边反例通过；普通 Player/Studio 各 79.5 秒、51 项检查通过，跟踪载荷退休为 0。

本步基于现有 GameSession 自有捕获/恢复与版本化 History 提前完成，不声称实现 Scene/Behavior、多 View 或公共 Application 包。下一项仍为 N11-08 WorldRuntime/Scene/Behavior，N11-09 保持未开始，N11-11 才提取共享应用。N08-09 性能与 C11-A1 交付资格不变。

[机器验收](../../../artifacts/engine-product/N11/storage-acceptance-01/acceptance.json)；测试映射 `storage-audit-02/test-mapping.json`；算法核对 `storage-algorithms-01/result.json`；普通成本 `storage-acceptance-01/cost.json`。

## 普通路径成本观察

| 路径 | 来源 | 间隔 p50 / p95 / p99 / max (ms) | 输入到应用 max (ms) | 读档到首呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-07 冻结 | 2.629 / 5.439 / 6.493 / 21.836 | 30.389 | 118.217 |
| player | N11-10 最终 | 2.808 / 5.899 / 7.261 / 30.594 | 31.606 | 125.506 |
| studio | N11-07 冻结 | 2.561 / 5.466 / 6.548 / 22.243 | 30.993 | 119.494 |
| studio | N11-10 最终 | 2.857 / 5.755 / 6.933 / 25.063 | 29.614 | 129.68 |

每条路径前后各一次同负载样本，保留全部长尾；不据此归因或宣布性能资格。读档指标不是完整资源画面或物理显示器可见时刻。
