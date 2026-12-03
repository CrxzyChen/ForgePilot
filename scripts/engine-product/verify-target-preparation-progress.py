"""Verify the final evidence and synchronized board without promoting acceptance."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
run=read(base/'target-preparation-record.log')
progress=Path(run['path']);report=bound(progress)
assert report['productionChanged'] is False and report['qualification']=='NOT_RUN'
planning_log=base/'target-preparation-planning.log'
planning=json.loads(next(line for line in planning_log.read_text(encoding='utf-8-sig').splitlines() if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'
assert (planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ('target-preparation-record.log','target-preparation-sync.log','target-preparation-planning.log'):bind(base/name)
for name in ('ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md'):
    source=bind(root/'docs/development'/name);mirror=bind(root/'public/engine-product/docs/development'/name)
    assert hashes[str(source)]==hashes[str(mirror)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-target-preparation-final-verification/1',status='TARGET_RESOURCE_PREPARATION_LOCALIZED_SAMPLED_CLOCK_REJECTED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),progress=str(progress),bindings=len(hashes),
    productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'target-preparation-final-verification.json'
with out.open('x',encoding='utf-8') as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
