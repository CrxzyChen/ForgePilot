# N12-06：设备输入与动作映射

当前范围复核（2026-11-15）：见[N12/N13能力审计](../N12-N13-CAPABILITY-AUDIT.md)。以下阶段结论/计数/下一项属于原来源；未实现代码、已实现但环境NOT_RUN及独立性能/设备资格分开登记，原验收条件与失败不改判。

状态：DONE（来源限定功能验收，实体设备子项NOT_RUN）；2026-11-13 用户授权。冻结：`artifacts/engine-product/N12/input-before-01`（计划修订80、完整源码、检查脚本）。原断言、222 ignored（220原有及2字形GPU）、4 TS错误及历史GPU阴影顺序失败保留。

## 状态和依赖

Platform API 定义 `device-input/1`：进程内设备身份+连接代际、标准按钮/轴、窗口物理像素触点及阶段、有限振动请求。Driver 持连接/原始采样/振动截止时间；Windows先实现XInput四槽，其他后端明确Unsupported。触摸复用winit真实窗口端口；虚拟键盘独立于IME能力，不冒充桌面已交付。没有设备时枚举为空，命令返回Unavailable。

Interaction持动作映射修订、逐来源按下态、死区和触点/UI捕获；依赖Platform API，禁止依赖具体Driver。UI持可见布局和焦点导航。Host组合设备端口、Interaction、UI和有序Runtime输入队列，不在World执行设备I/O。Rendering/Text无新增输入职责。

轴在Platform归一化：摇杆[-1,1]、上/左为负，扳机[0,1]；不在Driver设死区。Interaction默认轴死区0.15（线性重映射）；重复相同值不重发。每窗口最多32触点；触点身份含设备及接触编号，取消不激活UI。基础UI导航复用可见控件顺序，方向前后和确认；多来源释放不能释放另一来源的动作。焦点丢失/挂起/关闭清除按下态、触点和振动，释放经现有有序fence，失败不吞。

项目既有有序`input/actions.json`继续为默认映射权威。新增标准字符串`GamepadSouth`等、`GamepadLeftX/LeftY/RightX/RightY/LeftTrigger/RightTrigger`及`TouchContact`。重绑定为会话内覆盖，不自动写项目文件；采用compare-and-swap修订、先完整校验再释放旧态，不能改变声明动作类型。语义记录绑定映射修订及有序绑定/声明的SHA-256身份；回放不重新读取物理设备或以新映射解释旧记录。旧`native-input-replay/1`诊断入口及原断言保留；新增`semantic-input/1`只记录已准入的非UI语义动作，最多256事件/2048 UTF-8字节，必须完整释放。UI目标依赖可见View，不伪造成可移植记录；出现UI动作或溢出时标记truncated并拒绝回放。回放按观察到的相对Tick调度，经原Runtime队列准入，不宣称跨机器精确Tick/端到端时延资格。

## 实施与验收

1. 端口/Driver、Interaction、Host普通入口依次接入；退掉被替换的键鼠专用描述，保留键鼠分派与原断言。
2. 有界状态机测试：轴边界/死区/重复、连接代际与重连、重绑定拒绝原子性、焦点释放、多触点取消、UI导航、振动截止和终止；真实端口枚举/无设备拒绝与模拟连接输入分开。
3. 普通Player/Studio原51项、同源新增设备/语义回放旅程、ADR0029与分层变异检查。实体手柄/触摸/振动无设备时逐项NOT_RUN，虚拟键盘明确Unsupported，不能由模拟事件升级为设备资格。
4. 更新唯一计划/架构/镜像；性能、输入端到端时延、功耗、硬件型号矩阵仍独立N08/N09/C11，不从8ms轮询周期推导延迟合格。

## 实际迁移位置

| 模块 | 状态归属与入口 | 变化/清退 |
| --- | --- | --- |
| Platform API | `crates/platform/api/src/input/devices.rs`；Device/PadEvent/Touch/Rumble/错误 | 新增内部device-input/1，既有window-input/2键鼠/IME不变 |
| Driver | `crates/platform/drivers/src/input/{mod,xinput,touch}.rs` | 原生XInput、winit触点身份、输出截止时间；私有FFI模块，公共API不允许替换后端/原始槽 |
| Interaction | `actions.rs`、`devices.rs`、`recording.rs` | 有界来源态、轴死区、触点捕获、映射修订/身份、语义记录；原release只会归零的实现替换为多来源恢复及有序fence；Q退出判断改为读取当前映射 |
| UI / Presentation | `crates/ui/src/interaction.rs`、`engine-interaction/src/ui.rs` | 基础顺序导航/确认/指针取消；复用Presentation原reveal/可见View准入，无第二布局或焦点拥有者 |
| Host / Application | `player/src/host/devices.rs`、`window_router.rs`、`window_commands.rs` | Router唯一原生手柄/振动拥有者，按焦点分发；每GameHost组合独立Interaction与触点端口。既有Application生命周期决定暂停/终止 |
| Compiler / Runtime | `studio/compiler/native-device-bindings.ts`、既有`DeviceAction` | 项目动作声明及新设备绑定冷准入；Runtime/World仍只接收语义动作，不添加设备IO、死区或焦点状态 |

普通运行调用：Router采样Platform → 焦点窗口Interaction归一化/去重 → UI可见控件先消费 → Actions按声明提交原有有序Runtime队列。重绑定先校验CAS/声明/容量，再释放旧态并递增修订；多个设备/键鼠共享动作时稳定来源顺序打破绝对值相等的平局。UI导航是基础文档顺序，不承诺空间方向导航或辅助功能完整性。

工作上界：四个原生槽，已连接时8ms采样周期、全部缺席时500ms探测；仅变化值进入Interaction，无World扫描。单窗口16个触摸设备身份、32触点；动作映射最多256×32，记录最多256事件/2048 UTF-8字节。诊断注入只允许≥2^32的设备编号，不能覆盖真实设备身份。SHA-256仅构造/重绑定/声明切换时计算。振动最长5秒，窗口失焦/关闭触发保守全局停止，挂起/析构也主动归零；平台停止错误保留计数与活动状态并在100ms后重试，不能声称已停。周期是调度合同，不是输入延迟或功耗验收。

能力范围：Windows实现XInput设备子集；其他手柄后端返回Unsupported，留待对应平台接入。winit触摸端口存在不等于本机触摸硬件已验证。虚拟键盘命令显式Unsupported，不由IME支持推导。没有新增公开SDK硬件句柄/振动接口；项目使用既有语义动作绑定，重绑定/记录为内部Host控制端口。

项目若将手柄/触摸端口作为必需依赖，应通过既有能力需求声明`platform:gamepad-input`/`platform:touch-input`合同1。普通验收工程显式声明并走Application真实安装档案准入；绑定存在本身不等于设备已连接。

录制补充预算：semantic-input/1 同时限制256事件及2048 UTF-8字节，增量计数，溢出或UI定向动作标记truncated并拒绝回放。Host保留4096请求/8192回包预算；客户端写入前检查字节数，超长拒绝不推进序号或破坏会话。内部命令/回包已同步纯DTO、schema和真实Host解码器；窗口列表省略逐窗口input详情。队列满时同一动作仅保留最新归零或模拟值恢复fence，最终释放清退旧非零恢复。

触摸范围：首个触点使用既有UI指针按下/松开/取消；其余触点映射TouchContact。Move阶段验证身份和坐标，当前不产生手势、拖拽或游戏位移；主触点结束时不把其他已按触点提升为UI指针。虚拟键盘、空间焦点导航和实体设备覆盖不在本次已交付能力中。

本轮发现并修复的回归（不是保留失败基线）：`input-release-regression-before-01.log`用新增原样断言复现最终释放后残留非零恢复值，修复后Interaction全量通过；首次普通输入旅程在Host缺少新回包分支时失败，补齐显式类型/schema/解码分支。新增schema测试移至Workspace避免Host引入Ajv；合同使用现有纯UTF-8函数避免依赖宿主全局。旧4项TS错误、GPU阴影断言和222忽略仍原样保留，不由这些修复覆盖。

## 最终验收

证据：`artifacts/engine-product/N12/input-acceptance-01/acceptance.json`。完整Rust 1703通过/0失败/222原忽略；Interaction 23；ADR0029原28项；分层29包/245负控。原Player/Studio各51项及新增普通双窗口输入旅程通过。原2849 Rust声明/16915断言及65 TS测试文件不改写；4 TS错误和实际GPU7通过/1历史阴影断言失败保留。实体手柄、触摸、振动均NOT_RUN，虚拟键盘Unsupported；性能/设备资格保持独立，下一规划项N12-07未启动。
