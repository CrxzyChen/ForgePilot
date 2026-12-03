# N14-05 预览与调试有界合同

2026-11-16 后续显式选择：[N15-05源码调试](N15-05-SCRIPT-DEBUG.md)已接通真实VM断点、下一语句与只读变量。本文旧调试版本、拒绝断言和历史验收保持；新命令不冒充旧版本能力。当前调度以唯一计划修订150为准。

2026-11-15实施前冻结，现已完成有界实现。基线为N14-04的2687份native/1631份host，快照见`artifacts/engine-product/N14/05-preview-debug/baseline.json`。保留90任务/270条原条件和全部失败；本轮冻结的1528份既有检查（含上一轮新增检查）逐字未改。最终1638份host，native未变；A1/A2/A3证据见[验收记录](../../../artifacts/engine-product/N14/05-preview-debug/acceptance.json)。

## 职责、状态和支持范围

- 项目源持脚本、场景、动作定义；DocumentSession持唯一草稿、保存和冲突。调试使用明确保存的来源，普通重启重新编译并创建初始状态；不宣称保状态热更新。
- Application/Runtime仍持唯一活跃玩法会话、Tick、提交和失败状态。普通Player预览由NativePreviewService控制；受控调试沿现有NativeRuntimeOwnerHost/NativeStudioRuntime。二者不得同时拥有活跃游戏。独立无头回放仍为显式隔离验证，不替代也不修改活跃世界。
- Studio只持只读观察、来源/会话身份和用户操作状态；工作区Host持请求、有界诊断、取消和退休，不能为了调试另建模拟器。UI、MCP与SDK发现明确区分游戏SDK操作和宿主调试能力。
- 原生预览支持启动、暂停、单Tick、恢复、重编译重启、停止。受控调试复用已实现的语义输入记录、静止点导出和独立回放；录制默认关闭，原事件/字节/期限预算不变。没有期望哈希的回放只表示执行完成，比较保持NOT_RUN；不保证完整solver检查点、外部I/O或独立Player录制回放。
- 原断点、watch、保状态热更和原生帧Profiler未实现，发现信息与UI必须明确不可用，调用保留原`NATIVE_STUDIO_COMMAND_UNSUPPORTED`拒绝。不能返回空列表冒充已有调用栈/作用域；unsupported请求不得新建owner。
- 编译诊断复用既有结构化位置。普通预览准备worker向Host交付最多4096 UTF-8字节的诊断摘要，至多16行；超出明确OMITTED，不扩容原8192字节预览桥。运行错误只有真实可得的位置，不能从通用错误码猜造行号；无位置显示UNAVAILABLE。摘要关联项目来源修订、预览owner/Tick；控制与输入记录沿原session/generation/revision身份。
- Rendering、Servers、Platform不新增状态；诊断是功能观察，运行耗时/计数不能包装为帧性能资格。

## 顺序与原验收

1. 核对并收敛MCP、UI、SDK描述与实际命令准入，清退未实现能力的成功暗示和无效owner分配。
2. 补通普通预览编译错误的有界定位，接现有受控调试、输入记录/回放和身份显示；普通制作编辑、错误修复、暂停/单步/重启及回放实际验证。
3. 验证普通预览独占、原失败/取消/项目切换/退出退休和输入记录来源拒绝；Windows真实Electron制作及三桌面普通Player/Studio服务路径分别记录。
4. 保留原断言、失败和旧版本；更新唯一计划、架构与清单。N14-06/07不提前完成，外围继续暂停。N13/CA/Web代码缺口、SDK/设备/环境NOT_RUN、性能和设备资格单列。

## 实际落点与旧路径清退

| 模块 | 职责与状态归属 | 替换／保留 |
| --- | --- | --- |
| `contracts/native-debug-capabilities.ts`、MCP `capabilities.list.hostDebug` | 纯描述宿主可用命令、重启语义和不可用能力；不持游戏状态 | SDK描述与冻结操作表不变；五个旧命令保持原错误，描述明确UNAVAILABLE |
| `contracts/native-preview-diagnostics.ts`、`workspace/native-preview-diagnostics.ts` | 有界诊断DTO及Host投影；校验4096字节／16行，显式位置或省略状态 | 清退预览准备阶段只交付code/message、丢弃编译位置的路径；其他诊断worker用途保持原合同 |
| `player-diagnostic-worker.ts`、`native-preview-service.ts` | 冷编译来源修订、准备进程、普通Player控制与失败退休 | 8192字节桥预算、旧控制命令／错误和普通渲染进程不变；不解析stderr猜位置 |
| `runtime-control-service.ts`、`studio-command-registry.ts` | 现有受控会话、输入记录与隔离回放；Host把来源校验与会话安装关联 | UI启动／重启可携带原SourceHandoff，准备前、旧会话退休后、候选安装前核对；MCP旧参数不变；无效调试命令不再分配owner |
| `RuntimeDebugPanel.tsx`、`Workbench.tsx` | 只读会话／代际／修订／Tick及操作反馈；订阅现有帧合并后的观察 | 清退断点／watch成功暗示；接通真实记录／回放。旧普通预览停止状态不再遮挡活跃受控视图与状态栏 |
| `retireRuntimeSessions()`、Electron Main | 工作区关闭／切换／退出先关闭准入，再等待普通预览、受控owner及UI创作退休 | 替换关闭时只等待普通预览、受控会话异步放手的路径；原`retireNativePreview()`仍用于仅预览的独立调用，不是旧owner兼容转发 |

UI不保存第二份玩法状态，调试表单与回执是可丢弃展示。录制沿原3600 Tick／4096输入／4 MiB上限，默认仍关闭；录制会话不支持持久化／外部I/O。重编译重启会重置状态。隔离回放有独立身份，完成执行但未提供期望哈希时`comparison=NOT_RUN, passed=false`。普通独立Player的输入录制、完整solver重放、断点／watch／调用栈／作用域、保状态热更及原生帧Profiler均未在本项实现。

## 验收与独立范围

- Windows真实Electron完成6组制作闭环：新建／编辑源、编译错误导航与修复；普通预览独占、暂停／单Tick／恢复／重启；受控语义输入记录／导出／独立回放；真实玩法异常和UNAVAILABLE位置；未保存源取消／保存后继续；960宽／150%布局、活跃项目关闭／重开及新owner。运行身份和诊断来自真实后端。
- 相同49份保存源在Windows／Ubuntu／macOS各执行4组新普通路径检查：受控到普通交接、独占与控制、准备取消、工作区退休和独立Player暂存运行。每端4份呈现／退休报告通过；另保留原2D／3D共4条普通路径及4条拒绝检查。三端各8组新合同及原7项预览测试通过。
- 另在同一最终构建上验证真实Application `before-quit`：受控会话与普通预览分别保持活跃后退出，均观察到`will-quit`，原生子进程全部结束；普通预览退休报告完整，无强杀。证据为`quit-qoDTOU/result.json`。首次空环境变量导致的测试驱动启动超时保留。
- 原编译诊断4项、RuntimeStore3项、底部订阅5项通过。分层及ADR0029 Contracts／Compiler／Host／Presentation／guard通过；Control仍2/3（原操作预算／取消），组合仍3/4（原冻结SDK）。TS仍原4项，Workbench lint仍原3项。所有1528份原检查文件未改。
- 2687份native及原Rust测试哈希与N14-04完全相同，复用该来源绑定的完整Rust1871通过／0失败／225 ignored，Runtime376及原261项库覆盖；本轮没有重新运行或扩张其资格。
- 测试驱动的初次剪贴板Promise、CRLF比较、过早读取中间发布、选错语义动作和采集器路径错误均保留在独立attempt。最终图形证据为`electron-PeNHXh`；中间通过不冒充最终来源。

N14-06保存／恢复和N14-07发行继续独立。完整Linux／macOS Electron制作不能由服务路径代验。N13-02／08／09／11、CA02实体手柄、Web能力和其他代码缺口／环境NOT_RUN保持原状态。外围暂停，性能、最低配置、长时及实体设备验收均不提升；功能观察中的耗时、帧数与退休不构成性能资格。
