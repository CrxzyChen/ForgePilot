"""Bind paired ownership/observation evidence and bounded ordinary process CPU."""
import concurrent.futures
import functools
import hashlib
import json
import math
import os
import pathlib
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={}
def include(p):hashes[str(p)]=sha(p)
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,mapping))
    for p,h in mapping.items():assert sha(p)==h,p;include(p)
previous='artifacts/engine-product/N08/owned-constraint-progress-mh_9ie_d/result.json'
bind(read(previous)['hashes']);include(previous)
gates=[];paired=[]
for suffix,status,comparisons in [('owned-constraint-paired/run-NiQUsM','PASS',900),('studio-observation-paired/run-YDERzd','PASS',198),('cold-process-cpu/run-w96gPd','FAIL',None)]:
    p=root/('artifacts/engine-functional/N08/'+suffix+'/result.json');g=read(p)
    assert g['status']==status and len(g['cases'])==1 and g['cases'][0]['status']==status
    assert len(g['failures'])==(0 if status=='PASS' else 1) and g['skips']==g['changedInputs']==[]
    bind(g['hashes']);bind(g['artifactHashes']);include(p);gates.append(dict(path=str(p),status=status))
    if comparisons:
        d=g['cases'][0]['details'];assert d['pairs']==3 and d['completeTickComparisons']==comparisons
        assert d['nativeHandlerFramePairs']==384 and d['completePresentationAudioUiAndPersistentPhysicsEqual']
        artifact=read(d['path']);assert len(artifact['runs'])==3
        cold=[]
        for run in range(3):
            f=pathlib.Path(d['path']).parent/f'run-{run}-1-native.jsonl';rows=[json.loads(s) for s in f.read_text().splitlines()]
            h=[r for r in rows if r['phase']=='compound' and 2<=r['tick']<=15];assert len(h)==14
            a=sorted(r['advance_pose_wall_ms'] for r in h);cold.append(dict(run=run,ticks=[2,15],p50=a[math.ceil(len(a)*.5)-1]))
        paired.append(dict(gate=str(p),data=d,matchedEarlyNativeCurrent=cold))
assert paired[1]['data']['sideLabels']==['current-observation-disabled','current-Studio-observation-enabled']
cpu_path=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-LkoGMW/capture-RbyAOz/process-cpu-analysis.json'
cpu=read(cpu_path);assert cpu['status']=='BOUNDED_PROCESS_CPU_MEASURED_NOT_QUALIFIED'
assert cpu['samples']==51 and cpu['frozenProcessCount']==11 and len(cpu['negativeControls'])==6
assert cpu['native']['cpu']['cpuMs']==140.625 and cpu['overload']['tick']==15
bind(cpu['hashes']);include(cpu_path)
for pattern in ['owned-constraint-paired*.log','studio-observation-paired*.log','cold-process-cpu*.log']:
    for p in (root/'artifacts/engine-product/N08').glob(pattern):include(p)
for name in ['owned-constraint-paired-lint','studio-observation-paired-lint','studio-observation-paired-lint-final','cold-process-cpu-lint']:
    assert not (root/f'artifacts/engine-product/N08/{name}.log').read_text(encoding='utf8').strip()
for name in ['OWNED-CONSTRAINT-PAIRED','STUDIO-OBSERVATION-PAIRED','COLD-PROCESS-CPU']:include('docs/development/contracts/N08-'+name+'.json')
for name in ['check-owned-constraint-paired.mjs','check-studio-observation-paired.mjs','capture-cold-process-cpu.mjs','sample-owned-process-cpu.py','analyze-cold-process-cpu.py']:include('scripts/engine-product/'+name)
include(root/'artifacts/engine-product/N08/check-studio-observation-paired-first.mjs');include(__file__)
record=dict(identity='n08-owned-constraint-paired-progress/1',status='PAIRED_OWNERSHIP_AND_OBSERVATION_COSTS_WITH_ORDINARY_CPU_EVIDENCE',qualification='NOT_RUN',previous=previous,
    gates=gates,paired=paired,processCpu={k:v for k,v in cpu.items() if k!='hashes'},
    decision='Retain exact ownership improvement; paired full-advance medians differ by only tens of microseconds and variability overlaps. Do not claim material speedup. Matched Studio diagnostic flags do not show a consistent cost explaining the cross-workload native duration gap. Native CPU evidence prevents simply labeling the gap scheduler waiting. Next isolate ordinary presentation workload with explicit diagnostic controls, never as a performance gate.',
    limitations=['Ownership pairs cover900complete Tick comparisons and three300Tick runs including fixture motion/clip transitions. Native trace costs cover only ticks1..64, with9..64 used for native summary; cold1..8 retained. This is headless and does not measure OS/frame/input performance.',
      'Observation comparison uses the same current executable on both sides; inherited old/current sample field names mean observation-disabled/enabled, as explicit sideLabels state. Only six optional receipt diagnostic fields are excluded from authoritative equality; presence and absence checked separately.',
      'The first observation adapter failed because a relative evidence key was looked up as absolute. Resolved-path lookup correction and original script/log retained. No product behavior or earlier assertion was weakened.',
      'OrdinaryCPU sampler window failed atTick15 with107.063762ms debt; sampler/root exited0. No600warmup/15second performance window or full successful13-owner retirement assertion.',
      'CPU sampler pins11pre-resume PIDs/births; later-created scheduler is outside coverage. Process accounting is quantized;140.625msCPU and165.693mshandler wall have different boundaries and do not identify exact wait or unique cause. No Electron role attribution or priority changes.',
      'PriorTick26failure and all old overloads remain. No60Hz/16.7ms/100ms, memory, DPI/preset/repetition orphysical presentation qualification. User hearing and elevated-terminal deferrals unchanged.'],
    next='Make an explicitly diagnostic ordinary-entry presentation-load control using the same current Release, scene, runtime flags and native cost trace. Compare with rendering enabled; retain native authoritative ticks, all failures and the fact that suppressed rendering cannot satisfy performance acceptance. Use resulting attribution to implement the responsible owner rather than more unproven micro-optimizations.',hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('owned-constraint-paired-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='owned-constraint-paired-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('冻结旧版与当前Release完成3组各300Tick、共900次完整结果/渲染数值/音频UI/持久化物理对照，全部一致且6进程正常回收；同输入推进配对差值中位数仅-0.0174/-0.0407/-0.0266ms，不宣称显著速度收益。发现普通Studio开启两项SDK诊断后，补同一当前二进制开关对照3组66Tick，共198次权威结果一致，未见可解释约2倍普通/无窗口耗时差的一致开销。普通窗口只读CPU采样51组、固定11个预启动PID身份，原生140.625ms进程CPU对应14个连续处理165.693ms墙钟（边界不同，不相减作精确等待）；Tick15欠账107.063762ms失败，采样器/根进程正常退出，失败与所有限制保留。')
task['implementation']['remaining'][0]='姿态拥有权复用保留但配对收益仅数十微秒，不能解决冷启动；普通窗口最新Tick15过载保留。下步保持同一Release、场景与Studio标志，用明确不用于验收的呈现负载开关对照隔离普通/无窗口差异；关闭呈现的诊断绝不作为帧率资格，不降低原Tick/预算/完整性要求。依归因实施责任方修复，不继续叠加无证据微优化。60Hz/16.7ms/100ms、其他负载/DPI/重复、真实呈现、输入、内存与实际听音仍待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
