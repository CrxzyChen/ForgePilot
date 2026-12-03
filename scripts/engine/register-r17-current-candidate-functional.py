"""Register executed affected scopes; leave whole-round and formal counters unchanged."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return dict(path=str(Path(path).resolve()), sha256=sha(path))


record_path, rollback_path = map(Path, sys.argv[1:3])
record, rollback = read(record_path), read(rollback_path)
assert record['status'] == 'PASS_AFFECTED_HOST_AND_REVISION_FUNCTIONAL_SCOPE'
assert rollback['status'] == 'VERIFIED_ONE_METHOD_SOURCE_APPLICABILITY'
assert record['summary']['gateCases'] == 9 and len(record['corruptionControls']) == 12
assert record['originalCasesCompleted'] == rollback['originalCasesCompleted'] == []
for value in [record, rollback]:
    assert value['qualification'] == 'NOT_RUN' and value['formalAdmission'] is False
    for path, digest in value['bindings'].items():
        assert sha(path) == digest, path
protected = read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for path, digest in protected.items():
    assert sha(ROOT/path) == digest, path
entry = {**ref(record_path), 'status': record['status'], 'summary': record['summary'],
         'rollbackSourceApplicability': ref(rollback_path), 'remaining': record['remaining'],
         'qualification': 'NOT_RUN', 'formalAdmission': False}
next_action = ('Current candidate has passed the original three-preset four-host parity and six revision/failure-recovery journeys:9cases,288hostTicks,24freshRevisionSessions,12rejected corruption controls. '
               'The sole changesets/index.ts delta is the rollback-conflict audit branch, already covered by three current-source affected MCP cells; preserve existing approval long runs. '
               'Next review exact deltas affecting remaining authoring/recovery and diagnostic/replay/build assertions, starting runtime-report-view.ts and engine-mcp-server.ts. '
               'Combine unchanged scopes with their actual existing controls, rerun only uncovered changed behavior, then assemble P89-02-C1. '
               'No whole-round promotion, unchanged duration/approval matrices, or deferred GPU/audio restart.')
matrix_path = ROOT/'docs/testing/R17-CURRENT-DELIVERY-MATRIX.json'
matrix = read(matrix_path)
delta = []
for row in matrix['sourceComparison']:
    current = sha(row['path'])
    if current != row['recordedSha256']:
        delta.append(dict(path=row['path'], recordedSha256=row['recordedSha256'], currentSha256=current,
                          originalEvidenceGroups=row['evidence'], wholeSourceApplicability='REQUIRES_EXPLICIT_SCOPE_RECONCILIATION'))
out = record_path.parent
delta_path = out/'remaining-source-epochs.json'
with delta_path.open('x', encoding='utf8') as stream:
    json.dump(dict(identity='r17-current-functional-source-epochs/1', matrix=ref(matrix_path), epochsCompared=len(matrix['sourceComparison']),
                   changed=delta, completedAffectedEvidence=entry, qualification='NOT_RUN', formalAdmission=False), stream, ensure_ascii=False, indent=2)
entry['sourceEpochReview'] = ref(delta_path)
paths = [ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT/'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']
for path in paths:
    original = path.read_bytes(); data = read(path)
    formal_before = data.get('formalProgress')
    statuses_before = [(case['id'], case['formalStatus'], case['independentConstructionStatus']) for case in data.get('cases', [])]
    data['currentCandidateFunctional'] = entry
    if 'deliveryFocus' in data:
        assert data['deliveryFocus']['r17ExecutedOriginalCriteria'] == 22 and data['deliveryFocus']['r18ExecutedOriginalCriteria'] == 17
        assert data['deliveryFocus']['formalProgress']['accepted'] == 33
        data['deliveryFocus']['currentR17CandidateFunctional'] = entry
        data['deliveryFocus']['nextAction'] = data['deliveryClosure']['nextExecutable'] = next_action
        item = next(item for item in data['queue'] if item['id'] == 'original-case-closure')
        item['firstAction'] = next_action; item['currentCandidateFunctional'] = entry
    else:
        assert data['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] == 22
        data['next'][0] = next_action
        case = next(case for case in data['cases'] if case['id'] == 'P89-02-C1')
        case['currentCandidateSupplement'] = entry
    assert data.get('formalProgress') == formal_before
    assert statuses_before == [(case['id'], case['formalStatus'], case['independentConstructionStatus']) for case in data.get('cases', [])]
    (out/('before-'+path.name)).write_bytes(original)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
for path, digest in protected.items():
    assert sha(ROOT/path) == digest, path
result = dict(status='REGISTERED_CURRENT_AFFECTED_FUNCTIONAL_SCOPE', record=ref(record_path), rollbackApplicability=ref(rollback_path),
              sourceEpochDelta=ref(delta_path), changedSourceEpochs=len(delta), modified={str(path): sha(path) for path in paths}, protected=protected,
              formalProgress='33/48', r17ScopedCriteria=22, r18ScopedCriteria=17, originalCasesPromoted=[], qualification='NOT_RUN', formalAdmission=False)
with (out/'registration.json').open('x', encoding='utf8') as stream:
    json.dump(result, stream, ensure_ascii=False, indent=2)
print(json.dumps(dict(registration=ref(out/'registration.json'), changedSourceEpochs=len(delta), formalProgress='33/48')))
