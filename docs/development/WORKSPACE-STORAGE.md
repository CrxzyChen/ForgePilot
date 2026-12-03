# 工作区文件放在哪里

在 Studio 工作台左侧打开 **设置 → Studio 设置 → 清理空间**，确认后即可清理构建与测试的临时文件。Studio 会提示正在占用临时文件的受管任务。手动启动的外部构建和测试应先结束。

在仓库根目录运行 `npm run storage:clean` 可整删 `.local/disposable/`。请先结束正在使用工作区的构建、预览和测试。下次命令会自动建回需要的子目录，首次编译会重建缓存。

| 用途 | 位置 | 内容 |
| --- | --- | --- |
| 可整删的中间文件 | `.local/disposable/` | Cargo 编译中间件、TypeScript 和 Vite 缓存、临时游戏项目、Android 打包暂存、包验证解压目录、逐帧采集的工作副本 |
| 开发工具 | `.local/toolchains/` | 本机 Android SDK、NDK、已接受的许可及移动端 Rust 工具 |
| 设备数据 | `.local/devices/` | 模拟器配置、用户数据、虚拟磁盘和设备内存档 |
| 项目和玩家数据 | `work/projects/`、各项目自己的存档目录 | 创作源文件和游戏状态 |
| 验收证据 | `artifacts/evidence/` | 报告、回执、采样、截图和复现输入。历史分类清单见 `storage-index.json` |
| 发行交付 | `artifacts/releases/studio/<sha256>/` | 按内容存放的 Studio ZIP 和校验文件。游戏导出仍在创作者选择的位置或项目的 `out/` |

工作区正在使用的 Studio 与原生程序位于 `dist/` 和 `target/`。项目内的 `.aigame/local/package-verifications/` 保存包验证回执、截图、验证产生的存档和按 SHA-256 保留的 ZIP。两次验证同一个包只存一份 ZIP。

## 写构建或测试脚本

普通 npm 构建与测试入口设置工作区的 `TEMP`、`TMP` 和 `TMPDIR`。手工启动支持的工具可以用 `npm run workspace -- python …` 或 `npm run workspace -- cargo …`。脚本显式指定的输出路径优先，因此新增脚本应按用途选位置。

- 需要工作副本时，用 `studio/workspace/workspace-storage.mjs` 的 `createScratch(group)` 给每次运行分配私有目录，并在 `finally` 中调用 `removeScratch`。测试夹具可直接用 `scripts/test-support/run-storage.mjs` 的 `temporaryFixture`。
- 需要以后引用的独立记录时，用 `evidenceRun` 或已有的引擎验收入口。基线按内容共享输入，各次报告仍有自己的编号路径。
- 新的逐帧采集保留原文件名、顺序、字节和 SHA-256。还原时运行 `node scripts/restore-frame-archive.mjs <sdk-frames.jsonl.gz> <新目录>`，再用 `AIGAME_FRAME_DIRECTORY` 指向该目录回放。

## 查看旧记录

本机 `artifacts/evidence/legacy/` 按恢复资料、设备测试、构建、测试、截图等用途提供分类入口。`artifacts/evidence/local-history/` 提供旧 `.tmp/` 的入口。路径敏感的验收仍可使用其记录的原路径；目录联接或文件硬链接让两个入口共享同一份数据。请勿将 `.tmp/`、`artifacts/` 或整个 `.local/` 当作清理目标。

上一次清理已经归档的原始快照、画面、项目资产和 Player 暂存资产，可按 `artifacts/engine-functional/` 下对应的 `*-recovery-20261129/` 说明恢复。整理现有工作区或重建分类索引可运行 `npm run storage:organize`，它会核对已归档 Studio ZIP 的发布校验值。
