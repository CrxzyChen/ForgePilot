"""Reuse current source-bound GUI evidence; do not rerun an unchanged workload."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    path = Path(path).resolve()
    return {'path': str(path), 'sha256': digest(path)}


def bound(reference):
    assert digest(reference['path']) == reference['sha256'], reference['path']
    return read(reference['path'])


contract_path = Path('docs/design/R17-ORDINARY-APPROVAL-ISOLATION-v1.json')
contract = read(contract_path)
registration_path = Path(contract['baselineSource'])
registration = read(registration_path)
assert registration['status'] == 'SCOPED_REVIEW_TAIL_PHASES_REGISTERED'
verification = bound(registration['verification'])
analysis = bound(registration['analysis'])
matrix = bound(verification['matrix'])
assert verification['coverage']['forward'] == 864
assert verification['coverage']['verifiedUndos'] == 864
assert verification['coverage']['exactActionJoins'] == 2592
assert matrix['changedInputs'] == [] and len(matrix['cells']) == 1
cell = matrix['cells'][0]
assert digest(cell['result']) == cell['sha256']
execution = read(cell['result'])
assert execution['status'] == 'PASS' and execution['captureMode'] == 'common'
assert execution['applicationExit']['code'] == 0 and execution['forcedCleanup'] is False
assert digest(analysis['journal']['path']) == analysis['journal']['sha256']
rows = [json.loads(line) for line in Path(analysis['journal']['path']).read_text().splitlines() if line]
ends = {row['id']: row for row in rows if row['kind'] == 'end'}
samples = [sample for sample in analysis['samples'] if sample['method'] == 'approve']
assert len(samples) == 864
observations = []
for sample in samples:
    actual = ends[sample['reviewCallId']]
    assert actual['method'] == 'approve' and actual['ok'] is True and actual['threw'] is False
    observation = actual['observation']
    assert observation['complete'] is True and observation['droppedRecords'] == 0
    roots = [r for r in observation['records'] if r['method'] == 'approveAsync']
    previews = [r for r in observation['records'] if r['method'] == 'createPreviewRegistry']
    assert len(roots) == 1 and len(previews) == 1
    assert previews[0]['parentId'] == roots[0]['id']
    assert previews[0]['status'] == 'SUCCEEDED'
    observations.append({k: sample[k] for k in ['phase', 'ordinal', 'slot', 'reviewCallId', 'handlerMs']})
assert len({sample['reviewCallId'] for sample in samples}) == 864
for phase, count in [('warm', 8), ('measured', 100)]:
    for slot in range(8):
        assert sum(s['phase'] == phase and s['slot'] == slot for s in samples) == count
inputs = {str(Path(path).resolve()).lower(): value for path, value in matrix['bindings'].items()}
relevant = ['studio/workspace/changesets/index.ts', 'studio/workspace/studio-command-registry.ts',
            'studio/electron/main.ts', 'studio/electron/workbench-change-review.ts',
            'studio/electron/workbench-review-flow.ts', 'scripts/engine/r17-review-phase-observer.mjs',
            'scripts/engine/r17-review-tail-main.mjs']
for path in relevant:
    assert inputs[str(Path(path).resolve()).lower()] == digest(path), path
base = Path('artifacts/engine-functional/r17-ordinary-approval-isolation')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='baseline-', dir=base))
snapshots = []
for index, path in enumerate(relevant):
    copy = out / ('source-' + str(index) + Path(path).suffix)
    copy.write_bytes(Path(path).read_bytes())
    snapshots.append({'source': ref(path), 'snapshot': ref(copy)})
record = {'status': 'SCOPED_ORDINARY_APPROVAL_MAIN_PROCESS_BASELINE_CONFIRMED',
          'contract': ref(contract_path), 'sourceExecution': ref(registration_path),
          'verification': registration['verification'], 'analysis': registration['analysis'],
          'rawJournal': analysis['journal'], 'mainPid': execution['mainPid'],
          'presets': [execution['preset']],
          'evidenceMode': 'CURRENT_SOURCE_BOUND_PRIOR_EXECUTION_REUSED_NOT_NEW_WORKLOAD',
          'parentPreviewRegistryCreations': len(observations),
          'targetParentPreviewRegistryCreations': 0, 'workloadDimension': 'FAIL',
          'warmApprovals': sum(s['phase'] == 'warm' for s in samples),
          'measuredApprovals': sum(s['phase'] == 'measured' for s in samples),
          'observations': observations, 'sourceSnapshots': snapshots,
          'actor': ref(__file__), 'originalCaseReference': 'P89-01-C3',
          'qualification': 'NOT_RUN', 'formalAdmission': False,
          'limits': ['Dynamic main-process materialization baseline only; not an independent latency failure.',
                     'Original full-capture latency violations and all formal dependencies remain unresolved.']}
result = out / 'record.json'
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({'record': str(result), 'status': record['status'],
                  'workloadDimension': 'FAIL', 'parentPreviewRegistryCreations': len(observations)}))
