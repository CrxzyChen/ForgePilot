"""Register a verified full pair without granting original-case qualification."""
import copy
import hashlib
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-capture-cost-pair'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def checked(item):
    assert ref(item['path']) == item, item['path']
    return read(item['path'])


def write(path, value):
    Path(path).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))


attempt_path = Path(sys.argv[1]).resolve()
attempt = read(attempt_path)
assert attempt['status'] == 'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED'
assert attempt['exitCode'] == 0 and attempt['inputsUnchanged'] and not attempt.get('reportError')
verified = checked(attempt['verification'])
assert verified['identity'] == 'r17-workbench-capture-cost-pair-verification/2'
assert verified['status'] == 'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED'
assert verified['qualification'] == 'NOT_RUN' and verified['formalAdmission'] is False
coverage = verified['coverage']
assert coverage['cells'] == 18 and coverage['requiredSkips'] == 0
assert coverage['forward'] == coverage['verifiedUndos'] == 15552
assert coverage['actions'] == 108864 and coverage['measuredGroups'] == 1008
assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == 9
assert coverage['pilotGroups'] == 0
matrix = checked(verified['matrix'])
assert matrix['identity'] == 'r17-workbench-capture-cost-pair/2'
assert matrix['mode'] == 'FULL_PER_SLOT_PAIR'
assert matrix['status'] == 'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW'
assert not matrix['changedInputs'] and len(matrix['cells']) == 18
for path, expected in matrix['bindings'].items():
    assert sha(path) == expected, path
for item in [verified[k] for k in ['profile', 'contract', 'verifier']] + verified['sourceOracles']:
    assert ref(item['path']) == item
profile = checked(verified['profile'])
assert profile['identity'] == 'r17-workbench-capture-cost-pair/2'
assert profile['warmCycles'] == 8 and profile['measuredCycles'] == 100
assert profile['referenceTargetMs'] == 1000
revision = checked(matrix['prerequisite']['productRevision'])
assert matrix['prerequisite']['productRevision'] == profile['productRevision']
assert revision['status'] == 'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED'
before = read(attempt_path.parent / 'before.json')
assert before['matrix'] == verified['matrix']
assert before['sources'][0] == verified['verifier']
assert before['sources'][1:3] == verified['sourceOracles']
for item in before['sources']:
    assert ref(item['path']) == item
    assert sha(attempt_path.parent / Path(item['path']).name) == item['sha256']
assert ref(before['python']['path']) == before['python']

pairs = verified['sourcePairs']
assert [(p['repetition'], p['preset']) for p in pairs] == [(r, p) for r in [1, 2, 3] for p in ['2d', '3d', 'mixed']]
assert all(p['forward'] == p['undos'] == 864 and p['result'] == 'EXACT_SOURCE_AND_OPERATION_EQUIVALENCE' for p in pairs)
distributions = verified['distributions']
assert len(distributions) == 2016
measured = [d for d in distributions if d['phase'] == 'measured']
warm = [d for d in distributions if d['phase'] == 'warm']
assert len(measured) == len(warm) == 1008
assert all(all(m['n'] == 100 for m in d['metrics'].values()) for d in measured)
assert all(all(m['n'] == 8 for m in d['metrics'].values()) for d in warm)
assert len(verified['pairedDescriptiveMetrics']) == 3168
findings = [{k: d[k] for k in ['preset', 'repetition', 'captureMode', 'slot', 'kind']} | {'endpoint': endpoint, **metric}
            for d in measured for endpoint, metric in d['metrics'].items() if metric['p95'] > 1000]
assert findings == verified['aboveReferenceP95']
assert len(verified['cells']) == 18
for cell in verified['cells']:
    result = checked(cell['result'])
    assert result['captureMode'] == cell['captureMode'] and result['preset'] == cell['preset']
    assert len(result['transactions']) == len(result['undos']) == 864 and len(result['actions']) == 6048
    assert result['status'] == 'PASS' and result['applicationExit'] == {'code': 0, 'signal': None}
    assert not result['forcedCleanup'] and result['projectClose']['ok'] and not result.get('cleanupError')
    if cell['captureMode'] == 'common':
        assert cell['journal'] is None and cell['capturedMainReplyBytes'] == cell['compressedBytes'] == 0

status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assembly_path = ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
workflow_path = ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
status, assembly = read(status_path), read(assembly_path)
assert status['currentOriginalCaseAssembly']['sha256'] == sha(assembly_path)
assert 'currentWorkbenchCapturePairCost' not in status
parent_ref = status['currentWorkbenchCapturePairPilot']['audit']
parent = checked(parent_ref)
assert parent['verification'] == matrix['prerequisite']['pilot']
assert len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
for path, expected in parent['protected'].items():
    assert sha(path) == expected, path
out = Path(tempfile.mkdtemp(prefix='pair-audit-', dir=BASE))
for doc in [status_path, assembly_path, workflow_path]:
    (out / ('before-' + doc.name)).write_bytes(doc.read_bytes())
limitations = [
    'Eighteen fresh sequential private sessions, counterbalanced by repetition. Every mode/preset/repetition/slot/kind retains8warm and100measured samples; cycle/path strata remain34/33/33, not100each.',
    'All15552forward operations and15552actual undos were independently checked. Nine paired source/operation/restoration chains agree exactly; this is not solver or external-I/O rollback proof.',
    'Common keeps the same renderer receipt, geometry, animation callbacks and evidence checks. It is not an unobserved default app. Full additionally captures complete main IPC replies; durable common records are not labelled as delivered review bytes.',
    'Retain every raw slow point and every above1000msP95 distribution. Paired differences and ratios are descriptive; no causal subtraction, statistical equivalence margin, pure CPU cost or universal overhead bound.',
    'Scripted activation and animation callbacks are not physical input or compositor presentation. Full common-observer calibration, GUI build/internal phases, complete frame/memory qualification and formal dependencies remain.',
    'The earlier full-only9-session collection and its96above-reference findings remain historical before the list repair. This registration does not relabel those findings, reuse them as a paired arm, or admit any original R17 case.',
]
audit = {'status': 'SCOPED_FULL_CAPTURE_PAIR_COLLECTED', 'parent': parent_ref,
         'verificationAttempt': ref(attempt_path), 'verification': attempt['verification'],
         'productRevision': matrix['prerequisite']['productRevision'], 'coverage': coverage,
         'sourcePairs': pairs, 'aboveReferenceP95': findings, 'protected': parent['protected'],
         'recorder': ref(__file__), 'limitations': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations,
         'qualification': 'NOT_RUN', 'formalAdmission': False}
original_cases = copy.deepcopy(assembly['cases'])
status['currentWorkbenchCapturePairCost'] = entry
assembly['references']['workbenchCapturePairCost'] = entry
note = (f'{datetime.now().astimezone().date()} 修复后完整捕获成本配对已独立核验：18会话、15552次变更与撤销、108864个动作；'
        f'1008个测量组各100点，九对源与操作/撤销链一致，必测跳过0。超过1000ms参考的P95端点分布{len(findings)}项全部保留。'
        'common仍含共同观察器，差值仅作描述；GUI构建/内部阶段、全面扰动、整帧/内存及正式依赖未关闭，正式33/48不变。')
assembly['remainingWork']['observer-qualification'] += ' ' + note
write(assembly_path, assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(assembly_path)
status['next'] = '核查完整配对中的逐组慢样本；继续修复后版本GUI构建试测及其完整回执/归档核验，再推进内部阶段、全面观察成本和整帧/内存资格。不得把common当无观察默认入口或将描述性差值扣除后宣称性能通过。'
write(status_path, status)
heading, newline, rest = workflow_path.read_text(encoding='utf8').partition('\n')
workflow_path.write_bytes((heading + newline + '\n' + note + ' 见[完整配对审计](../' +
                           (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest).encode('utf8'))
assert read(assembly_path)['cases'] == original_cases
for path, expected in parent['protected'].items():
    assert sha(path) == expected, path
write(out / 'registration.json', {'status': 'REGISTERED_ORIGINAL_CASES_UNCHANGED', 'audit': ref(out / 'audit.json'),
                                 'documents': [ref(p) for p in [status_path, assembly_path, workflow_path]], 'formalAdmission': False})
print(json.dumps({'audit': ref(out / 'audit.json'), 'coverage': coverage, 'aboveReferenceP95': len(findings)}))
