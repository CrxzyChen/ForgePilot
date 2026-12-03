# P37 GLB 读取增量（未验收导入能力）

`studio/model/model-glb-container.ts` 是内部纯字节适配器，没有文件读取、网络、模型写入或公开工具入口。
按 [Khronos glTF 2.0 容器规范](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#glb-file-format-specification) 检查 GLB header、声明长度、chunk 边界/对齐、JSON/BIN 顺序、重复块和 UTF-8；未知 chunk 类型按规范忽略。

读取前限制源长度 128 MiB，JSON 16 MiB、256 chunk，JSON.parse 前限制嵌套128层；二进制返回输入视图，不复制整个产物。
JSON 对象仍是未经模型语义校验的数据，不能据此认为 glTF 有效或允许发布。未解析 accessor、网格、层级、材质/贴图及来源语义；尚未验证外部资产、编辑、Player 或打包。

`scripts/check-p37-glb-container.ts` 覆盖逐字节截断、伪造长度、重复/乱序块、非法 UTF-8/BOM、过深/过大输入、未知块和非零输入视图偏移。
已加入 `check:p37:glb-export`，与真实导出产物的 JSON 和二进制 payload 做相等性检查；这不是完整模型导出重导入验收。

当前检查和 lint/typecheck 通过。该增量不在 P37-01 固定快照 `1a82d52` 中，后续需要单独完成模型读取与完整回归，不能借用该快照验收它。P37-02 及 P37-06–10 保持未完成。

## 静态属性读取

`model-gltf-accessor.ts` 增加内部属性读取，覆盖 FLOAT VEC3 位置/法线、FLOAT 或 normalized UBYTE/USHORT VEC2 UV0、UBYTE/USHORT/UINT 标量索引、紧密/交错布局与隐式零值。
按同一 Khronos 规范检查偏移/步长、字节边界、类型、非有限值和已声明 min/max；读取前限制单属性300k元素，避免按任意声明长度分配。稀疏和扩展 accessor 明确返回不支持，未被悄悄丢弃。

`scripts/check-p37-gltf-accessor.ts` 及真实导出文件的位置/法线/UV/索引读取对照已纳入 `check:p37:glb-export`。记录 `artifacts/r6-p37-accessor.log`。仍未构成完整模型导入：节点/实例、材质、依赖、贴图、三角形索引引用范围、全模型预算、兼容性报告和发布尚待接通。

## 三角网格组装

`model-gltf-primitive.ts` 已连接属性读取：静态 TRIANGLES、有/无索引输入、属性数量/索引引用/法线检查、每图元100k三角形上限及包围盒。
没有法线时默认拒绝；显式 `generate-flat` 会展开顶点并保留 UV、生成平面法线，返回 `GENERATED_FLAT_NORMALS` 转换记录；退化三角形无法生成法线时报告错误。额外顶点属性、morph、扩展和非三角图元不被静默丢弃。
`check-p37-gltf-primitive.ts` 和实际导出模型的完整网格数组对照已纳入导出聚合。记录 `artifacts/r6-p37-primitive.log`。仍未处理整个模型的层级、材质/纹理和外部资源生命周期，不能标记外部格式已支持。

## 层级与实例

`model-gltf-hierarchy.ts` 已使用引擎现有的列主序 TRS/矩阵乘法读取选定 Scene，保留节点父子关系、本地/世界矩阵、同名节点及共享网格实例。内部源索引尚未映射为持久化部件身份，禁止直接将它们暴露为公开建模操作目标。
拒绝循环、重复父节点、非法根/引用、过深结构、非有限变换、非仿射/剪切矩阵和未支持的节点内容；预算为2048节点、256 Scene、128层深度。整体几何/贴图预算仍由后续模型规范化阶段完成。

记录 `artifacts/r6-p37-hierarchy.log`：层级测试及真实导出节点读取通过。提取共用 `composeModelMatrix` 后，P36 的54个变换预览用例和 P35 几何回归通过（`artifacts/r6-p37-hierarchy-geometry-regression.log`）。没有新增第三方矩阵或渲染依赖。
材质/贴图、来源快照、稳定映射、完整导入/编辑/重导入、运行与打包仍未完成；本文件仅记录增量证据。

## 材质与底色贴图描述

`model-gltf-material.ts` 已读取底色因子、底色贴图/UV集合、双面标记、透明模式、采样器及默认值，校验材质/纹理/图片引用和声明的 PNG/JPEG MIME。
金属粗糙度、透明效果、法线/遮蔽/发光贴图、可选扩展和额外 UV 集返回明确 limitations；这些结果必须在后续发布边界通过显式转换或拒绝处理，不能静默发布。未知必需扩展直接拒绝。
读取只返回内部图片引用，不访问 URI、不解码图像、不调用网络。文件类型嗅探、依赖安全、像素预算、图像解码以及渲染器接线仍待实现。

`check-p37-gltf-material.ts` 和实际导出材质读取对照已纳入 GLB 聚合，记录 `artifacts/r6-p37-material.log`。它是材质检查增量，不代表带贴图的外部模型已支持。

## 无窗口贴图解码检查

原生 Player 增加内部 `--inspect-model-image-stdin` 入口，复用现有 image 库完整解码 PNG/JPEG，不创建窗口或音频/GPU 设备。返回真实尺寸、RGBA 字节数和透明度；Node 桥补充输入 SHA-256，并核对 MIME、字段类型及像素字节数。桥仅传入系统目录环境，不转发供应商密钥或项目环境。

输入上限128 MiB，尺寸严格限制4096×4096；解码库256 MiB分配预算为 best effort，不宣称为操作系统级内存隔离。子进程20秒超时、输出16 KiB。拒绝 APNG、缺失结束标记、坏数据及不支持格式；JPEG 使用 Player 现有解码器，不宣称检测所有非规范编码。

`check:p37:model-image` 构建真实 Player，执行 Rust PNG/JPEG 单元测试及 Node 原生进程测试；后者使用独立构造的 PNG 验证尺寸、alpha、哈希、MIME 不符、损坏/截断、超尺寸与缺失检查器。已接入 GLB 检查聚合，记录 `artifacts/r6-p37-image-gate.log`。

该桥尚未接到模型依赖解析或公开工具，要求由模型工作进程调用而非 UI 线程。源依赖闭包、总解码纹理预算、取消、带贴图导出/预览/Player 验证仍未完成，P37-02 不变更状态。

## 暂存图片依赖读取

`model-gltf-image.ts` 进一步将 GLB bufferView 与 glTF 相对 URI 图片连接到上述原生解码器。它只消费调用方提供的授权字节快照，不读取磁盘或网络，不自动获取 HTTP/file/data URI。URI 编码穿越、绝对路径、盘符、控制字符、Windows 保留名称、大小写/Unicode 重名、缺失依赖和 bufferView 越界均返回结构化错误。

外部图片未声明 MIME 时仅用签名选择解码器，成功仍须完整解码；内嵌图片必须声明 MIME。输出包含原始字节、SHA-256、尺寸及透明度，源图片索引仅供内部适配，不成为公开部件身份。

限制256图片/依赖、暂存依赖128 MiB、逻辑图片总解码256 MiB；同一图片的重复条目也计入总预算，不依赖未来渲染器是否去重。模型源文件与全部 .bin 的合并输入预算、真实文件授权/链接检查、工作进程取消及项目内依赖闭包仍须在导入服务完成，不能以此纯字节适配器替代。

`check-p37-gltf-image.ts` 已纳入 `check:p37:model-image` 和 GLB 聚合：真实内嵌/外部解码哈希一致，路径与引用负例通过；四张4096×4096 RGBA图片恰好256 MiB通过，第五张阻断。`artifacts/r6-p37-image-dependencies.log` 记录完整聚合通过，typecheck/lint通过。仍无外部模型编辑、贴图导出或 Player 资源验收，P37-02 保持未完成。

以上图片依赖增量的全量 `npm run check` 已于2026-09-07通过（终态 exit 0，`artifacts/r6-p37-image-full-check.log`）。包含实际 GPU、确定性运行、解压运行与便携卸载回归；归档 SHA-256 为 `419c45133b46ee8b483e12fd404263066a4f84589e069c2315f0a05388d04dea`。这是继续开发前的回归产物，不是 R6 最终发布，也不覆盖下面随后新增的材质导出代码。

## 源材质引用与带贴图 GLB 导出增量

Model Recipe/JSON Schema 与共享 `material.set` 增加可选 `baseColorTexture.resourceId`，引用稳定项目资源而不是文件路径或内部索引。GLB 导出器升为 `forgepilot-glb/2`：内部调用方提供已解析的资源字节，原生解码校验后以 PNG/JPEG 内嵌，按 UV0、repeat/linear 采样输出；目前没有可配置采样器，不宣称保留任意外部采样设置。

缺失引用会报错，不导出假装完整的纯色模型；纹理内容变化改变 GLB 哈希。命名部件、几何与原始贴图字节均保留，图片 bufferView 无顶点布局字段且二进制按4字节对齐。编码/解码预算分别128/256 MiB，按实际资源引用去重。

`check-p37-glb-export.ts` 新增实际带图导出：Khronos 校验零错误/零警告、原生重读图片尺寸/字节/哈希一致、确定性以及缺失/非法引用负例。P35 文档与共享 authoring 回归通过。随后执行的聚合记录在 `artifacts/r6-p37-textured-export.log`。

未完成：项目资源清单解析与依赖 CAS、发布事务、纹理变化的 stale 判定、模型视口贴图、外部模型编辑和 Player/游戏包显示。当前编辑器还只渲染材质底色，不能据导出器测试宣称 Studio 已能完整制作带贴图模型。P37-02 继续未验收；后续需新一轮全量证据。

## 项目贴图发布与 MCP 接线

资源服务现已按 `baseColorTexture.resourceId` 解析项目清单中的 ready PNG/JPEG image，检查安全项目路径、链接、字节长度和 SHA-256，再调用原生检查器导出。导出设置及来源记录保存排序后的贴图依赖；图片资源合法更新后查询返回 stale，可重新发布；清单与图片字节不符时返回 invalid。

贴图字节作为不变事务前提参与发布，提交前改图会阻断。重建与原有 GLB/清单/设置/来源文件保持同一 ChangeSet，撤销不会把共享贴图退回旧版本；如果撤回 GLB 后它与当前贴图不一致，状态准确保持 stale。完整 GLB 上限128 MiB，模型图片读入上限与之匹配，发布仍有总解码256 MiB预算。

`scripts/check-p37-texture-publication.ts` 在实际临时项目中，通过源码版/打包版 MCP 的 query 和 change.propose 发起带贴图发布，验证审批后改图冲突、真实 GLB 内嵌字节、合法改图、重建与精确回滚。源码聚合、恢复测试、typecheck/lint通过：`artifacts/r6-p37-texture-publication.log`。Electron 构建记录 `artifacts/r6-p37-texture-electron-build.log`，打包 MCP 同一测试通过。该测试已加入 publication 和 resource-lifecycle 聚合；不是 Studio 内置 Copilot 自主游戏验收。

仍待完成：模型编辑器的贴图显示/选择、视口/游戏运行效果、工作进程取消与预算体验、完整导入编辑及最终全量回归。以上替代上一节的资源解析/发布待办，不改变 P37-02 未验收状态。

本增量 `npm run check:p37:resource-lifecycle` 完整终态 exit 0：`artifacts/r6-p37-texture-lifecycle.log`。包括既有真实 Model Editor 门禁、GLB/图片预算聚合、发布恢复、源码/打包 MCP 带贴图发布及共享 authoring；该 UI 门禁仍检查已有纯色模型，不构成新贴图视口验收。

## Model Editor 贴图界面与真实 GPU 验证

Inspector 的材质槽现提供“底色贴图（UV0）”选择，列出项目内 ready PNG/JPEG 资源；选择或移除通过既有 `material.set`，不新造人类专用编辑协议。复用 `.model-property` 和现有 select 样式，10px/28px、暗色、焦点与禁用态不变，没有引入新全局主题值。

贴图读取由资源 ID + 预期哈希定位，原生异步完整解码后返回本地预览；前端再次校验哈希/尺寸及总解码预算。工作区队列串行、至多16请求，关闭工作区取消检查。切换源文件/模型或替换过时请求时，不应用晚到结果并关闭 ImageBitmap；UI 取消目前抑制晚到帧，单请求原生进程仍受20秒上限，独立 IPC 取消入口尚未接通。

Model Preview Renderer 上传 UV0 与 sRGB 底色贴图，在照明后转回 sRGB；OPAQUE 子集忽略贴图 alpha，底色 alpha 保留原预览语义。纹理与网格成批替换，失败保留旧帧并标注旧预览；释放视口时删除 GPU 贴图。游戏 Runtime/原生 Player 任意静态网格显示尚未接通，不能据编辑器像素声称运行时一致性完成。

真实 Electron 门禁 `check:p36:model-document-ui` 已通过三次增量检查。最新 `artifacts/r6-p37-texture-uv.log`、`artifacts/p36-model-document-ui-XJlLzN/report.json` 证明：Inspector 选择红贴图，资源哈希更新变绿，移除恢复底色；损坏图片保留旧帧并恢复；源/模型切换释放纹理；四象限图片的红/绿/蓝/白在正确 UV 方位。控件字号10、appearance none、高28、无溢出；窗口960×640、150%缩放沿用真实测试环境。

已查看 `model-texture-green.png`、`model-texture-uv.png` 实际截图：界面保留 Midnight Workshop 的紧凑表单、单层分隔与主视口，没有额外卡片或原生浅色控件。局部视觉评估9/10（工作层级2、表面2、字号2、状态2、其他窗口尺寸/跨平台尚未重验1），不是独立人类观察。

下一步执行本批新的资源生命周期与全量回归，再继续尚未完成的外部导入/重导入和运行时闭环。P37-02 暂不勾选。

### 本批全量回归结果

2026-09-07，本批资源生命周期和全量检查均已完成，联合执行进程终态 exit 0：

- `artifacts/r6-p37-textured-editor-lifecycle.log`：`npm run check:p37:resource-lifecycle` 通过，包含共享 authoring、图片解码/预算、带贴图导出、发布/恢复、源码及打包 MCP 接线。
- `artifacts/r6-p37-textured-editor-full-check.log`：`npm run check` 通过，包含真实桌面 UI、源码编辑、场景/运行时回归及发布验证。
- 本次 Windows 归档 SHA-256：`b7e8c0ce5d6a453fda72f10bf30466b35fc6ac458b5533a4b035bf318e2fb2dd`。记录确认解压安装检查、独立 Player、便携卸载和保留用户数据通过。

运行期间未修改受检源码；本结果记录在检查结束后补入。上述归档是增量回归产物，不是 Round 06 最终发行，也不替代独立观察。P37-02 仍缺完整校验重导入，验收状态保持未完成；全轮仍为11/40。

## 整模型适配器接线

`model-gltf-document.ts` 将已有层级、三角网格、材质及图片读取组合为内部整模型结果：保留层级局部/世界矩阵和实例关系，缓存共享几何，但对每个可见实例累加250部件/100k三角形预算。材质最多16个；纹理需要UV0；缺失几何、错误版本/缓冲长度、动画及尚无转换器的扩展显式阻断。材质限制与显式生成法线结果保留在报告中，读取成功不代表允许丢失材质属性后发布。

`check-p37-gltf-document.ts` 使用手写独立三角形测试实例关系、矩阵、空场景、版本/扩展负例、UV缺失、251部件及200个501三角形实例超预算。它是单元夹具，不冒充约定的外部生产工具来源资产。GLB导出检查另用整模型读取器核对带贴图产物的部件名称、几何、法线、UV、索引与原始图片字节；已加入 `check:p37:glb-export` 聚合。

本增量聚合通过记录为 `artifacts/r6-p37-whole-document.log`，typecheck/lint通过；额外共享实例三角形负例独立执行通过。尚需新批全量回归。该接口仅消费调用方授权/解析的字节，仍含私有源索引，不能直接作为公开命令或持久部件ID；文件依赖闭包总预算、源快照、稳定映射、覆盖层、事务与实际导入编辑入口仍未完成。P37-02不勾选。

上述整模型增量随后通过资源生命周期和全量检查（终态exit 0）：`artifacts/r6-p37-whole-document-lifecycle.log`、`artifacts/r6-p37-whole-document-full-check.log`。回归归档SHA-256为 `41c262f685525e99a95769519583a90cce93d6a201dfa9dca968ea8a3758d1ee`，解压/卸载/保留用户数据通过；检查期间源码保持不变。此证据不覆盖下面随后新增的快照解析。

## GLB/glTF 已授权字节快照解析

`model-gltf-source.ts` 接收源相对路径和调用方提供的授权字节集合，无磁盘或网络读取。源文件与全部暂存依赖合计128 MiB/256文件；检查规范路径、大小写/Unicode冲突，拒绝目录穿越、绝对路径、网络及data URI。解析GLB二进制或外部glTF JSON与本地bin/图片引用，核对声明长度，切除合法GLB零填充。共享 `model-gltf-json.ts` 保留16 MiB、128层、严格UTF-8和BOM限制。

输出仅包含实际使用的源/依赖清单、各文件哈希与稳定排序后的快照哈希；暂存集合中无关文件仍计入输入预算，但不被导入。带贴图GLB重读测试现经过该入口。`check-p37-gltf-source.ts` 覆盖缺失依赖、编码穿越、输入总预算、路径冲突、坏JSON、填充和依赖变化哈希。它仍不授予文件系统访问能力，真实文件选择/链接检查、快照持久化、工作进程取消和事务接线须由后续导入服务实现。

独立Khronos Box样本暂存在 `artifacts/r6-external-model-fixtures`：固定提交 `9429648735279342b4c32b8745f7904196607379`，`BOX-INSPECTION.json` 记录CC-BY-4.0来源和文件哈希，`check-box.mjs` 实际验证GLB/glTF经快照解析后数据一致。源声明COLLADA2GLTF但未给工具版本，如实记录null，不能据此满足完整外部样本矩阵。样本没有分发入Studio，也不构成编辑/运行/独立观察验收。P37-02仍未完成。

## 导入语义身份与冲突对账准备

`model-import-identity.ts` 提供可序列化映射和纯对账函数。首次根据importId/快照修订/不透明源定位键分配语义ID；同一快照重开沿用映射。新修订只自动匹配双方唯一的同类内容指纹，不根据名称或数组顺序猜测。重复几何、删除已编辑部件或几何变化无法匹配会返回冲突及空映射；调用方可提交明确的一对一同类匹配解决冲突。已有映射不会在规划中被修改。

`model-gltf-import-plan.ts` 将快照解析、整模型读取、节点/网格/材质指纹和身份对账连接起来，产生带语义ID的层级、网格和材质准备结果。节点包含非网格父层级；材质包含底色、双面/不透明标志及贴图哈希/采样器。兼容性限制未解决时不返回可编辑文档。数组索引仅在适配器内使用，不作为公开编辑目标；此处生成的几何仍为派生数据。

`check-p37-import-identity.ts` 验证序列化重开、顺序/名称改变、编辑对象删除、重复歧义、显式解决、同类/唯一性和不变快照一致性。带贴图GLB检查验证完整准备结果与映射重开；独立Box实际准备检查验证两级节点和网格父身份。聚合记录 `artifacts/r6-p37-import-identities.log` 通过，后续父关系/完整材质字段补充的GLB重读、typecheck/lint也通过。

这是事务接线前的准备层，尚未持久化项目导入描述、覆盖层或注册公开导入命令，不宣称人类/Copilot已经能编辑外部模型。快照/身份增量尚需新的完整生命周期与全量证据，P37-02/P37-08不勾选。

## 项目导入事务首条纵向链路

共享registry现提供 `model.import.inspect`、`model.import.create`、`model.import.query`。输入为明确列出的项目内暂存文件，不涉及外部文件选择授权或网络读取。inspect不写文件；create核对expectedSnapshotHash，规划原始依赖副本、版本化model.import.json、identities.json与空overrides.json，通过既有ChangeSet审批/原子写入/审计/撤销路径提交。导入路径以importId哈希命名，所有参与文件纳入路径/链接检查。

query验证原始快照、映射及覆盖文件哈希后重新构建派生数据，不依赖原暂存路径。状态明确为imported-unpublished：本增量不生成运行时资源清单项，不把未发布模型伪装为可运行资源。覆盖层目前为空；非空覆盖明确阻断读取，真正的导入编辑仍待实现。

MCP可发现/调用inspect与query，创建使用 `change.propose` 携带 `model.import.create`，不新增绕过审批的写入口。这是现有规格拟议命令的初始实现命名；reimport与可编辑覆盖层尚未注册。

`check-p37-import-transaction.ts` 在真实临时项目执行：只读预览、ChangeSet审批前拒绝、批准后源变化冲突且无半成品、成功导入、精确撤销/重做、移除原暂存文件后重开、项目快照损坏拒绝与恢复、源码MCP查询等价。JSON协议将-0标准化为0，查询等价比较按JSON值进行。测试已接入publication与bundled生命周期门禁；源码版通过，typecheck/lint与打包版继续验证。本链路不能替代原生模型编辑器、重导入、OBJ或Player验收，P37状态不变。

首条导入事务随后已通过打包版MCP及publication聚合，记录 `artifacts/r6-p37-import-transaction-build.log`、`artifacts/r6-p37-import-transaction-publication.log`，终态exit 0。

## 导入编辑覆盖层首批操作

共享 `model.import.preview_edit` / `model.import.edit` 现支持node.rename、node.transform、material.rename、material.color。操作用语义ID，变换为绝对局部TRS（单位四元数、正缩放），颜色限定不透明底色；批次最多128条，累计覆盖记录最多1024条。纯 `applyImportOverrides` 克隆派生文档、验证全部操作并更新父子世界矩阵，不修改原始字节或源映射。

edit以expectedDescriptorHash防并发，更新overrides.json和描述哈希，映射与原始快照作为事务前提；preview不写。重开时从原始快照重新构建再应用覆盖。MCP发现页提供操作形状与query→preview_edit→change.propose(model.import.edit)路径，未实现操作明确列出，不要求鼠标模拟。

同一源节点下多个primitive现各有对应的子节点，允许单部件变换；父节点与兄弟不被替换。GLB测试增加实际多primitive输入，验证子节点ID、父关系与独立变换。覆盖层单元测试验证子节点先于父节点时仍正确计算矩阵，并拒绝空名、多余字段、非有限数、非单位旋转、零/负缩放及透明底色。

真实项目测试增加预览不写、改名/移动/换底色、映射与原始字节不变、陈旧哈希阻断、失败批次不部分提交、覆盖层撤销/重做和源码/打包MCP预览等价。`artifacts/r6-p37-import-overrides-build.log`、`artifacts/r6-p37-import-overrides-publication.log`终态exit 0；typecheck通过。复制/删除/组合、贴图替换、本地参数化附加部件、重导入、模型编辑器入口与运行时发布仍未完成，本批尚待新的完整生命周期及全量回归，P37不勾选。

## 保留覆盖层的重导入事务

共享registry/MCP新增 `model.import.preview_reimport`，提交使用 `change.propose` 的 `model.import.reimport`。输入指定新暂存文件、expectedDescriptorHash和提交时的expectedSnapshotHash；资源/model/import ID沿用原记录。规划读取旧映射与编辑目标，对账成功后重新应用覆盖层，冲突返回候选身份报告且不写文件；可明确提供一对一同类resolutions。

成功提交原子替换源快照、映射与描述，保留覆盖文件和原许可记录，删除旧快照中不再使用的文件；它们均在事务before状态中，能够精确恢复。新暂存输入不得放在自身导入目录，目标被其他文件占用则阻断。元数据生成增加2 MiB限制，防止写出无法重开的超大描述/覆盖文件。

真实项目测试覆盖：已有改名/位置缩放/底色后更新源，ID与覆盖保留；陈旧描述/快照阻断；结构变化导致已编辑身份无法匹配时返回冲突且原状态不变；显式身份解决预览成功；重导入撤销/重做精确恢复旧/新快照。MCP预览与本地数据按JSON值一致，打包版验证通过。记录 `artifacts/r6-p37-reimport-build.log`、`artifacts/r6-p37-reimport-publication.log`，publication终态exit 0；最新显式解决断言另已执行通过。

这是未发布GLB/glTF导入文档的事务闭环，不是完整P37验收。模型编辑器入口、更多编辑操作、OBJ、材质显式简化、任意网格运行时与游戏包、三格式独立样本矩阵仍缺；本批开始新的完整生命周期/全量回归，P37各未完成项保持未勾选。

本批 `check:p37:resource-lifecycle` 已通过，记录 `artifacts/r6-p37-import-reimport-lifecycle.log`。随后全量检查在format:check停止：model-gltf-source.ts一处格式问题，联合进程终态exit 1；`artifacts/r6-p37-import-reimport-full-check.log`不是全量通过证据。已对该文件运行oxfmt并独立确认全仓format:check通过，接下来重跑全量检查；未修改生命周期所验证的行为。

全量重试已获得终态exit 0：`artifacts/r6-p37-import-reimport-full-check-retry.log`。回归包SHA-256为 `57240dbeab8ee3ce596623f96d314caa44df0f4f03114ca994c4528732afc852`，解压运行、便携卸载、保留用户数据均通过。源码在该检查期间保持冻结；不将此回归包视为R6最终发行，也不覆盖下面随后新增的几何适配。

## 导入文档到视口几何的适配

`model-import-geometry.ts` 将已验证导入文档转换为现有ModelGeometryResult形状，按节点世界矩阵变换顶点，使用逆转置保留平滑法线；镜像反转三角形绕序并返回mirroredParts报告。拒绝奇异/不稳定矩阵、非有限结果及超出既有模型坐标/三角预算的几何，不把源模型改成参数化配方。

UV保持原值，无贴图且无UV时仅生成供GPU布局使用的零UV；有贴图而无UV仍阻断。OPAQUE模式忽略底色alpha，但源材质不改。贴图临时绑定包含图片哈希和采样器，避免同一图片不同采样方式混用；这些是局部绘制绑定，不冒充项目资产清单中的资源。双面与采样设置另行保留，渲染接入必须消费它们。

`check-p37-import-geometry.ts` 验证非均匀缩放、旋转、剪切和镜像下的法线垂直性/单位长度/面朝向、包围盒、UV及原始文档不变；已纳入publication聚合。带贴图GLB测试经真实导入准备再生成绘制数据，比较顶点/UV和图片哈希；相关测试及typecheck通过。尚未接到GPU视口或Player，不构成渲染验收，P37未完成项状态不变。

## 导入预览独立进程

`model-import-preview-executor.ts` / `model-import-preview-worker.ts` 把项目快照读取、覆盖应用和绘制几何构建放在独立Node兼容进程。父进程异步接收reading/building阶段和结果，最多2个并发；默认30秒超时，可取消，进程close后才释放并发名额。工作区registry的readImportedModelPreview复用关闭信号，关闭工作区会终止对应任务。该方法尚未接入renderer IPC。

启动参数固定，windowsHide避免控制台闪现，只传系统目录、生产环境与Electron Node运行标志，不继承供应商/用户凭据。V8旧生代限512 MiB，stderr限16 KiB；这是部分资源约束，不是完整OS沙箱。工作进程中同步原生图片检查器仍有自身20秒上限，取消父worker不保证立即终止已启动的原生图片子进程；需要后续进程树取消接线，不能宣称完整取消所有解码任务。

真实项目测试验证结果几何、阶段顺序、父事件循环可继续、陈旧描述拒绝、启动前/运行中取消、超时、并发拒绝、关闭工作区和退出后进程计数归零。打包新增import-preview-worker/worker.js；源码及打包worker测试通过。`artifacts/r6-p37-preview-process-build.log`、`artifacts/r6-p37-preview-process-publication.log`终态exit 0，typecheck/lint通过。打包worker测试仍由Node测试宿主启动，不冒充真实Electron UI观察；贴图像素传递、renderer接线、真实视口及Player仍待完成。

## 导入预览的已验证图片载荷

导入规划保留内部图片源，服务的普通query/inspect继续排除图片字节；仅previewData向独立预览worker提供同一次完整性重建中的图片。worker按实际绘制绑定选择并按SHA去重，返回原始压缩图片字节、SHA、MIME、尺寸、解码预算和透明度，不传源路径或适配器索引。缺少已引用图片明确失败，不冒充注册资产，也不额外读取外部路径。

真实项目事务测试改用嵌入PNG的GLB，验证图片字节及哈希、绘制绑定、查询隔离，并运行原有导入/编辑/重导入/撤销/取消场景。源码测试与typecheck通过；本增量打包及完整回归待运行。仍未接入renderer IPC/GPU视口/Player，验收保持11/40。

上述图片载荷增量的生命周期及全量回归随后通过：`artifacts/r6-p37-preview-images-lifecycle.log`、`artifacts/r6-p37-preview-images-full-check.log`，会话43018终态exit 0。便携包SHA256为`0c6302f9546734b9e76c547d3978af167e288432afa263b83cf4e1a96ab7bf16`，干净包Codex/语义编辑/沙箱/独立Player、ZIP解压、便携卸载及用户数据保留检查通过。执行期间源码保持冻结；不覆盖下述后续IPC与加载器改动，不是R6发布验收。

## 编辑器预览IPC与ChangeSet工具链继承

新增modelImportPreview/cancelModelImportPreview/onModelImportPreviewProgress受信任IPC，输入只接受请求ID、稳定importId和描述哈希，不接受磁盘路径或可执行文件。请求绑定精确工作区实例，拒绝重复ID、超过两个并发和无效参数；取消后及项目切换后抑制进度/结果回填。registry关闭信号继续取消底层worker。IPC保留ModelDocumentError代码及字段诊断。

真实Electron测试先暴露带贴图ChangeSet提案失败：临时验证registry未继承开发版Player路径，误查bin目录。现通过createPreviewRegistry继承可信工具链，并在成功/失败后dispose临时实例。修复后的`artifacts/r6-p37-preview-ipc-electron-fixed.log`通过真实Electron主进程→Node worker→preload二进制图片往返、阶段进度、陈旧版本和取消检查；该测试仍未打开imported mesh视口，不冒充编辑/渲染交付。

新增浏览器侧导入图片加载器，检查压缩字节SHA、MIME、尺寸、预算和完整绑定；同图不同采样绑定只解码一次，失败/取消释放ImageBitmap。独立测试验证生命周期及异常清理，已与请求隔离测试纳入publication聚合。该加载器尚待ModelEditor消费。新的完整回归以及IPC具体诊断代码断言在本段编写时尚待运行，P37未勾选。

随后`artifacts/r6-p37-preview-ipc-final-build.log`、`artifacts/r6-p37-preview-ipc-final-electron.log`、`artifacts/r6-p37-preview-ipc-final-publication.log`顺序执行，会话25210终态exit 0；真实Electron验证额外断言陈旧版本/取消代码与字段路径。typecheck、lint、studio-ui-contract及全仓format检查通过。本增量完整npm run check仍待后续接线后重新执行，不能引用上一版全量结果作新改动验收。

## 同一ModelEditor的导入网格视口

项目树中的`.import.json`现路由到现有ModelEditor，以描述哈希请求隔离预览；不把原始GLB或GPU缓存当源文件。导入模式复用画布、轨道/平移/缩放、聚焦、轴向、点击/框选、尺寸和源模式；左侧显示稳定ID部件树，右侧显示节点及材质槽。导入描述在源模式只读；尚未接通的变换/撤销/发布按钮明确禁用，Inspector说明编辑接入中。现有覆盖层命令不因此成为已验收的人类编辑流程。

图片加载器已由真实ModelEditor消费。视口使用导入的wrapS/wrapT/min/mag采样设置，必要时生成mipmap；按材质单双面控制背面剔除，背面法线用于双面光照；GPU基础层贴图分配另设256 MiB上限，不能把压缩图片/解码去重误当GPU零开销。深层部件的视觉缩进有界，语义层级保留。源切换/关闭取消预览并释放GPU，失败不冒充最新内容。

真实Electron增量先通过基本贴图与选择，随后损坏快照恢复测试发现普通重试会重建画布、丢掉旧帧（`artifacts/r6-p37-import-viewport-final-electron.log`失败，纹理0而不是2）。已将数据重试与GPU上下文恢复分离：只有上下文丢失/不可用重建画布，普通数据错误保留旧帧。

修复后`artifacts/r6-p37-import-viewport-recovery-build.log`和`artifacts/r6-p37-import-viewport-recovery-electron.log`通过，会话71061 exit 0。960×640、150%真实窗口验证原生控件样式、部件选择、图片像素、源模式往返释放/重建、非默认mipmap/nearest/clamp/mirror采样、双面状态以及损坏快照恢复。图片证据位于`artifacts/p36-model-document-ui-9rfuvu/import-viewport.png`及`import-viewport-error.png`；已目视检查，沿用现有边界/密度/状态语言。完整生命周期与全量回归将在最终源码上重跑；外部三格式完整导入编辑发布、Player及游戏包仍未完成，验收11/40不变。

上述视口增量随后通过最终构建、`check:p37:resource-lifecycle`及`npm run check`，联合会话2836终态exit 0。日志分别为`artifacts/r6-p37-import-viewport-gate-build.log`、`artifacts/r6-p37-import-viewport-lifecycle.log`、`artifacts/r6-p37-import-viewport-full-check.log`。回归包SHA256为`76343c3c37ba33da9dbc6c47157df3ad48151c778038d2fc494a83bbde5f0713`；干净包Codex/语义编辑/沙箱/独立Player、ZIP解压、便携卸载和用户数据保留检查通过。检查期间源码冻结，此处仅追加结果记录。这不是干净源码R6发布验收，也没有验证导入GLB在游戏Player中显示；当前Player网格入口仍只消费OBJ，导入编辑UI与资源发布仍待接通，不改变11/40验收状态。

## 导入前检查与预览的隔离接口

为后续导入对话框新增registry的`inspectImportedModel`异步读接口。工作进程在明确选定的项目相对文件上执行兼容性检查，并从同一次读取结果构建几何与已验证图片载荷；返回snapshotHash、限制报告、稳定节点和材质身份。未通过材质兼容性时返回blocked且preview为null，不提供可误用的降级预览。未创建资源、描述、覆盖或缓存文件，普通inspect/MCP的数据形状不变且不泄露二进制载荷。

检查与已导入文档预览共用同一进程执行器、两个并发名额、30秒超时、reading/building进度、取消及工作区关闭信号；保留原有原生解码子进程取消限制，不宣称完整OS沙箱。本接口尚未接到导入对话框或MCP异步入口，外部文件授权暂存仍待实现。

`check-p37-import-transaction.ts`增加真实工作进程测试：事件循环可响应、阶段反馈、报告/图片哈希及字节一致、检查前后项目文件列表和原始内容不变、透明材质明确阻断、路径越界拒绝、取消/超时、预览与检查共享并发，以及工作区关闭同时取消两类请求。源码测试、typecheck和lint已通过；打包版及新的完整生命周期/全量回归待执行，不沿用上一增量结果作为本次通过依据，验收保持11/40。

该隔离接口随后通过`artifacts/r6-p37-preimport-inspection-build.log`、`artifacts/r6-p37-preimport-inspection-lifecycle.log`和`artifacts/r6-p37-preimport-inspection-full-check.log`，会话56816终态exit 0。回归包SHA256为`026ec74ef443f2c308ccdda2f09f32f3faec330d51b08f9960d6b5652f677000`，干净安装中的Codex、语义编辑、沙箱和独立Player验证通过。期间源码冻结；仍不构成R6最终发布或导入模型的Player验收，也不覆盖之后新增的界面通信接线。

## 项目内文件的导入对话框

新增modelImportInspect与阶段事件IPC，和已有预览共用精确工作区归属、请求ID表、两个并发名额和取消入口。输入只允许稳定模型/资源身份与显式选定的项目相对文件，不接受工具链路径；复制输入选择，防止异步期间改变请求。请求测试覆盖两类任务共享上限/重复ID、输入修改、取消、工作区变化、晚到结果和非法字段。真实Electron接口回归`artifacts/r6-p37-inspection-ipc-electron.log`会话13833 exit 0，检查图片字节和阶段反馈后才提交源快照。

项目文件区新增“导入模型”，通过ModelImportDialog选择已在项目中的GLB/glTF，填写附加依赖和来源许可，执行检查、真实预览、ChangeSet文件预览、确认导入、撤销及打开文档。检查报告保留限制与哈希；尚未支持的OBJ明确说明。ModelEditor复用同一网格/贴图/相机渲染，不构造参数化配方；导入前模式只读，报告不是源模型，预览不能发布或修改资源。沿用Midnight Workshop对话框与表单原语，无全局主题变化。

`artifacts/r6-p37-import-dialog-build.log`及`artifacts/r6-p37-import-dialog-electron.log`会话18510 exit 0。真实窗口960×640、150%验证select字号10px、appearance none、对话框无横向溢出、预览667×413 CSS像素、检查/提案阶段描述不存在、应用后出现、撤销后移除。该UI断言只证明撤销移除描述，不冒充所有文件逐字节回滚测试。截图`artifacts/p36-model-document-ui-WwtJCC/import-dialog.png`已目视检查：工作面占主导、深色层级与表单一致，按质量量表8/10，无零项；尚有只读工具栏冗余，不作为最终完整导入体验验收。

外部模型文件选择、受限依赖暂存、完整导入编辑和资源发布、真实Player仍未完成。当前对话框不是三格式完整兼容性证明，验收维持11/40。本批typecheck、lint与studio-ui-contract通过；新的P15真实界面门禁、完整生命周期和全量回归待执行。

上述对话框增量的P15、生命周期及全量回归随后全部通过：`artifacts/r6-p37-import-dialog-p15.log`、`artifacts/r6-p37-import-dialog-lifecycle.log`、`artifacts/r6-p37-import-dialog-full-check.log`，会话94654终态exit 0。回归包SHA256为`7f6e821917397a6a844eeaaabdb616b4cf69db28279ea733e10571f180898ec7`。干净安装中的Codex/语义编辑/沙箱/独立Player、ZIP解压、便携卸载和用户数据保留验证通过；整个运行期间源码保持冻结。该回归包不构成R6最终发行，也不证明导入GLB的场景/Player消费能力；P37未完成项仍不勾选。

## 外部选定文件的依赖收集与隔离检查

新增私有`collectSelectedModelSource`：可信宿主提供用户选择的GLB/glTF绝对文件名，仅收集其buffers/images声明的本地相对依赖，不枚举目录、不网络获取、不写项目。复用便携URI与联接/符号链接边界检查，打开文件后复核身份，按已检查长度分配和读取，读取结束再次检查长度/时间；总计128 MiB、256文件，glTF JSON16 MiB。它不是完整OS沙箱，也不解码图片或证明模型兼容。目录外依赖仍拒绝，单独授权映射入口待实现。

工作进程新增selected-inspect分支，共用取消、超时及进程上限。收集后直接执行共享导入规划、图片检查和几何适配；仅向可信宿主返回原始快照字节供后续暂存，不返回外部绝对目录。此分支尚未暴露renderer文件选择或MCP；不能让renderer自行提交任意绝对路径。

`check-p37-source-selection.ts`验证依赖闭包、不读取无关文件、源不变、哈希重复一致、缺失依赖、危险URI、目录联接逃逸、大小写冲突与分配前预算，已纳入GLB聚合。事务测试增加外部自生成带贴图GLB的真实工作进程、报告/几何/图片一致、源与项目不变和取消。首次测试误将不同逻辑源路径的初始ID要求为相同而失败；身份协议实际以revisionHash分配初始ID，现分别验证几何/图片等价及同一快照的全部ID/载荷重复一致。未来暂存必须保留逻辑路径，不能用物理暂存目录改变快照身份。源码测试、typecheck与lint通过；打包与新完整回归尚待执行，不更改11/40状态。

该外部收集分支的构建与打包工作进程事务测试随后通过：`artifacts/r6-p37-source-selection-build.log`、`artifacts/r6-p37-source-selection-bundled.log`，会话3330 exit 0；此证据不覆盖下述新增暂存存储。

## 内容寻址暂存与共享导入事务

ModelInputStore以`model-input:<snapshotHash>`引用项目的`.aigame/local/model-inputs`临时输入，保留逻辑sourcePath和依赖路径，不把物理缓存目录写入源哈希/身份映射。写入检查完整依赖闭包与字节哈希，以生成的pending目录最后原子改名发布；读取检查清单、预算、文件类型、路径和全部哈希。重复暂存复用完整快照，缓存最多16项；释放/过期回收入口尚未接通，崩溃残留也占预算，不宣称完整缓存生命周期。

共享ModelImportService新增与sourcePath/files互斥的sourceRef输入，创建/重导入从本地快照读取，正式导入后保存独立项目源副本。ChangeSet预览克隆继承可信的原项目缓存根，因为`.aigame`不被复制；公开命令不能指定这个根。缓存不是正式资源，也不会作为不在项目中的文件添加到事务guard列表。

测试验证逻辑哈希不随项目/缓存位置改变、重复及重开、跨项目隔离、损坏/越界拒绝、只写本地缓存；真实ChangeSet移走外部文件后提案/审批/应用仍可完成，正式源字节和部件/材质ID匹配原检查，撤销移除导入描述。首次测试错误要求审批后缓存损坏必须阻止apply；现依据既有approval精确字节合同分别验证审批前损坏阻断，以及审批后缓存损坏仍只应用已批准字节，不重新取缓存内容。源码测试、typecheck和lint通过，新暂存增量的打包及全量回归待运行，文件选择UI尚未接通。

上述暂存增量的打包事务日志`artifacts/r6-p37-input-store-bundled.log`已记录result passed；进程句柄88871恢复时已不存在，仅依据日志确认测试报告，不追认未取到的进程退出码。

## 工作进程内暂存与可信宿主入口

新增staged-inspect分支：选定文件读取、检查、预览构建和ModelInputStore写入均在工作进程完成，返回sourceRef及预览，不返回sourceSnapshot原始文件包或外部绝对路径。被阻断的模型只返回报告、不创建可用暂存引用。共享Registry新增宿主专用inspectSelectedModel，继承可信项目缓存根，并联合请求取消与工作区销毁信号；未注册为允许任意绝对路径的公共命令。

事务测试验证工作进程暂存与原检查的sourceRef、报告、几何/图片一致，宿主入口等价，返回值不含原始文件包或外部目录，以及启动前取消。源码测试通过；本增量完整回归尚待执行。原生文件选择与对话框sourceRef接线、缓存回收仍待完成，验收仍11/40，不宣称外部文件导入UI已经交付。

工作进程暂存增量的完整回归随后通过：`artifacts/r6-p37-worker-staging-lifecycle.log`与`artifacts/r6-p37-worker-staging-full-check.log`，会话72669终态exit 0。回归包SHA256为`ab2bb9216a7e66651e96e69db60f194a7957807ce39471db1e184c8047515c33`，ZIP解压干净安装、便携卸载与用户数据保留通过。源码在本批运行期间冻结；不是R6最终发行或导入模型Player验收。

此后开始文件选择接线：ModelImportPreviewRequests新增宿主choose回调任务，renderer输入只允许request/import/model/resource IDs，不允许selectedFile；共用任务上限和所有者取消，选择器期间防重复打开，并在选择结束后再次检查取消/工作区身份。单元测试验证取消与项目切换不启动检查worker、选择器取消返回null、身份不可被调用方后改，以及非法输入不触发选择器。该增量单元测试通过，原生dialog/IPC及界面仍未连接，不能算完整选择入口验收。

## 外部文件选择与实际导入对话框接线

新增modelImportSelect IPC：主进程系统文件对话框只选一个GLB/glTF，renderer只传语义ID。选择完成后使用共享请求所有权与工作进程检查/暂存，界面收到sourceRef和预览，提案通过model.import.create继续走现有ChangeSet。用户取消选择保留当前内容；不支持内容不生成可用暂存引用。原始外部文件不被修改，项目内选取路径保持可用。当前没有拖入入口、目录外依赖补选和缓存回收；不宣称完整P37格式支持。

类型检查、lint、studio-ui-contract与真实Electron增量通过，构建/测试日志为`artifacts/r6-p37-external-dialog-build.log`、`artifacts/r6-p37-external-dialog-electron.log`，会话34721 exit 0。Electron测试仅替代系统showOpenDialog返回值，真实执行按钮→preload→主进程→worker→预览→ChangeSet；先验证取消，再成功选择，移除外部自生成GLB后提案/应用仍成功，撤销移除正式描述文件。它不是系统文件选择器人工操作或独立外部资产兼容性证据。

已查看`artifacts/p36-model-document-ui-MB9RAm/external-import-dialog.png`。150%缩放真实控件为10px、28px高、appearance none，无横向溢出，中央预览占主区域。视觉评分8/10（层级2、表面2、文字1、状态1、实际渲染2，无0项）；导入前预览仍保留若干禁用编辑按钮，后续可精简。新增界面的P15与完整生命周期/全量检查待运行，进度维持11/40。

该批P15、生命周期与全量检查随后全部通过，会话40751 exit 0，日志前缀`artifacts/r6-p37-external-dialog-`（p15/lifecycle/full-check）。回归包SHA256为`fc69f188c4730f3369c2fabfa535c29b9184c6342829249c64e13106dd5eab83`，实际重新计算相符。依据逐项直接测试证据验收P37-02，详见`P37-02-ACCEPTANCE.md`；清单、看板数据及下载文档更新为12/40（30%），一致性检查及类型检查通过。下一未完成项P37-03；不把此验收扩展到外部三格式完整流程或Player渲染。
