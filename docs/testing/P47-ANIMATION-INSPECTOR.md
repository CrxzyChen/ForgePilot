# P47 动画源 Inspector 接入

动画源文件现在在 Workbench 文件 Inspector 中显示动画检查组件。组件通过生产
preload 的 workspace.execute 调用共享命令，读取片段、检查依赖、按 60 Hz
绝对 tick 显示 CPU 位置/四元数。使用缓冲区 baseHash，未保存时禁用检查；
切换文件、修订或脏状态会重新创建检查状态，不沿用上一个文件的结果。

`node scripts/check-p47-animation-inspector.ts` PASS：真实 Electron 窗口加载
生产组件、生产 preload 和实际 StudioCommandRegistry，在隔离宿主中验证读取、
tick 30 的预期位置、依赖查询、未保存禁用、源哈希失效、错误恢复，及 280px
Inspector / 960×640 窗口 / 150% 缩放。此 fixture 使用原始数学动画的无蒙皮
副本验证组件调用链；蒙皮依赖与事务另有 MCP 测试，不混用为此窗口证据。

证据：`artifacts/p47-inspector-SZAMdJ/report.json`、`inspector.png`、
`inspector-150.png`。已查看最终截图；首次截图截到处理中状态，补上空闲和
双动画帧等待后重新检查。按钮统一复用 file-inspector-actions；未更改全局主题。
相关 lint/typecheck 通过。采用 owner fast-iteration 策略，未跑全量门禁或打包。

边界：这是实际组件与 IPC 的隔离 Electron 集成，不是完整 Workbench 进程
端到端操作。用户当前 Studio 没有重启或安装新版。没有 GPU 变形或 Player 画面，
P47-05 保持未完成，后续需要完整工作台接入检查。

## 完整工作台补验

`node scripts/check-p47-animation-workbench.ts` 通过。该入口在 artifacts 下创建
独立应用输出、项目和 userData，构建生产 main/preload/renderer，再从真实文件树
打开动画文档，经 Inspector 按钮调用生产 IPC。验证片段、tick 30 解析预期位置、
依赖查询及最小窗口/150% 缩放无横向溢出。未覆盖用户的 dist/electron，未重启
用户实例。固定数学源使用无蒙皮副本；蒙皮及事务依据独立 MCP/CPU 证据。

最终证据：`artifacts/p47-full-GMyOUj/app/artifacts/p36-model-document-ui-GDApQb/`。
报告为 animation-workbench.json，截图为 animation-workbench.png。
前一次完整窗口截图也已人工查看。相关 lint/typecheck 通过。
P47-05 基线条目可勾选；GPU/Player 不包含在这份通过声明内。
