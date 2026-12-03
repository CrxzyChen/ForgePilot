# P45 原始道具事务与来源核对

2026-09-11；这是来源核对，不是 P45/P46 整阶段或用户最终验收。

项目：`work/r7-toolchain/signal-lantern`。原会话：
`01a08f0e-6968-7511-b507-6014b6a3e7ac`。

## 已核对的当前证据

`node scripts/check-r7-prop-authorship.ts` 通过，报告：
`artifacts/r7-prop-authorship-SXOwEW/result.json`。该检查只读项目源、正常
ChangeSet 数据与对外显示的终态记录，不访问凭据或模型私有推理。

三份已应用 ChangeSet 的前后哈希连续：

1. `cf814d30-155c-42a2-8895-9e08908564ba`：原始参数/控制网格道具及三份共享
   材质；初建记录说明没有外部下载或复制设计。
2. `d0d14197-8e32-45df-8130-7a7261ae5ec8`：五视角观察后修正灯罩法线边界及
   两个把手连接座；保留拓扑 ID 和材质。
3. `eeb2c8a4-5807-4579-b8ed-9119b3bd55ea`：棋盘格观察后修正周边 UV 密度、
   灯罩分配及五金岛。显示记录保留曲面偏斜与隐藏端盖重叠限制。

当前模型源哈希：
`80ac13d82f165afb0404bbc34627ce239325493a270bd472932bf9ba86eba073`。
它与最后一份已应用 UV 事务、资源 manifest 的 sourceHash 一致。全部当前
manifest 资产文件哈希及模型 provenance 哈希也一致。

几何、UV、运行像素三轮的显示终态均 completed，且属于原会话。检查核对
终态与来源链，不通过工具调用数量推定建模质量；原始图像观察证据仍见
P43-WORKSPACE-ACCEPTANCE、R7-RUNTIME-IMAGE-TRANSPORT。

## 生成素材与授权边界

贴图是 OpenAI `gpt-image-2` 输出，不是手绘素材：

- job：`asset-job:1532f06e-a8b1-4592-82c8-6ace3a378da8`
- candidate：`candidate:9ad22fa9-607c-4d6e-af8b-0e2a8066d978`
- PNG：`fb6d24a4d5e8ffd1306b19867099f58ee14af4ca7a5f8240473db398f60f21b8`

生成图的选择/导入由监督助手执行用户委托的测试媒体审核，事务
`41be8800-b840-4177-9a0d-0cd7188e7656` 明确记为 delegated-review。
初建与几何修正提案也有宿主应用介入，不能宣称从始至终无人干预，或虚构
人工亲自审图。实际几何、UV、材质方案来自内置 Copilot 的原线程。

模型 license 仍为 `unspecified`，图像记录为 `provider-output`。
这是来源事实，不是 SPDX 授权、版权保证或公开再分发许可。当前仅做私人
开发验证；不为让验收变绿而把第三方权利或未授予的公开许可写成已获得。

## 交付补充轮状态

交付补充轮 `01a08fb4-df5f-7481-90c2-2bf469d9105b` 已提出来源说明
`67af3dc3-4ea2-4886-aa96-59b051449650` 和资源重新发布
`66b0b2cd-85ed-45f3-b137-91b5546d08be`。该轮已 completed（90 条显示活动），
实际未应用或重建，显示回复仍描述两项等待批准。随后核对持久状态：资源
提案在 `2026-09-11T09:08:31.283Z` 已获得 project-policy revision 5 的批准，
而 docs 提案仍 awaitingApproval。`isProjectContentChange` 对前者为 true、
后者为 false，与当前政策的正向目录范围一致；不能从旧显示回复推定仍未批准。

原进程已退出后启动同会话的新续行
`01a08fbd-99ce-70b1-8c11-7bcab2a77f21`（`--delivery-finish`）。它应核对并应用
现有批准，另通过正常事务把纯来源 JSON 放到已有自动内容范围内的
`assets/provenance/signal-lantern-delivery-source.json`，不改变权限、不把文件
伪装成其他内容、不修改 AGENTS/Skills。旧 docs 提案保持未应用历史。

该续行现已 completed（45 条显示活动）：资源重新发布及来源文件事务
`f7a28ebc-c13d-4582-bd38-8078afeb612a` 均由 project-policy 应用。
来源记录 SHA-256 为
`05bdd29b956274c805b82c7041678ffdfd08a01548f6ac092bdbf45b434366e4`；其模型、
三份材质、图片、GLB 哈希已由监督助手只读核对，与磁盘相符。来源链检查新
报告 `artifacts/r7-prop-authorship-Wjp69P` 通过。三项场景测试通过，但两次
release build 在旧输出清理返回 ENOTEMPTY；没有新包/截图，不使用旧报告冒充。

工程端补上清理的安全路径检查、有界重试和 BUILD_OUTPUT_BUSY 诊断后，原会话
已从打包步骤续行（`--delivery-package-retry`），不重写素材或来源。不修改
角色验收范围，没有删除之前的 UV 文档及过时传输问题提案。新包仍待核对。

包续行更新：有界重试返回持续 EPERM 后，安全独立目录恢复使实际 Copilot
build 成功，ZIP `58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e`
位于 `out/windows-release/build-8WbJnI/`。其 payload、内嵌贴图及报告已由监督
助手只读匹配，但原验证器拒绝新路径；修复并通过 P31 原生门禁后，已启动原
会话 `--delivery-verify-relocated`。此续行只验证现有包，不新增作者或生成次数。
最新续行 `01a08fc8-bb1a-75b3-9164-3e2d4da14ee5` 已 completed：同一 ZIP 的
10 个文件、启动及 5 帧原生画面通过，Copilot 已直接查看返回截图，未重建/生成。
凭据 `package-verification:95a5eaa21c9eb6aeb3fd629b6d6d6f6e9eaabf9fbd891126e0037f2dbba270e5`，
截图 SHA-256 `4f0cdd44f7d69edbab106b6927fd8acbc4be27a39bb1759e87582ef216ffd1dd`。
只读重核当前源、依赖、兼容报告、ZIP、payload 与线程/截图凭据通过：
`artifacts/r7-delivery-evidence-Tn3SDF/result.json`。这是实际道具而非 Pong 夹具。
仍不声明独立环境、P45 所有复合条目、用户确认或整个 R7 已验收。
