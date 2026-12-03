# P37-06/07 — 外部导入基础验收

验收日期：2026-09-07。范围仅为 P37-06 格式/材质导入报告和 P37-07 依赖快照、贴图收集、单位与安全预算。P37-08/09/10、P38–P40 和独立 A–F 观察仍未完成；不得据此宣布三格式完整编辑流程或 Round 06 完成。

## 已验证的实现

- 外部 GLB/glTF 2.0 与 OBJ/MTL 静态子集经共享导入服务生成 imported-mesh 文档，不把任意模型伪装成参数配方。保留语义部件/材质标识及格式、限制、显式转换报告。
- 不支持的材质默认阻断；显式 base-color-only 转换保留损失报告、来源和设置哈希，不静默丢弃透明度、必需扩展或动画。
- 源文件、bin、MTL、PNG/JPEG 依赖按授权闭包复制到项目内并记录哈希；移走外部源后重开、发布及解压游戏包仍可验证。
- OBJ 单位/轴向显式设置，设置进入版本哈希；非法几何、越界索引、路径/URI/链接逃逸、缺失依赖、损坏图像、尺寸及总量预算被拒绝。
- 隔离导入/预览已有超时和取消；原始输入不改写，事务校验与精确撤销保留。完整重导入交互和剩余编辑能力不计入本次完成范围。

## 直接证据

| 检查                    | 当前结果与证据                                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 独立最小 GLB/glTF/OBJ   | 会话 1120 exit 0；`artifacts/r6-external-minimal-current.log`；三格式各 12 三角形、包围盒校验、离线重开、Development/Release 六个解压包验证                                         |
| 第三方复杂 GLB/glTF/OBJ | 会话 36917 exit 0；`artifacts/r6-external-complex-maintained.log`；每格式 3 网格、5,394 三角形、1 个实际引用底色图，全部完成快照/重开/发布/绑定/双包/撤销                           |
| 格式和材质报告          | `artifacts/r6-import-report-current.log` exit 0；显式转换、OBJ geometry/material/source/plan、glTF source、source selection，包括缺失依赖、碰撞、链接逃逸及设置变更                 |
| 图像和安全预算          | 会话 1120 exit 0；`artifacts/r6-import-safety-current.log`；真实原生解码、MIME/哈希/损坏/尺寸、外部与内嵌图片、文档预算、有限 PNG 对齐兼容且独立图片仍严格                          |
| 人类基础导入/编辑界面   | 会话 39761 exit 0；`artifacts/r6-import-edit-ui-final-electron.log`、`artifacts/r6-import-edit-ui-final-quality.log`；只作为已覆盖入口/状态/现有 Inspector 的证据，不替代未完成交互 |
| 当前全量回归            | 会话 8373 exit 0；`artifacts/r6-external-foundation-full.log`；环境、协议、UI、格式、lint、类型、历史阶段与打包回归                                                                 |
| 干净安装回归包          | SHA-256 `81e55f08a2a3c736a3cbe57311491353bef95a7a7a5d88e04eb72e961f640e05`；解压安装、卸载、用户数据保留、排除旧 Tank 全通过；不是 R6 最终发布                                      |

复杂样本由 Trimesh 5.1.0 重导出 Khronos Lantern CC0，最小样本来自独立 primitive 输入，不使用 ForgePilot 导出器生产。固定文件哈希、生产工具及复现步骤见 [样本说明](P37-EXTERNAL-FIXTURES.md) 和 `scripts/fixtures/p37-external-lantern.ts`。未知原始上游生产器版本没有冒充已知版本。当前生产器两次导出字节一致，`artifacts/r6-external-complex-producer.log`；lint exit 0，`artifacts/r6-external-complex-lint.log`。

## 明确保留的未完成项

贴图替换、本地参数部件、导入模型独立副本及这些覆盖在重导入时的保持仍属 P37-08；视口 Gizmo、人类重导入/冲突处理与完整工具等价流程仍属 P37-09；完整编辑后多格式运行/恢复矩阵仍属 P37-10。本批复杂门禁未请求 GPU 截图，不以非平面像素检查或开发者脚本代替独立视觉/Copilot 旅程。FBX/.blend 继续延期，整个 P37 尚未退出。
