"""Rejoin raw same-run evidence and reject corrupted frame summaries; no qualification."""
import bisect
import copy
import hashlib
import json
import math
from pathlib import Path
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
series=read(base/'fixed-series.json')
assert series['status']=='MEASURED_NOT_QUALIFIED' and len(series['runs'])==4
report=dict(identity='present-tail-same-run-review/1',status='RUNNING',runs=[],negativeControls=[],failures=[],
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)))
output=base/'same-run-review.json';assert not output.exists()

def close(a,b):assert math.isfinite(a) and math.isfinite(b) and abs(a-b)<1e-7,(a,b)

def check_frame(f,g,work,frame,inside,reads,present,previous,admission):
    assert f['tick']==g['observation']['tick']==work['tick']==frame['tick']==present['tick']==admission['tick']
    assert f['presentation']==work['presentation']
    assert frame['startNs']<=present['startNs']<=frame['endNs']
    close(f['gpuMs'],g['renderPassMs']);assert f['gpuPhases']==g.get('breakdown')
    close(f['gapMs'],(present['startNs']-previous['startNs'])/1e6)
    assert f['admissionNs']==admission['startNs'] and f['presentNs']==present['startNs']
    assert f['work']==work
    close(sum(f['intervals'].values()),f['gapMs'])
    close(f['intervals']['previousPresentToAdmissionMs'],(admission['startNs']-previous['startNs'])/1e6)
    close(f['intervals']['admissionToRenderMs'],(frame['startNs']-admission['startNs'])/1e6)
    close(f['intervals']['renderToPresentMs'],(present['startNs']-frame['startNs'])/1e6)
    summarized=[(k,r) for k,v in f['cpu'].items() for r in v]
    assert len(summarized)==len(inside)
    lookup={(r['stage'],r['startNs']):r for r in inside};assert len(lookup)==len(inside)
    for name,s in summarized:
        r=lookup.pop((name,s['startNs']));assert s['endNs']==r['endNs']
        close(s['wallMs'],(r['endNs']-r['startNs'])/1e6)
        close(s['cpuAccountingMs'],(r['cpuEnd'][0]-r['cpuStart'][0])/1e4)
        assert s['cycles']==r['cpuEnd'][1]-r['cpuStart'][1]
        lo,hi=r['dispatchStart'],r['dispatchEnd'];assert 0<=lo<hi<len(reads)
        bits=0
        for d in reads[lo+1:hi+1]:assert d['error'] is None;bits|=d['data'][1]
        assert s['waitReasonBits']==bits and s['waitReasonIndices']==[i for i in range(64) if bits&(1<<i)]
        assert s['contextSwitches']==reads[hi]['data'][0]-reads[lo]['data'][0]
        assert s['dispatchCycles']==reads[hi]['data'][2]-reads[lo]['data'][2]
    assert not lookup

try:
    for index,run in enumerate(series['runs']):
        path=Path(run['path']);d=read(path);assert d['status']=='MEASURED_NOT_QUALIFIED'
        assert d['method']['sha256']==sha(path.parent/'method.py')
        for a in d['artifacts']+[d['frames']]:assert sha(a['path'])==a['sha256'],a['path']
        assert sha(d['build'])==d['buildSha256']
        build=read(d['build']);assert sha(build['executable'])==build['executableSha256']
        for p,h in build['sourceHashes'].items():assert sha(Path(d['sourceArchive'])/Path(p).relative_to(root))==h,p
        for p,h in build['isolatedHashes'].items():assert sha(p)==h,p
        raw=[json.loads(l) for l in (path.parent/'stderr.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
        trace=next(t for t in raw if t.get('kind')=='gpu-submit-thread-counters/1' and t['name']=='render')
        assert trace['status']=='MEASURED' and trace['omitted']==0 and trace['disableResult']==0 and trace['enableError'] is None
        assert trace['rowCapacity']==262144 and trace['readCapacity']==524288
        rows=sorted(trace['rows'],key=lambda r:r['startNs']);starts=[r['startNs'] for r in rows];reads=trace['dispatchReads']
        assert all(r['error'] is None and r['data'] is not None and r['startNs']<=r['endNs'] for r in reads)
        assert all(a['endNs']<=b['startNs'] and a['data'][0]<=b['data'][0] and a['data'][2]<=b['data'][2] for a,b in zip(reads,reads[1:]))
        timelines=[t for t in raw if t.get('kind')=='render-publication-timeline/1']
        assert all(t['status']=='MEASURED' and t['omitted']==0 for t in timelines)
        points=sorted([r for t in timelines for r in t['rows']],key=lambda r:r['startNs'])
        presented=[p for p in points if p['stage']=='render.presented']
        admits=[p for p in points if p['stage']=='window.render-admit'];admit_starts=[p['startNs'] for p in admits]
        frames=[r for r in rows if r['stage']=='render.frame'];frame_starts=[f['startNs'] for f in frames]
        works=next(t for t in raw if t.get('stage')=='window-loop-ended')['details']['renderService']
        assert works['retired'] and not works['samplesTruncated'];works={w['presentation']:w for w in works['samples'] if w['presentation'] is not None}
        stdout=[json.loads(l) for l in (path.parent/'stdout.txt').read_text(encoding='utf8').splitlines() if l.startswith('{')]
        assert len(stdout)==1 and stdout[0]['ok'];gpu=stdout[0]['gpuFrameTimings']
        assert gpu['status']=='MEASURED' and gpu['omittedSubmissions']==0
        assert len(gpu['samples'])==len(presented)==len(works)==4200
        formal=read(d['frames']['path']);assert len(formal)==3600
        for ordinal,(g,p) in enumerate(zip(gpu['samples'],presented)):
            f=frames[bisect.bisect_right(frame_starts,p['startNs'])-1]
            assert f['tick']==p['tick']==g['observation']['tick'] and g['presentSubmitted']
            close((int(g['rawEnd'])-int(g['rawStart']))*gpu['timestampPeriodNs']/1e6,g['renderPassMs'])
            if index<2:
                b=g['breakdown'];ps=list(map(int,b['raw']));assert ps==sorted(ps) and len(ps)==5
                assert str(ps[0])==g['rawStart'] and str(ps[-1])==g['rawEnd'] and int(b['encoderStart'])<=ps[0]
                for j,k in enumerate(['clearMs','meshesMs','overlaysMs','resolveStoreMs']):close((ps[j+1]-ps[j])*gpu['timestampPeriodNs']/1e6,b[k])
                close((ps[0]-int(b['encoderStart']))*gpu['timestampPeriodNs']/1e6,b['prepassMs'])
            else:assert 'breakdown' not in g
            if ordinal<600:continue
            inside=[r for r in rows[bisect.bisect_left(starts,f['startNs']):bisect.bisect_right(starts,f['endNs'])] if r['endNs']<=f['endNs']]
            admission=admits[bisect.bisect_right(admit_starts,f['startNs'])-1]
            args=(g,works[ordinal+1],f,inside,reads,p,presented[ordinal-1],admission)
            summary=formal[ordinal-600];check_frame(summary,*args)
            if ordinal==600:
                mutations=[('tick',lambda f:f.update(tick=f['tick']+1)),('gpu',lambda f:f.update(gpuMs=f['gpuMs']+1)),
                    ('gap',lambda f:f.update(gapMs=f['gapMs']+1)),('clock',lambda f:f.update(presentNs=f['presentNs']+100)),
                    ('missing-stage',lambda f:f['cpu'].pop('render.frame')),
                    ('cycles',lambda f:f['cpu']['render.frame'][0].update(cycles=0)),
                    ('switches',lambda f:f['cpu']['render.frame'][0].update(contextSwitches=99999)),
                    ('wait-reason',lambda f:f['cpu']['render.frame'][0].update(waitReasonBits=1<<63))]
                for name,mutate in mutations:
                    bad=copy.deepcopy(summary);mutate(bad)
                    try:check_frame(bad,*args)
                    except (AssertionError,KeyError):report['negativeControls'].append(dict(run=index+1,case=name,status='REJECTED'))
                    else:raise AssertionError('CORRUPTION_ACCEPTED:'+name)
        report['runs'].append(dict(path=str(path),sha256=sha(path),mode=d['gpuMode'],matched=4200,formal=3600,
            gap=d['gapMs'],gpu=d['gpu'],cpu=d['cpu'],tail=d['presentationTails'][0]))
    assert len(report['negativeControls'])==32
    ordinary=root/'artifacts/engine-product/N08/host-services-verification-ih1tuq8b/after/build-binding.json'
    binding=read(ordinary)
    for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
    assert sha(binding['executable'])==sha(root/'target/release/ai-game-player.exe')==binding['executableSha256']
    report['ordinaryUnchanged']=dict(build=str(ordinary),sha256=sha(ordinary),executableSha256=binding['executableSha256'])
    report.update(status='PASS_SAME_RUN_EVIDENCE_NOT_PERFORMANCE_QUALIFICATION',
        original58msTail='UNASSIGNED_HISTORICAL_TRACE_HAS_NO_DRIVER_OR_DISPATCH_SPANS',
        productionCorrection='NONE_WITHOUT_CONFIRMED_CAUSAL_BOTTLENECK',stable60Hz='NOT_QUALIFIED',physicalPhoton='NOT_RUN')
except Exception as error:report.update(status='FAIL');report['failures'].append(str(error))
finally:
    output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(path=str(output),status=report['status'],runs=len(report['runs']),negativeControls=len(report['negativeControls']),failures=report['failures'])),flush=True)
if report['status']=='FAIL':sys.exit(1)
