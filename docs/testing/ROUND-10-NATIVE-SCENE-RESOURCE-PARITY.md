# 原生场景与资源创作事务

P59-04 源码增量，未注册安装配方，不替代完整 P17/P19 引用。
冻结预期为 [scene-resource-parity/1](R10-NATIVE-SCENE-RESOURCE-PARITY-v1.json)，
执行 `node scripts/check-r10-native-scene-resource-parity.ts`。

当前证据：`artifacts/r10-native-scene-resource-parity-v1/run-LWB2yY/result.json`，
独立复核脚本在 `artifacts/r10-native-scene-resource-review/verify.py`，
结果为该运行目录的 `verified-summary.json`。1,867 个源/合同/二进制输入
前后与复核时一致；定向 TypeScript、lint 与格式检查通过。

覆盖六个事务、十四项操作：

- 新建嵌套场景、切换启动场景。项目入口、原生清单、项目设置及两个 Windows
  构建入口一致；当前启动场景不能删除。
- 切回原场景、重命名、复制及删除场景；复制的场景 ID 不同，撤销精确恢复。
- 自定义 Health Schema 与 inspectorEditor 发现，默认 maximum=100、current=75；
  对象和组件使用稳定语义 ID，非法字段原子拒绝。
- 资源导入设置产生 source-changed，重新导入产生 ready、真实字节数和 SHA256；
  原资产 ID 与 provenance 保留。
- 写入缺失资源引用并通过人工/MCP 发现；修复到已有 PNG 后，依赖包含引用
  场景，缺失记录消失。

每组先执行人工共享命令，撤销至相同工作区指纹，再通过真实 MCP 提案和
显式 `change.read` 读取全部差异。未批准应用拒绝；审批内容哈希独立重算，
实际应用后的文件与人工版本逐字节一致。提案在第一次 MCP 退出后重新读取；
第三个不同 PID 重读最终场景、组件和依赖。三个进程均已退出。
四项失败通过人工命令和 MCP 提案双路径验证，源文件指纹保持不变：启动场景
删除、未知组件字段、不存在的资源替换目标、未注册资源重新导入。

独立复核检查六组完整审批/应用回执、文件前后哈希链和最终磁盘内容，另检查
PNG 所有 chunk CRC、1×1尺寸及 IDAT 解压。资源重新导入在本场景中仅验证
创作清单更新，不据此声称图片解码、GPU 上传或原生资源目录交付通过。

## 保留的失败与范围

`run-LMBySd` 完成事务后因测试调用不存在的 `manager.close` 而失败；修正为
真实 `closeProject`。`run-EGPqdZ` 在最终读取时把 MCP 的 source/hash 包装当作
Scene 文档比较；修正为逐字节 source 与 hash 检查。`run-N77vCK` 的运行器断言
通过，但独立复核发现 PNG IDAT CRC 无效，保存 `verification-failure.json`，
该运行不计通过。更换有效固定 PNG 后，全部六组事务重新执行得到当前证据。

`check:p17:authoring` 与 `check:p19:capabilities` 仍 unresolved；四类能力保持
partial/INCOMPLETE。还需完整 Prefab 重复类型/语义身份兼容、物理与灯光支持
合同、实际编辑器行为、共享授权流程及完整安装配方覆盖。本报告不建立自定义
组件执行、GPU 导入、真实 AI 旅程或性能资格，qualification 仍 NOT_RUN。
