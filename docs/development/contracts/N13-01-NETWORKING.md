# N13-01：联网传输、会话与基础复制

状态：DONE（仅下述有界子合同的当前来源功能验收），2026-11-14。原A1/A2/A3、原断言与失败不改；开工来源、脚本和计划冻结在 `artifacts/engine-product/N13/network-before-01`。本项不是Godot多人网络全部能力，性能与设备资格独立。

## 有界版本合同

首片 `network-session/1`：一固定权威端和一客户端；原生TCP、显式数字IP/端口、完整状态快照与客户端意图。仅可信本机/LAN开发会话：数字IPv4回环/私网地址或IPv6回环，端口必须非零；其他IPv6、DNS和通配监听尚不支持。Host显式提供连接角色、端点和会话凭据，凭据不进入创作包、SDK或普通日志。当前没有TLS/互联网身份认证或保密性，不能作为公网安全部署；DNS、UDP/ENet、多人拓扑、匹配/中继、主机迁移、预测/回滚/补帧、任意RPC不在此子合同。

源仅允许game-project/10与native-player/15或16显式选择新字段及所需能力。每个项目预声明最多16个复制字段和16个意图，各值限定有限数值、布尔或128字节字符串；只允许指定的现存系统写入。字段使用语义ID。客户端不能发布权威快照；权威端不能冒充客户端意图。SDK没有socket、端点、凭据、文件或环境访问。

握手帧校验显式版本、项目合同摘要、会话凭据与连接挑战；快照/意图帧携带连接epoch、严格递增序号和单调远端Tick，心跳只证明当前epoch活跃。新连接必须重新握手，旧epoch、重复、乱序、未知消息、未知字段、超长和类型错误关闭该连接。TCP负责字节可靠有序；帧级故障注入检验丢弃、重复及乱序的拒绝/断线/重连，不将其称为UDP可靠协议或实体丢包网络资格。重连安装最新完整快照，不重放旧连接意图，也不改变本地固定角色。

单帧最多16 KiB，收发/事件队列固定有界，每次泵送有帧数和字节上限；不读取任意长度分配，不在模拟Tick等待socket。慢端、握手超时、队列耗尽及协议错误均有显式失败/断线。仅选中联网时创建一个Platform I/O worker；关闭始终尝试退出与join。离线源不创建socket或网络线程。

具体上限：字节块4 KiB、收发队列各32项，每次Server泵最多16个端口事件和32帧，Runtime每Tick最多16条入站意图、16条出站意图。500 ms心跳，3秒握手/空闲期限；时间由Application提供，Server无时钟依赖。协议错误关闭连接并重握手；队列耗尽、Runtime输入预算溢出或I/O worker异常使该执行会话失败并退休，不静默丢意图。暂停不推进网络泵；仅发生空闲超时断线时，恢复后可重新握手。若暂停期间有界队列耗尽，则执行会话失败，须关闭后重开；不承诺任意时长的在线暂停可透明恢复。本轮普通联网验证暂停250 ms，离线暂停合同不变。

`game-runtime --headless`和原NativeProjectSession尚未提供联网Host；选择network的项目在NativeProjectSession启动/替换前以`NETWORK_HOST_UNSUPPORTED`拒绝。普通NativePreviewService启动的Player与独立Player共用本项实现。既有无头离线执行仍单独回归，不能据此声明专用无头联网服务器已交付。

## 职责与状态归属

| 所有者 | 唯一状态/工作 | 依赖与禁止事项 |
| --- | --- | --- |
| Platform API | 有界字节端口、连接事实/本地代际、关闭合同 | 仅中立合同，不理解游戏角色/字段/World。 |
| Platform Drivers | TCP监听/连接/读写、有限连接等待、OS worker、收发背压与退休 | 只实现端口；不解析玩法协议，不依赖Server/Runtime。 |
| Networking Server | 帧解码、握手、连接epoch、顺序、协议预算和收发状态 | 消费中立端口与Core DTO；无World/VM/文件/设备实现。 |
| Application | 一会话的固定角色与生命周期、声明/Host配置闭合、按Tick泵送 | 组合Server与唯一Runtime；不复制World或做玩法决定。 |
| Runtime | SDK权限、入站准入、当前复制值/意图、Tick事务与提交后发送 | 不调用socket。网络事实按输入接受；脚本失败不发送未提交内容。 |
| 上层/SDK | 权威玩法决定、客户端意图与只读副本消费、普通组件写权限 | 客户端副本不是第二权威；展示是否插值由显式后续合同决定。 |
| Host / Studio | 从显式启动配置选择实际端口，运行同一Player/Runtime | 既有编辑器IPC保持原职责，不伪装游戏联网；不把网络回调转为World写。 |

固定调用方向：Host配置并注入Platform端口 → Application泵Networking Server → Runtime Tick准入与SDK消费 → 成功提交 → Application提交Networking输出 → Platform收发。网络字段只复制显式小集合，不逐Tick复制完整World；未变化的权威值不重复构造快照，重连除外。读写代价与实际支持上限可检查，吞吐/延迟不预先宣称达标。

在线会话不复用离线存读档、Scene切换或热替换恢复；必须显式拒绝，先关闭联网会话再以新epoch启动。离线原存档/恢复行为不变。联网字段不混入原checkpoint版本，不声明外部I/O回滚或断线后自动延续旧权威事务。

## 实际落点与旧路径

| 路径 | 本项实现及替代关系 |
| --- | --- |
| `crates/engine-core/src/network.rs` | 新版本DTO、标量类型/数量/语义ID预算；不接管网络状态。 |
| `crates/platform/api/src/network.rs`、`drivers/src/network.rs` | 新中立端口与原生TCP实现；新增冷选型worker，关闭join。 |
| `crates/servers/networking` | 新唯一Networking Server；帧、握手、epoch/顺序/超时与协议观察。 |
| `crates/engine-runtime/src/network.rs`、`execution/network.rs` | 新SDK复制状态、权威/写系统权限、Tick事务；复用唯一WorldRuntime的提交/回滚。 |
| `crates/engine-application/src/network.rs`、`execution/network.rs` | 新准入与会话组合；公开保存/加载/替换和普通操作路由一致拒绝在线恢复。 |
| `crates/player/src/network_host.rs` | 新显式Host配置与实际端口注入；在原执行worker退休阶段关闭。 |
| `studio/compiler/network-session.ts`、`schemas/network-session.schema.json`、唯一Game SDK声明 | 源合同与类型、编译准入；不持连接。Schema字符串字符数是前置限制，TS/Rust另执行UTF-8字节上限。 |
| `studio/runtime-host/native-project-session.ts` | 在尚未提供联网端口的入口显式拒绝新选择；离线流程保留。 |

开工时不存在可替换的游戏网络Server/Driver，因而不删除既有Studio IPC、NativeGameHost控制协议或离线恢复实现，也不为旧路径添加联网别名。核查先前495个已清退路径仍不存在。新增测试保留全部原Rust断言与ignored、原TS测试文件；检查脚本把Networking加入现有Rust回归集合，原命令和断言不改。

```mermaid
flowchart LR
  Host[Player / Studio Host 配置] --> App[Application 生命周期]
  Host --> Driver[Platform TCP worker]
  Driver -->|有界字节事实| Server[Networking Server]
  App -->|泵送与提交| Server
  Server -->|已准入消息| App
  App -->|Tick边界输入| Runtime[唯一 WorldRuntime]
  Runtime -->|成功提交的复制值/意图| App
  Runtime --> SDK[Game SDK / World Systems]
  SDK -->|普通组件写权限| World[World]
```

## 实施及验收

1. 冻结来源/职责/断言与失败，刷新原Rust基线；新增版本DTO、Schema及准入。
2. 实现Platform有界TCP端口、Networking协议、Runtime事务SDK、Application及普通Host接入，补充依赖门禁与负例。
3. 两实际进程检验握手、字段复制/意图、权限、顺序、旧epoch、丢帧/乱序/重复、恶意/超限、断线/重连及退休。原断言保留。
4. 当前源码真实构建Windows x86_64、Ubuntu x86_64、macOS aarch64；普通Player/Studio消费同一联网路径。原51+51、Rust、ADR0029与分层门禁按源码变动复验；完整Workbench与无头证据按实际源码范围重新判定。
5. 审核有唯一替代者的旧路径再删除。既有Studio IPC不是待删除网络旁路。计划只在原三条条件满足后更新完成。

Godot分层/权威与传输参照：[High-level multiplayer](https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html)。TCP非阻塞/有限连接等待依据：[Rust TcpStream](https://doc.rust-lang.org/std/net/struct.TcpStream.html)（2026-11-14核对；实现使用仓库固定Rust工具链可用API）。

## 当前源码验收（2026-11-14）

原N13-01-A1/A2/A3文字不变，均有实际证据。汇总：`artifacts/engine-product/N13/network-acceptance-01/acceptance.json`；开工原始输入、运行失败、改动及后续尝试均保留。当前三目标的2503个native输入和1551个Host输入逐文件一致；不是复用N12旧二进制验收新功能。

| 当前目标 | 实际图形后端 | 联网普通入口 | 完整Studio / 离线无头 |
| --- | --- | --- | --- |
| Windows x86_64 MSVC | NVIDIA RTX 3060 Laptop / Vulkan | Player权威+Studio客户端、Studio权威+Player客户端，4个真实peer | Workbench启动/暂停/精确一步/恢复/停止/Development构建通过；原5项无头通过 |
| Ubuntu x86_64 GNU/X11 | Mesa llvmpipe / Vulkan软件后端 | 同上，4个真实peer | 同上；使用正常Chromium沙箱，临时helper权限已恢复 |
| macOS aarch64 | Apple M4 / Metal | 同上，4个真实peer | 同上；本次ToDesk连接已结束，自动锁屏保留 |

各目标均在真实TCP回环字节流中注入重复、丢帧、乱序、旧epoch、超长、非法JSON和错误角色，共7类故障；重新握手至少8次，复制值/客户端意图进入真实Game SDK并影响普通组件。4个peer均验证暂停Tick不前进、恢复后继续运行、实际呈现帧、无强杀关闭和network worker退休；监听端口关闭后可重新绑定。此证据是本机双进程功能验收，不是实体LAN/WAN链路、吞吐/延迟或设备资格。

当前完整Rust回归1763 PASS/0 FAIL/223 ignored，原1748项逐命令/用例保留，新增15项覆盖Driver、协议、Runtime事务/权限与Application准入。原Player51项、Studio51项重跑通过；ADR0029八组28项、30个注册package/355个分层负控、普通构建88个隐私编译控制通过。源准入12项及Doctor、联网fixture独立严格类型检查、原安装SDK90项与新增联网发现8项通过。原2912个Rust测试声明、17321条断言、72个TS测试文件与ignored不改，先前495个退休路径仍未恢复。

本轮失败分类：普通联网项目曾触发`NATIVE_UI_BUNDLE_MISSING`，属于旧准入检查未识别新network选择的真实接入缺口；已在Application修复，原空包/非法包拒绝不变，三目标普通入口复验。fixture误用旧SDK泛型、测试input_actions形状与重复attempt目录属于验收脚本/新测试准备问题，已修正；修正期间源码变化的Rust/build/ADR尝试保留为来源失效证据，不能计入当前PASS。SDK发现遗漏属于接入实现缺口，已补齐ctx.network元数据和共享准入；Guest门禁的SDK新增字段登记遗漏属于合同演进登记过时，已仅登记可选network字段，原AST比较断言保留。此前失败均保留，全部最终门禁重新绑定稳定源码。

原TypeScript4诊断仍保留：engine-product计划类型、CargoDependency.req、composite-effect SDK导入、native-weather测试类型；原GPU7 PASS/1 shadow顺序FAIL保留，本项未重新执行或提升GPU资格。223个ignored、N08/N09/C11性能以及实体网络/音频/输入/显示与其他目标设备资格仍独立，不能用本表功能PASS覆盖。

## 上层选择与未交付范围

项目选择`game-project/10`的`network`定义，同时要求`server:network-session`合同1且fallback为reject；该Server要求`platform:network-tcp`合同1。Host通过`AI_GAME_NETWORK_SESSION`提供不超过1024字节的JSON：version、role（authority/client）、数字endpoint、session、token。该配置不落入项目源、编译包或SDK。未选network时忽略该环境入口，不增加离线网络依赖；选中却未提供Host时显式失败。

SDK只在已绑定会话提供`ctx.network`的status/read/publish/send/messages。World Systems消费客户端意图并决定权威值；可写系统、类型与数量预声明，网络回调不能直接写World。只发布成功Tick提交，失败Tick的待发值/意图丢弃并结束执行；这不是外部I/O事务回滚。断线重连生成新epoch、安装完整最新副本，不重放旧意图。

后续TLS/公网身份与保密、DNS/其他传输、多peer/主机迁移、匹配中继、专用无头联网Host、预测/回滚和更大复制集合均未实现/未验收。N13-01的DONE只表示本子合同满足原三条验收，不代表Godot全部多人网络能力已覆盖。N13-02及其余扩展尚未启动，本项不自动授权继续实施。
