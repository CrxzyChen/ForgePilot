"""Verify adopted production and scoped evidence; full qualification remains pending."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'palette-owned-admission-record.log')['path']);report=bound(progress)
assert report['status']=='PRIVATE_FINITE_PROOF_ADOPTED_ORDINARY_INPUT_AND_LONG_WINDOW_VERIFIED'
assert report['productionChanged']is True and report['qualification']=='NOT_RUN'
v=report['validation']
assert(v['inputWindows'],v['inputSamples'],v['normalProcessRetirements'])==(4,480,65)
assert(v['maintainedCases'],v['maintainedBitwiseFields'],v['maintainedInvalidInputs'],v['rejectedProofForgeries'])==(4,196511,2075,6156)
assert(v['windowCallbacks'],v['windowMeasured'],v['windowNegativeControls'])==(4200,3600,12)
for p,h in report['productionSources'].items():bind(p,h)
assert len(report['productionSources'])==3
assert report['ordinary'][-1]['role']=='production'and report['ordinary'][-1]['input']['p95UpperBoundMs']<=report['retentionLimitMs']
planning=json.loads(next(l for l in(base/'palette-owned-admission-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['palette-owned-admission-record.log','palette-owned-admission-sync.log','palette-owned-admission-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-palette-owned-admission-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=True,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'palette-owned-admission-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
