# N13-03：Web/WASM 与浏览器平台

2026-11-14 开工合同。用户已授权实施；本文件先冻结边界，逐项实测后更新支持状态。原三条验收文字不变。实际浏览器与回归证据见下文；完整浏览器/设备矩阵不由此提升。基线：`artifacts/engine-product/N13/web-freeze-01.json`（计划修订100、2532个原生输入及完整Host输入）。

## 有界目标与准入

已实际编译并在浏览器运行固定的 `ai-game-runtime`、World、QuickJS 0.12.2；Physics/Navigation后端参与编译，但此档位不开放其运行合同。采用 `wasm32-wasip1` reactor + Dedicated Worker：WASI只是底层 ABI，不是第二套 Runtime。浏览器的JavaScript宿主不执行项目玩法模块；项目仍经唯一编译器/SDK并在同一 QuickJS 中执行。不得通过替换 VM、静默关闭领域检查或返回虚假设备事实来通过。

线程、图形、音频、文件端口逐个准入。原桌面/移动合同保持；浏览器能力必须显式选择，未实现能力在创建世界前拒绝。首片不承诺3D、WebGPU/WebGL档位等价、共享内存多线程、原生文件路径、子进程、原生Socket、移动浏览器或Studio Web编辑器。实际开放 `canvas-rectangles/1`：单主2D相机、矩形/颜色/仿射变换、键鼠布尔动作、组件检查点。AudioContext只验证真实手势解锁，游戏PCM播放、Text/UI、Physics、Navigation、Animation、联网、场景切换/Behavior及资源纹理均不支持，准入显式拒绝。

| 所有者 | 职责和唯一状态 | 调用及禁止边界 |
| --- | --- | --- |
| Platform API/Drivers | 浏览器时钟/随机数、canvas与音频设备生命周期、DOM输入事实、用户手势音频授权、浏览器存储事务及配额失败、可见性 | 不持World/玩法/存档语义；无权限时显式失败；不伪造文件同步或音频播放成功 |
| Runtime/World/QuickJS | 同一源准入、组件权威、固定Tick、SDK、事务、失败隔离及检查点 | 只消费语义输入和已提交外部结果；没有DOM、IndexedDB或设备句柄 |
| Application | 有界消息的序号/代际、暂停恢复及手动暂停、候选安装、存读档编排、关闭协调 | 后台不累计补跑；异步完成须匹配原请求与活跃代际；不成为新World实现 |
| Presentation/Interaction | 提交后的派生显示、View、输入映射与释放 | 不以浏览器事件改World；不把画面副本当检查点 |
| Rendering/Text/Audio | 图形领域命令/资源退休、字体/排版/CPU字形、PCM/声音/混音 | Platform只执行设备操作；受限后端不能声称原native档位或完整效果支持 |
| Storage/Resources | 原容器完整性、版本/请求身份、有界内容读取与资源身份 | Platform拥有事务；必须在真实提交后发布成功；配额/取消不替换上一份有效存档 |
| Player/Studio | 薄浏览器装配、离线包和现有项目编译交付 | 不新增JS玩法runtime；普通桌面Player/Studio继续消费现有默认合同 |

## 实施顺序及验收

1. 固定基线；实编译 Runtime/VM/导航 C++，记录全部失败与工具链来源。验证浏览器时钟和随机数支持原超时、会话身份及失败保护。
2. 冻结可行的版本合同与能力档案，再接入有界异步消息及生命周期。记录最大消息、排队、内存、输入、存档上限与拒绝；不自动沿用原生线程入口。
3. 接实际显示/输入、用户手势音频、事务存档；离线包自包含且内容校验，刷新恢复经原Runtime候选准入，关闭各owner并拒绝晚到完成。
4. 实际浏览器逐项验证启动、输入、音频解锁、后台、配额拒绝与提交、刷新恢复及退出。区分真实OS事件、自动化协议和纯函数测试；记录浏览器/版本/后端。
5. 运行当前ADR0029八组门禁、受影响分层检查和原断言保全，验证受影响的普通Player/Studio，清退被替代路径。无证据的子项保持NOT_RUN。

## 保留范围

N13-02维持IMPLEMENTING：A2/A3已有来源限定通过，A1未整项通过。iOS真实音频中断、敏感权限弹窗、真机/正式签名及重启原过载恢复前提继续按N13-02记录，不能由Web验收覆盖。原TypeScript四项诊断、显式GPU shadow-order失败、223项Rust忽略及历史SDK检查失败保持原来源。N08/N09/C11性能、设备、音频听感与分发验收独立。

## 外部依据

[Rust WASIp1目标说明](https://doc.rust-lang.org/rustc/platform-support/wasm32-wasip1.html)说明C/C++互操作可行，但线程和进程并非完整原生能力；浏览器必须实际实现使用的系统调用。[Godot Web导出说明](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)把单线程、图形子集、音频手势和存储限制明确分开。这里只采用边界原则，不以Godot支持情况推定本引擎支持。

## 已落地的代码位置、状态与调用

```mermaid
flowchart TD
  Studio[Studio 原项目编译器与唯一 SDK] --> Package[web-player/1 离线包]
  Package --> Resources[Resources 内容闭包与 SHA256]
  Resources --> Content[Platform ContentPort 有界字节读取]
  Resources --> Player[BrowserPlayer 薄装配]
  Player --> Worker[Dedicated Worker 标量 WASM ABI]
  Worker --> App[Application Session / Schedule / Lifecycle]
  App --> Runtime[原 WorldRuntime / World / QuickJS]
  App --> View[Presentation 提交后 ReadModel / View]
  View --> Rendering[Rendering Canvas 有界绘制包]
  Rendering --> Canvas[Platform Canvas2D]
  Input[Platform DOM 事实] --> Interaction[Interaction 动作与释放]
  Interaction --> App
  App --> Storage[Storage 原容器与完整性]
  Player --> IDB[Platform IndexedDB 事务完成]
  IDB --> Player
  App -->|有界异步请求/结果，经Worker| Player
```

| 代码位置 | 唯一状态、消费和清退 |
| --- | --- |
| `studio/contracts/web-player.ts`、`schemas/web-player.schema.json` | 显式版本与限额；不把原 native 图形能力自动映射为 Web；DTO 不持世界 |
| `studio/workspace/web-player-service.ts` | 原 `prepareNativePlayerPackage` 的已编译程序原样封装；新增交付准入，不新增编译器或SDK |
| `crates/player/web-entry/src/abi.rs` | 8个标量导出，初始化输入缓冲；不反向持World/VM，不解引用调用方指针 |
| `crates/engine-application/src/browser.rs` | 原Runtime唯一实例、控制序号/存储token与世界代际、Schedule/Lifecycle、恢复候选安装；异步I/O用原Suspend/Resume，实际恢复才调用restored；不抹掉原过载债务 |
| `crates/engine-presentation/src/browser.rs` | 复用原ReadModel，消费提交增量；CPU显示派生不是权威/检查点；相机校验与逆基变换共享原实现 |
| `crates/engine-interaction/src/browser.mjs` | 布尔动作映射、持键去重与失焦释放；Player不再拥有动作语义 |
| `crates/servers/rendering/src/browser.rs` | 矩形准入、排序后有界二进制包及代际；保留原shape2d严格校验；无DOM/设备句柄 |
| `crates/servers/resources/src/browser.mjs` | 内容清单身份和包/WASM SHA256；只依赖注入的字节端口 |
| `crates/servers/storage/src/container/bytes.rs` | 复用原format1容器/哈希和原Runtime检查点版本1/2；拒绝未接入的分区格式，编码完成不等于提交成功 |
| `crates/platform/drivers/src/web/*.mjs` | 真实Canvas、DOM、AudioContext、IndexedDB、时钟/随机数及内容流；不持World/VM/存档JSON语义 |
| `packaging/web` | 有界控制队列、Worker泵与包交付；内容校验后实例化；ServiceWorker按包身份缓存，退休仅影响同scope旧缓存 |

控制消息只用于启动、观察和异步存档；每Tick直接调用同一Rust Runtime并消费增量，不新增全量JSON观察/世界复制。视觉dirty才生成二进制帧；最多1个在途帧，ACK后发送最新待发帧。WASI只提供实际用到的底层事实；文件、进程、套接字、线程阻塞明确返回不支持，不能伪造成功。普通桌面依赖通过 `cfg(not(target_os="wasi"))` 装配，Rendering普通构建feature仍为空，原inspection条件与编译负例保持。

## 有界合同和支持状态

- `web-player/1` / `canvas-rectangles/1` / `web-support/1`；固定 `wasm32-wasip1`、Dedicated Worker，不使用SharedArrayBuffer，不要求COOP/COEP；离线启动要求安全上下文（localhost或HTTPS）及同origin同路径作用域。
- 源包/控制消息8MiB，WASM下载64MiB、实际线性内存最大256MiB；初始程序128对象/1024组件/16模块/32系统，动态结构仍受原Runtime准入，Web拒绝object_namespace/Scene/Behavior能力。
- 视口1..2048，128个可显示矩形，12个f64/矩形+4个清屏分量；32个输入绑定、256个待提交动作、32条排队控制、15s控制应答期限。
- 单存档1MiB、每game最多8槽/8MiB；IndexedDB严格事务完成才回送committed。失败/取消/旧代际不替换当前权威；恢复先验证原容器、源revision，再建立完整Runtime/View候选。
- BrowserPlayer退出断开DOM监听、关闭事务/音频、释放Canvas缓冲，Application释放Runtime/VM/View，最后终止Worker；旧回复不能重装已关闭会话。
- Text、UI布局、游戏音频混音、纹理/网格、3D/WebGL/WebGPU、网络、多线程、Studio Web编辑器与移动浏览器不在本合同内。未创建对应服务器不等于已提供该能力。

## 可复现入口

1. `python -X utf8 packaging/web/build.py --wasi-sdk <wasi-sdk-24目录> --attempt <新编号>`：固定原工具链/依赖；构建前后绑定实际源码，保留失败。ABI过滤只清退意外公开的CXX导出，不改函数体/导入/断言。
2. `node packaging/web/export.mjs <原项目目录> <绑定的aigame_web.wasm> <新输出目录> <options.json>`：options显式提供width/height/inputBindings；包内含版本支持表、身份清单、运行时及离线缓存入口。导出本身不宣称浏览器验收。
3. 通过localhost/HTTPS静态服务器打开输出目录；首次在线安装离线包后，同origin再次打开可离线运行。浏览器刷新/关闭后原生文件路径不可用；存档是该origin下的IndexedDB数据。
4. `node scripts/engine-product/web/browser.mjs <包目录> <新编号> [Chromium可执行路径]` 为真实独立浏览器功能验收；`contracts.mjs`为内容损坏/系统导入/编译合同负例，不能代替实际浏览器。

## 被替代的旧路径

本项没有历史Web运行时可删除。实际清退包括：`sprites.rs`的重复相机校验体收敛为共享`camera2d::validate`；同步Storage读容器和异步字节解码复用一个`decode_envelope`；Player键鼠映射移至Interaction；Resources持包身份，Platform只读取字节；原生窗口/设备/联网依赖不再进入WASI链接；最终WASM只保留memory及8个审阅ABI，去除CXX意外公开符号。N11既有退休路径仍由原门禁检查，未恢复任何旧转发实现。

## 最终功能证据（2026-11-14）

总收据：`artifacts/engine-product/N13/web-final-evidence-02.json`；2556个原生输入、1581个Host输入，构建/复制/实际运行身份一致。计划修订102，N13-03三项按本合同范围PASS/DONE，N13-02任务与原240条验收文字不变。

| 验证 | 实际结果与证据 |
| --- | --- |
| WASI构建 | `web-build-05/binding.json`；15,712,587字节，最大线性内存256MiB，memory+8个审阅ABI；原C++布局断言保留，修复`IS_ARCH_64=0`仍被`ifdef`误判为64位的问题 |
| 实际浏览器 | Edge157.0.4341.46，`web-browser-06/result.json`13项通过：启动像素、可信输入、音频授权、SDK存读档与画面恢复、实际换页后台、手动暂停、事务提交与8槽拒绝、刷新、离线、全部owner退休。逐响应字节/包/脚本哈希及前后身份记录；无自动播放豁免、无关闭沙箱 |
| 新合同/异步状态 | `web-contracts-02.json`10项，Application5项；损坏包/运行时、越界路径、未知WASI导入、内存边界、Studio准入、旧代际/未提交/损坏存档/忙状态明确拒绝 |
| Windows普通路径 | `web-windows-ordinary-01.json`，Player/Studio各51项，原输入回放/3存1读/跨区/暂停/退休断言不变 |
| Ubuntu/macOS普通路径 | `web-linux-final-01`、`web-macos-final-01`，各自原生release源绑定，真实Player和Studio NativePreviewService混合项目、字形、音频路由、存读档/退出通过；本项不重授完整Electron外壳的跨平台资格 |
| 原门禁 | `web-gates-final-01.json`：ADR0029 8组28项、Rust1774通过/0失败/223原忽略、449分层负例（原355+移动66+Web28）、普通release隐私编译88项、SDK11流程/90安装合同 |
| 原断言与旧路径 | `web-original-assertions-01.json`保留2958个Rust测试/17478段断言；`web-preservation-final-01.json`保留72份TS测试、2185份Rust忽略声明检查、495条历史退休路径 |

原TypeScript4项诊断、显式GPU shadow-order 7通过/1失败、历史SDK门禁失败继续保留。`web-browser-03/04`在SDK恢复后的后台测试触发原100ms调度债务保护，均保留为FAIL；仅凭同时构建/窗口遮挡不能断定单一原因。构建结束后显式把实际浏览器带到前台，05和带完整源绑定的06通过全部13项，生产代码和阈值未改。浏览器限流/遮挡造成的债务仍按原合同拒绝恢复，不承诺后台持续执行或稳定性能。新contracts01测试将JS空原型字典误当JSON原型差异，修正为比较实际wire JSON，失败日志保留；早期构建/源变更/夹具准入失败也没有覆盖删除。

本项完成的是显式Web子集的功能验收。未实现的Text/UI、游戏音频、3D、纹理及领域扩展明确Unsupported；Firefox/Safari/移动浏览器与浏览器物理磁盘配额耗尽为NOT_RUN，8槽用例只证明实际IndexedDB事务下的提供者额度。N13-02的iOS音频中断/敏感权限/真机/签名、原过载恢复前提，以及N08/N09/C11性能、人工听音和完整设备矩阵继续独立。

计划一致性检查第一次保留为FAIL：已完成的N13-03不满足原“currentTask必须未完成”断言。未修改断言；将待办游标恢复到N13-02，并单列lastCompletedTask=N13-03，没有执行额外移动端工作或启动N13-04。
