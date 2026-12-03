# N13-09 无障碍、扩展文本与平台交互

CA01后续修复（2026-11-15，计划修订122）：[辅助文本只读合同](CA01-ACCESSIBLE-TEXT-CONTRACT.md)已关闭HostText系统可编辑元数据与真实动作不一致。UI文档/选择、Interaction焦点/IME归属及原编辑路径不变；Platform仅提供读取/聚焦并明确拒绝未支持写值/选择。三桌面当前源码普通路径已验，Windows系统树与原生COM返回值证据分项记录，Mac外部AX仍NOT_RUN。完整辅助编辑仍未实现；本补充不关闭N13-09-A1，也不改变以下原阶段证据或独立资格。

当前范围复核（2026-11-15）：见[N12/N13能力审计](../N12-N13-CAPABILITY-AUDIT.md)。以下阶段结论/计数/下一项属于原来源；未实现代码、已实现但环境NOT_RUN及独立性能/设备资格分开登记，原验收条件与失败不改判。

状态：IMPLEMENTING。2026-11-14 用户要求保留无条件验收的缺口并继续向后推进；本项前置 N12-03/04/06 已完成。冻结来源和原断言见 `artifacts/engine-product/N13/accessibility-before-01`。N13-02、N13-08 的任务、原验收条件、未实现后端和实机缺口不改判，性能/设备资格独立。

## 本轮有界合同

`accessibility-tree/1` 只为普通桌面窗口提供已呈现的菜单/列表节点及 Host 已有纯文本输入。UI 从布局生成语义节点，Interaction 持已呈现身份、焦点和动作资格，Presentation 持不可变 View 结果，Platform 通过 AccessKit 适配 Windows UI Automation、macOS NSAccessibility、Linux AT-SPI。Host 组合窗口、桥接和原输入路由。Core 只放中立值，Servers 不持可访问树；Text 仍持字体/排版，Runtime/World 不持系统辅助对象。

只公开当前实际显示节点；最多4096节点、单标签4096 UTF-8字节、全树1MiB文本，超限明确失败，不截断后冒充完整树。按钮提供焦点/触发，标签/图片/容器只读；虚拟列表沿用键盘 reveal 和原呈现确认，不把未绘制行当作可操作节点。外部动作携带所属视图/版本，在 Interaction 重新验证；最多32个待处理请求，过载拒绝并计数，旧代际和已退休窗口不得恢复动作。业务触发沿原 Runtime 语义输入准入，不直接写 World。

只在可访问语义、焦点、语言或输入内容变化时转换/发布，保留可复用不可变节点；不增加权威 Tick 和每帧 World 扫描。桥接及待处理动作在场景替换/退出时撤销。首次系统请求可以读取缓存完整树，平台对象不得反向访问业务状态。

内部 `accessibility-language/1` 保留已支持的语言标记，未知标记显式回退 `und`（由系统辅助工具选择语言），不伪造已安装语音。已有纯文本会话只暴露文本值及焦点，不宣称完整编辑器 TextPattern、密码、富文本或辅助输入法实现。浏览器/移动端本轮明确不支持该桌面桥接；独立 TTS、彩色字形和更高阶排版保留后续扩展。

## 实施和验收

1. 冻结原始输入、断言、失败及未完成项；定义语义树、缓存、动作代际和责任边界。
2. 从已呈现 UI 生成树，复用键盘导航，接系统辅助适配器；原行为及未启用辅助工具路径保持。
3. 用中立菜单/滚动列表/文本验证焦点、内容、语言回退、过期动作及退休；普通 Player/Studio 原生预览和可用桌面实际系统树分别验收。
4. 记录每目标构建、普通路径和系统接口实际证据。读屏发声/真实辅助设备/完整语言矩阵、移动设备、Web缺口和性能独立；无条件验收项保持 NOT_RUN。

实现依据：[AccessKit winit adapter](https://docs.rs/accesskit_winit/0.34.2/accesskit_winit/struct.Adapter.html)。窗口必须先隐藏创建、安装桥接再显示；系统事件先进入桥接；辅助动作异步回主线程执行，不在系统回调内触发游戏逻辑。

## 代码归属与调用

| 模块 | 实际位置 | 唯一状态及边界 |
| --- | --- | --- |
| Core | `crates/engine-core/src/accessibility.rs` | 中立节点、角色、视图身份、动作与语言回退值；无系统句柄 |
| UI | `crates/ui/src/accessibility.rs` | 从原布局及裁剪结果投影语义；不持 OS 对象或第二份焦点 |
| Interaction | `crates/engine-interaction/src/ui.rs` | 已呈现树身份、原键盘焦点、动作资格；拒绝旧视图和禁用目标 |
| Presentation | `crates/engine-presentation/src/ui/{layout,context,legacy,styled}.rs` | 语义与同一份 Paint/View 结果提交；未呈现候选不进入系统树 |
| Platform API | `crates/platform/api/src/accessibility.rs` | Detached Frame/TextEntry/Event 合同及预算 |
| Platform Drivers | `crates/platform/drivers/src/accessibility.rs` | AccessKit 实例、平台节点编号、缓存、32 项动作队列和退休；不得导入 UI/Interaction/Runtime |
| Player Host | `crates/player/src/accessibility_host.rs`、`host/{mod,persistence,window_input}.rs` | 组合窗口与桥接、回主线程验证请求、调用原输入路由；场景替换清树，退出退休 |
| 内部窗口协议 | `crates/player/src/window_commands.rs`、`studio/contracts/window-control.ts` | 语言设置及观察；不是新增 Guest SDK、业务对象或替代 Runtime |

显示方向：原 UI 布局 → Presentation 的同代际 View → Interaction 呈现确认 → detached 平台帧 → OS 可访问树。动作方向：OS 回调 → Platform 有界队列 → Host → Interaction 代际/资格校验 → 原 Confirm/文本焦点入口 → 原 Runtime 输入准入。Text 字体及排版、Rendering 字形图集和 GPU、World 业务状态各保留原所有者。

当前树是**可见节点的平面投影**，列表复用原键盘滚动/呈现规则；尚不提供层级列表角色、行序号/总数、复杂选择集合或完整编辑器 TextPattern。语言标记只描述元数据，不证明已安装语音或实际发声。移动/Web 不安装桌面桥接，Web 准入显式拒绝 required `platform:accessibility`。这些范围不得由桌面系统树通过推导为已实现。

无旧系统无障碍所有者可删除；原键盘、UI 呈现、文本输入和 Runtime 路由仍是唯一实现，新增桥接复用它们。历史 495 个已退休路径仍须检查不存在，不创建旧路径转发器。

## 本轮修正记录（验收执行中）

- Windows 实际系统树暴露静态文字缺失：AccessKit `Role::Label` 的内容必须写入 `value`，控件可访问名称仍写 `label`。按上游合同修正并新增回归断言，原普通路径文字断言保留。最初手工回执非原子写入另触发 JSON 解析失败，属于检查传输问题，原始证据独立保留。
- 多语言字体集合最大行高来自 Arabic 字体（2.112 倍字号）；测试按钮的 48px/40px 高度不足容纳 24px 字号的完整行。新场景按钮使用 16px，未改动原字体、排版或绘制实现。
- Linux/macOS 最初定向测试缺少原有 `tests/fixtures/r10-ui-source/menu.ui.json`，补传同哈希夹具后复验，不改测试或断言。
- macOS SSH 会话的系统辅助访问权限未授予；不修改隐私设置，实际系统 AX 查询保持 NOT_RUN。图形普通路径与该权限缺口分别记录。

- Linux AT-SPI 在临时启用系统辅助服务后实际验证标签、焦点和触发，并发现纯文本输入还需 `TextRun` 子节点；仅父节点 `value` 不提供 AT-SPI Text 接口。修订为保留父值，同时提供有界只读文本 run，字符长度沿原 UI 文档的 UTF-8 scalar 选择边界，新增中文/emoji/组合字符回归断言；不添加辅助编辑、范围选择或逐字几何操作。服务开关在 `finally` 恢复，并记录恢复结果。Windows 第二来源系统树已确认静态标签修正，但该来源整体运行因后续修正而停止，不充当最终来源验收。

## 普通窗口输入需求修复

Windows实际路径06保留列表Tab导航停在第三个可见行并回到首按钮的失败。布局独立诊断能到末行；普通Host此前未把View本地键盘／指针／滚轮变化通知显示调度器，尚未呈现的新行不能取得输入权威。本轮在统一UI输入、滚轮和辅助焦点入口接原有合并刷新调度，不改World tick或输入门禁。新增回归覆盖显示请求、呈现前身份不前移和十行导航；原UI退休由普通路径继续验证。原观察和失败不改，修复后必须重新绑定三平台普通路径。

## 辅助文本编辑未接入的边界

Windows 的 TextInput 角色会由 AccessKit 自动提供值接口及可编辑元数据；该标记不等于本引擎已接入辅助 SetValue／Selection。本轮只消费 Focus，其他动作由平台队列拒绝并计数；用户仍可经原键盘／IME路径编辑。系统写值、选择及其可写元数据一致性保持未完成，不能把当前内容读取通过提升为完整辅助编辑通过。后续扩展必须同时验收系统返回状态和原文本会话的代际／预算，A1继续保留NOT_RUN。

## 最终来源与验收（修订115）

N13-09有界桌面无障碍桥接已接普通入口：UI生成语义，Interaction持已呈现身份/焦点，Platform持AccessKit适配与有界动作队列，Host复用原输入及退休；Text/Rendering/Runtime原职责保持。三桌面各原22+无障碍2+字体2+媒体2例、Windows原51项/端及Edge原13项通过；Windows系统树与键盘导航、Linux实际AT-SPI树/焦点/触发/文本已验证。Mac外部AX查询缺权限，A1仍NOT_RUN，任务IMPLEMENTING；A2/A3有界范围通过。N13-02、N13-08原缺口、Web能力、性能与设备资格独立，原失败不改判。

总证据：`artifacts/engine-product/N13/accessibility-final-evidence-01.json`。最终来源7为2604 native/1596 host，27项迁移。三桌面release分别绑定相同输入；当前Studio范围为NativePreviewService，不是完整Electron外壳重验。原始失败、来源1–6及被替代构建均保留。

Windows通过真实UIA树观察和Sky键盘操作；Linux通过真实AT-SPI查询及Focus/Click回调，系统服务临时启用后恢复；Mac普通路径通过但外部AX查询NOT_RUN。三者不得互相替代。纯文本内容含UTF-8字符长度，沿原UI选择边界，不声明辅助编辑/选择/逐字几何能力。

门禁：ADR0029八组28项，Rust1828通过/0失败/225忽略，原613+新增19=632边界反例，92个普通编译正反例，SDK96安装条件/11流程。即时2994测试声明/17821断言、74个原TS测试字节、2185忽略来源和495退休路径保持。原TS4诊断、GPU7成功/1失败、历史SDK失败仍为原始失败。Edge13项与Web合同10项通过，桌面无障碍required能力在Web明确拒绝。

清退：不存在可替换的旧OS无障碍所有者；原UI布局、Interaction焦点、Text排版、Rendering图集和Runtime输入仍各只有一个所有者。未创建第二UI/Runtime或旧路径转发层。只登记Interaction→Core及Platform桌面AccessKit依赖，没有放宽跨层或全局unsafe规则。

后续：获得Mac辅助访问条件后复验外部AX；逐项补层级列表/选择、辅助文本编辑与TTS/高级字体，分别冻结合同并做普通路径纵切。读屏发声、真实辅助设备/语言矩阵、N13-02、N13-08、Web能力缺口、N08/N09/C11性能及设备/签名/发行均独立，未验项保持NOT_RUN。

检查脚本分类：TypeScript `--noEmit` 原四条诊断返回1（outputs skipped），本轮包装脚本误预期2；原诊断、退出失败与包装失败均保留。剩余8个原编译合同测试实际通过，第一次汇总误按TAP解析Node默认spec格式；最终检查核对真实8项及零失败/跳过/取消，没有改动原测试。见 `accessibility-typecheck-classification-03.json`、`accessibility-attempt-classification-01.json` 和 `accessibility-gates-final-01.json`。
