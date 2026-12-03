# P37-08 — 导入模型贴图编辑进展

状态：开发中，P37-08 未验收，R6 仍为 17/40。此记录不替代 Inspector、真实画面、三格式编辑后游戏包或独立 Copilot 旅程。

## 当前共享能力

`model.import.preview_edit` / ChangeSet 的 `model.import.edit` 支持：

```json
{
  "importId": "import:example",
  "expectedDescriptorHash": "从 model.import.query 取得当前哈希",
  "operations": [
    {
      "kind": "material.texture",
      "id": "material:paint",
      "value": {
        "resourceId": "asset:paint",
        "sha256": "资源清单中的精确内容哈希"
      }
    }
  ]
}
```

`value: null` 移除贴图。赋值要求目标网格具有完整有限 UV0；保留已有采样设置。该示例中的说明文字不是合法哈希，实际调用必须使用查询结果。

- 原模型不变；项目内保存图片快照，覆盖层绑定资源身份及内容哈希，不绑定易变的原文件路径。
- 图片必须是 ready 的项目 PNG/JPEG，执行真实原生解码、MIME/哈希/尺寸校验；原始依赖和覆盖贴图共用 256 项、128 MiB 编码字节、256 MiB 解码预算。
- 预览不写文件；新快照、覆盖层和描述文件由同一个受校验/审批/审计的 ChangeSet 原子应用。输入文件或清单变化时拒绝应用。
- 重开、预览、发布、重导入读取受哈希保护的快照；撤销逐字节恢复。发布 guard 和查询回执包含快照依赖。
- 快照保留原资源路径、清单哈希、许可及生成来源身份/限制；发布标明原模型许可范围，不把它套用于后加贴图。未知许可保持 null，不冒充免费或已授权。
- MCP 描述已列出贴图、复制/删除/组合的实际语义操作；不声称支持任意拓扑编辑。

## 已执行证据

- 35983 exit 0：纯覆盖层、快照、共享导入事务、typecheck、lint，`artifacts/r6-import-texture-final.log` 等。
- 84326 exit 0：Electron 构建、打包后的 MCP 发现和真实预览调用、打包预览 Worker、共享事务、typecheck、lint。见 `artifacts/r6-import-texture-bundled-transaction.log`、`r6-import-texture-bundled-types.log`、`r6-import-texture-bundled-lint.log`。
- 事务场景实际包含：赋值前预览不写；源资源变更导致 CHANGESET_BASE_CHANGED；恢复输入后应用；图片原路径移走后重开；预览/GLB 导出哈希与新图片一致；发布许可/来源并撤销；源模型修订后重导入保留贴图覆盖并撤销；移除贴图、无贴图预览/导出及撤销。
- 早期失败包括测试使用英文消息匹配中文稳定错误码，以及 PNG 夹具默认高度为 1 的误判；已按具体错误码和显式 2×2 夹具修正，没有放宽产品校验。

## 下一步

已接通 Inspector 的 ready 图片选择、移除、预览、确认、取消和撤销；32982 exit 0，真实 Electron 画面检查通过，见 `artifacts/r6-import-texture-ui-electron.log` 和 `artifacts/p36-model-document-ui-rXdSdo/import-material-texture.png`。测试断言蓝色图片实际显示、10px 控件字号、无水平溢出，以及取消不写文件和精确撤销。该图是测试夹具，不是最终游戏美术。

同字节不同资源身份、同资源多修订的独立快照检查已通过，见 `artifacts/r6-import-texture-revisions.log`。真实共享事务也已验证：新资源身份共用已有快照，随后该身份切换至新图片，逐次撤销恢复两级状态；原图片快照和模型几何不受影响。78046 exit 0，见 `artifacts/r6-import-texture-alias-transaction.log`，配套 typecheck、lint 均通过。这不是任意资源冲突矩阵的完整验收。

三格式编辑后打包门禁 91026 已 exit 0，见 `artifacts/r6-import-texture-external-packages.log`。OBJ、GLB、glTF 各完成贴图替换、原项目图片再修订但已拥有快照不变、发布、Development/Release 原生包及解压 ZIP 验证、陈旧构建拒绝、逐级撤销。三种样本均为 3 网格、5394 三角形；保留源哈希、采样参数、双面设置及许可来源。复杂样本没有 GPU 截图，不宣称视觉或独立 Copilot 验收通过。

1. 补充复杂导入模型的实际 GPU 视觉与独立旅程证据；已通过的双配置包校验不能替代这些证据。
2. 本批全量回归 78864 已 exit 0：`artifacts/r6-import-texture-full.log`。包含 UI 质量、运行时与发布回归，解压干净安装、卸载、用户数据保留均通过。测试包 SHA-256 为 `f4bd2f73aace20f612ab9940fb53675ffdb8bf12f56c49490bb869dda79b8496`。这不是 R6 最终干净源码发布包，也不覆盖随后新增的参数化部件代码。
3. 继续补齐共享事务多修订、重导入冲突和恶意快照矩阵。
4. 继续本地参数部件、独立导入变体、视口 Gizmo 和重导入界面等原合同要求。

本贴图批次专项与全量回归已通过，P37-08 整项仍未完成；不把该增量冒充最终交付。测试临时目录使用 D 盘，未清除旧证据。
