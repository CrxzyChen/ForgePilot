"""Exact native phase partitions; original full trace retained unchanged."""
import copy,hashlib,importlib.util,json,math,sys
from pathlib import Path
spec=importlib.util.spec_from_file_location('roundtrip',Path(__file__).with_name('analyze-native-roundtrip-trace.py'));rt=importlib.util.module_from_spec(spec);spec.loader.exec_module(rt)
TICK=['admission','world_begin','state_interrupt','guest','guest_cleanup','audio','animation','navigation','physics','audio_validate','finish_cleanup','world_commit','state_commit','finish_return']
CONTROLLER=['preflight','advance','selection','pose','receipt']

def analyze(raw,trace,native):
    records=[json.loads(s) for s in native['native']['text'].splitlines() if s.strip()];assert len(records)==192
    tick=[r for r in records if r['version']=='native-tick-phases/1'];controller=[r for r in records if r['version']=='native-controller-phases/1'];base=[r for r in records if r['version']=='native-compound-cost-trace/1']
    assert len(base)==128 and len(tick)==len(controller)==32 and len(base)+len(tick)+len(controller)==len(records)
    for group,names in [(tick,TICK),(controller,CONTROLLER)]:
        assert sorted(r['tick'] for r in group)==list(range(601,633))
        for r in group:
            assert [k for k,_ in r['records']]==names
            assert all(math.isfinite(v) and v>=0 for _,v in r['records'])
    filtered=copy.deepcopy(native);filtered['native']['text']='\n'.join(json.dumps(r) for r in base)
    inputs,native_rows=rt.analyze(raw,trace,filtered);rows=[]
    for t in tick:
        c=rt.host.unique([r for r in controller if r['tick']==t['tick']]);n=rt.host.unique([r for r in native_rows if r['tick']==t['tick']])
        phases=dict(t['records']);cp=dict(c['records']);total=sum(phases.values())
        assert total<=n['stepMs']+.01 and sum(cp.values())<=n['advanceAndPoseMs']+.01
        rows.append(dict(tick=t['tick'],tickMs=phases,controllerMs=cp,tickTotalMs=total,nativeStepMs=n['stepMs'],unmarkedStepMs=n['stepMs']-total,controllerTotalMs=sum(cp.values()),nativeAdvanceAndPoseMs=n['advanceAndPoseMs'],unmarkedControllerMs=n['advanceAndPoseMs']-sum(cp.values()),inputIndexes=[r['index'] for r in inputs if r['tick']+1==t['tick']]))
    return rows,inputs

if __name__=='__main__':
    p=Path(sys.argv[1]).resolve();tp=p.parent/'host-input-trace.json';np=p.parent/'native-roundtrip.json';raw=json.loads(p.read_text(encoding='utf-8'));trace=json.loads(tp.read_text(encoding='utf-8'));native=json.loads(np.read_text(encoding='utf-8'));rows,inputs=analyze(raw,trace,native);controls=[]
    def reject(name,fn):
        n=copy.deepcopy(native);records=[json.loads(s) for s in n['native']['text'].splitlines() if s.strip()];fn(records);n['native']['text']='\n'.join(json.dumps(r) for r in records)
        try:analyze(raw,trace,n)
        except (AssertionError,IndexError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    reject('missing-phase-record',lambda r:r.pop())
    reject('duplicate-tick',lambda r:next(x for x in r if x['version']=='native-tick-phases/1').update(tick=632))
    reject('missing-animation-phase',lambda r:next(x for x in r if x['version']=='native-tick-phases/1')['records'].pop(6))
    reject('negative-duration',lambda r:next(x for x in r if x['version']=='native-tick-phases/1')['records'][0].__setitem__(1,-1))
    reject('overlapping-total',lambda r:next(x for x in r if x['version']=='native-tick-phases/1')['records'][0].__setitem__(1,1000))
    result=dict(identity='n08-native-tick-phases-analysis/1',status='PASS',qualification='NOT_RUN',raw=str(p),inputs=120,nativeDetailedTicks=32,nativeCompoundTicks=64,matchedDetailedInputs=sum(len(r['inputIndexes']) for r in rows),stderrBytes=native['native']['bytes'],tickPhasesMs={k:rt.host.stats([r['tickMs'][k] for r in rows]) for k in TICK},controllerPhasesMs={k:rt.host.stats([r['controllerMs'][k] for r in rows]) for k in CONTROLLER},unmarkedStepMs=rt.host.stats([r['unmarkedStepMs'] for r in rows]),unmarkedControllerMs=rt.host.stats([r['unmarkedControllerMs'] for r in rows]),rows=rows,negativeControls=controls,limits=['Isolated diagnostic binary; product source/binary unchanged','32detailedTick/64native/120input are distinct cohorts; matched input count explicit','Observer output/clock overhead is retained in measured runtime; no performance qualification','Native wall duration, not CPU threadtime; no crossdomain absolute subtraction'],hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [p,tp,np,Path(__file__).resolve(),Path(rt.__file__),Path(rt.host.__file__)]})
    out=p.parent/'native-tick-phases-analysis.json';out.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in result.items() if k not in ['rows','hashes']}))
