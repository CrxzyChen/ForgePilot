"""Audit measured render/publication changes and unchanged ordinary acceptance."""
import bisect
import hashlib
import json
import math
from pathlib import Path
import sys

root=Path(__file__).resolve().parents[2]
base,before,after,mixed,ui=map(lambda p:Path(p).resolve(),sys.argv[1:])
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence=[]
def bound(p):
    p=Path(p);evidence.append(dict(path=str(p),sha256=sha(p)));return read(p)
def distribution(v):
    v=sorted(v);assert v and all(math.isfinite(n) and n>=0 for n in v)
    return dict(count=len(v),p50Ms=v[math.ceil(len(v)*.5)-1],p95Ms=v[math.ceil(len(v)*.95)-1],maxMs=v[-1])
def archived(data):
    b=bound(data['build']);directory=Path(data['build']).parent
    assert sha(b['executable'])==b['executableSha256']
    for p,h in b['sourceHashes'].items():assert sha(directory/'sources'/Path(p).relative_to(root))==h,p
    for p,h in data['hashes'].items():
        if p in b['sourceHashes']:assert h==b['sourceHashes'][p]
        elif p.endswith('measure-render-publication.py'):
            method=Path(data['trace']['path']).parent/'method.py'
            if not method.exists():method=root/'artifacts/engine-product/N08/render-tail-1797iqr2/measure-render-publication-before.py'
            assert sha(method)==h
        else:assert sha(p)==h,p
    assert sha(data['trace']['path'])==data['trace']['sha256']
    return [json.loads(l) for l in Path(data['trace']['path']).read_text(encoding='utf8').splitlines() if l.startswith('{')]

def timeline(traces):
    assert len(traces)==4 and {t['owner'] for t in traces}=={'interaction','simulation','preparation','render'}
    assert all(t['status']=='MEASURED' and t['omitted']==0 for t in traces)
    stages={}
    for t in traces:
        for r in t['rows']:
            assert 0<=r['startNs']<=r['endNs'] and isinstance(r['tick'],int)
            stages.setdefault(r['stage'],[]).append(r)
    for rows in stages.values():rows.sort(key=lambda r:r['startNs'])
    presents=stages['render.presented'];assert len(presents)==4200
    assert all(a['tick']<=b['tick'] and a['startNs']<b['startNs'] for a,b in zip(presents,presents[1:]))
    lookups={stage:([r['startNs'] for r in rows],rows) for stage,rows in stages.items()}
    def prior(stage,at):
        times,rows=lookups[stage];i=bisect.bisect_right(times,at)-1;assert i>=0;return rows[i]
    required=['render.install-ui','render.device-poll','render.demand','render.controller','render.resources-upload',
              'render.acquire','render.encode','render.encoder-finish','render.submit','render.present']
    front=[];execution=[];ages=[]
    for p in presents[600:]:
        f=prior('render.frame',p['startNs']);assert f['tick']==p['tick'] and f['startNs']<=p['startNs']<=f['endNs']
        a=prior('window.render-admit',f['startNs']);assert a['tick']==f['tick']
        for stage in required:
            r=prior(stage,p['startNs']);assert f['startNs']<=r['startNs']<=r['endNs']<=p['startNs'],(stage,p['tick'])
        pose=prior('pose.draw',p['startNs']);assert f['startNs']<=pose['startNs'] and 0<=pose['relatedTick']<=p['tick']
        ages.append(p['tick']-pose['relatedTick']);front.append((p['startNs']-f['startNs'])/1e6);execution.append((f['endNs']-f['startNs'])/1e6)
    first=presents[599]['startNs'];last=presents[-1]['startNs']
    phases={stage:distribution([(r['endNs']-r['startNs'])/1e6 for r in rows if first<r['startNs']<=last])
        for stage,rows in stages.items() if any(first<r['startNs']<=last and r['endNs']>r['startNs'] for r in rows)}
    completed={(r['tick'],r['startNs']):r['endNs'] for r in stages['pose.map-to-publication']}
    total=distribution([(completed[(r['tick'],r['endNs'])]-r['startNs'])/1e6 for r in stages['pose.submit-to-map-dispatch'] if first<r['startNs']<=last])
    return dict(phases=phases,posePublicationWait=total,prePresent=distribution(front),execution=distribution(execution),
        poseLagHistogram={str(a):ages.count(a) for a in sorted(set(ages))},
        repeats=sum(a['tick']==b['tick'] for a,b in zip(presents[599:-1],presents[600:])),
        latePublications=sum(first<r['startNs']<=last for r in stages.get('pose.late-publication',[])),
        completionPublications=sum(first<r['startNs']<=last for r in stages.get('pose.collected-after-submit',[])))

report=dict(identity='render-publication-acceptance/1',status='RUNNING',negativeControls=[],evidence=evidence)
try:
    render=bound(base/'render-owner-acceptance.json')
    assert render['status']=='PASS_ORDINARY_RENDER_OWNER_NOT_FULL_QUALIFICATION'
    binding=bound(base/'after/build-binding.json')
    for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
    gpu=bound(base/'late-publication-gpu/result.json')
    assert gpu['status']=='PASS_ACTUAL_GPU_PUBLICATION_AND_FAILURE_RETIREMENT' and len(gpu['cases'])==8
    assert not gpu['failures'] and not gpu['skips'] and all(c['status']=='PASS' for c in gpu['cases'])
    pack=bound(root/'artifacts/engine-product/N08/render-tail-1797iqr2/pack-isolation-proof.json')
    assert sha(pack['sourceGate'])==pack['sourceGateSha256']
    numeric=bound(pack['sourceGate'])
    assert numeric['status']=='PASS' and len(numeric['cases'])==1 and not numeric['failures'] and not numeric['skips'] and not numeric['changedInputs']
    for p,h in numeric['hashes'].items():assert sha(Path(pack['archive'])/(root/p).resolve().relative_to(root))==h,p
    for p,h in numeric['artifactHashes'].items():assert sha(root/p)==h,p
    for p,h in pack['gpuSources'].items():assert sha(root/p)==h,p
    case=numeric['cases'][0];assert case['status']=='PASS';n=case['details']
    assert n['actualCommittedTicks']==600 and n['actualEpochs']==37 and n['actualHolds']==10
    assert n['gpuFields']==37*32*1536*16 and n['nativeFields']==37*32*1536*15 and n['conservativePositionFields']==10*32*1536*3
    assert n['maxError']<3e-5 and len(n['negativeCases'])==5
    assert all(c['actualPriorGpuBytesUnchanged'] for c in n['negativeCases'] if 'actualPriorGpuBytesUnchanged' in c)
    pack_before=bound(pack['beforeGpu']);pack_after=bound(pack['afterGpu'])
    assert pack_before['status']==pack_after['status']=='PASS'
    before_passes=pack_before['cases'][0]['gpuCompute']['passes'];after_passes=pack_after['cases'][0]['gpuCompute']['passes']
    assert [p['stage'] for p in before_passes]==[p['stage'] for p in after_passes]==['morph-skin','validate-pack']
    assert after_passes[1]['durationMs']<before_passes[1]['durationMs']
    history=bound(root/'artifacts/engine-product/N08/render-tail-1797iqr2/experiment-history.json')
    assert history['identity']=='render-publication-experiment-history/1'
    for item in history['diagnosis']+history['retainedFailures']:
        assert sha(root/item['path'])==item['sha256'],item['path']
    tail=history['retainedTail'];tail_data=bound(root/tail['report'])
    assert sha(tail_data['frames']['path'])==tail_data['frames']['sha256']
    tail_frame=next(f for f in bound(tail_data['frames']['path']) if f['presentation']==tail['presentation'])
    assert tail_frame['tick']==tail['tick'] and tail_frame['gapMs']==tail['presentGapMs']
    assert tail_frame['phases']['render.acquire']==tail['acquireMs'] and tail_frame['phases']['render.submit']==tail['submitMs']
    reports={}
    for label,path in [('before',before),('after',after)]:
        data=bound(path);assert data['status']=='MEASURED_NOT_QUALIFIED' and data['exit']==0
        if label=='after':assert Path(data['build']).resolve()==base/'after/build-binding.json'
        raw=archived(data);traces=[r for r in raw if r.get('kind')=='render-publication-timeline/1']
        observed=timeline(traces)
        assert observed['repeats']==data['presentation']['repeated']
        for stage,d in observed['phases'].items():assert abs(d['p95Ms']-data['phases'][stage]['p95Ms'])<1e-8,stage
        for mutation in ['missing-owner','truncated','invalid-time','missing-frame-stage','future-pose']:
            bad=[dict(t,rows=list(t['rows'])) for t in traces]
            ri=next(i for i,t in enumerate(bad) if t['owner']=='render')
            if mutation=='missing-owner':bad.pop()
            elif mutation=='truncated':bad[ri]['omitted']=1
            elif mutation=='invalid-time':bad[ri]['rows'][0]={**bad[ri]['rows'][0],'endNs':-1}
            else:
                stage='render.acquire' if mutation=='missing-frame-stage' else 'pose.draw'
                indices=[i for i,r in enumerate(bad[ri]['rows']) if r['stage']==stage]
                i=indices[-2] if mutation=='missing-frame-stage' else indices[-1]
                if mutation=='missing-frame-stage':bad[ri]['rows'].pop(i)
                else:bad[ri]['rows'][i]={**bad[ri]['rows'][i],'relatedTick':10**12}
            try:timeline(bad)
            except (AssertionError,KeyError):report['negativeControls'].append(label+':'+mutation)
            else:raise AssertionError('INVALID_TIMELINE_ACCEPTED:'+mutation)
        reports[label]={**observed,'delivery':data['delivery'],'gap':data['presentation']['gap'],
            'commitToPresent':data['presentation']['commitToPresent'],'repeatedFrames':data['presentation']['repeats'],
            'tails':data['presentation']['tails'][:5],'source':str(path)}
    assert reports['after']['latePublications']>0
    for stage in ['pose.submit-to-map-dispatch','pose.map-to-publication']:
        assert reports['after']['phases'][stage]['p95Ms']<reports['before']['phases'][stage]['p95Ms'],stage
    loops={}
    for label,path in [('mixed',mixed),('ui',ui)]:
        data=bound(path);assert data['status']=='MEASURED_NOT_QUALIFIED' and data['exit']==0
        assert Path(data['build']).resolve()==base/'after/build-binding.json'
        raw=archived(data);traces=[r for r in raw if r.get('kind')=='game-host-event-loop/1'];assert len(traces)==1
        t=traces[0];assert t['status']=='MEASURED' and t['omitted']==0 and t['probeJoined'] and not t['stackImbalance'] and t['activeSpans']==0
        rows=t['rows'];ids={r['id']:r for r in rows};assert len(ids)==len(rows)
        for r in rows:
            assert 0<=r['exclusiveUs']<=r['wallUs']
            if r['parent'] is not None:
                parent=ids[r['parent']];assert parent['startUs']<=r['startUs'] and r['startUs']+r['wallUs']<=parent['startUs']+parent['wallUs']+2
        assert len(t['dispatch'])>100 and all(r['receivedUs']>=r['sentUs'] and r['timerLateUs']>=0 for r in t['dispatch'])
        assert all(stage in data['stages'] for stage in ['ui.layout-install','ui.validation-and-patches','commit.state-install','commit.validation'])
        item=dict(callbacks=data['callbacks'],dispatch=data['dispatchLatency'],longCallbacks=data['longCallbacks'])
        if label=='ui':
            journey=data['uiJourney'];assert journey['status']=='PASS' and not journey['failures'] and len(journey['actions'])==20
            end=next(r for r in raw if r.get('stage')=='window-loop-ended')['details'];work=end['nativeUiRetirement']['before']['work']
            assert work['layoutNodes']>0 and work['stateNodes']>0 and end['nativeUiRetirement']['after']['closed'] and end['failure'] is None
            item.update(uiWork=work,uiPixelP95UpperBoundMs=journey['p95UpperBoundMs'])
        loops[label]=item
    report.update(status='PASS_MEASURED_LATE_PUBLICATION_ORDINARY_NOT_FULL_QUALIFICATION',build=str(base/'after/build-binding.json'),
        executableSha256=binding['executableSha256'],comparison=reports,eventLoop=loops,
        frames=render['frames'],inputs=render['inputs'],render=render['render'],rust=render['rust'],gpuCases=gpu['cases'],
        gpuPackIsolation=dict(before=before_passes,after=after_passes,numeric=n,proof=pack),
        experimentHistory=history,
        ordinary=str(base/'tick-preparation-review.json'),audio=str(base/'independent-audio/result.json'),
        qualification=render['qualification'],listening='OWNER_DEFERRED',
        limitations=['Total render execution includes post-present snapshot retirement; it is not removed from complete CPU accounting.',
            'Pose map callback timestamp includes polling/driver/queue waits; it is not GPU hardware execution time.',
            'Pose front Tick is not every actor LOD sample age; present timestamp is not physical scanout.',
            'Earlier failures and repeat counts remain historical observations, not reclassified by this run.'])
except Exception as error:report.update(status='FAIL',error=str(error))
finally:
    evidence.append(dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)))
    out=base/'render-publication-acceptance.json';assert not out.exists();out.write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(dict(path=str(out),status=report['status'],error=report.get('error'),negativeControls=len(report['negativeControls']))),flush=True)
if report['status']=='FAIL':sys.exit(1)
