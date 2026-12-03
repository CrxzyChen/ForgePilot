"""Verify exact evidence and planning without upgrading pending qualification."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'native-call-decoder-record.log')['path']);report=bound(progress)
assert report['status']=='CURRENT_NATIVE_CALL_AND_CACHE_TASK_WALL_ATTRIBUTED_PRODUCTION_UNCHANGED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
v=report['validation']
assert(v['fullWindows'],v['callbacks'],v['measured'],v['normalProcessRetirements'])==(2,8400,7200,28)
assert(v['windowNegativeControls'],v['callNegativeControls'],v['cacheNegativeControls'])==(24,12,4)
assert(v['completeFences'],v['nativeCacheTasks'],v['excludedFences'],v['boundaryClamps'])==(138,182,2,3)
assert report['failedCapture']['normalRetirement']is False
for p,h in report['productionSources'].items():bind(p,h)
planning=json.loads(next(l for l in(base/'native-call-decoder-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['native-call-decoder-record.log','native-call-decoder-sync.log','native-call-decoder-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-native-call-decoder-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'native-call-decoder-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
