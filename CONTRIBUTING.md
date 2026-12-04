# 参与 ForgePilot 开发

从 `main` 建分支，每个 PR 说明改动影响的制作或运行步骤、验证命令和实际结果。引擎工作的当前交付和负责人选择见[工程清单](docs/development/ENGINE-CHECKLIST.md)。修改 Studio 外壳、SDK、持久化或模块边界时，请先查看相应的[项目规则](AGENTS.md)。

## 第一次检出

Windows 开发使用 [.nvmrc](.nvmrc) 指定的 Node.js、npm 和 [rust-toolchain.toml](rust-toolchain.toml) 指定的 Rust 工具链。构建原生 Player 或 Runtime 需要 Visual Studio 的 C++ 桌面开发工作负载及 Windows SDK。

```powershell
npm ci
npm run check:collaboration
npm run build:game-runtime
npm run studio:desktop
```

首次启动 Studio 时可从内置 2D 模板建立工程，保存、关闭并重新打开，然后运行预览。运行完整的本机检查使用 `npm run check`。涉及架构边界的修改还应运行 `npm run check:engine:layers`。

## PR 验证

`npm run check:collaboration` 运行源码完整性、计划一致性、lint、TypeScript 及第三方许可检查。Windows CI 另运行模型和构建准备测试、编译 Electron 编辑器并检查原生时钟宿主。提交影响 Runtime、Player 或 SDK 的改动时，请附上相应原生及普通入口的验证结果。

公开检出可运行 `npm run check:engine:planning:source` 核对计划、断言和[历史证据索引](docs/history/plan-evidence-index.json)。索引登记原件的相对路径、大小和 SHA-256。持有匹配修订的完整归档时，可在其原相对位置恢复文件，再运行 `npm run check:engine:planning`。源码检查和原始验收各有独立报告。

使用以下命令比较两次完整 Rust 回归留下的 `r10-architecture/1` 报告。

```sh
npm run --silent check:r10:architecture:rust-regression -- --compare before.json after.json
```

比较只读取两份报告，按完整 Cargo 命令参数、用例名称和原始状态核对出现次数。JSON 输出包含输入摘要、两边的通过／失败／忽略数量，以及缺失和新增的条目。运行或用例顺序可以改变。状态变化会同时列出旧状态的减少和新状态的增加，包括修复失败以及忽略原因的改变。原有条目全部保留且后份报告标记为 PASS 时返回 0；原有条目减少或后份报告标记为 FAIL 时返回 1；参数或输入无效时返回 2。源码和二进制身份仍由原 Rust 验收流程核验。

两份报告的 PASS 标记都必须与其中记录的 Cargo 退出状态、测试过滤数、原始基线覆盖和输入文件变化相符。若后一次 Cargo 运行在首个用例前失败，比较结果会列出基线中所有缺失的用例。

部分历史说明的公开副本省略了个人账号和主机路径。复核历史文件摘要时使用对应修订的原件。修改既有夹具时请保留断言及原始字节要求。

## N18 跨区与读档回归（Windows）

在仓库根目录使用 PowerShell。准备锁定的 npm 依赖、Electron 桌面运行时、Rust 工具链，以及可导入 `psutil` 的 Python。验收需要可启动桌面窗口的 Windows 会话。

```powershell
npm run check:engine:layers
cargo build --locked --bin ai-game-player --bin game-runtime --bin studio-host-clock --bin studio-compute-guard --bin kernelctl
npm run build:electron
$run = node scripts/check-region-resident-delivery.mjs prepare
node scripts/check-region-resident-delivery.mjs author $run
node scripts/check-region-resident-ticks.mjs $run
node scripts/check-region-resident-delivery.mjs verify $run
```

`prepare` 用仓库自带的空白 3D 模板和立方体生成测试游戏。`author` 在真实 Studio 中审核并保存区域居民配置。打开本次运行的 `project` 目录即可手动体验。按 B 前往东区，到达后再按 B 招募东区居民，按 S 存档。重新启动后按 L 读档，按 B 返回西区。

`ticks-*/result.json` 记录相邻 Tick 的休眠和唤醒，以及旧活动区合同的容量拒绝。`delivery-*/result.json` 记录 Studio 和解包 Player 各七个存档检查点、进程身份、帧数及包摘要。Player 验证期间会临时移开本次生成的项目源码。旧二进制存档兼容性另用 `prepare-historical` 和原始归档复核。

## 提交范围

ForgePilot 仓库维护 Studio、编译器、Runtime、Player、Game SDK、项目模板及其验证。具体游戏应有独立的工程目录和版本库。玩法脚本、关卡、角色与美术源件、策划、项目专用制作工具和发行包都随游戏维护。建议在引擎目录旁创建游戏工程。

引擎回归测试使用可公开的最小夹具。新夹具应能说明它验证的引擎行为，并从干净检出运行。针对外部工程的手动验证应显式接收输入路径。历史验收的工程标识、断言和证据索引继续用于复核原记录。

请提交修改的源码、协议、必要夹具和测试。为新的第三方代码、字体或素材一并提供来源、适用许可证及归属。发行包、签名材料、个人账号路径、机器日志和授权待确认的示例素材请留在本机。复现问题时优先提供可公开的最小工程或合成夹具。
