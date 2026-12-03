# N11-13：ADR 0029 遗留门禁修复

状态：DONE（仅八组当前领域门禁修复）。2026-11-12 用户明确要求逐项核查和修复遗留架构问题。

## 冻结范围

`artifacts/engine-product/ADR0029/before-01/` 冻结 revision 66、13,182 个源码/检查/文档文件、原门禁和实际失败。已有 53 个任务、159 条验收标准及历史结果不重写。当前工作优先于 N08-09，不扩大性能或发布资格。

核查 guard、contracts、compiler、host、presentation、world、guest、composition 的每个原用例。真实缺失依赖和宿主依赖越界在实现中修复；已授权内容/SDK 演进通过精确增量验证连接历史断言，不替换旧快照、不接受任意新增字段、不放宽依赖白名单。检查曾要求已修复功能继续失败的，应保留历史复现并验证当前实际成功。

## 原断言与失败

所有原 Rust 断言和 ignore 保持原文。完整 Rust 总回归仍严格要求零失败，不允许改成带失败 PASS。领域门禁须核查当前来源的实际相关用例；若全局前置把其他域的失败误报为本域失败，可拆开证据完整性与相关用例通过条件，但报告必须显式携带完整回归状态及所有失败，不能静默吞掉失败或宣称全局通过。

三项原 Rust 失败涉及外部求解器规范化计数、已增加的 runtimeActivity 观察及运动工作字段数；先核查现有行为，不能删原断言或隐去真实计量。Rendering 环境缺失应在测试装配中提供隔离目录，不跳过测试。历史失败原始记录永久保留。

## 实施与验收

1. 固定逐项原因与来源；修复实际缺失依赖、Contracts 宿主全局依赖，补充边界和语义等价负例。
2. 为历史 SDK/schema/编译输出/投影演进建立精确对照；保留原结构、预算、错误和隔离断言，新增项单独严格验证。
3. 执行受影响原门禁、来源绑定 Rust 证据及分层检查；逐项区分 PASS、保留失败和未测。
4. 使用同一 release 原生实现及修复后的 Host 跑普通 Player/Studio 原负载、51 项检查及退休流程；验证新增修复实际预览/编译/控制入口。
5. 更新 ADR 0029、工作流、基线、验证规格和唯一计划；原 N08/N09/设备/听音状态不变。

完成要求：八组领域门禁的原用例均得到当前来源的实际结论，实际越界与过时检查完成修复；原断言不删减，完整 Rust 残留失败不能伪报通过；普通路径无新增行为回归。N11-13 的完成范围是架构修复及检查归属纠正，完整产品验收仍要求独立解决全部必需失败。

## 逐项核查与修复结论

| 失败点 | 分类与实际边界 | 修复、原断言与验证 |
| --- | --- | --- |
| Contracts 使用 TextEncoder / TextDecoder | 实现越界：纯契约校验依赖宿主全局 | 改用既有纯 UTF-8 编解码/计长；保留 fatal、BOM、字节上限和错误码。穷举 65,536 个 UTF-16 单元及 65,536 个双字节输入，与平台行为对照。 |
| ChangeSet 导入不存在的 process-profile | 实现接线缺失，不能靠忽略导入通过门禁 | 删除悬空选择器，使用既有 ordinary/1（512 MiB、30 s）；公开任务不能选择大容量。未实现的大动画档位准入不伪装成已交付。 |
| 真实预览在构建前被拒绝 | 实现错误：服务发现已扣除时间，执行器仍要求剩余期限恰好等于 30 s | 接受 1–30,000 ms 的安全整数剩余预算，并传给子进程；保持总期限、取消、confirmed close 和清理。8 个非法期限、越权档位、预启动取消均拒绝；原真实构建取消及后续预览 2/2 通过。首次失败 run-XofmQt 和首次修复源码留存。 |
| studio/external-art 未登记 owner | 所有权登记过时；实际为冷创作 DCC/资源登记控制面 | 精确登记现有 6 文件归 control-external-art，不增加依赖白名单，不进入 Tick 或运行资源 owner。 |
| 五个 schema、typed DTO、SDK 摘要不等 | 检查过时：此前已实现且有合同的内容/Scene/Behavior 演进未接入保留检查 | ADR0029-CURRENT-EVOLUTION.json 固定旧/新哈希及精确增量；旧 schema/typed 完整断言、旧 SDK AST 保留，未知字段/变更拒绝。本轮不改 schema 或公开 SDK。 |
| 安装 SDK 自检将 scene 命名空间误算为操作 | 自检过时，属于用户可调用的产品检查入口 | 保留原 expectation JSON；精确加入 5 个 ctx.scene 方法与 ctx.behavior，校验 namespace/version，增加 11 个版本/选择负例。原 79 用例保留，当前 90 用例随普通 SDK 检查执行。 |
| 编译快照出现 resourceBudget、sceneSource、包 3.1 | 检查过时：输出演进未登记 | 只验证并移除已知默认预算、真实源文件 SHA、source_index 等精确增量后比较原完整快照；未知字段仍使原断言失败。 |
| 无 audio 选择的 Voice 报错文案变了 | 实现诊断回归 | 恢复 Voice 专用诊断；原 NATIVE_AUDIO_INVALID、拒绝条件及 /Voice components require/ 断言保留。 |
| Native/Studio 中立投影多空 streaming 诊断 | 检查把内部诊断混入玩法等价比较 | 严格要求中立夹具的版本、全部字段/计数及空集合后才剥离；所有玩法字段仍比较，非空流式状态拒绝。 |
| Audio restore 后夹具仍发布 generation 0 | 检查夹具过时，实际 Host 已换代 | 夹具随 restore 递增身份；新增旧代发布拒绝断言，不削弱生产身份校验及原音频断言。 |
| immutable 门禁要求当前实现继续失败 | 检查过时 | 冻结历史脚本仍复现 0 != 512；当前原脚本成功。两份原断言均不改，明确历史失败与当前解决的差别。 |
| 两个 Player 用例迁入 Application 后名称变化 | 检查身份过时 | 只接受 N11-11 既有映射中的两个精确名称，要求唯一实际用例且成功；不使用模糊匹配跳过。 |
| World/Guest/Composition 被无关 Rust 失败阻断 | 检查归属错误 | 分开完整来源证据与相关实际用例；领域结果必须携带全局 FAIL 和全部失败。完整 verifiedRustRegression 仍严格拒绝失败，已实际验证其拒绝。 |
| Rendering 测试缺少输出目录 | 测试装配缺失 | 为原测试提供隔离 AIGAME_STATIC_RESOURCE_ARTIFACTS；原 static_resource_upload_mapping_is_validated_then_released 不变并通过。 |
| 完整 Rust 命令遇失败提前退出 | 检查覆盖缺失 | 添加 --no-fail-fast，执行此前未到达的 250 用例（249 成功、1 原 ignore）；原 261 基线全部实际通过。保留旧 1,634 次实际执行记录，不再把它称为所有请求目标均已执行。 |

上表不把测试适配等同于行为修复。原 schema/SDK、2,337 个原生来源、Rust 断言/ignore 和依赖上限逐字节不变；Host 为 6 个修改文件、1 个新增精确 expectation。不存在新增 crate、兼容转发层或第二运行时。

## 当前验收与未关闭事项（2026-11-12）

[最终验收](../../../artifacts/engine-product/ADR0029/acceptance-02/acceptance.json)：contracts 3/3、compiler 3/3、world 3/3、guest 4/4、host 4/4、presentation 3/3、composition 4/4、guard 4/4，原 28 个用例身份全部保留、全部通过。逐用例旧错误与新结论见同目录 case-transitions.json。分层检查验证 29 包、93 个负例；精确演进/UTF-8 修复 3/3，预览来源与期限检查 2/2。

最终 Host 来源的普通 Player / Studio 各跑原 79.5 秒负载，原 51/51 检查分别通过；资源归零、进程退休。application-lifecycle-adr0029-02 验证暂停、恢复、换场景、关闭及同包 headless 3 ticks。首次 ordinary-01 与 acceptance-01 是预览期限补修前的证据，保留但不作为最终 Host 验收。

完整 Rust 当前仍 **FAIL**：1,884 用例 = 1,661 成功 + 3 失败 + 220 ignored。rust-preservation.json 记录全部身份及前后状态。剩余三项不改原断言、不隐去真实计量：

| 原失败 | 现状与边界 | 后续要求 |
| --- | --- | --- |
| retained_definition_restores_only_saved_instances_and_releases_last_owner | 外部规范化解码计数 1 与原期望 0 冲突；邻接原测试明确要求规范化捕获 1 | 独立澄清计量/恢复合同并实现；不能把真实成本计成 0。 |
| execution_observation_preserves_receipts_and_terminal_cancellation | runtimeActivity 新观察字段与原完整 JSON 断言不符 | 独立收敛观察版本合同，保留原回执及终结取消断言。 |
| selected_player_motion_observation_is_optional_source_scoped_and_strict | 当前 21 字段与原 17 字段断言不符 | 独立处理运动观察演进及原版本行为，不直接改数量消除失败。 |

严格总门禁拒绝证据：full-regression-strictness-01.json。这三项不是已修复，也不是新增 ignore；完整 Rust / 整体框架 / 产品交付不能宣称通过。N08/N09、性能、设备、人工听音和原 C11 状态不提升。

冻结方法全文归档 reviewed-contract-01.md；执行时的合同哈希继续绑定该原文，最终结果附于本文件，不能回写既有门禁哈希。最终文档、计划、旧 53 任务/159 标准保留和镜像一致性见 final-receipt-01.json。当前回到原 N08-09 计划游标；显式新请求仍优先。
