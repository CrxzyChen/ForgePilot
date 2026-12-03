"""Verify current source equals the tested candidate, plus the immutable evidence."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
progress=Path(read(base/'clock-runtime-record.log')['path']);report=read(bind(progress))
with ThreadPoolExecutor(max_workers=8)as pool:
    for _ in pool.map(lambda pair:bind(*pair),report['hashes'].items()):pass
assert report['status']=='TYPED_CLOCK_PROMOTED'and report['productionChanged']
assert report['qualification']=='NOT_RUN'
assert report['validation']==dict(runtimeTests=67,completeStateTicks=1200,measuredTicks=600,ordinaryInputs=480,pixelControls=20,publicationControls=32,retiredProcesses=52)
for p,h in report['productionSources'].items():bind(p,h)
for alias in report['historicalSourceBindings']:bind(alias['snapshot'],alias['expectedSha256'])
for change in report['changes']:
    assert change['before']!=change['after']==change['testedSha256']
    bind(change['path'],change['after']);bind(change['testedSource'],change['testedSha256'])
    alias=next(a for a in report['historicalSourceBindings']if a['path']==change['path'])
    assert alias['expectedSha256']==change['before']
iso=Path(report['build']).parent/'isolated-root';same=0
for candidate in iso.rglob('*.rs'):
    original=root/candidate.relative_to(iso)
    bind(original);bind(candidate,hashes[str(original)])
    same+=1
method=read(Path(report['build']).parent/'method.json')
expected={p for p in method['sources']if Path(p).suffix=='.rs'and 'artifacts'not in Path(p).parts}
assert same==len(expected)and same>0
planning=json.loads(next(line for line in(base/'clock-runtime-planning.log').read_text(encoding='utf-8-sig').splitlines()if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'
assert(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['clock-runtime-record.log','clock-runtime-sync.log','clock-runtime-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
assert progress.relative_to(root).as_posix()in task['evidence']
bind(__file__)
result=dict(identity='n08-clock-runtime-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],productionChanged=True,qualification='NOT_RUN',progress=str(progress),bindings=len(hashes),
    testedRustSourcesEqualCurrent=same,previousVerifiedBindings=report['previousVerifiedBindings'],planning=planning,hashes=hashes)
out=base/'clock-runtime-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),testedRustSourcesEqualCurrent=same,status=result['status'])))
