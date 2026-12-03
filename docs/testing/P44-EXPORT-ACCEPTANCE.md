# P44-05 导出、保真与诊断核对

2026-09-11，工程验收完成。R7 15/25，P44 全部五项已归档；下列真实
查询/发布/回滚、预算诊断、三端及包验证共同构成本项证据，不仅是基础 GLB 检查。

## 已核实缺口与进展

- 已加入版本化 `exportCompatibility`，按稳定材质 ID 报告基础光照、Toon、
  描边及透明排序的外部查看器限制。导出、资源查询和发布数据已接线，公开
  MCP 与资源持久化纵向回归通过；不能把“GLB 可解析”当作相同外观。
- 配方资源 settings 的 materialSubset 已改为 `forgepilot-static-materials-v1`，
  替换过时的 `opaque-base-color` / `opaque-base-color-uv0-texture`。
  旧材质槽测试项目的重新发布及实际持久化已验证；不代表任意旧版本迁移。
- 配方资源 provenance 默认 license 为 unspecified。真实道具的许可补全不能
  仅依赖测试通过，也不能任意给第三方资产赋予许可证；需要追溯项目原始来源。

## 本次局部检查

`node scripts/check-p44-export-compatibility.ts` 通过：实际导出三个材质的盒子，
核对稳定 ID、降级代码、GLB 中标准 PBR/透明度及 Toon/描边 extras、重复导出
一致性和源对象不变。另检查纹理通道枚举与零宽描边不发出描边丢失警告。
这不是实际图片导出、资源发布或独立外部查看器验证。`npm run typecheck` 通过。

`node scripts/check-p44-export-resource.ts --bundled` 通过，证据
`artifacts/p44-export-resource-jzDjv3/result.json`：

- 复制既有局部方向/描边测试项目，不修改用户项目，不调用付费接口。
- 配方资源及其导出 GLB 的重新导入资源，均通过源码和打包 MCP 的查询、
  `change.propose` 与 `change.read`。报告出现在提案的设置文件 diff；提案不
  应用项目文件（仍按正常流程保存提案审计记录）。
- 经配置化 ChangeSet 审批/应用后，设置中的报告与当前源查询一致；精确
  回滚恢复 manifest/artifact 哈希，再次发布后资源 ready。
- 故意破坏模型源后返回 invalid、非空诊断和 null 报告；故意破坏 GLB 后
  返回 invalid、非空诊断，但仍保留有效当前源的报告。恢复文件后 ready。
  MCP 描述明确报告针对当前 authoring source，不保证过期/损坏产物可用。

此次 `npm run check` 的静态、格式、lint、类型、P14 和 Electron 构建通过，
仍在沙箱 P15 GPU 启动（-1073741515）失败。构建结束后单独在原生环境运行
`node scripts/check-p15-shell.ts` 通过。完整检查不标绿。新增脚本最后一次
类型/lint 复核通过。下列补充覆盖预算与运行包；许可追溯和完整可编辑项目交付
仍需与 P45/P46 实际道具核对，不能用工程夹具替代。

## 预算、取消与异常恢复（2026-09-11 补充）

- `check-p35-model-geometry.ts`：5 类几何、7 类非法情况、取消、10 万三角形
  上限、跨进程确定性通过。当前机器 250 个球体/10 万三角形/16 材质，20 次
  CPU 构建样本 P95 为 118ms。环境：i7-12700H、20 逻辑 CPU、约 31.6 GiB
  内存、Windows x64、Node 24.11.1。不是复杂控制网格、GPU 帧率或任何项目的
  性能承诺，既有门限为 5000ms。
- `check-p35-model-jobs.ts`：损坏缓存重建、源改变拒绝、保留前一产物、取消/
  恢复、孤立进程与远端所有者恢复、等待容量和其他任务不受影响通过。
- `check-p42-transient-preview.ts` / `check-p42-preview-lifecycle.ts`：合并调度、
  单任务运行、迟到结果隔离、发送失败、超时、崩溃及取消恢复通过。
- `check-p36-model-history-recovery.ts`：128 MiB 历史边界、精确撤销/重做、
  取消及关闭释放容量通过。此为历史缓存预算，不是进程总内存。
- `check-p37-resource-loader.ts`：串行加载、去重、哈希失效、刷新、迟到响应、
  数量/载荷/GPU 估算上限、重试和 bitmap 释放通过。
- `check-p37-viewport-resource-budget.ts`：修复过时夹具（缺少 materials，旧
  顶点布局），以当前 44/60 字节布局和整数元数据长度覆盖合计 384 MiB 边界、
  超限、采样绑定去重、不可用图片及恢复。仅估算检查，不分配数百 MiB 显存。
- `check-p37-model-image.ts`：真实原生解码、MIME/哈希/透明度、损坏图片、
  4097 像素超限、缺失检查器、同步/异步一致性及取消通过。输入上限 128 MiB、
  单图最大 4096×4096；GLB 逻辑图片累计解码上限 256 MiB。
- `check-p43-texture-channels.ts --bundled`：五通道同时使用、采样参数往返、
  逐通道缺图/篡改拒绝、源不变、打包 Worker 通过；证据
  `artifacts/p43-texture-channels-wb3ghI`，此项不执行 GPU 绘制。

以上与 P42 原生异步反馈、P43/P44 三消费端截图证据互补，不将元数据单元测试
冒充整机内存测量。导入预览子进程默认 30 秒超时、最多 2 个并行进程，V8 old
space 参数 512 MiB；这些是不同层级约束，不是相加得到的总内存硬限制。

## 运行包保真与导出说明

`check-p44-direction-package.ts` 新增运行包 `MODEL-EXPORT-COMPATIBILITY.json`
断言：仅收录实际可达且 ready 的模型，绑定稳定资源 ID、当前源与 GLB 哈希、
完整报告，并纳入构建清单哈希。报告不包含凭据、绝对源路径或编辑控制文件。

新证据 `artifacts/p44-direction-package-YP9O4d/result.json`：发布后重开 ready、
GLB 局部方向保留、报告与资源查询一致、原生 package verify/smoke、第二次构建
core hash 一致通过。ZIP SHA-256：
`40d16f786da1bad34b3e1490ff7db7d17945c024034e2cfc172d67649c1a8c06`。
这是同机工程夹具，不是独立环境或 Copilot 道具验收。

可编辑源及工作区预览设置属于 Studio 项目交付；运行包有意排除这些控制文件，
保留自包含 GLB 的几何、纹理和材质 extras。运行包不能替代可编辑项目备份。

真实道具跟进：内置 Copilot 已应用报告元数据重发与来源记录，模型/UV/图片/
材质/GLB 字节未改，来源记录哈希经监督助手只读确认。实际打包在清理旧输出
目录遇到两次 ENOTEMPTY，不能以之前的夹具通过掩盖。

`game-build-output.ts` 为派生包清理增加 out/ 内具体包目录校验、链接/非目录
拒绝、Node 5 次 100ms 递增重试配置和 BUILD_OUTPUT_BUSY 诊断。不结束任何
用户进程、不修改源文件，也不保证持久占用能够自动解除。清理失败可能留下
部分旧输出，因此不能用旧构建报告宣称新包有效。
`check-game-build-output.ts` 通过（`artifacts/build-output-uJPGS9`）：真实临时
目录清理和恢复、越界/父目录/链接拒绝、注入四类占用错误及未知错误透传。
这是故障注入/重试配置测试，实际 Windows 占用恢复仍以 Copilot 重试结果为准。
类型检查及全仓静态/P14/构建通过；全仓检查仍在沙箱 P15 GPU 启动失败。

实际重试 `01a08fc1-9ffd-7720-ab34-a8b24cfedf11` completed，但报告持续 EPERM，
五次重试后 BUILD_OUTPUT_BUSY，仍无新包。没有运行中的灯笼 Player 被检查到，
具体占用/ACL 来源未确定，不声称已定位为杀毒软件。

后续 `selectGameBuildOutput` 在已验证路径的旧输出持续 busy 时创建同 profile
下的新 `build-*` 目录，不修改权限或强杀进程。构建报告发出
BUILD_OUTPUT_RELOCATED，outputDirectory/zipPath 指向新包；旧输出可能已在先前
失败清理时部分移除，不能再当有效包。普通成功路径保持原布局。独立目录会
保留，占用磁盘需由后续清理策略或用户管理，不承诺自动回收。
`check-game-build-output.ts` 新证据 `artifacts/build-output-RW9I8S` 验证注入
EPERM 后独立目录可用、旧夹具文件不变、路径检查不被回退绕过。真实 Copilot
的独立目录 build/verify 尚待完成；不把故障注入测试当成实际恢复证据。

实际恢复 build 已完成：原 Copilot turn `01a08fc5-24b2-7541-816f-70d741369b73`
正常结束，新包位于 `out/windows-release/build-8WbJnI/`，ZIP SHA-256：
`58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e`。
监督助手只读确认 ZIP、9 个 payload 文件哈希、原 PNG 内嵌哈希及报告与来源记录
一致。该轮发现验证器只认固定输出路径，拒绝 PACKAGE_PATH_UNSAFE，因此不是
运行截图已验收。

验证器现只增加本 profile 下单层 `build-[A-Za-z0-9]{6}` 输出；不允许任意目录、
嵌套、跨 profile 或错误包名，原防链接、ZIP 条目、项目版本/哈希、可信 Player
和截图凭据检查不变。`check-p31-package-verification.ts --relocated` 原生通过，
证据 `artifacts/p31-package-verification-bttngV`，包含既有篡改测试、4 个额外
目录拒绝场景、真实解压/Player/截图以及打包 MCP。
原会话 `--delivery-verify-relocated` 已 completed，turn
`01a08fc8-bb1a-75b3-9164-3e2d4da14ee5`。只验证上述现存包，未重建或重生成。
实际道具的 10 个文件、启动、5 帧原生画面通过，并由 Copilot 直接查看截图。
凭据 `package-verification:95a5eaa21c9eb6aeb3fd629b6d6d6f6e9eaabf9fbd891126e0037f2dbba270e5`，
截图 SHA-256 `4f0cdd44f7d69edbab106b6927fd8acbc4be27a39bb1759e87582ef216ffd1dd`。
`check-r7-delivery-evidence.ts` 只读复核当前源/依赖/ZIP/payload/报告与已完成线程、
防篡改截图凭据，证据 `artifacts/r7-delivery-evidence-Tn3SDF/result.json`。
灯面均匀发光、外壳圆润且有贴图；把手偏暗和金色颗粒感仍保留为外观限制。
这不是独立机器、完整玩法或用户最终验收。此前失败段落为执行历史，不是当前状态。

## 本项交付要求

1. 机器可读、版本化、以稳定材质 ID 定位的外部导出兼容/降级结果，明确标准
   GLB 与 ForgePilot 保真路径的区别；通过实际公开查询/发布流程供人和 AI 获取。
2. 项目源、材质依赖、图片、专用元数据在资源发布、重新构建和游戏包中保留，
   普通外部查看器的降级不得变成游戏包静默降级。
3. 汇总并补足几何/图片/显存资源预算、取消与错误恢复的可执行证据；缺失、
   损坏、过期资源返回明确诊断，不让界面无响应。
4. 回归现有 GLB/资源/源码及打包 MCP 纵向场景；性能报告说明机器与资产规模，
   不用一个小模型的耗时代表任意项目性能。

可复用：P43 依赖闭包与多通道检查、P42 异步取消/预算、P44 方向参数打包和
阴影/补光解压包证据。独立机器和最终发布仍归 P46，不提前声明通过。
