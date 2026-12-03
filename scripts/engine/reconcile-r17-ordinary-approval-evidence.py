"""Attach scoped current approval evidence to original cases; preserve formal states."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(p):
    return dict(path=str(Path(p).resolve()), sha256=sha(p))

status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assembly_path = ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
status, assembly = read(status_path), read(assembly_path)
assert len(assembly['cases']) == 24 and assembly['formalAdmission'] is False
old_states = {c['id']: {k:c[k] for k in ['remaining','mappingStatus','formalStatus','formalAdmission']} for c in assembly['cases']}
records = {}
for key in ['OrdinaryApprovalIsolation','OrdinaryApprovalTiming','OrdinaryApprovalCapacity']:
    value = status['current' + key]
    record = value['record']
    assert ref(record['path']) == record
    data = read(record['path'])
    assert data['formalAdmission'] is False and data['qualification'] == 'NOT_RUN'
    records[key[0].lower()+key[1:]] = dict(**record, status=data['status'], qualification='NOT_RUN', formalAdmission=False)
timing = read(records['ordinaryApprovalTiming']['path'])
verification = read(timing['verification']['path'])
assert ref(timing['verification']['path']) == timing['verification']
matrix = read(verification['matrix']['path'])
assert ref(verification['matrix']['path']) == verification['matrix']
completed = [{k:c[k] for k in ['preset','repetition','captureMode']} for c in matrix['cells']]
assert completed == [dict(preset='3d',repetition=1,captureMode=m) for m in ['common','full']]
required = [dict(preset=p,repetition=r,captureMode=m) for r in range(1,4) for p in ['2d','3d','mixed'] for m in (['full','common'] if r==2 else ['common','full'])]
remaining = [c for c in required if c not in completed]
assert len(remaining) == 16
out = Path(tempfile.mkdtemp(prefix='case-reconciliation-', dir=ROOT/'artifacts/engine-functional/r17-ordinary-approval-capacity'))
shutil.copyfile(status_path, out/'status-before.json')
shutil.copyfile(assembly_path, out/'assembly-before.json')
links = {
    'P88-01-C1':['ordinaryApprovalIsolation','ordinaryApprovalCapacity'],
    'P88-01-C2':['ordinaryApprovalIsolation'],
    'P88-01-C3':['ordinaryApprovalIsolation','ordinaryApprovalCapacity'],
    'P89-01-C2':['ordinaryApprovalIsolation','ordinaryApprovalCapacity'],
    'P89-02-C2':['ordinaryApprovalTiming','ordinaryApprovalCapacity'],
    'P89-02-C3':list(records),
}
assembly['references'].update(records)
for case in assembly['cases']:
    for key in links.get(case['id'],[]):
        if key not in case['evidence']:
            case['evidence'].append(key)
    assert {k:case[k] for k in old_states[case['id']]} == old_states[case['id']]
decision = dict(status='STATIC_SCOPED_RECONCILIATION_NOT_ACCEPTANCE', references=records,
    scopedCaseLinks=links, currentTimingCells=completed, missingCurrentTimingCells=remaining,
    historicalExecutionStatePreserved=True,
    findings=[
        'Current approval repair has real Worker, lifetime, revision, status compatibility, source recovery, authority, complete GUI review and affected capacity evidence. No additional product repair is justified by these passing cases alone.',
        'Current measured pair covers only 3d repetition1 common/full. The original three-preset three-repetition two-mode workload has16 other cells without this repaired approval build; historical18-cell results remain historical, including failures.',
        'The16cell list identifies missing current coverage, not permission to combine unlike evidence or claim full performance. Freeze the remaining schedule and verify source/build/tool/machine/pair equivalence before collection and assembly. Preserve original8warm/100measured per slot and every failure; do not repeat the completed pair.',
        'Main-thread/input responsiveness, memory calibration and other original-case gaps remain separate. This reconciliation does not revalidate every historical R17 reference or close an original case.'
    ], verifier=ref(__file__), qualification='NOT_RUN', formalAdmission=False)
assembly['currentOrdinaryApprovalEvidence'] = decision
assembly_path.write_text(json.dumps(assembly,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
record_path = out/'record.json'
record = dict(**decision, assemblyBefore=ref(out/'assembly-before.json'), assemblyAfter=ref(assembly_path),
    unchangedCaseStates=old_states)
record_path.write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
status['currentOriginalCaseAssembly'] = dict(path=str(assembly_path.relative_to(ROOT)).replace('\\','/'),
    sha256=sha(assembly_path), mappingStatus='STATIC_MAPPING_NOT_RUN')
status['currentOrdinaryApprovalCaseReconciliation'] = dict(status=decision['status'], record=ref(record_path),
    currentTimingCells=2, missingCurrentTimingCells=16, originalCasesPromoted=0, qualification='NOT_RUN', formalAdmission=False)
status['next'] = ('Affected ordinary approval functional/capacity coverage is verified and linked to original cases without promotion. '
    'Next freeze and execute only the16missing current source authoring common/full timing cells, after validating original schedule, '
    'source/build/tool/machine equivalence and applicable pilots; preserve the already verified3d repetition1 pair without rerunning. '
    'Do not infer physical input, memory or whole-round qualification from this matrix. GPU capture and second physical audio remain '
    'owner-deferred; formal33/48 and R16/R17/R18 dependencies unchanged.')
status_path.write_text(json.dumps(status,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(record_path), linkedCases=len(links), promotedCases=0, missingCurrentTimingCells=remaining)))
