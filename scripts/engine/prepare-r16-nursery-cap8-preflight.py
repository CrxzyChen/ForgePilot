"""Check a less aggressive startup parameter without claiming main-only scope."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OLD=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/startup-v4-gqnslbwv'
BASE=ROOT/'artifacts/engine-functional/r16-nursery-cap8-preflight';BASE.mkdir(exist_ok=True)
OUT=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
old=json.loads((OLD/'contract.json').read_text(encoding='utf8'))
assert sha(OLD/'probe.mjs')==old['probeSha256']and sha(OLD/'run.mjs')==old['runnerSha256']
assert sha(old['electron'])==old['electronSha256']
probe=(OLD/'probe.mjs').read_text(encoding='utf8').replace("'cap1'","'cap8'").replace('--max-semi-space-size=1','--max-semi-space-size=8')
(OUT/'probe.mjs').write_text(probe,encoding='utf8')
run=(OLD/'run.mjs').read_text(encoding='utf8').replace("'cap1'","'cap8'").replace('--max-semi-space-size=1','--max-semi-space-size=8').replace('r16-main-v8-semi-space-startup-preflight/4','r16-nursery-cap8-synthetic-worker-preflight/1')
before="const success=rows.every(r=>r.exit===0&&r.status==='PASS')&&rows[1].mainMaximumNewSpaceBytes<=2*1024*1024&&rows[0].mainMaximumNewSpaceBytes>rows[1].mainMaximumNewSpaceBytes&&rows[1].rendererMaximumNewSpaceBytes>2*1024*1024;"
after="const success=rows.every(r=>r.exit===0&&r.status==='PASS')&&rows[1].mainMaximumNewSpaceBytes<=16*1024*1024&&rows[1].workerMaximumNewSpaceBytes<=8*1024*1024&&rows[0].workerMaximumNewSpaceBytes===rows[1].workerMaximumNewSpaceBytes&&rows[0].rendererMaximumNewSpaceBytes===rows[1].rendererMaximumNewSpaceBytes;"
assert run.count(before)==1;run=run.replace(before,after)
run=run.replace("status:success?'PASS_MAIN_CAP_AND_UNCAPPED_RENDERER_OBSERVED':'FAIL_OR_INSUFFICIENT_CAP_DISTRIBUTION_EVIDENCE'","status:success?'PASS_SYNTHETIC_FLAG_REMOVAL_AND_NATIVE_WORKER_BOUND_ONLY':'FAIL_SYNTHETIC_NATIVE_WORKER_OR_RENDERER_BOUND',mainEffect:rows[0].mainMaximumNewSpaceBytes===rows[1].mainMaximumNewSpaceBytes?'INSUFFICIENT_CHURN_SEPARATION':'SYNTHETIC_MAIN_CAP_DIFFERENCE_OBSERVED',limits:'Synthetic64-round churn only. Main effective cap under actual Workbench not established when both maxima coincide. One8MiB-limited Node Worker is not every Studio Worker; no main-only claim,RGB,throughput,RSS,default-delivery or qualification. Preserve earlier1MiB rejected whole-tree intervention and old8MiB no-separation preflight.'")
(OUT/'run.mjs').write_text(run,encoding='utf8')
spec=dict(identity='r16-nursery-cap8-preflight-preparation/1',status='PREPARED_BEFORE_ACTORS',priorContract=str(OLD/'contract.json'),priorResult=str(OLD/'result.json'),currentRendererRecord=str(ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea/record-zg78wwhk/record.json'),
    changes='Same synthetic main/8MiB-Worker/blank-renderer workload. Exact cap1->cap8 parameter specialization; renderer switch removed before initialization. Main byte bound16MiB and unchanged selected Worker/renderer observations are prerequisite screens only.',
    hypotheses='Moderate main startup policy may constrain late growth without the known2MiB Worker effect of cap1. Synthetic no-separation does not prove the main cap effective or ineffective during full work.',
    newActorsScheduled=2,gameCycles=0,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
files=[Path(__file__),OLD/'contract.json',OLD/'result.json',OLD/'probe.mjs',OLD/'run.mjs',OUT/'probe.mjs',OUT/'run.mjs',Path(spec['currentRendererRecord']),Path(old['electron'])]
spec['hashes']={str(p):sha(p)for p in files}
(OUT/'preparation.json').write_text(json.dumps(spec,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(root=str(OUT),newActorsScheduled=2,gameCycles=0,qualification='NOT_RUN')))
