# N17-01 遗留工程失败收敛

状态：DONE；A1–A3 均 PASS（2026-11-17）。原 N16-04 验收保持，原 101 个任务／303 条验收冻结。外围扩展暂停，性能、设备、SDK 和发行资格独立。

## 合同与职责

本项逐条关闭当前 4 个 TypeScript 错误、188 个 lint 错误和 Guest C1／Composition C4 失败，不扩展游戏能力。区分实现错误、类型或生成器错误、过时的合同登记和环境失败。原失败日志与修复前源码存于 `artifacts/engine-product/N17/01-engineering-quality/`；测试身份、断言、拒绝边界和 ignored 状态保留。允许修正测试的类型、异步等待和输入构造，不删除或放宽原断言，不关闭规则或排除文件以制造通过。

- 制作源与 SDK 声明保持唯一权威；Compiler／Validation 持准入和纯校验，SDK 合同检查只核对已实现的精确声明与能力。
- 计划 JSON 保留历史记录；展示层正确处理历史文本与当前结构化实现记录，不重写历史验收。
- UI 持交接意图、提示和等待状态；换项目、卸载和异步完成必须隔离，不能更改 DocumentSession、Host 或 Runtime 权威。
- 生成器负责静态校验代码及明确类型边界；普通 renderer 不动态编译 schema，不改变 CSP、字段约束或数值拒绝。
- Platform、Servers 与 Runtime 运行合同不扩大。原断言失败若来自遗漏的 SDK 演进登记，必须登记精确差异、证明旧声明保持，并加入篡改负例；不得只更新摘要。

## 顺序与验收

1. A1：冻结并逐条归因 4／188 条诊断；修复类型、测试等待、生成器与必要的实现问题。原范围 TypeScript 与 lint 均零错误；相关原测试和新增语义回归通过。
2. A2：Guest C1／Composition C4 原门禁通过；旧断言和拒绝负例继续有效，新增登记有精确旧值／新值及变异检查。相关 ADR 0029 门禁按当前来源验证；仅在原生输入逐字节相同时复用原 Rust 与 release 构建证据。
3. A3：当前来源下 Windows／Ubuntu／macOS 普通 Player、Studio 与独立 Development／Release 包通过，覆盖受影响的制作交接和安装 SDK 合同；退出退休、内容身份与旧存档路径保持。同步架构、唯一计划和剩余范围，不将功能验收提升为性能或设备资格。

## 实际落点与旧实现清退

| 位置 | 职责、状态及替换 |
| --- | --- |
| `lib/engine-product.ts`、`components/engine-development-panel.tsx` | 保留计划历史字符串；展示层区分文本和结构化记录，删除无条件访问 completed/remaining 的假设。 |
| `SourceHandoffUI`、`use-source-handoff.ts` | UI 独占每个项目的提示、等待和退休 token；DocumentSession 仍持制作源，原 Coordinator 仍持保存/准入协调。删除旧 effect 同步 setState、跨项目共享 resolver 与依赖抑制需要。 |
| `studio/resource-validation/native-audio-v3-schema.ts` 与 `.generated.js` | 单一静态校验器：TS facade 只给定类型，生成 JS 只执行固定 schema；删除 ts-nocheck 和原 TS 内嵌生成实现。无 runtime Ajv 编译、CSP 放宽或第二 schema。 |
| `studio/contracts/ascii-control.ts` | 纯字符拒绝判定；替代 4 处 C0/DEL 正则，mobile 包仍单独只拒绝原 NUL，保持各自集合。 |
| Compiler／Validation 的外部输入和 fixture | unknown/Record 与原 guard 收窄；测试依旧构造非法输入，未将拒绝负例改成合法值。GLB/材质/控制器不获得新状态权威。 |
| `game-sdk-description.ts`、`runtime-support.ts` | SDK 发现和上层准入对齐已实现的 pause/2；原 pause/1 与未声明项目的拒绝保持，Runtime/Platform 不新增版本。 |
| `ADR0029-CURRENT-EVOLUTION.json`、`current-contract-evolution.ts` | 三个精确已交付 SDK 演进登记；冻结原 SDK 与登记，保留原声明 AST 等价断言，加上伪造当前摘要也不能放过的变异检查。 |
| `installed-sdk-contract-test.ts` 及 gameplay fixtures | 旧操作表与类型负例保留；补五个已实现操作以及显式 pause/2、structured progress、behavior/3 发现/拒绝矩阵。 |

表中来源交接文件位于 `studio/electron/renderer/features/documents/`。原生 Runtime、Servers、Platform 的 2719 份输入逐字节未变；只有绑定源码与工具一致的 Rust/原生构建才可复用。普通 Studio 安装内容与三桌面运行均重新绑定当前 Host 来源。

## 逐项归因

4 个 TypeScript 记录见 `artifacts/engine-product/N17/01-engineering-quality/typescript-ledger.json`；188 条 lint 的原路径、行列、规则、消息及逐项修复见 `lint-ledger.json`。检查规则未过时，不关闭 lint 或缩小检查范围。49 条来自静态 Ajv 生成器；类型修正不等同于已出现运行故障。来源交接生命周期与两处 pause/2 发现/组合拒绝属于实际实现问题。

Guest C1 的旧摘要/声明登记与 Composition C4 的操作期望落后于已交付版本，详见 `gate-ledger.json`。修复精确登记并新增反例，SDK 本体保持原字节。分层 Cargo 负例必须保持完整元数据；初次类型修正删字段导致原负例断言失败，失败已保留，最终以完整对象变量传入原接口修正，不改变原断言。

## 当前验证与限制

标准 TypeScript 与 lint 已零错误；原 26 个测试文件共 50 项通过，新增 7 组回归包含 656 个静态音频校验等价输入与所有 UTF-16 单码元控制字符边界。原 9431 份检查中 9400 份逐字节不变，31 份只做类型、等待、精确登记和输入设置修正，原断言及命名测试身份保留。开发看板实际 UI 的 24 项交互/布局检查通过，包含历史文本记录。

三桌面功能证据以最终 acceptance.json 为准。Ubuntu 原定时回放可能在恢复消费者尚未就绪时触发原输入拒绝，这一 N16 已有时序失败保留并原样复验；不能据一次通过宣称稳定性、时延或性能已合格。Mac 磁盘不足按环境失败记录，清理仅涉及可再生 Cargo 缓存及本轮失败构建输出，源、失败日志、报告和绑定二进制保持。

Ubuntu 的原固定输入回放在 /8 迁移与 /9 恢复时保留三次 FAIL。独立诊断确认恢复后解除 awaitingRestore 并继续；功能复验增加明确的 functional-wait/1 方法：首个按下仍在2秒，之后事件间隔扩大4倍，原动作/值/顺序和41条交付断言完全保持，原回放文件不修改。此方法不证明2.5秒恢复时限或稳定性合格。

Ubuntu functional-wait/1 保留原动作/值/顺序，只将首个2秒之后的间隔扩大4倍；原固定时序三次失败保持。原语义断言逐一与原方法比对。最终三桌面各13组实际Electron制作检查/3次普通预览、各24条普通路径（独立Development/Release16、Studio8）及原导出/退休检查通过。Windows、Ubuntu、macOS 的构建、输入、源身份、存档语义和释放结果详见[验收](../../../artifacts/engine-product/N17/01-engineering-quality/acceptance.json)；失败尝试见[记录](../../../artifacts/engine-product/N17/01-engineering-quality/attempts.json)。
