# C11-A1 · 音频共享首个纵切

2026-11-06，实施前冻结。唯一计划 `engine-product-development/1` 的 C11-A1 首个子范围。C10-A3限定退出见其验收；C10整体和性能资格仍开放。本合同不完成动画、复合效果或整个C11-A1，也不授权付费生成、外传、软件安装或对外发布。

## 所有者与输入输出

- 素材库拥有所选声音的精确文件、来源说明、不可变发布身份/版本/hash；库内CRUD不进入项目ChangeSet。新release `/4`才能包含audio；旧 `/1`–`/3`含义不变，不能原地修改发布。
- 本地源工作区与项目捕获沿用现有 `source-import`、`capture`、`store`。只交付选中的一个已就绪PCM RIFF/WAVE clip及其明确的有界来源元数据；不收集全项目、脚本、存档或播放实例。不转码、重采样、修改原字节，不导入MP3/OGG能力假设。
- 库/项目入口均复用 `native-audio-wave.ts`完整容器与PCM解码校验，不只信任扩展名/header。限制保持文件25MiB、decoded64MiB/clip、原声道/采样率/时长规则、库256文件/256MiB/metadata2MiB。校验后不在库缓存PCM。发布从blob重新核对sha/长度与音频准入，不能通过伪造release绕过。
- 目标项目只拥有所选release的独立副本和目标语义ID。现有 `planSharedAssetInstall`/文件批准事务统一更新manifest/catalog/lock，复用旧冲突、来源校验与失败无部分写入。audio安装首次提升lock `/3`并保留旧记录；旧lock不得承载audio，`/3`继续正确读取静态/环境安装。
- 新audio副本仍在原 `assets/library/<slot>/` 范围；runtime catalog只增加明确audio资源。安装不创建bus/listener/voice或触发规则，不改场景，不引用库的绝对路径。尊重已选项目与catalog版本：不支持音频的合同明确要求单独迁移，绝不偷偷改SDK/Project版本或降级已有catalog。
- 运行宿主仍通过普通项目编译、音频准入和原资源/设备输出；不读取库地址、不新增音频SDK或运行时分支。游戏逻辑自行选择voice/触发，库不拥有它们。

## 预览和界面

预览沿用已有最多两个import-preview子进程、有限期限和取消。DTO为显式audio分支，绑定release/资源hash及实际检查的采样率、声道、帧数、decodedBytes；一个原始WAV data URL限 `4*ceil(25MiB/3)` 个base64字符及固定前缀，metadata保持小而有界。不能以试听载荷绕过文件限额。浏览器播放解码不支持/设备失败须显示错误，不因此修改或静默转换库源，普通原生支持另外验证。

Studio管理器使用原主题与共享库流程，增加audio筛选、WAV文件选择、时长/格式、显式播放/停止和错误状态，不自动播放。切换资源/版本/库、移除连接、关闭或卸载须停止并释放src/监听器，迟到preview响应必须匹配当前选择，不能复活旧播放。继续保留明确候选、发布和项目事务确认；库管理不得要求一个游戏项目存在。

清退非mesh默认image/material、未知预览默认model/material等被替换假设。按真实类型选择处理器，不另建audio-store或audio-installer转发路径。模板说明只改真实template源，不以模型知识迁移配送音频规则；如果本子范围不改模板，不宣称模板能力已升级。

## 验证范围与原失败

定向验证：无活动项目WAV草稿/完整预览/不可变发布；所选闭包与原字节；旧release/lock兼容及新类型版本拒绝；非法WAV/非有限PCM/摘要损坏/容量/陈旧head失败；按需项目副本与取消/冲突无部分写入；预览停止/替换/关闭/迟到响应和worker回收。

以中立合法音频项目及实际已采用Demo声音建立纵切：经普通项目准备与既有批准文件事务安装副本，另用正常游戏创作绑定其目标ID，普通Player/NativePreviewService验证输入触发、重复、停止、暂停恢复与退出。保留已安装项目合同，不把浏览器试听或手写compiled source当原生交付。仅复用当前来源覆盖的native构建；本次TS/UI变更不默认重建无改动native或重跑9轮画质性能。

真实检查、失败与忽略分别记录。声音真实听感、设备矩阵、完整跨项目升级回退/离库运行矩阵留在明确适用验收；A2不能被A1副本设计自动完成。C04保存wall748.7807ms、读档首次呈现约113–114ms、C10旧22PASS/2FAIL、设备兜底208B聚合断言、44B历史frame-target和稳定60Hz欠账保持原来源，不由此纵切覆盖。
