# N12-03 窗口、文字输入与生命周期

状态：已完成来源限定功能验收；2026-11-13 用户明确授权。先冻结后实现，原验收文本不变。

## 冻结与归属

基线：`artifacts/engine-product/N12/window-before-01`。当前 native/host 清单与 N12-02 最终审计逐项完全一致，复用其 Rust 1682 PASS / 0 FAIL / 220 ignored 及普通 Player/Studio 各 51 项作为实施前基线。原 4 项 TypeScript 失败保留，最终验收使用新源码证据。

| 所有者 | 状态与职责 | 禁止承担 |
| --- | --- | --- |
| Platform API / Drivers | 版本化窗口、显示器身份和 DPI 代际；OS Unicode/IME、候选矩形、剪贴板、指针捕获和生命周期事实；能力拒绝 | 文档、焦点目标、游戏暂停策略 |
| Interaction | 每 View 的文本焦点票据、组合预编辑、输入水位与取消；焦点/捕获目标 | OS 句柄、文档正文、World 修改 |
| UI / Presentation | 有界 UTF-8 文档与选择；View 的尺寸/DPI、编辑展示和候选位置 | OS 事件循环、系统剪贴板、输入生成、模拟时钟 |
| Application | 后台/挂起/恢复/退出策略，保留用户暂停；一次性生命周期状态迁移 | OS 句柄、键码解释、第二 Runtime |
| Host | 组合端口；按实际窗口身份路由；独立会话创建和退休；把请求交给上述所有者 | 无窗口身份的全局输入或关闭、重复业务状态 |

## 实施顺序与准入

1. 冻结原断言、失败和源文件；定义内部版本合同与明确不支持错误。
2. 完成原生文字/显示/剪贴板/捕获端口；UI 文档与 Interaction 会话分离，候选矩形使用逻辑坐标和当前 DPI。
3. 接入普通 Host，Application 处理挂起/恢复；双窗口各有自己的原有 GameSession/View/Rendering owner，不新增 Runtime 实现。
4. 保留单窗口 Player/Studio 原 51 项，新增真实普通构建的双窗口路由/文本/关闭验收；补边界负例；同步计划和文档。

中文 IME 功能通过原生事件适配与明确的事件注入验证；不将合成事件、同屏逻辑 DPI 测试声称为物理输入法、多显示器、移动/Web 或设备资格。剪贴板原生调用与普通窗口测试独立记录。公共 SDK 文本控件、触摸/手柄及设备矩阵不在本步范围。性能、C11/N08/N09 和设备验收继续独立。

## 实际迁移与接口

| 起点/替换责任 | 实际落点 | 调用与状态边界 |
| --- | --- | --- |
| Driver 丢弃 `KeyEvent.text`、IME、DPI 事件，只有 Shift | `crates/platform/api/src/input.rs`、`crates/platform/drivers/src/window/mod.rs` | 保留物理键/重复/释放；Unicode 来自 OS；组合为 UTF-8 字节范围；显示变化单独路由 |
| 单一窗口的隐式事件归属和全局退出 | `crates/player/src/window_router.rs`、`crates/player/src/host/mod.rs` | `--window-count 1..8`，按 native WindowId 查找；独立既有 GameHost/GameSession/View；最后一个窗口退休才退出循环 |
| 窗口/显示器事实缺乏身份和代际 | `crates/platform/api/src/window.rs`、`crates/platform/drivers/src/window/ports.rs` | 稳定进程内 WindowId/MonitorId，尺寸/显示器/DPI 变化递增代际；Presentation 只接收派生尺寸/scale |
| 文本正文、组合状态与设备操作未分离 | `crates/ui/src/edit.rs`、`crates/engine-interaction/src/text.rs`、`crates/engine-presentation/src/views/text_entry.rs` | 有界 UTF-8 文档和选择归 UI；焦点票据、水位、预编辑及捕获归 Interaction；候选逻辑矩形归 View |
| 剪贴板与候选/指针 OS 操作缺失 | `crates/platform/drivers/src/window/clipboard.rs`、`crates/platform/drivers/src/window/ports.rs` | Windows Unicode 剪贴板有界；其他后端明确 Unsupported；捕获失败不记录已获取；IME 使用逻辑矩形由 winit 换算 |
| Host 暂停状态缺乏生命周期语义 | `crates/engine-application/src/lifecycle.rs`、`crates/player/src/host/window_input.rs` | 焦点丢失只释放输入；默认后台仍继续，显式后台策略可暂停；挂起暂停自动 Tick，允许已在途工作完成，保留显式调试 Step 合同；恢复不覆盖进入前的手工暂停；关闭终止输入状态，不向退休 World 提交新释放事件 |
| Studio 无逐窗口控制端口 | `studio/contracts/window-control.ts`、现有 NativeGameHostClient / NativePreviewService | `window-control/1` 是现有 `native-game-host/1` 的可选、有序扩展；未请求窗口扩展的原合同/帧界限不变 |

`window-input/2` 增加 Unicode/IME，与原物理键合同兼容；`window-port/1` 和 `text session/1` 是内部合同。能力档案单列 `platform:window-management`、`platform:text-input`，Windows 才登记 `platform:clipboard`。操作的实际 OS 拒绝始终保留，能力声明不替代设备探测。

文本文档上限 16384 UTF-8 字节，选择落在字符字节边界；内部纯文本入口在原生标题展示，供 Host/上层端口集成。它不是新 Game SDK 文本控件，也不承诺完整 grapheme 编辑、复杂文字 shaping 或可视化控件设计，这些按 N12-04/N13 扩展。观察返回至多 128 字符，并给出字节数及完整性，受原 Host 8192 字节帧上限约束；不会在 Tick 序列化文档或枚举显示器。

剪贴板原生 FFI 使用独占打开 guard、GlobalSize 上限、成对 lock/unlock；仅成功 SetClipboardData 才转交内存所有权。Drivers 默认 deny unsafe，仅 private clipboard native 模块是显式例外；门禁校验默认值及例外位置。外部依赖仅新增精确锁定的 windows-sys 0.61.2 三个系统 feature，未给 Presentation/Interaction/Application 新增 Platform 依赖。

## 旧实现清退与基线规则

旧的 Shift-only 事件、丢 Unicode/IME/DPI 的归一化分支、无 WindowId 校验的分发，以及 GameHost 内直接全局退出已被替换。未保留第二条旧窗口运行路径；单窗口和双窗口都使用 Router。同一个 Runtime 实现为每个会话创建原有执行所有者，不新增调度器或 World 副本协议。原 2829 条 Rust 测试声明、16733 个断言及 63 个 TS 测试文件逐项对照快照，新增测试不得替换旧断言。

实现中间失败也保留：`window-check-02.log` 的原生 FFI 禁止错误通过受限 private 模块解决；`window-layers-01.log` 的新依赖未登记通过精确合同更新解决；后续新 TS 测试位置违反依赖方向，移动到实际所属 adapter/workspace 测试层，未放宽旧规则。四个既有 TypeScript 失败仍独立保留。

完整 Rust 第二轮 `run-s4g7oI` 暴露一项实现回归：生命周期 Close 走失焦释放，原关闭断言的 accepted 由 3 变为 4。关闭现在使用既有 Interaction 终止语义，已接受批次交原执行所有者取消，不向退休 World 注入新事件；Suspend 仍释放按键供恢复后消费。原断言不变，失败报告保留，修复后重建普通二进制并重新验收。修复后、完整 Rust 新证据生成前运行的三组 ADR 门禁正确拒绝旧源码证据，也保留为来源门禁失败，不改门禁。

## 本次来源限定验收

机器证据：`artifacts/engine-product/N12/window-acceptance-01/acceptance.json`。完整Rust 1689 PASS / 0 FAIL / 220原ignored，另跑Interaction原有与新增会话测试；原2829声明/16733断言及63 TS测试文件保留。26项TS用例、八组28项ADR0029、29包204项分层负例、普通库Rendering51/提供者9/窗口8项编译控制、原Player/Studio各51项、双窗口实际旅程和能力模板8项通过。原4项TypeScript失败保留。

窗口管理器共享Driver显示器注册表；挂起同步停止呈现；手工暂停/恢复经Application有序处理，挂起中拒绝手工恢复、手工暂停意图跨恢复保留。新增会话组装失败、事件循环失败和局部窗口关闭都会退休其所有者。原生剪贴板测试的旧内容只在辅助进程内存保存并恢复，不进入日志。

内部输入和功能验收完成不表示物理输入法、混合DPI多显示器、其他平台、性能或设备资格完成。这些维持独立任务。下一规划入口N12-04，本轮没有自动实施。
