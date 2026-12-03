"""Preserve the measured approval outlier with exact global IPC joins."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
base=ROOT/'artifacts/engine-functional/r17-ordinary-approval-timing'
registration_path=base/'registration-5e9zsgdy/record.json';registration=read(registration_path)
assert registration['status']=='SCOPED_CURRENT_ORDINARY_APPROVAL_TIMING_REGISTERED'
verification=registration['verification'];assert sha(verification['path'])==verification['sha256']
verified=read(verification['path']);matrix=read(verified['matrix']['path'])
assert sha(verified['matrix']['path'])==verified['matrix']['sha256']
rows=[]
for slow in registration['measuredActionsAboveReference']:
    cell=next(c for c in matrix['cells'] if c['captureMode']==slow['captureMode'])
    assert sha(cell['result'])==cell['sha256'];result=read(cell['result'])
    action=next(a for a in result['actions'] if a['phase']=='measured' and all(a[k]==slow[k] for k in ['slot','ordinal']) and a['spec']['kind']==slow['kind'])
    timing=action['timing'];assert timing['secondAnimationFrameMs']-timing['startedMs']==slow['elapsedMs']
    journal=Path(cell['result']).parent/'ipc.jsonl'
    assert sha(journal)==next(h for p,h in matrix['artifacts'].items() if Path(p).resolve()==journal.resolve())
    raw=[json.loads(s) for s in journal.read_text(encoding='utf8').splitlines()]
    starts={r['id']:r for r in raw if r['kind']=='start'};ends={r['id']:r for r in raw if r['kind']=='end'}
    assert starts.keys()==ends.keys()
    local_starts={r['id'] for r in action['ipc'] if r['kind']=='start'}
    calls=[]
    for e in [r for r in action['ipc'] if r['kind']=='end']:
        assert e==ends[e['id']];s=starts[e['id']]
        calls.append(dict(id=e['id'],channel=e['channel'],method=s['args'][0] if e['channel']=='studio:changeset:review-action' else None,
            startedInThisActionJournal=e['id'] in local_starts,
            handlerMs=e['endedMs']-e['startedMs'],observerPayloadMs=e['observerEndedMs']-e['observerStartedMs'],
            bytes=e['bytes'],rawStart=s,rawEnd=e))
    approval=[c for c in calls if c['channel']=='studio:changeset:review-action' and c['method']=='approve']
    assert len(approval)==1 and approval[0]['startedInThisActionJournal']
    rows.append(dict(sample=slow,rawTiming=timing,calls=calls,sourceResult=ref(cell['result']),globalJournal=ref(journal),
        rendererSettledMs=timing['settledMs']-timing['startedMs'],
        settledToFirstAnimationFrameMs=timing['firstAnimationFrameMs']-timing['settledMs'],
        firstToSecondAnimationFrameMs=timing['secondAnimationFrameMs']-timing['firstAnimationFrameMs'],
        approvalHandlerMs=approval[0]['handlerMs']))
assert len(rows)==1
out=Path(tempfile.mkdtemp(prefix='outlier-',dir=base))
record=dict(status='SCOPED_MEASURED_OUTLIER_GLOBAL_IPC_JOIN_VERIFIED',registration=ref(registration_path),verification=verification,
    analysisScript=ref(__file__),samples=rows,
    interpretation='The only measured action above1second is a full-capture approval. Its actual approval handler accounts for most elapsed response time. The request-approval dialog spans earlier actions and must not be added as a second independent delay. No internal worker/main scheduling cause is established by these wall-clock records.',
    limits=['Raw clocks and replies retained; no overhead subtraction or outlier removal.',
        'A prior-action request-approval end occurs inside this action journal; joins use the complete global IPC journal, never assume every end has a start in the same action.',
        'Renderer animation callbacks are not compositor or physical input evidence. Historical intermittent stalls are not proven resolved.'],
    qualification='NOT_RUN',formalAdmission=False)
(out/'record.json').write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out/'record.json'),status=record['status'],elapsedMs=rows[0]['sample']['elapsedMs'],approvalHandlerMs=rows[0]['approvalHandlerMs'])))
