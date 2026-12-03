# R9 命令接入与依赖边界

状态：P58-01 已验收；适用五类 72 条生产命令。P56 调度与 P57 UI 切片已验收。本说明不增加 R9 业务范围；演练命令仅存在于隔离副本。

## 从哪里修改

| 职责                           | 当前入口                                                                 | 限制                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| 输入、结果、错误 DTO           | `studio/contracts/commands/`                                             | 只依赖契约；不得从实现推导传输类型或暴露底层句柄                                        |
| 类型化注册基础                 | `studio/commands/registry.ts`                                            | 只依赖契约；不拥有任务、事务或 UI 状态                                                  |
| 五类 handler 与参数校验        | `studio/commands/domains/`                                               | history、changesets、model-jobs、animation-queries、asset-jobs 各自负责；不回调总注册器 |
| 宿主端口组合与授权             | `studio/commands/host-contexts.ts`                                       | 权限由宿主注入；不得从命令参数接受凭据、审批主体或 Goal 身份                            |
| 事务、历史、提案、资产任务状态 | `studio/workspace/{transactions,history,changesets,asset-jobs}/index.ts` | 每种状态只有一个所有者；复用现有锁、审批、审计与恢复路径                                |
| 传输投影                       | Electron handler、MCP adapter                                            | 调用领域入口；使用共享 `command-result.ts` 错误映射；不复制业务分派                     |

例如现有 `history.undo`：`contracts/commands/history.ts` 声明空输入与 void 结果，`commands/domains/history.ts` 拒绝非空对象及非对象输入，再调用 `HistoryContext.undo()`。workspace 适配器持有事务锁并返回最新快照。领域 handler 不知道 Electron、MCP 或历史文件路径。该命令保持宿主专用；共享契约不代表自动公开给 MCP。

## 接入顺序

1. 明确责任领域、输入、结果、错误、权限和一个垂直验收场景。先确认是查询、提案还是已授权写入；修改必须走现有事务链。
2. 在该领域契约定义稳定语义 ID 和完整输入/结果映射；在领域 schema/解析器校验 unknown 输入、必填值与未知字段。任何取状态、coercion 或异步执行之前拒绝无效形状，不能先把 null 转成空对象。
3. 在对应领域注册表增加 typed handler，调用已有算法或显式服务端口。同步/异步结果要与注册模式一致。不能仅用类型断言掩盖返回值漂移，也不能把重计算放进桌面入口。
4. 只有新增端口能力才修改组合点。Electron/MCP 按明确白名单接入；保留 human/codex 主体区别、当前项目和 token 校验。写入继续验证 proposalHash，失败时保留结构化 code/message/details。
5. 增加或调整该命令的垂直行为测试：成功、参数拒绝、权限拒绝和真实状态效果。涉及事务/取消/持久化时再运行对应跨层回归。异步任务需要覆盖旧结果与新会话隔离。
6. 同步工具发现 schema、当前调用方和生成源，移除被替代入口。动画输入由 `node scripts/build-r9-animation-contracts.mjs` 生成，用 `--check` 验证生成一致性，不只修改产物。

R9 冻结清单仍是 72 条，不得为演练改写原始基线以掩盖遗漏。P58 演练使用隔离工作区，提交独立的增量清单与预算证据。实际生产变更限一个责任模块与最多一个注册点；公共契约改动也必须计入业务变更，不能冒充文档或生成物绕过预算。测试、文档、自动生成输出单列。三次演练通过前，不宣称所有扩展已经满足预算。

## 自动门禁

执行 `node scripts/check-r9-dependency-boundaries.mjs`。规则源为 `docs/refactoring/ROUND-09-DEPENDENCY-RULES.json`，报告包含规则、违规 import 链、源文件哈希及负例断言。匹配目录会自动覆盖新增文件，不依赖固定文件数量。规则变更须说明架构依据，禁止仅为绕过失败放宽允许列表。

- 契约只能依赖契约；注册基础只能依赖契约。
- 领域禁止引用宿主和总注册器，运行时传递依赖同样检查。
- 状态所有者不依赖 Electron、MCP 或命令层；历史存储依赖受限。
- 几何原语、资源读取、材质读取与基础 morph 解析不得反向耦合 authoring/场景组合。
- 四个已删除入口禁止恢复；新增运行时循环会失败。

检查解析 TS 相对路径、`@/` 别名、静态 import/export、字面量 import()/require() 和类型导入。类型引用参与依赖规则，但不参与运行时循环。受约束模块中无法解析的本地路径和计算型导入会失败；重导出不能隐藏运行时间接越界。门禁当前包含 26 条规则和 31 项断言，覆盖故意越界及合法类型环。

冻结四组以外原有 root-motion 三文件循环暂不整改；只允许其原有四条边，不能借此扩大循环。P56/P57 已补充计算模块与四个 UI 切片的边界规则。扫描不证明没有死代码，也不代替 worker/spawn 路径、IPC/MCP 注册、构建和资源加载检查；范围外 CSS 等未解析导入单独报告。

常用定向检查：`node scripts/check-r9-command-maps.mjs`、`node scripts/check-r9-command-errors.mjs`、对应领域 `check-r9-*-domain.mjs`、`node node_modules/typescript/bin/tsc --noEmit`，以及改动文件 lint/format。宿主权限变化运行 `check-r9-host-boundaries.mjs`。避免无关全仓回归；结项仍以 `ROUND-09-VALIDATION.json` 的完整固定集合为准。

## 已验证的查询扩展路径

P58-01 在隔离副本中增加 model.build.limits：领域 handler、该领域 DTO 和工具 schema 共 3 个文件，一个领域与一个注册点。MODEL_JOB_TOOLS 同时拥有描述、schema 和 annotations，MCP 不再按命令名称判断只读提示。现有 Studio snapshot 自动发现命令，preload/IPC 与 MCP 调用无需额外分派分支。

重跑：node scripts/check-r9-command-extension.mjs。真实 Studio/MCP、参数拒绝、只读效果、关闭项目拒绝、原项目文件与原源码不变均有断言；产物记录实际差异和类型检查。证据 artifacts/r9-p58-command-extension-acceptance.json。该命令不进入生产，领域冻结基线仍为 72 条。
