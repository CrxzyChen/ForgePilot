# Studio 可选外部美术工具

2026-11-10；状态：AUTHORING_DELIVERED / NATIVE_ANIMATION_NOT_ADMITTED。Blender＋MPFB2 的可选创作工具、真实制作、完整 GLB 导入回退与 Studio 动作审阅已贯通。原生游戏的完整人物动画绑定仍受现有 4 MiB 单源合同限制；创作链路通过不代表该运行能力通过。没有新增 Blender／MPFB 游戏运行时依赖。

## 职责与状态

- Studio 主进程拥有机器本地工具配置、能力探测、有限制作任务和取消；路径不写入游戏源或发布包。
- Blender＋MPFB2 是可选外部制作工具。后台只执行引擎随附、版本固定的制作脚本和结构化参数；不从模型、项目或 UI 接收任意 Python／shell。
- 制作任务保存参数、工具版本、源工程、输出哈希、许可与日志。失败、超时、取消与程序缺失有明确状态；不自动下载、安装或付费重试。
- 编辑源保留在制作任务目录，导出副本使用已支持的材质与动作合同。不能以静默删除表情、贴图或动作冒充兼容。
- 完成的输出复用既有模型准入、候选审阅与单次确认导入。候选登记不等于人工选择，不修改项目权威文件。
- 项目只接收选定模型及必要依赖、导入设置和来源记录；导入走原 ChangeSet。游戏构建和运行不启动 Blender，不读取本机工具路径。
- 没有配置工具的电脑仍可审阅、构建、运行已导入资源；仅制作／重新生成不可用。

## 首个人物范围

沿用《星田远航》的自然人体比例、舱内工作服和已有角色参考，制作可编辑人物候选。优先使用 MPFB 完整面部骨骼，将眨眼、注视及轻微表情烘焙为普通骨骼动作；捏人参数可在导出副本中固化，原源工程仍保留参数。若实际工具无法保留这些动作，明确失败并调整方案，不降级成静态人像。

本轮不宣称完成口型语音系统、角色控制器、整套农业交互动作或全游戏美术；不替换现有已采用人物。

## 冻结的验收范围

- [x] 工具缺失、错误路径、版本不符保持可诊断，其他项目功能可用。普通 Electron 实际空资源／完整资源探测各 3 项通过。
- [x] 结构化任务参数、单任务上限、取消、超时与失败回收通过；无任意命令执行入口。还验证了损坏的持久任务不覆盖原文件、取消不登记、同源登记幂等。
- [x] 实际 Blender＋MPFB2 生成，保存／重开源工程，版本与来源可追踪。源工程重开核对 163 根骨骼、13 个编辑形态、4 段动作和 10 张内嵌贴图；原文件哈希保持。
- [x] 导出 GLB 严格候选准入通过；尺寸、法线、蒙皮、贴图和现有 128 MiB 预览资源预算有效。原生动画源快照限制另列，未放宽。
- [x] 实际多角度及动作检查：睁眼／半闭／闭眼、注视、轻表情、自然站姿组合已做原生 GPU 视口逐时刻采样和检查。不是完整动作库或逐帧电影级验收；近景局限见下文。
- [x] Studio 设置、制作、取消、候选审阅交互通过。取消／失败恢复由定向交互及真实子进程检查覆盖；普通 Studio 真实制作约 11.4 秒，四段动作有不同实画，复开审阅未重复生成，缓冲／纹理释放配对。
- [x] 隔离 `/7` 项目通过原单次确认导入与精确回退；真实项目只登记待审阅候选。完整 GLB 原字节、1 skin、4 clips、39 animation channels、10 images 和 9 materials 保持，回退清退新增文件并恢复原清单。
- [ ] 导出资源的原生游戏动画运行验证不依赖 Blender 或 MPFB 路径。无新增游戏运行时依赖、普通项目编译已验证；该项目入口为空，不能据此认定人物动态绑定已运行。实际动画快照因原有 4 MiB 限制失败，保留为未完成能力。

## 工具与交付入口

- 复用 Steam Blender `D:/SteamLibrary/steamapps/common/Blender/blender.exe`，实际版本 5.2.3 LTS；没有改 Steam 安装、系统 PATH 或个人偏好。
- MPFB 2.0.18 在 `tools/external-art/mpfb-2.0.18/mpfb`，核心 CC0 资源在 `tools/external-art/makehuman-data`。插件官方 SHA-256、两包完整 ZIP CRC 和解压路径均已检查；下载记录与许可范围见本机目录 README。
- Studio：设置 → Studio 设置 → 外部美术工具；资源 → 本地人物制作。制作与源工程归机器本地任务目录，模型经现有候选审阅进入项目。
- 实际《星田远航》任务：`external-art:966ad978-ed2f-4d69-aa03-a7d48b70fa4f`；候选 `starfield-technician-mpfb-v1.glb`，仅待审阅，未自动采用。
- 已通过实际 Studio 界面打开该候选并播放 `idle_with_face`，完整人物正常显示；制作耗时 14.5 秒。候选 GLB 与隔离导入验证的原始 GLB 哈希相同，项目 `assets/imported` 尚无该文件。交付记录：`artifacts/studio-external-art-20261110/delivery.json`。
- 本轮构建：`artifacts/studio-external-art-20261110/electron-final/main/main.js`。

## 证据与边界

- 后端：`studio/external-art/service.test.ts` 与现有模型修订测试，实际失败和修复记录保留；全 TS 仍有两项既有错误（`composite-effect.ts` 的 SDK 解析、`native-weather.test.ts` 布尔类型），未伪报全库通过。
- 真实设置／缺资源：`artifacts/studio-external-art-20261110/ui-unavailable-FlDntT/integration-result.json`。
- 真实设置／资源齐全：`artifacts/studio-external-art-20261110/ui-ready-ek12HG/integration-result.json`。
- 普通制作与审阅：`artifacts/studio-external-art-20261110/ui-character-K2XFiN/integration-result.json`；同任务近景：`ui-face-3fbxdT/integration-result.json`，均 5/5，无网络调用或第二次生成。
- 单次导入、编译、回退：`artifacts/studio-external-art-20261110/roundtrip-01/report.json`。编译入口为空，不冒称场景内人物已运行。
- 源工程重开：`artifacts/mpfb-character-research-20261110/generate-05/source-reopen-verification.json`；独立 Studio 渲染器：`artifacts/studio-external-art-20261110/visual-05/`。

保留的失败包括首版 glTF 四位小数切线与法线不正交、第二版纹理角色计账超过预览 128 MiB，以及动画源／身份映射快照超过 4 MiB。切线改由现有 MikkTSpace 从保留的 UV／法线准备；按皮肤、衣物、毛发、鞋和眼部实际用途分配贴图分辨率，未放宽预览预算。皮肤／衣服保持 2K，眉睫使用柔边透明，其他表面保持正确的不透明类型。

MPFB 的完整原始权重保留于 `.blend`；导出按现有四权重合同归一最大的四个权重。受影响顶点与丢弃量写入 recipe，不能声称与全权重动作数学等价。当前为标准 PBR 预设；基础衣发、皮肤微细节、闭眼细线及睫毛交叠仍待美术打磨。

## 后续原生动画交付

ADR 0026 明确区分 standalone parser 的 64 MiB 与 workspace/native 的 4 MiB 单源限制。实测第二版紧凑 source 约 11.75 MB、mapping 约 7.07 MB；去缩进或按九个原始网格简单拆分仍不足以通过，不以低质全身减面或改常量冒充修复。

下一步应单独定义版本化、无损的动画源交付合同，统一写入、读回、重新导入、发布、回退与解码内存计账；保留旧版本拒绝、单源和总预算、语义 ID、版本及哈希校验。压缩封装或静态权重与骨架／动作分离仅是候选方案，本轮没有实现或改变运行时合同。
