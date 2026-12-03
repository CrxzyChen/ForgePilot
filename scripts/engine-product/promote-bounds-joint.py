"""Promote only the exact candidate satisfying the frozen ordinary window rule."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
spec=read(base/'bounds-joint-reuse-candidate.json');runs=[]
for role in ['control','candidate1','candidate2']:
    lines=(base/f'bounds-joint-reuse-{role}.log').read_text(encoding='utf-8-sig').splitlines()
    summary=json.loads(next(l for l in reversed(lines)if l.startswith('{')))
    raw=read(summary['raw'])
    gp=Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json';g=read(gp)
    assert g['status']=='PASS'and len(g['cases'])==1 and not g['failures']and not g['skips']and not g['changedInputs']
    assert raw['status']=='PASS'and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer']and not raw['webglContext']['desynchronized']
    assert raw['optionalStageReports']=='NOT_ENABLED'and all(v=='undefined'for v in raw['optionalDiagnostics'].values())
    for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        assert len(read(Path(summary['raw']).parent/(name+'.json'))['negativeControls'])==count
    runs.append(dict(role=role,gate=str(gp),raw=summary['raw'],input=raw['inputSummary']))
limit=min(100,runs[0]['input']['p95UpperBoundMs']+5)
assert all(r['input']['p95UpperBoundMs']<=limit for r in runs[1:])
for row in spec['sources']:
    assert hashlib.sha256(Path(row['path']).read_bytes()).hexdigest()==row['originalSha256']
    assert hashlib.sha256(Path(row['candidate']).read_bytes()).hexdigest()==row['sha256']
out=Path(tempfile.mkdtemp(prefix='bounds-joint-promotion-',dir=base));before=[]
for row in spec['sources']:
    path=Path(row['path']);snapshot=out/path.name;shutil.copyfile(path,snapshot)
    before.append(dict(path=str(path),snapshot=str(snapshot),sha256=row['originalSha256']))
for row in spec['sources']:Path(row['path']).write_bytes(Path(row['candidate']).read_bytes())
receipt=dict(identity='n08-bounds-joint-promotion/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='EXACT_CANDIDATE_PROMOTED_PENDING_PRODUCTION_VERIFICATION',qualification='NOT_RUN',
    sources=spec['sources'],before=before,ordinary=runs,retentionLimitMs=limit)
p=out/'result.json';p.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(p))))
