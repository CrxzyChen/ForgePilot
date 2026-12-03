# P38 Copilot 模型目录开发记录

状态：开发中，未验收；真实 `gpt-6-astra / medium` 验证 NOT_RUN。

本次按 OpenAI Docs 技能读取官方 App Server 文档，并核对仓库绑定的
`ModelListParams` / `ModelListResponse`；未修改生成协议或升级 Codex。
参考：https://learn.chatgpt.com/docs/app-server#list-models-modellist

## 完整分页基础

生产 `CodexAppServerClient.listAllModels()` 已接入进程管理器的目录刷新路径。
通过 `model/list` 请求 `includeHidden: true`、每页 100；仅完整读取后返回目录。
上限 20 页、累计 2000 条（含重复项）、总计 30 秒；循环游标、冲突重复 ID、
非法页、超限、超时及后续页失败均报错，不把半份目录当作成功。
相同 ID 的完全一致条目去重，保留返回元数据；底层单页接口仍保留。

`node scripts/check-p38-codex-model-catalog.ts` 协议夹具通过：两页读取、隐藏项、
去重、空目录、冲突/循环/页数/条数/超时及第二页失败。可用命令为
`npm run check:p38:copilot-catalog`。这只是目录分页门禁，不是 P38-06～10 总验收。

仍需补齐：完整目录状态/时间/来源、账号及连接代次隔离、单飞与刷新入口、
可见性呈现、失效选择不静默替换、原子推理档位、附件能力、轮次冻结与恢复、
实际 Electron 以及真实账号验证。当前管理器仍有旧选择策略，不声称已符合全部合同。
修改后全量回归待阶段性收口执行；不得用此前包验证本次源码。

## 模型选择规则增量

`setModel` 改为单次状态更新模型与推理档位：保留合法旧档位，否则采用
经支持列表验证的默认值；空支持列表内部使用空选择，turn/start 传 null。
拒绝缺失/歧义模型和非空列表中的非法默认值；`setReasoningEffort` 不再允许
未选中模型时写任意值。新增状态提示字段，界面呈现尚未接入。
`check:p38:copilot-catalog` 同时执行分页和选择规则，包含未来未知但合法档位，
不硬编码固定档位集合。规则测试、typecheck 和 lint（91023 exit 0）通过。

局限：刷新路径仍有旧选择策略，刷新与显式切换尚未统一；界面禁用/调整提示、
真实 manager 请求拦截、附件能力及每轮参数冻结未验收。不得将本次规则测试
当作完整模型控制交付。真实 Astra / medium 会话仍 NOT_RUN。

## 刷新选择与轮次边界增量

刷新路径现复用选择规则：旧模型消失时保留其 ID 和不可用提示，不静默
换为默认模型；提交前校验该组合。仅首次没有偏好时采用接口默认/首项。
`startTurn` 在 Goal 异步准备前冻结 model/effort，实际请求使用该快照。

分页/选择规则测试、typecheck 和 lint 通过。`check-p32-progress-sync.ts`
改用带完整游标字段的两页模型夹具，实际进程管理器收到合法两项；切换档位、
非法强度拒绝，以及恢复暂停 Goal 期间切换模型后的请求参数均有断言并通过。
首次竞态测试因 Goal 为 active 未执行准备分支而失败；补明确 paused 通知与
状态断言后重跑通过，未降低参数断言。生产管理器/协议响应夹具，不是实际账号。

尚缺 catalogRevision、账号/连接失效、持久化、历史恢复/自动重试完整语义、
附件兼容、界面呈现与真实账号验证；暂不增加产品验收计数。

## 目录请求隔离与状态增量

管理器增加目录 epoch/revision、完整模型元数据、fetchedAt、来源和
loading/fresh/stale/error/unauthenticated/empty 状态。同代次并发刷新
复用请求；失败保留同代次完整目录与原读取时间。退出、关闭、重连启动和
账号重读前失效旧请求，旧连接/代次响应不发布。账号确认期间先禁用账号状态，
防止拿旧身份启动另一轮目录读取。提供管理器刷新方法，IPC/菜单尚未接线。

真实管理器搭配协议夹具验证失败保留缓存、单飞、读取中退出及晚到响应隔离，
`check-p32-progress-sync.ts` 通过；分页/选择规则同样通过。
typecheck/lint（50049 exit 0）通过；随后增加账号确认期间的空身份保护并重跑
管理器和目录专项通过。尚未完成账号切换全矩阵、60 秒刷新触发、提供商验证、
界面和实际账号；不声称 P38-06/07 已验收。

## 刷新接口与缓存策略增量

新增受限 IPC `studio:codex:refresh-models` 和 preload `codex.refreshModels`，
参数仅 `manual` / `if-stale`；管理器拒绝其他值。手动重新读取不跳过缓存，
过期刷新在 60 秒边界触发，错误或时钟回退也重新读取，仍复用进行中请求。
`getState` 对超时目录显示 stale，不伪造上游更新时间或强制上游缓存失效。
规则测试覆盖 59,999/60,000ms 边界、手动、失败、时钟回退；实际管理器验证
新鲜缓存不发请求。目录专项、管理器专项、typecheck/lint（96315 exit 0）及
Studio UI 静态合同通过。本次未修改渲染界面；菜单首次读取/再次展开与窗口
前台触发尚未接线，实际 Electron 刷新交互和修改后的全量回归仍待执行。

## Composer 界面增量

按 maintain-studio-ui 与 Midnight Workshop 技能复用现有紧凑表单、主题 tokens；
模型/推理选择常驻 Composer，首次聚焦模型读取目录，后续打开和窗口前台
按过期策略刷新，显示不可用项、空档位、调整/错误提示和读取时间。
新增目录详情、手动重新读取与缓存限制说明。未改全局视觉系统。

首次 P15（31971）失败：新增控件把 Plan 详情压到 54px，未通过原 >60px
断言。改默认单行后 P15（99679）exit 0，日志
`artifacts/r6-p38-catalog-ui-v2.log`；主 Agent 查看
`artifacts/p32-plan-status-ui-8yBsOo/stop-failure.png`，右侧边界和 Plan 已恢复。
该图是未登录模型目录夹具，不是长模型名/真实账号完整交互验收。

随后将目录详情改为不占布局高度的弹出层，支持 Escape/外部点击关闭，
新增真实 Electron 高度不变、边界和键盘断言。此后改动尚待门禁结果；
正在准备完整回归，不以 v2 截图证明新弹层已通过。

弹层静态检查发现容器键盘监听违反可访问性规则，55929 和完整回归 89945
均因该 lint 错误失败，未进入新弹层验收。补 group 角色仍不符合交互元素规范，
最终改为受控件范围约束的文档 Escape 监听，并在卸载时清理；不伪造可点击容器
角色。随后 lint 通过，继续重跑完整回归；原失败日志保留。

完整回归 55011 exit 1：新版 P15 弹层检查通过，后续 P19 旧源码定位断言
仍在 Workbench 查找已移出的 setReasoningEffort。现检查 Workbench 挂载及
独立组件真实调用，P19 单项重跑通过。P15 证据目录
`artifacts/p32-plan-status-ui-YEKCEq`；主 Agent 查看 model-controls.png，
控件均 9px/26px 且位于面板内，弹层高度稳定、边界和 Escape 通过。
截图发现目录 summary 使用默认白色焦点框，现补 --accent focus-visible
及真实计算样式断言，修改后仍待完整回归，未宣称最终 UI 验收。

另核对 Composer 当前附件只是文本上下文，不是结构化图片输入；P38-08
仍需真实输入类型与能力校验，不以文本路径或模型目录存在冒充图片兼容。

完整回归 60018 已结束，exit 0；日志 `artifacts/r6-p38-catalog-full-v3.log`。
P15 的 `artifacts/p32-plan-status-ui-7iMQzK/model-controls.json` 验证了
控件尺寸、弹层边界/高度不变、Escape 和青色键盘焦点。实际 ZIP 解压安装、
便携卸载与用户数据保留检查通过。测试包 SHA-256：
`5ec96f14f96807329296a165fe3725b616186a66974667d427046af40acf1a74`；
源码内容 SHA-256：`b18154eb96443bd6651ce8b0593d20e7767e686806b30ec75453fb1b08d126b6`。
源码仍为 dirty 开发工作区，不作为 P40 干净源码交付。
真实 Astra / medium 会话、完整 P38 和负责人验收仍未通过，产品计数保持 20/40。

下一处已确认差距：retryTurn 直接读取当前选择，尚未绑定原轮次配置；
历史恢复覆盖模型且忽略服务端配置。需保存并验证每轮请求快照，不能将
目录/UI 门禁通过等同于重试、恢复及 Goal 全链路已验证。

后续已补请求快照 `{model, effort, catalogRevision}`，早于异步 Goal 准备捕获，
存入实际 turn/started 与 RPC 返回路径。retryTurn 使用原快照并重新校验当前目录，
不覆盖下一轮选择；来源不明的自动/历史轮次以 null 标记并拒绝假定配置重试。
这只是请求值记录，不宣称服务端确认有效配置，也尚未实现跨重启持久化。
新增真实进程管理器协议夹具：Goal 准备期间切换、刷新后目录版本递增、
原配置重试、下一轮新配置、自动轮次未知来源。`check:p32:progress`、
`check:p38:copilot-catalog` 与 lint 已通过；不把这次改动归入此前 60018
完整回归覆盖范围，历史恢复、账号隔离的剩余竞态及真实 Astra 验证继续待办。

提交隔离补充：异步 Goal 准备前建立单个提交令牌，固定连接代次、目录账号代次、
项目、会话与权限；每次异步返回后校验归属。账号失效会撤销令牌，旧请求的
finally 不会清除后来请求的上下文。重复提交在准备阶段即拒绝，不等 turn/started。
隔离进程管理器夹具已验证：准备中重复提交、退出账号后释放延迟 Goal 响应
（没有 turn/start）、已发送请求在权限改变后返回（不覆写当前 activeTurn）。
后者不宣称已取消服务端执行，取消仍是独立操作；也不代表账号启动/历史恢复
全部竞态已处理。`check:p32:progress`、typecheck、lint 均 exit 0。

历史恢复与初始登录隔离：已移除 ensureProjectThread 的“任何恢复错误都新建
会话”回退，错误明确保留原会话；账号启动读取、模型刷新后、会话恢复后及
MCP 状态读取后增加账号代次/连接/项目/会话请求归属校验。失效响应不绑定
MCP、不改写 codex-session.json、不重新带入退出前账号。
新增 `check-p38-copilot-resume-isolation.ts`，覆盖 required MCP 恢复失败、
退出账号后迟到的 resume、退出账号后迟到的初始 account/read；真实管理器配
协议夹具，无真实账号请求。首次因技能列表夹具缺 data 失败，补齐初始化响应后
三项通过；已纳入 check:p38:copilot-catalog。P32 progress、该目录门禁、
typecheck、lint 均通过。恢复返回 model/provider/effort 的对账仍待实现，
不将本次错误处理与隔离改动标为完整恢复验收。

提交快照、重试绑定与恢复隔离后的完整回归：50814 exit 0，日志
`artifacts/r6-p38-turn-resume-full.log`。包含原生 Player 29 项、2D/3D/Tank
各 100 次确定性运行、真实 ZIP 解压运行、便携卸载及用户数据保留。
测试包 SHA-256：`2c70f253fdb46064274e4dc79298609b6d55362e8de9e8f32102edb036c63d0f`；
源码内容 SHA-256：`ebebbca0fe0c782b8c74e673b030950f5c7f00f808adefccbb717cca0c82f930`，
1679 个源码文件，dirty=true。仍非 P40 干净源码交付。
同期 `check:p38:knowledge` 和 `check:p38:context`（33976）均 exit 0。
完整回归不代替 P38 整体验收：服务端模型配置对账、会话偏好持久化、
全局默认与当前选择分离、图片附件兼容、真实 Astra / medium 仍待完成。

服务端会话配置对账增量：新建/恢复返回经独立模块校验 thread ID、model、
modelProvider 和 reasoningEffort，供应商必须明确为 openai，不凭模型名推断。
历史恢复不再发送当前 model 覆盖值。threadConfiguration 单独保存服务端返回值；
null 强度仍记录为 null，下一轮需要目录默认值时明确说明。目录不支持的恢复
模型/档位保留并提示，提交验证拒绝，不静默切换。账号代次失效也撤销待完成的
会话创建/切换请求编号，迟到结果不再重新绑定。
新增 `check-p38-copilot-thread-configuration.ts`；管理器恢复测试增加真实请求
参数不覆盖、返回值采用与非 OpenAI 拒绝。P32 progress、P38 catalog、typecheck、
lint 均通过；这些测试使用协议夹具，不是 Astra 真实账号会话。
本增量晚于 50814，尚未纳入新的完整回归。会话选择持久化、全局设置覆盖、
账号刷新时已存在会话的重新对账和界面本轮/下一轮显示仍需继续完成。

会话偏好增量：`.aigame/local/copilot-preferences/<thread-id-sha256>.json`
独立保存下一轮选择与最后确认的服务端基线，使用工作区写锁、原子替换、路径
链接检查和 4 KiB 读取上限。记录不包含凭据；不同项目/会话不共享。恢复时重新
验证当前目录，服务端基线发生变化则采用服务端并明确说明；损坏偏好不覆盖
服务端配置。新增持久化、隔离、错误输入不覆盖、超限拒绝及管理器重开读取测试。

全局 reasoningEffort 改为新会话初始偏好，打开项目后的 applyAgentSettings
不再直接改当前强度。新建会话从目录默认模型与初始强度生成参数；修改全局
默认不影响已有会话，P32 真实管理器夹具已断言。账号刷新使已确认配置失效时，
ensureProjectThread 不再因为已有 threadId 就跳过恢复，提交入口要求当前会话
配置已经确认；这一新增刷新分支仍需延迟响应专项用例。

P38 catalog（含偏好/恢复）、P32 progress、typecheck 与 lint 已通过此前偏好
主体改动；最后的刷新确认门槛加入后 P38/P32 再次通过。尚未执行本批新完整
回归，不更新产品完成数。真实账号、隐藏模型完整交互、图片输入和本轮/下一轮
UI 仍未验收。

已有会话账号刷新专项用例已补：通过真实管理器的 account/updated 通知，
在第二次 resume 延迟期间确认提交被拒绝；响应确认后实际 turn/start 可继续。
另一用例在延迟恢复期间 logout，响应释放后账号和 threadConfiguration 保持空。
测试初次 lint 因 this 别名失败，改为捕获 events 属性后 lint 与专项均通过。

## 真实 Astra 配置验证：目标未出现在目录中

新增手动入口 `node scripts/check-p38-live-copilot-models.ts --live`，使用生产
CodexProcessManager 与 Studio 自有 0.152.1 sidecar，独立临时项目、只读 Ask、
关闭 Studio Engine MCP/项目 Skills，明确不计建模闭环或 Electron UI 验收。
记录白名单目录信息、源文件哈希、实际请求（若发生），不输出账号身份/凭据。
请求观察器的有意方法捕获需要显式 this 绑定；限定行说明后 lint 通过。

首次 92591 exit 1，证据 `artifacts/p38-live-astra-HDO60I/live-model-evidence.json`；
已取得 8 项完整目录，未发送 turn/start，但未记录具体目标检查原因。
补足脱敏目录诊断后第二次 98749 exit 1，证据
`artifacts/p38-live-astra-IPgQyU/live-model-evidence.json`：2026-09-08T04:36:42.303Z
当前 ChatGPT 登录连接、OpenAI 会话确认、目录 fresh，共 8 项（含隐藏项），
其中无 gpt-6-astra。可见项为 gpt-5.6-sol/terra/luna、gpt-5.5、gpt-5.4-mini、
gpt-5.3-codex-spark；隐藏项为 gpt-reserve、codex-auto-review。
targetCheck.found=false，mediumSupported=false 是目标缺失的派生结果，不能
解释为 Astra 不支持 medium。两次均无 actualRequest/turnId，未使用备用模型。

因此真实目录读取已执行，但负责人指定的 Astra / medium 真实轮次仍 NOT_RUN。
仅此连接/sidecar 的返回事实，不推断该账号在其他产品或最新版本中的可用性。
不自动升级 sidecar、不清删模型缓存、不替换指定模型；先继续其他 R6 工作，
目标可用性需要后续核实或负责人明确改变约束。产品验收数保持 20/40。

只读来源排查补充：未设置 CODEX_HOME 覆盖；用户 config.toml 中未发现
model_catalog_json/model_provider/profile 的直接赋值。未读取 auth.json 或密钥。
本机 models_cache.json 白名单元数据为 client_version=0.153.4、
fetched_at=2026-09-08T04:36:57.371886700Z、9 项，包含 gpt-6-astra。
这与 Studio 0.152.1 的真实 8 项响应不同，说明需要核实客户端版本因素，
不能据前述响应断言账号在所有客户端都无 Astra。未删除/修改该缓存。
已向负责人提出允许升级 Studio 到 0.153.4 并重生协议/回归的选择，当前待回复；
未执行升级，也不宣称升级必定恢复可用性。等待期间可继续其他 R6 验证。

## 2026-09-08 — 明确授权的 Codex 0.153.4 升级（进行中）

负责人回复“允许升级并验证 Astra”，覆盖上节待回复状态，仅授权精确版本
0.153.4。同步包、解析器、打包元数据、协议与第三方声明，不使用全局 CLI
替代 Studio 自有 sidecar。协议生成子进程也设置 windowsHide，避免抢焦点。
已从 rust-v0.153.4 标签逐项读取 LICENSE / NOTICE，与现有 vendored 文件
规范化换行后完全一致，SHA-256 分别为
d17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc 和
9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915。
升级后的真实目录、Astra / medium 请求与打包回归尚未验证，不能提前计通过。

升级结果补充：npm 精确版本安装 exit 0；706 个生成协议文件同步及逐字比对
通过，typecheck exit 0。协议新增 Thread.model / reasoningEffort 仅表示会话
配置，不能冒充逐轮执行遥测。目录/选择/会话偏好/恢复专项 exit 0，编排专项
25878 exit 0（artifacts/r6-p38-upgrade-orchestration.log）。

真实账号 smoke 34725 exit 0：
`artifacts/p38-live-astra-bH2Pmk/live-model-evidence.json`，Studio 自有 0.153.4
返回 fresh、完整 9 项目录，包含 gpt-6-astra 及 medium。实际 turn/start
发送 gpt-6-astra / medium，只读 Ask，无引擎工具调用，轮次 completed 且有文本
回复，requestSelection 一致，没有备用模型。仅证明该 Studio 连接下的真实
目录与请求成功，不等于真实 Electron 操作验收、建模 MCP 或游戏独立创作通过。
Electron/全量检查及新版打包回归待完成，产品计数仍为 20/40。

最终回归：首次完整检查在本地看板文档下载副本一致性检查失败；同步
`sync-round06-board-docs.ts` 后，24050 exit 0，日志
`artifacts/r6-p38-codex-01534-full-v2.log`。通过协议、UI 合同、格式、lint、
typecheck、P14–P21 对应门禁、真实 Electron、29 项原生 Player 测试、
10 项纹理像素断言、2D/3D/Tank 各 100 次确定性运行以及 ZIP 解压安装回归。
安装包内 cleanGate 确认 Codex ready / 0.153.4 / ChatGPT account / 项目会话，
脚本运行和独立 Player 正常；便携卸载保留用户数据。

产物 `artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`：
SHA-256 `249a4d8b5affee63ebbc707bf0abecc813e029cec9ae3dbc522a525b6a763f5a`；
源内容 SHA-256 `42741399abb9e22d8284d2a41f294febef6dcdc1cf1d61575a4d2bd700bee96a`，
1689 文件，dirty=true。该包是测试通过的工作区产物，不冒充 P40 干净源码发布。
以上证据绑定冻结代码；本段是测试结束后补记，不包含在上述产物源快照中。
本次精确升级与 Astra / medium 连通验证已完成，R6 Goal 继续保持 active，
P38–P40 未完成项及 20/40 计数不因该专项通过而提前修改。
