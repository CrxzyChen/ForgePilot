"""Verify repeated ordinary coverage and synchronized, unpromoted plan."""
from pathlib import Path

exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
run=read(base/'studio-repetitions-record.log');progress=Path(run['path']);report=bound(progress)
assert report['status']=='THREE_REPETITIONS_EACH_CURRENT_STUDIO_PRESET_COVERED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
v=report['validation']
assert v['windows']==v['originalCases']==9 and v['drawCallbacks']==37800
assert v['nativeMeasuredIntervals']==v['drawMeasuredSamples']==32400
assert v['originalNegativeControlExecutions']==108 and v['matrixNegativeControls']==9
assert v['failures']==v['skips']==0
planning=json.loads(next(line for line in(base/'studio-repetitions-planning.log').read_text(encoding='utf-8-sig').splitlines()if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['studio-repetitions-record.log','studio-repetitions-sync.log','studio-repetitions-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-current-studio-repetitions-final-verification/1',status=report['status'],
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),progress=str(progress),bindings=len(hashes),
    productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'studio-repetitions-final-verification.json'
with out.open('x',encoding='utf-8')as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
