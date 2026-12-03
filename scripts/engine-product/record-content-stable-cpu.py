"""Record current ordinary CPU ownership and host presentation spans without qualification."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={}
def bind(p,h=None):
 p=pathlib.Path(p).resolve();actual=sha(p)
 if h is not None:assert actual==h,p
 hashes[str(p)]=actual;return p
def verify(rows):
 for p,h in rows.items():bind(p,h)
contract=bind(root/'docs/development/contracts/N08-CONTENT-STABLE-INPUT-CPU.json');spec=read(contract)
for r in spec['sources']:bind(r['path'],r['sha256']);bind(r['snapshot'],r['sha256'])
previous=bind(root/spec['basis'])
gatepath=bind(root/'artifacts/engine-functional/N08/current-input-renderer-profile/run-pOMCyC/result.json');gate=read(gatepath)
assert gate['status']=='PASS'and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'and not gate['failures']and not gate['skips']and not gate['changedInputs'];verify(gate['hashes']);verify(gate['artifactHashes'])
folder=base/'input-capture-page-prepared-r6dkA4/capture-xk51gM';raw=read(bind(folder/'result.json'));cpu=read(bind(folder/'renderer-cpu-analysis.json'));verify(cpu['bindings'])
assert raw['retirement']==dict(checked=13,alive=[])and raw['exit']==dict(code=0,signal=None)and raw['cpu']['samples']==cpu['samples']==10901
assert raw['cpu']['durationMs']==cpu['recordedDurationMs']==15508.791
assert raw['webglContext']['desynchronized']is False and raw['webglContext']['preserveDrawingBuffer']is True
parts={}
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','input-presentation-spans']:
 d=read(bind(folder/(name+'.json')));verify(d['hashes']);parts[name]={k:v for k,v in d.items()if k!='hashes'}
assert parts['input-latency-analysis']['budget']=='FAIL'and abs(parts['input-latency-analysis']['upperBoundMs']['p95']-137.15)<.001
assert [len(parts[n]['negativeControls'])for n in parts]==[5,3,10,3]
gpu=parts['input-gpu-timing-analysis']['animation'];assert gpu['queries']['created']==gpu['queries']['deleted']==gpu['measured']==154 and gpu['queries']['live']==0 and not gpu['pending']and not gpu['measuredWithoutCompletedFence']
controlpath=bind(base/'input-capture-page-prepared-F7mCmH/capture-a7iTR6/input-presentation-spans.json');control=read(controlpath);verify(control['hashes']);assert len(control['negativeControls'])==3
spans=parts['input-presentation-spans'];assert spans['fences']['main']==564 and spans['fences']['animation']==154 and not spans['fences']['terminalWithoutObservedValidation']
assert control['fences']['main']==680 and control['fences']['animation']==180 and control['fences']['terminalWithoutObservedValidation'][0]['fenceId']==860
assert spans['stages']['oldDrawsAfterStore']['positive']==51 and control['stages']['oldDrawsAfterStore']['positive']==46
assert abs(spans['stages']['preparedToRafMs']['p50']-.4)<.001 and abs(control['stages']['preparedToRafMs']['p50']-.65)<.001
profile=read(bind(raw['cpu']['path'],raw['cpu']['sha256']));nodes={r['id']:r for r in cpu['nodes']};parents={child:r['id']for r in profile['nodes']for child in r.get('children',[])}
assert sum(r['samples']for r in nodes.values())==cpu['samples']and abs(sum(r['selfUs']for r in nodes.values())/1000-cpu['sampledMs'])<1e-6
errorStacks=[]
for row in nodes.values():
 if row['frame']['functionName']!='getError'or not row['samples']:continue
 chain=[];r=row
 for _ in range(6):
  if r['id']not in parents:break
  r=nodes[parents[r['id']]];chain.append(dict(function=r['frame']['functionName'],mapped=r['mapped']))
 errorStacks.append(dict(samples=row['samples'],sampledMs=row['selfUs']/1000,parents=chain))
errorStacks.sort(key=lambda r:-r['sampledMs'])
for p in base.glob('content-stable-*.log'):
 if not p.name.endswith('-record.log'):bind(p)
for name in ['analyze-input-presentation-spans.py','record-content-stable-cpu.py']:bind(root/'scripts/engine-product'/name)
bind(root/'docs/development/contracts/N08-SHARED-FRAME-ERROR-CHECKPOINT.json');bind(base/'frame-validation-progress-o1mrcecx/result.json');bind(root/'docs/development/contracts/N08-DRAW-READY-CUTOVER.json')
out=pathlib.Path(tempfile.mkdtemp(prefix='content-stable-cpu-progress-',dir=base))
report=dict(identity='n08-content-stable-cpu-progress/1',status='CURRENT_CPU_AND_ALL120_HOST_SPANS_RECORDED_PRODUCTION_UNCHANGED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),gate=str(gatepath),cpu=dict(samples=cpu['samples'],recordedDurationMs=cpu['recordedDurationMs'],sampledMs=cpu['sampledMs'],owners=cpu['owners'],hotNodes=cpu['nodes'][:40],getErrorStacks=errorStacks),analyses=parts,controlSpanAnalysis=str(controlpath),productionUnchanged=spec['sources'],
 findings=[
  'Rebuilt current restored ordinary JS production baseline,600warmup/120inputs with existing1000us CPU sampler:10901samples over15508.791ms. Original pixels,input sequence,ledger,audio and13process retirement pass. Profiled inputP95137.15msFAIL;profiling overhead is not removed or treated as normal qualification. No concurrent builds/analysis during capture.',
  'Source-map-bound exclusive sample weights: renderer transaction1089.443ms,numeric caches699.006ms,private publication664.704ms,main draw state583.673ms,renderer receive557.039ms. Idle3589.464,program1995.36,GC657.215 retained separately. These are sample weights,not exact function CPU durations or unique causal attribution. Original maps,actual bundles,profiles and all hashes retained.',
  'Current getError parent stacks again include main-state constructor/finish and main-completion fence,not only skin-output numeric checks. Existing shared-frame-error-checkpoint trial already consolidated main/mixed checks and was withdrawn without ordinary input benefit. This profile does not justify repeating that trial or removing validation.',
  'New read-only all120 host-span analysis identifies animationfences from actual query identities and verifies every remaining mainfence was created inside a successful RAF callback. Per-input spans clipped from applied viewport frame to first newer completed draw;union avoids double counting.3negative controls reject overflow,foreignanimationfence andduplicatefence. Terminal unobserved validation is explicit. No GPUclock subtraction or summedquantiles.',
  'Fresh profiled run:prepared-to-RAF median0.4/P955.2ms,main fence submission-to-first-observed-validation median4.05/P9520.2ms,animation median0/P9525.2ms across52positive inputs. Prior unprofiled JScontrol:ready median0.65/P956.1ms,main4.25/8.2ms,animation0/22.1ms across50positive inputs. Hostfence spans include queued callbacks and synchronousgetError before event3;they are not pureGPU or idle time. Main validation event3-to4 is emptytransaction and does not measuregetError.',
  'Old pictures complete after applied-frame arrival on51profiled inputs and46control inputs;do not substitute earlier oldDraws counts measured from command start. Ready-to-RAF median is small,so changing RAF/timer priority is not supported as primary optimization. Unclassified frame-to-draw spans median12.0ms/profile and10.95ms/control include preparation/draw/other work;do not label them allCPU without further evidence.',
  'Profile all154animationqueries measured/paired/deleted and564mainfences observedvalidated. Control180animation and680mainfences,terminalmainfence860 lacksobservedvalidation butoriginalretirementpasses. Both normalcomposition/currentcontentselection preserved. No production behavior edit,installation,packaging,publishing or clientrestart.'
 ],next='Use current source-bound preparation/visibility/numeric-cache and resource-selection stacks to identify larger reusable drawing preparation, especially unchanged static geometry between ordinary private controller publications. Before implementing, inspect existing primitive-batch/matrix/frustum candidate failures and preserve exact ordering,resource invalidation,generic mutable paths,detached ownership,memory bounds and failure checks. Measure avoided work in actualGame/Scene before ordinaryinput control. Do not repeat WASM,GL-check consolidation,ready-cutover or task-priority changes solely from these samples.',limitations=['N08-02 IMPLEMENTING/all3acceptance NOT_RUN. Stable100msinput/fullframe16.7ms incomplete.','No-flicker user observation and normal composition retained;N06listening/N08-01actualadminterminal anddevice deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])and not any('content-stable-cpu-progress-'in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('补采当前内容依赖优化/恢复JS生产基线的120输入CPU：10901样本/15508.791ms，源码映射绑定；完整像素/序列/ledger/音频/13进程退出通过，带采样P95 137.15ms仍FAIL，不抵扣采样开销。新增只读120输入呈现区间验证及3负控：准备完成到RAF中位0.4ms（无采样对照0.65ms），主绘制fence区间4.05ms/尾部20.2ms，动画区间P95 25.2ms、52输入有该区间；对应无采样对照4.25/8.2ms与动画P95 22.1ms、50输入。均为主机首观测区间含事件调度/getError，非纯GPU或空闲时间，不叠加分位数。应用帧后仍完成旧画面的输入51/46次。实际采样getError热点仍主绘制状态/主完成边界，已撤回GL检查合并不能重复据此采用；RAF就绪等待中位很小，不支持以任务优先级作为主要改动。154动画查询全测量/配对/删除、564主fence均验证；对照180动画/680主，末主fence860未观测验证但退出通过。生产未改，下一步根据准备/可见性/资源选择栈寻找较大复用机会。')
task['implementation']['remaining'][0]=report['next']+' 保留无闪烁合成、READ/2预检查、原预算/负载；N08-02三项NOT_RUN，试听/管理员终端暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),samples=cpu['samples'])))
