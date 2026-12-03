# P37-03 — 共享引用与独立变体进展

状态：P37-03已验收，R6为13/40。正式范围与源码证据见[P37-03验收记录](P37-03-ACCEPTANCE.md)。下文按发生顺序保留历史失败和当时未完成状态，不将后续通过倒写到旧批次。

## 已验证的底层行为

`scripts/check-p37-shared-resources.ts` 使用真实新建3D项目、共享Registry和ChangeSet执行以下流程：

1. 创建参数化模型，发布为稳定资源ID。
2. 用`model.duplicate`创建不同modelId的独立配方，发布为另一资源ID。
3. 创建两个共享场景实例和一个独立资源实例，添加手工3D触发碰撞体；再从共享对象建立Prefab并实例化。
4. 修改共享模型尺寸、重新发布，检查三个共享实例的Runtime投影均保留资源ID并更新产物哈希，独立实例投影及其模型/产物字节不变。
5. 场景与Prefab字节完全不变，撤销发布和编辑恢复原始投影及清单。

源码测试、类型检查已通过。该测试验证资源绑定与投影数据，不证明GLB实际渲染、运行时碰撞行为或游戏脚本执行。上述Prefab创建/实例化走既有命令，不宣称已实现Prefab修改自动传播。

底层增量随后通过生命周期及全量回归：`artifacts/r6-p37-shared-resources-lifecycle.log`、`artifacts/r6-p37-shared-resources-full-check.log`，会话33380 exit 0；包SHA256为`17d7c72379303f6c3eda95a024842a3fd7c60b277302f73f8a56aea83fbcd682`，干净安装/卸载、用户数据保留通过。本批运行期间源码冻结。它不覆盖下面随后新增的界面。

## 新增共享命令

`model.duplicate`输入：sourcePath、path、expectedSourceHash、modelId、name。读取并验证源，要求目标不存在且modelId不同，生成独立配方并保留源文件CAS guard；复用model.create校验、共享事务与精确撤销。部件/材质ID在新文档内保留，图片资源引用继续共享，不宣称图片内容已深复制。model.describe可发现命令，model.preview和ChangeSet可执行；MCP预览枚举已同步。

## 独立副本界面增量

模型工具栏新增独立副本入口，复用人类创建模型的路径确认与共享Registry执行，复制已保存配方后自动打开新文件；未保存、忙碌、外部冲突、导入只读视图禁用。对话框确认后复核文档版本并使用源哈希CAS。副本不会自动发布或替换任何场景引用；图片仍共享的语义在对话框及model.describe参数说明中明确。

真实Electron测试验证默认路径、独立modelId、几何/材质复制、源文件未变和自动打开；会话77279 exit 0，`artifacts/r6-p37-duplicate-ui-build.log`及`artifacts/r6-p37-duplicate-ui-electron.log`。测试首先发现共用路径输入继承16px字号；修正后截图又发现原生灰色凸边按钮，已补10px字体、28px最小高度、显式暗色边框/背景及focus/disabled状态，并增加computed-style断言。一次截图早于弹窗绘制，改为等待两个动画帧后捕获。

已查看最终截图`artifacts/p36-model-document-ui-mEuTao/independent-model-dialog.png`，150%缩放下文字、按钮、输入及聚焦状态一致，无溢出；视觉评分9/10（层级2、表面2、文字2、状态2、渲染1），不当作独立人类观察。使用既有Studio UI Skill修复共用路径弹窗的样式泄漏，没有改主题token。

本批随后通过P15、生命周期及全量回归，会话35929 exit 0。日志：`artifacts/r6-p37-duplicate-ui-p15.log`、`artifacts/r6-p37-duplicate-ui-lifecycle.log`、`artifacts/r6-p37-duplicate-ui-full-check.log`。Windows包SHA256 `8757251819ae9d2871b270affec2d10c8cb2b1547399ebdbbf47c2ed7218faaf`，已直接重新计算ZIP哈希核对；干净解压安装、卸载、用户数据保留通过。该批源码在运行期间冻结，不覆盖下面新增绑定命令。

## 稳定资源绑定命令增量

`model.resource.bind`通过共享Registry与ChangeSet，将已发布且ready的配方资源ID绑定到指定scene/objectId/componentId的render:mesh3d组件。输入要求场景、源文件、清单和产物SHA256；拒绝过期/缺失/错误类型资源、错误目标、路径逃逸和版本冲突。事务保留模型源、产物、元数据、图片依赖守卫，只改变目标mesh字段，不自动发布或生成碰撞体。model.describe及MCP资源查询说明可发现参数。

扩展共享资源测试先验证旧实现缺少命令，然后验证绑定/撤销、资源及场景哈希冲突、missing/stale拒绝、非启动场景定向绑定。修正旧测试传入scenePath（实际接口为scene）导致只验证默认场景的问题；新增第二场景避免这一盲区。lint发现一处unknown模板字符串后修正，随后`npm run check:p37:publication`通过，会话82967 exit 0，日志`artifacts/r6-p37-binding-publication.log`。

进一步将手工碰撞体创建提前到绑定之前，检查完整场景仅目标mesh字段变化；最新共享测试、类型检查及lint通过，会话99981 exit 0，`artifacts/r6-p37-binding-shared.log`。界面接线、真实Player与新绑定命令的全量回归仍待完成；现有证据不证明GLB Player渲染或内置Copilot实际操作。

## 场景 Inspector 绑定入口增量

网格组件新增“选择已发布模型…”入口，使用现有ModelResourceDialog的绑定模式：从项目资源清单选择已发布配方，检查真实源/产物状态，预览ChangeSet，显式确认后应用，并可精确撤销。目标scene/object/component及场景哈希在打开时固定；过期资源不能预览绑定。复用ModelResourceService绑定命令，不另写场景文件。旧mesh自由引用输入保留以兼容现有非配方资源；这个选择列表目前不是GLB/glTF/OBJ导入资源的完整目录。应用/撤销后刷新场景及清单。

真实Electron测试`verifyModelBindingUi`由开发者建立临时资源和非启动场景，随后通过真实Inspector/对话框检查预览无写入、仅目标mesh字段变化、已有手工碰撞体保留、精确撤销；960×640窗口及150%缩放下10px/28px/暗色控件/焦点/无溢出断言通过。首次失败为错误地聚焦已禁用下拉框，第二次为刷新期间点击禁用关闭按钮；修正测试等待和焦点目标，未取消产品保护。

会话57483 exit 0，日志`artifacts/r6-p37-binding-ui-build.log`、`artifacts/r6-p37-binding-ui-electron.log`。已查看最终截图`artifacts/p36-model-document-ui-qyJE61/model-binding-preview.png`；视觉9/10（2/2/2/2/1），不是独立观察者证据。类型/lint/主题合同在此次UI增量中已通过；后续测试等待修改后的完整类型和阶段/全量回归待执行。沿用Studio与Midnight Workshop Skill现有模态层级、控件和tokens，没有重设计主题。

## 绑定界面完整回归与引用查询增量

绑定界面批次P15、生命周期及全量回归均通过，会话16719 exit 0。日志`artifacts/r6-p37-binding-ui-p15.log`、`artifacts/r6-p37-binding-ui-lifecycle.log`、`artifacts/r6-p37-binding-ui-full-check.log`。ZIP SHA256 `1573b4ad0cf2ea65fbd1daace2683c9b1115914695d98ac1cd4dca67ff5ed6b7`已重算核对；干净安装、卸载及用户数据保留通过。此批运行期间源码冻结，不覆盖随后新增的引用查询。

新增只读共享命令/MCP `model.resource.references`：读取项目配置的scenes目录及prefabs，对render:mesh3d.data.mesh精确匹配稳定资源ID；返回文档路径/ID/源哈希、对象和组件ID、独立启用状态。命名/注释/脚本文字和其他字段不作为模型引用，旧路径引用不在此接口范围内。损坏或歧义文档不返回其部分引用；链接、缺失目录、深度/条目/字节预算通过diagnostics及complete=false报告，不伪装完整零引用。

先通过红测确认旧命令不存在（会话34231，`artifacts/r6-p37-references-red.log`）。共享资源场景测试验证3个场景引用加1个Prefab；新增测试验证配置目录、跨文档相同ID、禁用引用、确定性只读、元数据排除、损坏/重复ID/目录链接/缺失目录。共享测试、类型/lint通过，会话74372 exit 0，`artifacts/r6-p37-references-shared.log`。随后增加字节及文档扫描预算负例，连同类型/lint通过，会话64028 exit 0。引用查询界面展示、实际内部Copilot调用及此增量全量回归仍未完成。

## 引用影响展示与发布版本检查增量

资源发布/绑定对话框的“检查状态”现在同时调用model.resource.references，显示引用数、场景/Prefab、对象/组件及禁用标记；明确只统计稳定mesh资源引用，不将零条结果扩张为全项目无引用。扫描不完整显示诊断并禁用预览；更换资源或重新检查清除旧结果，绑定/撤销后重新查询。复用现有模态、列表和字体样式，无新增主题token。

引用查询新增revision，绑定文档哈希及诊断；model.resource.publish接受expectedReferenceRevision并在共享服务校验，引用变化或不完整则拒绝，并把文档字节加入原子事务守卫。界面发布始终传入此修订，MCP/model.describe说明同步。为旧调用方兼容，省略该可选字段仍走原发布协议；不宣称旧调用方已自动获得此新前置条件。ChangeSet原有全项目冲突检查继续生效。

会话29913 exit 0：共享场景测试真实添加引用后，使用旧revision发布被拒绝；携带当前revision的发布、共享更新及精确回滚通过，类型/lint通过。日志`artifacts/r6-p37-reference-revision.log`。

最新真实Electron会话67731 exit 0：`artifacts/r6-p37-reference-ui-build.log`、`artifacts/r6-p37-reference-ui-electron.log`。验证0→1→0引用数随绑定/撤销刷新；原生文件夹具写入损坏场景触发不完整提示和预览禁用，修复后恢复；预览无写入、组件保留、精确回滚与布局断言保持通过。此夹具是开发者辅助，不是内置Copilot独立操作。已查看`artifacts/p36-model-document-ui-VQHdEP/model-binding-references.png`，960×640/150%下实际引用内容、关闭/撤销、字号与边界无溢出，视觉9/10（2/2/2/2/1）。本增量P15/生命周期/全量回归待执行。

引用界面批次随后完成P15、生命周期和全量回归，会话36939 exit 0；日志为`artifacts/r6-p37-reference-ui-p15.log`、`artifacts/r6-p37-reference-ui-lifecycle.log`、`artifacts/r6-p37-reference-ui-full-check.log`。ZIP SHA256重新核对为`3ffc8f16ab61a457ce4e35682b3c0bce574553e8b1282aab476612e5000acaaa`。干净安装、卸载及用户数据保留通过。该批源码冻结，不覆盖其后新增的原生GLB解码器及依赖；P37-03仍未验收。

## 尚未交付（当前继续项）

- 更多模型状态/旧资源路径诊断。
- 共享更新在真实编辑器视口、Player及打包游戏中的显示（与P37-04共同验证）。
- 内置Copilot实际调用、完整回归和P37-03验收记录。

## 原生 GLB 数据适配器增量（尚未接入绘制）

Player新增设备无关的静态GLB解码器与`--inspect-static-glb-stdin`诊断入口。固定gltf-rs 1.4.1并关闭自动导入，仅允许内嵌数据；对容器长度、表和字节预算、访问器范围/编码、层级循环、非仿射/奇异变换、材质子集及PNG/JPEG实际解码进行检查。转换世界空间顶点和逆转置法线，镜像变换反转三角形绕序；保留基础色、双面、UV0及内嵌纹理采样参数。该数据结构是运行时派生结果，不是新的游戏源格式或公开索引句柄。

会话52006初次24项Player单元测试通过；随后补嵌入PNG/UV/采样器、MIME不符/外部图片/缺失UV负例与访问器偏移溢出防护，25项全部通过，日志`artifacts/r6-native-glb-unit.log`。测试GLB是开发者合成夹具，不是外部软件兼容性证据。小尺度变换采用相对行列式检查，避免绝对阈值错误拒绝有效模型。

当前CLI明确返回`rendererConnected: false`。网格绘制、GPU贴图/材质接线、WebGL一致性、打包及新依赖许可分发仍未完成；不得用解析成功作为P37-03或P37-04验收。上一批完整回归不覆盖本增量。

## 原生 Player 多部件绘制增量

后续已将GLB适配器接入原生Player真实绘制路径，不再局限于上节的解码入口。共享有界读取器用于包校验和GPU加载，支持GLB部件/基础色/内嵌PNG-JPEG/UV0、双面及镜像剔除；外部OBJ保留。模型缓存清理不再保留已离开当前快照的资源。贴图采用sRGB存储、线性空间mip生成及glTF采样器参数，独立图片/采样器分配有预算。实体法线使用逆转置，GLB内部节点变换仍在解码时烘焙。

初次真实GPU会话26073 exit 0，日志`artifacts/r6-native-glb-gpu-build.log`、`artifacts/r6-native-glb-gpu-smoke.log`。使用开发者复制的Collect Room测试项目，替换其模型为本导出器生成的红贴图/绿材质两个部件，再通过真实Development打包、包校验和3帧wgpu窗口捕获。已查看`artifacts/r6-native-glb-G0CMm6/gpu.png`，三组实例均显示独立红绿部件；包内GLB损坏后验证命令拒绝。不把该辅助项目算作P39内置Copilot制作游戏或外部兼容性证据，也尚未证明WebGL像素一致。

新增`check:p37:native-glb`门禁，进一步检查无对象材质时GLB默认白色乘色、真实红绿像素数量及非mip采样器LOD；该扩展正在验证。CLI解码报告改为`gpuRendered: false`，只说明该次只读诊断不执行绘制。最初完整检查会话54278因Cargo.toml格式失败，已格式化修正；最新原生绘制代码仍需完整回归和依赖许可分发验证。P37-03/P37-04不因此标完成。

扩展会话38694随后exit 0：27项Player单元测试、真实Development包/GPU门禁、类型检查及lint通过。日志`artifacts/r6-native-glb-gate.log`、`artifacts/r6-native-glb-typecheck.log`、`artifacts/r6-native-glb-lint.log`。捕获`artifacts/r6-native-glb-MgDFNV/gpu.png`已查看，无对象材质情况下红色像素4011、绿色4035，均超过300阈值；验证实际颜色部件，不宣称完整UV方向/双面/镜像/缓存一致性已验收。接下来冻结源码运行旧3D项目及全量回归。

原生GLB绘制批次完整回归会话35084已exit 0。`artifacts/r6-native-glb-p25.log`旧3D玩法/OBJ校验通过；`artifacts/r6-native-glb-gpu-full-check.log`全量通过，包含真实Electron、旧项目、原生窗口像素、Pong/Collect Room各100次确定性回放、发布包和干净安装/卸载/用户数据保留。Windows ZIP SHA256为`db6b9102a0410c175de9b6717766162d4c3be6c44408919b277b3815852f6283`，已直接重算核对。测试期间源码冻结；这不是WebGL与Player完整一致性验收，也不代替新增依赖许可证实际随包分发审计。

## 带哈希资源预览 worker（界面接线待完成）

新增`buildModelResourcePreview`与既有隔离进程协议的resource-preview分支。输入为稳定resourceId、expectedArtifactHash和requestId；路径从唯一ready mesh清单项解析，仅接受GLB，校验实际产物SHA256。读取采用文件描述符和有界缓冲区，拒绝变化、超限、符号链接/越界路径，返回派生几何与内嵌贴图，不修改源文件/清单。解析复用既有GLB导入校验和几何构建，不在renderer线程解析大文件。

`scripts/check-p37-resource-preview.ts`直接及真实worker测试通过，日志`artifacts/r6-resource-preview-worker.log`；验证只读、响应性、贴图、哈希/重复ID/非ready/路径拒绝、取消及重试。初次类型检查发现executor输入联合缺少新分支，已修复。会话35748 exit 0：类型/lint及既有预览请求所有权、取消、迟到结果、额度、选择器回归通过，日志`artifacts/r6-resource-preview-type.log`、`artifacts/r6-resource-preview-lint.log`、`artifacts/r6-resource-preview-existing.log`。新检查已加入`check:p37:native-glb`。尚未连接Registry/IPC/WebGL，不能声称Studio已经显示GLB；该增量不在上节全量回归覆盖内。

## 资源预览 Registry / IPC 增量

Registry新增readModelResourcePreview，复用项目销毁AbortSignal；Electron暴露modelResourcePreview、取消和进度事件，复用ModelImportPreviewRequests的工作区所有权、最多两个并行请求、请求ID去重及迟到结果拦截。请求只接受resourceId/产物哈希/requestId，不接受renderer提供工具路径或项目根目录。

会话12460 exit 0：请求归属/进度隔离/切换工作区/重复ID/取消后重试/非法输入测试、类型及lint通过；日志`artifacts/r6-resource-preview-ipc-requests.log`、`artifacts/r6-resource-preview-ipc-type.log`、`artifacts/r6-resource-preview-ipc-lint.log`。随后真实Registry调用、dispose期间取消及dispose后拒绝通过，`artifacts/r6-resource-preview-registry.log`。会话7367 exit 0：Electron构建与实际打包worker执行通过，`artifacts/r6-resource-preview-ipc-build.log`、`artifacts/r6-resource-preview-bundled.log`；--bundled验证同一资源的开发/打包worker结果一致。尚未执行真实Electron renderer IPC端到端或接入场景/运行视口；不作为P37-03/P37-04完成证据，也尚未覆盖该批全量回归。

## Studio WebGL 资源视口增量（部分验证）

EngineViewport接入串行ModelResourceLoader，按resourceId/产物哈希去重、取消旧请求、拦截迟到结果并释放离开视口的ImageBitmap。纯加载器测试覆盖这些行为、错误重试和dispose。WebGL接入校验后的命名部件、基础色、UV0和内嵌sRGB贴图，采用材质采样器/双面及实体镜像剔除，选择框使用真实模型边界；GLB尚未准备好时不再显示占位立方体。视口卸载释放GPU资源。WorkBench旧资源预览路径不再请求不支持的GLB data URL。

新增模型加载状态/重试、刷新资源入口，复用Studio/Midnight Workshop规范的暗色表面、紧凑字号、边界及焦点状态，没有修改主题token。刷新会重新读取工作区清单和当前场景。测试中的直接后端写入绕过了Workbench正常更新函数，因此明确通过可见刷新按钮检验同一视口的哈希失效；**不宣称任意外部写入已自动刷新**。

真实Electron测试先发现测试相机重复添加默认Transform，修正为更新已有组件；原90秒整套上限无法容纳新增步骤，扩大到150秒但保留单项25秒超时。其后完整P36先后在既有move显示帧P95 33.317ms/33.323ms失败（会话97963、17258；`artifacts/r6-webgl-resource-electron.log`和`artifacts/r6-webgl-resource-electron-retry.log`），没有降低门槛或标通过。保留此待排查问题。

新增明确的`--resource-viewport-only`窄测试模式，不替代完整P36；会话43892 exit 0，日志`artifacts/r6-webgl-resource-only.log`。真实renderer IPC/worker/GL上传显示两个部件；首次红6520/绿6539/蓝0像素，修改材质、发布及可见刷新后红6520/绿0/蓝6678。已查看`artifacts/p36-model-document-ui-d6QDj1/resource-viewport-red-green.png`及`resource-viewport-red-blue.png`，显示与像素断言一致。仍缺加载/失败/重试控件的computed-style、几何和交互完整验证，以及运行视口、资源覆盖贴图/UV/采样器/镜像与原生Player一致性、自动外部刷新、总GPU预算及全量回归。P37-03/P37-04保持未验收。

## 拖拽热路径修复与完整 P36 回归

追踪上述失败确认：输入到绘制P95约20.5ms，但呈现错过刷新达到33.323ms。手势预览原先重复解析整个模型；新增共享reducer的起点复用，仍对每个候选执行完整有界校验，正式提交协议不变。54组层级/数组/参数化变换与正式构建结果一致；追加候选可变性隔离及非法候选后恢复断言。

第一次重跑遇到撤销后布局尚未呈现就开始下一次拖动的测试竞态，补两帧呈现同步；第二次三种拖拽通过，但导入进度事件与invoke结果跨通道到达造成订阅过早结束，测试现等待实际消息（保留2秒超时和严格顺序断言）；第三次缩放仍有33.266ms显示帧，未当作成功。日志分别为`artifacts/r6-model-preview-reuse-electron.log`、`artifacts/r6-model-preview-reuse-electron-2.log`、`artifacts/r6-model-preview-reuse-electron-3.log`。

进一步修复ModelPreviewRenderer：尺寸未改变不再写入canvas宽高；缓存着色器uniform位置；一次构建选择Set替代逐网格线性查找。真实拖拽增加零画布尺寸写入、零uniform查询断言，未改变33ms门槛。完整P36会话35827 exit 0，日志`artifacts/r6-model-preview-gpu-cache-electron.log`，证据目录`artifacts/p36-model-document-ui-3Ooqzm`。250部件/100k三角形下move/rotate/scale显示帧P95分别16.855/16.799/16.738ms；完整导入、绑定/撤销和资源视口红绿→红蓝实际像素验证通过，而非仅窄模式。新增资源加载器测试加入native-glb门禁。上述剩余项及P37-03/P37-04验收状态不变。

随后批次会话68912 exit 0，UI合同、真实P15及`npm run check`全量通过，日志分别为`artifacts/r6-resource-viewport-final-contract.log`、`artifacts/r6-resource-viewport-final-p15.log`、`artifacts/r6-resource-viewport-full-check.log`。覆盖旧脚本/编辑功能、原生窗口像素、Pong及Collect Room各100次确定性回放、干净解压安装、卸载与用户数据保留。ZIP SHA256已直接重算核对为`78dd81b26e48d28169141b866ac2ece21d5dac1797a44fcd86efdd860a3afbd4`。批次运行期间源码冻结；之后仅补写本段证据并修正上段指标为trace精确值。此包是开发回归产物，不是R06发布或独立验收。

## 多资源预算及真实错误恢复增量

超64资源后重试原先会留下无活动请求的queued记录，红测`artifacts/r6-resource-budget-red.log`确认。现统一拒绝过量排队，减少资源后可重试；已就绪资源不因其他资源失败而被清除。逐视口累计保留的数值/压缩载荷256MiB、解码贴图256MiB、GPU上传估算384MiB，按不同采样器的GPU贴图副本计数；撤离释放额度。此为保守载荷估算，不是OS总内存硬隔离，worker/图像已有独立限制继续生效。

加载器单测覆盖计数超限无悬挂、GPU总额拒绝、13个100k三角形数值布局的总载荷拒绝、移除后恢复、强制刷新和位图释放。大预算测试使用传输/解码替身并共享数组，不冒充真实大模型GPU性能验证。日志`artifacts/r6-resource-budget-unit.log`；类型/lint及主题检查记录于同前缀对应日志。

真实Electron故障测试先发现重试按钮appearance为auto（`artifacts/r6-resource-budget-ui.log`），补成none，复用原有主题。第二次发现手动刷新只刷新清单，无法强制失效同哈希缓存（`artifacts/r6-resource-budget-ui-2.log`）；新增加载器refresh退役当前请求/位图，并让可见刷新按钮走该路径。第三次会话39556 exit 0，`artifacts/r6-resource-budget-ui-3.log`：校验发布GLB被损坏后错误可见，重试经历真实loading后重新失败，恢复同一产物字节后重试成功；红6520/蓝6678像素恢复。已查看`artifacts/p36-model-document-ui-0kBHOL/resource-viewport-error.png`；960px/150%下10px字体、appearance none、28px按钮、焦点、提示边界与无水平溢出断言通过。窄模式不替代完整P36或R06验收；本增量完整回归待执行。

后续批次32593通过原生GLB门禁、完整P36及P15，日志分别为`artifacts/r6-resource-budget-native.log`、`artifacts/r6-resource-budget-p36.log`、`artifacts/r6-resource-budget-p15.log`；完整P36证据目录为`artifacts/p36-model-document-ui-ADIzwK`。全量检查随后在新增测试夹具的四处no-new-array lint规则退出，日志`artifacts/r6-resource-budget-full-check.log`，没有标为通过。将该测试的数组初始化机械改为Array.from后，预算单测、lint及全量回归会话33035均exit 0，见`artifacts/r6-resource-budget-unit-final.log`、`artifacts/r6-resource-budget-lint-corrected.log`、`artifacts/r6-resource-budget-full-check-2.log`。

最新全量批次源码冻结，已验证原生窗口像素、两类示例各100次确定性回放、干净解压安装、卸载和用户数据保留。ZIP SHA256直接重算为`89f0031d193c15dd89e87bafd7f267c6699871748e3b9e4bba2b2eed5b35b4ec`，与门禁一致；此后仅追加本证据段。本结果不关闭P37-03/P37-04：静态检查仍确认Studio GLB分支未应用对象覆盖贴图，而原生Player优先应用，下一步须补齐并执行真实像素对照；独立变体完整追溯、实际Copilot调用及其余阶段继续保持未验收。

## 对象覆盖贴图与资源释放

真实Electron红测`artifacts/r6-object-texture-red.log`确认指定绿色对象贴图后仍显示红6520/蓝6678像素。修复GLB路径：对象覆盖贴图优先于部件内嵌贴图，再乘部件颜色与对象tint；GLB覆盖使用sRGB、UV0不翻转、Linear/Clamp无mip，与Player当前覆盖规则一致。旧OBJ/内置网格仍保留其原有纹理约定，缓存按路径和约定区分；离开当前快照的对象贴图会释放GPU对象。

窄界面测试会话87321 exit 0，`artifacts/r6-object-texture-lifetime.log`：覆盖后红0/绿6538/蓝0，移除恢复红/蓝；GPU追踪为嵌入+覆盖两张→移除后仅一张。已查看`artifacts/p36-model-document-ui-61WxPH/resource-viewport-object-texture.png`。原生构建包会话32536 exit 0，`artifacts/r6-object-texture-native.log`：覆盖前红4011/绿4035，使用蓝色覆盖后红0/绿0/蓝4011，覆盖资源进入构建可达列表；已查看`artifacts/r6-native-glb-R3vFJx/gpu-object-texture.png`。这是规则的真实GPU验证，不是两端相同相机/样本逐像素一致性验收，也不是独立Copilot生产。

首次完整P36在move显示帧P95 33.337ms失败（`artifacts/r6-object-texture-p36.log`）；继续消除变换热路径的通用对象深复制和逐部件线性查找：已校验的不可变起点使用JSON解析产生独占副本，纯part.update批次建立一次私有索引，混合结构命令仍走通用途径。每个候选完整有界校验、正式提交和事务协议不变。原54组及新增250部件变换对照、P35命令测试、类型/lint通过（`artifacts/r6-preview-batch-index-*`）。

会话59668 exit 0，完整P36复验`artifacts/r6-object-texture-p36-2.log`通过，包含实际覆盖贴图SRGB8_ALPHA8(35907)、Linear(9729)、ClampToEdge(33071)、不翻转上传、移除恢复及GPU释放断言，未放宽33ms门槛。主题合同亦通过`artifacts/r6-object-texture-contract.log`。P37-03/P37-04及其余阶段不提前勾选。

后续冻结源码批次41960 exit 0，原生GLB、P15质量及全量`npm run check`通过，日志为`artifacts/r6-object-texture-native-full.log`、`artifacts/r6-object-texture-p15.log`、`artifacts/r6-object-texture-full-check.log`。干净解压安装、卸载和用户数据保留通过；ZIP SHA256直接重算为`e7cfdcddc1dd292b8d590fd57622af8b6fd2c654b389a84665154f2b3962a1e5`，与门禁报告一致。此包不包含下面新增的副本来源字段，也不是R06最终交付。

## 独立副本持久来源

### 共享实例实际GPU对照增量

真实Electron窄门禁会话46907 exit 0，`artifacts/r6-shared-pixel-ui-2.log`通过；证据目录`artifacts/p36-model-document-ui-FXA6zg`。通过真实IPC命令从现有配方创建独立副本、分别发布和绑定三个对象，复制来源查询一致。同屏颜色序列从红蓝/红蓝/红蓝变为红绿/红绿/红蓝；最后一个独立副本的色块位置与像素计数保持不变，场景文件和独立GLB字节也未改写。已查看before与after截图。这是实际WebGL像素证据，不是独立Copilot生产或原生Player的三实例对照。

第一次测试`artifacts/r6-shared-pixel-ui.log`因单像素网格覆盖将红色面分成两个列段而失败，截图确认三个模型已正确显示；列段识别只允许同色的一像素间断，仍要求精确六段颜色顺序，不跨越部件间隔。后续完整P36会话83151 exit 0，`artifacts/r6-shared-pixel-p36.log`通过，包含新增独立色带精确比较；证据目录`artifacts/p36-model-document-ui-aPojxy`。主题合同和lint通过，P15质量、类型及文档门禁会话63037 exit 0，日志为`artifacts/r6-shared-pixel-{contract,lint,p15,type,doc}.log`。P37-03尚不勾选。

### 来源协议与全量回归

新增来源字段后的完整回归会话68366 exit 0，`artifacts/r6-copy-origin-full-check.log`通过，包含干净解压安装、卸载和用户数据保留。ZIP SHA256已直接核对为`d7486891d3b524969a96d00c26dcdc8dcc224011ff6a59e5920bf09c33cdf877`。此前类型检查通过；lint因控制字符正则失败后改为显式字符码检查，复验`artifacts/r6-copy-origin-lint-2.log`通过；完整发布/重导入门禁`artifacts/r6-copy-origin-publication.log`会话62567 exit 0。该发布包不包含之后新增的三实例GPU验证代码。

按ADR 0025的明确来源约定，配方新增可选`origin`：独立复制类型、直接父模型语义ID、项目相对路径和复制时源SHA256。复制命令使用已读取且受事务CAS保护的源版本，复制副本时记录直接父模型，不沿用祖先信息。发布provenance写入该信息，资源查询通过`sourceOrigin`提供当前源记录。路径不用于自动读文件；原模型移动或删除不会让副本变成依赖失效。此字段不是来源真实性或许可的法律证明。

这是R06未发布格式的增量：没有origin的1.0.0配方保持有效，几何生成器不变；较旧的严格解析器无法读取新字段，不声明前向兼容，需随本轮Studio更新。来源随模型源文件、内容哈希和精确撤销一起保存。

共享资源门禁、P35文档及作者命令测试会话66856 exit 0，日志`artifacts/r6-copy-origin-shared.log`、`artifacts/r6-copy-origin-document.log`、`artifacts/r6-copy-origin-authoring.log`。覆盖复制撤销后文件不存在、重做字节一致、二次复制的直接父记录、12类非法来源、发布元数据一致以及祖先文件移走后副本ready和发布预览成功。测试开发期间修正夹具局部变量遮蔽、无变化发布无法应用空事务、发布预览命令路由问题；没有弱化产品断言。全量回归结果见上；原生Player补充结果见下，独立Copilot验收仍未完成，不更新40项中的已通过计数。

## 原生共享实例、副本单独修改与MCP协议

新增可执行入口`npm run check:p37:shared-native`，从空3D项目经真实ChangeSet创建、复制、发布和绑定模型，两个直接共享实例、一个Prefab共享实例和一个独立副本实际构建Development Player。每个步骤通过包验证并运行wgpu窗口三帧，读取真实PNG，不以解析器或清单代替GPU。蓝蓝蓝蓝→红红蓝红→红红绿红→撤销后蓝蓝蓝蓝；修改副本时其他三个实例色带精确不变。场景和Prefab字节、手工碰撞体及core:script绑定保留，绑定的空行为脚本仍进入游戏包；不把空行为称作真实玩法测试。

首次原生对照会话88657 exit 0，`artifacts/r6-shared-native.log`，截图`artifacts/r6-shared-native-y5XBOt/after.png`已查看。增加副本单独修改、源码冻结和PNG哈希后，会话20121 exit 0，`artifacts/r6-shared-native-mcp.log`；before/rollback PNG SHA256均为`c79bf80d5d7a4acf3b6a1c574cf16381549da7df130ede2f85a9968a6eaef09a`，证据目录`artifacts/r6-shared-native-YFb6Zi`。补齐脚本绑定保留后会话87865 exit 0，`artifacts/r6-shared-native-behavior.log`，报告含对应源码commit、工作树内容哈希、输入与输出哈希；这是开发夹具，不是独立Copilot生产。

真实MCP服务子进程通过`model.preview`、`change.propose`、`model.resource.query/references`、`change.apply`完成复制→发布→绑定；预览/提案不改模型，未经审批应用被拒绝，测试宿主通过正常审批服务批准后MCP才能应用，最终精确撤销。单独会话16499 exit 0，`artifacts/r6-shared-mcp.log`；组合原生门禁再次覆盖。当前`check:p37:shared-resources`已包含源码MCP协议验证，打包MCP入口和本增量完整回归待执行。P38的真实Copilot编排和P39独立游戏仍单独验收，不借用本报告。
