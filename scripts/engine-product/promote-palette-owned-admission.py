"""Promote the exact isolated candidate after ordinary and semantic checks."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
spec=read(base/'palette-owned-admission-manifest.json');runs=[];hashes={}
def bind(p):
    p=Path(p).resolve();hashes[str(p)]=digest(p);return p
for name,run,count in [('palette-owned-admission','run-IdoxGq',1),('palette-owned-wire-negative','run-tRDLt5',1),('palette-owned-picture','run-q6J27F',2)]:
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';g=read(bind(p))
    assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])and not g['failures']and not g['skips']and not g['changedInputs']
    for group in ['hashes','artifactHashes']:
        for q,h in g[group].items():assert digest(bind(q))==h,(q,h)
types=read(bind(base/'block128-types-QEK034/result.json'));assert types['status']=='PASS'and not types['diagnostics']
for role in ['control','candidate1','candidate2']:
    log=bind(base/f'palette-owned-{role}-input.log');lines=log.read_text(encoding='utf-8-sig').splitlines()
    summary=json.loads(next(l for l in reversed(lines)if l.startswith('{')));rawpath=bind(summary['raw']);raw=read(rawpath)
    gp=bind(Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json');g=read(gp)
    assert g['status']=='PASS'and len(g['cases'])==1 and not g['failures']and not g['skips']and not g['changedInputs']
    assert raw['status']=='PASS'and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer']and not raw['webglContext']['desynchronized']
    assert raw['optionalStageReports']=='NOT_ENABLED'and all(v=='undefined'for v in raw['optionalDiagnostics'].values())
    for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        assert len(read(bind(rawpath.parent/(name+'.json')))['negativeControls'])==count
    runs.append(dict(role=role,gate=str(gp),raw=str(rawpath),input=raw['inputSummary']))
limit=min(100,runs[0]['input']['p95UpperBoundMs']+5);assert all(r['input']['p95UpperBoundMs']<=limit for r in runs[1:])
for row in spec['sources']:
    assert digest(row['path'])==row['originalSha256'];assert digest(row['candidate'])==row['sha256']
out=Path(tempfile.mkdtemp(prefix='palette-owned-promotion-',dir=base));before=[]
for row in spec['sources']:
    path=Path(row['path']);snapshot=out/path.name;shutil.copyfile(path,snapshot)
    before.append(dict(path=str(path),snapshot=str(snapshot),sha256=row['originalSha256']))
bind(__file__);bind(base/'palette-owned-admission-manifest.json')
for row in spec['sources']:Path(row['path']).write_bytes(Path(row['candidate']).read_bytes())
receipt=dict(identity='n08-palette-owned-promotion/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='EXACT_CANDIDATE_PROMOTED_PENDING_PRODUCTION_VERIFICATION',qualification='NOT_RUN',
    sources=spec['sources'],before=before,ordinary=runs,retentionLimitMs=limit,hashes=hashes)
p=out/'result.json';p.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
(base/'palette-owned-promotion-pointer.json').write_text(json.dumps(dict(path=str(p)))+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(p))))
