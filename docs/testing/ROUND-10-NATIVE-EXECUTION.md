# P59-02 常驻编译产物与系统执行

## 当前 Release 生命周期复核（2026-09-28）

`artifacts/r10-native-lifecycle-v7/run-CnJDBI/result.json` 三轮各100次通过，
独立复核1034个输入哈希、300次关闭与原始内存统计通过。增长分别为
12.52734375、11.2421875、10.47265625MiB，合计采样峰值最大135.875MiB。
同修订Release工作量18进程检查通过；两组1002个共同输入和二进制一致。
详情及边界见[P59-02证据对应表](P59-02-ACCEPTANCE-MAP.md)。
本次保持原v7规模、自然回收策略和全部预算，不计CPU或完整P59-02资格。

## 元数据内部存储与校验常量复用

2026-09-27：回执缓冲正式内存门禁失败后，依据现有分配栈检查元数据复制。
冻结 `R10-NATIVE-METADATA-STORAGE-v1.json`，将内部local/effective/外层三对象
改为一个标量记录，观察时重建原local/effective/version结构及独立矩阵。
外部协议和SDK不变；字段、Unicode长度、原型、有效状态/层级/环检查仍保留，
输入getter仍只读一次。复用固定字段名列表，并以直接原型比较消除每次校验
创建的原型数组，不缓存或跳过任何输入值验证。

第一次仅改平面存储的采样没有显示总分配改善，保留在
`artifacts/r10-native-metadata-storage-v1/allocations/result.json`；随后校验
常量复用的采样位于同目录族 `validation-reuse/result.json`。
比较见 `artifacts/r10-native-metadata-storage-v1/comparison.json`：同512/256、
5次预热和30次完整生命周期，worker采样分配312,344,120→291,261,192字节，
父线程148,034,240→147,815,608字节；top列表中metadata分配
30,862,728→10,790,392字节。三份报告均通过源码哈希复核，但仅各一次统计
采样，不证明稳定CPU或静止内存改善，也不能代替正式门禁。

最终定向正确性通过：元数据隔离/拒绝/单次getter读取
`artifacts/r10-native-metadata-copy-v1/run-tBJJUT/result.json`；初始与增量
投影等价 `artifacts/r10-native-object-init-v1/run-rE2rfN/result.json`；
对象世界 `artifacts/r10-native-object-world-v2/run-NgXgDr`；渲染桥
`artifacts/r10-native-render-bridge-v1/run-RcR1kG`；基础投影检查、lint及定向
TypeScript检查亦通过。测试对公共元数据形状、负零及独立读写的预期不变。

下一步短诊断 `artifacts/r10-native-metadata-storage-v1/heap/heap.mjs`
已启动：30循环、每轮静止5秒、前后各静止60秒、无强制GC，分别采集父线程和
worker堆统计；已结束，哈希复核通过，见heap/summary.json。私有内存
92.4140625→113.87109375MiB，增长21.45703125MiB；父线程/worker堆容量
分别增加5.08984375/9.9375MiB，已用堆分别仅增0.067276/0.950241MiB。
这支持继续检查堆容量扩张，不能据此宣称无泄漏或达标。该诊断不等于v5
正式三组100轮门禁，P59-02保持
未验收；最近正式结果仍是run-YblmG8增长26.05859375MiB的FAIL。


## 回执缓冲后的正确性证据复核

2026-09-27，当前debug二进制的组合系统、1/8Tick、恢复及跨进程一致检查
通过：`artifacts/r10-native-composed-v1/run-C7pP7C/result.json`。v3工作量
检查通过：`artifacts/r10-native-access-work-v3/run-71Zt7Z/result.json`，
512对象/256活跃、12进程、观察开关与批次一致，模块编译保持1次，普通
单Tick请求287字节。两份报告的性能资格仍为NOT_RUN。

Studio控制检查原先只打印终端结果，本次增加独立result.json及列明源码/
二进制运行前后哈希校验；原生模板报告由覆盖公共result.json改为按运行目录
保存。修订后的定向检查分别通过：
`artifacts/r10-native-studio-control-3vFyed/result.json`、
`artifacts/r10-native-template-v1/run-gNNvNY/result.json`。后者涵盖普通开发
构建及Player输入，不是发布安装或干净环境交付资格。两脚本lint和定向
TypeScript检查通过。生命周期run-YblmG8已结束且FAIL，详见下节；未改其锁定源码或预算。


## 回执小块写入归因与 64KiB 缓冲

新增分操作分配诊断 `artifacts/r10-native-reply-allocation-v1/` 使用当前
512/256完整生命周期，5次预热、30次采样，保留关闭包装器；仅artifact副本
增加栈标签和Buffer.concat计数。源及二进制哈希复核通过，旧Release二进制
另存baseline-native-runtime.exe。观察到210条回执、42,985,920字节被拆成
23,568个stdout分片。native-runtime直接对stdout流式序列化JSON，使大量
小片段分别进入父线程/worker消息通道；这解释了一条实际分配放大链路，
不代表全部私有内存增长都已归因。

冻结 `R10-NATIVE-REPLY-BUFFER-v1.json` 后，进程连接改用一个64KiB BufWriter，
跨回执复用，每条JSON及换行写完立即flush；不额外构建完整响应字节数组。
字节、响应顺序、请求/输出上限和错误语义不变。三项Rust检查通过，覆盖
逐字节一致、UTF-8/转义、逐回执flush、有界底层写次数、写入/flush失败；
见 `artifacts/r10-native-reply-buffer-v1/writer-tests.txt` 与writer-verification.json。
客户端排队/超时/退出回归、真实host完整RPC/恢复/关闭和回执转发回归通过：
`artifacts/r10-native-session-host-v1/run-1B9t7b`、
`artifacts/r10-native-reply-frame-v1/run-zHc0Ij`。定向类型及lint通过。

同一插桩程序、同规模与操作序列的候选诊断位于
`artifacts/r10-native-reply-buffer-v1/allocations/`，比较见comparison.json。
四类回执的帧数和字节数分别精确不变，总分片23,568→690（约减少97.1%）。
父线程采样分配估计186,005,920→148,034,240字节，worker
355,431,648→312,344,120字节；这些是包含已回收对象的统计估计，且只有
一次插桩对照，不能当作稳态内存、CPU或正式性能资格。

基于上述新机制证据，重新启动未放宽的v5正式门禁：
`artifacts/r10-native-lifecycle-v5/run-YblmG8`。正式结果FAIL，源码及二进制
哈希复核通过。首组100循环完成状态/恢复/关闭断言，静止窗口中位数
90.86328125→116.921875MiB，增长26.05859375MiB，超过16MiB预算；
后两组NOT_RUN。消息分片下降没有证明正式内存改善，不原样重复运行。

保持512/256、100循环、三组、首尾60秒窗口和16MiB增长预算，未使用强制GC。
runner的哈希清单补入native-runtime入口及本次冻结预期。此前run-TLLXgh等
FAIL继续有效；P59-02未勾选，不能用分片减少代替生命周期通过。

## 稳定定义的默认启动帧复用

原生会话现在复用由定义加载器生成的默认启动帧。编码器产出不可变字符串
与UTF-8字节数，以弱身份集合拒绝伪造包或getter；它不替代原生协议及SDK
权限验证。客户端沿用请求数、累计字节预算、错误和关闭逻辑。默认无覆盖
启动走预编码帧，显式seed/observeTiming仍走原序列化路径。

帧作为定义值的一部分计入已有4项/8MiB缓存，跟随内容及规范目标校验失效；
不另建无界帧表。公共prepareNativeProjectDefinition仍返回独立可变源定义，
不暴露该内部帧。包按值不可修改，也不能用相同字段的普通对象绕过字节计数。

冻结预期 `R10-NATIVE-PREPARED-OPEN-v1.json`；定向检查
`node scripts/check-r10-native-prepared-open.ts` 通过，证据
`artifacts/r10-native-prepared-open-v1/run-G8q5VJ/result.json`。
512对象夹具的默认帧179,941字节；20次定义复用无新编码，实际默认会话启动
不再序列化open，两个显式选项覆盖恰好编码两次。默认/种子/计时会话均推进、
保存和恢复一致，内容修订生成新帧，旧帧保持不变；定义缓存收费1,912,176字节，
仍在既定预算内。此工作量证据不代表生命周期内存通过。

普通客户端队列/拒绝/超时/退出/关闭回归通过；定义缓存
`artifacts/r10-native-definition-cache-v1/run-KV4uHZ/result.json`、有界指纹
`artifacts/r10-native-dependency-fingerprint-v1/run-dDuTYF/result.json`、检查点
`artifacts/r10-native-checkpoint-forward-v1/run-9hhZoX/result.json` 和独立host/worker
bundle `artifacts/r10-native-host-bundle-v1/run-oMYNae/result.json` 回归通过。
定向类型与lint通过。正式门禁的源码哈希列表已包含新编码器和对应冻结预期。
对应正式v5检查已结束，目录 `artifacts/r10-native-lifecycle-v5/run-TLLXgh`，
结果FAIL：100次状态/恢复/关闭断言通过，私有内存93.3828125→115.94921875MiB，
增长22.56640625MiB，超过16MiB预算。源及二进制哈希一致，首轮失败，
另两轮NOT_RUN；进程退出码1。简表见同目录summary.json。
启动帧工作量降低未带来正式内存门限通过，不能把两次单轮差额声称为稳定收益。
R10完成分子不变；后续仍需处理增长，不通过修改堆参数、预算或夹具来收口。

## 关闭后的可达堆诊断

`artifacts/r10-native-retained-heap-v1/result.json` 与 `heap-comparison.json`：
独立诊断完成，NOT_RUN。使用当前512/256负载、10秒预热、100完整循环并保留
100个关闭宿主；关闭后获取父/worker堆快照。快照可能触发GC，且循环不采用
正式检查的5秒间隔，因此不能将本次内存或耗时作为16MiB门限证据。

快照节点自身大小（不是支配节点retained size，也不是进程私有内存）父进程
增加约0.134MiB，worker增加约0.075MiB，合计约0.209MiB。父进程宿主实例
由1增至100，符合明确保留关闭wrapper的输入。关闭后两端均没有
NativeProjectSession、NativeRuntimeClient、NativeWorldProjection或
NativeObjectProjection实例；worker Promise/Map/Set/Array数量不变，编译和
定义缓存仍各1项、编译次数1。输入哈希复核一致。

这不支持“正式23.49MiB增长主要由遗留会话对象形成”的假设，不证明不存在
其他泄漏，也不覆盖分配器碎片、GC布局或采样节奏影响。正式失败继续有效。
后续诊断 `artifacts/r10-native-young-generation-v2/result.json` 已完成，
汇总见同目录summary.json，所有输入哈希复核一致。两组均512/256、16完整
循环、每次5秒稳定、端点等待60秒，无快照/强制GC；这是点采样诊断，
不是100循环/60秒窗口/三轮正式资格。

8MiB年轻代：91.82421875→113.88671875MiB，增长22.0625MiB；
16MiB年轻代：92.484375→114.203125MiB，增长21.71875MiB。
worker堆容量分别增11.17578125/10.4375MiB，两组new_space容量均增7MiB、
old_space容量均增3MiB。两组状态/恢复/关闭均通过，缓存仍有界。
这一次对比没有消除增长，不支持把扩大年轻代作为当前问题的修复。
生产仍为8MiB，不据单次差额声称内存改善，也未启动相同配置的重复正式门禁。

## 依赖指纹校验的有界读缓冲

缓存复用和冷加载后的复核现在使用一个64KiB复用缓冲计算依赖哈希，避免
每次校验为整个文件分配新Buffer。仍读取全部字节、校验规范路径，并在缓存
复用时检查两遍；不依赖mtime/大小猜测内容未变。初次解析继续拥有完整源字节。
读取超过限制或I/O失败时拒绝，文件描述符在finally中关闭。
缓冲由加载器持有且不暴露给定义/调用者，work记录其容量及实际读取计数。

冻结预期 `R10-NATIVE-DEPENDENCY-FINGERPRINT-v1.json`。512对象/256活跃夹具
100次定义复用，实际哈希30,763,200字节；整文件读取调用0，最大读缓冲65,536
字节，异常后打开描述符0。证据
`artifacts/r10-native-dependency-fingerprint-v1/run-iz1LcQ/result.json`。
缓存内容/同长度同mtime/目标路径变更、恢复及隔离回归
`artifacts/r10-native-definition-cache-v1/run-J89I2U/result.json`、检查点转发回归
`artifacts/r10-native-checkpoint-forward-v1/run-LCrmyg/result.json` 通过；类型和lint通过。

CPU诊断为六个新进程ABBAAB对比，同一512/256定义，逐次确认命中同一定义；
各1秒预热、5秒采样。baseline仅将指纹调用改回整文件读取，其他实现相同。
每次命中CPU中位915.87→805.15微秒，比例0.8791，两组跨度2.69%/1.58%，
落在预定10%噪声与10%回归上限内。冻结诊断计划、实际副本、原始样本和汇总
位于 `artifacts/r10-native-dependency-fingerprint-v1/cpu-comparison/`。
这不是60秒性能资格、Tick计时或生命周期内存通过。

原v5正式生命周期检查已结束，目录
`artifacts/r10-native-lifecycle-v5/run-bYMJUe`，结果FAIL。保持原512/256规模、
100循环和16MiB增长预算；基线92.57421875MiB，最终116.06640625MiB，
增长23.4921875MiB。100次状态/恢复/关闭断言通过，源文件及二进制哈希
复核一致；首轮失败，另两轮NOT_RUN。简表见同目录summary.json。

已确认原会话进程退出码1，没有重复启动该检查。此缓冲优化的CPU诊断收益
没有带来正式内存门限通过；不能用与上一轮单次结果的差额声称稳态内存收益。
原始settled样本显示第1次109.44MiB、第11次116.21MiB，之后至第100次
在约115–119MiB附近波动，最终静止窗口约115.45–116.07MiB。
下一步需区分早期堆容量增长、碎片及存活数据，不因曲线趋稳而宣布无泄漏，
也不在没有新机制证据时重复运行同一完整检查。

## 编译器驻留隔离实验：不支持作为增长门限修复

`artifacts/r10-native-compiler-residency-v1/summary.json`：诊断完成，资格NOT_RUN。
两组均为当前512/256完整生命周期，10秒预热、30循环/每次5秒稳定、首尾
60秒等待后的点采样，无强制GC。预编译组仅在artifact副本中用当前TypeScript
真实编译产物替代编译器加载，逐次核对源与产物哈希；不是生产编译能力实现。
两组状态/恢复/关闭断言通过，所有源文件哈希复核一致。普通组明确加载了
TypeScript，预编译组明确未加载，产物不变。

普通组私有内存93.51171875→113.171875MiB，增长19.66015625MiB；
预编译组65.8671875→91.62890625MiB，增长25.76171875MiB。
worker堆容量分别36.609375→47.8359375MiB与11.8046875→23.1328125MiB，
两者容量增量仍都约11.3MiB。隔离掉编译器降低了绝对驻留，未消除增长。
单次诊断不用于推断谁更快或稳定增长差额；它足以说明不能把这种分离直接
宣称为16MiB门限的修复。生产代码未改，未为该假设引入编译子进程或取消风险。
正式run-8PpoCb失败继续有效；后续应针对实际堆容量扩张及分配压力继续验证。

## 检查点转发后的正式生命周期结果

`artifacts/r10-native-lifecycle-v5/run-8PpoCb/result.json`：FAIL。
当前批次记录复用与检查点转发组合，Release 512对象/256活跃、100次完整循环，
首尾60秒窗口，无强制GC，空闲编译worker计入：93.5390625→119.33203125MiB，
增长25.79296875MiB，超过16MiB预算。所有循环状态恢复/身份/关闭回收断言
通过，源文件及二进制哈希一致。首轮失败后另两轮NOT_RUN；qualification仍
NOT_RUN，不新增验收完成项。简表为同目录summary.json。

分配采样中的减少没有转化为本次正式稳态增长通过，不能用CPU增幅合格或
分配热点下降覆盖这个失败。不能从两次正式单轮差额推断优化收益或回退。
下一条待验证假设是冷编译工具和运行worker共用生命周期：当前
native-module-compiler.ts静态导入TypeScript；应先用隔离实验评估其影响，
若分离则还需覆盖批量编译、输出一致、缓存失效、冷启动与关闭响应，不能
通过移除编译能力或绕过验证满足内存门限。

## 检查点无中间对象图转发

360循环长对照已完成，结果为
`artifacts/r10-native-checkpoint-forward-v1/comparison-long-v2/summary.json`。
ABBAAB六新进程每次10预热/360完整循环；全部状态断言与源哈希复核通过。
编排CPU中位数19531→20782ms（+6.405%），两组相对极差5.197%/1.136%，
均小于10%；操作中位时延144.0366→144.0446ms。达到本候选预设CPU增幅
上限条件，保留实现；不能据此宣称CPU收益、4ms Tick资格或16MiB内存门限通过。
短对照失败环境记录保留，未挑选删除样本。

修改后同样30完整循环的分配采样位于同目录的allocations/，源码哈希复核一致。
worker #receive最大单栈自身分配估计81,121,624→51,590,344字节，减少约29.5MB，
与省去三次/循环检查点解析图一致；采样估计不是精确分配总量。主线程仍
构建完整检查点并保持普通返回值语义。接下来按原v5规模和预算重测生命周期。

分配采样确认worker检查点在完整解析后仅转发原始帧，主线程再次解析。
候选 `native-reply-scan.ts` 完整校验JSON词法/容器语法和成功回执外层字段，
只保留深度栈；转义/重复键遵循JSON.parse，超过256层回退原解析器。
NativeRuntimeClient.requestFrame仅供内部转发，错误回执仍由原解析路径
产生同样错误；字节、队列、超时和关闭机制不变。普通request/checkpoint
继续返回对象，worker checkpointForHost返回只读字符串，主线程拥有最终对象。

隔离原型 `artifacts/r10-native-checkpoint-scan-v1/result.json` 的21007个
语法/回执对照通过，196083字节真实检查点六新进程微基准CPU比0.90625，
候选CPU波动7.72%。此微基准不是完整链路或内存资格。
冻结 `R10-NATIVE-CHECKPOINT-FORWARD-v1.json`；生产候选定向证据
`artifacts/r10-native-checkpoint-forward-v1/run-KKCS1r/result.json` 覆盖同一
语法语料、UTF8分片/-0、混合排队、原生错误、畸形回执释放，以及禁止JSON.parse
完整检查点图的真实worker、512/256状态/恢复/隔离。lint与类型通过。
普通回执/错误清理 `r10-native-reply-frame-v1/run-wAV8Yg`、恢复所有权
`r10-native-restore-ownership-v2/run-YffzfN`、推进与关闭竞态
`r10-native-advance-ownership-v1/run-kQNCfp`、隔离打包
`r10-native-host-bundle-v1/run-ZhwYMO`通过。

完整链路ABBAAB各10预热/50循环结果位于
`artifacts/r10-native-checkpoint-forward-v1/comparison/summary.json`：
CPU中位数2860→3296ms（+15.24%），两组CPU相对极差20.77%/21.33%，
超过10%噪声限，不据此宣称CPU达标；操作中位数144.2287→144.9780ms。
所有状态断言及源哈希复核通过。短对照结束时性能采纳未确定，后续长对照结果见本节开头。
同负载每进程360循环的冻结对照位于comparison-long-v2；原定规则为有效
CPU中位数增幅若超过10%则撤回候选，门限未放宽。
正式生命周期run-lt4YAK失败仍保留，本候选尚未重跑内存门禁。

## 批次私有增量记录复用

当前分配采样 `artifacts/r10-native-restore-ownership-v2/allocations/` 定位到
world projection的批次暂存记录反复创建。冻结
`R10-NATIVE-OVERLAY-RECORDS-v1.json` 后，第一次写入仍新建私有记录；同批
后续Tick更新该私有记录，不修改已提交记录。每次值仍完整校验并准确计费，
仅组件真实增删时调整成员计数；所有计数与状态仍在整批成功后发布。

512/256夹具的8Tick批次暂存记录由2048降至256，新增stagedComponents计数
提供直接证据。`artifacts/r10-native-overlay-records-v1/run-QUtUAv/result.json`
覆盖普通/移交两路径、8个不同失败位置的原子拒绝、删除重建与类型/启用状态、
观察隔离，以及1110组件反复覆写后新增20组件越过64MiB上限的拒绝，避免
原地更新导致旧字节计费被覆盖。类型/lint通过。实际原生推进/关闭竞态回归
`r10-native-advance-ownership-v1/run-DV176t`、紧凑回执回归
`r10-native-component-records-v1/run-ALdIXQ`通过。

修改前后各以5循环预热、30完整循环进行32768字节间隔分配采样，包含已回收
对象，插桩仅在artifact副本；各次源码哈希复核一致。修改后记录在
`artifacts/r10-native-overlay-records-v1/allocations/`。#apply最大单栈自身
分配估计29,825,784→21,760,952字节，符合减少临时记录的方向；这是统计
分配诊断，不能代替CPU、稳态内存或生命周期资格。解析/传输仍是更大热点，
当前没有重新跑完整生命周期门禁，run-lt4YAK正式失败仍保留。

## 当前修订的堆容量归因诊断

`artifacts/r10-native-restore-ownership-v2/diagnosis/summary.json`：30次完整
512/256循环诊断完成，源码与插桩副本哈希一致。只在artifact副本采集每个
V8 isolate的堆数据，未改生产代码、堆预算或强制GC；不能替代v5正式失败。

私有内存点样本90.828125→116.92578125MiB，增长26.09765625MiB。
主线程堆容量增长6.77734375MiB，worker增长12.30078125MiB，合计19.078125MiB；
两侧已用堆增长分别2.5804和3.0367MiB。已用堆包含尚未回收的不可达对象，
不能直接称为泄漏或存活对象。外部内存分别增加0.1840/1.3566MiB；这些
统计口径不构成整个Windows私有内存的精确分解，剩余差额未归因。

每次采样时worker会话和客户端引用均为空；定义缓存一直1条、计费1552002字节，
编译缓存一直1条、计费1972字节、实际编译1次。末态后才清空worker池，
诊断私有内存降至77.85546875MiB，该值不用于门限。证据不支持缓存条目持续
累积的假设；主要可见增长是堆容量，而非同等规模的已用堆增长。下一步应定位
剩余分配峰值和容量扩张触发点，再验证优化的CPU代价；不以重跑相同门禁代替归因。

## 所有权优化后的完整生命周期结果

`artifacts/r10-native-lifecycle-v5/run-lt4YAK/result.json`：FAIL。
使用当前恢复/推进所有权与关闭竞态修复，Release 512对象/256活跃，
完整100次循环及首尾60秒窗口，无强制GC，保留100个关闭包装器，
空闲编译worker在两端均驻留计入。基线93.5703125MiB，末态118.43359375MiB，
增长24.86328125MiB，超过原16MiB预算。全部循环状态、恢复身份及关闭驻留
断言通过，原生子进程退出；源码与二进制哈希始末一致。首轮失败后其余
两轮NOT_RUN，整体资格仍NOT_RUN。简表为同目录summary.json。

该结果排除了“消除这些组件深复制和关闭竞态即足以通过生命周期门限”的
假设；不证明增长全是活对象泄漏，也不证明与旧轮之间的差额是优化收益。
继续保留旧失败和本次失败，P59-02不勾选。进一步内存改动需有具体分配或
驻留归因，不重复调低夹具、提前清缓存或放宽预算。

## Restore 私有检查点的组件所有权

冻结 `R10-NATIVE-RESTORE-OWNERSHIP-v2.json` 后，恢复投影改为接收已隔离的
私有检查点组件值。直接 restore 在入队前捕获副本，worker 的 MessagePort
接收图独占；此后不再为投影逐组件深复制。对象索引、键、元数据仍独立构造，
完整边界校验、原生恢复校验和成功后原子发布均保留。普通 fromCheckpoint
继续复制可变输入，observe 继续复制输出；无公开 SDK 或协议变更。

`artifacts/r10-native-restore-ownership-v2/run-Pglq8Y/result.json` 通过：
512 组件移交零复制、重复尾记录拒绝、普通构造隔离、观察输出隔离、六种
直接/普通worker/禁止检查点重复复制worker × 观察开关组合，以及排队期间
调用者修改、错误恢复拒绝和恢复后的 Tick。每次观察模式恢复省去512次
组件深复制。推进所有权与真实关闭竞态回归通过，记录为
`artifacts/r10-native-advance-ownership-v1/run-wzckwT/result.json`；类型与lint通过。

这是操作数量证据，不是时延或内存资格。历史生命周期增长26.55MiB的失败
仍保留；本修订需要重新实测，不能据减少复制宣布通过16MiB门限。

## Worker Tick 回执所有权与关闭竞态

冻结`R10-NATIVE-ADVANCE-OWNERSHIP-v1.json`。worker拥有原生回执的解析图，
经完整增量/中间Tick校验后可把最终组件值移交观察投影。内部
`advanceForHost`只返回独立原始帧或不含world的摘要，不返回已移交的解析
delta。普通`advance`继续复制隔离；观察输出继续复制。原生协议、SDK、
缓存容量、worker堆预算及生命周期预算没有变化。

512/256夹具每8Tick批次省去256次组件值深拷贝，完整生命周期两次advance
省去512次。投影transfer计数只在整个批次验证通过后发布，静态记录不遍历
复制；不是跳过校验或把可变世界传给游戏。定向结果
`artifacts/r10-native-advance-ownership-v1/run-irKLVL/result.json`覆盖禁止
deep-clone的移交路径、非法尾Tick原子拒绝、直接/内部移交/真实worker状态
一致、返回值修改隔离、恢复、摘要与计时。类型/lint通过。

关闭测试另发现：原生restore回执已经resolved但续体尚未发布时close，
恢复可在首次清理之后重新挂上投影。close现于队列排空后再次清理投影及
渲染器。真实原生进程精确触发该时序后，观察与传输驻留归零；只移除最后
清理的对照副本复现512组件/512对象记录/512矩阵保留，记录于
`artifacts/r10-native-advance-ownership-v1/close-race-negative-control.json`。
这证明该竞态修复，不证明它解释了之前顺序生命周期测试的全部私有内存增长。

完整回执、宿主队列/恢复/取消、摘要、隔离宿主打包回归通过：分别为
`r10-native-component-records-v1/run-yEhAfH`、`r10-native-session-host-v1/run-ZmzP4R`、
`r10-native-advance-summary-v1/run-f857QD`、`r10-native-host-bundle-v1/run-cJCkZT`。

`artifacts/r10-native-advance-ownership-v1/comparison/summary.json`保留ABBAAB
六进程对照，每进程10热身/50完整循环、完整状态断言及源码哈希复核。
操作中位数150.7354→150.2506ms，未建立明显时延改善。编排CPU中位数
3203→2875ms，但候选轮间波动14.16%，不作CPU收益或资格声明。省掉的
复制已经验证，稳态内存仍需重新测量；旧v5正式FAIL保留，P59-02不勾选。

## Release 代表负载耗时诊断

冻结方法`R10-NATIVE-DURATION-v1.json`；普通NativeSessionHost、观察开启、
512对象/256活跃、每对象8次读取/1次写入、完整回执、每请求1Tick。
每轮新Node/worker/native进程，预热10秒后采样60秒，共3轮顺序运行。
`artifacts/r10-native-duration-v1/run-lFlNvc/summary.json`及trial-1～3.json
保留27,770个样本、生成夹具、源码/Release二进制哈希；结束复核一致。
全部Tick成功，编译计数始终1，末态256活跃计数等于总Tick、256静态计数为0。

合并原始样本最近秩P95：原生Tick经过时间4.9587ms，宿主完整往返7.4616ms；
逐样本差值P95为2.6259ms，它包含传输/序列化/投影等，不能据此单独归因。
三轮原生中位数3.9302/4.5731/4.1039ms，相对极差15.67%；往返中位数
6.0810/6.8229/6.3411ms，极差11.70%。均超出档案10%噪声界限。
这是诊断完成，资格仍NOT_RUN：既非CPU时间，也非整帧；未做后台CPU及供电
资格核验，不能凭此宣布达到或未达到4ms CPU预算。后续资格采样需补环境
证据并消除未归因干扰；保留慢样本，不调预算，不挑选最快一轮。

## 原生 Tick 的可选耗时观测

`R10-NATIVE-TIMING-v1.json`冻结观测边界。普通直接会话和worker宿主可用
`observeTiming: true`启用`native-tick-timing/1`；恢复时保持该选项，worker
缓存键区分观测模式。默认不调用计时器、不分配计时数组，回执不增加字段。
每次请求最多记录8个实际尝试的Tick，包括失败尾项；精确重试复用原回执。

Rust Instant包围输入复制与step_with_input，包含提交/回滚和Tick临时值释放，
不包含请求预校验、序列化、IPC及投影。它是可能包含OS抢占的经过时间，
不能作为CPU时间或整帧时间。观测不进入游戏状态、检查点或执行修订。

8项原生会话测试、2项真实进程传输测试通过；直接与worker的512/256夹具
验证开/关观测状态一致、恢复后模式保持、非法计时数据拒绝。类型与lint通过。
结果为`artifacts/r10-native-timing-v1/run-HyhLR7/result.json`；Release原生运行时
已重新构建。该报告使用debug二进制验证正确性，不用于性能结论。
默认工作量回归`artifacts/r10-native-access-work-v3/run-1GVWmQ/result.json`
覆盖12进程及1/8Tick；隔离宿主打包`artifacts/r10-native-host-bundle-v1/run-UziNcS/result.json`
通过。代表负载正式计时及CPU资格仍NOT_RUN，P59-02仍IN_PROGRESS。

## 恢复检查点的worker所有权移交

普通 `NativeProjectSession.restore` 保留同步输入复制；worker收到MessagePort
隔离副本后，经内部移交入口排队，并清除消息参数引用，消除第二次完整检查点
复制。两者共用同一个恢复实现，原生/修订校验、投影复制和失败原子性不变。
该入口不是游戏SDK/MCP，也不返回可变内部状态。

冻结预期 `R10-NATIVE-RESTORE-OWNERSHIP-v1.json`；
`artifacts/r10-native-restore-ownership-v1/run-8M5Dlk/result.json` 覆盖观察开/关下
直接、普通宿主和禁止完整检查点克隆的真实worker，共6组；排队期间原输入
修改不影响恢复，成功更换身份，非法恢复保留状态与身份，继续Tick正确。
修订、宿主、渲染、完整回执和隔离打包回归通过，类型/lint通过。验证脚本名称
首次误写为不存在的native-project-revision，随后按冻结合同运行native-project通过。

`comparison/summary.json`记录各三进程、每进程10热身/50完整循环的ABBAAB
对照，源码哈希一致。操作中位数158.183→157.056ms，未建立明显时延收益；
CPU轮间波动超过10%，不据此宣称CPU改善。已证实的工作减少是worker内
每次恢复省去一次完整输入复制。`diagnosis/summary.json`已完成且源码哈希一致：
30循环诊断私有内存88.66015625→112.04296875MiB，增长23.3828125MiB。
这是采样点诊断，不能替代v5正式失败，也不能证明满足16MiB预算；P59-02仍IN_PROGRESS。

## 当前正式生命周期结果

固定元数据复制后，`artifacts/r10-native-lifecycle-v5/run-WmORT7/result.json`
仍为FAIL：第一轮100次状态、恢复与回收断言通过，稳态90.7578125→117.30859375MiB，
增长26.55078125MiB，超过16MiB；源码哈希一致，后两轮NOT_RUN。局部初始化
加速不等于生命周期增长改善，本项不计完成。

隔离副本的worker新生代8/4/2MiB吞吐比较已完成，计划及原始输出保存在
`artifacts/r10-native-worker-heap-v1`。老生代512MiB、栈8MiB、512/256夹具、
完整回执与恢复断言均不变；每个配置三次新进程，10循环热身后50循环采样。
无强制GC或全进程V8标志。`summary.json`记录源码哈希一致；4/2MiB相对8MiB
的操作中位数比值1.036/1.038，编排侧CPU中位数比值1.180/1.244，均未满足
冻结的CPU增幅上限。8/4MiB的CPU轮间波动25.6%/19.4%，不作精确退化幅度
声明。两候选均不采用，生产默认仍为8MiB；没有运行候选配置的内存资格验证。
worker消息与会话恢复之间的重复检查点复制现已处理，直接调用排队隔离保留，见上节。

## 固定元数据复制

对象直接初始化后的30循环诊断 `r10-native-object-init-v1/diagnosis/summary.json`
已完成：88.4609375→114.93359375MiB，增长26.47265625MiB，源码哈希一致。
这没有证明稳态改善，不替代100循环验收。针对此前分配调用栈，元数据摄取
进一步改为固定字段复制，省去逐对象通用structuredClone与两次字符数组创建。
每个字段捕获一次；字段/类型、Unicode码点长度、父ID、数值边界与层级检查保留。

预期 `R10-NATIVE-METADATA-COPY-v1.json`；证据
`artifacts/r10-native-metadata-copy-v1/run-dfWxrP/result.json` 覆盖41类非法值、
120码点边界、空原型、负零、源/观察隔离与访问器单次读取。初始构造和增量
接收共用此校验，错误不发布。对象世界、12进程工作计数等回归通过。

局部512对象初始化ABBAAB各三进程，50次热身/2000次采样，中位数
1.4448→0.3487ms，轮间相对波动0.65%/3.64%；独立累计分配采样
2,471,537,328→1,775,267,608字节，减少约28.2%。原始记录与哈希见
`artifacts/r10-native-metadata-copy-v1/comparison.json`。这不是整帧、模拟CPU
或驻留内存通过证据，P59-02维持IN_PROGRESS。

## 对象投影直接初始化

紧凑协议后的30循环诊断已完成：`r10-native-component-records-v1/diagnosis/summary.json`
记录私有内存89.617→115.570MiB；主线程存活堆9.328→6.036MiB，worker
31.752→34.916MiB，堆容量合计增长约14.32MiB。该结果不能把全部私有增长
判为对象泄漏或归因于一个分配器；不替代正式100循环FAIL。

同目录上级 `allocations/` 的30循环统计分配调用栈定位到解析、组件投影及对象
初始化的重复临时存储。`NativeObjectProjection.initial` 现直接建立最终索引，
省去虚拟增量、成对数组和中间更新Map；保留字段、矩阵、成员、父节点、继承状态、
环与65536容量限制。后续stage/publish流程不变。

冻结预期 `R10-NATIVE-OBJECT-INITIALIZATION-v1.json`；
`artifacts/r10-native-object-init-v1/run-0edRol/result.json` 证明8种初始化对照、
15种非法输入、超限拒绝及源/观察复制隔离。512对象、2000次初始化的独立分配
采样由4,185,624,320降至2,443,484,424字节，约41.6%；这是累计统计分配，
不是驻留内存。ABBAAB三轮耗时中位数1.514→1.463ms，但旧路径波动13.5%，
不作时延资格声明。方法、源码哈希和原始样本见同目录 `comparison.json`。

呈现、对象世界、12进程工作计数、宿主、渲染桥与隔离打包回归通过，类型/lint
通过。当前对象初始化修订的30循环诊断在 `r10-native-object-init-v1/diagnosis`
已完成，结果见上节；尚无当前修订的正式生命周期通过证据，P59-02仍IN_PROGRESS。

## native-session/6 完整组件记录

此前布局原型已接入产品：Rust 借用原始 WorldDelta 序列化五列组件记录，
不复制键或构造三份传输列表；TS 直接验证紧凑记录，保留完整值、原子投影、
容量限制及中间 Tick 校验。项目与 checkpoint 版本不变，旧会话协议显式拒绝。

当前修订证据：

- `artifacts/r10-native-component-records-v1/run-omdk22/result.json`：13种
  非法记录拒绝，删除/新增/空变化、Unicode、负零、隔离与恢复通过；512对象、
  256活动、8 Tick完整回执312929字节。该数字不是内存或时延验收。
- `artifacts/r10-native-access-work-v3/run-APAQOh/result.json`：12个新进程、
  观察开关及1/8 Tick批量状态一致；精确请求字节和复制计数通过。v2证据保留。
- 会话 `r10-native-session-host-v1/run-m0Ga8b`、渲染桥
  `r10-native-render-bridge-v1/run-DT0r4j`、原帧传递
  `r10-native-reply-frame-v1/run-lMMm1r`、隔离打包
  `r10-native-host-bundle-v1/run-yP6cKY` 定向检查通过。
- 组件投影、批量投影、不可变复用、直接初始化、工作计数、summary、对象层级
  和二维变换回归通过；相关TS类型与lint检查通过。

release native-runtime已重建。生命周期沿用v5原规模、全量回执与16MiB增长
预算，`artifacts/r10-native-lifecycle-v5/run-zoWbzP/result.json`为FAIL：
第一轮100次状态与回收检查通过，基线89.8359375MiB、最终117.35546875MiB，
增长27.51953125MiB；源码哈希一致，后两轮NOT_RUN。紧凑记录未解决全部
内存增长，不能以正确性通过宣称性能资格。当前源码的分线程堆诊断已启动于
`artifacts/r10-native-component-records-v1/diagnosis`，已完成，结果见上节，不计验收。
P59-02维持IN_PROGRESS；下文布局
“尚未改变”的描述是本次实现之前的原型记录。

## 观察投影直接初始化

初始投影不再构造components/types/enabled三份平行增量数组，也不再经过
普通Tick的临时覆盖层。直接验证对象、组件、类型、开关和容量，建立最终索引；
全部初始数据通过后才复制/复用值。普通增量apply及其批次原子性保持不变。
组件输入值只捕获一次，校验与保存使用同一值；观察仍独立返回。

冻结合同`R10-NATIVE-PROJECTION-INITIALIZATION-v1.json`；8组空/可变/不可变
世界与等价单次增量比较，以及21类非法输入、深度/节点边界、值捕获和外部
隔离检查通过，证据`r10-native-projection-init-v1/run-sRwgrE`。投影、批次、
不可变复用、对象呈现及实际恢复回归通过；12进程代表工作量结果为
`r10-native-access-work-v2/run-Zoiu21`，宿主`r10-native-session-host-v1/run-aPy1am`、
呈现桥`r10-native-render-bridge-v1/run-gLNrKB`及隔离构建
`r10-native-host-bundle-v1/run-EYvync`通过，类型/lint通过。

`artifacts/r10-native-projection-init-v1/comparison.json`保存对照：旧构造器
源码副本、同一512组件不可变输入、每进程50次热身/2000次初始化，各3个
无profiling进程顺序ABBAAB。三次初始化中位数的中位数1.0783→0.3658ms，
约降低66%；另各一次分配采样估计累计分配3,551,832,456→1,076,546,984
字节，约降低70%。累计分配不是峰值/驻留内存，采样并非精确计数；这些数字
不能当成整帧或正式生命周期资格。同目录`diagnosis/summary.json`的30轮
完整链诊断已COMPLETE、源码哈希一致：89.8203→133.7578MiB，增长43.9375MiB；
清池后95.7852MiB。主线程已用堆9.30→7.43MiB，但堆容量10.88→41.74MiB，
其中new_space容量1→32MiB；worker已用堆31.75→33.30MiB，容量34.86→45.05MiB。
热身/测量共用完整状态断言，无强制GC；这是60秒空闲后单点诊断，不是正式
100轮×3窗口中位数。局部分配降低未解决驻留增长，P59-02仍IN_PROGRESS。

下一条线索已用实际512/256、8 Tick回执做数据布局实验：
`wire-layout.json`中合并重复语义ID、类型、启停和值后的原型，JSON字节
630793→312601，对象/数组节点16491→6235；恢复成原布局后深比较一致。
这只是同目录`wire-layout.mjs`的单回执原型，产品协议/解析器尚未改变，未覆盖
空变化、删除、失败、重试及Player合同，不能据此声明内存改善。若采用需显式
版本化、保留完整信息并重新验证两端，不能仅让测量不读取完整回执。

## 不可变源值的观察投影复用

源定义缓存已递归冻结组件值，投影现在复用确认无隐藏引用的不可变JSON数据，
不再每次打开复制512个初始值。可变/浅冻结值、访问器、隐藏属性、Symbol及
额外数组属性/自定义原型仍复制。所有值仍经过原节点、深度与字节验证；更新
替换值，对外observe仍返回独立副本，批次失败不发布状态或工作计数。

不可变性证明以对象身份存入WeakSet，不强引用值，不缓存失败判断；对象冻结后
不能变更自身数据/原型，后续命中无需重新扫描属性描述符。驻留数据仍由源缓存
及活跃投影持有，不能将该复用当作内存预算豁免。工作计数新增
`reusedImmutableComponents`，实际复制继续由`components`计数。

冻结合同`R10-NATIVE-IMMUTABLE-PROJECTION-v1.json`；定向证据
`artifacts/r10-native-immutable-projection-v1/run-Quc8KD/result.json`通过。
代表工作量升级为`R10-NATIVE-ACCESS-WORK-v2.json`，保留v1及其历史证据：
同样512/256、32 Tick、12个进程、观察开关和1/8批次；初始复用512、复制0，
批次末值复制256×32/batch，所有中间Tick仍验证。结果
`r10-native-access-work-v2/run-55VjoU`、批次`r10-native-projection-batch-v1/run-fEIhni`、
宿主`r10-native-session-host-v1/run-0Jk3Y3`及呈现桥
`r10-native-render-bridge-v1/run-DyeV4j`通过，类型/lint通过。

正式v5执行器复核发现热身漏执行恢复身份观察、恢复后检查点深比较与最终状态
断言。已让热身/正式轮次共用exercise函数，10秒热身、100轮×3、前后60秒
窗口、每轮5秒及16MiB增长预算均不变。旧脚本和修复理由保存在
`artifacts/r10-native-lifecycle-v5/method-review-1syuwz7t`，旧失败不改判。
重测目录`artifacts/r10-native-lifecycle-v5/run-hhXNpa`已终态FAIL，源码哈希
一致。首轮100次完成，基线/末尾分别117/118个样本，中位数88.3516→
123.9492MiB，增长35.5977MiB；父进程峰值134.5703MiB。状态/释放检查通过，
但16MiB增长门禁失败；按失败即停未运行另外2轮。不可变复用减少了已计数的
复制，不能据此宣称解决内存增长，也不能把本次结果差异全归因于该改动。
P59-02保持IN_PROGRESS。下一步检查初始投影合成完整增量时的临时数组、
映射和键分配，保持相同初始化验证及外部隔离合同。

## 完整回执原文转发落地

后续实现只为worker的完整advance/checkpoint请求捕获原生成功帧；摘要和
直接会话默认不捕获。弱引用键、取用即删除及dispose清空限制其生命周期。
worker仍校验身份、顺序、Tick与全部增量并更新投影，之后才转发；owner
立即解析普通属性，限制256MiB并验证操作和成功包络。异常帧拒绝请求并清理
进程/worker，非法回执不能推进owner Tick，呈现应用异常也进入清理路径。

`R10-NATIVE-REPLY-FRAME-v1.json`记录定向合同；捕获、数值与失败清理证据
见`artifacts/r10-native-reply-frame-v1/run-ZZQ7H4/result.json`。原生client的
队列、超时、畸形/超限响应与dispose回归通过。完整宿主回归
`r10-native-session-host-v1/run-RPPycZ`、摘要`r10-native-advance-summary-v1/run-ARhrVx`、
呈现桥`r10-native-render-bridge-v1/run-eWgCj6`及隔离Vite构建运行
`r10-native-host-bundle-v1/run-cA7gBP`通过；类型与lint通过。没有替换用户Studio。

`artifacts/r10-native-raw-frame-v1/throughput-summary.json`记录顺序ABBAAB
对照：两路径各3个新进程，每次10轮热身/50轮测量，完整回执、恢复及最终状态
断言相同。三次会话打开后操作耗时中位数的中位数由185.3572ms降到
171.1611ms，降低约7.66%；包含open的50轮总墙钟中位数10826.01ms→
10271.01ms，owner+worker累计CPU中位数4766ms→4531ms。旧路径使用此前
隔离观测副本，观测接口未调用；共享模块使用同一当前修订。该结果支持采用
转发改进，不是GPU帧率、输入延迟或稳态内存资格。

当前实现的30轮诊断已COMPLETE，源码哈希复核一致：
`artifacts/r10-native-reply-frame-v1/diagnosis/summary.json`记录基线
87.2227MiB、终态116.7109MiB、增长29.4883MiB；清池后77.8438MiB。
主线程堆容量10.63→18.91MiB、已用堆9.21→11.70MiB；worker容量
34.36→46.90MiB、已用堆31.69→35.74MiB。未强制GC、未改变容量或冻结
预算；完整回执耗时改善没有解决内存增长，不能据此进入P59-02完成状态。
正式100轮×3尚未重测。

## 原生回执原文转发初步实验（当时未采用）

`artifacts/r10-native-raw-frame-v1` 保存隔离 client/worker/host 副本：worker
完成原有校验与投影后，对完整 advance/checkpoint 转发原生 JSON 原文，
owner 立即解析为普通数据属性；没有重新 stringify 或惰性读取。原始帧
负零/Unicode、512对象32 Tick完整回执（仅跨会话身份不同）、检查点与每批
恢复比对通过，见 `parity.json`。这不是任意JS值传输合同，其他回复仍结构化
克隆。实验缺少畸形转发帧故障覆盖，WeakMap还保留所有对象回复的原文，
产品接入前需收窄捕获范围及完善失败处理。

30轮诊断已终态退出：10秒热身、5秒稳定、前后60秒空闲、每轮5秒，完整
回执与512/256夹具不变，不强制GC。`heap.json` 与 `summary.json` 记录
基线89.7539MiB、末尾113.5938MiB，增长23.8398MiB；源码哈希复核一致。
较此前独立运行的42.3945MiB增长更小，但没有配对重复，不能据此认定稳定
收益或因果；仍未证明16MiB预算。决策为EXPERIMENT_ONLY_NOT_ADOPTED，
当时产品传输未改变。上述后续实现补齐了捕获范围、拒绝处理与重复耗时对照；
原实验内存结果仍仅为历史诊断。正式100轮×3未重测，P59-02仍IN_PROGRESS。

## 会话源定义复用（2026-09-25）

原生会话打开与恢复改用内容校验的定义缓存；上限4项/8MiB保守计费，LRU淘汰。
命中前两次核对完整依赖集的内容哈希和规范化目标路径，保留路径与文件大小
校验；命中省去JSON解析、模块准备及Scene/注册表/系统定义重建。源内容不变
不等于mtime不变，不能按文件大小或时间戳跳过内容验证。读取/哈希仍为依赖
总字节O(B)，不是零文件IO或普通Tick路径。冷加载末次检查不再丢弃UTF8解码。

缓存值递归冻结，公开prepare接口仍返回独立可变结果；会话seed覆盖使用独立
顶层命令。超预算条目不驻留，验证失败先逐出；缓存驻留必须计入后续内存测量。
512对象夹具条目保守计费约1.48MiB。

冻结预期`R10-NATIVE-DEFINITION-CACHE-v1.json`，定向证据
`artifacts/r10-native-definition-cache-v1/run-qe4viG/result.json`。真实缓存命中
捕获JSON.parse调用为0；覆盖同大小/恢复mtime的源码变化、各源依赖、非法和
缺失文件、输出隔离、seed与原生恢复、LRU/字节预算及失败逐出。完整宿主回归
`r10-native-session-host-v1/run-hRA3ry`、呈现桥`r10-native-render-bridge-v1/run-Od9QFt`、
编译缓存`r10-native-compiler-cache-v1/run-F1a6tu`通过，类型/lint通过。

30轮诊断`artifacts/r10-native-lifecycle-v5/diagnosis/definition-heap.mjs`已结束，
使用当前宿主/worker的隔离观测副本、完整回执、每轮5秒及前后60秒空闲；源码
哈希在`definition-source-hashes.json`，结果为`definition-heap.json`，汇总为
`definition-summary.json`，源码哈希复核一致。基线89.1211MiB、终态131.5156MiB，
增长42.3945MiB；清池后93.3789MiB。定义只加载1次、命中155次，驻留1项约
1.48MiB，依赖读取1240次。主线程已用堆9.18→6.99MiB，而堆容量10.38→35.30MiB；
worker已用堆31.68→34.97MiB、堆容量33.86→45.55MiB。观测到明显容量增长，
不能将私有占用增长全部解释为存活对象泄漏，也不能据此宣布内存符合预算。
正式100轮×3没有重测，P59-02仍IN_PROGRESS。

补充路径失效检查通过于`r10-native-definition-cache-v1/run-df20vR/result.json`：
真实Windows目录联接切换到同内容的新内部目标时定义重新准备，转向项目外
目标时拒绝已有缓存成功结果。隔离Vite宿主/worker构建、重复打开新世界、
摘要输入移动、恢复和完整advance通过于
`r10-native-host-bundle-v1/run-RVYNUz/result.json`。未替换用户Studio或生成安装包。

## 完整回执延迟解码筛选实验（2026-09-25，未采用）

针对owner重建完整Tick对象图的分配，隔离产物试验只编码`ticks`为V8字节，
分别立即解码或首次读取解码；生产代码未接入。完整宿主RPC比对通过于
`artifacts/r10-native-lazy-ticks-parity-v1/run-OLfer1/result.json`；该运行器的
故障注入尾段仍走生产宿主，不归为实验传输的故障覆盖。真实worker边界保留
-0、undefined字段/数组项、Unicode、关闭后读取、重复访问身份和赋值，记录
`artifacts/r10-native-lazy-ticks-v1/boundary.json`。实验`ticks`变为getter，
属性描述符与原数据属性不同，不能将深比较通过当作无差别替换证明。

`artifacts/r10-native-lazy-ticks-v1/comparison.json`保存四个独立进程的短测：

| 路径 | 初始私有MiB | 结束私有MiB | 增长MiB |
| --- | ---: | ---: | ---: |
| 生产完整回执 | 89.3281 | 145.3125 | 55.9844 |
| 二进制立即解码 | 92.3398 | 187.0781 | 94.7383 |
| 延迟解码，未读取ticks | 85.6250 | 126.9180 | 41.2930 |
| 延迟解码，完整读取并JSON序列化 | 97.8555 | 112.8789 | 15.0234 |

仅5秒热身、10轮、每轮1秒等待，前后各等待10秒采单点；不是冻结的100轮/
60秒窗口，也没有独立重复。完整读取组增加JSON序列化，不能以该数值宣布
同负载性能提升。结果受分配和GC时机影响，当前证据不支持采用或正式重测。
决策为EXPERIMENT_ONLY_NOT_ADOPTED，无强制GC、无预算放宽，正式v5失败仍有效。

## Studio控制回执按需传输（2026-09-25）

新增显式`NativeSessionHost.advanceSummary`，回执标识为
`native-advance-summary/1`；保留身份、顺序、工作计数、失败诊断和已提交Tick数，
不传输逐Tick增量。worker仍执行原完整advance并校验、应用每个增量，再发布
呈现更新。Studio普通控制改用此接口；完整advance、checkpoint、observe不变。
该版本化内部控制接口避免向不读取增量的窗口线程再克隆整批对象图，不是减少
权威模拟工作。成本仍包含worker内完整回执处理，不能声称端到端零分配。

冻结预期`R10-NATIVE-ADVANCE-SUMMARY-v1.json`；
`artifacts/r10-native-advance-summary-v1/run-YnzTjS/result.json`通过512/256负载、
恢复、随后完整回执、输入驱动画面一致、失败Tick撤销及关闭拒绝。首批完整
回执JSON体积630793字节，摘要351字节；仅为回执体积，不是内存或耗时指标。
原完整宿主回归`r10-native-session-host-v1/run-ExhDh9`及Studio控制回归
`r10-native-studio-control-hJvoNw/result.json`通过，类型/lint通过。
正式生命周期夹具继续使用完整advance，未改变原内存预算，P59-02仍IN_PROGRESS。
独立Vite产物的宿主/worker启动、输入移动、恢复及完整advance检查亦通过：
`artifacts/r10-native-summary-bundle-v1/run-753F15/result.json`。仅构建测试产物，
未替换用户运行的Studio，也不是安装包或干净环境交付验收。

## 累计分配热点与组件键复用（2026-09-25）

采样配置加入已被major/minor GC回收的对象，以区分分配压力与存活量；参数
含义依据[Inspector协议定义](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/js_protocol.pdl)。
30轮紧密循环的统计采样定位到观察投影、组件键和Object.entries临时数组。
现类型/启停表校验直接生成地址，不构造临时键对象；更新已有组件复用内部键，
预算遍历只取属性名，复用无状态ID正则，原型校验不再创建数组。校验、逐Tick
预算和完整回执均保留，未修改公开身份或可见性合同。

采样归因worker分配总量从约1049.15MiB降至839.18MiB，约20%下降；这是统计
估计，不能当作驻留量或精确字节计数。原始profile、前后源码哈希与汇总位于
`artifacts/r10-native-lifecycle-v5/diagnosis/allocation-key-comparison.json`及相邻文件。
投影批次回归通过于`artifacts/r10-native-projection-batch-v1/run-BV8KjP`，启停状态
为`artifacts/r10-native-presentation-state-v1/run-54Rc8d`，完整宿主为
`artifacts/r10-native-session-host-v1/run-zjPhxy`，渲染为
`artifacts/r10-native-render-bridge-v1/run-aGBl6t`；类型/lint通过。

30轮稳态诊断`diagnosis/keys-heap.json`已COMPLETE：私有占用89.3789MiB至
143.3047MiB，增长53.9258MiB；清池后102.7227MiB。分配采样下降尚未带来
可靠的稳态占用改善；没有启动新的正式三组100轮测量，P59-02仍IN_PROGRESS。

## 拷贝优化诊断结束（2026-09-25）

`diagnosis/batch-heap.json`已COMPLETE：30轮空闲基线88.6484MiB、终态
125.0547MiB，增长36.4063MiB。终态主线程已用堆6.4646MiB、worker37.8306MiB。
实际拷贝次数减少仍成立，但不足以声称16MiB预算通过；未启动新的正式长测。

随后以Inspector采样30轮仍存活分配，结果为`diagnosis/allocation-summary.json`，
原始profile分别保留。样本落在消息端口、进程创建、投影等路径；样本稀疏且
不包含已回收分配总量，不能据此断言单一根因或排除所有泄漏。下一步需核对
累计分配压力，而不是把存活采样当作全量分配统计。

## 批次观察值只拷贝最终版本（2026-09-25）

二进制传输对照已COMPLETE：`diagnosis/binary-heap.json`私有占用基线87.8242MiB、
终态264.8789MiB，比原传输更差，不接入生产。JSON及二进制对照均保留。

观察投影发现一批8Tick中同一组件被反复深拷贝后覆盖。现继续逐Tick检查值、
类型、启停、成员和预算，在全批校验通过后仅深拷贝最终存活值，并在所有拷贝
成功后才发布。不会保留调用方可变引用，也不跳过随后被覆盖的非法中间值。

新增`check-r10-native-projection-batch.ts`在修改前实际捕获2048次拷贝并失败，
修改后相同8×256负载为256次。报告
`artifacts/r10-native-projection-batch-v1/run-gK9q5B/result.json`包含真实调用计数、
事务拒绝、输入/输出隔离与批内生成销毁检查。既有投影测试通过，启停状态
回归为`artifacts/r10-native-presentation-state-v1/run-dIMmsK`；完整宿主为
`artifacts/r10-native-session-host-v1/run-0p9f6w`，渲染为
`artifacts/r10-native-render-bridge-v1/run-NWs9P6`。类型/lint通过。

这证明重复分配减少，不证明内存预算达标。单独30轮诊断
`diagnosis/batch-heap.mjs`已启动，尚无终态；生产传输保持原实现，未启动新的
正式三组100轮测量。P59-02继续IN_PROGRESS。

## 回执保真边界与二进制对照（2026-09-25）

JSON缓冲传输的30轮诊断已结束，空闲基线/终态私有占用89.4922/114.3594MiB，
增长24.8672MiB；终态父线程已用堆约6.13MiB、worker约38.11MiB。结果仅用于
定位分配压力，既不满足正式测量程序，也不能视为16MiB预算通过。

实际worker通道的边界注入证明JSON路径丢失负零、undefined对象属性，并把
undefined数组项转成null，因此不采用该路径。证据为
`artifacts/r10-native-lifecycle-v5/diagnosis/codec-boundary.json`。V8二进制序列化
对照保留上述值和Unicode，完整状态/恢复/源码失效对比通过于
`artifacts/r10-native-binary-experiment/run-Kfis56`，渲染增量与静态身份复用通过于
`artifacts/r10-native-binary-render-experiment/run-r3Ebew`。实际实验源码哈希另存。

二进制对照的30轮诊断`diagnosis/binary-heap.mjs`已启动，尚未有终态。
生产宿主仍使用原消息传输，未据短测修改验收预算或宣布P59-02完成。

## 分线程堆诊断与回执传输对照（2026-09-25）

`artifacts/r10-native-lifecycle-v5/diagnosis/heap.json`已COMPLETE，未使用强制GC。
30轮诊断的空闲基线/终态私有占用88.8086/141.9375MiB；终态主线程已用堆
15.8024MiB、worker已用堆36.1240MiB，分配堆分别约37/47.86MiB。清空worker后
进程仍为103.5898MiB。worker已用堆后半程基本稳定，分配堆和父线程占用增长
明显；这支持进一步调查传输分配压力，但尚不能证明全部增长都是可回收垃圾。

已创建仅在artifacts中的完整回执UTF-8缓冲传输对照；生产实现未替换。完整
状态/恢复/观察及同键源码验证通过于`artifacts/r10-native-encoded-experiment/run-heoVJN`，
报告另存实际实验文件哈希并注明故障注入部分仍为生产宿主。对应30轮堆诊断
`diagnosis/encoded-heap.mjs`已启动，尚无终态。该对照不构成性能资格，也不允许
删除回执数据或改变SDK可见性来获得低占用。

## v5 有界复用正式内存结果（2026-09-25）

`artifacts/r10-native-lifecycle-v5/run-tdLE9c/result.json`已终态FAIL。首组100轮
状态、恢复、原生退出及单空闲worker驻留断言通过；私有内存首尾60秒中位数
89.3984/151.2344MiB，增长61.8359MiB，仍超过16MiB。源码与release可执行文件
哈希复核一致，后两组NOT_RUN。runner已退出，不再存在运行中的正式长测。

有界复用与引用清理尚不足以通过预算；下一步分离父线程与worker的堆、外部
内存和进程私有占用进行诊断，再决定修复。保留全部失败样本，不以短测或
强制GC结果替代正式门禁。P59-02继续IN_PROGRESS。

## 有界编译 worker 复用与 v5 测量（2026-09-25）

v4 `run-yA3nHm` 已退出失败：首组100轮私有内存中位数从41.7305增长到
96.1875MiB，增长54.4570MiB，超过16MiB。后两组NOT_RUN。补充汇总已保存，
但因汇总前已开始下一轮修改，没有宣称终态源码哈希复核通过。原始样本保留。

生产宿主现缓存至多一个空闲编译worker，按入口、项目、可执行文件及选项匹配；
每次关闭先释放原生进程、世界、观察与传输，再返还worker。空闲worker不阻止
CLI退出，可显式清空；异常或未完成请求关闭仍终止worker。重开重新加载项目，
不沿用旧世界或跳过源码验证。私有内存测量同时包含父线程和驻留缓存。

接入中发现无参数removeAllListeners会删除Worker内部消息监听管理逻辑，
导致再次租用后超时；现仅移除宿主管理的message/error/exit监听器。
完整宿主状态对比、恢复、队列上限、崩溃清理、同缓存键源码失效检查通过于
`artifacts/r10-native-session-host-v1/run-k8CL0t`。同worker复用、新世界及清池后
引用释放通过于`artifacts/r10-native-host-retention-v1/run-jZSznj`；强制GC仅用于
该引用存活诊断。渲染桥接通过于`artifacts/r10-native-render-bridge-v1/run-Eo9hdd`，
Studio/MCP通过于`artifacts/r10-native-studio-control-A6dcIV`。类型和lint通过。

正式测量按`R10-NATIVE-LIFECYCLE-v5.json`冻结：保持512/256对象规模、三次独立
进程各100轮、60秒首尾窗口及16MiB增长预算；基线和终态都保留一个空闲worker，
终态测量后才清池。`artifacts/r10-native-lifecycle-v5/run-tdLE9c`已启动，尚未有
终态，不能记为PASS。P59-02仍IN_PROGRESS；以下章节为各次历史记录。

## 引用修复对照结束与正式重测（2026-09-25）

关闭Worker引用修复后的30轮诊断已结束，未强制GC的baseline/settled私有
内存为69.8047/76.5195MiB，增长6.7148MiB；诊断GC后为73.7695MiB。
不同短测的开场驻留不同，不能把它们直接当作同基线性能比较或正式PASS。
三份诊断汇总为`artifacts/r10-native-lifecycle-v4/diagnosis/summary.json`；
复用worker原型没有接入生产。

进一步将管道块复制到独占Uint8Array后transfer至worker，worker用Buffer视图
读取，避免structured clone和接收端再次复制；1MiB/512KiB背压和完整协议保持。
完整宿主回执测试通过于`artifacts/r10-native-session-host-v1/run-xxvLjH`，
呈现桥接通过于`artifacts/r10-native-render-bridge-v1/run-38gXBj`，类型/lint通过。

已有实际引用缺陷修复和短测证据后，按不变v4预算重启正式三组100轮：
`artifacts/r10-native-lifecycle-v4/run-yA3nHm`。当前RUNNING，没有终态。
旧`run-m1Kvly`失败保留，不能用本次启动替代通过凭证。

## 关闭宿主的Worker引用释放（2026-09-25）

复核发现关闭的NativeSessionHost仍强引用终止后的Worker。现于终止完成后
移除监听器并清空引用，保留重复关闭与错误清理语义。真实Worker的WeakRef
回归保留关闭包装对象：旧行为仍可访问Worker，修复后可回收。证据为
`artifacts/r10-native-host-retention-v1/run-cAxvzG/result.json`；该测试的GC仅用于
引用存活检查，不等于正式内存门禁。宿主回执、恢复、队列和崩溃清理回归通过
于`artifacts/r10-native-session-host-v1/run-pxUPNy/result.json`，类型/lint通过。

原宿主30轮诊断已结束：settled私有内存60.6445MiB，诊断GC后59.5156MiB，
主线程heapUsed从8.6943降至5.2697MiB；高开销开场baseline为115.8984MiB，
不能与正式60秒基线混用。数据见`diagnosis/parent-heap.json`。
单worker复用原型诊断也已结束，settled约120.1797MiB；它保留驻留worker，
并未作为生产策略接入，亦未解决异常时的生产子进程归属合同。
这两份诊断不证明同一根因，也不构成任何性能PASS。

修复后的对照仍在运行：
`artifacts/r10-native-lifecycle-v4/diagnosis/released-worker-heap.json`。
正式v4失败保持不变，尚未启动新的正式三组100轮。

## 受限宿主正式内存实测失败（2026-09-25）

`artifacts/r10-native-lifecycle-v4/run-m1Kvly/result.json`：首组100轮状态、恢复
及资源释放断言通过；父进程（含worker）私有内存前后60秒中位数为
42.5078/115.8906MiB，增长73.3828MiB，超过16MiB。源码和release二进制
哈希全部一致。runner已退出，后两组NOT_RUN；不存在仍运行的正式长测。

这说明受限worker与生产入口接入尚不足以通过生命周期预算。保留失败原始
样本，不降低阈值。下一步诊断父线程heap/外部内存与Windows私有提交，区分
RPC值留存、堆扩张及worker重复创建后的占用；诊断脚本位于
`artifacts/r10-native-lifecycle-v4/diagnosis`。诊断末尾的强制GC只用于辨别活跃
引用，不是产品策略或性能通过证据。

## Studio接入受限宿主与增量呈现（2026-09-25）

NativeStudioRuntime已切换NativeSessionHost。同步summary与输入使用最近已提交
状态；组件trace改用executeAsync，MCP也使用异步入口，避免保留完整观察镜像。
消息携带同次提交的身份、诊断与呈现补丁；未变化帧不发送补丁，变化帧按稳定ID
发送变化条目，仅在顺序或成员变化时发送ID序列。接收端冻结条目并复用静态
对象；失效时清屏，恢复时重建。扫描成本为变化显示列表的条目数；不是空间索引
或最终渲染性能已达标的声明。

Studio控制及真实MCP通过，项目证据目录为
`artifacts/r10-native-studio-control-j02ebF`；默认模板、输入、重开及Player构建
通过于`artifacts/r10-native-template-v1/run-QDJhZc`。呈现测试证明单drawable
增量、静态条目身份、删除/排序、失效恢复及宿主恢复一致，报告为
`artifacts/r10-native-render-bridge-v1/run-mpVuOr/result.json`。
隔离构建于`artifacts/r10-native-host-bundle/run-UFoGdg`实际加载宿主及同级worker，
推进一Tick取得两个drawables并关闭归零。未重启用户Studio或发布安装包。
定向类型/lint通过；宿主异常清理复核报告为
`artifacts/r10-native-session-host-v1/run-A9T9ni/result.json`。

正式内存v4保留v3规模、窗口与全部预算，改测普通入口使用的受限宿主，保留
原runner及失败报告。当前实测目录`artifacts/r10-native-lifecycle-v4/run-m1Kvly`，
尚未取得终态；不得据此计入通过。R10保持1/15。

## 框架受限会话宿主与无头入口（2026-09-25）

新增生产 NativeSessionHost / native-session-worker：项目准备、TS编译、
协议JSON与投影在受限worker中运行，游戏逻辑仍由Rust/QuickJS执行。
外层持有真实ChildProcess句柄；worker失败、取消或关闭时终止并等待子进程，
不通过猜测PID清理。普通 `projectctl native-run` 已接入，完整advance回执、
checkpoint和选定观察通过RPC返回。原生输出桥接在1MiB暂停、低于512KiB
恢复；关闭时恢复排空暂停管道，避免等待close事件时挂住。

定向检查通过：三轮512对象状态及逐Tick回执精确一致、恢复、选定观察、
16请求上限、慢执行关闭、幂等关闭、非法源码与缺失可执行文件；通过仅替换
测试副本worker入口注入真实worker异常，验证待处理请求拒绝、原生PID退出
及宿主驻留归零。证据 `artifacts/r10-native-session-host-v1/run-8P8hCf/result.json`。
客户端、生命周期（包含实际CLI）、定向TypeScript及lint检查通过。

这不是正式内存资格结果，也没有证明所有背压极端交错情形。Studio仍使用
直接会话；下一步需保留同步summary、增量呈现与选定trace语义接入宿主，
随后以正式阈值重跑生命周期和相关性能。P59-02保持IN_PROGRESS、R10仍1/15。

## Windows区域与受限宿主隔离诊断（2026-09-25）

使用只读VirtualQueryEx与GetProcessMemoryInfo复核，排除单一.NET计数器异常。
新的加速30轮样本在诊断GC后仍有128MiB V8新生代空间；Windows提交区域的
增长主要由大量256KiB私有页构成，与新生代扩张一致。不同GC调用后的收缩
时机并不稳定，不能将强制GC当作产品修复。原始映射与堆统计见
`artifacts/r10-native-lifecycle-v3/memory-map-diagnosis.json`，采集器为同目录
query-memory.py（仅查询自有测试进程的区域元数据，不读取内存内容）。

对照Node Worker资源约束（young8MiB、old512MiB、stack8MiB），不强制GC：
全部操作在worker内的30轮诊断，private bytes从80.223MiB至83.711MiB；
再通过每会话worker的RPC返回完整advance回执与checkpoint给父进程，确认未
省略必要传输，父/worker合计所在进程从28.113MiB至41.766MiB，增长13.652MiB。
这些是加速循环和短窗口的诊断数据，不满足正式三组100轮要求；代码仍位于
artifacts，未接入生产入口，不能据此将P59-02或16MiB正式内存门禁记为PASS。
汇总与原始报告：`artifacts/r10-native-lifecycle-v3/isolation-diagnosis-summary.json`。

下一实现方向是框架拥有生命周期和资源限额的原生会话宿主，保留完整RPC、
语义状态、异常、取消与子进程归属。必须接入Studio/无头普通入口，并验证
现有观察/呈现合同及性能，再运行原阈值正式验收；不能仅修改测试启动参数。
Node官方资源约束说明：https://nodejs.org/api/worker_threads.html 。Electron主进程
V8启动参数必须在启动时传入：https://www.electronjs.org/docs/latest/api/command-line-switches 。
本轮未修改全局V8配置，也未重启用户Studio。全部诊断进程已结束。

## 缓存后仍超限：堆扩张与宿主剩余占用（2026-09-25）

第二次v3首组`artifacts/r10-native-lifecycle-v3/run-7gvcdN/trial-0.json`终态FAIL。
100轮功能/恢复/资源释放通过，前后private bytes中位数70.9922/213.6289MiB，
增长142.6367MiB，仍超16MiB。源码/二进制哈希核对无变化；补充汇总
`run-7gvcdN/result.json`明确第二、三组NOT_RUN。不存在仍在运行的正式长测。

随后独立诊断记录JS堆、外部缓冲、V8各空间与Windows私有内存；报告为
`artifacts/r10-native-lifecycle-v3/memory-diagnosis.json`，脚本同目录mjs。
该诊断30轮、较短窗口且只在末尾强制GC，明确不能作为资格证据。
基线private70.965MiB/heapUsed37.183MiB；30轮静置后private143.480MiB/
heapUsed53.085MiB；诊断GC后private135.832MiB/heapUsed31.392MiB。
V8新生代空间由基线1MiB扩大到64MiB，诊断GC后降至2MiB；
总堆空间也由约104.973MiB降至35.984MiB，但Windows私有内存仍为135.832MiB。
这还包含未定位的宿主/分配器占用，不能把剩余私有内存全部归因于V8新生代。
因此剩余增长不能解释为同等大小的存活对象泄漏，也不能因为GC后存活堆下降
就宣布16MiB私有内存预算通过。两个已完成修复分别解决真实返回值引用保留和
重复转译，均保留；缓存未解决主要私有内存增长，不能再据此盲目重跑长测。

下一步应针对宿主分配峰值、隔离生命周期及受支持的宿主内存约束做可复现
诊断，量化候选方案后再运行三组正式验收。不得只给测试加GC/减小V8堆，
也不得放宽16MiB预算来取得通过；方案必须进入普通框架入口并验证性能影响。
P59-02仍IN_PROGRESS、R10仍1/15。以下RUNNING描述均为历史启动记录。

## 生命周期首组失败与有界转译缓存（2026-09-25）

v3首组`artifacts/r10-native-lifecycle-v3/run-zLNYN4/trial-0.json`已结束FAIL，
100轮状态/恢复/资源释放断言通过，但前后60秒private bytes中位数分别为
73.7227MiB和220.4883MiB，增长146.7656MiB，超过16MiB；第二、三组未运行。
此次失败不能由资源计数归零覆盖，保留所有样本，不调整阈值。

排查发现项目每次打开/恢复都重复transpileModule。新增进程级有界LRU，
仅缓存不可变JS输出字符串；键包含TypeScript版本、固定选项、源路径和内容
SHA256，最多128条/8MiB保守UTF-16收费，超大输出不驻留，错误不缓存。
不缓存AST/权限/源文档，原读取、预算、验证及读后修订检查继续执行。
这消除已确认的重复转译，不据此宣称它是全部内存增长来源。

缓存一致性、内容/文件名失效、条目和字节两种淘汰、错误重试与真实加载器
检查通过：`artifacts/r10-native-compiler-cache-v1/run-mUbsvh/result.json`。
普通项目与12进程代表负载通过，后者为
`artifacts/r10-native-access-work-v1/run-zpinyJ/result.json`；类型及lint通过。
独立31轮强制GC诊断最终堆37.257MiB、RSS155.656MiB，仍只是诊断，不是
private bytes预算资格，原记录为`artifacts/r10-native-lifecycle-v2/heap-diagnostic-cache.json`。

保持v3预期与预算重跑：`artifacts/r10-native-lifecycle-v3/run-7gvcdN`当前RUNNING。
执行器补齐加载器/编译缓存/投影相关源码哈希，并在失败报告保留最终中位数与
增长值，采样方法未改。P59-02继续IN_PROGRESS，R10保持1/15。
以下关闭结果修复及首次v3运行状态为历史记录。

## 修复关闭会话保留最后一次操作结果（2026-09-25）

v2长测的逐轮增长触发独立诊断，发现会话内部串行尾Promise使用catch，成功
分支仍保存最后操作结果。关闭后保留会话包装对象会间接保留checkpoint。
改为两个分支均返回undefined的内部尾Promise；调用者仍取得原result，
顺序、拒绝和关闭等待合同不变。没有增加强制GC或降低内存阈值。

独立31轮强制GC诊断的最终堆分别为48.880MiB（原实现）、39.012MiB（隔离
修复），此诊断不作为正式内存资格。WeakRef回归在保存的原实现上失败，
新实现三次通过：`artifacts/r10-native-session-retention-v1/run-DIHM5q/result.json`。
生命周期顺序/恢复测试和12进程代表负载通过，后者报告为
`artifacts/r10-native-access-work-v1/run-9oq91r/result.json`；定向类型及lint通过。

v2长测已因确认的结果保留问题中止，保留部分原始样本、旧源码快照和
`artifacts/r10-native-lifecycle-v2/run-E2V281/aborted.json`，不将部分样本判为正式
通过或失败。执行器原预热只覆盖单Tick，也不足以比较完整恢复链的稳态；
v3在基线前按10秒预热完整循环，100轮、三组、5秒静置、60秒前后窗口及
16MiB增长/768MiB稳态/1024MiB峰值阈值均未放宽。

v3正式执行目录：`artifacts/r10-native-lifecycle-v3/run-zLNYN4`，当前RUNNING。
启动保存source-hashes.json，结束核对防止混合修订；最终判定需所有三组报告。
当前P59-02仍未通过、R10仍1/15。以下v2启动记录为历史，不代表仍在运行。

## 生命周期与内存验收执行中（2026-09-25）

R10-NATIVE-LIFECYCLE-v2固定三组独立Node进程，每组100轮512对象/256活跃
原生世界打开、8Tick、checkpoint/restore、8Tick及关闭；每轮静置5秒，
前后各60秒Windows private bytes采样，沿用16MiB增长、768MiB稳态和
1024MiB峰值预算。关闭包装对象保留到组末，不强制GC；无GPU路径，
不宣称替代Player/资源/音频生命周期或P63浸泡。

客户端新增真实驻留计数（子进程、活动/排队请求、排队字节、响应缓冲和
定时器）；接收完成/关闭时清除已取消定时器引用。计数独立于累计work，
会话transportResidency提供副本。客户端定向测试验证运行中非零与关闭后
全部归零，类型检查通过。初次试运行误用debug宿主，已中止并保留
`artifacts/r10-native-lifecycle-v2/run-fz6J04/aborted.json`；不计验收。

release宿主已重建，正式执行目录为
`artifacts/r10-native-lifecycle-v2/run-E2V281`。启动时状态RUNNING；必须读取
实际进程终态及三组报告后才能判定，文件存在或本段文字不是通过证据。
目前P59-02和总资格均未更新为通过。

## 512对象代表负载工作量（2026-09-25）

R10-NATIVE-ACCESS-WORK-v1固定512对象、256活跃、每活跃对象每Tick读取8次
并写入一次，32Tick，三次重复；每次覆盖观察开/关和1/8Tick批次，共12个
独立原生进程。报告：`artifacts/r10-native-access-work-v1/run-rc0CpO/result.json`。
所有checkpoint与逐Tick回执精确相等；每进程只编译一次，每Tick仅返回256个
变更组件，普通请求字节数精确等于身份/输入封套，不携带项目或世界数据。
活跃对象updates=32，未活跃对象=0，其余字段保持预期。

观察开启时组件复制总数为512+256×32，对象记录与矩阵复制各为初始化512；
每Tick对象/矩阵增量为空、变换重算0。新增会话observationWork返回独立计数
副本，关闭后为null；这证明观察投影释放，不能替代进程/VM/内存生命周期验收。

18项原生组件测试重跑通过，包含关闭/跨世界视图失效、原子批量拒绝及禁用
QuickJS JSON.parse/stringify后单次/批量直接读写。绑定源码沿read_field_ref
到to_js_ref直接构造JS值；本轮没有用推导常量冒充宿主端JSON计数。
类型检查及oxlint通过。P59-02仍需完成100轮生命周期和内存证据整合；
当前没有将诊断工作量通过升级为参考硬件性能资格。

## 实际执行与传输计数（2026-09-25）

按R10-NATIVE-WORK-COUNTERS-v1冻结预期，advance回执返回执行实例累计
编译/模块实例化/回调调用计数，客户端在真实dispatch/receive点记录请求和
字节数。普通NativeProjectSession可读取独立副本，无新增请求内容缓存。
首次失败断言发现system_calls只统计成功回调，已移到实际调用之前；
失败工作可见但不影响权威回滚，精确重试沿用原回执。

5项会话测试、22项执行测试、客户端队列/错误/字节计数、项目生命周期检查通过。
3个真实进程共96个Tick，每Tick实际发送字节数等于标准身份/输入请求，
模块编译累计保持1；报告为
`artifacts/r10-native-work-counters-v1/run-2AS8En/result.json`。
9会话与3Player组合回归通过：
`artifacts/r10-native-composed-v1/run-hcSeu5/result.json`。
定向TypeScript和oxlint检查通过。没有将上述小夹具冒充代表负载的全部
工作计数或JSON读取、100轮生命周期/内存资格；P59-02保持IN_PROGRESS。

## P59-02 收口复核：当前修订与未补证据

2026-09-25，重新运行组合夹具，9次会话运行及3个独立Player进程通过；
1/8Tick批次、跨进程恢复、两系统写后读、事件、Prefab生成销毁、过期视图、
越权及失败Tick完整撤销结果一致。报告：
`artifacts/r10-native-composed-v1/run-RLvT6v/result.json`，含当前执行文件哈希。

正式验收仍未完成：普通Tick整项目传输、默认组件读取JSON往返及稳定修订编译
需要整合普通入口下可追溯的工作量证据；已有定向测试和源码检查不能自动替代
完整门禁。生命周期单次关闭/恢复通过不等于共同合同要求的100轮释放与内存预算。
测量v1只有2秒热身、5秒采样，不能作为标准时长测量；v2保留同规模负载，
切换显式/5与观察投影，采用三轮10秒热身/60秒采样，仍明确是RTT诊断。

v2运行报告：`artifacts/r10-native-measurement-v2/run-ZVljUr/result.json`。
三轮共26,833个样本，各轮P95为7.2893/7.2188/7.2048ms，正确性断言通过。
release二进制、脚本、输入和源码哈希已记录；没有捕获电源/背景CPU，
不据此宣布参考硬件资格或4ms模拟CPU预算通过。首次生成/5清单遗漏
builtin_components与prefabs，加载器拒绝后补为空数组；未放宽验证器或预期。

完整渲染属于P61-04；3D/mixed默认入口及最终独立包资格须在对应后续项验收。
它们不作为P59-02额外前置，也没有从R10总范围删除。下一步应补本项工作计数
与生命周期证据后判定，再推进P59-03调度隔离。当前仍为1/15。

## 最新进展：原生组件类型索引与有界查询

2026-09-25，R10-NATIVE-TYPED-QUERY-v1冻结后实现queryComponents，原生类型索引
在加载/恢复建立，在结构安全点与Tick撤销时只更新触及成员。字段写入和组件启停
不更新索引；返回稳定语义键，支持1..256项分页、排他排序游标、禁用成员和同对象
多个实例。已结束回调的查询函数拒绝调用，不向脚本泄露内部集合或存储句柄。

三项Rust定向测试通过：2048条混合记录中5条匹配，全类型查询访问5个候选，2项
分页访问3个候选；未知类型访问0个。工作计数输出和断言保存在
`artifacts/r10-native-typed-query-v1/rust-tests.txt`。与独立全量过滤快照对照了
结构提交、删除游标、回滚、恢复和关闭；验证了独立返回值、严格参数和过期作用域。
共享宿主库98通过、6项既有动画夹具ignored；随后限额转换整理后三项定向重跑通过。
新增代码Clippy警告已处理，保留lib.rs两条既有警告；定向TS类型与lint通过。

普通2048对象项目报告：`artifacts/r10-native-typed-query-v1/run-VdjMGZ/result.json`。
两个系统验证同回调旧成员、后续系统新成员、禁用成员保留、生成/删除、同类型多实例
及字段写入；新进程恢复后1/4Tick批次回执与完整checkpoint精确一致，三个独立
Player进程得到相同最终状态及逐Tick查询轨迹。报告包含源码、原生宿主和Player
二进制哈希。模板preview.8、安装SDK和原生玩法技能已同步，六种初始化组合通过
（`artifacts/p38-project-knowledge-NSPppz`）。

本项解决按类型筛选的全世界遍历，不宣称所有查询或最终性能资格已完成。
P59-02仍IN_PROGRESS，R10保持1/15。

## 最新进展：二维相机视图基底与真实呈现

2026-09-25，按 R10-NATIVE-CAMERA-AFFINE-v1 冻结预期接通显式 /5 相机完整二维
仿射视图。相机派生部件缓存逆基底，Canvas单帧选取一次视图，Player的普通与Sprite
GPU管线共用扩展后的相机uniform；UI基底保持单位矩阵。普通Player观察在非单位
相机基底时使用实际GPU路径。静态actor显示部件在连续相机变化中保持引用不变。

100%实测：`artifacts/r10-native-camera-affine-v1/run-eOmGvb/result.json`；
150%固定960×640逻辑画布（实际1440×960）：
`artifacts/r10-native-camera-affine-v1/run-2ubrOk/result.json`。
四个状态覆盖父非均匀缩放+子45度旋转、相机平移、反射及zoom；以独立解析投影
所得角点扫描Canvas与GPU图像，排除1.5像素边缘带后错误为0。实际鼠标中心命中、
形状外包围盒角拒绝；四个状态的Studio/Player权威快照和渲染载荷精确一致。
奇异相机返回明确诊断；Studio修正后恢复。源码及二进制哈希在各报告内，PNG已
直接从Canvas和GPU保存并人工查看；没有把这些定向图像作为全渲染资格。

检查时发现Schema遗漏原生矩阵，AI观察包围盒仍使用TRS，已补齐并加入Schema和
独立角点断言。首个Electron执行器有字符串转义错误而超时，修正并添加启动前
语法检查；150%初次窗口内容区多2个逻辑像素，随后固定画布尺寸并加入尺寸断言，
保留旧运行记录，未放宽像素阈值。

4项原生Player测试和独立逆矩阵测试通过。GPU混合管线、多采样及三个窗口尺寸
捕获通过（`forgepilot-msaa-73332-1790280345286192900` 临时输出）；组件启停、
原有仿射矩形/鼠标回归通过。定向TS类型、lint、P22 Schema合同检查通过；模板
preview.7的六种初始化组合通过（`artifacts/p38-project-knowledge-5Mw6uI`）。

P59-02仍IN_PROGRESS，R10仍1/15。3D、完整资源/画面及正式性能资格未验收；下方
历史记录的 /5 相机仅平移限制由本节更新，旧冻结夹具保留为当时的覆盖范围。

## 最新进展：组件启停贯穿存储、SDK、恢复及两端绘制

2026-09-25，R10-NATIVE-COMPONENT-ENABLED-v1 冻结后实现原生 enabled 记录，
QuickJS 严格布尔读写绑定、组件版本失效和 Tick 撤销。Prefab/结构创建保留标志；
同值重复写不产生撤销记录或增量。禁用 Transform2D 作为单位局部矩阵，形状/相机
不进入两端绘制；对象启停独立，全局系统与显式组件数据读取保持可用。

协议升级 native-session/5、Player 合同 native-player/2，旧版本拒绝测试通过。
执行修订绑定新增组件语义，旧执行修订快照不隐式恢复。Studio 在发布 /5 回执前
要求每个触及组件都有启停标记，缺失、错误类型、重复键、错误成员或不合法删除
标记均拒绝整批；此前合法 Tick 的暂存投影也不提前发布。

最新普通项目证据为 `artifacts/r10-native-component-enabled-v1/run-Yg50mi/result.json`：
禁用源组件和 Prefab 实例、形状/相机启停、父变换启停、空变化缓存、新进程恢复、
七个状态点的 Studio/Player checkpoint 与绘制载荷精确一致，6种非法批次原子拒绝。
4项新增 Rust 定向测试通过，覆盖权限、严格类型、过期作用域/视图、重复值、
Prefab 初始状态、后序系统失败撤销，以及子树计算次数3/0/3。原始输出保存在
`artifacts/r10-native-component-enabled-v1/rust-tests.txt`。共享宿主库在加入这些
测试前91通过、6项既有动画夹具ignored。Clippy新增代码无警告，保留 lib.rs 两项
既有警告（同目录 clippy.txt）；定向 TS 类型与 lint 通过。

既有投影、平面绘制、层级Prefab及原生Player回归通过；真实 Canvas/GPU/鼠标
仿射回归为 `artifacts/r10-native-affine-render-v1/run-b1RkDA/result.json`。
独立Player（无 Node PATH、三个进程、真实窗口）输出为
`artifacts/r10-native-player-v1/run-7QP9BY`。模板preview.6及其安装SDK同步，
6种初始化组合通过（`artifacts/p38-project-knowledge-MJU89w`）。

本次不代表性能资格、完整相机矩阵、3D或后续适配器完成。P59-02仍IN_PROGRESS，
R10保持1/15。下方历史章节的组件禁用限制由本节证据更新。

## 最新进展：Studio Canvas 与 Player GPU 仿射矩形绘制

2026-09-25，按 R10-NATIVE-AFFINE-RENDER-v1 冻结预期接通 native-project/5
普通观察会话及 Player 构建。两端消费 Rust 世界矩阵，以完整二维基底绘制矩形，
保留父子组合的剪切与反射；只在相关组件、对象状态或矩阵变化时更新缓存。
源 Scene 保留父关系，展平仅发生在派生显示列表。禁用子树不产生绘制对象，
隐藏只影响画面；相机仍限定平移与 zoom，非单位线性基底明确拒绝。

最新报告：`artifacts/r10-native-affine-render-v1/run-F3p7N7/result.json`。
普通项目的 Studio/Player 权威快照及绘制载荷精确一致。真实 Electron Canvas
与 Player GPU 均通过冻结菱形像素判据（排除边缘带后错误像素为0），移动和
隐藏检查通过；Player GPU 二维背景色已使用二维相机。Electron 实际鼠标输入
验证形状中心命中、包围盒内形状外点拒绝、隐藏后拒绝。输入测试仅在测试显示
载荷设置识别用 action，不据此宣称原生 UI 组件能力已实现。截图保存前另验证
合成帧位置，避免 Canvas 已更新但 capturePage 尚捕获上一帧的证据错位。

对象世界原先的画面拒绝预期保留在 v1；v2 更新为支持的对象模型可正常打开
画面和构建，报告 `artifacts/r10-native-object-world-v2/run-lZi87l/result.json`。
既有平面绘制定向检查、真实 Electron 平面输入回归、4项 Player 原生测试及
混合 GPU 管线/缩放捕获检查已通过。当前新增鼠标与截图断言重跑完整仿射夹具
通过；未重跑未受影响的全套产品测试。

这些证据不覆盖完整相机视图矩阵、禁用组件、完整2D/3D画面、资源生命周期或
最终性能资格。P59-02 保持 IN_PROGRESS，R10 仍为1/15；以下章节保留历史限制。

## 最新进展：Studio只读对象/矩阵投影

2026-09-25，R10-NATIVE-PRESENTATION-STATE-v1冻结后接通原生open/restore对象元数据及重建矩阵回执。NativeProjectSession观察会话安装原生状态；NativeWorldProjection将组件、成员、对象状态和矩阵作为同一回执批次验证/发布。Node不重新计算层级变换，只校验结构、父节点、环、有效标记、有限矩阵与成员完整性。恢复仍先校验输入组件投影，原生恢复成功后使用其矩阵回执；初始化的大映射不会留在每Tick身份记录中。

`scripts/check-r10-native-presentation-state.ts`通过，报告`artifacts/r10-native-presentation-state-v1/run-Aychb4/result.json`。8组非法回执批次均保持原组件、Tick、元数据、矩阵与复制计数；包括批次前段有效、后段非法以及前段重挂接影响后段父节点校验。514对象（其中512静态）的初始化复制各514条元数据/矩阵；随后单矩阵更新与空Tick后记录复制仍514、矩阵515，组件复制仍1。观察返回值及原回执修改不影响缓存。真实原生进程验证初始父子矩阵、移动、跨进程恢复、继承隐藏及子树删除。

旧对象投影完整定向回归、原生变换进程回归和传输测试通过。TS类型与lint通过；Clippy新增部分无警告，保留既有2项。本次接通的是绘制前的数据消费层，Canvas/GPU与Player尚未消费完整仿射矩阵；v5画面入口仍明确拒绝，不把数据投影验收等同于画面验收。P59-02保持IN_PROGRESS，R10保持1/15。

## 最新进展：原生二维层级变换与增量回执

2026-09-25，按R10-NATIVE-TRANSFORM2D-v1冻结约定实现原生仿射矩阵缓存。六元矩阵采用列向量、角度制逆时针旋转，world=parent×local；保留非均匀缩放与子旋转组合产生的剪切。缺少Transform的对象使用单位局部矩阵。缓存属于ResidentComponents，初始化/恢复从权威组件和父子关系重建，checkpoint不存派生矩阵。

Tick提交前先暂存并验证受影响矩阵，全部有效后与世界提交。重复Transform或非有限矩阵拒绝，并回滚组件、对象状态、系统状态等本Tick修改；变换缓存保持原值。仅变换字段、成员或父关系变化触发相关子树计算；重复值、空Tick、只改显隐无矩阵重算。结构删除发布对应ID的null增量。open/restore回执提供初始化矩阵快照，普通Tick使用transforms2d增量及transform_computations计数。对象模型修订升级为native-object-world/2-transform2d/1，旧对象模型执行修订不隐式恢复；checkpoint数据格式仍v4。

4项定向Rust测试通过：剪切及位置黄金值、局部失效/重挂接/移除组件/删除、1024层迭代链、提交失败回滚及恢复，以及32轮与独立3×3参考矩阵比较。加入最后一个参考测试前共享宿主库90通过、6项既有动画夹具ignored；随后4项变换测试通过。进程重放及传输回归通过，Clippy新增代码无警告（保留既有2项），TS类型与lint通过。

真实磁盘/进程报告：`artifacts/r10-native-transform2d-v1/run-CSVDXr/result.json`。四Tick重算次数为2、0、1、0；无关静态对象不出现在变换增量，新进程恢复后增量和权威快照完全一致。Prefab与对象世界磁盘回归亦通过。本进展尚未完成Studio/Player的矩阵消费，也不代表P60空间查询或性能资格完成；当前画面入口仍明确拒绝v5。P59-02保持IN_PROGRESS，R10保持1/15。

## 最新进展：Prefab层级与对象状态

2026-09-25，R10-NATIVE-PREFAB-HIERARCHY-v1冻结后实现native-registry/2。native-project/5从Prefab源文件编译完整对象状态，加载时校验并按父节点优先排序；实例化重映射父ID，与组件同一结构事务提交，保留名称、排序、启用及可见标记。旧/1目录保持原格式并拒绝混入元数据；未启用对象模型的世界明确拒绝实例化新目录。排序、源解析和层级校验发生在加载时，不在每Tick重新执行。

普通磁盘项目的两实例创建、状态隔离、隐藏/禁用继承、乱序源层级、跨进程恢复、子树删除和旧清单拒绝通过，原始报告`artifacts/r10-native-prefab-hierarchy-v1/run-cnJgTP/result.json`包含源及二进制哈希。对象世界磁盘回归通过，输出`artifacts/r10-native-object-world-v1/run-BfMrdt/result.json`。共享宿主库86项通过、6项既有动画夹具ignored；此后加入后续子对象冲突检查，5项层级Prefab定向测试全部通过，确认冲突时保留之前合法排队的对象且无半个实例。新增代码Clippy无警告，保留既有两项；TS类型与lint通过。

此进展仍属无头运行。父子变换、Studio/Player对象状态消费及组件启停待完成，不将暂时拒绝画面视为最终交付，也不计入正式性能资格。P59-02保持IN_PROGRESS，R10保持1/15。

## 最新进展：对象状态接入SDK、进程与恢复

2026-09-25，按R10-NATIVE-OBJECT-WORLD-v1.json接通ResidentComponents、结构安全点、QuickJS直接绑定、增量回执及checkpoint。显式native-project/5携带源对象状态；readObject返回独立值，writeObjectState替换局部状态并在回调退出时可见，组件字段仍立即可见。对象生成、子树销毁和元数据共享Tick回滚；子树写入逐对象检查命名空间。系统仍是全局系统，禁用对象不自动停掉系统回调。

新模型checkpoint v4保存局部/派生状态与版本，恢复重建索引并检查派生标记；旧模型保持v3。模型身份进入执行修订，进程restore明确核对源模型。安装SDK以可选方法声明版本限制，旧上下文不会伪装提供新API。

3项Rust对象世界事务测试通过；磁盘项目检查`node scripts/check-r10-native-object-world.ts`通过，报告位于`artifacts/r10-native-object-world-v1/run-uYOhfR/result.json`。覆盖三层继承、同回调读旧元数据/立即读新字段、独立返回值、损坏恢复拒绝且原状态不变、新进程完全一致的增量和快照、子树销毁、源码修订冲突、非法父节点及环拒绝。三对象继承变更仅携带一个实际写入组件，空Tick元数据增量为空。进程重放/传输回归通过；定向TS类型与lint通过；Player cargo check通过。Clippy新增部分无警告，保留既有lib.rs两项警告；Player保留既有探针dead_code警告。

这是无头运行闭环。Studio渲染、Player准备和嵌入入口暂以`NATIVE_OBJECT_RENDER_UNSUPPORTED`明确拒绝新模型，不能把层级偷偷展平。父子变换、画面消费、Prefab层级元数据及完整能力/性能资格仍待实现。P59-02保持IN_PROGRESS，R10保持1/15。

## 前序进展：原生层级索引与对象状态事务

2026-09-25，冻结预期R10-NATIVE-OBJECT-GRAPH-v1.json。新增Rust ObjectGraph底层模块，持有稳定ID、父子索引、局部名称/排序/启用/可见标记，以及派生的有效启用/可见状态和版本。有效启用按祖先继承；隐藏不停止启用状态，禁用则同时停止可见性。加载以迭代拓扑遍历验证父节点与环，重挂接先验证祖先链，销毁返回按ID排序的完整子树，调用者后续须逐对象检查授权。

状态更新只暂存受影响节点，先检查所有版本上限再提交；无变化调用不传播、不保留撤销记录。父子继承相同的分支停止继续传播；独立静态分支不重算。回调批次内后续命令失败时回退该批次并保留本Tick前序成功工作；最终Tick回滚恢复最早的记录、成员、父子边和版本，重复修改同节点只保存一次。显式snapshot才复制整个索引。

定向检查覆盖三层对象及独立分支、4096层无递归链、128对象混合标记与全量参考计算、重挂接/删子树/重建后精确回滚、后续循环命令导致批次原子拒绝、版本溢出、缺父节点及无效身份/元数据。状态传播计数可区分无变化0次、三层子树3次和4096层4096次；这是工作量检查，不是硬件性能资格。结果记录artifacts/r10-native-object-graph-v1/result.json。

本模块尚未接入ResidentComponents的结构安全点、公开SDK、checkpoint/增量协议、Studio或Player消费；现有项目入口继续明确拒绝层级，不宣称新建游戏已能使用此能力。下一步需版本化这些入口与适配器，不能只移除加载器拒绝而丢弃语义。P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：原生Prefab目录与安全点实例化

2026-09-25，预期R10-NATIVE-PREFAB-v1.json，组合夹具扩展为R10-NATIVE-COMPOSED-v3.json。引擎现在持有版本化的不可变类型化Prefab目录；native-project/4准备阶段加载源文档，路径与哈希沿用受限项目读取器，native-registry/1校验类型、容量、身份与根对象后绑定执行修订。SDK instantiatePrefab调用原有原子结构队列，整组实例在回调结束处提交；提前检查剩余操作容量，不为确定会超限的请求复制组件。返回ID映射在排队前分配，避免返回值分配失败后遗留待提交变更。

5项原生Prefab检查通过：实例独立、下一系统可见、稳定映射、过期句柄/越权/非法ID/缺目录拒绝、目录版本冲突、整Tick撤销、128组双对象填满256操作预算、超限保留已接受操作，以及后一个对象冲突时不部分排队。共享宿主库在新增最后一个冲突检查前为72通过、6项既有动画夹具ignored；之后5项Prefab检查再次通过。Clippy新增代码无警告，保留旧lib.rs两条警告。

真实组合链在Tick 0实例化、Tick 15销毁，Tick 20在新进程恢复后再次实例化、Tick 30销毁；9次会话及3个Player进程最终checkpoint一致，每个Player模块编译1次。修改源Prefab后的恢复以SDK_REVISION_CONFLICT拒绝且当前checkpoint不变，源层级和旧manifest附带prefabs字段明确拒绝。默认模板、strict TypeScript及oxlint回归通过。证据artifacts/r10-native-composed-v1/run-EmI7J8/result.json及artifacts/r10-native-prefab-v1/result.json。

当前仅平面启用可见对象组，不复制编辑器名称/锁定/排序元数据；层级及启停/可见性运行语义未完成。它补上运行时按Prefab ID实例化，不能据此宣称完整B01或P59-02通过。R10仍1/15。

## 最新进展：同项目组合执行与Player一致性

2026-09-25，预期R10-NATIVE-COMPOSED-v1.json，后扩展v2增加平面Prefab实例而不放宽原断言。新增普通empty-2d项目夹具，通过共享场景/组件命令创作相机、形状及自定义计数组件，玩法源文件使用生成SDK声明通过严格类型检查。两个系统组合字段/批量读写、跨系统写后读、下一Tick事件、随机和系统状态，并在Tick 0生成、Tick 15销毁类型化对象；下一系统检查结构安全点可见性。额外覆盖写后旧视图失效、事件回调上下文不能被固定更新复用，以及越权写入无副作用。

固定种子7、32Tick，Tick 0输入2、Tick 4归零。三轮分别以单Tick、8Tick和Tick 16新进程恢复执行，共9次完整运行，逐Tick增量与完整checkpoint精确相同；生产者状态32、消费者收到31个事件、pending事件载荷31、随机状态符合独立LCG计算，形状终点x=31。普通构建服务产出Player，再用3个独立进程执行同输入，checkpoint与会话精确一致，每次模块编译1、回调95。

注入Tick 17异常后，该Tick无提交增量，组件、随机、事件、系统状态及Tick的完整checkpoint与调用前一致；错误码SDK_SYSTEM_FAILED，定位scripts/gameplay.ts及native-suite:consumer。证据artifacts/r10-native-composed-v1/result.json及run-0uAoTO，最新运行目录也保存完整结果，包含增量、checkpoint、Player结果和源/二进制哈希。定向strict TypeScript/oxlint通过。

v2同时通过普通prefab.create/instantiate创建平面实例。原生模板2.0.0-preview.2接入引擎所有的core:metadata与core:prefab-instance Schema；实例所有组件字段在执行、跨进程恢复与Player中保持一致。此前模板不接纳来源组件而无法启动的问题已修复。播放消费Scene中已展开数据，不进行Prefab文件重读或再次展开；运行时按Prefab ID实例化、层级实例仍未实现，不能据此称Prefab能力完整。

此夹具补强组合正确性，不等于P59-02全部通过，也不是性能资格。B01仍声明层级/Prefab等运行世界语义，不能仅因基础读写成功就省略；P60/P61/P63分别承担增量空间、完整画面与最终硬件资格，不将其全部提前作为本夹具的条件。P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：默认2D模板与AI SDK发现

2026-09-25，冻结预期R10-NATIVE-TEMPLATE-v1.json。普通empty-2d创建现在选择native-project/3，生成原生SDK声明、数值输入动作和对应技能；显式legacy-v1及既有项目保留旧合同，3D/mixed默认迁移仍待完成。模板覆盖逐文件声明并记录血缘，删除原生清单不会触发旧后端回退。原生v3使用引擎内置组件描述与项目自定义描述组合；未实现builtin、重复选择，以及冒用任何已注册引擎类型的自定义描述均拒绝。

普通场景命令创建相机、形状与自定义组件，生成声明参与严格TypeScript检查；真实原生输入驱动对象和自定义状态，Doctor、保存重开、启动场景切换的原子清单同步及普通Player构建验证通过。MCP script.api现在依据项目运行时返回引擎安装位置的声明，并报告backend、哈希及项目副本是否一致；真实MCP进程验证原生/旧版选择、被篡改副本检测及原生清单删除后的版本保持。

证据：artifacts/r10-native-template-v1/result.json，最新运行run-m9fQQc。模板初始化6种源码/迁移位置组合通过，定向strict TypeScript与oxlint通过。历史P18及原生Player回归已在模板迁移时通过。Studio打包脚本补入native-runtime.exe，语法检查通过；本次没有运行完整打包或安装验证，不据此声明安装包可用。默认模板仅证明已实现的平面2D入口，完整Scene/3D/资源能力、调度隔离、AI全流程及性能资格仍待完成，P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：普通构建链与独立Player原生消费

2026-09-25，预期R10-NATIVE-PLAYER-v1.json。新增共享Rust NativeProgram/ProgramSystem/registry合同，进程宿主与嵌入Player采用相同类型声明和输入声明修订。Player直接持有NativeExecution，不启动Node或外部原生运行进程；普通Tick只执行原生SDK并消费组件/成员增量，不重新提交Scene、模块或编译代码。模块实例局部状态规则仍遵守SDK合同。

StudioGameBuildService发现原生项目清单后，使用同一prepareNativeProjectDefinition输出编译程序。新包外层player-package版本2.0.0，内含native-player/1；旧版1.0.0包继续走显式旧运行时，新包在旧Player中会因版本不支持被拒绝。原生字段显式null、错误版本或无效程序均不回退旧脚本。入口Scene、60Hz及输入绑定与原生声明必须一致；包中VM预算为256MiB、栈1MiB，与NativeExecution固定限制一致，Player拒绝不同预算或Tick率。当前只接受已实现的平面2D渲染子集，缺失适配明确拒绝；未将默认新项目全部迁移到该路径。

原生Player维护派生显示缓存，仅重转受影响对象；画面未变时live Player只更新帧头Tick/sequence，不重建显示列表。画面有变化时仍组装完整显示列表。系统状态、输入、随机与组件留在Rust常驻世界；只有显式observe-runtime输出checkpoint。每个新Player会话使用随机语义身份。未绑定键鼠不再制造未声明动作；已声明动作仍校验，不吞掉非法命令。独立观察目前只支持ticks和带Tick的inputs，旧调试/恢复参数明确拒绝。

实际验证：普通构建服务产出开发包，将exe和player-package.json复制到仓库外临时目录，PATH仅保留Windows System32；三个独立进程输入move=1持续两Tick并释放后均为x=2，checkpoint与Studio NativeProjectSession精确一致，派生画面按既有1e-12数值归一化后相等。三个会话身份不同，模块编译均1次，三对象初始转换3次，移动两次总转换5次；空输入三Tick转换仍3次。错误版本、显式null、预算/Tick率不匹配及未知动作均退出失败。另由普通构建服务创建旧版1.0.0空项目包，经同一Player旧运行时验证completed，保留旧入口。真实Player窗口完成3Tick/3帧并截图，人工观察到形状和位置正确。

Rust定向测试还经PlayerApp::step验证同一常驻host、多Tick持续输入、松键停止、零旧host创建、缓存复用和未知输入不改变checkpoint；既有键盘路由检查通过。共享script-host库68通过、0失败、6项既有动画夹具ignored，原生磁盘项目及Studio/MCP控制回归通过。定向TypeScript/oxlint通过；新native_player/native_program模块无Clippy警告，Player其余模块仍有既有警告，未以此报告全项目零警告。证据artifacts/r10-native-player-v1/result.json、clippy-output.txt及run目录下截图；开发构建只服务本地验证，没有发布或替换活动客户端。

限制：当前Player仍在窗口线程同步推进模拟，P59-03隔离尚未完成；默认模板、父子/启停语义及完整资源/3D/动画/音频/UI未接通。真实截图显示Player与Electron颜色呈现有差异，虽然数值投影一致，P61画面资格仍未通过。隔离目录/PATH检查不等于P63干净机器、独立交付或固定硬件性能资格。P59-02保持IN_PROGRESS，R10仍1/15。


## 最新进展：Scene元数据与已展开实例

2026-09-25，预期R10-NATIVE-SCENE-METADATA-v1.json。对照Scene schema及prefab.instantiate实际实现，原生加载器补齐源元数据校验：语义ID、名称长度、非负整数顺序、布尔标记、对象唯一性及对象内组件身份唯一性。保持跨对象同组件实例ID合法。非法元数据在原生进程启动前拒绝。

visible=false现在保留组件及玩法执行，渲染投影保留隐藏标记；locked是编辑器约束，不禁止脚本的已授权写入。prefab字段是编辑阶段已展开对象的来源，验证为项目内路径，但不在播放时读取或再次实例化；实例实际组件仍经原生类型Schema校验。源Scene字节仍进入项目修订，初始化及checkpoint恢复均使用该修订的元数据。父子变换、disabled对象/组件暂时继续明确拒绝，没有将不支持语义静默丢掉。

check-r10-native-scene-metadata经真实NativeProjectSession验证隐藏锁定actor输入后x=1、持续输入x=2、恢复x=1且隐藏状态不丢，空Tick显示缓存原样复用；16种非法/未支持变体逐一断言错误码。check-r10-native-render-electron增设(4,2)的隐藏洋红形状，实际画布按键前后该颜色像素均为0，原有角色40像素位移、静态形状不变及松键停止继续通过。项目加载、增量画面回归及定向strict TypeScript/oxlint通过。证据artifacts/r10-native-scene-metadata-v1/result.json及r10-native-render-v1/electron-result.json。

这补齐了源元数据的部分消费语义，不宣称动态显隐/启停SDK、父子变换、默认新模板或Player完成；P59-02继续IN_PROGRESS，R10仍1/15。


## 最新进展：原生平面2D画面消费与实际Electron输入

2026-09-25，冻结预期见R10-NATIVE-RENDER-BRIDGE-v1.json。NativeProjectSession的render:true开启只读增量观察和NativeRenderProjection；Studio原生控制发布带会话身份、generation、sequence、Tick的画面。支持平面2D变换、形状、相机。只转换变化的渲染对象，未变化部分使用不可变缓存；空Tick或仅自定义玩法数据变化不会重新转换。对象/组件增删同步成员索引，渲染ID由对象和组件实例ID共同派生，避免跨对象同名实例碰撞。恢复成功后交换新投影；不支持的渲染类型报告诊断并隐藏帧，修正后可恢复。

Workbench的原生会话不再用编辑器源场景冒充缺失的运行画面。当前转换仍复用现有单对象投影器，画面变化时仍组装完整显示列表；这不是最终增量渲染协议，也不代表P61或固定硬件性能资格通过。无头默认不创建渲染投影。

中立夹具fixtures/r10/native-render-2d使用独立native-components.json声明原生完整类型，避免覆盖项目自定义组件表；输入动作文件采用项目1.0.0协议。check-r10-native-render验证缓存身份、不可变性、空Tick/玩法写入零转换、同名实例隔离、结构增删、错误恢复、真实原生输入和checkpoint恢复。check-r10-native-render-electron生成隔离项目，经StudioCommandRegistry加载原生会话，实际EngineViewport绘制；Electron真实ArrowRight按下/松开输入使角色移动1世界单位，在1280×720、DPR1画布上精确平移40像素，静态形状像素不变，松开后停止。人工检查after.png与像素断言一致。

这是实际Electron视口组件、Studio注册表、原生进程的连接验证；测试HTTP适配承接输入，资源变更订阅为空实现，因为夹具不含外部资源。没有覆盖完整Workbench/preload交互、3D、资源、动画、默认模板或Player。初次夹具注册表冲突、测试脚本转义和宿主DPR假设问题已修正；失败运行目录保留，不计通过。原生投影、项目加载、生命周期、Studio/MCP控制回归、定向strict TypeScript和oxlint通过。证据artifacts/r10-native-render-v1/frames.json与electron-result.json。P59-02仍IN_PROGRESS，R10仍1/15。


## 最新进展：Studio与MCP原生会话控制接入

2026-09-25，预期R10-NATIVE-STUDIO-CONTROL-v1.json。StudioCommandRegistry发现scripts/native-runtime.json后，将现有runtime.start/pause/resume/step_tick/advance_ticks/restart/stop/input/read_trace命令接到NativeStudioRuntime及同一NativeProjectSession；原生清单无效时不回退旧运行时。旧项目保留原入口。宿主路径由应用组合选定，默认使用现有script-host旁的native-runtime二进制；没有替换或重启活动客户端。

原生控制层仅编排会话和输入，玩法仍由Rust执行。一次最多8个有序Tick，至多一个推进请求在途；连续播放逐Tick推进，往返超过60Hz预算报告明确诊断，不跳权威Tick。现有数值输入命令按原生声明映射number或boolean；每帧最多256动作，总队列1024动作，目标限于接下来64个未派发Tick，已提交前缀才消费对应输入。向量输入、失焦释放及正式慢负载调度资格仍待P59-03接通和验证。初始注入commands/inputs、旧重放/测试/断点与帧捕获等未接入操作明确拒绝，不忽略参数。

停止、重启和工作区释放会关闭旧原生进程，取消正在打开的候选会话，并以generation拒绝旧结果回写。MCP runtime.stop已改为等待异步停止；MCP stdin关闭时释放注册表，避免常驻原生会话遗留。runtime.read_trace提供会话身份、宿主PID及按需组件观察；原生脚本失败携带系统ID和源文件诊断。stateHash保持null，没有用每Tick全世界哈希增加隐性成本。

真实生成项目经Studio注册表验证输入后位置2/6、暂停/连续播放/单步/有界推进、重启新身份及种子保留、冲突拒绝、输入容量、并发启动、打开取消、执行中取消和进程退出。实际stdio MCP验证run/pause/read_trace/stop与连接关闭释放。异常脚本诊断指向scripts/movement.ts与fixture:movement；测试曾误写期望系统ID为system:movement，核对清单后修正测试，失败输出保留。旧版P18运行回归、原生生命周期和增量投影回归、定向strict TypeScript与oxlint通过。证据artifacts/r10-native-studio-control-v1。

这项控制层证据本身不含画面验收；后续平面2D画面进展见上节。默认新项目模板和独立Player未接通；完整Scene语义、调度和性能资格继续开发。P59-02仍IN_PROGRESS，R10保持1/15。

## 最新进展：按需增量观察投影

2026-09-25，预期R10-NATIVE-PROJECTION-v1.json。NativeProjectSession在open显式指定observe:true时建立只读派生投影；普通advance只将原生已提交组件/对象增量应用到投影，observe按稳定组件ID返回带session/revision/Tick的独立值，不发进程请求、不导出checkpoint。没有观察消费者时不建立投影，保持无头执行不承担观察复制成本。玩法与权威状态仍在Rust，投影不回送为Tick输入。

投影使用组件地址索引与对象成员计数，只暂存变化项。整批回执先在覆盖层校验，后段无效不部分发布；重复项、组件/类型不匹配、越序Tick、悬空组件、非法值及容量超限拒绝。读取至多256组件、合计1MiB保守数据计费。恢复先准备候选投影，原生恢复成功且Tick匹配才交换；失败保持旧观察。关闭释放投影。执行失败只发布已提交前缀，并标记failed。

验证覆盖512对象单组件更新复制计数+1、空Tick+0、坏回执整批原子拒绝、结构变更、返回值/回执隔离和观察预算。真实磁盘项目验证连续推进、恢复新身份、坏修订恢复拒绝；结构脚本创建typed组件与空对象、销毁组件对象，并在后续Tick修改/销毁后抛错，观察保持已提交前缀且与checkpoint一致。既有生命周期及CLI回归通过；定向typecheck/oxlint通过。证据artifacts/r10-native-projection-v1。

这接通了原生会话到观察数据的消费链，尚未将Studio播放按钮、渲染投影或独立Player改用该会话。正式性能资格NOT_RUN，完整项目语义与默认入口继续开发，P59-02保持IN_PROGRESS，R10为1/15。

## 最新进展：脚本批量读写入口

2026-09-25，预期R10-NATIVE-BATCH-v1.json。脚本SDK新增readBatch/writeBatch，复用原生索引、视图校验和原子写集合；不经JSON文本。最多256项，请求受已有64KiB/4096节点限制，读取总结果保守计费最多1MiB，超限整批拒绝；结果按请求顺序、重复项分别复制。读失败和写失败提供操作索引及已解析语义ID。请求getter执行期间不借用世界，随后再次验证作用域；getter主动调用SDK产生的独立副作用不承诺由外层批次回滚。

普通磁盘项目movement夹具已改用批量接口，真实宿主8Tick位移16、请求重试、输入类型拒绝、并发顺序、checkpoint恢复、新身份、关闭及CLI回归通过。Rust新增批量顺序、后段越权/Schema/字段失败原子性、嵌套值隔离、请求/结果预算、作用域失效和getter重入检查；执行器24Tick批量/单字段增量相等，失败Tick恢复原值。68项库测试通过，6项旧外部夹具ignored，真实进程重放与传输各1项通过。Clippy仅lib.rs原有两条警告。证据artifacts/r10-native-batch-v1。

扩展后的SDK执行修订明确变化，旧修订快照不隐式恢复。批量入口不代表默认预览/Player已切换，也不构成功能或性能总体验收；P59-02仍IN_PROGRESS，R10保持1/15。

## 最新进展：组件读取去除中间深复制与短时测量

2026-09-25，冻结诊断夹具R10-NATIVE-MEASUREMENT-v1.json，通过NativeProjectSession、常驻客户端和release原生进程执行512对象、256活跃对象、每活跃对象每Tick八次完整组件读取及一次写入。三轮各热身2秒、采样5秒，每请求一个Tick；保留全部往返样本、进程身份、冷加载耗时与哈希。每Tick检查256项组件增量，结束检查活跃对象更新次数等于Tick、静态对象保持0。

组件绑定现在从通过视图有效性检查的不可变Rust引用直接构造独立JS值，省去中间serde_json树深复制。公开Rust read仍返回独立值；脚本无法访问内部引用。继续使用无原型对象及数组自身数据属性，保留越权、失效和污染原型检查。新增嵌套对象经readField/readView修改后原存储不变的回归断言。

同一诊断夹具优化前后三轮单Tick往返中位数分别为5.98–6.32ms与5.22–5.40ms，P95分别为6.48–6.84ms与5.76–6.16ms。原始结果及旧源码保留在artifacts/r10-native-measurement-v1/before，优化后结果在同目录result.json。RTT包含进程通信、编码和客户端处理，不是模拟CPU耗时；后台负载与电源未采集，短测不具备参考档案资格。该夹具数据与旧TS基线不同，不据此声明相对旧引擎的加速倍数。

优化后65项Rust库测试通过、6项旧外部夹具ignored；真实进程重放及传输各通过1项。扩充隔离断言后14项组件测试通过并保存原始输出，Clippy仅保留lib.rs原有两条警告。P59-02仍IN_PROGRESS，完整Scene语义、默认Studio/Player入口及正式性能资格尚未完成；R10保持1/15。

## 最新进展：项目动作类型声明

2026-09-25，预期R10-NATIVE-INPUT-SCHEMA-v1.json。原生项目清单升级native-project/2，必须提供input_actions映射，语义ID声明boolean/number/vec2/vec3，最多256项；旧清单明确拒绝。进程协议升级native-session/4，open/restore携带声明。Rust在advance进入会话前校验所有帧的动作归属、值形状及pressed=true/released=false语义，未知动作或类型错误返回SDK_INPUT_DECLARATION；已有有限数值、帧数及容量校验继续执行。

输入声明的有序内容哈希与项目/组件注册表修订组合，进入执行身份；即使调用方传入相同project_revision，改变声明也会使旧快照恢复冲突。恢复先核对持久输入的动作和形状，再使用执行器的完整值/预算校验；失败不替换现有会话。清单文件内容也已进入磁盘项目修订。

库65通过、0失败、6项既有夹具ignored；Rust真实进程回归通过。新增声明测试覆盖按键阶段、数值、向量长度和未知动作；项目会话实测未声明动作和错误类型在Tick0拒绝，随后合法输入仍可推进；磁盘项目测试验证只改变动作声明时恢复拒绝。定向typecheck/oxlint通过，新增Rust模块及二进制Clippy无警告，旧库2条警告保留。证据artifacts/r10-native-input-schema-v1。

旧游戏仅含bindings的输入文件未被伪装为类型声明，也没有自动推断迁移。键盘/手柄采集、失焦释放及输入排队调度仍待后续适配；完整项目语义与默认Studio/Player入口未完成，P59-02仍IN_PROGRESS，R10为1/15。

## 最新进展：项目会话生命周期与CLI入口

2026-09-25，预期R10-NATIVE-LIFECYCLE-v1.json。NativeProjectSession组合磁盘加载器与常驻客户端，统一管理会话身份、请求序号、Tick、快照恢复及关闭。advance先检查有界输入并复制，串行派发时才读取最新Tick/序号，避免并发调用使用同一预期Tick。项目会话最多排队16操作；底层继续执行字节/响应/进程预算。执行失败回执记录已提交前缀并阻止后续推进，允许显式恢复；恢复重新准备项目内容并按现有修订合同拒绝不兼容快照。关闭立即取消进程及待处理请求，等待真实close和已排队操作终结。

projectctl新增显式native-run入口：`npm run project -- native-run fixtures/r10/native-project 9`，使用同一项目会话层，批量推进最多8Tick，最终显式导出一次checkpoint并释放进程。CLI限定1..10000Tick；宿主路径来自应用组合的bin/debug/release候选。该入口要求已有native-runtime构建，没有发布、安装或替换用户客户端。

真实测试覆盖同时提交两批获得连续Tick/序号、存档后推进再恢复、恢复新身份/序号从0开始、输入持续状态、非法NaN提前拒绝、关闭待处理操作及关闭后拒绝；CLI实际进程输出Tick9快照。定向typecheck/oxlint通过，证据artifacts/r10-native-lifecycle-v1。当前typecheck针对新增会话及测试依赖，projectctl由实际运行和lint覆盖，不宣称全仓类型检查。

已有doctor命令仍保留；native-run为显式新SDK无头入口，并非Studio预览/Player默认切换。完整Scene语义、行为与内建能力及默认产品运行仍待接通，P59-02保持IN_PROGRESS，R10为1/15。

## 最新进展：Studio常驻进程适配器

2026-09-25，预期R10-NATIVE-CLIENT-v1.json。NativeRuntimeClient由应用组合层传入宿主路径，长期持有进程并串行发送native-session/3请求；调用方可排队，默认至多16个未完成请求、256MiB总排队编码字节和单响应字节，每在途请求30秒期限。输入序列化在调用时完成，防止排队后调用方修改对象改变请求。响应累计按字节计量，不用无界readline收集。stderr累计64KiB上限；宿主只继承必要系统环境。

结构化业务错误只拒绝对应请求，连接继续可用；启动失败、异常退出、超时、写入错误、畸形/超限/未请求响应及dispose使所有在途/排队Promise终结，并终止进程。closed在实际进程close后完成，不能把已请求取消当成已释放。超时说明执行结果可能未知，不自动重发有副作用请求。此前磁盘项目检查已改用这个共享适配器，移除测试专用输送循环。

验证覆盖并发队列顺序、业务拒绝后继续、畸形与超大响应、超时、退出、启动路径不存在、队列数量/字节拒绝、dispose及关闭后拒绝。测试故障使用独立Node子进程；磁盘游戏计算仍由真实Rust宿主执行，8Tick位移16与重试/修订拒绝回归通过。定向typecheck与oxlint通过，证据artifacts/r10-native-client-v1。

此适配器尚未接入默认预览/Player产品生命周期，也不代表窗口输入响应或P59-03调度已达标。仍须接齐完整项目语义、默认入口及性能验收，R10为1/15。

## 最新进展：项目内容修订绑定

2026-09-25，预期R10-NATIVE-PROJECT-REVISION-v1.json。prepareNativeProject记录实际读取的native清单、Scene、注册表和脚本的路径/字节SHA256，以确定性路径排序生成project_revision。编译后重新读取同一依赖集；若已观察的内容或realpath改变，返回NATIVE_PROJECT_CHANGED。该复核能拒绝已观察到的混合修订，不是文件系统原子快照；并发文件替换的故障注入仍待覆盖。

进程协议升级native-session/3，open/restore必须携带64位小写十六进制project_revision。ComponentSchemas在open边界把该项目修订与注册表内容修订合成可信校验器身份，继而进入既有执行修订与快照冲突校验。普通Tick不读文件或重算项目哈希。直接库调用仍允许纯内存夹具，正式进程入口不允许省略项目修订。

验证：不变文件重复准备得到相同修订；修改Scene初始字段或脚本内容改变修订；保持代码和Schema而改变项目修订，旧快照恢复拒绝且旧世界不变；非法哈希拒绝。库64通过、0失败、6项既有夹具ignored，Rust进程回归与TS磁盘项目检查通过，定向typecheck/oxlint通过，Clippy仅旧库2条警告。证据artifacts/r10-native-project-revision-v1。

加载依赖闭包目前仅限该原生清单引用文件，尚非所有游戏资源/场景修订合同。层级、行为、内建能力、输入映射及默认产品入口仍待推进，P59-02保持IN_PROGRESS，R10为1/15。

## 最新进展：磁盘项目加载适配

2026-09-25，预期R10-NATIVE-PROJECT-v1.json。prepareNativeProject从显式scripts/native-runtime.json读取native-project/1清单，引用既有Scene和组件注册表文档，保留对象、组件实例ID及类型，并将声明的TypeScript模块编译为CommonJS；系统按清单顺序携带写权限。源文件路径进入模块诊断。这里只进行TS语法编译诊断，不将transpileModule声称为全项目语义类型检查。

加载器限制清单/Scene/注册表/脚本字节，检查词法及realpath目录边界，拒绝未知清单字段。当前原生执行器尚无层级、禁用和prefab语义，因此这些Scene配置明确拒绝，不能静默移除后声称完整加载。该适配是显式SDK迁移入口，旧runtime.json不会被自动送入SDK v2，也没有切换默认产品入口。

新增中立磁盘夹具fixtures/r10/native-project，包含Scene、注册表、native清单和真实TS系统。检查脚本准备磁盘项目并启动native-runtime，输入move=2后连续8Tick字段x=16，精确重试不重复移动，空对象保留；层级配置、越界路径和脚本语法错误拒绝。定向TS类型检查、oxlint及真实进程检查通过。证据artifacts/r10-native-project-v1。

仍需统一项目修订/加载快照、补齐内建组件与行为生命周期、输入声明映射，接入正式Studio/Player启动链。此计算夹具不是完整游戏交付，P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：按Tick提交语义输入

2026-09-25，R10-NATIVE-INPUT-v1.json。协议升级native-session/2，advance必须携带与ticks等长的inputs数组。每帧最多256动作，持续状态最多256动作ID；值为boolean、有限且可表示的number或2/3维数值数组。动作保留pressed/released/value阶段及顺序，阶段不自动改写调用方提供的值。动作目录的声明/类型映射仍待项目输入适配。

Rust在Tick事务开始时应用动作，readInput(action)返回最新持续值，未出现过的动作返回null；inputEvents()按原顺序返回当前Tick的独立副本。多个相同动作可以在一帧内出现，持续值取最后一次，事件全部保留。空输入帧延续状态，不伪造release。两个SDK方法均检查回调作用域。字段/系统失败时，输入与其他权威状态共同撤销。回执包含变更输入值和本Tick动作；快照版本3保存持续输入，恢复校验容量和值。

会话先检查整批帧数、动作值及容量，再执行第一个Tick，避免后段格式错误造成前缀提交。运行异常仍按既有Tick事务报告已提交前缀，未提交输入由失败回执和原请求定位；不是无声丢弃或自动重试。已提交请求精确重试不重复应用动作。

新增2项会话测试覆盖24Tick按1/8分批、重试、持续值、动作数量、末帧非法请求原子拒绝及第4Tick异常输入回滚；既有恢复测试加入持续按键状态，跨进程重放夹具加入动作帧与SDK观察。库63通过、0失败、6项既有夹具ignored，两个进程集成测试通过。证据artifacts/r10-native-input-v1。窗口采集、失焦释放、过载队列与P59-03响应预算仍未实现；项目IR与默认入口仍待接入，R10为1/15。

## 最新进展：常驻进程入口

2026-09-25，R10-NATIVE-TRANSPORT-v1.json。新增native-runtime二进制，以JSON Lines接收{protocol:"native-session/1",command:{op,...}}，返回{ok,result}或{ok:false,error}。支持open、advance、checkpoint、restore、close。open接收注册表、对象、typed组件、已编译CommonJS模块和系统声明；后续advance不重传源数据。一次连接持有一个原生会话，已有会话时open拒绝，恢复候选完整验证成功后才替换。

open/restore通过宿主getrandom生成128位随机会话ID，随机源不暴露给QuickJS也不进入游戏权威状态。checkpoint/close核对会话和修订，restore替换已有会话时必须提供expected_session/expected_revision；新会话使旧请求失效。每输入帧解析前最多读取256MiB加1字节，超限返回SDK_FRAME_LIMIT后关闭连接；畸形JSON返回结构错误后可继续处理后续帧。此上限是加载/恢复传输边界，不是输入队列或帧预算。

真实二进制集成测试在同一进程验证open→8Tick→重试→快照→损坏恢复拒绝→新身份恢复→续跑8Tick→关闭→重新打开，核对状态和错误码；另有实际reader的分帧/长度边界测试。库61通过、0失败、6项既有夹具ignored，进程测试及reader测试各1通过；Clippy新增二进制无警告，旧库2条警告保留。证据artifacts/r10-native-transport-v1。

此入口尚未被Studio/Player默认调用；输入仍是预编译模块与组件数据，不是完整项目IR适配。语义输入、观察分页、工作量/输出内存预算与默认启动链仍待补齐，不能据此宣称P59-02或P59-03完成。R10仍1/15。

## 最新进展：原生会话请求顺序与重试

2026-09-25，R10-NATIVE-SESSION-v1.json。NativeSession持有常驻执行器，advance绑定native-session/1、宿主分配的session ID、执行修订、序号、expected_tick及1..8Tick数量。最近一次相同请求返回同一Rc回执，不复制世界或重新执行；相同序号不同参数拒绝，更早序号拒绝。缓存仅保留最近一次请求，调用方须串行确认回执，不能假定无限历史重试。宿主必须为每次open/restore分配新ID，包括跨进程重启；当前此责任尚待传输管理器落实。

无效身份、修订、Tick、数量、序号在执行前拒绝。批次是有序Tick提交而非整批事务：后续Tick失败时，其自身撤销，回执列出此前成功Tick及next_tick/failure。精确重试返回原失败回执，不重复已提交工作。关闭释放执行器与缓存，后续advance拒绝。checkpoint显式全量，advance不调用快照。

新增3项测试验证共享回执、7类冲突拒绝且状态不变、关闭拒绝、第4Tick故障保留3Tick前缀且不重复、1/8Tick请求的24条回执及快照一致。库61通过、0失败、6项既有夹具ignored；库Clippy仅旧lib.rs的2条警告。证据artifacts/r10-native-session-v1。该层尚未包含语义输入、进程传输、项目IR加载、默认Studio/Player入口；不能据此将完整会话协议或P59-02记为完成，R10仍1/15。

## 最新进展：实例与类型绑定贯穿原生执行

2026-09-25，预期R10-NATIVE-TYPED-v1.json。Record独立保存组件实例ID和component_type，open_typed显式加载，ComponentSchemas实现可信校验接口，缺类型/未知类型/非法值均拒绝。旧未标类型入口仅适用于显式提供的其他校验器，不会在正式注册表下静默猜测类型。字段写入使用记录原有类型；变更类型须走删除/新增，不允许通过字段patch重解释组件。

新增spawnTyped(object, {instanceId: {component_type, value}})及addTypedComponent(object, instanceId, type, value)，在既有命名空间权限、载荷容量和回调安全点下运行。类型随记录进入撤销日志。WorldDelta.types按受影响实例返回类型绑定，删除或未标类型为null，结合components的删除标记区分。快照版本升级2，组件项包含component_type/value；执行语义修订升级，版本1拒绝而不自动猜测迁移。

正式注册表驱动的脚本测试验证两个实例共享类型、非法写入拒绝、动态添加第三实例、回执类型、恢复后继续执行与失败回滚。额外加载拒绝检查覆盖缺类型/未知类型/错误字段。库58通过、0失败、6项既有夹具ignored；跨进程重放回归通过。证据artifacts/r10-native-typed-v1。正式项目加载适配、会话协议和默认入口仍待实施，P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：组件类型注册表

2026-09-25，预期R10-NATIVE-SCHEMA-v1.json；实现native_schema.rs按现有component-registry 2.0.0-alpha.1读取描述，编译为类型/字段索引。覆盖number/string/boolean/vec2/vec3/color/resource；color和resource沿用现有组件数据验证的字符串语义，资源存在性不是此层职责。向量轴要求有限数值；未知/缺失字段拒绝，不隐式填默认值。注册表加载拒绝重复类型/字段、错误版本、未知描述字段、非法默认值及容量越界。

注册表内容经有序映射生成SHA256修订，字段/类型声明顺序不影响语义索引；标签、编辑器、字段类型和默认值都参与修订。读取输入上限8MiB、最多4096类型、每类型256字段。校验按显式组件类型执行，不把组件实例ID当类型，也未引入游戏专用分支。

新增3项测试覆盖全部字段、描述拒绝与修订敏感性，并加载维护中的tank-arena注册表验证真实字段。库56通过、0失败、6项既有夹具ignored；库Clippy仅旧lib.rs的2条警告。证据artifacts/r10-native-schema-v1。这是注册表编译器，尚未将类型绑定纳入Record/结构命令/快照，也未替换运行时测试的简化ComponentValidator；不得据此声称正式Schema已接入默认运行链。P59-02保持IN_PROGRESS，R10仍1/15。

## 最新进展：独立进程重放与有界读取

2026-09-25，R10-NATIVE-REPLAY-v1.json冻结预期。NativeCheckpoint::read_json在解析前最多读取256MiB加1字节，超限返回SDK_CHECKPOINT_LIMIT；损坏、截断、尾随数据和未知字段拒绝。语义Schema、容量及身份校验仍由open_checkpoint执行。通过受限读取器的小容量边界注入检查实际读取字节数，不分配256MiB作为测试负载。

独立集成测试通过测试可执行文件启动4个真实OS进程：24Tick逐次调用、24Tick每8Tick分组、8Tick后存档并退出、新进程从标准输入读取存档后续跑至24Tick。两系统夹具包含写后读、自定义组件、空对象生成/销毁、事件、随机及两份系统状态。24条回执和最终快照精确相等，每个进程只编译2个模块各一次；原始输出记录父子PID。分组指调用方组织方式，尚非正式批量传输协议或用户输入日志验证。

证据artifacts/r10-native-replay-v1：库53通过、0失败、6项既有夹具ignored；跨进程父测试1通过，其子进程专用helper在默认列表标为ignored，但父测试明确以--ignored调用并检查其退出码。库Clippy仍仅2条旧宿主警告。此项不替代P60-03的磁盘原子保存、故障注入和场景/资源存档验收。正式Schema适配、会话协议、默认Studio/Player入口及性能资格仍待完成，P59-02保持IN_PROGRESS，R10为1/15。

## 最新进展：版本化快照恢复

2026-09-25，R10-NATIVE-CHECKPOINT-v1.json冻结预期。NativeCheckpoint保存完整对象/组件、提交Tick、随机、系统状态与待交付事件。执行修订在open边界使用SHA256绑定SDK语义版本、sandbox源码、可信Schema修订、排序后的模块ID/路径/代码及有序系统声明/写权限。模块注册顺序不影响修订，系统顺序和权限影响修订；此计算不进入普通Tick。

open_checkpoint验证版本、执行修订、Tick范围、对象/组件Schema与容量、系统状态归属、事件来源与数量/字节限制，再返回全新VM。调用方仅在成功后替换会话；旧会话从未被传入恢复函数，因此恢复失败不修改旧状态，失败VM中的遗留异步任务也不会重用。后续SDK语义不兼容变更须更新语义版本，Schema提供者须维护内容修订。

新增3项测试：运行4Tick后JSON存档并恢复，续跑20Tick逐项比较回执和最终快照；8类损坏输入拒绝且现有会话可继续运行；代码、Schema、顺序、权限的修订敏感性与模块注册顺序无关性。首次测试因夹具将onEvent参数顺序写反失败，保留原始输出；修正为既有event,ctx合同后，52通过、0失败、6项既有动画夹具ignored，库Clippy仅旧lib.rs的2条警告。证据artifacts/r10-native-checkpoint-v1。

这是同进程中新VM恢复证据，尚不证明跨进程重放。字节流入口限制、正式Schema适配、修订化会话协议及默认Studio/Player接入仍待完成；P59-02保持IN_PROGRESS，R10仍1/15。下方章节保留各阶段历史限制。

## 最新进展：初始成员与增量回执

2026-09-25，预期清单R10-NATIVE-DELTA-v1.json。open_objects显式加载对象集合，保留零组件对象；重复、非法ID及孤立组件拒绝。step返回TickReceipt，包含提交Tick、按稳定ID排序的受影响组件值/删除标记和对象成员变化，以及随机状态、被修改系统状态、完整下一Tick事件队列。成员变化包括空对象；事件队列为空也明确传递清空。普通提交不调用全量snapshot，仅复制被触及数据及有界事件队列。旧组件ID专用提交仍不复制值。

三个新增测试验证加载边界、512组件中只返回一条修改、以及连续三Tick通过JSON回执在独立集合重建全部当前支持的权威状态。重建包含空对象销毁、组件移除和事件清空，与每Tick宿主快照逐项比较。既有失败回滚测试继续通过。

证据artifacts/r10-native-delta-v1：49通过、0失败、6项既有动画夹具ignored。库Clippy仅有旧lib.rs的2条警告。此回执是原生执行器内部交付类型，尚非接入正式会话的版本化传输协议；恢复、执行修订绑定、跨进程重放及默认Studio/Player入口仍待实现。P59-02保持IN_PROGRESS，R10仍1/15。以下各节为先前实现记录，其限制以本节新增证据更新。

2026-09-25，IN_PROGRESS。实现位于crates/script-host/src/native_execution.rs；预期清单为R10-NATIVE-EXECUTION-v1.json，原始测试及源码哈希见artifacts/r10-native-execution-v1。

每个提供的CommonJS模块在open时编译为VM内常驻factory；编译时不执行用户模块体。每Tick重新实例化模块局部状态，同一Tick中的多个系统复用实例。原生组件世界持续保留，系统按声明顺序执行，权限集合使用不可变共享集合。普通step只接收预期Tick并返回变更组件ID，不加载整项目或导出完整世界。显式snapshot才复制完整组件数据。

共享全局、内建对象及迭代器原型被冻结；动态求值、墙钟和宿主随机不可用，Promise返回值及待执行异步任务拒绝提交。冻结包括通过async函数可获得的Promise构造器，防止删除全局名字后仍可修改隐藏原型。源代码由Function构造器作为函数体参数编译，不能逃出拼接包装在open阶段执行。

系统异常或20ms测试期限到达后撤销当前Tick全部组件写入，Tick不前进，诊断包含系统及源文件。失败会话要求重建，不能在遗留异步任务上直接重试；完整恢复协议仍待接入。这里的组件事务不包含尚未实现的事件、随机或结构状态。

5项新增测试通过：24Tick常驻代码/局部状态重建、两系统写后读、异常与无限循环回滚、共享原型与动态求值隔离、异步/外部导入拒绝及加载边界。两个独立宿主的最终组件数据相同，编译计数保持模块数，实例化与系统执行计数单独保留。此证据不是跨进程重放或性能达标。

完整宿主库回归32通过、0失败、6个既有动画夹具依赖ignored。Clippy新模块无警告，旧宿主仍有2条既有警告。普通Studio/Player尚未切换；本地模块依赖、标准SDK模块导入、事件/RNG/结构安全点、持久化与会话协议仍待接通。当前require明确拒绝，不把此限制声明成完整SDK。P59-02不勾选，R10保持1/15。

## 本地依赖与 SDK 导入

后续实现已接通相对路径的精确路径、`.ts`和`/index.ts`解析，以及`@aigame/sdk`的defineSystem/defineBehavior。解析只访问已注册编译产物，不读取文件系统或网络；注册源路径须规范且唯一。每Tick缓存依赖导出，下一Tick重建；编译产物持续驻留。

冻结输入预期为R10-NATIVE-IMPORTS-v1.json。三模块以反向注册顺序运行24Tick，编译仍3次、实例化72次、系统调用48次；同一Tick通过两种路径导入同模块得到相同实例，局部计数下一Tick重置。路径逃逸、循环、缺失与外部依赖拒绝并回滚先前系统写入，语法错误指向源文件。require闭包仅弱持有Tick加载器，测试保留require函数后销毁加载器，确认缓存释放且过期调用拒绝。

原始输出及哈希：artifacts/r10-native-imports-v1。新增5项检查，宿主库合计37通过、0失败、6项ignored；新模块无Clippy警告。以上替代前节“require尚未接通”的实现限制，不改变其历史测试记录。事件、随机、结构安全点、会话协议、普通Studio/Player入口及性能资格仍未完成，P59-02保持IN_PROGRESS。

## 原生事件、随机与系统状态

预期清单R10-NATIVE-STATE-v1.json定义了固定种子7、u32 LCG、每Tick最多256事件和1MiB载荷收费。事件按系统及发出顺序在下一Tick交付，全部事件回调先于固定更新；交付期间新发出的事件继续延后。每系统getState/setState独立，数据有界且不依赖模块闭包。默认open种子0，open_seeded接受显式种子；随机算法不用于密码学。

组件事务与状态日志共同提交或撤销。随机只保存起点，系统状态只保存被修改槽的旧值，输入事件队列通过只读共享保留，输出事件仅在成功提交时交换。异常测试先成功提交一Tick，再在后续系统失败，确认组件、随机状态、持久状态、待交付事件与Tick全部恢复。快照可观察这些字段，但跨进程恢复入口仍未实现。

每次回调具有独立SDK作用域；旧事件回调的SDK不能在固定更新中继续读写、取随机或发事件。过期上下文在复制参数前拒绝，避免执行其载荷getter。数组返回值保留普通数组方法，通过定义自身数据属性绕过原型setter。SDK错误以带code/message的无原型诊断对象抛出，避免冻结Error.prototype后库的message赋值失败。

测试发现rquickjs 0.12.2的u32转换可把3923423697转换为-371543599。randomU32明确经f64的JS Number路径传递，u32全范围可精确表示，24步参考递推及不同种子对照通过。事件数量和字节容量均有实际拒绝测试，不静默丢事件。

证据artifacts/r10-native-state-v1：新增5项状态链路检查，宿主库42通过、0失败、6项既有动画夹具ignored；新模块无Clippy警告，旧宿主2条警告保留。此结果仍不是跨进程重放、默认入口或性能资格，下一步为结构变更安全点、存档/恢复及增量会话接入。R10保持1/15。

## 结构变更安全点

新增spawn/destroy/addComponent/removeComponent及queryObjects。结构命令排队前完成权限、身份、Schema、冲突和容量校验，在回调结束处提交；该回调仍观察旧成员，下一回调看到新成员。queryObjects返回按稳定ID排序的独立快照。空对象由单独的对象集合保留，不依赖是否拥有组件。

宿主为系统声明object_namespace，才允许其在该命名空间内创建/销毁对象和写入组件；未声明则保留原有逐组件写权限，拒绝结构变更。游戏脚本不能修改授权。Schema校验仍经宿主校验器，未以命名空间授权替代校验。每回调最多256结构操作，每次spawn最多256组件，超限明确拒绝且不丢弃已接受命令。

撤销日志同时记录原对象存在性和原组件值。512组件夹具只更改两条记录时保留两条撤销记录；增删后重建组件不会使旧视图复活。后续系统失败时，结构变化与组件、事件、随机、系统状态一并撤销。批量中一项Schema非法时整批不进入队列。

预期R10-NATIVE-STRUCTURE-v1.json；证据artifacts/r10-native-structure-v1。新增4项，宿主库46通过、0失败、6项ignored，新模块无Clippy警告。仍待完成：初始空对象导入、恢复/跨进程重放、包含空对象变化的增量回执、正式Schema/会话及默认Studio/Player入口。当前step的组件ID返回值不能作为完整结构变化传输合同，未据此宣称P59-02通过。

## 元数据字段扫描的隔离对照

独立副本constants-only保留旧嵌套存储、仅复用校验常量；同规模采样worker
296,694,776字节，metadata部分14,797,968字节，说明常量复用贡献了主要下降。
进一步的bounded-key-scan副本保留扁平存储，以有界own enumerable扫描和
必需字段检查替代Object.keys数组及some闭包，worker采样272,727,160字节，
metadata部分2,920,168字节。各一次采样，不能据噪声作精确CPU或内存结论。
两份原始结果及哈希已保留在metadata-storage-v1目录，并纳入comparison.json。

冻结 `R10-NATIVE-METADATA-KEY-SCAN-v1.json` 后采用字段扫描实现：多余字段
在超过固定字段数时即拒绝；不读取额外字段值，不把原型上的可枚举字段算作
自身字段。原有getter只读一次、负零、Unicode、非法输入与独立观察语义不变。
最终通过元数据 `run-YBPhUC`、对象初始化 `run-m4tgjC`、基础投影、对象世界
`run-HvI7zT`、渲染桥 `run-sgipRK`，对应目录族如上；lint及定向类型检查通过。
元数据检查新增继承可枚举字段隔离和一万个额外字段拒绝用例。

同方法30循环堆诊断 `artifacts/r10-native-metadata-storage-v1/heap-key-scan/`
已结束，哈希复核通过，见heap-key-scan/summary.json。私有内存
93.1484375→116.51171875MiB，增长23.36328125MiB；父线程堆容量增
3.30078125MiB，worker增11.21484375MiB。此单次短诊断没有证明容量增长
改善，故不据此启动同构正式长测或宣称通过；保留分配下降的独立证据。
无强制GC，未改正式门禁的负载或预算。正式v5结果仍
为run-YblmG8 FAIL，没有将副本采样或短诊断列为正式通过。

## 无头观察不构造无人消费的渲染变更报告（2026-09-27）

冻结合同：`R10-NATIVE-OBSERVATION-REPORT-v1.json`。检查发现观察投影在
每批提交后始终创建NativeWorldChanges，包括组件地址拆分、独立key对象、
对象列表以及合并的2D/3D变换变化ID；无头NativeProjectSession随后因为
没有渲染投影而丢弃这些结果。世界观察的校验与存储仍然需要，派生通知无需
无条件创建。

修复前实测：`artifacts/r10-native-observation-report-v1/run-fk0kEN/result.json`
FAIL。512对象、256活跃、8Tick批次，public advance与worker
advanceForHost两条无头路径均创建1份报告、256个组件通知。渲染路径相同。
测试同时核对完整八个Tick回执和四次原生进程的checkpoint，未用简化回执
或关闭观察来降低负载。

实现增加显式collectChanges内部参数，默认保留原有完整返回结果。
NativeProjectSession按是否存在渲染消费者传入该参数；关闭收集时仍执行
每个中间Tick的校验、组件复制/所有权转移、对象元数据及2D/3D矩阵提交，
仅跳过返回通知的数组、集合与key构造。提交组件时复用内部已验证语义对象ID，
避免再次split地址。没有使用惰性getter、改变公开SDK或减少native-session/6
回执内容；旧调用方式与隔离语义保持。

通过证据：`artifacts/r10-native-observation-report-v1/run-J1mr5p/result.json`。
两条无头路径的报告及组件通知为0；渲染路径保留1份报告/256个通知。
四次真实原生会话checkpoint一致，活跃/静态对象更新次数8/0，完整8Tick
回执不变。补充用例验证无报告模式下对象元数据、2D/3D矩阵一致，末Tick
非法数据整批拒绝，输入和观察结果仍独立。列明源码/二进制执行前后哈希一致。

相关回归通过：投影批次`r10-native-projection-batch-v1/run-R5z2Qq`、
对象初始化`r10-native-object-init-v1/run-YWXv0C`、元数据复制
`r10-native-metadata-copy-v1/run-ePU3dZ`、完整RPC及恢复/关闭
`r10-native-session-host-v1/run-fOe8yE`、渲染桥
`r10-native-render-bridge-v1/run-Z5DHUk`、对象世界
`r10-native-object-world-v2/run-xZiGFc`（均在artifacts下）。定向类型检查
和lint通过。类型检查使用项目的allowJs与ESNext库配置，避免把缺失配置
产生的JS声明错误误判为代码回归。

这是精确工作计数与正确性证据，不是分配字节或内存资格结果。尚未证明
正式100轮私有内存增长改善，不盲目重跑同规模长测；v5的16MiB预算和
run-YblmG8失败状态保持。下一次有依据的正式长测，其源码哈希清单已补入
metadata-storage、metadata-key-scan、本次冻结合同及3D投影源码，防止遗漏
这些现有实现边界。R10仍为1/15，P59-02保持IN_PROGRESS。

### 无头报告分配对照与组件容量校验（2026-09-27）

`artifacts/r10-native-observation-report-v1/compare-allocation/summary.json`
记录三组独立进程交替对照。两边取相同当前源码，只让reference强制生成
渲染变化报告；candidate沿用生产的消费者条件。新建512/256普通SDK夹具，
5轮预热、30轮完整advance8/checkpoint/restore/checkpoint/advance8/checkpoint/
close，保留关闭wrapper和一个空闲worker。六轮均验证完整Tick、精确恢复、
最终状态、子进程退出、会话资源归零及运行前后哈希。

V8分配采样间隔32768字节，计入期间已回收对象。worker采样分配中位数为
reference 274,767,624字节、candidate 258,809,632字节，减少约5.8%；
parent分别150,665,984和149,219,672字节。它们是统计估算，不是精确分配
总量或CPU性能资格。5秒静止窗口私有内存两组均下降且有波动；采样器会影响
运行，因此不能用这些数值判断正式100轮增长预算。没有强制GC或调整预算，
未据此重跑正式长测。

candidate的worker采样进一步将25,459,336字节的keys分配归于组件容量
校验walk（run-3-candidate原始worker.json）。该校验在每个中间Tick递归
调用Object.keys，逐对象生成临时数组。现仅对已转移所有权的解析/克隆数据
使用for-in与hasOwn直接遍历，保留节点数、深度、UTF-8计费、安全数字、
组件和世界容量校验；公开调用继续使用原有键快照和复制语义。

冻结合同为`R10-NATIVE-COMPONENT-CHARGE-v1.json`。修复前
`artifacts/r10-native-component-charge-v1/run-Sge2eb/result.json`失败：
内部初始化1024个键数组、八Tick再产生4096个。修复后
`artifacts/r10-native-component-charge-v1/run-A8ImT7/result.json`通过：
内部两者归零，公开路径仍为1024/4096。验证两路径所有512对象状态一致，
观察隔离、末Tick非法数据原子拒绝、32层/4096节点/65536字节边界、1MiB
观察限制、UTF-8、安全数字、自有__proto__及忽略继承属性；公开getter删除
后续字段仍按原有键快照校验拒绝。初次测试超出单次256观察数量上限，改为
128对象分页后取得上述真实失败基线；未放宽产品限制。

相关回归：投影批次`r10-native-projection-batch-v1/run-tFSQFq`、真实原生
观察开关`r10-native-observation-report-v1/run-FGKbmo`、完整RPC/恢复/关闭
`r10-native-session-host-v1/run-a5aZhB`、渲染桥
`r10-native-render-bridge-v1/run-XiLwlV`均通过；定向TypeScript与lint通过。
这些证据不把P59-02或生命周期性能资格记为完成。

组件容量校验的独立三组交替分配对照已完成，见
`artifacts/r10-native-component-charge-v1/compare-allocation/summary.json`。
使用上述相同采样方法、新夹具和当前源码副本，仅在reference中让内部值
继续选择Object.keys路径。六次运行完整状态、恢复、关闭和哈希均通过。
worker采样分配中位数从269,721,216降至245,855,008字节，减少约8.85%；
三组各自减少24.26MB、23.87MB、24.65MB。parent中位数149,454,544与
149,451,280字节，基本不变；30轮耗时中位数均约5.124秒，不声明CPU加速。
两组5秒窗口私有内存变化中位数分别-7.668MiB和-2.801MiB，不能据此声称
长期内存改善。此测量证明分配开销减少，未解决或重新认证16MiB生命周期
增长门禁；正式run-YblmG8失败及另外两组NOT_RUN继续保留。

### 管道缓冲区所有权转移（2026-09-27）

先验证此前两项分配优化的无采样器内存趋势：
`artifacts/r10-native-component-charge-v1/heap-no-profiler/summary.json`。
当前源码、30轮、10秒预热、每轮静止5秒、首尾静止60秒，不连接inspector、
不强制GC，保留关闭wrapper和一个空闲编译worker。完整状态/恢复/关闭及
哈希复核通过，但私有内存94.76953125→116.8671875MiB，增长22.09765625MiB。
parent堆容量增加3.30078125MiB，worker增加7.43359375MiB；会话/client
均已释放，compiler/definition缓存各一项。这是诊断，不是正式100轮验收，
也不能仅凭缓存计数证明无泄漏。没有据此重跑未改变方法的正式长测。

随后检查实际子进程管道：
`artifacts/r10-native-pipe-transfer-v1/diagnosis/result.json`中23块、1,432,864
字节全部为完整可转移缓冲区，但原实现仍Uint8Array.from后再转移。冻结
`R10-NATIVE-PIPE-TRANSFER-v1.json`，在原复制策略上补充累计工作计数；
`artifacts/r10-native-pipe-transfer-v1/run-FPMIYV/result.json`复现FAIL，
pipeCopiedBytes=1,432,864、pipeDirectBytes=0。

实现新增仅供宿主内部使用的takeNativePipeChunk：调用方须独占私有管道
输入并放弃原视图；完整、固定、未标记禁止转移的ArrayBuffer直接交给worker。
池化/切片/共享/可变长存储保持精确长度复制，不把“完整视图”当成任意用户
缓冲区的所有权证明。依据[Node转移约束](https://nodejs.org/api/worker_threads.html#considerations-when-transferring-typedarrays-and-buffers)
及[Node24管道分配实现](https://github.com/nodejs/node/blob/v24.11.1/src/stream_base.cc#L639-L665)，
此宿主只注册一个私有pipe消费者；不在协议或游戏SDK暴露可变缓冲区。
字节与背压计数在转移、分离原缓冲区前更新，ACK顺序和阈值保持。

Node24.11.1的`run-O8D7P4`及Electron44.1.1/Node24.19.0的`run-8WCT5B`
均PASS（位于r10-native-pipe-transfer-v1）：七类真实MessageChannel转移
验证逐字节一致、相邻字节不暴露、回退原存储不受影响。普通512/256夹具
仍走完整RPC/恢复/16Tick；1,432,864字节直接转移，额外复制0。四个累计
标量计数通过独立快照读取，关闭后不保留缓冲区。Electron测试仅以独立
ELECTRON_RUN_AS_NODE进程运行，没有重启用户Studio。

完整宿主`r10-native-session-host-v1/run-D4xeFw`、渲染桥
`r10-native-render-bridge-v1/run-F0VhJa`、回执校验
`r10-native-reply-frame-v1/run-T7X0yO`、检查点转发
`r10-native-checkpoint-forward-v1/run-xkDWIq`及隔离Vite产物
`r10-native-host-bundle-v1/run-hz2o1G`通过。关闭引用诊断
`r10-native-host-retention-v1/run-LSsGp9`通过；该项显式GC仅用于WeakRef
存活断言，不计作内存资格。首次运行漏传其--expose-gc参数，已按其合同
重跑；fault-host源码副本首次漏解析新helper导入，已修复测试路径并重跑。
定向TypeScript/lint通过，正式生命周期runner哈希清单补入新helper及合同。
复制计数改善不等于内存或CPU门禁通过。

修改后按相同无采样器方法复测30轮，结果位于
`artifacts/r10-native-pipe-transfer-v1/heap-no-profiler/summary.json`。
完整状态/恢复/关闭和哈希通过，私有内存91.04296875→117.4609375MiB，
增长26.41796875MiB；parent堆容量增加5.58984375MiB但使用量仅增加
0.01889038MiB，worker容量增加7.1328125MiB、使用量增加3.63645172MiB。
parent external变化-0.00325394MiB，worker external增加0.66504288MiB。
前后两次诊断的最终私有内存相近、基线有波动；不是重复性能资格，不能
据此断言回归或改善。诊断期间的独立正确性检查不用于CPU计时判断。
这轮证据将“额外管道复制已消除”和“长期内存尚不达标”分开；不强制GC、
不放宽16MiB预算、不调整缓存使其只适合测试，也未重跑正式100轮。

### 世界镜像消融诊断（2026-09-27）

复核先前编译器驻留隔离、8/16MiB年轻代及4/2MiB吞吐实验，未重复已经
缺乏收益依据的配置试验。本次冻结诊断计划
`artifacts/r10-native-observer-ablation-v1/plan.json`，用当前源码副本对照
Node世界镜像的影响。control完整保留生产行为；ablation仅在artifact中
关闭投影及其深层增量校验，并从会话身份提供空观察结果。完整原生Tick帧、
checkpoint、restore、原生执行及回执身份/Tick检查仍执行。

ablation是明确不可交付的消融实验：不支持任意组件观察，也不保留全部
畸形增量拒绝能力，不得作为合法观察后端、正式验收或可合入优化。没有
修改生产运行时、SDK合同、正式夹具或预算。

两个独立Node进程使用同一只读512/256夹具，同时各完成10秒预热、30轮
完整生命周期、每轮5秒静止及首尾60秒静止，保留30个关闭wrapper和一个
空闲worker。没有inspector或强制GC。原始heap.json包含分线程堆、缓存
与实际投影启用计数；末尾哈希一致，所有状态恢复及关闭断言通过。
并行诊断不提供CPU结论，端点采样也不是正式60秒窗口中位数验收。

`artifacts/r10-native-observer-ablation-v1/summary.json`记录：

| 指标 | control | ablation |
| --- | ---: | ---: |
| 私有内存基线MiB | 90.8984375 | 94.20703125 |
| 最终私有内存MiB | 116.1796875 | 113.75390625 |
| 私有内存增长MiB | 25.28125 | 19.546875 |
| worker堆容量增长MiB | 11.9765625 | 2.6015625 |
| parent堆容量增长MiB | 0.42578125 | 3.81640625 |
| 打开/启用投影次数（含预热） | 86/86 | 89/0 |

这一对照表明投影工作值得继续审视，但移除它仍未建立16MiB增长预算，
不能将单次差额当作稳定收益或把全部增长归为镜像存活对象。若以后采用
原生有界观察，必须先定义并实现组件查询、完整校验、隔离和已提交状态
可见性，不能直接采用此实验绕过生产验证。当前保留生产镜像，未启动相同
配置的正式100轮重测，P59-02仍IN_PROGRESS。

同时重新归因此前组件校验实验run-3-candidate的parent分配采样：
总计149,451,280估算字节中，断言24,937,024（约16.69%）、宿主回执解码
70,062,192、其余54,452,064。原始profile路径、SHA256及分类规则记录在
上述summary与analyze.py。不是本轮新增采样，也不是精确分配字节；没有
证据支持删除深度一致性检查或把断言认定为全部增长来源。

### 原生有界组件观察基础（2026-09-27）

依据上述消融结果，没有重跑相同堆诊断或放宽生命周期预算。新增显式版本化
原生 `observe_components`，直接按稳定键查询已提交存储，先验证 256 键及
1 MiB 保守记录预算，再复制选定组件；不需要生成全世界 checkpoint。
约定见 `R10-NATIVE-COMPONENT-OBSERVATION-v1.json` 与 SDK 合同。

定向存储/会话测试覆盖预算、事务拒绝、禁用状态、返回值隔离、缺失对象与
组件、失败 Tick 回滚、身份/Tick 冲突及原推进重试不变。原生回归命令
`cargo test -p ai-game-script-host native_ --offline`：119 项库测试与 3 项
集成测试通过，1 项既有集成测试忽略；这不是全部库测试通过的声明。

`node scripts/check-r10-native-component-observation.ts` 的三个独立原生进程
使用 512/256 中立夹具，对照 Tick 0、Tick 8 和恢复后的 checkpoint，检查
选定组件、8 类拒绝与无副作用。证据为
`artifacts/r10-native-component-observation-v1/run-xbZdNm/result.json`，
原生回归日志归档于同目录 `core-tests.txt`。定向 TypeScript/lint 通过。

当前仍保留 Node 镜像和生产校验；没有声明内存改善、默认宿主接入或
P59-02 通过。下一步需要整合有界观察与宿主队列，并在完整语义保留后
重新测量；原 v5 的 26.06 MiB 增长失败证据保持有效。

### 有界组件观察宿主队列接入（2026-09-27）

直接 NativeProjectSession 与 Worker 宿主新增显式 observeNative API，
复用原队列、关闭与故障处理。请求键和可选身份/Tick 守卫入队前复制；
不带守卫按队列读取最新提交状态，带守卫在恢复或推进越过预期后明确拒绝。
无镜像的显式打开方式也能使用；没有修改默认选项。回复只校验所选有界
记录，形状、顺序、存在状态、类型/启停与数据预算均检查；畸形回复终止
实际原生进程。共享值计费函数移入 native-component-value.ts，避免宿主
为验证少量观察值引入整个世界镜像模块，原计费和深度限制未改变。

`R10-NATIVE-HOST-OBSERVATION-v1.json` 冻结预期，证据：

- `artifacts/r10-native-host-observation-v1/run-IiTQvR/result.json`：直接及
  真实 Worker 的参数隔离、推进/恢复队列、失败 Tick 回滚观察、关闭取消、
  14 类畸形回执拒绝和实际通道终止通过。
- `artifacts/r10-native-component-charge-v1/run-BbbZ7j/result.json`：提取后
  原有公共/转移所有权路径计费、原子拒绝与观察隔离回归通过。
- `artifacts/r10-native-session-host-v1/run-BuU1GZ/result.json` 与
  `artifacts/r10-native-render-bridge-v1/run-41Taai/result.json`：现有宿主及
  渲染桥回归通过。
- `artifacts/r10-native-host-bundle-v1/run-OPCrP7/result.json`：隔离 Vite
  宿主/Worker 产物中新 API 与既有镜像的同 Tick 观察一致。

定向 TypeScript/lint 通过。正式生命周期 runner 的哈希清单补入新增模块，
方法、场景、保留对象和预算没有改动，未重跑或宣称其通过。下一步仍需
实现完整渲染观察路线，才有依据评估默认镜像替换和内存收益。

### 有界对象元数据与矩阵观察（2026-09-27）

新增原生 observe_objects 和直接/Worker 宿主 observeObjectsNative，查询
最多 256 个语义对象的存在性、已提交元数据和缓存仿射矩阵。二维/三维
模型可用性显式标注，不需要获取整个 graph snapshot；不遍历层级或复制
组件值。协议与边界见 `R10-NATIVE-OBJECT-OBSERVATION-v1.json`。

`artifacts/r10-native-object-observation-v1/run-FhtCP2/result.json`：512 对象
夹具的平面/二维/三维 × 直接/Worker，各重复三次；验证根移动后的坐标
10/11/13、继承隐藏/禁用、重挂后叶坐标 3、原根及未重挂子树销毁、失败
Tick 回滚、恢复身份冲突及与原投影一致。包含 256/257 边界、参数/返回值
隔离、畸形回复拒绝和真实通道终止。显式无镜像打开也能查询，但默认选项
没有改变。原生回归 121 项库测试及 3 项集成测试通过，1 项既有集成测试
忽略；日志归档于同目录 core-tests.txt。

组件观察回归 `artifacts/r10-native-host-observation-v1/run-yTRIDw/result.json`、
宿主回归 `artifacts/r10-native-session-host-v1/run-TpSgDx/result.json`、
隔离构建 `artifacts/r10-native-host-bundle-v1/run-vrcD57/result.json` 均通过。
定向 TypeScript/lint 通过。接下来的缺口是把这些观察能力接入增量渲染
消费者并保留完整校验；尚未证明默认镜像可移除或内存增长预算通过。

### 增量展示排序及传输工作量（2026-09-27）

默认 NativeRenderProjection 现在按已发布的对象成员及 order 缓存排序。
单纯变换更新不重新排序；对象成员或 order 改变才重建。资源目录按投影
修订排序一次，恢复创建新投影；未受影响的相机、灯光和资源数组保持身份。
NativeRenderEncoder 跳过同一数组；顺序不变的绘制列表只做一次位置比较，
不构造临时全量 Map。变化类别的显示列表仍需线性组装/比较，不声称 O(变更数)。
已发布 order 独立于转换中的元数据，避免错误帧修改元数据后使恢复排序失效。

冻结规则 `R10-NATIVE-RENDER-WORK-v1.json`；证据
`artifacts/r10-native-render-work-v1/run-DevXhn/result.json`：512 个绘制对象、
1 个相机、512 项资源；连续 32 次单对象变换只增加 32 次对象转换，对象和
资源排序次数均保持 1，编码比较共 16,384 项，每次仅发送 1 个绘制项。
结构插入/移除、对象 order 更新、顺序变更后的错误/恢复均与全量重新投影
一致；旧快照不可变；真实直接会话和 Worker 推进/恢复数据一致。

现有渲染检查、桥接回归
`artifacts/r10-native-render-bridge-v1/run-X3obNo/result.json`、隔离宿主构建
`artifacts/r10-native-host-bundle-v1/run-DdEYjI/result.json` 通过。
`artifacts/r10-native-render-v1/electron-GrGLaU/result.json` 记录真实
EngineViewport 的 Chromium 按键、失焦释放及移动像素检查通过，不代表
OS 输入或完整 Workbench 验收。定向 TypeScript、lint、格式检查通过。
新增测试初次使用了数组形式的初始元数据及负 order，被既有校验拒绝；
已按实际合同修正测试数据，没有放宽生产校验。

此次不改变 Tick 协议、原生权威状态及镜像的深校验，也未重新运行内存
资格门禁。完整镜像观察成本和生命周期预算仍待解决，P59-02 保持未验收。

### 原生端按消费者生成组件增量（2026-09-27）

新增显式 presentation-components/1 会话策略。在原生提交完成所有验证后，
从原 Tick journal 的旧类型和当前类型选取展示键，避免复制无展示消费者的
自定义组件输出值。全量 checkpoint、有界组件观察、权威事务、空间与变换
工作不变；默认完整模式和 Player 未切换。部分模式有回执标记，既有完整
镜像消费者遇到该标记会拒绝并关闭运输通道，避免静默读取不再更新的状态。

冻结规则：`R10-NATIVE-SELECTED-DELTA-v1.json`。最终协议证据：
`artifacts/r10-native-selected-delta-v1/run-dOSmuF/result.json`。512 对象、
256 个活跃自定义组件外加 1 个变化二维变换，4 Tick：三次独立重复均从
完整模式的 1,028 条组件记录/157,335 字节降为 4 条/2,035 字节。
字节数为 NativeRuntimeClient 实收回执，不是帧率或内存资格指标。两模式
检查点、对象元数据、矩阵及状态一致；自定义组件查询为已提交 updates=4；
重试返回相同回执；失败 Tick 保持 Tick 8 检查点；新进程按两种策略恢复
Tick 4 后重放至 Tick 8 一致。无效策略保持原会话状态，完整镜像的 open
及 advance 对未经选择的部分回执均终止通道。

Rust 定向测试涵盖未知 render: 类型、启停标志、选入/选出及销毁删除、
超限自定义值拒绝与回滚。原生回归 122 项库测试和 3 项集成测试通过，
1 项既有子进程辅助测试忽略；adapter 的 5 项测试未被 native_ 过滤器选中。
宿主回归 `artifacts/r10-native-session-host-v1/run-mrA1DR/result.json`、
组件观察 `artifacts/r10-native-host-observation-v1/run-9xV8yR/result.json`、
渲染工作量 `artifacts/r10-native-render-work-v1/run-nPMHEU/result.json` 通过；
这些回归运行在最终纯格式调整前的等价实现。定向 TypeScript/lint 通过。

默认 Studio 尚未接入该策略，生命周期内存资格没有重跑或转绿，P59-02
仍未通过复合验收。下一步是投影选择与按需观察接入，而非关闭观察/校验。

### 默认展示投影与按需原生查询（2026-09-27）

默认 Studio 现已选择 presentation-components/1。直接/Worker 会话可显式
选择；既有完整模式保留。投影冷加载与恢复先完成全部组件验证和全量预算
检查，再移除非展示记录，复制仅存活的展示值；普通 Tick 拒绝模式冲突及
意外自定义行。模式进入定义缓存和 Worker 复用键，避免混用或重复编码。

`artifacts/r10-native-presentation-consumer-v1/run-pSYHWC/result.json`：
512 对象夹具分别有 512 份自定义组件和 3 份展示组件；完整镜像常驻 515，
所选镜像常驻 3。三次直接/Worker 重复均验证画面数据与完整模式一致、
自定义值按需观察、失败 Tick 保持提交状态、恢复切换身份、畸形存档拒绝、
模式回执冲突/意外自定义增量终止通道。还验证初始化重复行、非有限值、
单值及总量越界不能靠筛选绕过；options 修改不改变已选择的会话策略。
同修订第二次打开所选会话 prepared-open 编码增量为 0。

接入中实际发现空状态查询若排入原生队列，会等慢 Tick 结束，导致取消
检查失败。修复为空选择走本地已提交身份，非空选择才排队查询值。
`artifacts/r10-native-studio-control-VHpli6/result.json` 验证普通 Studio/MCP
控制、自定义状态读取、并发替换及慢脚本主动取消通过。默认持久化控制
`artifacts/r10-native-studio-save-control-v1/run-NSVVYH/result.json`、真实
Electron 按键/失焦/持键加载
`artifacts/r10-native-render-v1/electron-YC4c9r/result.json` 通过；后两者在
最终 prepared-open 缓存复用调整前执行。缓存回归
`artifacts/r10-native-prepared-open-v1/run-Kp4y6J/result.json` 及包含完整/所选
两模式的隔离宿主构建
`artifacts/r10-native-host-bundle-v1/run-YtFdkI/result.json` 通过。
定向 TypeScript/lint 通过。没有把 Chromium 输入证据当作 OS 输入验收。

新建独立 v6 生命周期规则和 runner，v5 runner/失败记录保留；v6 不改变
512/256 规模、100×3 次循环、10 秒热身、5 秒停稳、60 秒首尾窗口、16MiB
增长预算、关闭包装对象保留及有界空闲 Worker 常驻计量。除完整存档断言，
每轮还查询活跃及静态自定义组件。release 构建完成后启动
`artifacts/r10-native-lifecycle-v6/run-OeaKqT/result.json` 已结束：首组
100 轮 FAIL，首尾中位数 93.8671875→115.33984375MiB，增长
21.47265625MiB，超过 16MiB；源码哈希一致，后两组 NOT_RUN。
P59-02 及 R10 分子不变。

随后冷加载保留全量校验及 64MiB 全世界预算，但仅为所选展示组件建立
常驻记录与对象成员集合。512 个自定义组件和 3 个展示组件均被验证，
记录创建从 515 降至 3；全量模式不变，公开初始化复制 3 个值，内部恢复
转移 3 个值而不复制。晚出现的非法值、重复键、缺失所有者及总量越界
仍在复制之前拒绝。冻结规则为 R10-NATIVE-SELECTED-INITIALIZATION-v1。
此修改发生在 v6 测量结束后，尚无新生命周期资格结论。

新默认消费者的 18 次跨进程、1/8 分批及无/完整/展示观察工作量通过，
见 `artifacts/r10-native-access-work-v4/run-YJdOsj/result.json`。
冷加载优化后的消费者回归通过，见
`artifacts/r10-native-presentation-consumer-v1/run-te4xmk/result.json`。
初始化独立检查见
`artifacts/r10-native-selected-initialization-v1/run-0gkMOX/result.json`。
旧 v3 runner 保留复制/复用精确断言，并显式验证新增常驻计数；12 进程
回归见 `artifacts/r10-native-access-work-v3/run-sA9ANh/result.json`。
相关 TypeScript 和 lint 检查通过。以上不构成 CPU 或内存资格。

冷加载优化后按原 v6 规则启动重测：
`artifacts/r10-native-lifecycle-v6/run-ANyLJG`。runner 哈希清单加入冻结的
SELECTED-INITIALIZATION-v1；规模、三组 100 轮、首尾窗口及预算不变。
已结束：热身 68 轮，首组 100 轮完整执行，首尾稳态中位数
94.45703125→116.546875MiB，增长 22.08984375MiB，FAIL；后两组 NOT_RUN。
循环状态、关闭断言通过，源码哈希一致；此前 `run-OeaKqT` 的 FAIL 保留。
运行期间未并发构建或修改测量源码。冷加载记录分配减少有计数证据，
但此次并未显示长期私有内存增长改善，不能据此宣称修复内存门禁。
在新的可归因改动或测量方法缺陷证据出现前，不重复该修订的正式测试。

分线程诊断：`artifacts/r10-native-presentation-heap-v1/run-LSaNmD/heap.json`
已 COMPLETE，哈希一致。当前生产模块、带空闲统计入口的宿主/Worker 副本，
512/256、30 轮、5 秒停稳、首尾各等待 60 秒后取单点；无 inspector 或强制
GC，保留包装对象、完整验证、存档恢复和原生查询。私有内存
96.98046875→112.85546875MiB，增长 15.875MiB；父线程堆容量增
8.125MiB、使用量增 3.004997MiB；Worker 堆容量增 5.45703125MiB、
使用量增 2.688576MiB。定义和编译缓存各一条、charge 不变，关闭时无
session/client。该结果仅用于归因，不是 100×3 或稳态窗口中位数验收。

现有 v6 runner 加载 TS 源码，Studio 构建路径加载打包 JS。为判断加载
方式影响，另起相同诊断，仅将宿主/Worker 按现有隔离构建 gate 的 Vite
配置生成 JS，记录为 `artifacts/r10-native-presentation-heap-v1/run-SdVF6A`。
已 COMPLETE，源码/产物哈希一致：76.1328125→99.27734375MiB，增长
23.14453125MiB；父线程堆容量增 8.125MiB、使用量增 3.009346MiB，
Worker 堆容量增 6.37109375MiB、使用量增 4.638489MiB，外部内存增
1.298335MiB。两路径汇总见
`artifacts/r10-native-presentation-heap-v1/summary.json`。
各仅一次 30 轮单点诊断，不能比较为稳定的性能优劣；此对照支持“打包降低
固定占用但未消除循环增长”，不支持豁免源码 v6 失败。不是 Electron 资格。
后续应定位堆对象持有关系，不以切换加载路径或重复相同长测替代修复。
生成脚本及逐项方法和源码/产物哈希均保存在该诊断目录体系中。

存活对象诊断：`artifacts/r10-native-presentation-heap-v1/run-xBznLX`
已完成 100 轮，哈希一致。保持完整状态/恢复/查询检查及 100 个关闭包装
对象，省去每轮停稳等待，在基线及终态分别写父线程和 Worker 堆快照。
快照可能触发 GC，明显扰动私有内存，因此本实验不用于预算、稳态或性能
判定。分析与快照哈希见 `retainers-summary.json`；它统计存活节点及浅表
大小，不是支配树 retained size。

父线程存活节点浅表大小合计增加 301,752 字节，NativeSessionHost 和
NativeRenderDecoder 从各 1 个变为各 100 个，符合测试刻意持有的包装对象；
Worker 合计减少 1,041,600 字节，前后均未发现 NativeProjectSession、
NativeRuntimeClient、NativeWorldProjection 或 OwnedProcess 的 object
实例。该证据不支持把约 22MiB 的正式增长解释为这些已关闭运行对象持续
累积；仍不能排除其他原生分配或证明正式无泄漏。后续应调查分配/回收压力，
不为释放这约 0.29MiB 包装对象而改变公共生命周期语义或降低门禁。

不可变容量复用：按 R10-NATIVE-IMMUTABLE-CHARGE-v1，在第一次完整验证后，
对完全冻结的普通数据图用 WeakMap 保存 charge，复用原有 frozenData 图
检查并抽为独立模块。可变、访问器、隐藏引用、符号属性和非标准数组不
缓存；内部转移路径仍逐次检查。世界行校验及累计容量预算不变。
`artifacts/r10-native-immutable-charge-v1/run-k70los/result.json` 通过：
512 值重复 8 遍命中 4096 次，值节点遍历 0；实际磁盘项目第二次打开
命中 512 次，值节点遍历 0。新对象、非法值/深度/节点/容量及 getter
行为均有断言。源码身份变化自然由新对象失效，缓存不强持有源数据。
容量、初始化与消费者回归分别见
`artifacts/r10-native-component-charge-v1/run-5QmNGC/result.json`、
`artifacts/r10-native-selected-initialization-v1/run-Ud2SVI/result.json`、
`artifacts/r10-native-presentation-consumer-v1/run-6arwvt/result.json`。
定向 TypeScript/lint 通过；内存效果尚未测量，v6 两次失败不变，不计验收。

容量复用边界补验：缓存限定在 fromPreparedDefinition 内部入口，公开
charge、构造及恢复保持逐次完整验证。框架项目重开仍命中 512 次且值节点
遍历为 0；公开验证同一批已缓存冻结值仍遍历 4608 节点，不命中缓存。
证据：`artifacts/r10-native-immutable-charge-v1/run-jpUlOG/result.json`；
消费者回归：`artifacts/r10-native-presentation-consumer-v1/run-EmvOzP/result.json`。

投影初始化分配对照：
`artifacts/r10-native-immutable-charge-v1/allocation/run-AnDjbv/summary.json`。
三个独立进程/模式，交替顺序，各以 512 冻结自定义组件创建 100 次展示投影；
完整校验路径值节点访问 460800，内部复用路径为 0，投影结果相同。
V8 分配采样包含已回收对象，间隔 32768 字节；样本总量中位数
36,957,392→22,464,336 字节，约减少 39.2%。这是带采样器的初始化微测，
不是完整开关/恢复链路，也不是私有内存、耗时或资格通过；未立即重复正式
100×3 内存测试。首次命令因相对 import 多一级失败，修正后六次执行通过。

完整链路分配对照：
`artifacts/r10-native-immutable-charge-v1/allocation/full-chain-w0NI0h/summary.json`
完成交替顺序三组，五轮热身、30 次完整打开/推进/存档/恢复/查询/关闭。
Worker 分配采样中位数 128,772,272→124,015,912 字节，减少约 3.69%；
父线程减少约 3.14%，但本改动不在父线程执行，不能把该差异归为因果收益。
源码哈希一致，仍为诊断而非内存资格。

同批父线程调用栈归因见 `parent-attribution.json`，约 25.9%～28.1% 的
采样分配在 Node 比较器调用栈中（每组约 23～25.5MB）。这是测试工具自身
开销的直接证据，不证明它就是全部稳态增长的来源。冻结
R10-NATIVE-CHECKPOINT-COMPARISON-v1 后，将 v6 runner 的完整 checkpoint
deepEqual 改为逐字段/逐元素比较 parsed JSON，避免每节点临时键数组；
不改测试字段、512/256、100×3、等待窗口、关闭包装对象或预算。修改前
runner 另存 `artifacts/r10-native-checkpoint-comparison-v1/reference-memory-runner.ts`。

`artifacts/r10-native-checkpoint-comparison-v1/run-LA2IeP/result.json` 通过：
2009 对固定/种子生成 JSON 与 Node 严格深比较一致，覆盖字段增删、嵌套、
数组顺序、键顺序、Unicode、负零；禁用键数组 API 时比较仍完成。
真实 512 对象存档恢复与旧比较器同时通过，修改第 0/255/511 个组件均拒绝。
该 helper 仅适用于解析后的 JSON，不供用户任意对象/访问器/循环图使用。
定向 TypeScript/lint 通过，修复后的正式内存重测尚未运行，历史 FAIL 保留。

修复后的正式 v6 重测已启动：
`artifacts/r10-native-lifecycle-v6/run-caowmj`。已冻结当前源码/runner/helper
哈希，容量复用仅限内部入口，checkpoint 仍完整比较；规模、100×3、
首尾 60 秒中位数、5 秒停稳、包装对象保留及 16MiB 预算均不变。
已结束：首组热身 68 次、100 轮完整执行，首尾窗口中位数
94.68359375→116.5546875MiB，增长 21.87109375MiB，FAIL；后两组
NOT_RUN，源码哈希一致。测量期间未修改列明源码或并发构建/基准。
降低初始化和比较器分配已有直接证据，但该修订未证明稳态内存改善，
不能把减少采样分配量当作预算通过。保留此失败，暂不重复相同修订长测；
P59-02 的代表负载原生执行成本也仍需推进，内存缺口不豁免、不转移验收项。

原生批量根读取计费：按 R10-NATIVE-BATCH-CHARGE-v1，readBatch 根指针
使用已验证 Record.bytes，子字段继续按选中值计算容量。共用原记录查找，
不增加第二次组件索引访问；错误优先级、逐项重复计费和独立 JS 值不变。
`artifacts/r10-native-batch-charge-v1/run-wz4nftvs/result.json` 及 core-tests.txt
记录 61 项 native_components 测试通过（87 项未选择）。测试专用线程计数
证明 2048 次根读取的额外 value_charge 调用为 0，并验证子字段、写后读、
回滚容量、生命周期及缺组件/长指针错误优先级。实际 QuickJS 批量值互相
隔离；25 次重复大值在第 24 项触及 1MiB 结果预算，原请求容量限制仍拒绝
过大的 256 项请求。初始成功案例错误使用该超限请求，修正为 64 项成功并
另行断言 256 项拒绝，未放宽生产预算。计数插桩仅在 cfg(test) 编译。
这是批量 SDK 工作量改进，不证明当前标量读取夹具的 4ms CPU 或生命周期
内存资格；本次未重建 native-runtime 二进制或跑跨进程性能测试。

后续实际入口验证：debug native-runtime 已重建，18 次跨进程工作量与
1/8 Tick、三种观察模式等价检查通过，见
`artifacts/r10-native-access-work-v4/run-EinDu1/result.json`；类型查询及
批量读取端到端回归见 `artifacts/r10-native-typed-query-v1/run-DBPYeS`。
release native-runtime 随后重建（41.41 秒），测试计数插桩不进入该构建。

当前默认展示模式耗时规则另存 R10-NATIVE-DURATION-v2，保留 v1 runner
及历史报告。`artifacts/r10-native-duration-v2/run-XlAwLM/summary.json`
完成三次独立进程，每次热身 10 秒、采样 60 秒、单 Tick 请求，512/256
普通 8 次根读取及一次写入负载不变。全部 46,060 样本、完整存档和活跃/
静态原生查询断言通过，源码及二进制哈希一致；没有并发构建/其他基准。

三次原生 elapsed P95 分别 3.9264/3.9739/3.9632ms，合并 P95=3.956ms，
往返 P95=4.2733ms，聚合非原生开销 P95=0.3754ms。原生三组中位数
相对跨度 0.9783%，往返 0.9150%，低于参考档案 10% 的该项噪声上限。
仍未采集每进程背景 CPU 和电源来源资格，不能把 elapsed 改称 CPU 时间，
也不能单凭这份诊断宣布 4ms CPU 或完整性能资格通过。尚有正式内存失败；
P59-02 与 R10 分子不变。v2 runner 的定向 TypeScript 检查通过。


Windows 环境观测已加入 R10-NATIVE-DURATION-v3：沿用 512/256、每活跃对象
8 次根读取与一次写入、10 秒热身及 60 秒采样 ×3。独立常驻 PowerShell
观察器在请求之间采集 AC、系统 idle/kernel/user 和宿主/原生/采样器 CPU
计数；保留原始整数及 PID 创建时间，拒绝身份变化和缺失计数。每秒窗口
与整体窗口均采用既定 10% 未归属 CPU 上限，短尾窗口合并前一窗口；
不改变电源计划、优先级、亲和性或其他进程。

采样器定向测试通过，见
`artifacts/r10-performance-environment-v1/run-1mtYbp/result.json`。覆盖
超限负载、未知/离线电源、缺失 PID、计数回退、PID 重用及错误后继续采样；
实机 smoke 的环境值为 INVALID_ENVIRONMENT（18.9948%），测试 PASS
仅说明采样器行为正确。定向 TypeScript 与 lint 通过；修复 BigInt 字面量
与仓库较低 target 的 lint 不兼容，保留整数精度。

v3 三组持续测量已完成：`artifacts/r10-native-duration-v3/run-4DGoyK`。该工具补充采样电源及聚合未归属 CPU 证据，不提供逐 Tick CPU
或逐后台进程归因，也不证明完整性能资格。正式内存失败与验收 1/15 保持。

终态：45,819 个样本、完整存档和原生查询断言通过，源码/二进制哈希一致。
原生 elapsed P95=3.9746ms，往返 P95=4.3042ms，非原生聚合开销
P95=0.3828ms；三组原生中位数跨度 1.79055%。电源采样为 AC，但
环境状态为 INVALID_ENVIRONMENT：存在超过 10% 的未归属 CPU 窗口，
全部样本保留，不删除慢样本或放宽预算。该结果不能升级为 CPU 性能资格。
测量结束后的五秒逐进程只读诊断见同目录 `post-run-process-cpu.json`；
可访问进程中 WeChatAppEx、Taskmgr、QQMusic 等持续用 CPU，但事后窗口
不能归因之前的尖峰，且不可访问/瞬态进程未覆盖。不停止用户进程，也不
在未识别干扰时反复重测。下一步仍需逐 Tick CPU 方法及内存失败整改。


逐 Tick CPU 方法探测：Windows GetThreadTimes 的时间单位不等于足够的
测量精度，QueryThreadCycleTime 官方禁止直接换算为毫秒。系统 CSwitch
跟踪入口 WPR 可用，但自有实例 R10CpuProbe 启动返回 0xc5585011：
Failed to enable the policy to profile system performance。结束复核 WPR
未在录制，未改变系统权限或配置。见
`artifacts/r10-cpu-trace-probe-v1/result.json`，CPU 资格继续 NOT_RUN。
资料：https://learn.microsoft.com/en-us/windows/win32/api/realtimeapiset/nf-realtimeapiset-querythreadcycletime
及 https://devblogs.microsoft.com/oldnewthing/20161021-00/?p=94565/ 。

独立生命周期改进按 R10-NATIVE-WORKER-IDLE-v1 冻结：编译 Worker 最多
空闲缓存一个，30 秒后自然回收，快速重开复用、活动租约不受影响。
NativeWorkerPool 的超时取消与身份保护已实现，短期实际 Worker 测试
及实际 NativeSessionHost 30 秒期限测试通过，证据
`artifacts/r10-native-worker-idle-v1/run-eYbNHj/result.json`；验证活动会话
跨过旧期限、自然退出、重开恢复后的完整 checkpoint 及原生查询。
既有完整 RPC/恢复/队列/所有者清理回归通过，见
`artifacts/r10-native-session-host-v1/run-iM4lTZ/result.json`。定向
TypeScript 与 lint 通过。初始使用 TS 参数属性不被 Node strip-only 支持，
已改为普通类字段后完成以上验证。

正式生命周期方法另存 R10-NATIVE-LIFECYCLE-v7：首尾均等待同一生产空闲
政策自然回收再停稳五秒，之后各采样 60 秒。回收期间每 500ms 也记录内存，
保留中途驻留峰值、100 个关闭包装对象、512/256 负载、100×3 轮及原数值
预算。它验证新的资源寿命政策，不代表 v6 常驻缓存增长已被修复；历史
21.8711MiB FAIL 保留，不能跨版本改写成 PASS。

v7 正式测量已启动：`artifacts/r10-native-lifecycle-v7/run-AjsLTJ`。
目前仅为运行中，未形成内存通过证据；测试退出前不修改其列明源码或
并发构建/基准。CPU 跟踪权限缺口不阻止继续生命周期整改。

v7 首组阶段结果：`artifacts/r10-native-lifecycle-v7/run-AjsLTJ/trial-0.json`
100 轮完成，status=PASS；baseline=40,988,672 bytes（39.08984375MiB），
final=53,538,816 bytes（51.05859375MiB），growth=12,550,144 bytes
（11.96875MiB），低于原 16MiB 上限。该结论仅覆盖自然空闲回收后的
首组生命周期；第二组已开始，整体 result.json 与最终源码哈希核对尚未
完成，不将单组 PASS 当成三组验收。历史 v6 常驻缓存失败不被改写。

v7 第二组阶段结果：`artifacts/r10-native-lifecycle-v7/run-AjsLTJ/trial-1.json`
100 轮完成，status=PASS；38.8828125→49.03125MiB，增长
10.1484375MiB。驻留采样中宿主与原生子进程合计最大值为
135.94140625MiB（离散采样峰值，不声称捕获任意瞬时峰值）。第三组
已启动；完整三组判定及最终源码哈希复核仍未完成，R10 分子不变。

v7 正式测量终态：`artifacts/r10-native-lifecycle-v7/run-AjsLTJ/result.json`
lifecycleMemory=PASS，3/3 独立进程各 100 轮通过，notRunTrials=0，
hashesVerified=true；执行器退出码 0。第三组 38.98046875→49.4609375MiB，
增长 10.48046875MiB。三组增长分别为 11.96875、10.1484375、10.48046875MiB，
均低于冻结 16MiB；最大离散合计驻留采样 136.69921875MiB。

独立复核输出同目录 `verified-summary.json`：重新核对当前列明源码哈希、
结果报告 SHA256、六个稳态窗口的原始样本与中位数、全部 300 个循环的
原生子进程退出记录及预算。每个窗口 117–118 个样本，首末采样跨度
59.555–59.996 秒，采集循环持续满 60 秒。没有强制 GC、临时父进程替换或
仅在结尾显式清池。

本次通过仅属于新版生产空闲回收政策下宿主/世界/观察生命周期，不能把
v6 常驻缓存 21.8711MiB 的失败改为成功，也不证明活动会话 30 分钟、
Player/GPU/资源/音频/UI 生命周期。P59-02 代表负载 CPU 与环境资格仍缺，
R10 验收继续 1/15。所有本次测量进程已由执行器正常结束。


单项写入分组开销按 `R10-NATIVE-SINGLE-WRITE-v1.json` 消除：
`writeField` 直接调用单记录暂存路径，避免单元素 Vec 以及两棵临时
BTreeMap；一项 writeBatch 使用相同路径，多项仍走原有分组算法。
保留原检查次序、错误 operation/key/detail、版本推进、完整候选验证
和首次原值回滚。与原分组路径对照成功写入、十类失败、视图失效、
连续写入及回滚；2048 次单项写入的分组路径调用从 2048 降为 0，
计数仅在 cfg(test) 中存在。

最终生产绑定改动后 `cargo test -p ai-game-script-host --lib native_ --offline`
通过 127 项、24 项未选；该过滤包含冻结的 native_components、
native_execution、native_session 三组。记录及原始输出为
`artifacts/r10-native-single-write-v1/run-anrc45lm/result.json`、core-tests.txt。
debug native-runtime 重建后，18 个进程的 512/256 访问工作量、三种观察
模式及 1/8 Tick 完整状态一致通过，见
`artifacts/r10-native-access-work-v4/run-nvRpEj/result.json`。

本次减少的是框架普通写入的临时分组分配，没有改变发布预算，也没有
重新测量 elapsed/CPU；release 二进制仍为前一修订。本轮不把 v7 内存
报告伪称为新 Rust 修订的实测，宿主空闲策略未改；后续性能测量需重建
并绑定候选二进制身份。CPU 资格仍缺，R10 保持 1/15。


单项写入优化后的 release native-runtime 已重建（41.14 秒）。沿用
R10-NATIVE-DURATION-v3 的三组测量完成，见
`artifacts/r10-native-duration-v3/run-oMDDVr/summary.json`：46,858 样本，
完整 checkpoint/查询和回执断言通过，源码及二进制哈希一致。
原生 elapsed P95=3.8727ms、往返 P95=4.1997ms、聚合非原生开销
P95=0.3778ms；三组原生中位数跨度 1.13171%。

三组原生 P95 分别为 3.9103/3.8495/3.8475ms；AC 采样均成立，
聚合未归属 CPU 为 7.7336/7.6613/7.2001%，但每秒窗口分别有
15/14/14 个超过 10%，最大值 16.7963/18.1960/13.9844%。
按冻结规则三组均 INVALID_ENVIRONMENT，qualification=NOT_RUN。
相对旧 v3 报告的数值下降不能在这些环境条件下归因为本次优化，也不
证明 4ms CPU 或完整帧资格。保留全部样本，暂不重复相同干扰条件测量；
后续继续推进独立验收缺口。v7 内存报告仍绑定其此前的 Rust/二进制修订，
本次不虚构新 release 的生命周期重测。R10 分子不变。

## 当前候选：工作量与生命周期证据刷新

加入宿主源策略和可选物理阶段后，release `native-runtime` 已通过
`cargo build --locked --release -p ai-game-script-host --bin native-runtime`
重建，构建耗时 3 分 11 秒。日志及实际 rustc 版本保存在
`artifacts/r10-native-access-refresh-v1/build.txt`、`rustc.txt`。

访问工作量检查按既定 v4 负载执行：512 对象、256 活跃、三种观察模式、
1/8 Tick、三轮共 18 个独立原生进程全部通过，完整检查点哈希只有一种。
报告为 `artifacts/r10-native-access-work-v4/run-aHPZV7/result.json`。
另行复核了 18 个 PID、全部列明输入哈希及 release 二进制身份，汇总见
`artifacts/r10-native-access-refresh-v1/result.json`。无 elapsed/CPU 资格结论。

工作量与 v7 生命周期执行器现在共用冷路径源码清点：新增 Rust 模块、
physics 依赖源码、宿主 runtime/capabilities 辅助文件、工具链/构建配置和
依赖锁文件进入哈希列表，避免仅跟踪旧的几个入口文件。它是扩大的源文件族
清点，不声称逐项静态解析了所有外部依赖；外部版本由锁文件及工具链记录约束。
本次工作量报告绑定 184 个输入。修改未改变负载、循环数、容差或预算。
格式、lint、允许项目现有 JS 模块参与推断的定向 TypeScript 检查通过；
初次省略 `--allowJs` 的检查因已有 JS 模块缺声明而失败，未修改这些模块。

新二进制的 v7 三组各 100 轮生命周期测量已完成并 PASS：
`artifacts/r10-native-lifecycle-v7/run-mgp5JK/result.json`。沿用 30 秒自然
空闲回收、两端 60 秒窗口、每循环 5 秒停稳、保留关闭包装对象和全部既定
内存预算；测量期间未修改列明源码或并发构建/基准。CPU/环境资格仍缺，
P59-02 和 R10 完成计数均不变。

### 生命周期原始报告复核

`node scripts/verify-r10-native-lifecycle.mjs <run-directory> [new-summary.json]`
可在三组测量完成后独立复核 v7 报告：要求终态 PASS、三份原始 trial 与
汇总一致，核对记录的当前输入哈希，重算两端窗口中位数和全部采样进程的
合计私有内存峰值，并逐循环核对驻留/退出样本和资源计数。输出文件采用
独占创建，不覆盖历史证据。原始样本首尾跨度会列出；完整 60 秒窗口及
现场空闲池断言仍由绑定哈希的测量执行器证明，不从样本跨度虚构结论。

核验器已通过语法、定向 lint 与 8 个合成报告案例，包含错误中位数、
缺失退出样本、未退出子进程、单进程未超限但合计超限、重复 trial 进程及
哈希不符的拒绝。记录在
`artifacts/r10-lifecycle-verifier-selftest/synthetic-ClBF8L/selftest.json`。
该目录使用历史样本重组为测试输入，明确不是当前运行时或性能验收证据。
`run-mgp5JK` 三组均 PASS，独立核验报告为同目录 `verified-summary.json`：

| 组 | 基线 MiB | 最终 MiB | 增长 MiB | 采样合计峰值 MiB |
| --- | ---: | ---: | ---: | ---: |
| 0 | 39.37890625 | 49.375 | 9.99609375 | 135.890625 |
| 1 | 40.0859375 | 50.5546875 | 10.46875 | 135.20703125 |
| 2 | 40.73046875 | 51.26953125 | 10.5390625 | 137.4296875 |

六个稳态窗口各 117 个样本；重算中位数与原始报告一致，300 条循环退出记录
及 210 个输入哈希核对通过。保留全部驻留/自然回收样本，没有强制 GC。
结果证明当前候选的无头宿主/世界/观察器生命周期达到 v7 预算，不证明
Player/GPU/音频/UI 生命周期、逐 Tick CPU 或 30 分钟 P63 资格。

### 组合正确性证据的修订绑定

检查 P59-02 验收覆盖时发现，`check-r10-native-composed.ts` 原来仅在结束时
记录少量输入哈希，并只保存恢复后的最后一个原生 PID。现补充运行前后实现/
二进制哈希核对、生成项目源文件指纹及故障注入后的还原核对，保留每次原生
会话及恢复后的进程段、三个 Player PID。源码清点包含原生源码族、Player、
模板及项目/工作区辅助模块；不声称已静态解析所有传递依赖。

每次结果写入独立 run 目录，主执行阶段失败会留下 FAIL，不再覆盖历史根
报告。`R10-NATIVE-COMPOSED-v3.json` 同步报告路径和证据记录说明，原输入、
状态/错误/回滚预期不变。格式、lint 和定向 TypeScript 检查通过。

生命周期测量终态后，以 `cargo build --locked --offline -p ai-game-script-host
--bin native-runtime -p ai-game-player --bin ai-game-player` 重建当前开发版，
50.10 秒完成。新版组合脚本通过，报告为
`artifacts/r10-native-composed-v1/run-hL12Us/result.json`；独立摘要及构建日志在
`artifacts/r10-native-composed-refresh-v1/`。9 组会话覆盖 1/8 Tick 批次与
Tick 16 新进程恢复，记录 12 个原生进程段；三个独立开发包 Player 的
检查点与会话完全相等。过期视图、越权、目录修订变化及 Tick 17 失败的
完整回滚断言通过。另行核对 385 个实现/二进制输入、30 个生成夹具输入、
独立 PID 和唯一检查点哈希。

本次是默认二维模板生成并经普通开发构建链运行的组合正确性证据，不是
release CPU、真实窗口/GPU、物理世界或完整 P59-02 资格。最新访问工作量
证据此前误列在 ED-08，现归回 ED-02；该索引修正和新增 PASS 均不单独增加
R10 分子。SDK 合同同时按实际源入口区分项目/进程/Player/磁盘版本，移除
早期 /5 画面及 Prefab 状态限制对当前能力的误述，完整验收仍保持未完成。

## 2026-09-27 引擎组件类型权限

`native-engine-write-policy/2` 在实例集合之外保留最多 256 个组件类型。
冷准入检查这些类型的全部已有记录（包括禁用记录）均有实例写保护；
通用 typed add/spawn/Prefab 不能新增保留类型，混合结构批次原子拒绝。
普通自定义类型的创建继续可用。类型集合排序绑定执行修订；更换或丢弃
策略恢复拒绝，空集合与 `/1` 保持相同修订和行为。旧仅实例 API 遇非空
类型策略明确拒绝，不能静默丢弃类型保护。

`R10-ENGINE-TYPE-AUTHORITY-v1.json` 冻结了成本和拒绝合同。
`artifacts/r10-physics-source-v1/run-VVN0tf/result.json` 记录当时物理核心
25、宿主 185（6 忽略）、进程适配 7、Player 存档 5 通过。该报告早于本轮
普通项目编译和 Player 观察修改；不把其全部源哈希当作修改后的当前证据。
新增类型权限测试覆盖 /1 兼容、严格输入、普通自定义创建、混合批次拒绝、
多模型安装顺序、策略排序、恢复和连续 Tick。

普通场景编译已使用该策略，后续新进程及 Player 证据见
[物理项目编译](ROUND-10-PHYSICS-PROJECT.md)。P59-02 的完整代表负载、
生命周期及 CPU 资格仍未收口，类型权限子项通过不改变 1/15。

2026-09-28 补充：[同步组件 Tick CPU 上界](ROUND-10-NATIVE-CPU-BOUND.md)
已建立单侧判定并实测当前 Release 三轮 46,716 个样本。状态与身份断言
通过，上界数值均低于 4ms，但后台 CPU 窗口超限，结果
INVALID_ENVIRONMENT，不构成 CPU 或 P59-02 资格通过。
