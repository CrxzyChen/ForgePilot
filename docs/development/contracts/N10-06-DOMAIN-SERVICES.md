# N10-06 音频、资源、存储责任合同

冻结日期：2026-10-24。输入为 N10-05 已验收源码与普通 Player 二进制；本轮源码快照见 `artifacts/engine-product/N10/services-20261024/before-sources.json`。不改变 SDK、调度、Tick 顺序或既有失败预算。

- audio 拥有声音投影、交付游标、播放/设备控制状态、失败和关闭；窗口只提供启停意图及展示诊断。可靠声音事件不得合并或重复应用；内容版本与设备代际分别校验。失败后不重新激活，关闭请求与实际设备退休分开。
- resources 拥有有界共享读取、取消与完成状态；visual 解释视觉资源，platform 拥有 GPU 分配。CPU 内容版本不能作为设备代际。取消释放排队结果但正在执行的工作直到完成才退休，不能用逻辑取消假报释放。
- storage 拥有自有存档载荷、编码/文件操作、请求回执去重及恢复控制状态；运行会话仅捕获检查点、准入真实结果和安装已验证候选。后台不得持有实时 world/VM。保留同槽顺序、原子写入、坏档拒绝、来源校验及取消后禁止安装。

迁移同时删除原平铺实现和宿主对应状态/算法，直接由真实消费者调用领域端口；不保留兼容转发。已有低层解码、混音、原子存储能力复用。当前进程/线程安排保持，N10-08 再评估。

验证针对上述改变：原音频顺序/失败/关闭、共享读取容量/取消/损坏、保存与候选替换回归；普通 Studio / Player 的声音控制、保存读取、暂停单步恢复、替换失败和关闭。实际设备范围、未试听和性能未测须分别记录。单测通过不代替普通入口验收；不扩展为稳定 60Hz 资格。

## 迁移落点与失败补充

- `audio::Session` 持有交付游标、终结失败与设备所有者；`audio::service/device_session/port/direct` 实现可靠交付与设备生命周期，`platform::wasapi/audio` 实现设备端口。关闭失败保留实际所有者供观察与重试。
- `resources::pool/read` 持有共享有界 CPU 任务及取消完成；`visual::resources` 解释视觉版本，`platform::resources` 单独持有 GPU 资源、预算和上传。删除原混合 `native_resource_service.rs`。
- `storage::capture/candidate/io/files` 持有编码、离线候选、I/O 与存储协议，`platform::files` 负责原子文件端口。`storage::Receipts/recovery` 持有去重、排队、回执准入和恢复状态。`native_player_storage.rs` 仅保留实时会话捕获、安装与取消边界。
- 普通读档复现旧单步回执缺陷（`step-replacement-before.json`）：世界已经恢复，控制接口仍等待旧世界 Tick+1 而超时。修正规则为单调的成功推进计数，加上交付耗尽与替换实际安装；该内部完成标记不暴露为 SDK 或诊断协议，不让存储回执冒充 Tick 完成。

库仍为现有 Player 的职责模块；Cargo 依赖及唯一 runtime 保持。源编译准入的纯函数仍在既有 preparation 模块，共享不可变源目录；全入口组合清退由 N10-07 继续，不将此处边界接口称为已完成全部产品装配。
