"""Verify new evidence and current sources, linking the prior immutable receipt."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
def bound(path):
    r=read(bind(path));pairs=[(p,h)for key in ('hashes','sourceHashes','artifactHashes','projectHashes')for p,h in r.get(key,{}).items()]
    with ThreadPoolExecutor(max_workers=8)as pool:
        for _ in pool.map(lambda pair:bind(*pair),pairs):pass
    return r
progress=Path(read(base/'layout-invalidation-record.log')['path']);report=bound(progress)
assert report['status']=='CURRENT_LAYOUT_WRITERS_BOUND_INPUT_CRITICAL_PATH_NOT_YET_ATTRIBUTED'
assert not report['productionChanged'] and report['qualification']=='NOT_RUN'
assert report['validation']==dict(negativeControls=9,sourceMapChecks=4,callbacks=4200,measured=3600,windowNegativeControls=12,normalProcessRetirements=14)
assert report['layoutAssociations']['onlyStatusBar']==62 and report['layoutAssociations']['total']==66
for p,h in report['productionSources'].items():bind(p,h)
planning=json.loads(next(l for l in(base/'layout-invalidation-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION' and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['layout-invalidation-record.log','layout-invalidation-sync.log','layout-invalidation-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-layout-invalidation-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status=report['status'],
    progress=str(progress),bindings=len(hashes),previousVerifiedBindings=report['previousVerifiedBindings'],productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'layout-invalidation-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
