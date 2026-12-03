"""Attribute native16tick subphases only after original666tick state equivalence."""
from pathlib import Path
import copy,hashlib,json,math,statistics,sys
root=Path.cwd();gatepath=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate=read(gatepath)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
detail=gate['cases'][0]['details'];assert detail['ticks']==666 and detail['actors']==32
assert detail['completePresentationAndPhysicsEqual'] and detail['numericalBuffersAndSignedZeroPreservedByComparison']
assert detail['exactStdoutByteCounts'] and detail['quietDefaultStderrBytes']==0
paths=[Path(p)for p in gate['artifactHashes']if p.endswith('native-compound-cost.jsonl')];assert len(paths)==1
path=paths[0];assert sha(path)==gate['artifactHashes'][str(path)]
rows=[json.loads(line)for line in path.read_text(encoding='utf-8').splitlines()]
names={
    'native-world-commit-phases/1':['transforms2d','transforms3d','spatial2d','spatial3d','objects','journal','publish-derived','project-components'],
    'native-animation-step-phases/1':['admission-deformation','controllers','actions','collect-clock-writes','events','roots','write-batch','end-system','publish-events'],
}
def validate(data):
    assert len(data)==192
    grouped={}
    for version in ['native-tick-phases/1','native-controller-phases/1',*names]:
        items=[r for r in data if r.get('version')==version]
        assert [r['tick']for r in items]==list(range(601,617))
        for item in items:
            assert all(isinstance(v,(int,float))and math.isfinite(v)and v>=0 for _,v in item['records'])
            assert len({n for n,_ in item['records']})==len(item['records'])
            if version in names:assert [n for n,_ in item['records']]==names[version]
        grouped[version]={r['tick']:dict(r['records'])for r in items}
    handlers=[r for r in data if r.get('phase')=='compound'];frames=[r for r in data if r.get('phase')=='frame']
    assert [r['tick']for r in handlers]==[r['tick']for r in frames]==list(range(601,665))
    result=[]
    for tick in range(601,617):
        t=grouped['native-tick-phases/1'][tick]
        world=grouped['native-world-commit-phases/1'][tick];animation=grouped['native-animation-step-phases/1'][tick]
        assert sum(world.values())<=t['world_commit']+1e-6
        assert sum(animation.values())<=t['animation']+1e-6
        result.append(dict(tick=tick,world=world,animation=animation,
            enclosingWorldCommitMs=t['world_commit'],enclosingAnimationMs=t['animation'],
            worldObservationRemainderMs=t['world_commit']-sum(world.values()),
            animationObservationRemainderMs=t['animation']-sum(animation.values())))
    return result
matched=validate(rows);controls=[]
world=lambda data:next(r for r in data if r.get('version')=='native-world-commit-phases/1')
animation=lambda data:next(r for r in data if r.get('version')=='native-animation-step-phases/1')
for name,mutate in [
    ('missing-row',lambda r:r.pop()),
    ('duplicate-tick',lambda r:world(r).__setitem__('tick',602)),
    ('missing-phase',lambda r:world(r)['records'].pop()),
    ('wrong-phase',lambda r:animation(r)['records'][0].__setitem__(0,'wrong')),
    ('negative-duration',lambda r:world(r)['records'][0].__setitem__(1,-1)),
    ('nonfinite-duration',lambda r:world(r)['records'][0].__setitem__(1,math.nan)),
    ('outside-parent',lambda r:world(r)['records'][0].__setitem__(1,1000)),
    ('wrong-series',lambda r:animation(r).__setitem__('version','wrong')),
]:
    damaged=copy.deepcopy(rows);mutate(damaged)
    try:validate(damaged)
    except(AssertionError,KeyError):controls.append(name)
    else:raise AssertionError(name)
def stats(values):
    v=sorted(values);return dict(n=len(v),mean=statistics.mean(v),p50=v[math.ceil(len(v)*.5)-1],
                                 p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
summary={kind:{phase:stats(r[kind][phase]for r in matched)for phase in matched[0][kind]}for kind in ['world','animation']}
summary['enclosing']={key:stats(r[key]for r in matched)for key in ['enclosingWorldCommitMs','enclosingAnimationMs','worldObservationRemainderMs','animationObservationRemainderMs']}
files=[gatepath,path,Path(__file__),root/'docs/development/contracts/N08-WORLD-COMMIT-PHASES.json',
       root/'artifacts/engine-product/N08/world-commit-prerequisite-reuse.json']
report=dict(identity='n08-world-commit-phases-analysis/1',status='ORIGINAL666_PARITY_AND16_NATIVE_SUBPHASES_VERIFIED',
            qualification='NOT_RUN',productionChanged=False,ticks=[601,616],summary=summary,rows=matched,
            negativeControls=controls,validation=detail,
            limitations=['Actual neutral native runtime/worker execution, with full original666tick state parity. No browser window/input latency qualification.',
                        '16 consecutive native ticks are a bounded diagnostic, not a stable performance distribution.',
                        'Subphase elapsed wall times include OS descheduling and observers. Nested categories cannot be added across levels.',
                        'Production renderer and ordinary executable are unchanged; no new human flicker acceptance.'],
            hashes={str(p.resolve()):sha(p)for p in files})
output=path.parent/'world-commit-phases-analysis.json'
with output.open('x',encoding='utf-8')as f:json.dump(report,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(output),summary=summary,negativeControls=len(controls))))
