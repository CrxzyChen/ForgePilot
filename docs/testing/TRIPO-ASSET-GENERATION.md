# Tripo 资产生成接入

日期：2026-09-21。源码接入完成；真实账号、付费生成及真实生成模型的运行效果尚未验收。没有重启正在使用的 Studio，也没有改动《重连家园》工程。

## 使用范围

- 设置 → 凭证：新增 Tripo，API Key 使用现有系统安全存储，不写入项目。
- 设置 → AI 工具：新增 3D 模型生成，可配置 Tripo 凭证和模型。
- 资产面板：选择 Tripo / 3D 模型生成，填写文字描述；也可指定项目内 PNG/JPEG 参考图（20 MiB 上限）。参考图会上传到 Tripo；单图模式以图片为生成输入，文字描述不作为图片编辑指令发送。
- Agent 使用现有 `asset.estimate`、`asset.generate`、`asset.resume`、`asset.retry`、候选审核及 ChangeSet 工具。`kind` 为 `threeD`，`providerId` 为 `tripo`，模型为 `v3.1-20260211` 或 `v3.0-20250812`，`variants` 为 1。
- 首轮参数：`imagePath`（可选）、`texture`、`pbr`、`face_limit`（500–100000）。文字上限 1024 字符。参考图内容哈希在创建任务时绑定，审批后变更图片会阻止上传。
- GLB 下载上限 32 MiB；验证容器、网格存在、内嵌依赖边界。候选面板显示供应商渲染图及网格、材质、动画数量；这不是原生渲染验收，也不是完整 glTF 兼容性证明。
- 选择候选后通过原有 `asset.generated.import` 的预览、审批、应用、审计及回滚导入项目。生成 GLB 作为源资产保存；可编辑模型仍走 `model.import.inspect` → `model.import.create` → `model.resource` 发布流程，不能把源文件导入等同于场景绑定完成。

示例 `asset.generate` 输入：

```json
{
  "kind": "threeD",
  "providerId": "tripo",
  "modelId": "v3.1-20260211",
  "prompt": "A simple low-poly village house, game asset",
  "outputName": "village-house.glb",
  "variants": 1,
  "parameters": { "texture": true, "pbr": true, "face_limit": 20000 }
}
```

## 任务与费用边界

生成请求发送前持久化提交标志，收到响应立即保存远端任务 ID。查询或下载失败后的重试只查询原 ID；重启后可通过 `asset.resume` 或面板“恢复查询”恢复。提交响应丢失且没有 ID 时禁止自动重提，须核对供应商执行结果。取消只保证本地停止，不保证远端取消或免计费。

模型目录明确标为官方文档目录，不伪称在线账号验证。人民币估价未配置时显示未知，实际费用以 Tripo 账单为准。模型与预览下载不携带 API Key，仅接受 HTTPS Tripo 域名且不跟随重定向；若真实账号输出使用其他 CDN，需取得实际输出证据后补充明确允许列表。

## 验证

- `node scripts/check-tripo-assets.ts`：模拟官方 HTTP 协议，验证付费审批、文字／单图、参考图内容绑定、GLB 检查、供应商预览、候选事务导入和回滚、现有模型导入器的严格材质拦截与显式基础色转换、失败恢复与重启恢复不重复提交、未知提交阻止重试、密钥不落盘。
- `node scripts/check-tripo-ui.ts <上述输出目录>`：真实 Electron 隔离窗口，验证 3D 入口、文档目录标注、参考图输入、候选预览、GLB 元数据，以及 960×640 下 100%/150% 缩放。
- 原有 `scripts/check-p29-media-jobs.ts` 回归通过；定向格式、lint、TypeScript 检查通过。

证据：`artifacts/tripo-assets-SaI94n/result.json`、`artifacts/tripo-ui-HLrMzT/result.json` 及相邻截图。UI 验证使用隔离夹具和模拟凭证，不代表真实账号已连通。

实际边界：当前模型导入器对测试 GLB 的默认金属／粗糙度材质返回 `METALLIC_ROUGHNESS` 阻断；显式选择 `materialPolicy: "base-color-only"` 后可继续预览。不能静默丢弃材质，也不能声称任意 Tripo PBR 模型均可无损转换。

尚待：用户配置 API Key 后的真实生成、真实 CDN 下载兼容性、生成 GLB 的可编辑导入兼容性和原生运行画面。自动绑定骨架、动画生成、多视图输入、批量生成不属于本轮交付。

## 官方协议依据

- [图片生成模型](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard)
- [文字生成模型](https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard)
- [文件上传](https://developers.tripo3d.ai/en/docs/files)
- [任务查询](https://developers.tripo3d.ai/en/docs/task-query)

### 2026-09-21 真实人物模型生成
用户充值后，v3.1 图生模型返回成功，消耗30积分；实际GLB为2325000字节、1网格、1材质、0动画。补充生产下载精确域名 tripo-data.rg1.data.tripo3d.com，仍要求HTTPS、无端口/用户信息、禁止重定向且不转发API认证。预览支持WebP签名，文件后缀按实际签名保存。原任务下载恢复成功，没有再次生成。回归 artifacts/tripo-assets-rLnsoS 覆盖生产域名、WebP与伪装域名拒绝。实际结果和预览见 artifacts/tripo-character-live/README.md；尚未进行绑定、多视角几何或游戏导入验收。

### Tripo 角色切线导入修复
真实角色48760三角面中2个角点的MikkTSpace输出为零；新增只针对零切线的双精度UV导数局部恢复，检查正交性、单位长度和有效手性，退化UV/几何仍阻断。切线适配器升级至 /2，导入转换报告记录恢复，原始GLB不改写。scripts/fixtures/tangent-varying-normals.json 是最小三角形复现；check-p43-tangents 覆盖修复、确定性和输入不变。Node/Electron worker一致性检查 artifacts/p43-tangent-bundle-OkoNML 通过。真实导入严格模式不再报切线错误，但现有METALLIC_ROUGHNESS限制仍阻断；仅保留底色模式得到preview，证据 artifacts/tripo-import-fix-s7OhG1/result.json。未重启或替换用户运行中的客户端，未声称完整PBR预览验收。
