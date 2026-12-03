"""Verify the final evidence and synchronized board without promoting acceptance."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
run=read(base/'pending-input-production-record.log')
progress=Path(run['path']);report=read(bind(progress))
names=('ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md')
documents={str((root/prefix/name).resolve()) for prefix in ['docs/development','public/engine-product/docs/development'] for name in names}
historical_documents=[]
for path,digest in report['hashes'].items():
    if path in documents:
        archive=next((p for p,h in report['hashes'].items() if h==digest and Path(p).name==Path(path).name and str(base/'studio-engine-profile-prepared-bBissD') in p),None)
        assert archive is not None,(path,digest)
        bind(archive,digest);historical_documents.append(dict(original=path,archive=archive,sha256=digest))
    else:bind(path,digest)
bind(root/'scripts/engine-product/verify-pending-input-production.py')
bind(base/'pending-input-production-final-verification.log')
assert report['productionChanged'] is True and report['qualification']=='NARROW_120_SAMPLE_MIXED_DPI1_UPPER_BOUND_ONLY'
planning_log=base/'pending-input-production-planning.log'
planning=json.loads(next(line for line in planning_log.read_text(encoding='utf-8-sig').splitlines() if line.startswith('{')))
assert planning['status']=='PASS_PLAN_AND_ISOLATION'
assert (planning['accepted'],planning['tasks'],planning['acceptance'])==(20,27,81)
for name in ('pending-input-production-record.log','pending-input-production-sync.log','pending-input-production-planning.log'):bind(base/name)
for name in ('ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md'):
    source=bind(root/'docs/development'/name);mirror=bind(root/'public/engine-product/docs/development'/name)
    assert hashes[str(source)]==hashes[str(mirror)]
plan=read(root/'docs/development/ENGINE-PLAN.json')
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
bind(__file__)
result=dict(identity='n08-pending-input-production-final-verification/1',status='CURRENT_HASHES_MATCH_PRODUCTION_PROMOTION',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),progress=str(progress),bindings=len(hashes),
    productionChanged=True,qualification=report['qualification'],planning=planning,historicalDocumentBindings=historical_documents,hashes=hashes)
out=base/'pending-input-production-final-verification.json'
with out.open('x',encoding='utf-8') as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
