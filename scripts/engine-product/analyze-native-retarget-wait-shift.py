"""Explain associated phase shifts without claiming cache causation or adding P95s."""
from pathlib import Path
import copy,hashlib,json,math
root=Path.cwd();out=root/'artifacts/engine-product/N08/native-retarget-windows-53gq892e';read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'));sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
comparison=read(out/'result.json');rows=[];hashes={str(out/'result.json'):sha(out/'result.json')}
for c in comparison['captures']:
    hp=Path(c['reports']['host-input-analysis']);pp=Path(c['reports']['input-publication-gate-analysis']);h=read(hp);p=read(pp)
    hashes[str(hp)]=sha(hp);hashes[str(pp)]=sha(pp)
    rows.append(dict(mode=c['mode'],samples=len(h['rows']),hostTotal=h['totalMs']['mean'],phases={k:v['mean'] for k,v in h['phasesMs'].items()},gc=h['gcOverlapMs']['mean'],inputP95=c['input']['p95UpperBoundMs'],publication={k:v['total']/v['samples'] for k,v in p['statistics'].items() if k in ['inputToMetadataMs','firstCaptureMs','upperBoundMs']}))
names=list(rows[0]['phases'])
def analyze(rows):
    assert [r['mode'] for r in rows]==['baseline','candidate','baseline']
    for r in rows:
        assert r['samples']==120 and list(r['phases'])==names
        assert all(math.isfinite(v) and v>=0 for v in r['phases'].values())
        assert abs(sum(r['phases'].values())-r['hostTotal'])<1e-7
    def diff(values):return dict(baselineMean=(values[0]+values[2])/2,candidate=values[1],signedCandidateMinusBaseline=values[1]-(values[0]+values[2])/2)
    return dict(hostPhasesMs={k:diff([r['phases'][k] for r in rows]) for k in names},hostTotalMs=diff([r['hostTotal'] for r in rows]),mainGcOverlapMs=diff([r['gc'] for r in rows]),publicationMs={k:diff([r['publication'][k] for r in rows]) for k in rows[0]['publication']})
summary=analyze(rows);controls=[]
def reject(name,fn):
    r=copy.deepcopy(rows);fn(r)
    try:analyze(r)
    except AssertionError:controls.append(dict(name=name,status='REJECTED'))
    else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
reject('wrong-order',lambda r:r[0].update(mode='candidate'))
reject('missing-input',lambda r:r[1].update(samples=119))
reject('missing-phase',lambda r:r[1]['phases'].pop(names[0]))
reject('nonfinite-duration',lambda r:r[1]['phases'].__setitem__(names[0],float('nan')))
reject('overlapping-partition',lambda r:r[1].update(hostTotal=r[1]['hostTotal']+1))
hashes[str(Path(__file__).resolve())]=sha(__file__)
result=dict(identity='n08-native-retarget-wait-shift/1',status='PASS_ASSOCIATION_ONLY',qualification='NOT_RUN',rows=rows,summary=summary,negativeControls=controls,hashes=hashes,
    limits=['All means use full120input cohorts per window; native32Tick pose improvement uses a distinct cohort and is not subtracted from these means','Two surrounding control means are averaged, not pooledP95; P95 differences cannot be decomposed by summing mean phase differences','The phase association is observed in this fixed three-window experiment, not proof that the cache directly caused scheduler delay','schedulerAfterQueueReturn includes time until authoritativeTick eligibility plus host wake/task delay; those remain to be separated'])
(out/'wait-shift-analysis.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(summary))
