# P38-05 — 实际 MCP 写入对照增量

## 最新结果（2026-09-08）

后续固定源码完整回归 4467 exit 0，已验收 P38-05，本地计数更新为 25/40。最终结果以 [P38-05 验收记录](P38-05-ACCEPTANCE.md) 为准；以下保留首次失败及中间进度，不代表当前待验收状态。

统一专项 `check:p38:equivalence` 已通过，完整记录见 `artifacts/r6-p38-equivalence-full.log` 与 `artifacts/r6-p38-equivalence-specialist-evidence.md`。包括实际源码/打包 MCP 写入对照、三格式六类命令与批准后的精确撤销，以及实际 Electron 作者、资源视口和外部导入旅程；这些不冒充独立观察或内置 Copilot 创作。

随后完整 `npm run check`（3716）exit 1，失败位于 Windows 打包后的隔离 Studio 启动检查。此前各检查通过，但不能将整体记为通过。原脚本仅显示 stderr，丢失了退出检查的 stdout，因此首次原因未确定，日志保留在 `artifacts/r6-p38-equivalence-regression.log`。

同一已构建程序隔离复测（6932）exit 0：`artifacts/p38-package-diagnostic-SVaUpH/result.json`，Codex 0.153.4 ready、语义编辑、沙箱运行及独立 Player 均通过。这不替代全量回归。已补齐打包失败时 stdout/stderr 诊断，需再跑完整检查；P38-05 仍未验收，保持 24/40。

2026-09-08，P38-05 尚未验收，本地进度保持 24/40。

新增 `scripts/check-p38-model-write-parity.ts`，门禁 `npm run check:p38:write-parity`。在隔离空白 3D 项目中，对 model.create、model.edit、model.duplicate：

1. 通过人类界面所用共享 Registry 执行语义命令，记录结果并精确撤销。
2. 通过真实 stdio MCP 提案，确认未写源文件；经 change.read 读取完整差异，与共享命令结果逐字节比较。
3. 验证未审批时 MCP apply 拒绝且文件不变；由测试宿主审批后，真实 MCP apply，比较实际落盘字节。
4. 验证复制不更改原件；未实现的 model.sculpt 返回 ENGINE_MCP_TOOL_NOT_FOUND，不能静默成功。

源码版通过：`artifacts/r6-p38-write-parity-source-v2.log`，项目 `<user-home>/AppData/Local/Temp/p38-model-write-parity-IH1WmG/projects/parity`。

打包 MCP 通过：`artifacts/r6-p38-write-parity-bundled.log`，项目 `<user-home>/AppData/Local/Temp/p38-model-write-parity-heeqIN/projects/parity`。两次均 providerCalls=0。随后 lint/typecheck（18306）exit 0。

初次夹具误从提案摘要读取 afterText，失败日志保留为 `artifacts/r6-p38-write-parity-source.log`；改为正式 change.read 后通过，没有扩大摘要返回内容或修改生产实现。

此外当前源码与打包能力发现复验均通过：`artifacts/r6-p38-discovery-current-source.log`、`artifacts/r6-p38-discovery-current-bundled.log`，含预览结果一致、缺失参数、内部句柄和未知建模命令拒绝。

边界：新测试是共享人类命令入口与实际 MCP 写入的对照，不是用户点击界面的测试，更不是内置 Copilot 创作。仍须核对实际 Electron 人类操作覆盖与三格式导入/资源命令对照，以及新增门禁的完整回归；不能只凭三个配方命令宣布全部建模能力同等。

## 三格式资源路径覆盖缺口

继续检查发现，已有 `check-p37-shared-import-reimport.ts --mcp` 仅将 model.import.* 变更经过 MCP，model.resource.publish/bind 仍直接走共享服务。现已把两类资源命令纳入真实 MCP 提案、审批拒绝、宿主批准后应用，并新增最终断言要求导入、编辑、复制、重导入、发布和绑定六类命令均实际经过 MCP。原有共享/独立实例、Prefab、碰撞、行为和精确撤销断言保留。

修改后 lint/typecheck（20586）exit 0。GLB 先行检查进程 96274 正在执行，日志 `artifacts/r6-p38-import-resource-parity-glb.log`，已观察到 MCP 资源发布通过，尚无终态。最终命令覆盖断言在该进程启动后添加，因此此先行结果不能冒充最新测试文件已验证；需要最新文件三格式完整复跑。未改变产品实现，未开始新全量回归。

统一门禁现为 `npm run check:p38:equivalence`：构建当前 Electron/MCP，执行配方实际写入对照、源码/打包能力发现、三格式真实导入/资源/撤销 MCP 流程，以及实际 Electron 作者、资源视口和三格式外部导入旅程。此命令已加入 package.json，格式检查通过；尚未运行整个组合门禁。既有 P36/P37 记录只作覆盖参考，不替代当前版本的组合结果。

GLB 先行进程 96274 已 exit 0：实际记录包含六类 MCP 变更，重导入和发布通过批准后的反向提案精确恢复。项目 `<user-home>/AppData/Local/Temp/forgepilot-shared-reimport-glb-Oruurf/projects/game`；共享两实例、独立副本、Prefab、手工碰撞和五 Tick 行为断言通过。本次 nativeGpu=false、无游戏包，不冒充 GPU/发布包验证。下一步在固定源码上执行统一验收，再执行 `npm run check`；保持本地 24/40 直到通过。
