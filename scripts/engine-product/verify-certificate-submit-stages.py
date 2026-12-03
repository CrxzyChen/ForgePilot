"""Final integrity and planning check; no performance-qualification upgrade."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
progress=Path(read(base/'certificate-submit-stages-record.log')['path']);report=bound(progress)
assert report['status']=='NATIVE_ACTIVITY_QUERY_MEASURED_PREFLIGHT_NOT_PROMOTED'
assert report['productionChanged']is False and report['qualification']=='NOT_RUN'
assert report['validation']==dict(passiveRAFs=512,partitionedSubmissions=103,longWindowCallbacks=8400,normalRetirements=26,negativeControlExecutions=60,defaultTimingPairs=31,defaultControls=3,localGlObjectsRetired=225)
planning=json.loads(next(l for l in(base/'certificate-submit-stages-planning.log').read_text(encoding='utf-8-sig').splitlines()if l.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'and(planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ['certificate-submit-stages-record.log','certificate-submit-stages-sync.log','certificate-submit-stages-planning.log']:bind(base/name)
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
    a=bind(root/'docs/development'/name);b=bind(root/'public/engine-product/docs/development'/name);assert hashes[str(a)]==hashes[str(b)]
plan=read(root/'docs/development/ENGINE-PLAN.json');task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-certificate-submit-stages-final-verification/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=report['status'],progress=str(progress),bindings=len(hashes),productionChanged=False,qualification='NOT_RUN',planning=planning,hashes=hashes)
out=base/'certificate-submit-stages-final-verification.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
