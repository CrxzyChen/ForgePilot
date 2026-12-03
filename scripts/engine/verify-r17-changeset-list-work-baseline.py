"""Recompute the retained pre-optimization work baseline, not performance qualification."""
import base64
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


path = Path(sys.argv[1]).resolve()
report = read(path)
assert report['status'] == 'SCOPED_LIST_WORK_BASELINE_COLLECTED' and report['error'] is None
assert report['zeroDecodeTarget'] == 'FAIL' and report['targetFailures'] == 27
assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
before = read(path.parent / 'before.json')
assert before['sources'] == report['sources']
for source in report['sources']:
    assert ref(source['path']) == source
    copy = path.parent / 'sources' / Path(source['path']).relative_to(ROOT)
    assert ref(copy)['sha256'] == source['sha256']
for item in report['inputs']:
    assert ref(item['path']) == item
profile = read(ROOT / 'docs/testing/R17-CHANGESET-LIST-WORK-v1.json')
assert [(c['preset'], c['recordCount']) for c in report['cases']] == [(p, n) for p in profile['presets'] for n in profile['recordCounts']]
comparisons = []
for case in report['cases']:
    n = case['recordCount']
    folder = path.parent / (case['preset'] + '-' + str(n)) / '.aigame/local/changes'
    stored = [read(p) for p in folder.glob('*.json')]
    assert len(stored) == n
    # Test copies must retain bytes from an input record; external edits were
    # reversed and did not mutate the original immutable GUI evidence.
    original_hashes = {item['sha256'] for item in report['inputs'] if '/changes/' in Path(item['path']).as_posix()}
    assert all(ref(p)['sha256'] in original_hashes for p in folder.glob('*.json'))
    expected = [{k: v for k, v in s.items() if k not in ['approvedFiles', 'originalFiles']} for s in stored]
    expected.sort(key=lambda s: s['createdAt'], reverse=True)
    bodies = [file['content'] for s in stored for key in ['approvedFiles', 'originalFiles'] for file in (s[key] or [])]
    assert case['expectedPresentBinaryBodies'] == len(bodies)
    work = {'directoryEnumerations': 1, 'storedFileReads': n, 'base64Decodes': len(bodies), 'decodedBytes': sum(len(base64.b64decode(b, validate=True)) for b in bodies), 'structuredClones': n, 'completePublicReturnBytes': len(json.dumps(expected, ensure_ascii=False, separators=(',', ':')).encode('utf8'))}
    assert [c['kind'] for c in case['calls']] == ['first', 'unchanged', 'external-edit']
    assert all(c['work'] == work and c['zeroUnusedBinaryDecodeTarget'] == 'FAIL' for c in case['calls'])
    assert case['semantics'] == 'PASS' and case['ordinaryEvidenceUntouched']
    assert case['sameLengthSameMtimeEdit']['mtimeMs'] == 1700000000000
    comparisons.append({'preset': case['preset'], 'recordCount': n, 'recomputedWorkPerCall': work})
out = Path(tempfile.mkdtemp(prefix='changeset-list-work-baseline-verified-', dir=path.parent.parent))
result = {'status': 'SCOPED_ZERO_DECODE_FAILURE_BASELINE_VERIFIED', 'baseline': ref(path), 'verifier': ref(__file__), 'comparisons': comparisons, 'cases': 9, 'calls': 27, 'zeroDecodeTarget': 'FAIL', 'qualification': 'NOT_RUN', 'formalAdmission': False, 'limitations': 'Independent input-integrity and arithmetic check of instrumented unit work counts. Controlled receipt registry does not establish locking/recovery or GUI integration. Current full-history decoding is measured; removing it is not yet implemented and its share of latency is not established.'}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'result.json'), 'cases': 9, 'calls': 27, 'zeroDecodeTarget': 'FAIL'}))
