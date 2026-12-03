"""Attach capacity/recovery evidence; preserve earlier receipts and all failures."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
audit_path=ROOT/'artifacts/engine-functional/r16-gpu-capacity-recovery/audit-4srfhm6y/record.json'
audit=read(audit_path)
assert audit['status']=='PASS_SCOPED_CAPACITY_AND_RECOVERY' and len(audit['corruptionControls'])==11
hashes=dict(audit['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
failures=[]
for name in ['failed-audit-3fq4me5d','failed-audit-yp1goz1u']:
    folder=ROOT/'artifacts/engine-functional/r16-gpu-capacity-recovery'/name
    failed=read(folder/'result.json')
    assert failed['status']=='FAIL_AUDITOR_NAMESPACE_COLLISION' and failed['actorResultsChanged'] is False
    assert sha(folder/'checker.py')==failed['checkerSha256']
    for p in [folder/'result.json',folder/'checker.py']:hashes[str(p)]=sha(p)
    failures.append(str(folder/'result.json'))
for p in [audit_path,Path(__file__).resolve()]:hashes[str(p)]=sha(p)
base=ROOT/'artifacts/engine-functional/r16-gpu-capacity-recovery'
out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
record=dict(identity='r16-gpu-capacity-recovery-delivery/1',status='SCOPED_GPU_CAPACITY_AND_GENERATION_RECOVERY_VERIFIED',
    audit=dict(path=str(audit_path),sha256=sha(audit_path)),hashes=hashes,capacity=audit['capacity'],recovery=audit['recovery'],
    corruptionControls=audit['corruptionControls'],preservedAuditorFailures=failures,
    scope=audit['scope'],productSourceChanged=False,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
(out/'record.json').write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
status=read(status_path)
status['receipts']['currentGpuCapacityRecovery']=dict(path=str((out/'record.json').relative_to(ROOT)).replace('\\','/'),sha256=sha(out/'record.json'))
status['currentGpuCapacityRecovery']=dict(status=record['status'],capacity=audit['capacity'],recovery=audit['recovery'],
    corruptionControls=11,qualification='NOT_RUN',formalAdmission=False)
pending='Live device-generation recovery/lost-segment integration and real3600-query capacity readback remain pending; existing unit capacity coverage is not those GPU measurements.'
assert pending in status['currentPlayerGpuClose']['remaining']
status['currentPlayerGpuClose']['remaining'].remove(pending)
status['currentPlayerGpuClose']['capacityAndRecoverySupplement']=status['receipts']['currentGpuCapacityRecovery']
assert status['formalProgress']==dict(accepted=33,total=48,R16='3/6',R17='0/6')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
assert sha(out/'record.json')==read(status_path)['receipts']['currentGpuCapacityRecovery']['sha256']
print(json.dumps(dict(path=str(out/'record.json'),status=record['status'],formalProgress='33/48')),flush=True)
