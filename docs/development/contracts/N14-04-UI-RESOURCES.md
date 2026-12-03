# N14-04 游戏UI与项目资源一致

2026-11-15，实施前冻结。有界合同与原失败见 `artifacts/engine-product/N14/04-ui-resources/baseline.json`；2685 native/1626 host及14050份快照来自N14-03完成源。原90任务/270条条件及全部旧测试不改；A1/A2/A3须取得实际制作、普通运行和资源退休证据后再提升。

## 合同与状态归属

- 显式选择既有 `game-project/10`、`native-ui-catalog/6`、`native-ui-document/2` 和 `text-font-set/1`。不自动升级旧项目。catalog/5及固定引擎字体、原拒绝和预算保持；本轮不新增字体格式、TTS、辅助编辑或平台端口。
- 项目源持字体路径/hash/字节数/face index/variation/fallback/language/direction/features、文档/组件/样式和动作/状态绑定。DocumentSession持唯一草稿、撤销重做、保存来源与外部冲突；独立编辑器只持选择、未提交表单和派生预览，不持游戏状态。
- Compiler复用项目字体与catalog准入，核对文档/清单/目录/字体/图像完整来源。字体沿原1–16份、单份32MiB、总64MiB；UI文档单份4MiB/目录64份及总16MiB、节点4096、文字和原更小预算保持。取消或资源修订必须退休旧token，禁止静默改用系统字体。
- 独立UI Host组合UI与Text：UI持保留布局、裁剪和局部交互；Text持不可变字体、排版和CPU字形缓存。项目字体预览通过显式 `native-ui-project-fonts/1` 冷装载和 `native-ui-project-raster/1` 派生输出接入原会话，分段传送字体，不在UI/Text中读取平台文件。原8MiB协议帧不扩容；单字体段最多256KiB，单次字形alpha最多2MiB，字形/画布驻留仍服从原32MiB/2048项及256MiB画布限制。预览字形使用2倍采样，逻辑布局与原生Text同源；不把跨平台抗锯齿差异当排版合同变化。
- Presentation消费已校验的原生文字布局/字形及资源身份，不以浏览器重新测量项目字体。Rendering Server仍持普通Player图集/GPU上传，Platform仅提供设备和文件I/O事实；本轮不移动其状态。旧固定字体路径保持既有版本语义；清退新选择下硬编码固定字体的拒绝/替代分支。
- 草稿预览可以展示点击/焦点，但不得启动World、执行System/SDK动作、读写玩法组件或以假状态代验游戏。绑定源沿原编辑/事务保存；Runtime在普通游戏会话按权限消费语义动作并提交UI状态，Interaction持呈现身份及路由，游戏暂停仍沿N14-10。

## 实施和验收顺序

1. 复现catalog/6独立编辑拒绝；先补冷字体准入、原生UI/Text组合及资源取消/替换合同，保留旧协议负例。
2. 接独立编辑器的项目字体显示与可发现的catalog/动作/状态源编辑；沿现有层级、组件、响应式、样式、草稿与保存链，不新增第二套文档状态或玩法模拟。
3. 从普通Studio制作入口完成UI、组件复用、项目字体选择、动作/状态绑定，撤销/重做、保存、外部冲突和重开；点击普通游戏按钮触发玩法并更新HUD。验证独立预览不改变游戏状态。
4. 同一保存源在独立编辑、普通Player/Studio及有界导出包核对字体身份、换行/布局与资源闭包；旧catalog/5另行回归。三桌面按实际来源/构建绑定，完整GUI制作与普通服务运行分别记账。
5. 验证字体/图像变化、旧token、取消、失败和退出退休，原断言/失败保持；完成后同步架构、唯一计划、Checklist和镜像，列出实际被替换路径。

外围扩展保持PAUSED_BY_OWNER。N13/CA/Web未实现代码、SDK/设备/环境NOT_RUN、原TS4/Control预算/Workbench lint3、冻结SDK、GPU/静态矩阵/历史来源证明、未归因刷新超时和225 ignored独立保留。性能、最低配置/实体输入/听音、长时和完整发行资格不由本轮功能验收提升。

## 实施结果与清退

2026-11-15完成上述有界合同，原A1/A2/A3均取得实际证据。唯一计划修订137转入N14-05；[验收记录](../../../artifacts/engine-product/N14/04-ui-resources/acceptance.json)和[原断言保留审计](../../../artifacts/engine-product/N14/04-ui-resources/preservation.json)绑定2687份native、1631份host输入。

| 落点 | 实际职责和状态 | 被替换路径 |
| --- | --- | --- |
| `studio/compiler/native-ui-project-source.ts`、`native-ui-authoring-source.ts`、`native-ui-catalog.ts` | Compiler持品牌化冷源闭包；复用现有字体准入，最终同步复核字体、文档、manifest/catalog和资源元数据；catalog/6头部校验共享 | 独立编辑仅接受catalog/5的分支、catalog/6重复头部校验 |
| `crates/ui-host/src/bin/ui_runtime_v2/project_fonts.rs`、`protocol.rs` | UI Host组合原Text字体/排版/CPU缓存与UI布局；显式`open_project`和`native-ui-project-paint/1`，分段冷装载，不读项目文件、不运行World | 项目字体选择下强制固定引擎字面的路径；旧`open`和固定字体合同保留 |
| `studio/runtime-host/native-ui-host-v2.ts`、`native-ui-session-owner-v2.ts` | 原单会话owner持序号、发布确认、token、取消和退休；新增选入沿同一所有权链 | 不增加另一套进程或会话状态 |
| `studio/resource-validation/native-ui-project-raster.ts`、`native-ui-publication-transition-v2.ts` | 校验有界alpha、位置、成员和字体身份；项目布局版本只能由显式选择准入；非法发布不提交 | 不放宽旧布局/绘制协议、预算、原子负例 |
| `studio/electron/renderer/native-ui-project-glyphs.ts`、`native-ui-surface-v2.ts` | Presentation消费Text生成的布局/alpha；租约覆盖保留行和待绘制帧；不加载或重新测量字体 | catalog/6沿Chromium FontFace重新排版的依赖；catalog/5原路径继续存在 |
| `NativeUiDocumentEditor.tsx`、`Workbench.tsx` | 显示项目字体和绑定数量，入口打开既有catalog源编辑器；DocumentSession仍持唯一草稿/历史/保存/冲突 | 不创建第二套catalog草稿或编辑器玩法状态 |

项目字体variation、language等和动作/状态绑定通过现有源码编辑器修改，保存后显式重新预览；没有宣称自动监听字体文件或提供全图形化字体管理器。独立预览只产生局部焦点/命中，实际动作通过普通游戏的Interaction→Runtime提交，HUD来自已提交状态。Rendering的GPU图集和Platform设备/文件I/O所有者未改。

## 验收与独立范围

- Windows真实Electron完成7组制作流程：项目字体预览、撤销/重做/保存、层级/共享样式/组件抽取复用、catalog字体及绑定编辑、外部冲突、响应式/150%缩放/重开、普通Studio启动和退休。960宽界面与稳定原生画布已截图复核。
- 相同58份保存源在Windows、Ubuntu、macOS每端执行普通Player和Studio NativePreview：字体身份、换行、布局、导出暂存资源闭包一致；有界诊断触摸进入真实UI命中，按钮驱动玩法提交`Collected 2`，退出后字形/GPU/进程退休。该注入不作为实体触摸设备验收。每端另执行原2D/3D四条普通路径及四条拒绝。
- 三端各6组新资源/会话合同与11个原生UI用例通过；本机原UI六组41项通过。完整Rust为1871通过、0失败、225原ignored；原261项库覆盖和Runtime376项保留。1524份既有检查文件及protocol原内嵌测试逐字未改。
- 当前分层门禁和ADR0029合同/Compiler/Host/Presentation/guard通过。组合门禁3/4，原C4仍因冻结SDK声明不匹配失败；历史P64静态矩阵仍2/3。TS仍原4项、Workbench lint仍原3项，原Control预算/冻结SDK/GPU/来源证明/刷新超时未改判。
- 初次测试驱动定位、等待截图、窗口ID和远端环境加载失败保留在独立attempt中，不能视为通过。最终证据以验收记录列出的路径为准。

N14-05调试、06恢复、07完整发行后续验收；完整Linux/macOS Electron制作未由服务路径代验。N13-02/08/09/11、CA02实体手柄、Web和其他代码缺口及环境NOT_RUN保持原状态。外围暂停，性能、最低配置、长时和实体设备资格继续独立。
