"""Register complete scoped timing evidence without promoting formal acceptance."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
def bound(r):assert ref(r['path'])==r,r
path=Path(sys.argv[1]).resolve();report=read(path)
assert report['status']=='SCOPED_ORDINARY_APPROVAL_TIMING_MEASURED'
for k in ['matrix','prepared','policy','verifier','originalVerifier','driverExit','driverRecord','driverStdout']:bound(report[k])
driver=read(report['driverExit']['path']);assert driver['exitCode']==0 and driver['signal'] is None
matrix=read(report['matrix']['path']);assert matrix['status']=='COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW'
assert matrix['changedInputs']==[] and report['qualification']=='NOT_RUN' and report['formalAdmission'] is False
for p,h in (matrix['bindings']|matrix['artifacts']).items():assert sha(p)==h,p
coverage=report['coverage']
assert coverage['cells']==2 and coverage['fullCaptureCells']==coverage['commonOnlyCells']==1
assert coverage['forward']==coverage['verifiedUndos']==1728 and coverage['actions']==12096
assert coverage['measuredGroups']==112 and coverage['pilotGroups']==coverage['requiredSkips']==0
assert report['sourcePair']=='EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'
bound(matrix['pilot']);pilot=read(matrix['pilot']['path']);assert pilot['status']=='SCOPED_ORDINARY_APPROVAL_TIMING_PILOT_VERIFIED'
assert pilot['coverage']['forward']==pilot['coverage']['verifiedUndos']==48
summaries=[]
for mode in ['common','full']:
    for kind in ['file','approve']:
        groups=[d for d in report['distributions'] if d['phase']=='measured' and d['captureMode']==mode and d['kind']==kind]
        assert len(groups)==8 and all(d['metrics']['secondAnimationFrameMs']['n']==100 for d in groups)
        summaries.append(dict(captureMode=mode,kind=kind,perSlot=[dict(slot=d['slot'],**d['metrics']['secondAnimationFrameMs']) for d in groups]))
slow=[]
for cell in matrix['cells']:
    assert sha(cell['result'])==cell['sha256'] and cell['status']=='PASS'
    row=read(cell['result']);assert row['applicationExit']['code']==0 and row['forcedCleanup'] is False
    for action in row['actions']:
        if action['phase']!='measured':continue
        timing=action['timing'];elapsed=timing['secondAnimationFrameMs']-timing['startedMs']
        if elapsed>1000:slow.append(dict(captureMode=cell['captureMode'],slot=action['slot'],kind=action['spec']['kind'],ordinal=action['ordinal'],elapsedMs=elapsed,settledMs=timing['settledMs']-timing['startedMs']))
base=ROOT/'artifacts/engine-functional/r17-ordinary-approval-timing';out=Path(tempfile.mkdtemp(prefix='registration-',dir=base))
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';status=read(status_path)
assert status['currentOrdinaryApprovalIsolation']['status']=='SCOPED_ORDINARY_APPROVAL_ISOLATION_VERIFIED'
shutil.copyfile(status_path,out/'status-before.json')
protected={str(ROOT/p):sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
record=dict(status='SCOPED_CURRENT_ORDINARY_APPROVAL_TIMING_REGISTERED',verification=ref(path),pilot=matrix['pilot'],coverage=coverage,
    currentRepair=status['currentOrdinaryApprovalIsolation']['record'],reviewAndApproval=summaries,aboveReferenceP95=report['aboveReferenceP95'],
    measuredActionsAboveReference=sorted(slow,key=lambda r:r['elapsedMs'],reverse=True),
    historicalFailure=ref(ROOT/'artifacts/engine-functional/r17-current-capture-qualification/assembled-9qsc3pmc/verification.json'),
    protectedHashes=protected,registrationScript=ref(__file__),qualification='NOT_RUN',formalAdmission=False,
    limits='Two sequential current3d common/full cells with unchanged per-slot samples and business assertions. Descriptive current timings only; no causal before/after claim, physical input/compositor qualification, full18-cell acceptance or resolution of historical intermittent stalls.')
record_path=out/'record.json';record_path.write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
status['currentOrdinaryApprovalTiming']=dict(status=record['status'],record=ref(record_path),coverage=coverage,
    aboveReferenceP95=len(report['aboveReferenceP95']),actionsAboveReference=len(slow),qualification='NOT_RUN',formalAdmission=False)
status['next']=('Inspect the newly verified current3d common/full timing distributions and every retained slow action before selecting the next repair or measurement. '
    'Ordinary approval preparation is isolated and functionally verified, but end-to-end response and input responsiveness are separate requirements. '
    'Do not rerun this unchanged pair or promote it to the original18-cell/whole-round qualification. Historical failures remain preserved. '
    'GPU capture and second physical audio remain owner-deferred; formal33/48 and R16/R17/R18 dependencies remain unchanged.')
status_path.write_text(json.dumps(status,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
for p,h in protected.items():assert sha(p)==h,p
print(json.dumps(dict(record=str(record_path),status=record['status'],aboveReferenceP95=len(report['aboveReferenceP95']),slowActions=len(slow),coverage=coverage)))
