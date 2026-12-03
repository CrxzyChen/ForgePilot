"""Describe a completed cell while its parent matrix continues; not full acceptance."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(p):
    return {'path': str(Path(p).resolve()), 'sha256': sha(p)}


path = Path(sys.argv[1]).resolve()
matrix_path = path.parent.parent / 'result.json'
matrix_bytes = matrix_path.read_bytes()
matrix = json.loads(matrix_bytes)
cell = next(c for c in matrix['cells'] if Path(c['result']).resolve() == path)
assert sha(path) == cell['sha256']
r = read(path)
assert r['status'] == cell['status'] == 'PASS'
assert r['applicationExit'] == {'code': 0, 'signal': None}
assert not r['forcedCleanup'] and not r.get('cleanupError') and r['projectClose']['ok']
assert len(r['transactions']) == len(r['undos']) == 864 and len(r['actions']) == 6048
profile_path = ROOT / 'docs/testing/R17-WORKBENCH-AUTHORING-COST-v2.json'
assert ref(profile_path) == matrix['profile']
profile = read(profile_path)
local = path.parent / 'project/.aigame/local'
assert len(list((local / 'changes').glob('*.json'))) == 864
assert len(list((local / 'transaction-receipts').glob('*.json'))) == 864
history = read(local / 'workspace-history.json')
assert history['cursor'] == 0 and len(history['entries']) == 8
project = path.parent / 'project'
actual = {p.relative_to(project).as_posix(): sha(p) for p in project.rglob('*') if p.is_file() and '.aigame' not in p.relative_to(project).parts}
assert actual == r['initial'] == r['undos'][-1]['restored']
metrics, slow = [], []
for slot in range(8):
    for kind in profile['grouping']['kinds']:
        for phase, n in [('warm', 8), ('measured', 100)]:
            actions = [a for a in r['actions'] if a['phase'] == phase and a['slot'] == slot and a['spec']['kind'] == kind]
            assert len(actions) == n and sorted(a['ordinal'] for a in actions) == list(range(n))
        for endpoint in ['settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs'] + (['actualReplyMs'] if kind == 'undo' else []):
            samples = [((a['timing']['receipt']['receivedMs'] if endpoint == 'actualReplyMs' else a['timing'][endpoint]) - a['timing']['startedMs'], a) for a in actions]
            values = sorted(v for v, _ in samples)
            n = len(values)
            metrics.append({'slot': slot, 'kind': kind, 'endpoint': endpoint, 'n': n, 'p50': values[(n + 1) // 2 - 1], 'p95': values[(95 * n + 99) // 100 - 1], 'max': values[-1], 'aboveReference': sum(v > profile['referenceTargetMs'] for v in values)})
            slow.extend({'slot': slot, 'kind': kind, 'ordinal': a['ordinal'], 'endpoint': endpoint, 'durationMs': v} for v, a in samples if v > profile['referenceTargetMs'])
assert len(metrics) == 176
out = Path(tempfile.mkdtemp(prefix='completed-cell-diagnostic-', dir=path.parent.parent.parent))
(out / 'matrix-observed.json').write_bytes(matrix_bytes)
report = {'status': 'COMPLETED_SINGLE_CELL_DESCRIPTIVE_DIAGNOSTIC', 'cell': ref(path), 'observedMatrixSnapshot': ref(out / 'matrix-observed.json'), 'profile': ref(profile_path), 'diagnostic': ref(__file__), 'preset': r['preset'], 'repetition': r['repetition'], 'elapsedMs': r['elapsedMs'], 'measuredGroups': 56, 'endpointDistributions': metrics, 'aboveReferenceP95': [v for v in metrics if v['p95'] > profile['referenceTargetMs']], 'slowEndpointObservations': slow, 'endpointObservationsAboveReference': len(slow), 'uniqueActionsAboveReference': len({(v['slot'], v['kind'], v['ordinal']) for v in slow}), 'ordinaryLifecycleAndSourceRestoration': True, 'retainedProposals': 864, 'retainedTransactionReceipts': 864, 'finalRedoEntries': 8, 'fullIPCAndSemanticVerification': 'PENDING_COMPLETE_MATRIX_VERIFICATION', 'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'diagnostic': ref(out / 'result.json'), 'elapsedMs': r['elapsedMs'], 'aboveReferenceP95': len(report['aboveReferenceP95']), 'endpointObservationsAboveReference': len(slow), 'uniqueActionsAboveReference': report['uniqueActionsAboveReference'], 'worstP95': sorted(metrics, key=lambda v: v['p95'], reverse=True)[:4]}))
