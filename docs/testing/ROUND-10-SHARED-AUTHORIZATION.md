# P17 共享授权前置检查

P59-04 源码增量。冻结 [shared-authoring-authorization/1](R10-SHARED-AUTHORIZATION-v1.json)，
完整运行未修改的 `check-development-policy-store.ts` 与
`check-goal-change-authorization.ts`。使用隔离配置与项目，不改变用户权限。

证据为 `artifacts/r10-shared-authorization-v1/run-ztbRz5/result.json`、同目录
两份 stdout/stderr 和 `verified-summary.json`；采集执行器位于
`artifacts/r10-native-scene-resource-review/check-shared-authorization.mjs`，
独立复核位于同目录 `verify-authorization.py`。
953 个源码、模板、合同和 kernel 二进制输入前后及复核时一致。

存储检查覆盖项目隔离、重开、修订冲突、非法模式、撤销历史、可写位置限制，
并刻意损坏隔离记录的 revision，确认读写均拒绝。授权检查完整保留原测试的
命令/路径边界、上下文失效、撤销、重开失败关闭，以及旧审计授权不按时间过期。

实际源事务使用默认 `/7` 原生 3D 项目。日志与最终磁盘独立确认五次策略
审批、四次成功应用，包含 goal-policy、人类审批及两次 project-policy 应用；
批准与应用的 proposalHash、approvalHash、授权身份一致。撤销后的文件没有
创建；有效自定义 Schema 保持精确内容，非法 Schema 没有进入审批。
项目策略最终为 revision3，三个事件依次为授权、撤销、重新授权，旧审批
修订没有因此恢复有效。人类审批日志明确为 `kind: human`，不当作空授权。

这是共享源码授权流程和原 P17 两个前置命令的当前证据，不是安装目录测试、
实际 Codex 权限预设验收或完整 P17/P19 覆盖。qualification 仍 NOT_RUN。
采集器首次依赖枚举误用 CJS，未执行测试；改为 ESM 后完整执行两个原始命令。
