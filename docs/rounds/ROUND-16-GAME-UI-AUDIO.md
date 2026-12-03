> 历史资料：2026-10-17 已退出活动推进；不得按本文继续旧任务。当前入口：[引擎成品开发](../development/ENGINE-DEVELOPMENT.md)。

# R16：游戏 UI、文本与音频

2026-10-10 原七个实际144DPI滚动旅程已用现有完整源码等价原生观察器执行，35原断言/14数据损坏控制通过，224声音启停对退场。滚动访问量逐窗口0/25/25/24/24/24/0，最大25≤原48节点预算；部分可见行最大21，总保留节点最大25，全部退场为空。原WHEEL输入/键鼠命中/截图/焦点/音频断言未改，真实posted事件与同source/viewport/DPI的计数增量已对齐，旧记录与默认Release二进制不变。f32滚动规范化的非精确12/24px标志保留，不冒充精确偏移/测量开关或完整性能资格。原20工作指标现16项在声明范围内有证据、4项未测；P86-02原四FAIL、正式33/48及R16 3/6保持。见currentR16ClosingAssembly/scrollWorkSupplement，原始：`artifacts/engine-functional/r16-native-ui-scroll-work/run-97u1bqqi/result.json`，审计：`artifacts/engine-functional/r16-native-ui-scroll-work/audit-11jkl602/result.json`。


2026-10-10 R16结项工作量补充已从原始记录重新汇总：39轮Studio/30052次发布及应用、30轮实际144DPI Player/12973次呈现，原输入、截图、审计和失败均未改，未重开窗口或长测。原20项工作量指标中14项在明确观测范围内通过，6项仍未测，未用空值填0。18个runtime会话的模块编译数保持1、完整世界快照数不增加；两端4次PCM解码/1.536MB共享、热重复解码0、32声音峰值、队列/加载退场已核对。7项FP仅映射到支持范围，不表示整轮规则或数值资格通过。48945绑定检查通过，Studio旧资源范围仅对已证明的两音频模块和preload错误路径修复作限定准入；默认时序/完整RSS不继承。P86-02原四FAIL、正式33/48和R16 3/6保持。见currentR16ClosingAssembly/workCountersSupplement及`artifacts/engine-functional/r16-closing-work-counters/run-2dhyrcp8/result.json`。


2026-10-10 原P86-02四案例结项检查已实现并执行，结果4FAIL，正式验收未提升。21项控制通过；15个选定报告的64263项源/证据绑定已核对，原始artifact均未改。重算18个runtime会话、九个Player窗口及三组Studio有限采样峰的156项已有数值，当前这部分无超预算；这不覆盖整轮数值资格。9+30周期同DPI增长最大94.55078125MiB仍为ALERT，零中心趋势容差未标定；Studio默认GPU逐帧时序、完整测量开关资格及整轮工作量/FP汇总仍缺。第二物理输出按负责人暂缓。旧P84合同63源码/二进制绑定变化；当前P86 v4完整声明绑定MATCH，未用后者自动准入旧整轮范围。原112个Rust忽略、全部旧FAIL保留，不自动排除设备case。原始逐项标准、正式依赖/状态、33/48及R16 3/6保持；仅P86-02 runner从未实现登记为可执行，失败结果存于currentR16ClosingAssembly，未写roadmap结项。结果：`artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json`。


2026-10-10 源码复现并修复一处真实异常路径泄露：preload.subscribeNativeUi先注册IPC监听，再await watch；invoke抛错原来跳过清理。真实隔离Electron基线2PASS/3FAIL，一次异常残留1监听、30次并发异常残留30监听，失败后迟到发布调用旧回调1次。现try/catch移除监听并原样抛出错误，原五控制全部PASS、三项残留变为0；成功订阅/发布/ACK/取消不变，类型检查和定向lint通过。此缺陷不证明历史成功长测发生同类异常，不解释全部RSS增长。P86 v4仅对此一文件的精确可逆异常清理作限定准入，并绑定五项新真实IPC证据；旧窗口/截图/设备原件不变，未宣称旧Studio整包在修改后重新执行或继承性能资格。53668项源/证据绑定，四项集成仍支持PASS、原案例/依赖未提升。完整规划检查因P69-01 SDK声明旧hash FAIL，旧ui2-electron-delivery因Cargo.toml旧前置hash无法执行，原3控制不计PASS；以上限制保留。第二物理输出仍暂缓，正式33/48、R16 3/6，完整内存归因与数值资格未完成。状态见preloadUiSubscriptionFailureOwnership；证据：`artifacts/engine-functional/R16/P86-01/run-v4-dbfj7vm5/result.json`。


2026-10-10 P86默认/观测入口功能对照补齐：当前四项集成支持证据PASS，原验收标准和性能预算未变。原版Release Player实际144DPI的6窗完成180条原断言、138条输入各提交一次、9对RGB图相同、192对声音启停及30钩子回收；三组完整输入旅程包含主动失焦/恢复、尺寸改变、隐藏/禁用捕获释放、重复/孤立键事件。当前源码Studio的6窗在原DPR1/1.5/2完成120次原输入、129对RGB图、192对声音启停，原100ms P95限制全部通过。两个独立审计及16条原始Player拒绝控制通过；集成装配53627绑定、11条拒绝控制通过。第一pending全量比较FAIL保留，V2仅把异步队列瞬时占用从语义身份中分开并保留原256界限和两侧完整账本。旧150%连续输入的2次焦点/尺寸失败仍FAIL、原因UNEXPLAINED、完整测量中立性INCOMPLETE；本次功能对照不替代旧失败或完成整轮RSS/GPU/CPU资格。物理第二输出仍按负责人暂缓；正式33/48、R16 3/6及原依赖不变，P86-01仍PLANNED、原案例NOT_RUN，runner指向v3。旧currentP86IntegrationWork保留，新入口见currentP86FunctionalEntryParity。证据：`artifacts/engine-functional/R16/P86-01/run-v3-zrtw9lcu/result.json`。


2026-10-10 负责人“没有 先跳过”：暂缓第二真实输出的Studio/Player物理A→B→A，继续P86两端集成；原音频C3仍FAIL/INCOMPLETE、物理检查NOT_RUN，不再自动催设备。P86原四案例入口已执行：C1/C2/C3 PASS、C4 FAIL/INCOMPLETE，49864当前绑定无执行中变更、11拒绝控制通过。同一SDK声音在两个真实宿主640状态匹配，Studio普通/观测700发布相同；三倍率两端同UI文档12项命中与6组隐藏/禁用释放对照、人工/MCP同IR与4拒绝审计、6模板初始化及3次本地规则保持重开均验证。100%原生输入仅复用既有字节相同夹具/二进制/字体的限定准入，第一适配器未处理此范围的FAIL原件保留；原150%UI开关的两次焦点/尺寸失败仍未解释，C4不作通过或全性能资格。P86 runner登记AVAILABLE，因P85-02未验收，正式任务/依赖仍PLANNED/原样；当前工作状态见currentP86IntegrationWork。正式33/48、R16 3/6不增，无产品/SDK/预算/系统设置/安装发布改动。证据：`artifacts/engine-functional/R16/P86-01/run-dmrtldvt/result.json`。


2026-10-10 普通Player双设备采集/分析准备完成：直接使用当前Release Player及既有设备stdio口，原700Tick/32voice/fourclip SDK旅程保留，准备两次真实语义设备选择、1/2/3代与160次声音启动/退出和两端点回录；原十二音量/声道阶段、1ms时钟边界、源位置及包连续性断言保留，独立检查旧端点静音与窗口不跨下一动作。V1仅执行准备/缺设备退出，检查发现延迟窗口边界可跨已过去动作，V2显式收紧并保留V1原件；生成代码可逆，五项原负控和三项新增越界拒绝通过。实际普通入口仍1端点，TWO_ENDPOINT_FIXTURE_REQUIRED在任何Player/录音流启动前退出，分析器明确拒绝缺失录音；没有正式物理A→B→A、32声音切换正向检查或C3通过声明。Studio v3和Native v2现均有待真实第二输出的入口，下一步只能在外部设备状态改变后继续物理验收。当前辅助音频3PASS/1FAIL、正式33/48与R16 3/6保持，无产品/SDK/系统设置/安装发布改动。证据：`artifacts/engine-functional/r16-two-device-player/prepared-v2-b8ogqg9w/result.json`。


2026-10-10 Native双端点回录器隔离构建完成：原SINGLE_ENDPOINT_REQUIRED源码/二进制与安装CPAL保持不变；新有映射版本使用实际WASAPI GetId身份去重及default/other两个角色，观测用语义哈希ID，不凭标签/指针/数组下标选设备。原包标志、位置、QPC、容量及零采样测量时钟保留，COM身份查询分配已释放。20.67秒离线构建通过，旧CPAL两个编译警告保留未修。实际只读枚举仍1端点/0流、fixtureReadyfalse；正常入口TWO_ENDPOINT_FIXTURE_REQUIRED、非法角色OBSERVER_ROLE_INVALID两失败均保留，三项只读/拒绝检查通过；没有回录或物理A→B→A通过的声明。下一步准备原普通Player700Tick旅程配对观察与结构化设备stdio请求驱动，硬件第二端点仍必需。当前四音频案例3PASS/1FAIL、正式33/48及R16 3/6不变，无产品/SDK/系统设置/安装发布改动。证据：`artifacts/engine-functional/r16-two-endpoint-packet-observer/prepared-z1fqdp0l/preflight.json`。


2026-10-10 P85-02-C3双设备准备：当前系统/真实Studio后台均仍只有一个可用C-Media输出，历史HK SoundSticks4端点不在Present集合；NVIDIA控制器不是已出现的第二输出端点。Studio新版入口保持原96启动/暂停/两恢复断言，并准备137/149提交Tick的真实A→B→A、额外64启动及实际context越过未来启动时刻后再切换的检查。中立夹具/renderer已编译但未执行物理旅程；只读设备检查通过，实际上下文/启动/解码均0。正常入口首次运行明确DEVICE_TWO_REQUIRED失败，generation0/selectednull/0contexts/0starts，未激活任何设备；不把单端点或预备入口当验收。另发现Native原回录器硬要求SINGLE_ENDPOINT_REQUIRED，必须保留旧源并增加有映射的双端点观测版本，不能接上设备后直接复用旧回录器。产品/系统设置无改动，C3仍未测，当前四案例3PASS/1FAIL与33/48不变。方法：`artifacts/engine-functional/r16-two-device-studio/prepared-4x_rkfz4/method.json`。


2026-10-10 P85-02当前同四案例汇总完成：C1/C2/C4 PASS，C3因仅一个真实端点的A→B→A切换未测而FAIL/INCOMPLETE，整体仍FAIL；17个拒绝控制通过，50244来源绑定。原700Tick连续发布前缀、原动作与96启停/4解码完整，实际两候选捕获末Tick均701，额外末行无audio；不改原始记录、不减负载。首版汇总错误地把末Tick要求为700且把distinctDeviceSwitch:false当成字符串，2PASS/2FAIL及其审计错误保留，V3只显式修正字段适配并移除无授权的额外1秒输入检查，不增加性能容许。完整语义标志及编译后代码补核对两个当前模块与实测候选等价，const/let、type-only、cohort参数和启动时刻四篡改拒绝；旧child-tree漏标志表述已明确补充，printFile保留原位置换行导致的工具FAIL保留。Native700Tick普通混音贡献30438599、队列峰0、共享PCM1536000字节、热重复解码0及最终owner/PCM回收通过；36键输入各提交一次，其中16按键完整位于真实后台设备I/O区间。Studio正常游戏IPC ACK1.5999999046325684ms完整位于单次真实load等待。旧时钟/rich-on输入/Native关闭观测组信号对齐失败仍保留，未证明回调CPU、物理键盘或guest到可见响应。当前命令为`python -X utf8 scripts/engine/check-p85-audio-current-v3.py`，旧plan runner/四plan case/正式33/48和R16 3/6未改；当前唯一未满足的音频功能案例是实际第二设备，P86接线仍等待整项音频通过，不再请求管理员或重跑相同录制。证据：`artifacts/engine-functional/R16/P85-02/current-05sspfgl/result.json`。


2026-10-10 P85-02产品调度已采用：依据既有R11–R18 Goal功能授权，撤销此前自行推定的额外实现审批等待，不伪造新的人类批准。每次reconcile使用私有cohort，共用20ms实际未来启动时刻；过期启动通过既有失败/回收路径退出，手工五参数调用仍立即启动。两产品模块与完整实测候选语法树等价，其余构建/捕获/原始文件一致；5项来源适用性审计、47257绑定、原30信号窗口及11损坏证据反例核对通过。当前真实默认设备96次启动、原11项输出、7调度控制、2失败/关闭、150%实际Hook控件6断言、完整1914文件TS和定向lint/格式、实际TS/Cargo四项依赖防线通过。原UI四项按未改UI行为的明确适用映射保留验收，原音频四项旧2PASS/2FAIL仅是历史回执。旧时钟两个FAIL、rich-on单await输入FAIL、历史原因未解释，以及新增来源审计器的CRLF/SourceFile容器文本两次失败均保留；后二者修正工具，没有改产品或重录。Native工作/真实I/O输入证据保持当前，I/O关闭组原信号对齐FAIL保留。真实第二设备仍NOT_RUN，后续汇总同四项当前音频功能覆盖；正式33/48、R16 3/6、P85-02 ACTIVE及四plan case NOT_RUN不变，不作P86性能、安装发布或活动客户端重启。证据：`artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r/source-readmission-hix3ac2p/result.json`。


2026-10-10 P85-02 Native真实I/O期间输入：冻结隔离新版与关闭/开启观测各一普通32voice/fourclip/700Tick旅程，在三个固定等待Tick边界发起实际设备枚举并向自建PID/出生时间/标题匹配窗口发送Enter，共18个键事件/组。实际后台枚举与原读取解码调用边界完整记录，原Result及所有尝试保留；原生输入完整落在单次实际I/O内且按原审计序号进入提交Tick的两组结果为PASS/PASS，具体失败/通过及未执行反例见逐项报告。原工作量/关闭owner/PCM退休断言通过；音频与时钟原检查逐项保留，不能用后一次通过抹去此前对齐失败。22项原回归与观测器控制通过。未证明物理输入、guest读输入到可见响应、回调CPU或P86完整性能；实际第二设备仍NOT_RUN，Studio时钟准入决定仍待定。正式33/48、R16 3/6、P85-02 ACTIVE/四plan case NOT_RUN不变。证据：`artifacts/engine-functional/r16-native-audio-work/prepared-io-ouh3ymzu/pair-io-f_smxr38/io-audit-082mh4h3/result.json`。


2026-10-10 P85-02 Native普通音频工作量：版本1关闭组独立时钟对齐FAIL、13信号项未执行，开启组15信号/9时钟通过，但正常关闭前已释放音频对象导致终端观测缺失；失败原样保留。版本2仅把观测点移到原audio.finish之后、native_audio.take之前，隔离Release普通两组的原信号/时钟状态逐项保存在诊断中。实际700提交Tick、4次解码、共享PCM峰值1536000字节、32声音、热重复解码0及有界音频队列已记录；实际混音Source成功贡献30438599次，96个Source均Drop、待冲刷0，关闭后真实port owner完成、PCM驻留0。此前时钟对齐失败仍未解释，不把后来通过当作消失。音频I/O期间Native输入完整包围、真实第二设备与P86完整性能仍未验收。产品未改、Studio调度时钟提案仍等待决定；正式33/48、R16 3/6、P85-02 ACTIVE/四plan case NOT_RUN不变。证据：`artifacts/engine-functional/r16-native-audio-work/prepared-v2-qpkt6fa0/pair-v2-0gekdvek/audit-v2-43zreip9/result.json`。


2026-10-10 P85-02声音启动时钟候选：源等价rich关闭/开启各一普通700Tick旅程，关闭原信号12PASS/3FAIL、开启15PASS，故详细观测不是失败必要条件，等价性和唯一原因仍未证明。随后按冻结合同隔离实现同批共用20ms未来AudioContext启动时刻；候选两普通父进程均原15信号通过，原固定动作200ms边界两组共22项通过，原输出22项、真实手动WebAudio1项、调度7项、部分失败/关闭2项与1914文件虚拟TS通过。当前诊断8PASS/3FAIL：原两个args[0]==0时钟失败保留，开启组输入ACK约5.4ms跨两段实际等待，单段完整包围证明FAIL；直接192调用/cohort/相位/归属和11篡改拒绝通过，绝不把实录when改为0。候选未采用，产品未改；新增调度时钟准入提案等待负责人决定，完整验收仍需Native普通工作量、真实第二端点等，性能资格NOT_RUN。正式33/48、R16 3/6、P85-02 ACTIVE/四plan case NOT_RUN不变。提案：`docs/testing/R16-P85-AUDIO-SCHEDULED-CLOCK-ADMISSION-PROPOSAL.json`；实际诊断：`artifacts/engine-functional/r16-scheduled-audio-cohort/candidate-qkczvdli/audit-c8wrqw_9/result.json`。

2026-10-10 P85-02直接调用和工作量诊断：隔离源等价Studio完整旅程、原11项输出和8项仪器控制通过；2347记录/815660字节、5656绑定，直接192调用/seek541的一一关联及原7项时钟对照、14篡改拒绝通过。实际共享PCM峰1536000字节、热重复解码0、队列峰1、终态资源归零；普通带项目/会话/代际身份的renderer输入在真实load等待内约1.4ms获ACK，这不是物理键盘或SDK效果证明。原15信号断言12PASS/3FAIL（resumed/post-seek-gain-only/master-half-once）保留；880Hz预调用时钟相量预测1.202与实测1.574不符，不能宣布唯一产品原因或探针等价。冻结两独立父进程的rich-observer关闭/开启对照，仍用各700Tick/32voice/4clip和原信号窗口/断言，不碰运气重采。外部混音回调工作、Native普通队列范围和真实第二端点仍未测；正式33/48、R16 3/6、P85-02 ACTIVE、四音频plan case NOT_RUN、qualification NOT_RUN不变。记录：`artifacts/engine-functional/r16-audio-source-work/audit-sdsx3yxr/result.json`；方法：`docs/testing/R16-STUDIO-AUDIO-COHORT-OBSERVER-CONTROL.json`。

2026-10-10 P85-01已按负责人批准验收，正式33/48、R16 3/6；P85-02正式四案例入口已执行：C1/C2 PASS，C3/C4 FAIL，40289绑定无执行中变更、14拒绝控制通过。当前Studio真实700ticks/96启停/4解码回录，15声音信号检查通过；原控制时钟SOURCE_CALL_TICK失败保留，独立发布观察标签不能当作声音调用当下的权威tick。Player旧六个Release窗口90原信号/72动作窗仅经外部TS宿主与完整字节相同当前夹具限定准入；其他原生源/产物保持严格。音频负例四组2449绑定通过、设备9/9，编译8/9与原失败保留。仅一个真实C-Media端点；第二设备与当前实时audioWork/排队/解码期间输入仍待补齐，不前置完整P86 RSS/GPU资格，不增加验收进度。详见实施状态currentP85AudioAssembly。

身份 `r16-game-ui-audio/1`。**P84合同/基线与P85-01游戏UI四案例已验收，3/6；当前P85-02音频播放与设备生命周期。** 总进度33/48；C2按负责人2026-10-10批准的准入修订独立判断当前能力，旧三项失败及原因未明结论保留。整轮内存/GPU/设备与默认观测资格未通过；安装发布未授权。

## 交付范围

[能力合同](../design/R16-GAME-UI-AUDIO-CONTRACT.json) 已冻结，正式 `check-p84-contract.ts` 四案例通过。合同包含四组五层交付矩阵、八项普通SDK操作的成本/权限/失败边界，以及精确源字段、发布与设备协议、固定夹具和参考机采样预算；合同通过不开放目标能力。

- 锚点/缩放、中文字体回退、图片、按钮、列表/滚动、焦点和数据更新。
- UI与游戏语义输入路由、开合与焦点恢复。
- 资源/声音实例、总线、音量、循环、并发、基础空间衰减与真实设备输出。

映射能力：B10, B11。归属域：ui, engine-runtime, compiler, presentation, player。前置轮次：R15；不是重复实现整个引擎，已有功能须按当前SDK/后端和同修订证据核对复用。

当前准备证据见 [R16施工状态](../design/R16-IMPLEMENTATION-STATUS.json)。`check-r16-current-admission.ts` 的4组检查通过：完整200行/32声音夹具、安装SDK类型和模板引用、18组编译拒绝、实际UI内核的20行命中及7组文档拒绝、普通SDK提交与拒绝写入后的整Tick回滚。目标源Schema草案的6类字段封套及30组形状反例另经2组检查通过；关系语义、编译发布格式、两端窗口/设备和性能仍未验收。设备只读探测仅发现1个物理端点；默认/通信别名不计独立设备。早期类型/探测编译失败保留，本段不增加正式任务或案例进度。

## 固定任务与依赖

| ID     | 任务                         | 前置项         |
| ------ | ---------------------------- | -------------- |
| P84-01 | 能力合同与交付边界           | R15            |
| P84-02 | 中立夹具、失败基线与测量预算 | P84-01         |
| P85-01 | 游戏UI布局、文本与输入       | P84-02         |
| P85-02 | 音频播放与设备生命周期       | P84-02, P85-01 |
| P86-01 | SDK、两端宿主与人工/AI接线   | P85-01, P85-02 |
| P86-02 | 整轮功能与性能验收           | P86-01         |

## 夹具、性能与验收

固定中立夹具初始规模：

```json
{
  "id": "neutral-ui-audio-v1",
  "listItems": 200,
  "visibleRows": 20,
  "audioVoices": 32,
  "cycles": 30,
  "dpiScales": [1, 1.5, 2],
  "seed": 1601
}
```

首阶段冻结具体Schema/API子集、支持后端、CPU/内存/队列/工作量阈值与采样方法。未决定值是前置交付任务，相关实现不得绕过；失败基线只要求诚实记录，不要求尚未实现功能先通过。性能计数、失效和两端验证随本轮功能实施，不延期到R18；R18执行整套参考硬件和组合旅程资格。

本轮固定6项、24案例，案例身份与逐项可观察结果见 [验收标准](../testing/ROUND-16-CRITERIA.md)。P84-01合同与P84-02基线runner均已执行4/4；其余16案例在正式计划中仍NOT_RUN；P85-01四案例runner已可运行（`python -X utf8 scripts/engine/check-p85-ui.py`），2026-10-10实际执行C1/C3 PASS、C2/C4 FAIL，任务仍ACTIVE。其余功能runner尚未完成。规划检查只检查文档/依赖/状态，不替代功能验收。

## 开发责任与AI闭环

遵循ADR0028/0029：世界拥有状态，guest拥有VM和基础绑定，runtime安装后端适配器，Player消费运行库DTO；Game IR保持创作权威。人工与AI共用语义命令/权限/审批/事务，不参与每Tick调度。每个能力交付同时包含编译准入、公开SDK或原生消费、两端宿主、诊断、取消/失效、适用保存重建及模板指令。未实现端口不可用，禁止假成功。

SDK与内容语义变更须显式版本化；不兼容历史SDK，不恢复旧源码入口。缓存必须定义归属、键、版本、容量、失效和回收；全量维护仅在有地址/预算的显式触发下允许。组件、求解器及外部I/O恢复分别说明，失败会话隔离保持。

## 非目标与完成规则

- 只实现本轮冻结子集；旧实现逐项复用，当前partial/NOT_BOUND不继承为PASS。
- 背包/战斗/剧情/胜负等游戏业务规则不进入引擎。
- 功能、工作量、参考硬件和真实交互证据分别验收；不把headless当GPU/设备资格。

性能验收不得删内容、跳Tick、改变玩法速度或静默降低目标；缺原始样本、必测失败/忽略均不能完成。规划/文档和旧PASS不计功能完成；证据通过后再更新看板，负责人确认单列。

[Checklist](ROUND-16-CHECKLIST.md) · [总规划](ENGINE-FUNCTIONAL-ROUNDS.md) · [机器计划](../design/ENGINE-FUNCTIONAL-PLAN.json) · [实际框架入口](../ENGINE-FRAMEWORK-WORKFLOW.md)

2026-10-10 当前Studio字号下资源9预热＋30测量已通过：4680变化帧、29834ticks、1248声音对，布局/字形/位图驻留逐次实测；29898次单行增量仅建1节点，未变化0建，DPI全量维护单列。39次全部所有者退场归零，18拒绝/4方法控制及4项独立审计通过。RSS保留ALERT，不认定泄漏解决或数值资格。正式四案例重新组装仍C1/C3 PASS、C2/C4 FAIL；C4当前Studio缺口已补，原生直接逐帧驻留仍未观测，C2未解释失败保留。进度/依赖不改，无安装发布。 运行入口`python -X utf8 scripts/engine/run-r16-p85-ui-resource-cycles.py`，审计`python -X utf8 scripts/engine/check-r16-ui-resource-cycles.py --full artifacts/engine-functional/r16-p85-ui-resource-cycles/full-rw0k0l9q`。仪器只改隔离构建的已有observeWork选择和私有方法包装；产品/二进制未改，实际OS/GPU驻留和RSS连续峰不属于这批计数。汇总`D:/game-creator/artifacts/engine-functional/r16-p85-ui-resource-cycles/closure-_nrpmy1g/result.json`。

2026-10-10 当前原生144DPI资源30轮已通过：3600变化帧、11811ticks、960声音启停对，12251个UI呈现帧和722个无UI帧全部有资源投影；12221次单字段更新只建1节点，稳定source/viewport不重做布局或列表选择，30次初始/source维护单列。本连续变化夹具没有未变化UI帧，未凭0样本宣称该范围已测。字形峰23项/8292字节，UI纹理声明载荷峰34192字节；30次关闭及后续idle帧资源均归零。原生原32MiB RSS门槛通过，最大增长12.71875MiB，关闭最大71.0166ms；不是Studio RSS趋势或泄漏根因证明。原版/测量版各3轮语义/静态像素完全一致，25拒绝和3项独立审计通过。完整隔离工作区锁文件/依赖特性一致，原二进制未替换；构建记账失败保留，以只读审计准入已编译产物。正式四案例现C1/C3/C4 PASS、C2 FAIL；历史焦点/几何及首次启动失败未解释，正式32/48、R16 2/6、P85 ACTIVE和R17依赖不改，无安装发布。 当前采集合同`docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json`；审计入口`python -X utf8 scripts/engine/check-r16-native-ui-resource-frames.py --full artifacts/engine-functional/r16-native-ui-resource-frames/full-g42940lr`，汇总`D:/game-creator/artifacts/engine-functional/r16-native-ui-resource-frames/closure-mih5d3ii/result.json`。范围仅实际144DPI只读UI CPU及声明RGBA缓存载荷；既有未变96/192DPI原生命周期/字形证据单列，不推导整个测量/默认路径等价或GPU完成。

2026-10-10 当前实际144DPI输入因果诊断通过4项审计及13项拒绝控制。焦点/尺寸注入分别保留原断言FAIL，逐事件状态及逐键UI路由覆盖完整；正常default/on各20动作、43对RGB及21项决策一致，4个父进程128声音启停对全部退休。两端均保留内部诊断，未推导完整开关性能/三档等价或冷启动资格。历史焦点、尺寸及首次Studio启动原因仍未明，未找到代码证实的修复。独立当前C2验收修订方案等待owner新决定；旧FAIL不删除，现C2仍FAIL，正式32/48、R16 2/6和P85 ACTIVE不改。 合同`docs/testing/R16-C2-NATIVE-EVENT-CAUSALITY.json`，独立审计`artifacts/engine-functional/r16-c2-native-event-causality/audit-byub2b9g/result.json`，待决定方案`docs/testing/R16-P85-C2-HISTORICAL-FAILURE-REVISION-PROPOSAL.json`。

2026-10-10 C2当前证据候选已准备：5组检查、17项拒绝控制及39353绑定通过；58原内部负例/112忽略未接受、三档Studio27原输入案例/Player195原断言、实际144/192DPI缺字/缺字体8窗口12原案例及12对原像素比较、当前因果诊断均核对。原像素比较器只读重执行，未重采窗口；实际96DPI缺字体新窗口未测，不推导完整性能或历史原因。三条旧异常仍FAIL/UNEXPLAINED，正式C2仍FAIL；候选不修改官方组装器或验收规则，待owner决定既有修订方案。原R11合同重执行3/4：79安装类型检查及6/7/8三模板、成本和预算通过；SDK原字节hash注释差异FAIL保留。正式32/48、R162/6、P85ACTIVE及R17依赖不变，无安装发布。 当前候选`docs/testing/R16-P85-C2-CURRENT-EVIDENCE-REVIEW.json`；结果`artifacts/engine-functional/r16-current-c2-review/run-hkqjq3ln/result.json`；owner方案`docs/testing/R16-P85-C2-HISTORICAL-FAILURE-REVISION-PROPOSAL.json`。
