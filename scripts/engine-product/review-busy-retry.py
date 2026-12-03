"""Verify the measured busy -> real completion -> next admission boundary."""
import bisect
import hashlib
import json
import math
from pathlib import Path
import sys

root=Path(__file__).resolve().parents[2];base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
series=read(base/'busy-retry-series.json')
assert series['status']=='MEASURED_NOT_QUALIFIED' and len(series['runs'])==4
out=base/'busy-retry-review.json';assert not out.exists()
report=dict(identity='display-busy-retry-boundary-review/1',status='RUNNING',runs=[],failures=[],
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)))
def stats(v):
    if not v:return None
    v=sorted(v);assert all(math.isfinite(x) and x>=0 for x in v)
    return dict(count=len(v),p50Ms=v[math.ceil(len(v)*.5)-1],p95Ms=v[math.ceil(len(v)*.95)-1],maxMs=v[-1])
try:
    for index,row in enumerate(series['runs']):
        path=Path(row['path']);d=read(path);assert d['status']=='MEASURED_NOT_QUALIFIED'
        assert d['busySlotMode']==('CONSUME_OLD_CONTROL' if index in [0,3] else 'RETAIN_DUE_SLOT')
        assert d['controlledCreditHold']==(index<2) and d['gpuMode']=='ORIGINAL_MAIN_PASS_ONLY'
        for a in d['artifacts']+[d['frames']]:assert sha(a['path'])==a['sha256'],a['path']
        assert sha(path.parent/'method.py')==d['method']['sha256']==series['methodSha256']
        build=read(d['build']);assert sha(d['build'])==d['buildSha256'] and sha(build['executable'])==build['executableSha256']
        for p,h in build['sourceHashes'].items():assert sha(Path(d['sourceArchive'])/Path(p).relative_to(root))==h,p
        for p,h in build['isolatedHashes'].items():assert sha(p)==h,p
        raw=[json.loads(l) for l in (path.parent/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
        traces=[t for t in raw if t.get('kind')=='render-publication-timeline/1']
        assert traces and all(t['omitted']==0 and t['status']=='MEASURED' for t in traces)
        allrows=sorted([r for t in traces for r in t['rows']],key=lambda r:r['startNs'])
        points=lambda stage:[r for r in allrows if r['stage']==stage]
        presented=points('render.presented');admitted=points('window.render-admit');ready=points('window.render-ready')
        assert len(presented)==4200 and len(ready)>=4200
        beginning=presented[599]['startNs'];ending=presented[-1]['startNs']
        busy=[r for r in points('window.render-busy') if beginning<=r['startNs']<ending]
        ready_starts=[r['startNs'] for r in ready];admit_starts=[r['startNs'] for r in admitted]
        pairs=[]
        for b in busy:
            ri=bisect.bisect_left(ready_starts,b['startNs']);assert ri<len(ready)
            r=ready[ri];ai=bisect.bisect_left(admit_starts,r['startNs'])
            if ai==len(admitted):continue # A final already-presented frame may retire on close.
            a=admitted[ai]
            assert not any(b['startNs']<=v<r['startNs'] for v in admit_starts[max(0,ai-1):ai])
            pairs.append(dict(busyTick=b['tick'],readyTick=r['tick'],admittedTick=a['tick'],
                busyNs=b['startNs'],readyNs=r['startNs'],admittedNs=a['startNs'],
                busyToReadyMs=(r['startNs']-b['startNs'])/1e6,readyToAdmissionMs=(a['startNs']-r['startNs'])/1e6))
        held=[r for r in points('probe.controlled-render-credit-hold') if beginning<=r['startNs']<ending]
        if index<2:
            assert len(held)>=50 and len(pairs)>=40
            assert all(r['endNs']-r['startNs']>=12_000_000 for r in held)
        else:assert not held
        work=next(t for t in raw if t.get('stage')=='window-loop-ended')['details']['renderService']
        assert work['retired'] and not work['samplesTruncated']
        counter=next(t for t in raw if t.get('kind')=='gpu-submit-thread-counters/1' and t['name']=='render')
        assert counter['status']=='MEASURED' and counter['disableResult']==0 and counter['omitted']==0
        assert counter['rowCapacity']==262144 and counter['readCapacity']==524288
        formal=read(d['frames']['path']);assert len(formal)==3600
        for f in formal:
            assert abs(sum(f['intervals'].values())-f['gapMs'])<1e-7
            assert f['gpuPhases'] is None and f['gpuMs']>=0
        observed=dict(path=str(path),sha256=sha(path),mode=d['busySlotMode'],controlled=index<2,
            busyEvents=len(busy),heldFrames=len(held),retries=pairs,
            readyToAdmission=stats([p['readyToAdmissionMs'] for p in pairs]),
            busyToReady=stats([p['busyToReadyMs'] for p in pairs]),gap=d['gapMs'],gpu=d['gpu'],cpu=d['cpu'])
        report['runs'].append(observed)
    old,fixed=report['runs'][:2]
    assert old['readyToAdmission']['p50Ms']>5,'CONTROL_DID_NOT_REPRODUCE_LOST_SLOT'
    assert fixed['readyToAdmission']['p95Ms']<4,'FIXED_COMPLETION_RETRY_STILL_DELAYED'
    saving=old['readyToAdmission']['p50Ms']-fixed['readyToAdmission']['p50Ms']
    assert saving>=5,'CONTROLLED_BOUNDARY_NOT_IMPROVED'
    report.update(status='PASS_CONTROLLED_BUSY_RETRY_NOT_ORDINARY_QUALIFICATION',medianSavedMs=saving,
        original58msTail='UNASSIGNED_NO_RETROSPECTIVE_ATTRIBUTION',stable60Hz='NOT_QUALIFIED',
        limitations=['Controlled12ms sleeps are isolated proof, not ordinary workload or CPU optimization.',
                    'Host presentation timestamps are not physical scanout; old58.224ms tail remains unassigned.',
                    'CPU dispatch reasons identify switch causes, not exact blocked/ready durations. GPU preemption remains unseparated.'])
except Exception as error:report.update(status='FAIL');report['failures'].append(str(error))
finally:
    out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(path=str(out),status=report['status'],medianSavedMs=report.get('medianSavedMs'),
        runs=[dict(mode=r['mode'],controlled=r['controlled'],ready=r['readyToAdmission'],gap=r['gap']) for r in report['runs']],failures=report['failures'])),flush=True)
if report['status']=='FAIL':sys.exit(1)
