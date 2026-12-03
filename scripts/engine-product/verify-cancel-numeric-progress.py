"""Verify promoted cancellation reuse, its evidence, and synchronized planning."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
run=read(base/'cancel-numeric-record.log')
progress=Path(run['path']);report=bound(progress)
assert report['productionChanged'] is True and report['qualification']=='NOT_RUN'
assert report['status']=='BENIGN_CANCELLATION_REUSE_PROMOTED_ORDINARY_INPUT_VERIFIED'
promotion=read(bind(base/'cancel-numeric-promotion-mfy00zp3/result.json'))
assert len(promotion['changes'])==2
for change in promotion['changes']:
    assert change['sha256']==change['candidateSha256']
    bind(change['path'],change['sha256'])
    bind(change['candidate'],change['candidateSha256'])
    bind(change['before'],change['beforeSha256'])
planning_log=base/'cancel-numeric-planning.log'
planning=json.loads(next(line for line in planning_log.read_text(encoding='utf-8-sig').splitlines() if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'
assert (planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ('cancel-numeric-record.log','cancel-numeric-sync.log','cancel-numeric-planning.log'):bind(base/name)
for name in ('ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md'):
    source=bind(root/'docs/development'/name);mirror=bind(root/'public/engine-product/docs/development'/name)
    assert hashes[str(source)]==hashes[str(mirror)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-cancel-numeric-final-verification/1',status='BENIGN_CANCELLATION_REUSE_PROMOTED_ORDINARY_INPUT_VERIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),progress=str(progress),bindings=len(hashes),
    productionChanged=True,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'cancel-numeric-final-verification.json'
with out.open('x',encoding='utf-8') as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
