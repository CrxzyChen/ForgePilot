"""A new1MiB nursery intervention; the unsuccessful8MiB distribution stays failed."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
before=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/startup-v2-zfp03g_5'
result=json.loads((before/'result.json').read_text(encoding='utf8'));assert result['status']=='FAIL_OR_INSUFFICIENT_CAP_DISTRIBUTION_EVIDENCE'
out=Path(tempfile.mkdtemp(prefix='startup-v3-',dir=before.parent))
edits=[]
for name in ['probe.mjs','run.mjs']:
    text=(before/name).read_text(encoding='utf8');original=text
    text=text.replace('cap8','cap1').replace('--max-semi-space-size=8','--max-semi-space-size=1')
    if name=='run.mjs':
        assert text.count('16*1024*1024')==2
        text=text.replace('16*1024*1024','2*1024*1024')
        text=text.replace('r16-main-v8-semi-space-startup-preflight/1','r16-main-v8-semi-space-startup-preflight/3')
    (out/name).write_bytes(text.encode('utf8'))
    edits.append(dict(file=name,before=str(before/name),beforeSha256=hashlib.sha256((before/name).read_bytes()).hexdigest(),afterSha256=hashlib.sha256(text.encode('utf8')).hexdigest()))
(out/'method-change.json').write_text(json.dumps(dict(identity='r16-main-one-MiB-nursery-startup-intervention/1',priorFailure=str(before/'result.json'),changes=edits,scope='New1MiB startup setting, predeclared before actors; effective nursery capability only, not a changed RSS tolerance or retrospective PASS for cap8. Main V8 initialized with flag; switch removed before renderer creation. Original churn count,30s bound and renderer unchanged.',qualification='NOT_RUN',productChanged=False),indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out))))
