# R10 原生运行时证据的本地依赖覆盖

## 2026-09-30 冷守护执行身份补齐

当前 [sources/2](R10-NATIVE-EVIDENCE-SOURCES-v2.json) 增加 compute-guard Cargo 根；
其源码被共享清单纳入，生命周期 v10 与 CPU 方法还绑定冷启动实际选用的
Debug 守护二进制。`artifacts/r10-native-evidence-sources-v2/verified/result.json`
及 verified-summary.json 证明 910 个本地依赖文件全部覆盖、两次枚举相同，
1,104 个输入哈希一致。旧锁缺项基线、候选审阅和进行中的实测详见
[v10 当前状态](ROUND-10-NATIVE-LIFECYCLE-v10.md)。身份补齐不追认旧证据，
也不证明性能或生命周期通过。下述 v1 结果保留当时范围。

## 2026-09-29 Worker 传递依赖补全

复核 CPU 方法锁及生命周期 v8 时，原有清单仅发现 Studio release barrier
文件变更，但这不足以证明整个实际执行链未变。对 duration、idle-memory、
显式 Worker 三个入口生成静态依赖图，发现生命周期旧报告漏记 48 个实际
导入的 schema、动画解析与模型文件。证据
`artifacts/r10-native-boundary-review-v1/run-6UWAJT/dependency-review.json`；
旧报告不追认为覆盖这些文件，CPU 方法锁也不自动更新。

共享清单现从 NativeSessionHost、NativeProjectSession 和显式 Worker
入口收集本地传递导入，包括 JSON 与 JS；仍保留 Rust/path 依赖的保守目录
覆盖。仅在测量父进程冷路径按需加载 esbuild，write=false，不生成或运行
替代测量程序。统一分隔符并去重，当前共享清单 1077 项。
`inventory-check.json` 验证审阅图的所有非测试脚本本地依赖均已覆盖，
补入旧生命周期清单之外的 48 项；重复枚举稳定且无重复路径，TypeScript
和定向 lint 通过。npm 外部依赖仍以 package-lock 固定，不声称记录整个
node_modules；动态 Worker 通过显式入口补足，不将静态图称为动态执行跟踪。

首次重测 `artifacts/r10-native-lifecycle-v8/run-utsaa0` 在发现清单重复路径
后主动中止，仅停止该 runner 及其子进程；无完成报告，不计验收。
后续重测使用修正后的唯一清单，沿用 v8 规模、预算和三轮各 100 次合同。
新结果必须实际完成后独立复核，不能以哈希补齐宣布生命周期或 CPU 通过。
当前重测目录 `artifacts/r10-native-lifecycle-v8/run-UqV2Lk` 已完成，退出码 0。
同目录 result.json 与 verified-summary.json 证明三轮各 100 次通过，
1113 个实际测量输入哈希一致；稳态增长为
10.921875/9.07421875/9.859375MiB，均低于 16MiB。完整范围与原始内存
样本说明见 [生命周期 v8](ROUND-10-NATIVE-LIFECYCLE-v8.md)。不补写旧报告
哈希，不据这次生命周期结果宣布 CPU 或完整 R10 资格通过。

冻结要求：[R10-NATIVE-EVIDENCE-SOURCES-v1.json](R10-NATIVE-EVIDENCE-SOURCES-v1.json)。

`nativeRuntimeEvidenceSources` 原先列出脚本宿主、物理源码和宿主 TS，
未列出后接入的动画、导航及本地修改的 Rapier/Recast 实现。Cargo.lock
不能指纹化这些 path/patch 依赖的文件内容，因此此前运行前后哈希一致
不能证明整个本地执行依赖未变。

现在共享清单覆盖七个本地 crate 目录的全部文件，排除 `.git` 和 `target`，
包含清单、Rust、C/C++、构建脚本及其他输入；仅在证据冷路径枚举。
独立检查使用离线 Cargo metadata 的 Windows 依赖图，从脚本宿主遍历
非 dev 的传递依赖并按 package ID 去重，核对所有本地依赖文件的覆盖。
清单仍是显式维护的范围；新增本地依赖必须通过该检查，不能推断自动覆盖。

## 实测

- 失败基线：`artifacts/r10-native-evidence-sources-v1/baseline/result.json`，
  旧清单缺少 745 个文件。此数包含测试/说明等保守纳入的文件，不是
  745 个生产缺陷；初次 no-deps 探索无法解析排除在 workspace 外的
  本地依赖，最终使用完整离线依赖图。
- 修复验证：`artifacts/r10-native-evidence-sources-v1/verified/result.json`
  PASS。899 个本地依赖文件全部覆盖，共记录 996 个证据源文件；验证
  清单无重复、两次枚举一致，报告保留文件哈希。
- 当前 debug 原生运行时的普通 SDK 工作量复核：
  `artifacts/r10-native-access-work-v4/run-MIo97V/result.json` PASS。
  512 对象、256 活跃、三种观察模式、1/8 Tick 分批、三次重复，共
  18 进程；检查点/增量、模块计数、传输字节及关闭检查通过，执行前后
  使用补齐的源文件清单核对。沿用原 v4 规模和断言。
- 定向严格 TypeScript 检查通过。

不追认旧证据具有新清单的覆盖范围，也未更新 CPU 方法审阅锁或宣布
生命周期/Release 性能通过。当前环境预检
`artifacts/r10-performance-preflight-v1/run-RtBRhi/result.json` 仍为
INVALID_ENVIRONMENT：12/20 窗口超出冻结的 10% 门槛，最高 23.5973%，
聚合 11.0463%；AC 和源文件哈希检查通过。未启动同条件长测。
P59-02 仍为 IN_PROGRESS，R10 仍为 1/15。
