# P36 拾取性能增量

日期：2026-09-07。开发 Agent 的专项诊断与回归，不是独立验收。

- 点击拾取先使用每个部件的世界包围盒排除无关网格，再运行原有双面三角形测试；最近遮挡、视锥裁剪和返回 authored part ID 的约定不变。
- 保留平面包围盒、平行射线、起点位于包围盒内和边界命中的情况，包围盒不替代真实网格命中。
- `npm run check:p36:model-picking` 通过：250 部件、100000 三角形、16 材质，80 个精确语义命中；与保守松包围盒的逐三角形参考路径一致，另有斜视角和空白区域对照。一次运行拾取 P95 0.578ms、参考路径 P95 65.848ms。不同运行/并发负载的耗时不可直接当作严格同场 A/B 比较。
- 修改前只读诊断（并发完整回归期间）测得 80 样本变换计算 P95 7.114ms、拾取 P95 22.150ms。两项都是 CPU 路径诊断，不是实际 GPU 帧率或端到端输入延迟验收。
- `npm run lint`、`npm run typecheck` 通过。
- `npm run check:p36:model-document-ui` 通过，报告 `artifacts/p36-model-document-ui-gCClUn/report.json`，日志 `artifacts/r6-p36-picking-fast-ui.log`。保持既有 UI 交互与样式，未修改主题或操作手势。
- 前一部件树/字段增量的完整回归已通过；本次性能改动的完整回归待隔离源码快照执行，不使用前次结果替代。

## 隔离回归

使用已有 `prepare:release:source` 流程生成 `artifacts/r5-release-source-u01V2i/checkout`；脚本的 r5 命名来自既有基础设施，不改变本次 R6 范围。快照提交 `adea9a8a3aa2d286e8de98db542794f92e4ce99e`，源码内容 SHA256 `11b97781976cd141820a95fc4a048421c8a17511e662f08d4fd62e4b2cba17e3`，1422 个文件，未修改原工作区分支或索引。

`npm ci` 完成。第一次完整检查在协议检查阶段因尚未构建 `target/debug` 而返回 `CODEX_TOOLCHAIN_MISSING`；保留 `full-check-initial-missing-toolchain.log`。随后在快照中执行 `build:kernel`、`build:electron`，再执行完整 `npm run check`，已退出 0；日志分别为上级目录的 `native-build.log`、`electron-build.log` 和 `full-check.log`。发布包 SHA256：`2127330b9e1b75499c8377866f50ea57f5189fd1b2f7486ee632c6b1ae650617`；解压安装、便携卸载与用户数据保留通过。快照保持不变，主工作区后续移动/关闭提示/引用管理改动不自动归入这份证据。这不是独立观察或 R6 最终交付。

尚需真实大模型视口帧间隔/输入反馈、框选与多选、语义上下文及模型资源闭环。P36/R6 未关闭。
