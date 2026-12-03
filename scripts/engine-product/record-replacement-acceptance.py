"""Record three verified ownership stages without completing N08 performance gates."""
from pathlib import Path
import json,hashlib,sys
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence=Path(sys.argv[1]).resolve();guard=Path(sys.argv[2]).resolve();r=read(evidence);g=read(guard)
assert r['status']=='PASS_ORDINARY_BACKGROUND_REPLACEMENT_NOT_FULL_QUALIFICATION'
assert r['totalInputSamples']==1440 and len(r['journeys'])==4 and len(r['negativeControls'])==16
assert g['status']=='PASS' and len(g['cases'])==4 and all(c['status']=='PASS' for c in g['cases']) and not g['failures'] and not g['skips']
relative=evidence.relative_to(root).as_posix();p=root/'docs/development/ENGINE-PLAN.json';plan=read(p)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');service=task['implementation']['serviceAutonomy']
stage=next(s for s in service['stages'] if s['id']=='load-preparation');stage.update(status='VERIFIED_ORDINARY',evidence=relative)
service.update(status='VERIFIED_ORDINARY_NOT_FULL_QUALIFICATION',loadAcceptance=dict(path=relative,sha256=sha(evidence),status=r['status']),currentRevalidation=dict(path=relative,sha256=sha(evidence)))
service['architectureGuard']=dict(path=guard.relative_to(root).as_posix(),sha256=sha(guard),cases=4,status=g['status'])
service['verification'].update(load='PASS_ORDINARY_BACKGROUND_REPLACEMENT',ordinaryPlayerStudio='ALL_THREE_STAGES_VERIFIED_ORDINARY',inputAndLifecycle='CURRENT_1440_INPUT_AND_32_LIFECYCLE_PLUS_FOUR_REPLACEMENT_JOURNEYS_PASS')
plan['goalService']['immediateDeliverable']='N08-02 remaining performance qualification: presentation materialization/accounting and tail attribution; three service-autonomy stages verified in ordinary paths'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
fmt=lambda x:f'{x:.4f}'
phase_rows=[]
for name,j in r['journeys'].items():
 p=j['preparation'];v=p['last'];phase_rows.append(f"- {name}：{p['completedIo']}次后台完成，最近一次后台{fmt(v['backgroundNs']/1e6)}ms、模拟所有者完成{fmt(v['ownerFinishNs']/1e6)}ms；捕获{fmt(p['ownerCaptureNs']/1e6)}ms。")
input_rows=[]
for name,rows in r['inputs'].items():input_rows.append(f"- {name} P95："+'/'.join(fmt(v['inputP95Ms']) for v in rows)+'ms。')
frame_rows=[]
for name,f in r['frames'].items():
 q=f['presentation'];gap=f['presentationGaps']
 frame_rows.append(f"- {name}：窗口+渲染所有者CPU P95 {fmt(f['completeCpuP95Ms'])}ms，GPU主通道P95 {fmt(f['gpuMainRenderP95Ms'])}ms；新状态呈现{fmt(q['newStateSubmissionsPerSecond'])}/秒、重复Tick {q['repeatedTickSubmissions']}次；呈现间隔P95 {fmt(gap['p95Ms'])}ms、最大{fmt(gap['maxMs'])}ms。")
section=f'''
## 2026-10-23 服务职责收敛完成普通验收（性能资格仍未完成）

证据：`{relative}`。音频直达、展示转换后台所有者、读档/场景后台准备三项均VERIFIED_ORDINARY。
普通Studio/Player共用同一实现。已有单个有界存储所有者承接读取、存档解码、源哈希/目录及独立程序准入；
VM/world创建、最终校验与权威安装留在模拟所有者，不传递实时ECS/VM/求解器引用。
替换期间保留顺序边界，后续Tick与旧世界输入不得越过；取消等待真实操作退休，失败和过期结果不能安装。
修复加载期间误做旧世界Tick欠账判断导致过载/暂停的问题，修复前9次普通采样和定向失败均保留。
原存档/源序列化限额、单项作业与单项完成槽保持；没有把它们宣称为typed heap/RSS总内存上限。

两端各读档、场景切换300次呈现，四个普通旅程完成且正常退休、没有错误过载。
以下是各旅程最近一次冷操作的执行墙钟，并非P95、总CPU或切换端到端提速：
模拟所有者完成包括候选VM/world构建、冷展示/控制准备与提交回执，不能解读为仅最终交换指针的耗时。

{chr(10).join(phase_rows)}

当前{r['rust']['distinct']}个不同Rust用例（{r['rust']['executions']}次执行）通过；混合展示32角色/12帧等价另行显式通过。
导出包场景默认忽略仍未由该定向集合执行。32项普通生命周期、四项新替换旅程、12项真实设备音频/回录、
三图/设备重建、16项替换验收损坏控制和4项架构依赖检查通过。人工听音仍OWNER_DEFERRED。
先前测试断言/编译错误、资源定位方法错误、加载过载、焦点中断保持原始失败；本次为新绑定候选的新采集。

当前1440个软件输入样本通过原100ms预算：

{chr(10).join(input_rows)}

两端各4200组CPU/GPU/呈现记录关联完整：

{chr(10).join(frame_rows)}

上述CPU指标不包含模拟和PresentationPreparer，不能当作全引擎CPU；提交、呈现与物理光子不同。
窗口mixed/UI消息派发P95为{fmt(r['eventLoop']['mixed']['dispatchLatency']['p95Ms'])}/{fmt(r['eventLoop']['ui']['dispatchLatency']['p95Ms'])}ms。
这轮完成职责拆分与普通入口验证，不宣称稳定60Hz已达标。N08-02及完整性能资格仍未完成；
完整矩阵、60分钟、输入到光子NOT_RUN。下一项继续定位展示完整状态组装、重复字节计费与呈现长尾，按证据推进。
'''
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md']:
 p=root/'docs/development'/name;s=p.read_text(encoding='utf8');assert section.splitlines()[1] not in s;p.write_text(s+section,encoding='utf8')
with (root/'docs/architecture/0032-asynchronous-game-host-services.md').open('a',encoding='utf8') as f:
 f.write(f'''
## 2026-10-23 后台替换准备（普通入口已验证）

`native_player_preparation.rs`只拥有可独立准入的源/程序值，`native_player_replacement_preparation.rs`共享同步和异步准备/安装语义。
`native-storage-prepare`复用原单个存储线程，有界顺序承接保存、读档或场景准备；Source/Catalog/Index以不可变Arc共享。
后台不拥有实时VM/world。SimulationRunner捕获来源身份，准备结果返回后复核会话、执行修订、Tick及源选择，构建完整候选后才安装。
替换等待保留可靠操作位置，后续Tick、控制安装和旧世界输入不得越过；此期间不执行旧世界Tick欠账判断。
成功安装仍使用原恢复边界，失败仍保留原世界的债务/失败处理；取消不能以发出请求代替真实I/O/线程退休。
音频/展示版本隔离和失败闭锁不变，SDK邮箱与场景语义ID保留。普通证据：`{relative}`；性能资格仍未完成。
''')
with (root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md').open('a',encoding='utf8') as f:
 f.write('''

### 2026-10-23 存储和替换准备

`native_save_io.rs`的已有有界所有者（线程名`native-storage-prepare`）按序处理保存或替换准备；
`native_player_replacement_preparation.rs`处理读档解码、源准入与共享候选安装逻辑。
普通调度经`native_host_operations::prepare`捕获，后台只接收独立值与不可变源；实际VM/world安装仍由模拟所有者完成。
定向用例为`replacement_`、`native_player_dispatch::async_save_tests`及原存档/物理/窗口生命周期测试；
普通混合旅程由`prepare-replacement-journey.mjs`、`check-replacement-native.mjs`与`check-replacement-studio.mjs`验证。
保留运行中的替换边界时，等待I/O/控制唤醒，不能执行旧世界Tick欠账判定或把这一等待宣称为稳定60Hz。
''')
print(json.dumps(dict(status=stage['status'],evidence=relative,architectureGuard=str(guard))))
