# 原生 SDK 发现合同与证据

## 组件写入成本说明校正

对照当前 `native_components/single_write.rs` 和批量暂存实现，修正
`ctx.writeField` 与 `ctx.writeBatch` 的cost描述，并同步原生SDK模板注释：
空pointer整值替换不复制即将丢弃的旧组件；字段写入复制受影响组件。
批量中每个组件的首项决定是否需要旧值副本，后续写入按顺序作用于同一
候选。输入转换、容量计费、候选全值Schema校验和原记录Tick撤销仍保留；
不是O(字段大小)或零成本。最多256项与65536请求计费字节是独立上限。

`node scripts/check-r10-native-sdk-description.ts`：
`artifacts/r10-native-sdk-description-v2/run-QILYOj/result.json` PASS。
新增描述断言与既有真实人工/MCP一致性、版本/能力选择、类型化SDK及独立
bundle检查通过；定向严格TypeScript通过。无运行时语义、Schema版本或
支持面的变化，qualification仍NOT_EVALUATED，evidence仍NOT_BOUND。
此证据验证发现合同；没有把说明文本当作新的性能测量或运行时验收。

对应 P59-04，状态 IN_PROGRESS；本页记录一个已验证的发现入口，不代表整项验收。
冻结预期见 [R10-NATIVE-SDK-DESCRIPTION-v2.json](R10-NATIVE-SDK-DESCRIPTION-v2.json)。

## 实现范围

共享只读命令与 MCP 工具 `runtime.sdk.describe` 返回
`native-sdk-description/2`；`capabilities.list.runtimeSdk` 使用同一实现。
描述覆盖当前类型声明中的 NativeContext 操作、view.read 及模块辅助函数，
提供最低清单版本、可用状态、算法成本、读写可见性、限额和诊断。
查询不进入运行命令分发，不启动、停止或切换会话。

`native-project/2` 至 `/8` 按版本声明可用操作；对象操作要求 `/5`，
动态 prefab 要求 `/4`，实际 prefab 目录和写权限仍由执行加载器检查。
损坏、缺失、超限、未知版本或越界清单保留原生身份并返回无可用操作；
旧后端返回 unverified，不据此宣称原生 API 可用。

Schema、包版本和验证器静态进入构建产物。`engineVersion` 是包版本，
不是可执行文件身份。成本排除调用者 getter 代码，也不是测得时延。
实现声明保持 partial，qualification 为 NOT_EVALUATED；逐操作计数暴露
保持 NOT_IMPLEMENTED。evidence.status 为 NOT_BOUND，executionRevision
为空；checks 是测试配方，不是已执行证据或资格。内部夹具计数不覆盖全部操作。
此入口不替代四组通用能力合同，也不声明物理、导航、动画、音频、UI 或3D组合完成。

## 动画能力发现接入（2026-09-28）

冻结补充合同：[R10-ANIMATION-SDK-DISCOVERY-v1.json](R10-ANIMATION-SDK-DISCOVERY-v1.json)。
当前 `readAnimation`、`controlAnimation` 已进入共享发现入口，操作名与
模板类型声明共 44 项一致。描述包括显式时钟组件写权限、当前 Tick 的
已提交状态、延迟控制顺序、失败丢弃、每 Tick 256 命令和静态源绑定边界。
高级动画控制不因这两个方法而宣称已接入。

选择检查复用实际编译器的动画版本/路径验证；`/1` 要求项目 `/5` 以上，
`/2` 要求 `/7` 或 `/8`。未选择时返回 requires-capability-selection，
不支持的组合和损坏选择返回 invalid-configuration。能力发现不读取或
准入源内容，安装版本和执行证据仍需单独核对。

`node scripts/check-r10-native-sdk-description.ts`：
`artifacts/r10-native-sdk-description-v2/run-ELHqg8/result.json` PASS。
覆盖七种项目版本 × 两种动画选择、未选择、四类非法选择、可选 API 类型
约束、真实 MCP 的已选择 `/2` 结果与直接调用一致，以及脱离源码目录的
bundle/schema。既有人机命令一致性、旧后端和其他 SDK 选择检查继续通过。
两份入口源码的严格 TypeScript 检查通过。qualification 保持 NOT_EVALUATED，
算法成本不是实测时延；未运行真实模型制作旅程，不改变 R10 的 1/15。

## 早期修订验证

命令：`node scripts/check-r10-native-sdk-description.ts`。
结果：`artifacts/r10-native-sdk-description-v1/run-QJ1JL5/result.json`，PASS，
qualification 保持 NOT_RUN；结果包含受测源码及独立 bundle 哈希。
当前入口及检查脚本的定向 oxlint、严格 TypeScript 检查通过；R10 文档/看板
同步检查通过，15项映射、依赖及完成分子保持一致。

- 从实际 SDK TypeScript AST 提取操作名，检查30项覆盖。
- 检查六种清单版本、非法选择、真实目录联接越界及旧后端。
- 拒绝8类错误元数据，验证返回对象隔离及查询前后运行状态不变。
- 启动实际 stdio MCP，比较独立工具、capabilities.list 和人工命令结果。
- 将 bundle 和最小项目文件复制到系统临时目录，在新进程中验证正常描述
  及错误拒绝，不依赖仓库源码、文档或 node_modules 路径。

相关回归证据：
`artifacts/r10-runtime-capability-discovery-v1/run-nH6I8c/result.json` 与
`artifacts/r10-native-write-parity-v1/run-yXkfYI/result.json`。
这两次回归发生在最后补充两个数值限额前；当前完整发现检查已包含新增限额。

## 未完成要求

尚需通用能力成本/构建合同、可信安装资源与执行证据绑定、完整人工/AI写操作
覆盖及对应资格。P59-02 的 CPU 性能资格仍未完成；生命周期修订及证据
见 P59-02-ACCEPTANCE-MAP，本页检查不能替代这些门禁。
R10 仍为1/15；真实模型自主开发旅程和独立交付须由后续对应验收证明。

当前宿主执行关联验证见
`artifacts/r10-evidence-execution-v2/run-Ed8Dxs/execution.json`：
生产者只在宿主提供执行 ID 时写入 executionId，独立运行不伪造此字段；
关联成功仍保留报告的 NOT_RUN 及发现元数据的 NOT_BOUND。

## 可用性原因分流（/2）

发现合同及 Schema ID 升级为 /2，游戏 SDK 与进程协议版本不变。
低于操作 minManifest 才返回 requires-manifest-upgrade；版本已满足
但缺少 requiredCapability 时返回 requires-capability-selection；两者
满足才返回 available。未选择存档能力时，AI 应添加明确能力字段，
不能据此要求升级已满足条件的清单版本。available 仍不代表执行或
性能验收。未知/损坏选择仍返回 invalid-configuration 和空操作列表。

六种清单 /2–/7 分别验证未选与启用存档能力，并检查 30 项操作的
最低版本状态。Schema 拒绝旧 /1 描述、未知状态及缺 requiredCapability
的能力选择状态，共 11 类非法元数据。人工/MCP/汇总发现一致，独立
bundle 在仓库外新进程中也断言 /2 和能力选择状态。通过证据：
`artifacts/r10-evidence-execution-v2/run-g9ayZO/result.json` 与 execution.json；
真实生产者报告 `artifacts/capability-evidence-execution/run-ueTx8U/result.json`。
宿主现场执行 ID、报告和九个显式输入匹配；12 类执行拒绝仍通过。
修订校验回归见 `artifacts/r10-evidence-revision-v1/run-FcNE2J/result.json`，
该回归后追加了独立 bundle 的具体状态断言，并由上述最新执行验证。
定向 TypeScript 与 lint 通过；完整能力资格继续未完成。
