# P38-03 — 模型上下文、差异与观察验收

2026-09-08：通过 P38-03，R6 本地产品计数 23/40。P38-04–10、P39/P40 和 A–F 独立观察未验收；线上看板发布等待授权。

## 已验证要求

- 选择上下文：真实 Composer/preload/IPC 验证语义模型与部件 ID、草稿哈希及磁盘基线，覆盖已保存、未保存、外部冲突。发送期间禁用模型字段；查询期间关闭目标文档，拒绝过期请求且不启动 Codex，保留草稿和磁盘内容。
- 可见反馈：修复发送错误只留在后台的问题；Composer 就地显示错误，10px、边界内、无横向溢出。真实 Electron 作者门禁含 150% 缩放。
- 部件差异：参数和材质变更的间接受影响部件，与直接改动部件区分；删除、无效操作、只读预览和语义引用边界通过。
- 多视角：当前版本实际 GPU 渲染 front/side/perspective 三幅 PNG，图像哈希、源哈希、相机和部件 ID 一致。共享服务与 MCP 的图像字节一致；六阶段进度先于最终结果，取消及过期请求不产生有效旧图。
- 结构化质量：面数、材质数、部件尺寸、有限坐标、索引及零面积三角形诊断绑定源版本与语义部件。明确不评估美术方向、玩法／碰撞适配、水密性和自交，未用空 diagnostics 宣称这些质量通过。
- 导入格式：实际 GLB/glTF/OBJ 新建导入夹具，各三视图包含模型像素，视角不同、版本匹配、源文件不变，共享服务与 MCP 输出一致。

## 执行证据

1. **99820 exit 0**：`artifacts/r6-p38-context-boundaries-ui-v9.log`，报告 `artifacts/p36-model-document-ui-JGE4fw/report.json`。三个 Composer 状态及过期发送拒绝均为实际交互；仅主进程 Codex 出口替换为夹具，providerCalls=0。
2. **52759 exit 0**：P38 knowledge/context、P15 quality、完整 `npm run check`，日志 `artifacts/r6-p38-context-final-gates.log`。包含此次反馈修复，回归 ZIP 哈希 `87cc4a4ce13f38d70709b0fb2fadea5574cc97eb1b93f2292d64fba46862d42d`。
3. **95345 exit 0**：`npm run check:p38:observation`，日志 `artifacts/r6-p38-03-observation-final.log`。GPU 夹具 BojNQm、MCP Ipi3Vc、三格式 RsWCCG/p78gxk/01MAJX 的实际输出均通过。
4. 真实内置 Astra / medium 对候车亭进行观察、局部修改与再观察的证据沿用 P38-01；不是外层 Agent 代写，不是 P39 游戏交付。

此前失败和修复细节保留在 P38-CONTEXT-ACCEPTANCE-AUDIT.md。另一次向 OpenAI 发送指定截图的 Composer 附件测试仍未获授权，不能由本项替代或标记通过。
