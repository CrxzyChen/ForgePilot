# P38-06 — 完整动态目录与账号隔离验收

2026-09-08：P38-06 通过，本地 R6 26/40。仅验收完整动态模型目录、OpenAI 链路边界和账号隔离；P38-07–10、跨模型真实请求、P39/P40 及独立观察保持未验收。

## 要求与证据

- 目录来自 Codex App Server model/list，不是资源供应商目录或硬编码列表。源码 readCompleteCodexModels 遍历游标并请求 includeHidden，保留元数据；后页错误、循环游标、歧义模型、数量/字节/超时上限拒绝整个读取，不发布半份成功目录。协议夹具覆盖所有这些分支。
- Provider 由 thread/start 或 thread/resume 返回配置确认；非 OpenAI 配置拒绝，不按模型名判断、不修改用户供应商配置。恢复失败保留原会话，不静默替换。
- 账号代次和连接归属约束目录发布。真实管理器的双账号协议夹具验证：A 刷新未结束时切到 B，清空旧目录及会话确认；A 的迟到成功和迟到错误都不能覆盖 B 的完整目录。另有退出、迟到恢复和并发请求检查。此项是协议模拟账号切换，不声称实际切换两个用户账号。
- 实际账号读取：Studio 0.153.4 在 2026-09-08T09:23:37.106Z 获取完整 9 项目录（含 2 个隐藏项）；Astra/medium 的最小文本请求 completed。证据 `artifacts/p38-live-astra-3C8MEW/live-model-evidence.json`，16606 exit 0。当前 manager/client/thread-configuration 文件哈希与该证据一致。只证明此时此账号访问，不保证其他模型调用成功或上游目录强制刷新。

## 执行与交付范围

统一模型控制门禁与完整 `npm run check` 串行进程 96461 **exit 0**。日志 `artifacts/r6-p38-model-controls-unified.log`、`artifacts/r6-p38-model-controls-full.log`；最新双账号测试证据 `artifacts/p38-account-swap-yw9wWy/evidence.json`。维护测试已纳入 check:p38:copilot-catalog，非一次性脚本。

回归 ZIP SHA-256 `bfdee7c5102eac357e786f1fb22a8308b5bd6ca74cacaea9adf0382a7efc25b5`，506 文件，内置 Codex 0.153.4；隔离启动、ZIP 解压安装和卸载后用户数据保留通过。包来自 dirty 工作区，不作为 P40 干净发布。

真实跨模型矩阵因审批服务自身额度限制未启动，不包含在本项通过范围。图片输入、实际跨模型轮次/恢复与独立观察必须分别提供证据，不借本项豁免。完整开发过程见 [目录进度](P38-06-CATALOG-ACCEPTANCE-PROGRESS.md) 及 [界面隔离修复](P38-MODEL-CONTROLS-ACCOUNT-ISOLATION.md)。
