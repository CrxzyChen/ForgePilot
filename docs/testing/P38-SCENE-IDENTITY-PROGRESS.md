# P38 — 场景实例与审批身份一致性

日期：2026-09-08。隔离验证项目仍为 p38-live-astra-Q1xS0l/projects/discovery，
内置 Copilot 原会话不变。尚未验收场景运行或完成 P38。

## 真实场景提案与测试断言修正

Copilot 在轮次 `01a07f9c-9e66-7f73-8c07-f8ed880870e5` 读取两个场景 Skill 和
scenes/main.game.json，查询组件/资源契约，提交创建模型占位对象、相机和灯光的
提案。17961 exit 1 是观察脚本要求 scene.inspect 的过窄断言；原始线程历史
确认它通过 project.read_file 读取了同一场景。保留原失败证据，不重写成成功。
只读补证：`artifacts/p38-shelter-review-9ytxwc/scene-read-evidence.json`。

提案 `changeset:4b0dbb0a-6d21-4e7e-9c0a-6ae4d21fa2bc` 经过主 Agent 授权审阅，
随后由内置 Copilot 应用并提出绑定提案。但 67723 exit 1 的文件哈希断言揭示
了真实产品缺陷，而不是另一个可忽略的测试错误。

## 已复现的产品缺陷

SceneAuthoringService 用随机 UUID 创建组件 ID。ChangeSet 在 propose 与 approve
分别重新计算场景，导致相同操作的预览/审批结果不同。
预览场景 hash `a755a364c5ba670563f2c74a54374737442bd3eb2a2045589890d7d5bb4e7e2a`，
审批/实际应用 hash `f856cfba9edb2e68ead06125f049593e08a38b7f12979d02618962eabd47cb68`。
完整审批此前未拒绝此差异。应用确实匹配审批后的字节，但不匹配原先审阅的预览，
所以不能算预览审批一致性通过。

绑定提案 `changeset:3ac7e77c-2bd1-4e48-b43f-17f6e4f70741` 仍待审，未应用。
其目标来自实际保存后的 component/84602b88 和上述 f856 场景版本，不伪造中间
hash。修复不自动重写已存在的项目 ID，也不重新生成用户模型。

## 修复与回归范围

共享场景服务的新身份流基于项目 ID、命令、规范化输入、项目相对场景路径、
当前场景源和本次分配序号计算；不依赖临时目录、绝对路径、随机数或时钟。
对象/组件创建、复制、Prefab 实例及场景创建/复制改用该身份流；原有 ID 不迁移。

完整操作审批新增 CHANGESET_PREVIEW_CHANGED：重新计算的文件差异若与已展示
预览不一致则拒绝批准，保持 awaitingApproval。选择部分操作仍按既有部分审批
语义重新计算，不把本次完整预览断言泛化为部分操作的字节等同。

新增 `scripts/check-p38-scene-proposal-identity.ts` 并接入 check:p38:discovery。
修改前实际失败于重复预览组件 ID 不同；修改后重复预览、完整批准、实际应用
字节一致，复制对象/组件 ID 唯一。注入重新计算后的额外字节验证拒绝审批且无
批准凭据，恢复后正常批准/应用。37890 exit 0：发现/模型作者门禁、typecheck、
lint；进一步的负例补测通过。全量 npm run check 待本次冻结回归，不能引用旧包
作为新代码的通过证据。产品计数保持 20/40。

## 冻结回归与补充矩阵

3331 exit 0：完整 `npm run check`，日志
`artifacts/r6-p38-scene-identity-full.log`。包含真实 Electron、29 项原生 Player
测试、2D/3D/Tank 各 100 次确定性运行、GPU 像素检查，以及 ZIP 解压安装、
便携卸载和用户数据保留。包内 Codex 为 0.153.4。
测试 ZIP SHA-256 `e3bed80442cde9210ed4c353f381d19ef043e405977585dbadbbf58ca9fc8f85`。
这仍不是 P40 干净源码发布或独立人类验收。

补充矩阵 `artifacts/check-scene-identity-matrix.ts` 验证 scene.create、
scene.duplicate、scene.object.create、scene.component.add、scene.object.duplicate、
prefab.instantiate 的重复计算与输入属性顺序无关；连续两次实际创建得到不同 ID。
证据 `artifacts/p38-identity-matrix-spQs60/evidence.json`。

完整回归结束后，`artifacts/review-p38-binding.ts --approve` 重新核对实际场景
hash 和待审绑定，深比较确认仅目标 mesh 引用变化。审批前后预览字节一致，
并保持项目文件尚未应用。证据 `artifacts/p38-shelter-review-9ytxwc/binding-approval.json`。
接下来仍须由内置 Copilot 应用和验证运行帧，不能以审批成功代替显示成功。

## 实际绑定与运行画面

45678 exit 0，轮次 `01a07fab-8975-7c32-81e9-8a66952e94cb`：内置 Copilot 自行
change.read/apply、scene.inspect、model.resource.references/query、project.validate、
runtime.run/pause/capture_frame。仅 scenes/main.game.json 的网格引用改变，最终
hash `d94eed01653dd6bfa24f3b19e7a8b9d08abf3e14f966de3c2d8d5144ce9a844a` 与批准
字节一致。模型、资源和脚本未变。

观察 `observation:c4aa7ea2d9d43e89c8ef8603`，Tick 105，960×720 透视相机；
资源 resolved=true、fallback=false、diagnostics=[]。运行帧 PNG SHA-256
`cfe5c58d7ffb04b61146814153fedfcfb05ce7eb19658fcfab020bb156436a15`。
真实线程历史包含 imageView，路径精确指向该帧，证明并非只凭文本元数据宣称看图。
只读历史证据 `artifacts/p38-shelter-review-9ytxwc/runtime-image-view-evidence.json`；
完整轮次 `copilot-bind-apply-observe.json`。

主 Agent 也已看图：完整雨棚、木背板、双座和金属框架可辨认，不是占位 cube。
Copilot 如实指出正面站牌内容不可读、椅背与背板色近以及场景无地面等限制。
本次证明 Studio 场景运行数据经真实原生渲染捕获；尚未证明独立游戏包启动、
碰撞或 P39 玩法。观察中的 3D drawable.bounds 为零值，不可作为屏幕包围盒验证。
