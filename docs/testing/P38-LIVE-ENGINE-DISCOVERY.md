# P38 — 真实 Studio Copilot 引擎发现与建模提案

日期：2026-09-08。仅记录实际完成范围，不代表 P38 整阶段或 P39 游戏交付。

## 执行边界

`scripts/check-p38-live-copilot-models.ts --live --engine-discovery` 使用生产
CodexProcessManager、Studio 自有 0.153.4 sidecar、打包引擎 MCP 启动器与
正常 empty-3d 项目模板/Skills。指定 gpt-6-astra / medium，读取真实完整目录，
不替换模型；测试只监听并脱敏记录模型发出的工具事件，不代发 MCP 调用。
工具结果/账号身份/密钥不写入对外摘要，原始项目仍保存在隔离 artifacts 目录。
参考事件契约：[OpenAI App Server](https://learn.chatgpt.com/docs/app-server)。

## 实测暴露的启动副作用

首次 34465 exit 1，证据 `artifacts/p38-live-astra-87XEcW/live-model-evidence.json`。
实际 project.get_info 与 model.describe 及模型轮次完成，但项目字节不变断言
失败。只读检查发现 .ai/providers.json 在启动时被 Broker 重写；源码确认
构造函数无条件调用 #migrateProviderDocument，将兼容归一化落盘。

修复：供应商兼容处理移到 #providerDocument 的内存读取投影，每次读取最新
项目配置；不在构造或查询时改写源文件。保留已有默认 Provider/旧音频模型兼容
行为，不绕开授权或改动用户凭据。增加实际 stdio 启动/发现的配置字节断言和
P29 构造、生成、历史恢复后的源字节保持断言。

73212 exit 0：P29 media jobs（模拟 16 个出站请求，不是真实素材付费请求）、
P38 discovery 与 P35 authoring 通过。34265 exit 0：typecheck + lint。
64703 exit 0：修复后的 Electron/MCP 构建。

重试 21757 exit 0，证据 `artifacts/p38-live-astra-TNb2Cw/live-model-evidence.json`。
完整 9 项目录，gpt-6-astra / medium，project.get_info 与 model.describe
实际成功调用归属同一 thread/turn，轮次 completed，项目权威文件未变；没有
通过排除 .ai 配置或放宽断言掩盖启动写入。只读发现现已实际验证。

## 未预制候车亭提案

`--live --model-proposal`，68041 exit 0：
`artifacts/p38-live-astra-Q1xS0l/live-model-evidence.json`。
仅提供小型候车亭、两张独立座椅、遮雨顶棚、背板、侧牌、开放正面、暖木色/深色
金属和米制尺度的需求，不向 Copilot 提供配方、模型字节或命令参数答案。
Copilot 自行读取项目规则/文件和命令契约，执行 model.preview、change.propose、
change.read。一次错误服务器名 ai_game_engine 的发现调用失败，随后自行使用
正确 ai-game-engine 恢复；失败事件保留在证据中，不计为成功调用。

提案 `changeset:737c5450-d2c6-4803-9bb7-e48758045b5e`，proposalHash
`d676457a1e65912f95bcab9b1279899833e9f1613c9f5f7c01b94aff19df6893`，状态
awaitingApproval，仅包含 model.create；尚无批准记录，尚未应用。
目标 `models/warmwood-shelter.model.json`，52 部件、5 材质，配方解析通过。
拟写入字节 SHA-256 `644cd2911d05e99ae921f2e4e2bb980366fb8dcf48445dc4d4ef0169434a9179`。
源项目 `artifacts/p38-live-astra-Q1xS0l/projects/discovery` 没有权威文件改动。

这证明真实内置 Copilot 已能自行形成合法模型提案；不是已应用模型、图像审美
验收、独立人类观察、资源发布或游戏开发完成。下一步仍须审批/应用、实际观察
与修订、资源化及完整闭环。P38–P40 保持未勾选，产品进度仍为 20/40。
本次 Broker 修改后的完整资源链路和全量回归待执行，前次全量不证明新代码。

## 冻结回归结果

12445 exit 0：先执行完整 `npm run check:p29`，再执行 `npm run check`。
日志分别为 `artifacts/r6-p38-readonly-provider-p29.log` 与
`artifacts/r6-p38-live-discovery-full.log`。包括资源生成/审批/导入/恢复、
实际 MCP 桥接、协议、UI 合同、类型/格式/lint、真实 Electron、29 项 Player
测试、GPU 与确定性运行、ZIP 解压安装、便携卸载及用户数据保留。

测试包 `artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`，
SHA-256 `7327560ef8e1407cec9a94a4acde3bcc3b41ba01eb4cb3558a9669e53250d64a`；
源内容 SHA-256 `3df01f1005ac53bedecc0882d0bad595284d8c80a544e30e908930e5625cb6d6`，
1693 文件，dirty=true，不是 P40 干净发布。本段为回归后补记，不包含在该源快照。

候车亭原 Codex 会话为 `01a07f75-e641-7af2-97e7-598ba2675f5b`，可继续原
项目提案，不必重建模型。后续仍需按配置审批、应用、图像观察、局部修订和资源化
验证；当前成功范围仍仅为真实发现与自主提案，不能勾选整项退出门禁。

## 未应用提案的审阅画面

通过 `artifacts/review-p38-shelter.ts` 直接读取该提案唯一文件的 afterText，
验证拟写入 SHA-256 与 proposalHash/status/approval。复用生产模型构建、GLB
导出、多视角相机和原生 Player 捕获，在私有临时目录生成派生画面；不把候选
复制到游戏 models 目录，不批准或应用提案。渲染前后确认提案字节不变、目标
模型文件仍不存在。

输出 `artifacts/p38-shelter-review-9ytxwc/review.json` 与 front.png、side.png、
perspective.png。主 Agent 已逐张查看：开放正面、两张独立座椅、背板、遮雨
顶棚、右侧站牌均可辨认，暖木色与深色框架符合初始方向。包围尺寸约
3.2 × 2.577 × 1.802 米，52 部件、624 三角形、5 材质，结构化几何 diagnostics
为空；不宣称已验证碰撞、玩法、自交、实际游戏场景或独立人类审美验收。

此审阅由主 Agent 执行，不冒充 Copilot 自我观察或人类批准。提案仍为
awaitingApproval，需负责人明确授权此隔离验证项目的审阅批准后，才能交给
内置 Copilot 继续应用与观察/修订。其他 P38 未完成项不受该审批等待影响。

## 授权后由内置 Copilot 应用

负责人随后明确回复“允许”，授权主 Agent 在此隔离项目审阅和批准，再交给
内置 Copilot 应用/观察/修订。主 Agent 重新核对提案和唯一拟写文件哈希，调用
生产 `StudioChangeSetService.approve`；没有直接编辑审批 JSON，也没有调用 apply。
审批证据：`artifacts/p38-shelter-review-9ytxwc/approval.json`。该授权和代理审阅
不冒充 A–F 独立人类验收。

`artifacts/resume-p38-shelter.ts` 恢复原项目和原会话，由生产 Codex manager
启动 gpt-6-astra / medium。81004 exit 0；真实轮次
`01a07f8c-855a-7251-bcfb-a44d7b4c97c1` 完成 `change.read`、`change.apply`、
`model.query`，均同线程、同轮次且工具成功。前后全项目权威文件哈希断言只有
`models/warmwood-shelter.model.json` 新增，其 SHA-256 与批准内容完全相同。
存储提案为 applied。主 Agent 没有代写模型或代执行 apply。

完整证据 `artifacts/p38-shelter-review-9ytxwc/copilot-apply.json`。
本轮为避免争用完整回归的 GPU，仅验证应用和结构查询；后续图像观察、局部修改
和资源发布尚需另证，不能据此宣称 P38 退出或完整游戏交付。

## 实际观察和精确局部修订闭环

29752 exit 0：原会话轮次 `01a07f91-026f-7d61-8b54-3bf9216d0fd1` 由内置
Copilot 查询源、发现契约、调用 model.observe（实际返回 3 个 image content
blocks）、model.preview、change.propose/read。Agent 基于图像指出椅背与背板
颜色接近、站牌遮挡右椅等限制。源文件在本轮保持逐字节不变。

提案 `changeset:d494c6f7-27f4-497b-900c-7216a9b3c3a4` 的 proposalHash 为
`7b01bc92ee0525d5372e45be5b5f78d7902e7714418df4da67eb19d3a7c241b7`。
主 Agent 在既有明确授权内运行 `artifacts/approve-p38-roof-revision.ts`，验证
唯一文件、旧/新源哈希、确定性构建，并对整份 JSON 深比较：只有
roof/weather-cap 宽度 3.20→3.84、roof/timber-soffit 宽度 3.04→3.68；其余
50 部件、全部 ID、位置、旋转、材质及其他字段完全相同。通过生产 approve
记录审批，批准后仍断言源文件没有被主 Agent 应用。

29415 exit 0：内置 Copilot 在轮次 `01a07f92-e075-7011-8784-35df071addfa`
自行完成 change.read/apply、model.query 和 model.observe；修改后观察同样
真实返回 3 张图片。两次实际轮次均使用 Astra / medium，状态 completed。
最终只有模型源一个文件变化，SHA-256
`72a6c50161fdbc354ecce5810a2e45a75beb212cb073c7a8cf4a15e5b21895e8`，与批准
提案完全相同。Agent 能说明挑檐变化，也保留色彩/遮挡和非承载验收等限制。

证据在 `artifacts/p38-shelter-review-9ytxwc/`：
`copilot-observe-propose.json`、`revision-approval.json`、
`copilot-revision-apply-observe.json`。前者的 proposalStatus 字段指初次创建的
基线提案（applied），不是本轮雨棚修订的审批状态；修订审批以对应审批文件
和存储 ChangeSet 为准，避免把两份提案混为一谈。

这是生产服务与实际内置模型工具链验证，不是本轮真实 Electron 交互测试，
也不是 A–F 独立观察。资源发布、绑定、玩法与 P38 其他门禁仍需继续完成。
