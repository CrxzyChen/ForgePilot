# P46 可编辑交付进展

当前状态：负责人已在其他主机检查并确认验收，P46 随 R7 闭合。独立环境为 USER_REPORTED，历史同机证据不改写为独立机器测试。依据见 `ROUND-07-OWNER-ACCEPTANCE.md`；以下为交付过程及历史未完成状态。

## 当前候选及实际桌面闭环

新包：`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-r7-delivery-20260911b-win-x64.zip`。
SHA-256：`e4be56b25192836615c50a8a1e55a8867d3cd2e7141f41f36d04755f088590e8`。
构建源内容 SHA-256：`b9c3eee06f8b969fe591f5cecc19eaa2145c3b99d6c7f6cc0e3fd2ac7aba8492`；
2248 文件、dirty=true，基于 commit `36427446f7a737f517ee94343c5bbc423fbce5b1`。
源码标记指构建时快照，不把后续文档改动算入该旧哈希。未提交、未发布。

实际包验证：`artifacts/r7-packaged-desktop-sSdYbQ/result.json`。
560 个清单文件和 ZIP 校验一致，Apache-2.0/第三方/Codex NOTICE 完整；
包内 `RELEASE-LIMITATIONS.md` 说明建模、材质、透明、导出、签名和许可限制。
独立解压项目中，场景/1732 三角形模型/194 个 UV 面加载，材质 GPU 预览
完成，修改名称→保存→关闭文档→重开读回→恢复名称→保存完成。模型、材质、
贴图及其他创作文件恢复字节一致；资源清单按 ID 的全部内容一致，但保存将
材质条目移到列表末尾，不能声称清单字节未变。原真实 Copilot 项目未被修改。

截图核查发现早期候选的材质预览被字段列表撑高。修复采用既有 UI 规范：宽屏
预览与属性独立滚动，画布占剩余高度，窄屏仍为上下排列。新包实际画布高度
427，底边 680，小于工作区底边 707；截图显示完整金色预览球。重开截图证明
名称读回，未把当时仍加载的预览称为重开后 GPU 验收。专项材质回归
`p36-model-document-ui-zfx3KX`、真实 P15 UI `p32-plan-status-ui-q3mlKo`
通过（含 150% / 最小视口）。不改变颜色、字体、框架风格。

旧包及失败测试保留：初始化/概览/失焦测试驱动失败，另一次完整编辑后因
资源清单条目顺序变化被过强的字节断言拒绝；现仅对此 ID 列表做排序后全字段
比较，未放宽源文件及资源哈希约束。早期通过入口检查不等于上述完整闭环。

## 已交付的实际归档

- 路径：`artifacts/r7-editable-delivery-bY40Ry/R7-Signal-Lantern-editable.zip`
- SHA-256：`c6d9cee296d1159c8f3aebfab084b34280f0133689b442c9b6c7398f17d2eee8`
- 44 个文件；39 个来自原项目，逐字复制且确认原项目未改变。保留原始可编辑
  model.json、三个 material.json、实际生成 PNG、自包含 GLB、导入设置/来源、
  场景/测试以及 AGENTS/项目 Skills，包括非人物通用经验。
- 五个机器相关配置文件来自空白模板：四份 `.ai` 配置和稳定的 `.codex` MCP
  launcher。不复制用户的供应商配置、凭据、审批策略、会话、缓存、Git 或旧 out。
  用户在新 Studio 环境中配置凭据/登录；没有随包复制这些授权。
- 权限：私人开发测试。模型许可仍 unspecified，图像 provider-output；本次
  归档不新增公开再分发授权。

## 已验证及未验证的区别

`scripts/prepare-r7-editable-delivery.ts` 使用生产模板合成器、ProjectManager、
ModelResourceService 和共享 ChangeSet 服务。在新目录生成归档、解压后核对
全部文件哈希，打开/关闭、重新发布模型、再次打开；源哈希/兼容报告和 GLB
字节保持一致。GLB SHA-256：
`085ee30060329f53e0f2baf6410a047c26bf5531d35c2be8dff59cd0c444c3cd`。
复制/重建仅在独立测试目录，不是新 Copilot 创作，也没有修改真实原项目。

结果：`artifacts/r7-editable-delivery-bY40Ry/result.json`。
执行使用本 Studio Electron 内置 Node 24.19.0 的无窗口 Node 模式：

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& 'D:/game-creator/node_modules/electron/dist/electron.exe' 'D:/game-creator/scripts/prepare-r7-editable-delivery.ts'
```

先用系统 Node 24.11.1 的尝试返回 ADAPTER_STALE，未通过；来源设置绑定
24.19.0，因此这是运行时版本差异，不绕过过期检查。使用匹配的 Studio 运行时
后 ready 且重建 GLB 完全一致。第一次尝试目录没有通过结果，不作为交付。

这仍是同机、生产服务层验证，不是用户操作桌面、独立 Windows 机器/账户或
独立 GPU 验收。没有运行生成接口或产生新素材费用。未签名游戏运行包与可编辑
项目是两个产物；运行包不能代替本归档。

## 下一步

### 2026-09-11 桌面候选包补充证据

实际 Studio 包已生成：
`artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-r7-delivery-20260911-win-x64.zip`，
SHA-256：`f3108e873f3bca557a0e0cc852e3873baf508efb0eb991595431712cc1c9033e`。
包内 `STUDIO-BUILD-MANIFEST.json` 记录构建时源码快照及产物哈希。
这是 dirty 工作树的本地测试候选，不是已提交或公开发布版本。
构建自检通过；清理 PATH 和独立 Studio 数据目录仍属于同机测试，
Codex 自检复用了本机已有登录，不能称为完全独立环境。

`scripts/check-r7-packaged-desktop.mjs` 直接启动包内 EXE，逐一验证 560 个
清单内文件哈希，用新的项目解压副本及 Studio 用户数据目录打开工程。
结果：`artifacts/r7-packaged-desktop-bIr5kF/result.json`。
确认实际 packaged main、窗口不抢焦点、场景模型加载、1732 三角形可编辑
recipe 文档打开、UV 标签页打开及共享材质名称控件可用，所有原始创作文件
哈希不变。四张截图已查看：场景与模型页显示带贴图信号灯；UV 截图尚未
选择部件，仅显示工作区入口提示；材质截图尚在加载预览，只证明控件打开。
不将这些截图算作 UV 岛操作、材质预览完成、修改保存或独立机器验收。

早期脚本在 inspector 初始化超时；修正暂停时的 Promise 等待后，下一次
因仍停在项目概览而等待场景超时。补上打开场景步骤后上述有限检查通过。
失败记录保留，未据此声称客户端本身无法启动。

1. 独立环境验证尚待具备可访问的 Windows x64 机器/VM，步骤和三份包哈希
   见 `docs/testing/P46-INDEPENDENT-ACCEPTANCE.md`；没有把同机新目录替代此项。
2. 汇总独立结果与限制后请求用户明确确认；不自动提交或发布 dirty 工作树。
3. 原看板源数据与下载副本同步为 22/25，本地构建通过。原 Sites 本次再次
   返回 NOT_FOUND，不能用新站替代，未声称线上已更新。

## 本次检查边界

最终修改后 `npm run check`：环境/许可证/安装锁/协议/UI 合同/格式/lint/
typecheck/P14/构建通过，P15 shell 在沙箱内 GPU 启动失败
（-1073741515 / ERR_ABORTED），命令退出 1；其后阶段未由该命令执行。
同一 P15 shell 正常桌面权限续跑通过，材质专项、新包检查与 P15 UI 通过，
但不宣称单次全仓检查全绿。无关阶段复用此前有效证据，不循环重跑。

Sites 包装构建脚本遇到本机 npm-prefix.js/npm-cli.js 路径缺失，使用项目原有
`npm run build` 成功；这不是线上发布成功。文档编号/22 项状态/下载镜像检查、
typecheck 通过。
