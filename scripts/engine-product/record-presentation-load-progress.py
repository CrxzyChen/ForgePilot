"""Bind order controls and read-only scheduling metadata, retaining failed runtime outcomes."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import statistics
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
previous='artifacts/engine-product/N08/owned-constraint-paired-progress-hxev4lox/result.json'
bind(read(previous)['hashes']);include(previous)
analysis_path='artifacts/engine-product/N08/presentation-load-analysis-chatphxz/result.json'
analysis=read(analysis_path);assert analysis['status']=='ORDER_CONTROLLED_VARIABILITY_OBSERVED' and len(analysis['negativeControls'])==7
assert analysis['matchedNativeTicks']==[2,19] and [r['outcome']['tick'] for r in analysis['runs']]==[19,77,77,66]
bind(analysis['hashes']);include(analysis_path)
gates=[]
def gate(path):
    g=read(path);assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert g['failures']==g['skips']==g['changedInputs']==[]
    bind(g['hashes']);bind(g['artifactHashes']);include(path);gates.append(dict(path=str(path),status='PASS',scope=g.get('scope')))
    return g
for r in analysis['runs']:gate(r['gate'])
metadata=[]
for suffix,capture,last in [('run-yqVjPG','FKqOH3',67),('run-8f0a6g','sh2P5Y',78)]:
    path=root/f'artifacts/engine-functional/N08/native-scheduling-state/{suffix}/result.json';g=gate(path)
    raw_path=root/f'artifacts/engine-product/N08/studio-engine-profile-prepared-Oz3eoW/capture-{capture}/result.json';r=read(raw_path)
    assert pathlib.Path(g['cases'][0]['details']['raw'])==raw_path
    assert r['status']=='PASS' and r['mode']=='draw' and r['exit']==dict(code=0,signal=None)
    assert r['retirement']==dict(checked=13,alive=[]) and not r.get('forcedCleanup')
    assert r['runtimeOutcome']==dict(status='running',tick=last,overload=None)
    assert r['ledger']['report']['afterTick']==last and r['ledger']['report']['omitted']==0
    before,after=r['scheduling']['before'],r['scheduling']['after']
    for observation in [before,after]:
        assert observation['version']=='owned-native-scheduling-state/1' and observation['status']=='MEASURED'
        assert int(observation['endNs'])>=int(observation['startNs'])>0
        assert 1<=len(observation['processes'])<=4
        for p in observation['processes']:
            assert p['power']==dict(status='MEASURED',version=1,controlMask=0,stateMask=0)
            assert p['priorityClass']==32 and p['affinity']==list(range(20))
            assert [(c['group'],c['logicalProcessor'],c['efficiencyClass']) for c in p['cpuSets']]==[(0,i,1 if i<12 else 0) for i in range(20)]
            assert 1<=len(p['threads'])<=64 and len({t['tid'] for t in p['threads']})==len(p['threads'])
            for t in p['threads']:
                assert t['status']=='MEASURED' and t['idealProcessor']['status']=='MEASURED'
                assert t['idealProcessor']['group']==0 and 0<=t['idealProcessor']['number']<20
                assert all(int(t[k])>=0 for k in ['createdFileTime','kernel100ns','user100ns'])
    assert len(before['processes'])==1 and len(after['processes'])==2
    original=before['processes'][0];final=next(p for p in after['processes'] if p['identity']==original['identity'])
    deltas=[]
    for t in original['threads']:
        a=next(s for s in final['threads'] if s['tid']==t['tid'] and s['createdFileTime']==t['createdFileTime'])
        delta=sum(int(a[k])-int(t[k]) for k in ['kernel100ns','user100ns']);assert delta>=0
        deltas.append(dict(tid=t['tid'],birth=t['createdFileTime'],cpuDeltaMs=delta/10000,beforeIdeal=t['idealProcessor'],afterIdeal=a['idealProcessor']))
    rows=[json.loads(line) for line in (raw_path.parent/'native-compound-cost.jsonl').read_text(encoding='utf8').splitlines()]
    assert len(rows)==128
    h=[a for a in rows if a['phase']=='compound' and 2<=a['tick']<=19];assert len(h)==18
    metadata.append(dict(gate=str(path),raw=str(raw_path),outcome=r['runtimeOutcome'],nativeMatchedTicks=[2,19],nativeHandlerMedianMs=statistics.median(a['handler_wall_ms'] for a in h),
                         processIdentity=original['identity'],beforePower=original['power'],afterPower=final['power'],threadDeltas=deltas,
                         scope='Paused endpoints; ideal processor is not actual core residency. Zero policy masks do not establish CPU frequency or exclude OS-managed power behavior.'))
probe='artifacts/engine-product/N08/native-scheduling-self-test.json';self_test=read(probe)
assert self_test['status']=='MEASURED' and self_test['negativeControls']==['foreign-birth','invalid-pid','duplicate','empty'];include(probe)
for pattern in ['presentation-load*.log','native-scheduling*.log']:
    for p in (root/'artifacts/engine-product/N08').glob(pattern):
        # A shell may still be writing this writer's redirected stdout.
        if p.name!='presentation-load-record.log':include(p)
for name in ['presentation-load-lint','presentation-load-lint-final','native-scheduling-lint']:
    assert not (root/f'artifacts/engine-product/N08/{name}.log').read_text(encoding='utf8').strip()
include('artifacts/engine-product/N08/prepare-presentation-load-control-first.mjs')
for name in ['prepare-presentation-load-control.mjs','capture-presentation-load-control.mjs','analyze-presentation-load-control.py','read-owned-process-scheduling.py','capture-native-scheduling-state.mjs']:
    include('scripts/engine-product/'+name)
for name in ['PRESENTATION-LOAD-CONTROL','NATIVE-SCHEDULING-STATE']:include('docs/development/contracts/N08-'+name+'.json')
include(__file__)
record=dict(identity='n08-presentation-load-progress/1',status='ORDER_CONTROL_DISPROVES_UNIQUE_PRESENTATION_ATTRIBUTION',qualification='NOT_RUN',previous=previous,
            gates=gates,presentationAnalysis={k:v for k,v in analysis.items() if k!='hashes'},schedulingMetadata=metadata,
            changes='Added only isolated diagnostic preparation/capture/analysis and read-only OS metadata tooling. Product sources and current Release binaries are unchanged.',
            decision='Do not implement another renderer micro-optimization on the first draw/suppress contrast. Reverse-order draw and two metadata draw windows reached target with native timing near5ms. Preserve first drawTick19overload and all prior failures. Ideal-core and zero power-mask metadata cannot explain the original slow window or prove actual execution placement.',
            limitations=['Six diagnostic collections each closed13ownedPID/birth identities; only one runtime overloaded. Diagnostic PASS is not ordinary performance PASS.',
              'Original preparation adapter failed an exact-reference multiplicity assertion before build. Fixed by anchoring the source derivation call, retaining original script/log; no previous test assertion changed.',
              'No sustained600warmup/15second/3600Tick qualification, complete-frame16.7ms or input100ms result. Static source inspection does not establish optimization benefit.',
              'Earlier CPU sampler quantization and all first-order overloads remain. No affinity, process priority, power setting, user client or installed software was changed.',
              'User listening remains deferred; elevated terminal remains promised but unavailable. No new administrator request or attempted elevation.'],
            next='Keep source/build/fixture and ordinary draw policy fixed. Capture genuinely slow and fast native windows with read-only scheduling evidence or actual CPU-scheduling trace when an elevated terminal is available; never treat ideal-core metadata as actual placement. In parallel withinN08-02, continue ordinary complete-frame/input instrumentation or implement only a measured responsible-owner fix. Do not reduce budgets or extend historical plans.',hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('presentation-load-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='presentation-load-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成同一构建draw/suppress/suppress/draw四个新窗口对照，实际Tick为19/77/77/66；首个绘制窗口欠账101.649294ms过载，反向顺序绘制窗口同段原生中位数5.20505ms，与两次禁绘5.1296/5.09555ms接近，不能将首轮11.24665ms归因于绘制。新增只读Windows功耗策略/CPU拓扑/线程理想处理器诊断，读取器4项拒绝检查通过；两次绘制窗口到Tick67/78，功耗策略掩码均0，仅代表策略元数据，不证明实际核心驻留或频率。六窗口各13个PID/出生身份正常回收，分析7项破坏检查通过；产品代码和Release未改变，资格仍NOT_RUN。')
task['implementation']['remaining'][0]='原生约5ms与约11ms波动尚未归因；反向顺序对照否定“首轮关绘提速即证明呈现是唯一原因”，暂停端点的理想处理器与功耗掩码也不证明实际执行核心/频率。保持相同构建、场景和绘制策略，用实际慢/快窗口及可用权限下的调度证据定位，避免继续无归因微优化；N08-02内继续真实完整帧/输入测量与有证据的责任方修复。原100ms保护、60Hz/16.7ms/100ms、负载/DPI/重复要求不变；内存管理员终端、听音和设备暂缓保持待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),scheduling=metadata),ensure_ascii=True))
