# N14-02 完整资源与角色动画制作

2026-11-15，已完成Windows有界验收（修订127）。先复现当前故障，复用已有格式、预算及原生消费者；原条件A1/A2/A3和旧失败不改。冻结目录：`artifacts/engine-product/N14/02-character-authoring/`。外围扩展暂停；N14-08→09→10按既有依赖另行推进，性能与设备资格独立。

## 有界合同与状态归属

- 输入沿用冻结完整人物：GLB 16,327,284字节，SHA256 `cc4e42a60a56d906b4eb111520065d0e2beccff964f56e2d186efbb7e7164edf`；9部件、全部几何/骨骼/贴图sampler及4clips保留。只在隔离测试项目采用，原项目及候选源不修改；不能缩减模型或用空场景代验。
- 制作源、导入身份与审阅版本归创作事务；候选检查→ChangeSet预览→批准→原子安装→发布→场景绑定沿现有普通入口，保持来源/hash/身份校验、取消与回退。审批只授权已审阅版本，失败不留下半安装资源。
- Compiler只消费保存来源，校验版本、资源目录/绑定闭包及项目/目标设备预算；Resources持CPU数据/租约，Animation持采样，Rendering持GPU实例/代际，Runtime持唯一角色逻辑时钟及场景状态。Studio预览为派生输出；Host只持有界准备任务、进程及退休。
- 已有snapshot2.0、模型源1.2、sampler及项目资源预算不重新设计；旧格式、默认预算、16操作/原字节预算和拒绝断言保持。若需贯通已有大动画制作profile，只能由Host在真实来源准入后选择固定档位（现有2GiB/180秒），不得从任务/项目payload接收堆大小、进程参数或任意超时；普通512MiB/30秒不升级。任务和实际worker必须使用一致的已准入档位；更小剩余期限有效，取消须等待child关闭并清理scratch。
- N14-01来源交接继续用于普通运行/重启/构建；动画资源准备不接收未确认草稿，不另建运行世界。新能力不隐式升级现有项目manifest，明确所选animation/catalog版本。

## 实施与验收顺序

1. 用原完整人物和原检查复现当前剩余失败，冻结代码/工具/来源与原断言。区分旧4MiB限制、512MiB进程失败与当前实际阻塞。
2. 对实际阻塞做最小职责拆分或接入，补来源/预算/版本/身份变化、取消和失败清理的针对性负例，清退被替换的旧分支。
3. 走普通审阅、批准、导入、发布、绑定；证明9部件与4clips、几何/骨骼/图片字节及sampler未损失。普通Studio/Player实际显示、输入/切换动作、暂停、存读档、重开、退出回收分别记录。
4. 保留原TS4、GPU1、ignored225、历史SDK/静态矩阵以及N14-01记录的制作生命周期预算失败。所有未运行目标、实际设备与性能资格单列；只有本项条件具备证据才标完成。

## 实际落点与清退

| 边界 | 实现与唯一状态所有者 | 替换/保留 |
| --- | --- | --- |
| 大制作任务准入 | `studio/workspace/changesets/preview-capacity.ts` 对所选GLB流式核验长度/头/完整SHA；已安装资源使用snapshot2.0/模型1.2的注册库存与哈希；仅Host选择既有固定profile。预览、批准、导入检查、资源查询共用此准入 | 清退预览/动画批准无条件落入512MiB的旧分支；普通任务仍512MiB/30秒；查询仍30秒默认、60秒最大，不因大资源扩大查询期限。调度接受已准入期限减去发现耗时后的剩余值，项目输入仍不能指定profile |
| 文档与动画查询 | `studio/model/authoring-document-read.ts` 在既有可退休模型worker中读取并解析有界模型/动画；Host流式复验收据后交付。`animation-query-worker.ts` 将经版本和哈希核验的制作源计入既有512MiB制作传输预算；其余依赖仍64MiB，单文件类型安全上限不变 | 普通同步文本读取保持原4MiB/16,000,000字节限制。大文档不再经普通文本上限失败；query/validate/dependencies/sample走已有后台服务，不在UI主线程解析大源，不建立第二动画状态 |
| 完整审阅 | Host仍执行16普通源文件及512注册资源文件分类。`CompleteChangeReview.tsx`只接受对应528个文件的显示封套，逐个验证文件hash；只有已完整解析的模型1.2文本可使用128MiB审阅上限，普通文本仍32MiB。大文本在完整交付/校验后按256Ki UTF-16分页显示，全部页显示才解锁该文件确认 | 清退UI把所有资源文件合计当作16个普通源的旧拒绝。完整内容、所有文件确认、最终批准三道门禁均保留；只读分页是显示状态，不授予写权限，取消不生成批准 |
| 原始动画GLB | `changeset-resource-review.ts`仅将精确`models/imports/animation-<32hex>/source.glb`分类为制作源。`resource-model-review.ts`复用现有动画候选预览与GPU包；图像证据仍由Host原生解码，纯worker消费精确字节与证据 | 清退该路径误送静态运行GLB检查器的分支；不剥除skin/clip、不修改原GLB、不放宽Runtime静态资源合同。未支持的morph候选视口仍明确拒绝，不扩展N14范围 |
| 材质和运行 | `AnimationImportDialog.tsx`明确提供standard-pbr选项，默认legacy保持。既有导入/发布/绑定事务保留完整9部件、47,214三角形、10图片、骨骼与4clips。Compiler/Resources/Animation/Rendering/Runtime继续承担原职责 | 没有新增Server/Platform状态或Rust实现；仍单一角色逻辑时钟，来源交接沿N14-01；World场景交接、行为实例和游戏暂停的新合同留给08–10 |

## 证据和失败分类

证据根为`artifacts/engine-product/N14/02-character-authoring/`；最终汇总为`acceptance.json`，逐项原失败为`failure-classification.json`，源码和普通构建绑定为`sources-final-proof.json`。原`check-project-budget-character*`、snapshot safety、版本迁移和ADR0029断言保留，新增当前合同执行器单独命名，不覆盖旧脚本/失败输出。

- 原prepare实测512MiB OOM；贯通profile后暴露剩余deadline严格相等、批准worker仍512MiB，随后原prepare完整通过。普通Electron又实测20文件被旧16限制拒绝、约93MiB模型源无法完整审阅、动画原始GLB误入静态检查；均以完整人物复验，不缩减原始输入。
- `prepare-after-03/prepared.json`与`fixture.json`记录普通事务导入/发布/九部件绑定；`electron-AvYfQM/result.json`记录真实Studio完整20文件审阅/批准/安装/重新打开4clips。绑定采用普通事务API；没有将程序化绑定描述为全程手工UI制作。
- `session-final/result.json`保留7项原业务断言；旧20帧一次调用改按现行每批最多8帧分批执行，总帧数/状态断言不变。`player-03/result.json`与普通Studio报告保留输入回放、暂停/单步、窗口帧及退出回收；旧检查构建字段不再被当作普通构建必须存在的字段。存读档证据来自原生会话，不声称点击了不存在的游戏保存按钮。
- 当前取消证明包括真实building阶段中断、等待child关闭与scratch清退、之后新worker成功；与原ADR0029冻结历史hash不匹配分开记账。完整事务回退由原脚本执行，恢复原manifest与game-project/7；仅证明创作逆事务，不宣称物理求解器或外部I/O回退。回退前完整项目另存`prepared-retained-project`与`prepared-retained-fixture.json`，原用户项目和输入候选未修改。
- Windows本机普通路径为本次范围；Linux/macOS本项重验、N13-02/08/09/11环境缺口和Web未实现能力仍独立。原TS4、Control P66-03的16操作预算失败、GPU1、ignored225及历史SDK/静态矩阵不消失。N08性能、真实输入延迟、设备兼容、签名/发行和无设备项目均未因此取得资格。

最终分页复验：`review-layout-02/result.json`在1440×920、960×640及150%缩放通过；确认按钮须全372页显示后才启用，取消仍不批准。最终只读分页控件修正由当前源码构建的`final-bundle-02`验证；`studio-final/result.json`复验普通运行/重开/退休，源码map逐字匹配1237文件。完整导入证据与最后分页显示调整的构建范围在acceptance.json中分别绑定。
