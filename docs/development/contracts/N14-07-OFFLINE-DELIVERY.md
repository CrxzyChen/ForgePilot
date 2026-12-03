# N14-07 · 完整游戏离线交付

2026-11-16 冻结。用户“继续推荐1407”按继续推进 N14-07 执行；局部打包和独立运行属于本项验收，不包含安装、签名或发布。90 项任务、270 条原验收原文和既有失败保持，外围扩展暂停。

## 有界合同与状态归属

| 所有者 | 职责及权威状态 | 边界 |
| --- | --- | --- |
| 项目／DocumentSession | 保存的场景、玩法、动画、UI、字体、输入绑定及构建版本；草稿／baseHash／文档代际 | 构建仅使用明确交接的保存源，不把预览状态或存档写回源 |
| Compiler／Resources | 从入口及场景目录生成同修订资源闭包、校验内容身份 | 不持有构建输出、GPU 状态或游戏存档 |
| Build | profile、目标、Player 身份、闭包复制、输出／归档／回执生命周期 | 完整输出和最后来源校验成功才发布报告；失败仅退休本次输出，沿用唯一 selectedOutput owner |
| Player／Application／Runtime | 相同 Runtime 的独立启动与场景、行为、游戏状态、存读档流程 | 不依赖 Studio、Node、源目录或编译器；不另造发行 Runtime |
| Servers／Platform | 沿用既有资源、渲染、文本、Storage 和设备／文件端口 | Build 不接管运行状态；Platform 不解释场景或发行策略 |

身份分为源修订、目标 Player 哈希、profile、完整 payload 文件哈希／reproducibleCoreHash，以及每次 buildId 和 ZIP 哈希。相同目标／工具／profile／保存源重建必须具有相同 payload 内容身份；不同 profile 的可执行文件名、README 和诊断闭包可以不同。每次 buildId、内嵌报告、ZIP 的执行身份不要求相同，不得删除不稳定的实际 payload 来伪造可复现。运行存档必须留在各包的运行数据位置，不能被下一次打包当作源。

本项样板在已完成的角色、UI、场景交接和保存源上，通过真实 Studio 文档编辑／保存形成可操作游戏：明确输入、收集目标、场景切换、角色动画、项目字体 HUD、保存后退出及新进程读档。Development／Release 来自同一确认源；受支持 Windows、Ubuntu、macOS 使用各自原生 Player。解包目录不得含项目源，运行环境移除开发工具路径，并使构建源路径不可用。语义输入重放用于功能验证，不替代实体输入或性能资格。

## 实施及验收顺序

1. 冻结 2688 个 native、1638 个 host 源和原检查／计划；原三条验收 A1–A3 不改。
2. 核查已有构建、资源闭包、版本／目标、排除项、来源守卫和回执发布顺序；以真实失败证明需要修改的实现，清退被替换路径。
3. 实际 Studio 编辑、保存、Development／Release 导出；记录确认源、源文件哈希、普通预览与各输出报告。保存源复制到新位置重建，比较 payload 内容身份。
4. 三桌面解包独立运行：输入与目标、切场景、角色动画和文字、保存、正常退出、新进程读档、再次退出；分别验证普通 Studio 服务路径。完整非 Windows Electron 制作操作不从服务证据推定。
5. 原构建失败／重试检查、依赖门禁和受影响检查；原 native 不变时仅在每个文件哈希相等后复用完整 Rust 1873 PASS／225 ignored。保留 TS4、Workbench lint3、Control2/3、SDK／组合及 R17 原失败。

实施前证据：`artifacts/engine-product/N14/07-offline-delivery/`。冻结时 IMPLEMENTING；最终原 A1–A3 结果见下节。N13／CA／Web 缺口、SDK／环境 NOT_RUN、签名发行、性能和设备资格独立。

修改前补充冻结：实际 Development 构建把 `tests/.env`、`tests/nested/.ai/config.json`、`replays/.aigame/private.json` 三份合成私有标记打入 ZIP，见 `diagnostics-before-01/failure.json`。诊断复制应排除已有声明的私有类别，并拒绝其他符号链接／特殊文件，失败沿原输出 owner 退休；不更改 256 KiB 报告预算、正常 JSON／重放／Development 测试源码内容。报告中 TypeScript 排除项须明确 Development 诊断源码例外，不能宣称其已被全部排除。保留原成功内容及失败语义，不引入第二归档实现。

## 有界验收结果

原A1–A3全部PASS；[验收](../../../artifacts/engine-product/N14/07-offline-delivery/acceptance.json)与[保全](../../../artifacts/engine-product/N14/07-offline-delivery/preservation.json)绑定最终来源。三桌面每端Development/Release各两条保存/新进程恢复，加普通Studio两条，共18条；同profile重建文件哈希与core一致，buildId/ZIP身份独立。Windows实际Electron三组制作/导出/预览，以及独立解包Player鼠标收集、键盘目标/动画、默认存档位置、退出再启动读档另有证据。样板瞬时动作消费inputEvents，持续输入仍用readInput；UI Space焦点语义保持，动画另用X。

Development合成私有文件复现前失败、修复后排除；三端正常诊断与原链接拒绝各7项通过。原失败构建/清理/同service重试10/10，来源交接21组通过。1542份原检查逐字保全；native未变，完整Rust1873/225ignored按原2491输入复用。TS4及旧失败保持；P64-02文档声明比较冻结前后同为2/3，不能记为全门禁通过，实际依赖和层级门禁PASS。

N14十项的有界功能主线完成，不等于完整产品/全平台GUI/性能/设备/签名发行完成。N09-01保持NOT_STARTED，仅作计划要求的未完成审阅游标，不自动启动。外围扩展继续暂停。
