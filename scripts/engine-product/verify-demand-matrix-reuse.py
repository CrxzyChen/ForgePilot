"""Verify failed-window attribution without claiming completion or performance qualification."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'demand-matrix-reuse-record.log')['path']);report=bound(progress)
assert report['status']=='FAILED_WINDOW_PREFIX_MEASURED_ADJACENT_PRODUCT_CANDIDATE_REJECTED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
v=report['validation'];assert v['sealedRAFs']==256 and v['partitionedSubmissions']==51 and v['prefixNegativeControls']==10
assert v['completeWindowPasses']==0 and v['failedWindowCallbacks']==599 and v['failedCleanupRetirements']==13
assert v['originalDifferentials']==13 and v['additionalComparisons']==23 and v['alternatingLocalRounds']==21
planning=json.loads(next(l for l in(base/'demand-matrix-reuse-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['demand-matrix-reuse-record.log','demand-matrix-reuse-sync.log','demand-matrix-reuse-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-demand-matrix-reuse-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'demand-matrix-reuse-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
