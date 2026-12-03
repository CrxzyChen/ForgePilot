# P38-06 — 动态目录与账号隔离验收进度

2026-09-08：专项证据已补齐，尚未更新产品计数。R6 保持 25/40；当前新增测试后的完整回归及 P38-07–10 界面/轮次矩阵仍需收口。

后续更新：新增测试及界面账号隔离修复后的统一模型控制门禁与全量回归已通过（96461 exit 0）。记录见 [控件隔离与回归](P38-MODEL-CONTROLS-ACCOUNT-ISOLATION.md)。真实跨模型矩阵尚未执行，不包含在此全量结果中；本项待按目录与账号隔离要求单独验收。

## 要求对应

- 完整目录：`check-p38-codex-model-catalog.ts` 验证 includeHidden、所有游标页、去重、隐藏项保留、空列表、后页失败、重复游标、歧义、数量/字节/时间界限及非法元数据。只有完整成功才发布目录；不是固定模型清单。
- OpenAI 边界：`check-p38-copilot-thread-configuration.ts` 与 `check-p38-copilot-resume-isolation.ts` 验证服务端 thread 配置、不支持的 provider 拒绝、恢复失败不静默新建会话。不是按模型名称前缀猜测供应商。
- 账号隔离：新增维护测试 `scripts/check-p38-account-catalog-swap.ts` 已加入 `check:p38:copilot-catalog`。在 A 刷新未完成时切换至 B，立即清空旧目录和会话确认；A 的迟到成功或错误均不能覆盖 B 的完整目录。测试使用真实管理器和模拟协议，不操作真实账号。
- 连接与提交：既有管理器测试覆盖同代次刷新单飞、失败保留同账号缓存、退出后的迟到结果、提交准备期间失效和请求快照。

## 本次执行

- 维护目录套件及 lint/typecheck：48540 exit 0，`artifacts/r6-p38-catalog-swap-maintained.log`。新增双账号目录证据 `artifacts/p38-account-swap-oQNkof/evidence.json`。
- 本次目录套件和 `check:p32:progress` 串联 exit 0：`artifacts/r6-p38-catalog-acceptance-protocol.log`、`artifacts/r6-p38-catalog-acceptance-manager.log`。
- 当前版本真实 Studio Codex 会话：16606 exit 0，`artifacts/p38-live-astra-3C8MEW/live-model-evidence.json`。Sidecar 0.153.4，服务端确认 OpenAI，ChatGPT 登录；完整目录 9 项（含 2 个隐藏项），读取时间 2026-09-08T09:23:37.106Z。实际请求 gpt-6-astra / medium，轮次 completed，回复长度 2（OK），没有回退模型。
- 真实会话 ID `01a08054-8236-7621-bd1f-52a0aeb4c7c9`，轮次 ID `01a08054-9df6-7a50-9f2c-9dad7408cb6e`。实际请求与记录快照一致；turn/start 未回传有效模型配置，因此不冒充服务端逐轮确认。

真实 smoke 没有开启引擎 MCP、项目 Skills、附件或资源供应商调用，不修改游戏；不替代真实 Electron 操作、跨模型会话、图片输入或 P39 游戏制作。账号隔离只作协议模拟证明，不声称切换了两个真实账号。

接口语义依据已读取的 [官方 App Server 文档](https://learn.chatgpt.com/zh-Hans/docs/app-server)：includeHidden 用于完整目录，缺失 inputModalities 按旧目录 text/image 规则兼容。目录读取时间不是上游更新时间；重新读取不保证清空 Codex 上游缓存。
