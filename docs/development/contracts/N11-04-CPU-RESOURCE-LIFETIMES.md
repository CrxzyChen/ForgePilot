# N11-04：CPU 内容与 GPU 代际分离

状态：DONE（职责迁移限定验收，既存失败保留）。施工前源、程序与失败见 `artifacts/engine-product/N11/resources-before-01/`；最近普通双端基线为 N11-03。保持原错误码、测试断言、预算、缓存键和失败资格，不新增工作线程或逐帧复制。

| 实际 owner | 本步内容 | 失效与退休 |
| --- | --- | --- |
| `servers/resources` | 原有共享 Pool、ReadLane、解析源/解码内容缓存的真实状态与算法；类型化消费者提供解析、计费和作业上下文 | 内容字节/版本、容量、使用租约、取消与实际作业完成；不认识 GPU/world/Player 或具体领域解析器 |
| Player `content`（Rendering 的内容适配，N11-05 随 Rendering 迁库） | 动画资源解释、GLB/纹理/探针等既有领域适配与不可变内容；具体 JobContext/文件端口注入 | 内容所属会话/资源版本和显式 release；与 device generation 分开 |
| Player `render_resources`（N11-05 的 Rendering 起点） | RenderResources 借用/组合 CPU Content 与 GPU DeviceResources；选择/上传/预算编排继续由 Rendering 决定 | GPU 绑定、未发布上传及派生输出按实际设备代际退休；不拥有 CPU 内容缓存字段 |
| Platform | 设备、实际文件打开和完成 | 不解释内容版本、模型或动画 |

通用缓存提取不强迫 Resources 依赖 Animation/Rendering。原 `AnimationResource` 仍包含网格/调色板/视图适配，领域代码按真实职责移至 `content`，不伪装成纯 Animation 算法库。N11-04 迁出的是缓存状态、容量、读取与租约生命周期；N11-05 再将 Rendering 的完整实现迁库。

设备恢复保留同一个 CPU 内容 owner；取消依赖旧 GPU 上传/模板的请求，并继续计费取消但尚未完成的读取槽。已验证的动画内容/模型、内容上下文和适用探针可继续复用；旧代 GPU 结果不得安装。静态上传完成后原本未保留的 CPU 数据不凭空变成永久缓存。显式内容替换、最终 release 仍释放 CPU 租约，不能把取消请求当成实际回收。

冻结不变项：Pool 的 2 个 worker / 8 个队列槽；原帧内使用、容量压力和 hash 校验；CPU 作业的诊断/纹理上下文与完成回调；ReadLane 的非阻塞消费、晚到/取消/失败语义。Server 通过静态类型参数接收消费策略，普通命中不新增序列化、世界扫描或锁。

实施与验收：原受影响测试逐身份对照；明确执行原设备/内容缓存用例并保留已有 ignored 失败，补充 CPU owner 跨 GPU 重建、内容变化/释放/预算和取消在途验证；同一最终绑定构建执行普通 Player/Studio 各原 51 项检查。更新实际 Cargo、源码归属/依赖守卫和旧路径清退；完整门禁原失败、设备矩阵和性能资格独立记录。

## 已落地的调用和状态边界

`RenderResources { content: CpuContent, gpu: DeviceResources }` 是同一个 Rendering 所有者内的直接组合，不增加线程、消息总线、逐帧拷贝或 Deref 转发。调用者明确借用 `content` 或 `gpu`；需要两边协同的读取/上传/预算流程由 RenderResources 编排。原 `platform/resources.rs` 和子目录退出编译与文件树。

| 状态 / 实现 | key / capacity | 失效、错误及退休 |
| --- | --- | --- |
| Resources `Pool` / `ReadLane<T, Context>` | 原 2 worker / 8 排队槽；默认 lane 1 槽、mesh batch 2 槽；请求 key / sequence | 取消只撤销发布；实际完成后才归还槽位。保留 panic、断连、step budget/limit 和完成回调 |
| Resources `SourceCache<T: Parse>` | 精确源字节；16 项、16 MiB | 原 begin/end frame 使用规则、容量逐出和最后 Arc 租约释放；解析失败不入缓存 |
| Resources `ModelCache<T: Decode>` | 精确字节 + 验证后的 SHA-256；64 项、64 MiB 编码源、128 MiB 实际解码容量 | 原 hash 拒绝、堆容量计费、逐出和显式 clear；具体解析/计费由静态类型适配器提供 |
| `CpuContent` 的 selected 资源 | 原 root / path / expected hash；16 source / 64 model 与原字节限额 | 已验证不可变版本及 cold preparation 保留原规则；内容会话版本 `animation_content_version` 独立于设备 generation |
| `CpuContent` 的 mesh/texture lanes、UI 弱源、探针准备 | 原请求/内容键和预算 | 与 GPU 绑定分开；最终 release、内容失效或所有者关闭退休。探针 GPU 输出仍在原 pipeline owner |
| GPU `DeviceResources` | 原 mesh/texture/animation 绑定键、residency、upload quota、GPU 字节预算 | 当前设备有效；pending uploads、GPU 模板引用和派生输出在设备退休时删除 |

`content/job_context.rs` 注入原 decode/texture 线程上下文及 ResourceRead timing：只在新作业提交时捕获，worker 内进入，保持原析构顺序。通用 Server 不反向导入 Player。`content/cache_adapters.rs` 注入原 AnimationResource / GLB 解析和实际堆容量计算，未把领域解析复制进 Resources。

恢复次序固定为：取消依赖旧 GPU 的静态读取/上传请求 → 移出整个 CpuContent → release/drop 旧 Renderer → 创建新设备/GPU 状态 → 安装原 CpuContent → 重设 wake → 下一帧重建 GPU 输出。selected CPU preparation 不因设备失效而取消；普通窗口的异步读取槽随 CpuContent 转交，直到旧 worker 真正完成。新离屏消费者维持原同步读取策略；若旧消费者曾临时注入异步 lane，取消后释放其接收端，实际任务仍由唯一 Pool 计费至完成，不能把 lane 的消失计为 worker 完成。静态 GPU 上传已经消费且原本不保留的 CPU payload 仍按原策略重新读取，不承诺所有资源零重读。

实际文件打开使用已有 `NativeFiles::open_read`，涵盖动画快照、静态模型、纹理和已迁移的 texture delivery；路径/内容校验及原错误文本留在消费者。这里没有增加一个第二套 filesystem 实现。

## 后续交接

N11-05 将 `player/content`、`player/render_resources` 与 Renderer / ScenePipeline 的 Rendering 领域实现一起迁入真正的 Rendering Server；本步不创建空 Rendering crate。`AnimationResource` 仍含网格和显示适配，所以不会为了目录整齐让 Resources 或模拟 Animation Server 反向依赖 Rendering。Text、Audio、Storage 的领域解析与缓存按各自任务迁移；现有它们对通用读取池的消费者已改用唯一 Resources 实现。

## 最终验收与基线

N11-04 已完成本步验收：真实 Resources crate 接管原共享读取池、ReadLane 和通用 CPU 源/模型缓存；Rendering 的 CpuContent 与 GPU DeviceResources 分离，普通消费者已切换，旧实现路径已删除。具体解析、纹理诊断上下文及 CPU 堆容量计算仍由领域适配注入，未增加线程、逐帧序列化或世界副本。

最终受影响测试 862 通过、1 个原失败、217 原/新增 ignored；原 1,078 个测试身份及其结果逐项保持，新增两个回归。原 14,370 条断言保留。8 个实际设备/缓存用例中 6 通过，两个原有 GPU 动画失败在冻结二进制和最终二进制同样复现；13 组跨构建设备/动画 PNG 逐字节一致。CPU 源/模型 Arc 跨 GPU 重建复用、内容变化/错误 hash/容量/释放与取消在途均有证据。中途离屏读取模式回归已修正，原四代重建、晚到拒绝和像素断言全部通过，失败尝试未删除。

最终绑定构建的普通 Player / Studio 各运行 79.5 秒，原 51 条条件各自全部通过，跟踪载荷 583,648,264 B → 0。完整 Rust 仍为冻结的四个失败；源守卫 3/4、组合门禁 0/4 保留原 process-profile 缺失、streaming 观察差异和 Rust 前置失败。稳定 60Hz/240FPS、完整设备矩阵和 C11-A1 交付不在本步完成范围内。下一项为 N11-05，尚未开始。

机器验收：`artifacts/engine-product/N11/resources-acceptance-01/acceptance.json`。详细源身份、原测试映射、设备配对、普通成本和门禁路径见同目录 `inputs.json` / `preconditions.json`；失败与回归修正记录保留在 `resources-correction-01.json`。

逐文件/拆分目标清单：`artifacts/engine-product/N11/resources-final-paths-01.json`；23 个原文件迁移映射，97 个原 Rust 文件有迁移相关变更，Player 以外原 Rust 源未改。Cargo.lock 只新增本地 ai-game-resources 并调整 Player 对它的引用，所有现有外部版本/依赖保持。

### 同负载普通成本观察

| 普通入口 | 活跃间隔 P95 前→后 ms | P99 前→后 ms | max 前→后 ms | 12 条输入接受→应用 max 前→后 ms | 读档决策→首次恢复呈现 前→后 ms |
| --- | --- | --- | --- | --- | --- |
| player | 5.392→5.330 | 6.463→6.610 | 24.294→32.850 | 32.464→33.841 | 117.725→102.263 |
| studio | 5.749→5.460 | 6.829→6.772 | 20.602→25.967 | 31.273→33.453 | 126.520→139.595 |

前值为 N11-03 普通双端，后值为本步同负载/画质/预算/构建参数各一次运行；部分值改善，部分长尾变差，不据此宣称因果加速或稳定帧率。输入为语义回放接受→应用，读档首次呈现不等于全部资源完整；未增加线程、预算、帧排队或调电源。N08-09 性能资格继续独立。
