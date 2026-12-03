# N11-01：职责、依赖与行为基线冻结

2026-11-11。用户已授权从 N11-01 开始按计划实施 N11；前一轮文档授权限制不再作为代码施工阻碍。尚未验收的任务仍不得标为 DONE。唯一计划为 engine-product-development/1；不创建或恢复历史 Goal。

## 权威与所有权

ADR 0035 和 ENGINE-CODE-ORGANIZATION 的 M01–M21 为目标。当前 owner、实际入口及目标位置按冻结计划逐项保存到 artifacts/engine-product/N11/baseline-20261111/module-owners.json。当前 runtime::GameSession、NativePlayer、visual::Projection/Scene、RenderService/Renderer、DeviceResources 与 storage::CapturedSave 均保留实际名称；不能把目标名写成已经切换。

World/VM/求解器状态由各自所有者持有，runtime 阶段许可约束写入；Player 只消费自有提交。可靠音频/UI/存储结果保序，只有完整兼容视觉结果可合并。设备/文件回调不写世界。实例化与结构变更安全点、输入顺序、固定 dt/RNG、原错误码/准入/容量/失败会话、实际恢复范围全部保留。

M01–M21 的清退必须绑定实际字段与调用；N11-02 不以迁移整个 Renderer 冒充设备分离。已清退的历史实现不得恢复。旧模块的已知跨层导入按精确来源登记为迁移欠账，只允许减少；新包/新增依赖/新跨层边不得通过一揽子例外放行。

## 依赖门禁

现行 ADR 0029 实际 Cargo/TS 检查继续运行。N11 增补目标域规则、精确包登记、模块导入欠账和负向用例；在新包首次引入时显式登记路径/依赖/第三方库，不能仅因位于 servers/platform 目录就放行。

同 crate 的旧通配导入必须显式登记，其存在不代表已获得完整类型级隔离。新平台/Server 不能借通配重导出导入 runtime/world/host。类型解析/条件编译的最终合法性由真实 Cargo 编译验证；文本依赖检查不冒称 Rust 类型系统证明。

## 冻结来源及旧失败

以工作树实际字节保存 native/host 哈希、原测试文件和源码压缩包，不把脏工作树的 Git HEAD 当本次来源。运行前后再次比对，变更则本次数据不能作为同源接受证据。所有尝试使用新目录，失败和忽略不覆盖。

首次现行架构检查：P68-01 为 3/4，C1 因 preview-executor.ts 引用缺失 changesets/process-profile.ts 失败；原报告保存。先核对所属域和现有行为，不能删除断言或将缺失文件列白名单。

已存 release Player 与本次实际源码存在差异，必须重新构建或证明逐文件等价；旧二进制和历史 PASS 不作为当前运行基线。

## 普通路径与成本方法

第一基线复用当前高画质 Frontier 内容、原 12 条语义输入、4 条控制、3 存 1 读、跨区、暂停恢复及真实 owner 退休断言。内容使用隔离副本，不改用户工程。普通 Studio 指 NativePreviewService 启动同一原生 Player，独立端经普通 package/bootstrap/native-host；不把工具专用模拟或软件截图当真实窗口路径。

冻结 1280×720 / high、release、Vulkan、validation off、Mailbox、最大帧延迟请求 1、uncapped 观察；79.5 秒、32768 呈现行及 128MiB 记录上限沿用当前方法，不放宽原 51 项业务断言与 1000µs 辅助时钟限制。仅排除明确宿主暂停；冷启动、恢复、读档和其他长尾保留。语义输入不等于物理输入到光子，GPU elapsed 不等于 GPU active，跟踪 payload 归零不等于总 VRAM 归零。

普通基线先记录当前真实成功/失败，不要求达到稳定 60Hz/240FPS 才允许职责迁移。后续候选必须与冻结画质/负载/预算相同，适用行为回归失败不得通过；性能回退不得用平均 FPS 或有利片段隐藏。文字/音频/物理/导航专项按实际改动选原用例；headless 与原失败会话/求解器检查点另列。

完整首屏/资源恢复、物理输入、人工听音、第二音频设备、192 DPI、最低设备矩阵及 60 分钟/长期内存仍按原资格单列；未执行保持 NOT_RUN/NOT_QUALIFIED。

## 退出条件

### 字段、容量与清退条件

以下是冻结工作树的实际所有者，不是目标类型已存在的声明。完整声明及逐文件哈希保存在 `baseline-20261111/state-and-retirement.json` 和 `source.zip`；M01–M21 的逐项目标路径仍以 ENGINE-CODE-ORGANIZATION 为准。

| 当前字段与调用 | 版本／容量／退休边界 | 后续拆分与旧实现删除条件 |
| --- | --- | --- |
| `host::window_event` 的原生键、指针、DPI、焦点；Interaction 的输入审计与 UI 路由 | 失焦必须释放按键；UI 消费按下事件不能吞掉游戏释放事件；输入队列 `INPUT_LIMIT=256`、`INPUT_BYTES=256KiB` | N11-02 将设备解析交给 Driver；N11-09 保留 Interaction 的焦点、命中与动作策略。删除 host 原生事件解析分支后，以相同事件轨迹验证释放、缩放和关闭。 |
| `NativePlayer::{session,admitted,source,scene_id,visual,ui,audio,persistence_receipts}` | `admitted` 是内容准入结果；`source` 是派生 ReadModel；均不是另一个 World；恢复候选须经输出消费者接纳后安装 | N11-08 将 runtime::GameSession 明确为 WorldRuntime；N11-09 迁移投影；N11-11 由 application 组合。旧 NativePlayer 字段和编排入口随替换删除，不能留下同名转发壳。 |
| `runtime::session::GameSession::{id,input_sequence,execution,declarations,pending_outcomes,committed_outcomes,restore_source}`；`advance_observed` → `execution.step_with_persistence_input_observed` | action frame 先准入；auditSequence 严增；成功提交才推进输入序号、消费 pending outcomes。恢复源只读共享；组件恢复与物理解算器恢复维持原范围 | N11-08 拆 admission/scene/behavior/systems/execution/commit/persistence；外部资源与设备不进入执行权威。删旧阶段重复实现，保留失败会话与原恢复断言。 |
| `CommitIdentity::{version,session,execution_revision,generation,sequence,tick}`；`output::CommittedFrame::{reliable,visual,preparation,render_versions,shared_snapshot,identity,render_base,controller,audio,snapshot}` | `engine-commit-identity/1`；序号连续；普通 Tick 增 tick，Control 不增；Replacement 增 generation 且更换 session。整数上限 `2^53-1`。可靠队列 8 槽，其中 1 槽保留给终止，输入 256 项、存储请求 16 项 | N11-08/09 分开 commit DTO 与消费投影。迁移不能修改身份协议、合并可靠结果或以丢帧掩盖资源压力；旧 producer/consumer 同步切换后删除。 |
| `native_visual_delivery::State::{cursor,latest,dirty,held,closed,published,consumed,coalesced,presentation_paused,presentation_epoch}` | 单一 latest 完整视觉结果可合并；连续可靠游标不因此放宽。close 先隔离显示，producer join 后 retire 才释放基底。单输出 8MiB、队列 32MiB、年龄 5s，另保留终止字节预算 | N11-09 归 Presentation；用 close/late frame/owner panic/Arc 释放原断言证明旧通道可删除。不能把 close 等同所有消费者已释放。 |
| `visual::Projection::{identity,tick,failed,scene,animation,controller,captured_pose,display_serial,display_local_tick,display_seed,display_job,render_revision,capture,timed_environment,scene_id}` | session/revision/tick 绑定；显示任务有独立 serial 和本地 tick；旧版本不得覆盖新结果；增量 capture 与派生 membership 保留 | N11-09 分为 Presentation 的场景、动画、UI、音频适配；纯通用算法再进入相应 Server。删除旧投影字段必须同时切换普通提交链，不能重建全量 JSON 替代增量工作。 |
| `resources::pool::{Pool,Task}`；资源读取票据、取消与内容版本 | 2 workers、8 queued tasks；任务析构先释放 closure/结果 sender，再设置 finished 和唤醒；队列锁不跨 I/O、解码、回调。取消槽及时清理 | N11-04 归 Resources，保留内容版本与请求版本。N11-02 只移动实际文件 I/O；CPU 缓存不能随设备 generation 一起清空。删除原 pool/read owner 与重复预算。 |
| `storage::io::SaveService::{sender,receiver,thread,busy}`；`Work::run`；平台 `files::{lease,replace,read,remove}` | work/result 各 1 槽；busy 拒绝重复提交；close 撤 sender 并 join；存档现行文件上限 4MiB。OS 锁覆盖发布、依赖读取、回收；partial-write/sync/rename/cleanup/reclaim 原故障注入保留 | N11-02 提取文件 Driver 的通用操作和错误；N11-10 将槽位、信封、捕获点和恢复策略归 Storage/application。先迁移测量与故障注入端口，才能删除平台对 native_save_profile/storage tests 的反向调用。 |
| `platform::graphics::Graphics::{instance,window,surface,device,queue,config,health,wake,device_generation}`；`Renderer::{scene,scene_pipeline,...}`；`DeviceResources` 的 CPU/GPU 混合缓存 | 健康状态和 GPU 对象属于设备代；surface 支持时 Mailbox、否则 FIFO；普通窗口 latency=1，offscreen 默认 2；已有 wgpu-hal FIFO fence 修补保留。`release_presentation_resources` 先 retire 管线与 scene | N11-02 只提取设备能力、提交/完成、surface 和窗口。HDR/CUBE_ARRAY/采样等需求、pass profile 策略由 Rendering 提供，设备层不得反向调用。N11-04/05 分离 CPU 资源与 GPU 实例，删旧 graphics/files/window/wake 及替换后的 renderer/resources 实现。 |

实际主链为 `NativePreviewService / Player bootstrap → host + SimulationRunner → NativePlayer → runtime::session::GameSession → NativeExecution → CommittedFrame → reliable deliveries / visual channel → RenderService / audio / UI / storage`。当前线程与唤醒策略随基线冻结；这些逻辑职责的提取不自动新增线程、RPC 或序列化。每步清退需记录旧路径不存在、旧字段/调用不再编译、普通入口实际使用新 owner 三类证据。

A1：当前实际依赖检查及新增禁止边负向验证可运行，旧欠账逐项归属且不可增长，新包无自动放行。
A2：当前来源/工具/二进制/内容/画质/原断言及实际普通双端行为/成本有绑定，已有失败和未测资格完整保留。
A3：输入 → Interaction → runtime::GameSession → Systems → Commit → 投影/渲染/音频/存储的真实调用和字段所有者已冻结，各模块的版本/容量/退休及后续删除条件明确。

只有取得对应证据才能登记 PASS。本合同自身不完成 N11-01，也不授权通过无关产品分支规避基线问题。
