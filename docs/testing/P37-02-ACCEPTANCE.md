# P37-02 — GLB 子集导出与校验重导入验收

状态：通过。仅覆盖 P37-02，不代表外部三格式完整兼容、P37 阶段或 Round 06 完成。

## 验收范围与证据

| 要求            | 直接检查                                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 命名部件        | `scripts/check-p37-glb-export.ts` 检查中文部件名、数组实例及部件来源；重读层级后比较名称、网格与实例数量                                                              |
| 几何与 UV       | 同一测试逐项比较导出重读后的顶点、法线、UV0、索引与包围盒，浮点按 GLB float32 精度比较                                                                                |
| 基础材质与贴图  | 检查底色因子、嵌入图片字节、图片哈希、纹理引用以及实际解码；重复导出字节一致，缺失纹理和不支持透明明确拒绝                                                            |
| 独立格式校验    | 固定 `gltf-validator` 2.0.0-dev.3.10 检查各基本几何和带贴图 GLB，无错误/警告；坏索引负例必须报错。独立校验器不等于独立外部资产来源                                    |
| 校验重导入      | 共享导入规划检查容器、依赖、几何与材质；重开持久映射后文档和 ID 一致。事务测试覆盖检查→提案→审批→应用、覆盖层保留、冲突拒绝、原始文件移走后重开及精确撤销             |
| Studio 实际链路 | 真实 Electron 执行项目文件和外部暂存导入、预览、应用与撤销；GPU 贴图颜色/采样与失败保留旧帧有断言。系统文件选择器返回值在测试中被替代，后续 IPC/worker/事务为真实实现 |

## 完整回归

本批运行期间源码保持不变，会话40751终态退出码0：

- `npm run check:p15:quality`：`artifacts/r6-p37-external-dialog-p15.log`。
- `npm run check:p37:resource-lifecycle`：`artifacts/r6-p37-external-dialog-lifecycle.log`，包含 GLB 聚合、源码和打包工作进程、资源发布与导入事务。
- `npm run check`：`artifacts/r6-p37-external-dialog-full-check.log`。
- 补充 Electron 增量会话34721退出码0：`artifacts/r6-p37-external-dialog-electron.log`。

回归包：`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`。
SHA256：`fc69f188c4730f3369c2fabfa535c29b9184c6342829249c64e13106dd5eab83`，已重新计算核对。
干净解压安装、便携卸载及用户数据保留通过；这是阶段回归包，不是 R6 最终 Release。

已查看 `artifacts/p36-model-document-ui-MB9RAm/external-import-dialog.png`：150%缩放，控件10px、28px高、无横向溢出，Midnight Workshop 视觉评分8/10。它是开发 Agent 的检查，不是 A–F 独立观察。

## 不包含的交付

- 场景/Prefab共享更新、独立变体和 GLB 在 Runtime/Player 中的一致显示（P37-03/04）。
- 外部 GLB/glTF/OBJ 的完整兼容性矩阵、单位转换、缓存回收和 imported mesh 全部编辑能力（P37-06–10）。
- 自生成 GLB 测试不能替代各格式独立来源正例。
- 内置 Copilot 完成真实3D游戏、模型控制、独立观察及负责人最终验收。
