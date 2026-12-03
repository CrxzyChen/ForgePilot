# P38 — 实际 Copilot 构建与资源发布

日期：2026-09-08。接续 `P38-LIVE-ENGINE-DISCOVERY.md` 的候车亭模型，仍是隔离
验证项目，不是 P39 游戏任务，不计独立人类验收。

## 发布提案

69835 exit 0：内置 Copilot 在原会话中自行读取项目知识、发现模型契约、查询
当前源和资源、执行 model.validate、扫描资源引用并提交发布提案。源文件
前后哈希未变。真实模型为 Astra / medium。

提案 `changeset:d3d451e8-6775-4203-8b8d-cd4c2d6bdb3b`，proposalHash
`034cdb5b1999600df8823d8c50682fc8af2bd90b473320045584049881bbff15`。
资源 ID：`live-copilot-discovery:resource/warmwood-shelter`。引用扫描为完整、
零引用；范围是 Scene/Prefab 的语义资源引用，不保证识别任意脚本字符串。

## 构建失败的原始原因与重试

不能采信首轮回复和提案摘要中的“序列化错误”归因。只读查询原始线程历史后，
实际错误为 `MCP tool call requires approval, but approval policy is never`。
该轮使用 Plan 模式，独立构建工具需要审批；几何校验成功不等于任务已运行。
证据：`artifacts/p38-shelter-review-9ytxwc/build-failure.json`。

改用 Agent / on-request 轮次，保留同一个源 hash 与 idempotencyKey。实际收到
空表单 MCP 工具审批，主 Agent 在负责人已授予的隔离项目权限内核对工具名、
路径、源 hash、幂等键后仅批准本次调用，不选择 session/always 永久放行。
没有通过修改策略绕开源变更的审批。

27501 exit 0：内置 Copilot 实际完成 model.build.start/status/result。
任务 `model-job:41edb9999e1959b4954f1c2e2993061c7f2301f35311a97b93d6b74bd6c3d9fb`
持久记录为 succeeded、attempt=1、ownerPid=null、diagnostic=null。
源 hash `72a6c50161fdbc354ecce5810a2e45a75beb212cb073c7a8cf4a15e5b21895e8`；
几何 artifact hash `8a062fcd8cfa5f3c6b6930a71055d986e20e5b167a939930d7a7f26f8254686d`。
该哈希是几何构建产物，不与 GLB 文件哈希混用。项目权威文件未改变。

## 发布审阅

`artifacts/approve-p38-publication.ts` 核对唯一发布命令、四个明确资产文件、
当前源和已有清单哈希、所有文本产物哈希，并用生产导出器重新计算派生 GLB。
127208 字节，SHA-256
`58541da8e483f9ab19b31ddc5c5f57ab7a82777ece160c0e88d82d028dac1564`。
审批经生产 StudioChangeSetService 记录；主 Agent 没有调用 apply，且审批
前后所有拟写文件保持不变。证据 `publication-approval.json` 位于同一证据目录。

来源记录 license 为 unspecified；这是隔离验证资源，不作公开素材许可声明。
“发布”只表示加入本项目资源库，不是远程上传或商店上架。实际应用与资源 ready
状态仍需核对后追加，场景绑定/运行/打包未在本记录中验收。

## 实际应用和独立只读复核

53930 exit 0：原会话轮次 `01a07f9a-3528-7f71-afa4-5a3d98fd825e`，Astra /
medium，由内置 Copilot 实际执行 change.read、change.apply、model.resource.query
和 model.resource.references。发布提案持久状态为 applied。
`copilot-publish-apply.json` 记录只变化了审批中的四个资产文件，并逐文件断言
旧/新哈希匹配审批；模型源与所有其他权威文件未变。

主 Agent 随后用生产只读 registry 查询复核：status=ready、diagnostics=[]；
sourceHash 和 publishedSourceHash 均为上述 `72a6…95e8`；artifactHash 为
上述 GLB `5854…1564`。资产清单 SHA-256
`3c5d0f16e8b29c328cffa9445153435d19f655ab2abd4d4893427dd0804f8944`。
这证明项目资源化已经完成，但尚未证明场景实例、真实运行或游戏包效果。
