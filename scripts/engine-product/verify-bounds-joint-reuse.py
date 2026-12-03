"""Verify actual production evidence and unchanged phase acceptance."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'bounds-joint-reuse-record.log')['path']);report=bound(progress)
assert report['status']=='FIXED_STORAGE_JOINT_BOUNDS_REUSE_PROMOTED_ORDINARY_VERIFIED'
assert report['productionChanged']is True and report['qualification']=='NOT_RUN'
v=report['validation'];assert v['realInputs']==480 and v['longWindowCallbacks']==4200 and v['normalRetirements']==65
assert v['inputAndWindowNegativeExecutions']==64 and v['localVariants']==2
assert v['exactCasesPerVariant']==2474 and v['originalCacheComparisonsPerArm']==2560
assert v['retiredSyncs']==23 and v['pictureCases']==2
planning=json.loads(next(l for l in(base/'bounds-joint-reuse-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['bounds-joint-reuse-record.log','bounds-joint-reuse-sync.log','bounds-joint-reuse-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-bounds-joint-reuse-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=True,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'bounds-joint-reuse-final-verification.json'
with out.open('x',encoding='utf-8')as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
