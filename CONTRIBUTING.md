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

`npm run check:collaboration` 运行源码完整性、动画根运动生成文件一致性、计划一致性、lint、TypeScript 及第三方许可检查。修改动画采样或共享矩阵代码后，用 `node scripts/build-animation-root-host.mjs` 重新生成宿主文件，并将有差异的生成文件随源码提交。Windows CI 另运行模型和构建准备测试、编译 Electron 编辑器并检查原生时钟宿主。提交影响 Runtime、Player 或 SDK 的改动时，请附上相应原生及普通入口的验证结果。

公开检出可运行 `npm run check:engine:planning:source` 核对计划、断言和[历史证据索引](docs/history/plan-evidence-index.json)。索引登记原件的相对路径、大小和 SHA-256。持有匹配修订的完整归档时，可在其原相对位置恢复文件，再运行 `npm run check:engine:planning`。源码检查和原始验收各有独立报告。

使用以下命令比较两次完整 Rust 回归留下的 `r10-architecture/1` 报告。

```sh
npm run --silent check:r10:architecture:rust-regression -- --compare before.json after.json
```

比较只读取两份报告，按完整 Cargo 命令参数、用例名称和原始状态核对出现次数。JSON 输出包含输入摘要、两边的通过／失败／忽略数量，以及缺失和新增的条目。运行或用例顺序可以改变。状态变化会同时列出旧状态的减少和新状态的增加，包括修复失败以及忽略原因的改变。原有条目全部保留且后份报告标记为 PASS 时返回 0；原有条目减少或后份报告标记为 FAIL 时返回 1；参数或输入无效时返回 2。源码和二进制身份仍由原 Rust 验收流程核验。

两份报告的 PASS 标记都必须与其中记录的 Cargo 退出状态、测试过滤数、原始基线覆盖和输入文件变化相符。若后一次 Cargo 运行在首个用例前失败，比较结果会列出基线中所有缺失的用例。

部分历史说明的公开副本省略了个人账号和主机路径。复核历史文件摘要时使用对应修订的原件。修改既有夹具时请保留断言及原始字节要求。

## 日常回归与归档回放

| 何时运行 | 入口与输入 |
| --- | --- |
| 每个 PR | `check:collaboration` 和 Windows 工作流列出的 Node 测试、Electron 构建及原生时钟检查。源码计划检查使用 Git 中的证据索引。 |
| 本机完整回归或修改 Runtime、Player、SDK | `npm run check` 构建当前二进制，用当前模板检查安装的 SDK，再运行 Rust 库与 Player 测试。涉及边界时加跑 `check:engine:layers` 与 `check:r10:architecture:guard`。 |
| 修改制作、保存、调试或素材库 | Windows 先运行 `npm run build:kernel`，再运行 `npm run check:engine:authoring`。该入口用当前模板生成 N12 的三个工程，检查 N14 源交接和场景保存、N15 暂停与存档演进、N16 调试写入、N17 交接和音频 schema，并用独立素材库验证导入、撤销及旧格式读取。输出放在本次验收的新目录。 |
| 修改跨区或普通双端交付 | 运行下节的 N18 制作、Tick、Studio 与独立 Player 存档恢复流程。 |
| 显式在线制作试验 | `npm run check:p10:live -- "<测试工程副本>"` 和 `npm run check:p11:live-authoring -- "<测试工程副本>"` 使用真实服务，可写入指定工程。复现原 Tank Arena 玩法须使用匹配的归档副本。 |

下列入口用于重验指定修订，所需的冻结输入保存在归档中。

- **R10、P/R、N01 至 N11**。R10 compiler、contracts、composition、workflow 等迁移回放需要迁移前源码、SDK 所有权清单、测试映射或旧 Rust 报告。P70 调度、N08 性能采样和 N11 历次验收还校验原始采样、路径或哈希。N09 的未执行资格继续以计划为准。
- **N12、N13 与设备专项**。中立工程的生成和编译准入可单跑。复核旧 GPU、网络、设备以及依赖历史水面与模型快照的显式 GPU 用例，另需该次冻结样本和对应设备。
- **N14 至 N18 的历史交付**。重放特定版本的角色、字体、UI、升级存档和桌面交付，需要对应工程、原始存档和绑定的 Player。N17 默认模式还比较旧验证器与前代 SDK 注册表。N18 的 `prepare-historical` 保留二进制存档兼容路径。历史复核使用匹配的源码修订和原件。
- **规划证据**。`check:engine:planning` 是恢复原始证据后的严格核对。日常使用 `check:engine:planning:source`。归档脚本、路径及索引保留原有身份，历史数据无需放入引擎工作区。

素材库的输入位于 `fixtures/engine/shared-assets/`。GLB 由一个三角形及其法线和 UV 组成。固定的 v1 素材库包含一个像素，按原版目录格式保存清单和内容哈希。这样可以用当前读取器验证旧格式，同时检查当前写入器生成的 v2 素材。

## N18 跨区与读档回归（Windows）

在仓库根目录使用 PowerShell。准备锁定的 npm 依赖、Electron 桌面运行时、Rust 工具链，以及可导入 `psutil` 的 Python。验收需要可启动桌面窗口的 Windows 会话。

```powershell
npm run check:engine:layers
npm run build:kernel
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
