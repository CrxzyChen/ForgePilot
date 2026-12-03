"""Verify current evidence delta and retain the prior immutable receipt chain."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
progress=Path(read(base/'input-critical-record.log')['path']);report=read(bind(progress))
with ThreadPoolExecutor(max_workers=8)as pool:
    for _ in pool.map(lambda pair:bind(*pair),report['hashes'].items()):pass
assert report['status']=='POSTWARMUP_INPUT_HOST_RPC_NATIVE_TICK_ATTRIBUTED_OPTIMIZATION_PENDING'
assert not report['productionChanged'] and report['qualification']=='NOT_RUN'
assert report['validation']==dict(captures=2,inputs=240,completeRendererInputs=14,normalProcessRetirements=28,
    pixelNegativeControls=10,publicationNegativeControls=16,browserNegativeControls=18,criticalPathNegativeControls=22,
    hostNegativeControls=10,workerNegativeControls=12,ledgerNegativeControls=8)
for p,h in report['productionSources'].items():bind(p,h)
for alias in report['historicalSourceBindings']:bind(alias['snapshot'],alias['expectedSha256'])
planning=json.loads(next(l for l in(base/'input-critical-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION' and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['input-critical-record.log','input-critical-sync.log','input-critical-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
assert progress.relative_to(root).as_posix()in task['evidence']
bind(__file__)
result=dict(identity='n08-input-critical-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),previousVerifiedBindings=report['previousVerifiedBindings'],
    productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'input-critical-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
