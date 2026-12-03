# N12-12：基础能力纵切总验收与旧路径清退

状态：DONE（来源限定功能，A1/A2/A3均PASS）。2026-11-13 用户授权实施；冻结为 `artifacts/engine-product/N12/vertical-before-02`，计划原修订91、2489个native输入、1547个host输入及全部既有脚本/断言字节。第一次冻结仅因旧文件时间早于ZIP可表达范围失败，部分归档保留且不作证据；第二次仅规范归档时间，不改源文件内容。最终聚合证据为 `artifacts/engine-product/N12/vertical-acceptance-01/acceptance.json`；唯一计划修订93，N12基础12项/36条条件完成，N13尚未开始，性能及设备资格独立。

## 职责与状态

Application组合唯一Runtime与Presentation的执行和生命周期；Runtime持权威Tick、准入、提交、失败隔离和恢复安装；World只持组件/关系。Physics/Navigation/Animation/Text/Audio/Rendering/Resources/Storage各持其已有领域状态。Platform提供实际设备/OS事实与I/O，Host提供进程、传输、退出和工具入口。总验收只消费这些接口，不增加第二运行库、World副本、跨域缓存或每Tick诊断转发。

创作源、显式版本与SDK声明不等于运行支持。矩阵逐项区分创作/Compiler准入、Game SDK、唯一Runtime、普通Player、Studio服务、完整Workbench及设备资格。旧版本严格子集仍是受支持合同，不能为清理“legacy”字样而删除；只有已有唯一替代者的重复实现和临时转发才清退。

Animation复用既有时钟、事件、根运动、姿态与恢复合同；不新增骨骼/状态机能力声明。Scene/Behavior仍按已登记的受限组合、模板和作用域执行，不承诺任意热替换、任意多World或编辑器内完整运行。单Scene物理维度保持显式，mixed展示不等于同一求解器同时运行2D和3D。

## 原验收与实施顺序

N12-12原A1/A2/A3文字不变。

1. 核对全部N12前置及实际源码/版本档案，建立每项能力的状态、调用、公共SDK和目标证据矩阵。修正过时文档，不扩大实现范围。
2. 审核被替换路径、临时兼容分支和所有权副本；严格区分保留版本策略、测试专用Inspection与运行旧路径。冻结后逐项清退，并核对原断言。
3. 普通2D/3D物理与导航场景复用原工程、脚本与业务断言，补齐跨目标测试宿主；中立mixed工程实际组合文字/图集、音频、渲染、SDK状态与存读。各目标运行同一源，保留实际失败与退休回执。
4. 新建2D/3D/mixed模板、准入、SDK类型和离线原生构建说明分别记录。原51+51、Rust、ADR0029和分层门禁按源码/工具/运行范围决定复验或严格绑定复用，不能只引用旧PASS标签。
5. 实际验证通过后更新唯一计划与全部当前文档镜像；性能、设备、其他架构/发行环境及安装/签名/发布独立。

## 已发现的清理项

| 项目 | 分类 | 处理与验收要求 |
| --- | --- | --- |
| ADR0029首段仍写N12全部未开始；依赖表缺N12已登记边 | 文档过时 | 按实际29域机器政策逐项同步，不增删机器依赖上限；源门禁仍必须通过。 |
| Physics/Navigation普通脚本硬编码PowerShell/python | 检查宿主过时 | 调用N12-11已有跨目标进程检查，Unix使用python3。原Windows进程拒绝断言迁至同一个既有检查所有者；业务断言、fixture、保存/恢复和失败条件不改。三目标各四场景复验。 |
| 前置任务仍有来源/设备限制 | 有效合同 | 在总矩阵保留版本/目标/实际入口范围；不把编译事实、假设备、注入输入和性能未测写成支持全量功能。 |

## 原失败与资格

冻结基线：当前原Rust1748 PASS/0 FAIL/223 ignored、原Player/Studio各51项、ADR0029八组28项、分层330负控和普通构建隐私88项通过。TypeScript原四个诊断仍FAIL；原GPU八项7 PASS/1 shadow顺序FAIL及历史原始记录保留。新的失败需逐项分类，禁止删断言、改预算或只重写PASS。

真实目标限定Windows x86_64 MSVC、Ubuntu24.04.2 x86_64 GNU/X11和macOS26.2 Apple M4/aarch64。Ubuntu无EWMH窗口管理器的焦点限制、正常Electron沙箱配置前提及Mac需解锁桌面的前提保留。实体IME/触摸/手柄/热插拔、音频质量、不同DPI/驱动矩阵、最低硬件、耐久和性能均不能从本项功能运行推导。

## 最终职责、状态与调用核对

本轮没有修改生产native/Host代码、SDK实现或任何允许依赖边。下表按实际所有者核对；完整22项版本/支持声明及目标差异见 `artifacts/engine-product/N12/vertical-matrix-01/matrix.json`，实际29域依赖仍由ADR0029机器政策与分层门禁约束。

| 模块 | 唯一状态与职责 | 调用边界 |
| --- | --- | --- |
| Platform API / Drivers | 端口合同；OS窗口、输入、文件、图形与音频设备事实及设备句柄 | Drivers实现端口；不持World、文字布局、混音图或存档语义。Host组合真实端口，上层消费版本化能力与事件。 |
| Resources | CPU字节、解码内容、有界读取和CPU租约 | 消费文件提供者；不持GPU代际、图集、World或存档事务。 |
| Text | 项目字体、fallback/shaping、CPU字形与排版结果 | 输出文字与字形数据；Presentation决定UI布局/显示，Rendering持图集与GPU上传。 |
| Rendering | RenderScene、可见性、GPU资源代际、字形图集、功能档位及有界效果 | 消费Presentation提交、Resources/Text数据和Platform图形端口；降级服从显式required/optional策略，不回写World。 |
| Audio | 声部、混音、总线、低通、立体声像与音频内容 | Runtime/World Systems发语义播放命令，Platform持设备流；不把设备I/O混入World权威状态。 |
| Physics / Navigation / Animation | 求解器、地图/路径/避障、动画时钟/姿态与已登记恢复状态 | World Systems提取/同步，Runtime定序和安装恢复；不反向拥有Application/Host。 |
| Storage | 存档作业、容器、校验及原子提交 | Application协调Runtime/Presentation捕获和候选恢复；Platform只做文件I/O，不理解World与版本语义。 |
| World / Runtime / Application | 组件与关系 / 权威Tick、准入、提交与隔离 / 单会话编排及生命周期 | 仍只有一个Runtime；Scene/Behavior受限合同、确定性边界和失败会话处理不扩大。 |
| Presentation / Interaction / Host | View与显示历史 / 输入意图与路由 / 原生端口、进程和传输 | Presentation通过Rendering接口提交；Interaction转换平台事实，Runtime决定权威操作；Studio服务不创建第二模拟器。 |

Windows档案含22项，Linux/macOS各20项：后两者没有声明 `platform:clipboard` 和 `platform:gamepad-input`，required请求不能因此被准入。声明中的 `ordinaryValidation=NOT_RUN` 是编译产物的固定支持声明，不是实时测试回执；本轮外部证据单独记录，没有把声明改成设备资格PASS。

## 三目标普通纵切结果

| 真实目标 | 本轮普通Player/Studio | 本轮新建工程/Doctor | 本轮原生导出并启动解压入口 | 完整Workbench / 无头 |
| --- | --- | --- | --- | --- |
| Windows x86_64 MSVC | Physics 4 + Navigation 4 + mixed 2，10 PASS | 2D/3D/mixed，3 PASS | 3 PASS | 当前来源N12-11证据复用，Workbench PASS / 无头5 PASS |
| Ubuntu24.04.2 x86_64 GNU/X11 | 同源10 PASS | 同源3 PASS | 3 PASS | 当前来源N12-11证据复用，Workbench PASS / 无头5 PASS |
| macOS26.2 Apple M4/aarch64 | 同源10 PASS | 同源3 PASS | 3 PASS | 当前来源N12-11证据复用，Workbench PASS / 无头5 PASS |

Physics/Navigation各维度复用原fixture、SDK脚本与全部业务断言。mixed组合2D形状、实际3D提交、多语言项目字体/字形图集、base渲染档位、32声部/三总线及400/600 Tick文件存读；两个普通Host均有实际呈现帧、恢复回退与资源/线程退休证据。导出走同一 `StudioGameBuildService.build.native`，校验包并启动可信解压入口。生成器、命令及离线前提见[样板说明](../../../fixtures/engine/vertical-slices/README.md)。已有依赖/字体/本机构建产物齐备可复现，不声明首次安装离线，也没有模拟断网。

原51+51本轮重新运行分析器，对固定输入、二进制与原记录核验；不是重新执行两次原工作负载。Rust1748/0/223、ADR0029八组28项、普通构建隐私88项、完整Workbench与无头证据均先核对当前native/Host来源、工具及二进制后复用。原完整Rust和Workbench没有在本轮重复运行。分层29包/330负控及TypeScript检查本轮重新执行；后者仍为原四个诊断，没有新增诊断。

关键证据（路径相对仓库，全部由总验收记录哈希）：

- `vertical-audit-01/result.json`、`vertical-matrix-01/matrix.json`：源码/原断言/退休与支持档案核查。
- `physics-ordinary-vertical-{windows,linux,macos}-01`、`navigation-ordinary-vertical-{windows,linux,macos}-01`：原物理/导航双Host纵切。
- `vertical-mixed-windows-02`、`vertical-mixed-linux-01`、`vertical-mixed-macos-01`：组合显示、音频与真实存读。
- `vertical-generated-{windows,linux,macos}-01`、`vertical-export-{windows,linux,macos}-01`：新工程准入和开发导出后启动。
- `vertical-evidence-{linux,macos}-verified-01.json`：远端原始报告与归档逐文件哈希核验；三端native/Host相同，远端8个运行脚本也与本机相同。
- `artifacts/engine-product/N11/ordinary/vertical-current-source-01-analysis.json`、`artifacts/engine-product/N11/boundaries-SeqHMX/result.json`：原51+51重新分析与本轮330负控。

以上未带前缀的证据均位于 `artifacts/engine-product/N12/`。

## 清退与失败记录

495个既有退休路径逐项核查为不存在或无实现文件的空目录；`crates/script-host`、`studio/runtime`没有恢复。没有发现本项需要删除的第二套生产Runtime、Server或Driver。本轮删去Physics/Navigation普通脚本各自的Windows进程检查，改用N12-11已有 `desktop-platforms/processes.mjs`；原进程状态断言在同一检查所有者中保留，只有Unix Python入口选择和检查宿主迁移，fixture与业务断言字节不变。

保留的 `Text legacy`、Rendering未声明功能策略、Physics旧checkpoint、Storage容器和Application候选恢复均是显式受支持版本或单一恢复合同，不是已被替代的运行旁路。ADR0029五处依赖表记录已对齐实际Interaction、Platform API、Drivers、Storage、Application政策；没有改变机器允许边。

新增mixed首次运行因把audio脚本组件错误列入builtin清单，受到原编译器 `NATIVE_BUILTIN_UNSUPPORTED` 正确拒绝；只修正新fixture中新增对象的builtin声明，未改准入和断言，失败目录 `vertical-mixed-windows-01`保留。冻结第一次ZIP时间范围失败亦保留。原四个TypeScript诊断和GPU shadow顺序FAIL的来源、原文与历史失败不覆盖、不豁免。

Linux/macOS验收完成均无残留Player/native构建进程；Linux sandbox helper保持原1000:1000/0755，本轮未调整系统权限。Mac本轮ToDesk连接已关闭并复查系统重新锁屏，有限时的caffeinate已退出；未修改锁屏策略。最终本机进程、计划原文、当前文档镜像和证据哈希收尾记录见 `artifacts/engine-product/N12/vertical-final-closure-01.json`。

## 完成范围与后续

N12基础12项功能集合在列明版本、目标与来源上完成；不等于Godot全能力、所有平台支持或引擎产品全部完成。唯一计划保留80项/240条原条件，61项DONE；除N12-12外其余79项任务对象相对开工冻结不变。当前推荐能力游标N13-01仍NOT_STARTED，本次没有启动N13。

性能N08/N09/C11、实体IME/触摸/手柄/热插拔、可听质量、跨显示器DPI、最低硬件、耐久、驱动与其他发行环境均独立。Linux Wayland、其他CPU架构、移动/Web/联网等没有被本轮证据覆盖；安装/签名/公证/发布未执行。
