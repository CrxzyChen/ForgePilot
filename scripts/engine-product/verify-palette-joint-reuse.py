"""Verify source promotion and evidence without declaring full qualification."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
run=read(base/'palette-joint-reuse-record.log');progress=Path(run['path']);report=bound(progress)
assert report['status']=='PALETTE_JOINT_REUSE_PROMOTED_ORDINARY_VERIFIED'
assert report['productionChanged']is True and report['qualification']=='NOT_RUN'
assert report['validation']==dict(realInputs=480,longWindowCallbacks=4200,normalRetirements=65,inputAndWindowNegativeExecutions=64,palettePairs=3200,invalidPoseCases=16,getterCases=2,workComparisonFrames=40,pictureCases=2,retiredSyncs=23)
planning=json.loads(next(line for line in(base/'palette-joint-reuse-planning.log').read_text(encoding='utf-8-sig').splitlines()if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['palette-joint-reuse-record.log','palette-joint-reuse-sync.log','palette-joint-reuse-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-palette-joint-reuse-final-verification/1',status=report['status'],createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    progress=str(progress),bindings=len(hashes),productionChanged=True,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'palette-joint-reuse-final-verification.json'
with out.open('x',encoding='utf-8')as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
