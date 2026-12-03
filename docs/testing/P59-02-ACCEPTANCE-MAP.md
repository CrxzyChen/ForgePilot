# P59-02 验收证据对应表

2026-09-27。状态：IN_PROGRESS；本表整理已有证据及剩余条件，不修改
ROUND-10-ACCEPTANCE-CRITERIA、B01/B02 或共同完成标准，也不是通过凭证。

2026-09-30 当前增量：[冷启动守护身份与生命周期 v10](ROUND-10-NATIVE-LIFECYCLE-v10.md)
补齐先前遗漏的 guard 源码/实际二进制身份，源覆盖的 910 个本地文件检查通过。
`run-Guj3WH` 三轮各 100 次及独立复核完成，增长 8.68/8.44/8.52 MiB；
`run-QrME9T` 三进程、27 条时序记录和完整检查点一致。
方法锁恢复 METHOD_REVIEWED，1,135 个输入与旧锁字节均独立复核。
新预检 `run-tOAdK6` 为
INVALID_ENVIRONMENT（20/20 窗口超限、聚合 16.0579418258%），不计性能资格。
下述生命周期与方法审阅记录保留其历史修订范围。

此前安装版准入配方变更后，CPU 方法锁为 REVIEW_REQUIRED；此前生命周期和
方法结果保留原始修订。新增冷路径依赖影响未完成复核，不计当前修订性能资格。

最新空闲环境复核 `artifacts/r10-performance-preflight-v1/run-hU6Ezu`：
10/20 窗口超过 10%，整体 10.537684%，AC 正常；原始数据、计算及源哈希
独立复核通过。构建和窗口测试结束后仍不满足预检，正式 CPU 资格保持 NOT_RUN。

当前修订复测：随包配方元数据进入 Worker 依赖图后，原 v9 三轮各 100 次
生命周期 `artifacts/r10-native-lifecycle-v9/run-eWCIc1` 已全部通过；增长
11.72265625/7.07421875/8.625 MiB，1,125 个输入独立复核。当前 CPU 配置
选择 `run-FAzIgo` 三进程通过；方法复核 `review-E71ivE` 绑定 1,116 个输入，
锁已恢复 METHOD_REVIEWED。新环境预检 `run-2mJzih` 仍有 12/20 窗口超限，
整体 11.438802%，未启动正式 CPU 计时，P59-02 保持 IN_PROGRESS。
下述旧修订 PASS 和 METHOD_REVIEWED 记录均保留其原始修订范围。

2026-09-29 原生项目测试入口新增后，CPU v3 当前锁为 REVIEW_REQUIRED：旧审阅
方法和生命周期证据保留其修订范围，新冷路径需做影响复核。三窗口环境探测
仍全部超过 10%，未开展新的正式性能测量，见 CPU 方法 v3 文档。

后续 [空间 SDK 入口计数](ROUND-10-NATIVE-SDK-SPATIAL-COUNTERS.md) 已修改
Rust resident world；下述 CPU 方法锁及生命周期结果现在是此前修订的
证据，不能直接复用为当前修订资格。[计数传输与公开诊断](ROUND-10-NATIVE-SDK-SPATIAL-DIAGNOSTICS.md)
已在 Debug 链路验证，后续[自动/物理恢复矩阵](ROUND-10-NATIVE-SDK-SPATIAL-RESTORE.md)
已覆盖 Debug/Release 两种构建；安装交付与当前默认诊断配置性能仍未验证。
[生命周期 v9](ROUND-10-NATIVE-LIFECYCLE-v9.md)三轮各 100 次已完成并独立复核：
增长 10.046875/7.25390625/8.91796875 MiB，合计采样峰值最大 139.0234375 MiB，
1114 个输入一致。仅宿主/世界/观察器内存与关闭范围通过。
[CPU 方法 v3](ROUND-10-NATIVE-CPU-METHOD-v3.md)已对齐双观察器、完成源码复核
和三个 Release 进程的配置组合检查，1105 个输入锁定为 METHOD_REVIEWED；
正式 CPU 资格仍 NOT_RUN，不能用方法复核替代性能实测。

2026-09-29 当前证据覆盖复核发现生命周期旧清单遗漏 48 个 Worker 传递
依赖，已补齐自动收集并验证唯一、稳定清单。见
[源依赖覆盖](ROUND-10-NATIVE-EVIDENCE-SOURCES.md)。下面 v8 历史实测值保留，
但不据其旧清单证明当前完整依赖修订的资格。补齐后的重测
`artifacts/r10-native-lifecycle-v8/run-UqV2Lk/result.json` 已完成并独立复核：
1113 个输入哈希一致，三轮各 100 次 PASS；增长
10.921875/9.07421875/9.859375MiB，最大合计采样峰值 140.2421875MiB，
满足冻结内存预算。只计宿主/世界/观察器生命周期，不计 CPU、GPU 或 P63。
CPU 方法锁随后完成重新审阅：`artifacts/r10-native-cpu-method-review/run-MdvzW9`，
保留全部旧唯一输入并补齐 48 个依赖，当前 1100 个输入及三进程计时/诊断
组合短检查通过独立复核。状态 METHOD_REVIEWED，不是 CPU 资格；未重复
同条件环境预检。详见 [当前方法记录](ROUND-10-NATIVE-CPU-METHOD-v2.md)。

随后短探测观察到三个低于门槛的窗口，因此追加一次冻结环境预检：
`artifacts/r10-performance-preflight-v1/run-BLmaF8/result.json` 仍为
INVALID_ENVIRONMENT（6/20 窗口超限，整体 9.659244%）。原始样本与哈希
已独立复核；均值下降不替代逐窗口门槛，未启动正式 CPU 计时。

2026-09-29 生命周期长测后复核 CPU 方法锁，1239 个输入未变。新预检
`artifacts/r10-performance-preflight-v1/run-TD9y2O/result.json` 仍有 10/20
窗口超限，整体未归属 CPU 10.767866%。只读诊断显示主要系统忙碌时间在
内核态，但不足以归因到具体驱动/服务；详见 [CPU 方法记录](ROUND-10-NATIVE-CPU-METHOD-v2.md)。
未重复启动正式计时，CPU 资格仍 NOT_RUN。

2026-09-29 [当前诊断配置生命周期 v8](ROUND-10-NATIVE-LIFECYCLE-v8.md)
已完成，目录 `artifacts/r10-native-lifecycle-v8/run-Aao40N`，1065 个当前输入
哈希通过独立复核。三轮各 100 次全部 PASS、notRunTrials=0；稳态增长分别
9.27734375/10.140625/11.609375MiB，最大合计采样峰值 142.05078125MiB。
300 次 SDK 计数及退出记录通过复核，保持 v7 的全部规模与内存预算。
只计宿主/世界/观察器生命周期通过；CPU、Player/GPU、P63 资格未由此证明。

2026-09-29 当前 [CPU 方法 v2](ROUND-10-NATIVE-CPU-METHOD-v2.md)已复核并锁定
1239 个输入。duration v4 对齐普通 Studio 的呈现/4 与计数诊断，并校验
实际热身时长和逐 Tick 工作量；三进程配置短检查通过。最新预检仍为
INVALID_ENVIRONMENT（10/20 窗口超限、整体 10.6381%），未运行正式计时。

2026-09-29 当前 [SDK 代表负载 v5](ROUND-10-NATIVE-ACCESS-WORK.md)：Debug 与
新建 Release 各 36 个进程通过诊断开关、三种观察模式、1/8 Tick 分批、
Tick32→40 恢复续跑；每 Tick 真实调用数精确为 2048 读/256 写，两个构建
的完整检查点相同。每组 1038 个输入哈希独立复核。工作量通过不等于性能
资格；后续源码修改已使旧 CPU 方法锁失效，仍须重新审阅和合格环境实测。

2026-09-29 [Studio/MCP SDK 计数诊断](ROUND-10-NATIVE-SDK-ACCESS-DIAGNOSTICS.md)：
普通 Studio owner 的 runtime.read_trace 暴露版本化最新样本，完整/摘要
与人工入口一致；失败、重启、停止和场景替换隔离验证通过。能力描述映射
真实计数但保留空间查询和安装测试缺口。尚未取得当前 Release 性能资格。

2026-09-29 [SDK 计数宿主通信](ROUND-10-NATIVE-SDK-ACCESS-WIRE.md)：
显式观察选项接通直接/Worker 回执与严格校验，27 组真实通信检查通过，
含失败 Tick、恢复归零、重试、摘要与损坏回执拒绝。Rust 会话 14 项、
进程适配器 7 项通过。尚未作为 Studio/MCP 公共诊断发布，不计性能资格。

2026-09-29 原生 SDK 计量增量：[组件绑定入口计数](ROUND-10-NATIVE-SDK-ACCESS-COUNTERS.md)
接入六种访问，拒绝和回滚工作不丢失，恢复世界从零计数。脚本宿主库
276 项通过、6 项外部夹具测试忽略；证据
`artifacts/r10-native-sdk-access-counters-v1/run-Bv2LWD/result.json`。
尚未发布到 session/Studio/MCP，也不是 Release 性能资格。

2026-09-29 普通默认入口复测：2D、3D、mixed 模板各通过 Doctor、生成
SDK 类型检查、MCP script.api、普通组件命令、自定义注册表、输入、保存
重开、启动场景事务及独立 Player 构建/执行。证据分别为
`artifacts/r10-native-template-v1/run-w0UNvv/result.json`、
`artifacts/r10-native-template-3d-v1/run-U6BWHo/result.json`、
`artifacts/r10-native-template-mixed-v1/run-8ZdFCF/result.json`。
各报告的源码/二进制和最终项目哈希已独立复核。
Studio/MCP 控制检查 `artifacts/r10-native-studio-control-odJXXo/result.json`
通过启动、输入、暂停、单步、推进、继续、重启、停止、定时器、并发、
不降级、慢脚本取消和错误源定位；其 9 个显式输入哈希已核对。该报告
的指纹范围较窄，不宣称覆盖全部工具依赖；完整人工/AI 权限仍属 P59-04。
本次不包含 Electron 视觉、物理输入、AI 自主全旅程或 CPU 性能资格。

2026-09-29 三轮生命周期结束后，独立环境预检
`artifacts/r10-performance-preflight-v1/run-7DOjqu/result.json` 仍为
INVALID_ENVIRONMENT，10/20 个窗口超过冻结 10% 背景 CPU 门槛。未启动
同条件计时长测，当前方法锁虽已复核，CPU 资格仍 NOT_RUN。

2026-09-29 当前 debug 工具链重建后，普通模板组合检查
`artifacts/r10-native-composed-v1/run-WoA64v/result.json` 通过：三轮各
1 Tick、8 Tick 与 Tick16 新进程恢复共 9 次会话，另有 3 个独立 Player
进程，完整检查点一致；每个 Player 编译 1 次、回调 95 次。已覆盖
Prefab 生命周期、事件、作用域、越权拒绝和 Tick17 失败回滚。
同目录 verified-summary.json 独立核对报告一致性、PID、计数及 1277
个当前输入哈希；不是 CPU、内存或 GPU 资格。

2026-09-29 当前同步 CPU 上界方法已复核，旧锁的 29 个输入变化已处理，
修订锁扩至 1233 个输入，包含新增模块与本地原生依赖。旧锁与新锁归档在
`artifacts/r10-native-cpu-method-review/run-50cqsS`，详见
`ROUND-10-NATIVE-CPU-BOUND.md`。该记录为 METHOD_REVIEWED，计时和性能
资格仍 NOT_RUN；既有生命周期进程的 1060 个输入哈希未改变。

2026-09-29 本次恢复 Goal 后，环境预检
`artifacts/r10-performance-preflight-v1/run-eqTEBZ/result.json` 为
INVALID_ENVIRONMENT，12/20 窗口超限。未运行 CPU 正式长测。Release
宿主已重建，`artifacts/r10-native-access-work-v4/run-hqeoHU/result.json`
18 个进程、512 对象、三种观察模式和 1/8 Tick 分批对照通过；报告中的
全部输入哈希另行复核一致。当前修订的三轮各 100 次生命周期检查
`artifacts/r10-native-lifecycle-v7/run-IQkdqR/result.json` 三轮各 100 次
全部通过，notRunTrials=0。独立复核 verified-summary.json 重算稳态
增长 10.9453125/11.86328125/10.32421875MiB，均低于原 16MiB；最大
合计离散采样峰值 141.91015625MiB。300 次子进程退出及 1060 个输入
哈希通过复核。本结果只覆盖宿主/世界/观察器生命周期，不计 CPU、
Player/GPU 或 P63 浸泡资格；P59-02 保持 IN_PROGRESS。

2026-09-29 本轮无并发构建的环境预检为
`artifacts/r10-performance-preflight-v1/run-EnJzYG/result.json`：20 个窗口
中 9 个超过原 10% 上限，聚合未归属 CPU 10.2049%，AC 与输入哈希检查
通过，结果 INVALID_ENVIRONMENT、qualification=NOT_RUN。未启动正式
耗时长测或放宽档案；随后继续可独立开展的 Player UI 绘制复用工作。

2026-09-29 普通字段路径开销：冻结 `R10-NATIVE-FIELD-POINTER-v1.json`，
将 resident SDK readField/readView/readBatch 及单项/批量写入的无转义 JSON
Pointer 遍历改为借用 token，带 `~` 的路径继续使用锁定 serde_json 实现。
2048 次嵌套读写的旧解码委托调用由 4096 降至 0；7242 条路径的读取和
可变遍历与参考实现一致，覆盖空 token、数组索引、Unicode 和转义组合。
调用点的权限、4096 字节路径上限、版本、返回值隔离和事务语义未改变。

证据 `artifacts/r10-native-field-pointer-v1/result.json`：103 项组件层
回归通过、0 失败/忽略、173 项不在过滤范围，输入哈希复核通过。失败
基线为同目录 `baseline-decoder.log`（旧路径计数 4096，预期 0）；首次
文件创建失败的编译日志另保留为 `baseline.log`，不作为性能失败基线。
重建 debug 原生宿主后，`artifacts/r10-native-access-work-v4/run-gW9ZFD/result.json`
18 进程、512 对象、三种观察方式、1/8 Tick 分批的完整检查点和工作量
对照通过。

计数证明解码路径消除，不是实测分配量或 CPU/内存资格。SDK 参数字符串、
返回值和写入事务仍有各自成本；不宣称整个 SDK 零分配。当前未重建 Release
或 Player，也未重测生命周期；旧 Release 证据不能直接覆盖本次原生修订。
性能环境无已确认变化，未重复运行同条件长测，P59-02 保持 IN_PROGRESS。

2026-09-29 最新环境复核：`artifacts/r10-performance-preflight-v1/run-rRLDga/result.json`
返回 INVALID_ENVIRONMENT，20 个窗口中 7 个超出原 10% 后台 CPU 门槛。
未启动同条件长测、修改系统设置或放宽冻结标准。后续独立 UI 正确性验证
不计入 P59-02 CPU 资格。

本次原门禁复核：`artifacts/r10-performance-preflight-v1/run-7s1J1q/result.json`
为 INVALID_ENVIRONMENT，20 个窗口中 9 个超过冻结背景 CPU 门槛。
聚合值 9.9005% 虽低于 10%，不能代替逐窗口要求；AC 和输入哈希通过。
未启动正式长测或放宽门槛，性能资格仍 NOT_RUN。随后继续源文件到真实
Electron UI 的独立正确性验证，不能用于替代 P59-02 性能验收。

UI 实现期间再次复核原环境预检：
`artifacts/r10-performance-preflight-v1/run-oJAYBx/result.json`，20 个窗口
中 10 个不满足冻结环境要求，结果 INVALID_ENVIRONMENT，性能资格仍
NOT_RUN。未据此启动长测或降低门槛；继续独立的实现与正确性工作。

2026-09-28 后台来源诊断：进程清点未发现仍运行的 native-runtime、
ai-game-player、Cargo/rustc 或匹配项目命令的测试进程。独立 20 秒进程
CPU 差值记录于 `artifacts/r10-background-attribution-20260928-225001/result.json`，
可访问且身份连续的进程合计约 2.984% 整机 CPU；不可访问、短命进程
不在该数值中。随后系统格式化计数三次为 11%/8%/15%，见同目录
`system-counters.json`。这些计数窗口不同且观测本身有开销，不能相减
推断某驱动、服务或应用是根因，亦不能替代正式环境门禁。

原门禁再次运行：`artifacts/r10-performance-preflight-v1/run-SStnCC/result.json`，
13/20 窗口超限，聚合未归属 CPU 12.0612%，AC 与输入哈希检查通过，
仍为 INVALID_ENVIRONMENT、qualification=NOT_RUN。没有可确认归属本任务
的遗留负载可清理；本次未结束用户进程、改电源配置或启动同条件长测。
后续性能资格仍需要满足冻结环境；可独立进行的实现与正确性工作继续。

2026-09-28 本次环境复核：
`artifacts/r10-performance-preflight-v1/run-iTTBNl/result.json` 返回
INVALID_ENVIRONMENT，20 个窗口中 13 个超过原 10% 后台 CPU 门槛。
未启动同条件长测、放宽预算或更改系统配置，性能资格仍为 NOT_RUN。

2026-09-28 批量写入的实际宿主续跑复核：当前 debug 宿主已重建；v2 的
36 组普通 SDK 标量/批量、三种观察方式、1/8 Tick 分批对照通过，证据
`artifacts/r10-native-batch-root-consumers-v2/run-fdYjl3/result.json`。随后冻结
v3，将全部 36 组扩展为 Tick 32 检查点、不中断推进至 40、关闭 writer、
新会话恢复并续跑至 40。完整检查点精确一致，读写进程不同，双方关闭后
观察驻留清空，见 `artifacts/r10-native-batch-root-consumers-v3/run-TsJ6mp/result.json`。
同目录独立复核核对两份完整矩阵、PID 和当前显式输入哈希。执行器补入共享
本地依赖源清单，并按是否捕获异常判定失败，避免假值异常被当作成功。
这补齐本修订实际宿主的定向一致性证据；不等于磁盘存档、Player 窗口、
Release 性能、100 轮生命周期或 P59-02 复合验收通过。

2026-09-28 批量 SDK 容量复用：冻结 `R10-NATIVE-BATCH-CHARGE-v1.json` 后，
256 个组件整值写入的失败基线为 512 次容量计算；复用最后整值输入的
已验证容量后为 256 次。字段组合、重复键、超限输入、Schema 拒绝和
回滚检查通过；原生库回归 241 通过、0 失败、0 忽略、24 项不在过滤范围。
见 `artifacts/r10-native-batch-charge-v1/result.json` 及原始日志。首次回归
240 通过、1 失败是旧单项对照测试仍要求分组路径计算两次；已随真实成本
变化更新为一次，状态及回滚对照不变。本次没有重建宿主/Player 或执行
CPU 长测，不将此前二进制及生命周期报告当作此修订通过证据。
环境预检 `artifacts/r10-performance-preflight-v1/run-ou64uE/result.json`
仍为 INVALID_ENVIRONMENT，12/20 窗口超过冻结的 10% 门槛。

生命周期复测结束后的环境预检仍失败：
`artifacts/r10-performance-preflight-v1/run-bvyojr/result.json` 为
INVALID_ENVIRONMENT，20个窗口中12个超过冻结的10%背景CPU门槛。
未启动同条件耗时长测或刷新CPU方法审阅锁，不影响已完成的生命周期统计。

2026-09-28 当前 Release 生命周期与工作量复核：重建原生宿主后，
`artifacts/r10-native-lifecycle-v7/run-CnJDBI/result.json` 三轮各100次通过，
退出码0、notRunTrials=0、hashesVerified=true。独立验证器复算全部窗口
中位数、合计采样峰值、300次关闭记录和1034个输入哈希，见同目录
`verified-summary.json`。三轮稳态增长12.52734375、11.2421875、
10.47265625MiB，均满足原16MiB预算；最大合计采样峰值135.875MiB。

同一Release的18进程SDK工作量检查通过，512对象/256活跃、三种观察方式、
1/8 Tick分批不变：`artifacts/r10-native-access-work-v4/run-HIWGSO/result.json`。
生命周期目录内的 `work-identity.json` 核对两组1002个共同输入及当前文件
哈希一致，原生二进制SHA256为
`aacbe56b9def5415199c66d447de21af8eb09038de13cc3c01a0bcf20182f4dc`。
这补齐该修订的宿主/世界/观察器生命周期证据，不包含CPU资格、完整Studio
所有权、Player/GPU或30分钟浸泡；P59-02仍未完成。下文保留历史修订记录。

当前本地依赖覆盖修复见[证据源清单](ROUND-10-NATIVE-EVIDENCE-SOURCES.md)。
旧共享清单遗漏动画、导航和本地 Rapier/Recast 文件；不追认旧报告的完整
依赖修订一致性。新清单覆盖检查与当前 debug 18 进程工作量复核通过，
证据为 `artifacts/r10-native-access-work-v4/run-MIo97V/result.json`。
最新预检 `artifacts/r10-performance-preflight-v1/run-RtBRhi/result.json`
仍为 INVALID_ENVIRONMENT，12/20 窗口超限，最高 23.5973%；未启动长测。

2026-09-28 本次环境复核：`artifacts/r10-performance-preflight-v1/run-9rj4CN/result.json`
为 INVALID_ENVIRONMENT，20 个逐秒窗口中 14 个超出冻结背景 CPU 门槛，
最高 24.4548%，源哈希核对通过。未启动同条件长测、更新 CPU 方法审阅锁
或放宽阈值。P59-02 性能资格仍未证明；继续不依赖计时环境的组合正确性
工作，不能用该工作替代性能条件。

2026-09-28 默认 3D 入口已接入：新建 `empty-3d` 默认 `/7`，与 2D 共用
原生声明、输入和技能；缺失清单继续报错，既有项目不自动迁移。普通控制、
类型化脚本、MCP、重开、开发 Player 与基础三维画面证据见
[默认 3D 项目](ROUND-10-NATIVE-DEFAULT-3D.md)。该改动不完成 mixed、
全 AI 制作旅程或当前修订性能/生命周期验收。

2026-09-28 结构准入修复：当前增量预约与索引冲突检查见
[结构变更预算证据](ROUND-10-NATIVE-STRUCTURE-BUDGET.md)。128 次独立生成/
销毁的预算条目访问各由 41,920 降至 640，保留删除后写入、容量拒绝、
图事务及 Tick 回滚语义。本次重新验证当前二进制的普通 SDK/组合会话和
物理项目链路；下列早期生命周期及耗时结果仍只代表各自记录的源码版本。
此工作不补齐逐 Tick CPU 观测或参考环境资格，P59-02 继续 IN_PROGRESS。

2026-09-28 mixed 数据底层：共享编译程序已支持双空间索引和检查点 8，
五项定向测试及三次真实新进程续跑通过，见
[双空间索引证据](ROUND-10-NATIVE-MIXED-SPATIAL.md)。当前只建立原生数据
前置能力；随后普通 `/8` 项目、发现/声明、混合呈现和默认模板已接入，
当前修订证据见[原生 mixed 项目](ROUND-10-NATIVE-MIXED-PROJECT.md)。
同对象双维呈现、独立相机、增量复用与跨进程恢复通过，实际两端图像
几何 IoU 0.998561、覆盖层 IoU 1。九份报告共 2509 条来源/产物哈希
复核通过；完整 AI/性能/生命周期资格仍未完成。

2026-09-28 环境预检：新增冻结诊断
`R10-PERFORMANCE-PREFLIGHT-v1.json` 与
`node scripts/measure-r10-performance-preflight.ts`，在无游戏基准的情况下
保留 20 个逐秒窗口、原始计数、源文件哈希及聚合结果。全窗口与聚合均
通过才报告 READY_FOR_MEASUREMENT；它不证明后续运行、硬件/电源方案身份
或 CPU 资格，正式测量仍须独立采样。观察失败保存部分证据并拒绝通过。
实测 `artifacts/r10-performance-preflight-v1/run-lJB4GY/result.json`：
AC 满足，源文件哈希一致，但 9/20 窗口超过冻结的 10% 未归属 CPU 上限，
最高 17.4153%；聚合 9.6157% 虽低于上限，仍判 INVALID_ENVIRONMENT。
因此没有再次启动同条件长测，没有关闭其他程序或改变系统配置。
逐 Tick CPU 观测和受控测量条件仍待补齐，P59-02 保持 IN_PROGRESS。

2026-09-28 逐线程 CPU 接口实测：冻结
`R10-THREAD-CPU-PROBE-v1.json`，执行
`powershell.exe -NoProfile -File scripts/r10/probe-thread-cpu.ps1`。
证据为 `artifacts/r10-thread-cpu-probe-v1/run-2a53dfbf7dac4d2bb1ca9cdf4bc8e6a2/result.json`
及同目录 `verified-summary.json`。保留 20 次热身、200 次 2ms 忙循环和
20 次 10ms 休眠的同线程原始计数，不更改系统设置。忙循环 elapsed P95
为 2.0004ms，但 187/200 次 GetThreadTimes CPU 增量为 0，观测到的最小
正增量为 15.625ms；休眠对照 19/20 次为 0，正增量同样为 15.625ms。
因此该接口在本次环境下不能分辨 4ms 逐 Tick CPU P95，不将 100ns 单位
误认为实际精度。周期计数在所有样本中递增，但依照官方合同不换算毫秒。
240 条记录的线程身份、计数单调性、原始分组统计及两个源文件哈希独立
复核通过；这仅关闭了该测量方法的可行性疑问，不是运行时性能资格。
WPR/CSwitch 先前的权限失败仍保留；未再次请求跟踪或修改权限。

2026-09-27 普通 SDK 批量整值跨进程验证：
`artifacts/r10-native-batch-root-consumers-v2/run-75iO8K/result.json` 36 进程
通过：512 对象/256 活跃、每对象 8 次读取、32 Tick，逐项整值与批量整值
两种脚本、三种观察模式、1/8 Tick 分批、各三次重复。同一脚本完整检查点
一致；跨脚本仅排除且保留各自 execution_revision，其余检查点字段全等。
活动/静态状态、按需观察、编译次数及关闭清理断言通过，定向类型/lint 通过。

v1 错误地认为最多 256 项即可准入，该夹具超过现有 64KiB 请求计费上限，
失败保留在 `artifacts/r10-native-batch-root-consumers-v1/run-rRDSD7/result.json`。
按既有合同冻结 v2：首 Tick 明确验证 256 项超限原子拒绝，再以 8×32 项
请求处理同样 256 个对象。未放宽运行时限制、缩小对象负载或声明性能收益。
模板 SDK 注释同步说明条目数与总请求计费是独立上限。命令
`npm run check:r10:batch-root-consumers`；本证据不替代 CPU 或内存资格。

2026-09-27 批量整值替换优化：多项 writeBatch 首次写入某组件的根值时，
直接暂存新 Record，省去马上被覆盖的旧组件复制。首次为字段写入仍复制
旧 Record；重复键按原操作顺序执行，统一 Schema/容量/版本检查及原子提交
未改变。冻结预期 `R10-NATIVE-BATCH-ROOT-WRITE-v1.json`，失败基线与修复
证据见 `artifacts/r10-native-batch-root-write-v1/result.json`：两组件初始
复制从 2 次降为 0，字段先写的必要复制仍为 1，32 轮重复批量写入可撤销。
132 项原生回归和 5 项 QuickJS 检查通过；1 项历史 root-motion 检查忽略，
不属于本次验收。重建 debug 后 18 进程工作量检查通过，见
`artifacts/r10-native-access-work-v4/run-rmwd8g/result.json`。本次没有重建
release，下面的 release/生命周期/耗时报告仅覆盖其记录的此前修订；
不据此升级 CPU 或完整性能资格。

本次运行时改进：单项完整组件替换直接接收已验证容量的新值，不再复制
即将被覆盖的旧组件，也不重复遍历新值收费。冻结预期见
`R10-NATIVE-ROOT-WRITE-v1.json`，证据为
`artifacts/r10-native-root-write-v1/run-djy80adx/result.json`：64 次重复替换
每次收费遍历由 2 次降为 1 次，保持首个原值的单条撤销记录；Schema、
容量、版本及事务拒绝与旧分组实现一致。129 项原生回归及 4 项相关 QuickJS
检查通过（另有历史 root-motion 测试未运行，不属于本项）。重建 debug
runtime 后，18 进程/三种观察模式/1 与 8 Tick 检查通过，见
`artifacts/r10-native-access-work-v4/run-yJWjP1/result.json`。
下述 release 与 v7 生命周期复核已更新当前二进制；CPU 性能资格
仍未完成。

2026-09-27 优化构建复核：重新构建 release native-runtime（45.90 秒），
同一工作量检查新增显式 `--release` 选择及执行前后源码/二进制哈希核对。
冻结 v4 的规模、三次重复、观察策略与断言不变。debug 18 进程通过，见
`artifacts/r10-native-access-work-v4/run-BufX5o/result.json`；release 18 进程
通过，见 `artifacts/r10-native-access-work-v4/run-uSExEK/result.json`。
两种构建的 18 对完整检查点及增量哈希逐项一致，复核记录见后者目录的
`build-parity.json`；定向严格类型与 lint 通过。这证明当前优化构建保持
工作量及状态语义，不是计时采样；CPU、环境与生命周期资格仍未更新。

2026-09-27 当前 release 生命周期复测终态：
`artifacts/r10-native-lifecycle-v7/run-qaRzMe/result.json` 为 PASS，退出码 0，
notRunTrials=0、hashesVerified=true。保留原 v7 的 512/256、三组各 100 轮、
自然空闲回收、60 秒首尾窗口及 16MiB 增长预算。三组稳态增长分别
10.90625、10.2890625、9.671875MiB，采样合计峰值最大 135.4296875MiB。
逐组文件与总报告一致，原始窗口中位数、300 次资源归零及子进程退出、
当前源码/二进制哈希另行复核通过，见同目录 `verified-summary.json`。
runner 哈希清单补入 single_write.rs 与冻结根替换预期；release SHA256
为 `37e73e243211b7112f7e0bcb5011bf9cc8088772eb807bc498b6940fdf12f56c`。
范围仅为 NativeSessionHost/世界/观察生命周期，不含 StudioCommandRegistry
所有权、Player GPU 或 30 分钟浸泡资格；P59-02 CPU/环境资格仍未完成。

2026-09-27 当前 release 耗时复测：
`artifacts/r10-native-duration-v3/run-FrnK8n/summary.json`，三组 46,905 样本，
正确性及源码/二进制哈希核对通过。原生 elapsed P95=3.8785ms，RTT
P95=4.1898ms，原生中位数跨度 1.2888%。逐秒背景 CPU 仍有超过 10% 的
窗口，环境为 INVALID_ENVIRONMENT，qualification=NOT_RUN。不得将其
视为逐 Tick CPU 时间或资格通过；本次重测基于新 release 与生命周期
完成后的环境观察，后续应定位突发未归属负载，而不是继续同条件重跑。

2026-09-27 背景 CPU 归因诊断：
`artifacts/r10-background-cpu-diagnostic-v1/verified-analysis.json` 保存 12 个
5 秒窗口及独立性能提供程序快照。未运行游戏基准，系统忙碌比例仍为
8.63%–18.61%；普通进程接口有 191–193 项 CPU/启动身份不可完整读取，
不能把这些项当作零。独立 CIM 快照能看到远程控制、网络安全服务和
系统服务占用，也包含观察器带来的 WMI 开销；窗口不同，不做相减归因，
不据此追认此前具体进程造成超限。原始采集器 topProcesses 排序不可靠，
已从完整原始进程快照按数字重新计算，分析明确保留该限制与源文件哈希。
这解释了此前短时可见进程快照不足以证明低背景负载，未发现可以合法
取消环境拒绝的依据。后续需受控参考环境及逐 Tick CPU 观测；不自动关闭
用户程序、调整安全服务或放宽冻结阈值，也不重复同条件资格重测。

同时保留被否决的读参借用试验：rquickjs CString 与原 String 转换对孤立
代理字符的处理不一致，见 `artifacts/r10-native-borrowed-read-v1/result.json`。
试验已撤回，生产绑定继续执行原字符验证，不以省分配换取验证语义变化。

| 要求 | 证据入口 | 当前结论与边界 |
| --- | --- | --- |
| 类型化组件、自定义Schema、稳定身份、字段/批量访问 | R10-NATIVE-WORLD-SDK.md；native_components 18项定向测试；R10-NATIVE-ACCESS-WORK-v3 | 已实现，类型/字段/权限/预算校验保留；读取由原生借用值直接构造独立JS值 |
| 层级、Prefab、生成销毁、安全点、启停 | R10-NATIVE-OBJECT-WORLD-v2、R10-NATIVE-PREFAB-HIERARCHY-v1、R10-NATIVE-COMPONENT-ENABLED-v1、R10-NATIVE-TYPED-QUERY-v1 | 对显式/5合同已有定向闭环；二维空间全部查询及完整渲染仍由后续项覆盖 |
| 两系统写后读、事件、状态/随机、批次及跨进程一致 | artifacts/r10-native-composed-v1/run-WoA64v/result.json | 9次会话与3个Player进程通过；包含1/8Tick、恢复和失败Tick撤销 |
| 过期视图、越权及非法批量不部分写入 | 组合夹具、native_components 与 native_execution 定向测试 | 已覆盖作用域、版本、对象生命周期、字段/结构权限和事务；不是只检查错误文本 |
| 普通入口不重复编译或整项目传输 | artifacts/r10-native-access-work-v3/run-71Zt7Z/result.json | 512对象、256活跃、12进程；计数和每次实际发送字节断言通过；观察开关及1/8Tick状态一致 |
| 默认读取无JSON文本往返 | binding.rs 的 read_field_ref → to_js_ref；禁用QuickJS JSON函数的单次/批量读写测试 | 直接绑定实现及拒绝文本转换测试通过；不能将进程协议本身的JSON算为每次SDK读取，也不虚构未采集的宿主转换计数 |
| 默认模板、源文件重建、SDK发现、普通构建和Player | artifacts/r10-native-template-v1/run-w0UNvv/result.json | 当前修订重跑通过：Doctor、类型检查、自定义组件、普通命令、输入、重开、启动场景事务和Player；默认/3与显式/5分开声明 |
| Studio与AI共享控制入口、诊断 | artifacts/r10-native-studio-control-odJXXo/result.json | 当前修订重跑通过启动/输入/暂停/单步/继续/重启/关闭、MCP与异常定位；全面权限/人工AI一致性仍由P59-04验收 |
| 生命周期、内存及关闭结果释放 | R10-NATIVE-LIFECYCLE-v7；artifacts/r10-native-lifecycle-v7/run-IQkdqR/result.json 与 verified-summary.json | 当前 Release 三组各 100 轮 PASS；增长 10.9453125/11.86328125/10.32421875MiB，均低于 16MiB；1060 个输入哈希、300 次退出记录独立复核。只覆盖宿主/世界/观察生命周期；历史 v3–v6 失败保留，不代表常驻缓存增长问题已解决 |
| 框架受限宿主及普通入口接入 | R10-NATIVE-STUDIO-HOST-v1；artifacts/r10-native-session-host-v1/run-iM4lTZ/result.json；R10-NATIVE-LIFECYCLE-v7 | CLI与Studio已接入；完整回执、恢复、异步trace、增量呈现及崩溃清理已有定向证据；新空闲政策内存通过，CPU 性能资格未完成 |
| 有界编译worker复用 | R10-NATIVE-WORKER-IDLE-v1；artifacts/r10-native-worker-idle-v1/run-eYbNHj/result.json | 快速重开复用，30 秒空闲后自然退出；活动租约不会被旧计时器回收，重新创建后完整恢复与原生查询通过。v7 首尾均按同一政策自然回收，记录中途驻留峰值；不以测试专用清池替代生产生命周期 |
| 代表负载性能与统一判定 | R10-REFERENCE-PROFILE-v1、R10-NATIVE-MEASUREMENT-v2、FRAMEWORK-PERFORMANCE-CONTRACT | 已有RTT原始样本，不等于4ms模拟CPU或整帧资格；需在收口时逐项确定适用测量和缺口，不能因正确性通过自动计入性能通过 |

路径以仓库根目录为基准；SDK文档位于docs/design，版本化测试预期位于
docs/testing。上述历史报告仅证明其记录的修订及覆盖范围；复用前应核对后续
修改是否命中相应链路。v7 生命周期已通过，但代表负载 CPU 与环境资格
尚未证明，因此不勾选 P59-02。

完整渲染为P61-04，2D/3D样板AI全旅程为P62-03，默认入口最终性能和干净环境
独立交付为P63-01。这些任务仍保留在R10范围内；不作为本项额外前置，也不
用本项已有矩形场景代替后续完整能力。

2026-09-27 修订复核：组合行为、v3访问工作量、Studio控制及默认模板已在
当前二进制上重跑。Studio控制报告现在落盘并校验运行前后列明源码/二进制
哈希；模板报告按独立运行目录保存，避免覆盖旧报告。组合与工作量报告仍
明确qualification=NOT_RUN，以上正确性结果不替代生命周期或性能门禁。

2026-09-27 无头观察报告修复：
`artifacts/r10-native-observation-report-v1/run-J1mr5p/result.json`通过。
512/256、8Tick时public与worker两条无头路径的渲染组件通知从256降为0，
渲染路径保留256；完整Tick回执、checkpoint、观察隔离和错误原子性不变。
该工作计数不能证明16MiB生命周期增长预算通过；正式v5失败仍保留。

2026-09-27 分配对照：无头报告三组交替采样见
`artifacts/r10-native-observation-report-v1/compare-allocation/summary.json`。
worker分配估算中位数下降约5.8%，短窗口内存不具备正式资格效力。
随后消除内部所有权转移路径组件容量校验的临时键数组，公开键快照语义不变；
`artifacts/r10-native-component-charge-v1/run-A8ImT7/result.json`证明
1024个初始化及4096个Tick键数组归零，预算/非法值/隔离/原子拒绝仍成立。
完整RPC和渲染桥回归通过；详细方法与边界见ROUND-10-NATIVE-EXECUTION。
组件容量校验三组分配对照见
`artifacts/r10-native-component-charge-v1/compare-allocation/summary.json`：
worker分配估算中位数再减少约8.85%，parent及耗时基本不变；仍不构成
正式生命周期或CPU性能资格。正式runner哈希清单已补入本次冻结合同。

2026-09-27 无采样器30轮诊断仍增长22.09765625MiB，见
`artifacts/r10-native-component-charge-v1/heap-no-profiler/summary.json`。
随后将独占管道完整缓冲区直接转移，保留池/切片/共享存储复制；Node与
Electron实际完整RPC测试每轮1,432,864字节的额外复制降为0，证据为
`artifacts/r10-native-pipe-transfer-v1/run-O8D7P4/result.json`及
`run-8WCT5B/result.json`。状态、恢复、异常关闭、回执校验和独立宿主构建
回归通过；不据此认定长期内存通过，正式v5 FAIL继续保留。
直接转移后的无采样器30轮诊断见
`artifacts/r10-native-pipe-transfer-v1/heap-no-profiler/summary.json`，
私有内存增长26.41796875MiB；两次最终内存相近、基线有波动，尚无改善
证据，未启动正式100轮重测。会话资源归零与堆容量变化分别记录。

2026-09-27 镜像消融诊断见
`artifacts/r10-native-observer-ablation-v1/summary.json`。生产副本30轮增长
25.28125MiB；关闭Node镜像及其深层验证的不可交付实验仍增长19.546875MiB。
两者状态轨迹及关闭断言通过，不代表验证等价或正式资格；生产行为未改。
此结果不支持直接用消融模式解决门禁。后续原生观察若实施，须另行保证
有界组件查询、验证、隔离与已提交状态可见性。详细方法及边界见执行记录。

2026-09-27 默认展示消费者已接入，不再使用上述不可交付的消融路径。
`artifacts/r10-native-presentation-consumer-v1/run-pSYHWC/result.json` 证明
冷加载/恢复完整验证后仅驻留展示组件；自定义状态由有界原生查询返回，
模式冲突、意外增量及无效存档拒绝。普通 Studio/MCP、存档及 Electron
输入证据见 ROUND-10-NATIVE-EXECUTION 的“默认展示投影与按需原生查询”。
这些定向结果不改变本项结论。

以下为此前收口缺口及历史证据；生命周期最新结论以上表及文末 v7 终态为准：

1. `R10-NATIVE-LIFECYCLE-v6.json` 的三组 100 轮均满足原 16MiB 增长预算
   及关闭断言。`artifacts/r10-native-lifecycle-v6/run-OeaKqT/result.json`
   首组 100 轮 FAIL：93.8671875→115.33984375MiB，增长 21.47265625MiB，
   源码哈希一致；后两组 NOT_RUN。v5 失败记录保留。
   冷加载优化后重测 `artifacts/r10-native-lifecycle-v6/run-ANyLJG/result.json`
   同样 FAIL：94.45703125→116.546875MiB，增长 22.08984375MiB；
   首组 100 轮执行、源码哈希一致，后两组 NOT_RUN，未证明内存改善。
   分线程及源码/打包加载对照见
   `artifacts/r10-native-presentation-heap-v1/summary.json`；打包路径的
   30 轮单点增长仍为 23.14453125MiB，不能用加载方式差异豁免上述失败。
   容量复用及完整 checkpoint 比较器修复后的正式重测
   `artifacts/r10-native-lifecycle-v6/run-caowmj/result.json` 仍 FAIL：
   94.68359375→116.5546875MiB，增长 21.87109375MiB；首组 100 轮
   完成、哈希一致，后两组 NOT_RUN，不能认定内存已有改善。
2. 新默认策略的分批/跨进程工作量：新增 `R10-NATIVE-ACCESS-WORK-v4.json`
   与 `scripts/check-r10-native-access-consumers.ts`，保留无观察、完整观察并
   增加展示观察，共 18 次进程执行，完整检查点等价、所选增量与完整增量
   的明确投影等价。已通过，证据为
   `artifacts/r10-native-access-work-v4/run-YJdOsj/result.json`；
   仅证明工作量及正确性，不替代内存或 CPU 资格。
3. 代表负载性能尚无资格结论。既有
   `artifacts/r10-native-duration-v1/run-lFlNvc/summary.json` 只记录 elapsed：
   原生 P95=4.9587ms、RTT P95=7.4616ms；原生三组中位数相对差约 15.7%。
   不能把这些值冒充 4ms 模拟 CPU 预算通过或忽略档案 10% 的噪声规则。
   后续测量必须保留 CPU/elapsed 的区别、环境与源码身份及完整原始样本。
   当前展示模式的后续诊断见
   `artifacts/r10-native-duration-v2/run-XlAwLM/summary.json`：三组共
   46,060 样本、原生 elapsed P95=3.956ms、RTT P95=4.2733ms，三组
   原生中位数跨度 0.9783%，源码哈希一致。该数据替代旧报告作为当前模式
   的耗时参考；CPU 及电源/背景负载资格仍未证明，内存失败仍未解决。

环境证据补齐：`R10-NATIVE-DURATION-v3.json` 与
`artifacts/r10-native-duration-v3/run-4DGoyK/summary.json` 完成三组、
45,819 样本，源码哈希与正确性检查通过。elapsed P95=3.9746ms、
RTT P95=4.3042ms；AC 采样通过，部分每秒窗口未归属 CPU 超过 10%，
环境 INVALID_ENVIRONMENT，不能算性能资格。采样器测试见
`artifacts/r10-performance-environment-v1/run-1mtYbp/result.json`；
支持缺计数、PID 重用、计数回退及错误后恢复检查。保留原有内存 FAIL。

生命周期资源政策新增 30 秒空闲 Worker 回收，活动租约与完整存档恢复
测试通过：`artifacts/r10-native-worker-idle-v1/run-eYbNHj/result.json`。
按 `R10-NATIVE-LIFECYCLE-v7.json` 另行验证生产自然回收后的首尾内存；
当前 `artifacts/r10-native-lifecycle-v7/run-AjsLTJ` 运行中，不计 PASS，
v6 常驻缓存 21.8711MiB 增长失败仍保留。
逐 Tick CPU 系统跟踪尝试被 Windows 权限拒绝，见
`artifacts/r10-cpu-trace-probe-v1/result.json`，未采取提权或配置修改。

v7 阶段进度：`run-AjsLTJ/trial-0.json` 首组 100 轮 PASS，
39.08984375→51.05859375MiB，增长 11.96875MiB。第二组正在运行；
完整三组及最终修订核对未完成，P59-02 保持 IN_PROGRESS。

v7 第二组 `run-AjsLTJ/trial-1.json` 100 轮 PASS，增长 10.1484375MiB；
第三组运行中，仍不据两组结果提前勾选生命周期或 P59-02。

v7 完整终态：三组均 PASS、notRunTrials=0、hashesVerified=true。
第三组 38.98046875→49.4609375MiB，增长 10.48046875MiB。
独立复核 `verified-summary.json` 重新计算各窗口中位数，核对 300 轮
子进程退出及当前源码哈希，三组离散采样的合计私有内存峰值最大为
136.69921875MiB。CPU 4ms 及相应环境资格仍缺，P59-02 保持 IN_PROGRESS。

普通写入成本改进：R10-NATIVE-SINGLE-WRITE-v1 与
`artifacts/r10-native-single-write-v1/run-anrc45lm/result.json` 证明单项写入
免分组映射并保持原事务语义；127 项原生回归与重建 debug 后 18 进程
访问一致性通过（`run-nvRpEj`）。尚无新 release 性能数据；既有 v7
内存结果属于此前记录的修订，不将新实现直接升级为 CPU 资格。

候选 release 已重建，当前耗时诊断为
`artifacts/r10-native-duration-v3/run-oMDDVr/summary.json`：46,858 样本，
原生 elapsed P95=3.8727ms、RTT P95=4.1997ms，正确性及源码哈希通过。
三组均出现未归属 CPU 窗口超限，环境 INVALID_ENVIRONMENT，CPU 资格
仍 NOT_RUN；不以较低耗时替代资格。
