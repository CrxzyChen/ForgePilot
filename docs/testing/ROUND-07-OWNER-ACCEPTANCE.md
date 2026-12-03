# Round 07 负责人验收与闭合

负责人原话：**“我在其他主机看过了，可以确认验收”**。

状态：OWNER_ACCEPTED / CLOSED。独立环境证据类型为 USER_REPORTED。
25/25 是结合工程证据、负责人确认和本地汇总的验收条目，不是 25 项独立机器
自动化测试全绿。人物建模验收已取消，不等于通过；R6 保持原已闭合历史。

## 证据边界

- P42–P45：复用 Checklist 各项已绑定的工具链、真实 Copilot、观察、资源和包证据。
- P46-01/04：复用可编辑归档、相同 GLB 重建、新 Studio 候选包哈希及实际 UI
  编辑保存重开的 `P46-EDITABLE-DELIVERY.md` 证据，不重新制作或重新打包。
- P46-02：原有三消费端对照及运行包验证，加上负责人报告在其他主机检查。
  未获得其他主机型号、OS/GPU、原始截图、逐步执行日志；不推断执行了交接文档
  每一个命令，不改写历史 independentMachine=false 的机器回执。
- P46-03：本条负责人明确确认作为最终验收。没有代替负责人生成批准记录。
- P46-05：闭合信息写入原本地看板代码、Checklist、规格和对应下载镜像。
  原 Sites 连接仍 NOT_FOUND，远端部署单列遗留，不称线上已更新。

## 已交付产物

- Studio：`AI-Game-Studio-0.4.0-preview.1-r7-delivery-20260911b-win-x64.zip`，
  SHA-256 `e4be56b25192836615c50a8a1e55a8867d3cd2e7141f41f36d04755f088590e8`。
- 可编辑项目：`R7-Signal-Lantern-editable.zip`，
  SHA-256 `c6d9cee296d1159c8f3aebfab084b34280f0133689b442c9b6c7398f17d2eee8`。
- 独立游戏：`R7-Signal-Lantern-0.1.0-release-win-x64.zip`，
  SHA-256 `58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e`。

## 保留问题，不伪造修复

验收前收到资源 `r7-signal-lantern:model-resource/signal-lantern` 的
`Preview exited without a valid result` 报告。源码定位到模型预览子进程在
没有有效结果时退出；现有提示未包含退出码/底层诊断。没有复现证据、根因或
修复验证，后续负责人确认验收不等于该缺陷已修复；保留为兼容性诊断遗留。

原 Sites 发布不可用、未签名/dirty 测试候选、私人资产再分发限制、既有渲染
与 UV 限制、历史全仓检查沙箱 GPU 失败仍保留。验收不授权公开上传、发布新
release、安装虚拟机或重启。无需为本轮继续申请测试主机或重跑已验环节。

## 闭合检查

文档编号、25 项状态、负责人确认及镜像一致性检查通过；typecheck、格式、lint、
许可证/锁/协议/UI 合同、P14 通过。按仓库要求执行的 npm run check 在 P15
遇到既有沙箱 GPU 退出 -1073741515，退出 1，后续阶段没有由本次命令执行。
不以负责人验收覆盖该历史环境失败；当前代码未修改渲染器或运行时。
只读产物对账 `r7-delivery-evidence-G3J3WU` 通过，没有重建游戏或改写原始回执。
