"""Seal current sustained and pending-branch evidence without expanding its scope."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0],
             'record-screenshot-observer-control.py','exec'))
progress=Path(read(base/'clock-promoted-window-record.log')['path']);report=read(bind(progress))
with ThreadPoolExecutor(max_workers=8)as pool:
    for _ in pool.map(lambda pair:bind(*pair),report['hashes'].items()):pass
assert report['status']=='NATIVE_CADENCE_MEASURED_CONTROLLER_PENDING_PRIORITY'
assert not report['productionChanged']and report['qualification']=='NOT_RUN'
assert report['validation']==dict(windows=2,callbacks=8400,originalNegativeControls=24,analysisNegativeControls=14,retiredProcesses=26)
for p,h in report['productionSources'].items():bind(p,h)
for alias in report['historicalSourceBindings']:bind(alias['snapshot'],alias['expectedSha256'])
assert len(report['gates'])==len(report['analyses'])==2
planning=json.loads(next(line for line in(base/'clock-promoted-window-planning.log').read_text(encoding='utf-8-sig').splitlines()if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'
assert(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['clock-promoted-window-record.log','clock-promoted-window-sync.log','clock-promoted-window-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
assert progress.relative_to(root).as_posix()in task['evidence']
bind(__file__)
result=dict(identity='n08-clock-promoted-window-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],productionChanged=False,qualification='NOT_RUN',progress=str(progress),bindings=len(hashes),
    previousVerifiedBindings=report['previousVerifiedBindings'],planning=planning,hashes=hashes)
out=base/'clock-promoted-window-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
