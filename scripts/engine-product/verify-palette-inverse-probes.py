"""Verify rejected candidates and unchanged production, not performance qualification."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'palette-inverse-probes-record.log')['path']);report=bound(progress)
assert report['status']=='INVERSE_ASSERTION_REUSE_MEASURED_BOTH_CANDIDATES_REJECTED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
assert report['validation']==dict(candidates=2,paletteByteComparisons=6400,invalidPoseComparisons=32,getterComparisons=4,
    customBehaviorComparisons=26,splitGroupFrames=3,workFrames=80,alternatingRoundsPerArm=21,
    ordinaryCandidateTrials=0,newInputCaptures=0,newLongWindowPasses=0)
for p,h in report['productionSources'].items():bind(p,h)
planning=json.loads(next(l for l in(base/'palette-inverse-probes-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['palette-inverse-probes-record.log','palette-inverse-probes-sync.log','palette-inverse-probes-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-palette-inverse-probes-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'palette-inverse-probes-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
