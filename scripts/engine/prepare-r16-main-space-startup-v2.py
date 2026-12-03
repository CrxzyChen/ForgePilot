"""Preserve the failed ESM-ready preflight and prepare a callback entry."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
before=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/startup-t8sgnapr'
summary=dict(status='FAIL_STARTUP_PREFLIGHT_RESULT_MISSING',processReceipt=str(before/'default-process.json'),timeoutMs=30000,applicationResult='MISSING',cap8='NOT_RUN',qualification='NOT_RUN',productChanged=False,possibleMechanism='Top-level await app.whenReady during Electron ESM initialization; next version uses a callback and phase records, not a larger timeout.')
(before/'failure-summary.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='startup-v2-',dir=before.parent))
text=(before/'probe.mjs').read_text(encoding='utf8');edits=[]
for old,new in [('try{\n result.main=churn();await app.whenReady();',"app.whenReady().then(async()=>{\ntry{\n writeFileSync(out+'/phase-'+mode+'.json',JSON.stringify({phase:'ready-before-churn',pid:process.pid}));\n result.main=churn();"),("app.exit(result.status==='PASS'?0:1);}","app.exit(result.status==='PASS'?0:1);}\n});")]:
    assert text.count(old)==1
    text=text.replace(old,new);edits.append(dict(before=old,after=new))
(out/'probe.mjs').write_bytes(text.encode('utf8'))
runner=(before/'run.mjs').read_text(encoding='utf8')
old="const value=JSON.parse(readFileSync(join(out,mode+'.json'),'utf8'));"
new="const resultPath=join(out,mode+'.json'),value=existsSync(resultPath)?JSON.parse(readFileSync(resultPath,'utf8')):{status:'FAIL_RESULT_MISSING'};"
assert runner.count(old)==1;runner=runner.replace(old,new)
(out/'run.mjs').write_bytes(runner.encode('utf8'))
(out/'specialization.json').write_text(json.dumps(dict(before=str(before/'probe.mjs'),beforeSha256=hashlib.sha256((before/'probe.mjs').read_bytes()).hexdigest(),edits=edits,methodChange='Callback startup and explicit ready phase; same64round churn,64px renderer,30second bound. Missing result produces a durable failed summary.',productChanged=False),indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out))))
