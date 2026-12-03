"""Verify retained failures, unchanged production and synchronized active plan."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
# Independent immutable file checks keep the same before/after stat and digest
# assertions. Bounded concurrent reads avoid serial filesystem latency.
def bound(path):
    r=read(bind(path))
    pairs=[(name,digest) for group in ('hashes','sourceHashes','artifactHashes','projectHashes')for name,digest in r.get(group,{}).items()]
    with ThreadPoolExecutor(max_workers=8)as pool:
        for _ in pool.map(lambda pair:bind(*pair),pairs):pass
    return r
progress=Path(read(base/'selection-key-record.log')['path']);report=bound(progress)
assert report['status']=='NATIVE_ATTRIBUTION_REUSED_LOCAL_KEY_COST_REDUCED_ORDINARY_BUDGET_REJECTED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
assert report['adoption']==dict(decision='REJECT_ORDINARY_INPUT_BUDGET',limitMs=100,failedRole='candidate2',rerunForGreen=False)
assert report['validation']==dict(ordinaryWindows=3,inputs=360,pixelNegativeControls=15,publicationNegativeControls=24,normalProcessRetirements=39)
assert report['selection']['analysis']['keyWork']==dict(baseline=128,candidate=4)
assert len(report['ordinary'])==3 and report['ordinary'][0]['input']['budget']=='FAIL' and report['ordinary'][2]['input']['budget']=='FAIL'
for p,h in report['productionSources'].items():bind(p,h)
planning=json.loads(next(l for l in(base/'selection-key-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION' and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['selection-key-record.log','selection-key-sync.log','selection-key-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-selection-key-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'selection-key-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
