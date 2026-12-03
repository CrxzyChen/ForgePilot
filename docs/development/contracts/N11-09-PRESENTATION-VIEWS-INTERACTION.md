# N11-09 Presentation / View / Interaction 冻结合同

日期：2026-11-12。对应唯一计划 M06/M07；N08-09 与 C11-A1 资格独立保留。

## 实际基线

施工前真实脏工作区冻结在 `artifacts/engine-product/N11/views-before-01/`，不是 Git HEAD。前次来源绑定的完整 Rust 为 1,631 项、4 个原失败；14,455 条原 Rust 断言、原 ignored 和各架构门禁失败均保留。当前普通 Player/Studio 的 51 项行为检查已通过；设备/DPI 以每次实际记录为准，不能混用 RTX 3060 与 Intel Iris Xe 的成本。

## 状态与边界

| 所有者 | 实际责任和状态 | 调用边界 |
| --- | --- | --- |
| WorldRuntime | 唯一 World、阶段事务、玩法 UI 状态、输入权威复核 | 输出 detached observation / TickReceipt / CommitIdentity；不持 View 或命中几何 |
| Presentation read model | 单一已提交组件/层级/变换读模型，消费一次 delta | 供视觉、UI、音频借用；不是第二个可执行 World |
| Presentation projection | 增量对象绑定、共享不可变绘制片段、派生 UI 行、音频投影及消费者游标 | 只接收自有/只读提交 DTO；不访问 live World/VM |
| Presentation Views | View 身份/代际、视口/DPI、各自布局和本地显示上下文，待呈现与已显示版本 | 两个 View 共享同一提交输出，分别呈现；不得推进或复制 World |
| Interaction | 每个 View 的实际显示命中版本、焦点、捕获、动作路由 | 准备完成不能提前授予命中权限；Runtime 继续按原规则重校验动作 |
| Rendering Server | RenderScene、实例/材质/裁剪/通道/GPU 资源与代际退休 | 接受 Presentation 的绘制读模型；不保存玩法绑定或 UI 输入状态 |
| Platform / Host | 设备/窗口/标准事件及实际呈现完成；宿主调度、可靠交付和会话安装 | Platform 不解释 UI/对象；Host 不重新实现投影转换 |

Scene 的玩法成员属于 World；本步旧 visual::Scene 只含显示转换缓存，明确命名为投影缓存，不再以同名 Scene 混淆。Rendering 的 RenderScene 已在 Server 内，本步不得再建立第二个绘制缓存所有者。布局是 UI 纯算法，字体/CPU 字形是 Text，图集/上传是 Rendering。

## 实施切片

1. 建立实际 `ai-game-presentation` 包，迁入已提交读模型、UI/音频派生投影和布局准备；保留原共享输入、错误、预算、冷恢复观测及全量 oracle。所有消费者改用新实现，删除对应旧源文件，验证普通双端。
2. 迁入视觉增量转换/有序准备/共享输出和 UI 显示上下文；Host 留调度与设备装配。接入真实 View 生命周期和两 View 纵切，保持可靠通道独立、只在实际呈现后安装命中版本。清退剩余旧实现，再验普通双端。
3. 逐项映射原断言/测试/失败，运行完整 Rust、源码依赖及相关架构门禁；记录转换工作量、共享/拷贝和结果年龄。只按真实证据更新原 A1/A2/A3，不能把门禁失败改判为通过。

Presentation 允许 Core、Runtime 的已提交 DTO、Interaction、UI、Text、Rendering 的领域输入/算法端口依赖；禁止 Player/Host、World、Guest、窗口/设备依赖和实际世界推进。新库沿用原 Player 的优化等级，不增加线程、逐 Tick JSON、全场景转换或无条件等待。多 View 属引擎组合能力；若扩展项目/SDK 语义，必须另行显式版本准入，不能借旧字段静默改变语义。

## 施工记录

- 第一切片：`views-moves-slice1-01.json`；断言/测试身份在 `views-audit-slice1-02/`，相关测试 `tests-views-slice1-03/` 保留唯一原失败。构建 `build-ordinary-views-slice1-01/`；普通结果 `ordinary/views-slice1-analysis-01.json`，双端各 51/51。
- 第二切片：`views-moves-slice2-01.json` 记录实际移出/拆分；`views-audit-slice2-02/` 已覆盖全部 14,455 原断言。后续来源绑定测试、双 View GPU 纵切、完整 Rust/架构门禁及第二次普通验证已完成，最终证据如下；原失败未改判。
- 冷 UI 读取端口 `ui::files::ImageFiles` 只提供路径规范化及读能力；Host 通过现有 NativeFiles 注入。原路径逃逸、metadata/长度、hash、重复图片共享和解码错误顺序保留。测试文件能力仅在 cfg(test) 编译，生产依赖不含 Platform Drivers。
- 测试检查通过 dev-only `inspection` 暴露旧 oracle 所需内部值；普通 Player 不开启该特性。旧测试的 private-state 断言原样保留，不能用移出 crate 的理由删减。

## 最终验收

N11-09 已完成 M06/M07 的来源绑定迁移验收。实际 `ai-game-presentation` 独占已提交读模型、增量投影、`ProjectionCache`、不可变输出与视觉最新值通道；`views::View` 独占视口/DPI、UI 上下文、快照租约和已显示 UI 提交记录。普通 Host 已改用这些真实实现，41 个旧文件清退，5 个来源文件按职责拆分后保留宿主部分，没有第二套 World/VM 或 RenderScene。

Interaction 保留每个 UI owner 的已显示命中几何、焦点、捕获和动作路由，准备完成不会授权输入。Host 只在真实呈现回执后安装命中；UI 未变时，其显示提交可早于最新 World Tick，Runtime 仍按原规则复核动作。Rendering Server 独占 RenderScene/GPU；Text 拥有字体/排版/CPU 字形；UI 保持纯布局算法；Platform 提供窗口、标准事件和 Files 能力。Host 保留线程/调度、可靠 Publisher、会话安装与设备装配，公共 Application/GameSession 仍待 N11-11。

原 14,455 条 Rust 断言逐条保留，当前 14,481 条；1,106 个原相关测试与完整 Rust 的 1,631 个原执行身份、状态及 ignored 原因保持。新增双 View GPU 纵切通过：唯一模拟 worker 只推进一次，两个 View 共享同一个 Arc 捕获，分别呈现 640×360 / DPI 1 与 480×270 / DPI 1.5；局部焦点/resize 不改变另一 View，跨 View 与旧显示版本拒绝，退役后字形租约归零。该能力不新增 SDK 多窗口语义。

当前相关测试 1,107 项仅原 Player 运动观测失败；完整 Rust 1,632 项保留原 4 个失败。两个实施切片都完成普通 Player/Studio 各 51/51；最终每端 79.5 秒，原语义输入、跨区、暂停恢复、3 存 1 读与退出回收检查通过，跟踪载荷退休为 0。实际依赖门禁覆盖 28 包、82 个禁止边反例，无 Player 平台旧债；普通 release 的 Presentation/Rendering 未开启 inspection。

相关架构门禁实际结果：guard 3/4；composition 0/4；world 1/3；guest 0/4；compiler 2/3；host 3/4；contracts 1/3；presentation 1/3。原失败保持 FAIL，详细失败消息及源码证明见 `views-acceptance-01/failure-baselines.json`。Presentation 的 TypeScript 门禁与本次 Rust 领域包分别计数；其旧音频准入正则/旧 immutable 预期等失败不因新包而改判。

未增加线程、World 副本、逐 Tick JSON 或无条件等待；转换、预算与失败顺序按原实现迁移，普通提交复用已有校验和共享捕获，UI 回执只在显示版本变化时携带已有提交身份。局部转换单位/cycles/缓存计费和 UI 复用 oracle 均保留，双 View 记录固定头部大小、Arc 共享和捕获年龄；本轮未采样全局 allocator 调用数，固定头部不等于完整堆内存。普通单次成本不能作为速度提升或稳定帧率资格，N08-09/C11-A1 状态不变。下一项为 N11-11 共享应用 GameSession 与薄 Player；N11-10 Storage 已完成，不重复排队。

[机器验收](../../../artifacts/engine-product/N11/views-acceptance-01/acceptance.json)；完整测试映射/失败/成本在同目录；原断言与相关测试映射 `views-audit-final-01/`；来源范围 `views-native-scope-01.json`；双 View 设备回执 `artifacts/engine-product/N11/views-device/65344-1794429153364196800/receipt.json`。初次检查特性缺失、初始化捕获、无声明输入和退休回执顺序的失败尝试全部保留，修正后通过，不并入原失败基线。

## 逐文件迁移与旧实现清退

| 原实现位置 | 实际位置 | 处理 |
| --- | --- | --- |
| `crates/player/src/output/source.rs` | `crates/engine-presentation/src/read_model.rs` | 旧文件删除 |
| `crates/player/src/output/source/cold_tests.rs` | `crates/engine-presentation/src/read_model/cold_tests.rs` | 旧文件删除 |
| `crates/player/src/output/source/grouped_tests.rs` | `crates/player/src/read_model_grouped_tests.rs` | 旧文件删除 |
| `crates/player/src/ui/projection.rs` | `crates/engine-presentation/src/ui/projection.rs`、`crates/player/src/ui_projection_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/ui.rs` | `crates/engine-presentation/src/ui/layout.rs` | 旧文件删除 |
| `crates/player/src/audio/projection.rs` | `crates/engine-presentation/src/audio/projection.rs` | 旧文件删除 |
| `crates/player/src/audio/projection_v2.rs` | `crates/engine-presentation/src/audio/projection_v2.rs` | 旧文件删除 |
| `crates/player/src/ui/mod.rs` | `crates/engine-presentation/src/ui/mod.rs` | 旧文件删除 |
| `crates/player/src/output/mod.rs` | `crates/engine-presentation/src/frame.rs`、`crates/player/src/output/mod.rs` | 拆分并保留 Host 职责 |
| `crates/player/src/render_service_owner.rs` | `crates/engine-presentation/src/snapshot.rs`、`crates/player/src/render_service_owner.rs` | 拆分并保留 Host 职责 |
| `crates/player/src/native_commit_delivery.rs` | `crates/engine-presentation/src/identity.rs`、`crates/player/src/commit_admission.rs` | 旧文件删除 |
| `crates/player/src/visual/borrow_tests.rs` | `crates/engine-presentation/src/projection/borrow_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/capture.rs` | `crates/engine-presentation/src/projection/capture.rs` | 旧文件删除 |
| `crates/player/src/visual/component_admission_tests.rs` | `crates/engine-presentation/src/projection/component_admission_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/conversion.rs` | `crates/engine-presentation/src/projection/conversion.rs` | 旧文件删除 |
| `crates/player/src/visual/detached_history.rs` | `crates/engine-presentation/src/projection/detached_history.rs` | 旧文件删除 |
| `crates/player/src/visual/detached_history_tests.rs` | `crates/player/src/presentation_detached_history_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/environment_tests.rs` | `crates/engine-presentation/src/projection/environment_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/features.rs` | `crates/engine-presentation/src/projection/features.rs` | 旧文件删除 |
| `crates/player/src/visual/mod.rs` | `crates/engine-presentation/src/projection/mod.rs` | 旧文件删除 |
| `crates/player/src/visual/pose.rs` | `crates/engine-presentation/src/projection/pose.rs` | 旧文件删除 |
| `crates/player/src/visual/pose_tests.rs` | `crates/player/src/presentation_pose_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/prepare.rs` | `crates/engine-presentation/src/projection/prepare.rs` | 旧文件删除 |
| `crates/player/src/visual/render_output.rs` | `crates/player/src/render_output.rs` | 旧文件删除 |
| `crates/player/src/visual/scene.rs` | `crates/engine-presentation/src/projection/cache.rs` | 旧文件删除 |
| `crates/player/src/visual/scene_interaction_tests.rs` | `crates/engine-presentation/src/projection/scene_interaction_tests.rs` | 旧文件删除 |
| `crates/player/src/visual/upload_source.rs` | `crates/engine-presentation/src/projection/upload_source.rs` | 旧文件删除 |
| `crates/player/src/native_shared_presentation.rs` | `crates/engine-presentation/src/projection/packet.rs` | 旧文件删除 |
| `crates/player/src/native_animation_projection.rs` | `crates/engine-presentation/src/projection/animation.rs` | 旧文件删除 |
| `crates/player/src/native_sprites_selected.rs` | `crates/engine-presentation/src/projection/sprites.rs` | 旧文件删除 |
| `crates/player/src/native_delivery_budget.rs` | `crates/engine-presentation/src/budget.rs` | 旧文件删除 |
| `crates/player/src/native_visual_delivery.rs` | `crates/engine-presentation/src/delivery.rs`、`crates/player/src/presentation_delivery_tests.rs` | 旧文件删除 |
| `crates/player/src/native_ui_bundle.rs` | `crates/engine-presentation/src/ui/bundle.rs`、`crates/player/src/ui_bundle_tests.rs` | 旧文件删除 |
| `crates/player/src/native_ui_bundle_v3.rs` | `crates/engine-presentation/src/ui/bundle_v3.rs` | 旧文件删除 |
| `crates/player/src/native_ui_window.rs` | `crates/engine-presentation/src/ui/legacy.rs`、`crates/player/src/ui_host.rs` | 旧文件删除 |
| `crates/player/src/native_ui_window_v2.rs` | `crates/engine-presentation/src/ui/styled.rs` | 旧文件删除 |
| `crates/player/src/native_ui_window_dispatch.rs` | `crates/engine-presentation/src/ui/context.rs` | 旧文件删除 |
| `crates/player/src/native_ui_window_v2_tests.rs` | `crates/engine-presentation/src/ui/styled_tests.rs` | 旧文件删除 |
| `crates/player/src/native_ui_bundle_v3_tests.rs` | `crates/engine-presentation/src/ui/bundle_v3_tests.rs` | 旧文件删除 |
| `crates/player/src/native_render3d.rs` | `crates/engine-presentation/src/projection/components3d.rs` | 旧文件删除 |
| `crates/player/src/native_ui_bundle/state.rs` | `crates/engine-presentation/src/ui/bundle/state.rs` | 旧文件删除 |
| `crates/player/src/native_camera2d.rs` | `crates/engine-presentation/src/projection/camera2d.rs` | 旧文件删除 |
| `crates/player/src/native_render3d_preparation_tests.rs` | `crates/engine-presentation/src/projection/components3d_tests.rs` | 旧文件删除 |
| `crates/player/src/worker_cost_profile.rs` | `crates/player/src/worker_cost_profile.rs`、`crates/engine-presentation/src/observation/steps.rs` | 拆分并保留 Host 职责 |
| `crates/player/src/native_player_dispatch.rs` | `crates/player/src/native_player_dispatch.rs`、`crates/engine-presentation/src/frame.rs` | 拆分并保留 Host 职责 |
| `crates/player/src/host/mod.rs` | `crates/player/src/host/mod.rs`、`crates/engine-presentation/src/views/mod.rs` | 拆分并保留 Host 职责 |

## 普通路径成本观察

| 路径 | 样本 | 活跃间隔 p50 / p95 / p99 / max (ms) | 输入接受到应用 max (ms) | 读档决定到首恢复呈现 (ms) |
| --- | --- | --- | --- | --- |
| player | N11-08 冻结 | 21.452 / 31.012 / 45.828 / 419.278 | 28.18 | 136.309 |
| player | N11-09 最终 | 22.534 / 38.716 / 47.799 / 228.745 | 44.144 | 136.013 |
| studio | N11-08 冻结 | 21.787 / 37.269 / 47.82 / 276.667 | 26.97 | 139.903 |
| studio | N11-09 最终 | 21.793 / 40.06 / 47.407 / 200.633 | 37.435 | 150.244 |

前后每端各一次样本；设备/几何是否相同及原始数据见 `views-acceptance-01/cost.json`，不作因果性能结论。双 View 固定头部 160 字节不含堆；捕获年龄 20305 μs 在测试退休末尾采样，不是物理显示延迟。
