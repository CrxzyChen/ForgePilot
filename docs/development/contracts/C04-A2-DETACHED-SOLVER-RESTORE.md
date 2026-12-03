# C04-A2 · 独立求解器准备与恢复中转去重

2026-11-06，B20 实施前冻结。基线为已封存 B19：普通 Player / Studio 完整读档分别 127.062 / 125.900ms，恢复所有者 65.8118 / 64.9414ms。诊断所有者 68.5348ms，其中 solver-untrusted-decode 9.7202ms。后台程序准入约 0.66ms，源选择约 0.01ms；既有同源准入和 metadata 去重不重复记为本轮收益。

## 所有权与依赖

现有存储后台任务已拥有完整、有界、完整性验证后的外部 checkpoint。Physics 的 restore_untrusted 仍执行原格式、容量、图、数值和 canonical roundtrip 校验；该步骤不依赖活动 Runtime 世界、VM、源权限或窗口。只把此独立计算放入现有任务，不增加线程。

Runtime 持有不透明的一次消费准备结果，内部包含独立求解器及 driver 元数据。必须由编译证明 Send，禁止 unsafe Send。Player 只能调用 Runtime 的准备方法，不能访问求解器或句柄。准备结果不建立源权限；实际恢复仍先按原顺序验证 execution revision，再交付求解器结果，保留 source/model、driver digest、bindings、驻留、authority、component pose、navigation、mailbox 与取消检查。

提前计算产生的错误必须保留到原准入位置返回，不能改变复合错误的先后次序。未显式准备的外部恢复调用同一准备实现；读取 API 仍只承诺 envelope 完整性，不暗中赋予外部数据可信权。已准备结果不能序列化、共享变更或跨请求重用；旧会话在完整新候选成功前不变，过期、取消、关闭或失败时整体丢弃。源定义及 QuickJS 不跨线程。

## 清退范围与预算

清退外部路线 restore_untrusted → Runtime checkpoint 编码 → 再次 World::restore 解码这一中转。内存 checkpoint 的借用恢复仍需要解码，保留并共用最终 driver 组装/校验逻辑，不复制整条恢复实现。Physics 内部安全校验的 canonical roundtrip 不删。

直接交付准备世界会保留 Physics 的安全 canonical roundtrip 所记录的 checkpoint_captures=1；旧中转再解码将该观察计数归零。本轮不伪造减计数，也不改变权威检查点或下一 Tick；诊断统计起点差异独立登记，旧断言及其实际结果保留。

沿用每个存储服务已有单个替换任务、有界 checkpoint、body 容量和工作配额；独立求解器只替代同一任务的原始 solver 字节，准备后释放运输字节，不保留双份常驻世界缓存。不得降低画质/配额、加游戏专用分支或宣称单次完整恢复可达到 16.67ms。

## 验证与证据

先定向构建，再执行外部物理恢复、source ownership、分区/导航、损坏/预算及取消/过期相关检查；补足 2D/3D prepared 与未准备的下一 Tick 等价、跨线程 Send、复合错误先后与旧会话未变。既有失败和忽略保留，不以筛选后的通过掩盖历史失败。

普通 Player / Studio 使用同一高画质项目和跨区、折返、存读档、暂停、输入自动回放，分别报告后台准备、所有者、完整读档帧间隔及退出驻留归零；固定镜头实际 GPU 对照。诊断 wall、CPU cycles 和 GPU 范围分开报告，残差不是纯等待。读取期间输入必须由专门受控检查覆盖，不能从保存 I/O 的累计计数或普通回放推断。C04-A2 仍 PARTIAL，稳定 60Hz 未通过保持 NOT_QUALIFIED。
