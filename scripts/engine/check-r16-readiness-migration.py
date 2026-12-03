"""Audit the explicit readiness migration against its preserved failing baseline."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('readiness', Path(__file__).with_name('reconcile-r16-acceptance-readiness.py'))
readiness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readiness)

baseline_path, result_path = map(Path, sys.argv[1:3])
baseline = json.loads(baseline_path.read_text(encoding='utf8'))
assert baseline['status'] == 'EXPECTED_SCHEMA_FAILURE'
assert 'AssertionError: /hostFontCoverageReuse/integration' in baseline['stderr']
config_path = root / 'docs/testing/R16-REMAINING-ACCEPTANCE.json'
config = json.loads(config_path.read_text(encoding='utf8'))
original = json.loads((baseline_path.parent / config_path.name).read_text(encoding='utf8'))
status_path = root / config['statusSource']
status = json.loads(status_path.read_text(encoding='utf8'))
result = json.loads(result_path.read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


for path, expected in baseline['hashes'].items():
    assert sha(baseline_path.parent / Path(path).name) == expected
assert config['identity'] == original['identity']
assert result['status'] == 'READINESS_ONLY_NOT_ACCEPTANCE'
assert result['qualification'] == 'NOT_RUN'
assert result['formalProgress'] == 32 and result['roundAccepted'] == 2
assert result['caseCount'] == len(config['cases']) == 16
assert [c['id'] for c in original['cases']] == [c['id'] for c in config['cases']]

resolved = []
for before, after, row in zip(original['cases'], config['cases'], result['cases'], strict=True):
    assert before['id'] == after['id'] == row['id']
    assert before['gaps'] == after['gaps'] == row['remaining']
    assert row['status'] == 'NOT_RUN'
    expected_receipts, expected_diagnostics = [], []
    for pointer in before['evidencePointers']:
        value = readiness.resolve_pointer(status, pointer)
        if isinstance(value, str) and value.endswith('result.json'):
            expected_receipts.append(pointer)
        elif pointer == '/hostFontCoverageReuse/integration':
            assert value['cases'] == 25
            assert len(value) == 7
            expected_receipts.extend(pointer + '/' + key for key in value if key != 'cases')
        elif pointer == '/sceneReadOwnership/integration':
            assert len(value) == 3
            expected_receipts.extend(pointer + '/' + str(i) for i in range(3))
        elif pointer == '/hostFontCoverageReuse/longFirstRepetition':
            expected_receipts.append(pointer + '/receipt')
            expected_diagnostics.append(dict(pointer=pointer, kind='inline'))
        else:
            expected_diagnostics.append(dict(pointer=pointer, kind='json-file' if isinstance(value, str) else 'inline'))
    assert after['evidencePointers'] == expected_receipts
    assert after.get('diagnosticPointers', []) == expected_diagnostics
    assert [r['pointer'] for r in row['supporting']] == expected_receipts
    assert [dict(pointer=d['pointer'], kind=d['kind']) for d in row['diagnostics']] == expected_diagnostics
    resolved.extend(readiness.resolve_pointer(status, p) for p in expected_receipts)

assert set(resolved) == {r['path'] for r in result['evidence']}
for entry in result['evidence']:
    path = root / entry['path']
    actual = json.loads(path.read_text(encoding='utf8'))
    assert sha(path) == entry['sha256']
    assert actual.get('status') == entry['recordedStatus']
    assert [{'id': c.get('id'), 'status': c.get('status')} for c in actual.get('cases', [])] == entry['recordedCases']
    assert actual.get('skips') == entry['declaredSkips']
    assert actual.get('changedInputs') == entry['recordedChangedInputs']

for path, expected in result['hashes'].items():
    assert sha(root / path) == expected, path
glyph_long = status['glyphMetricReuse']['longCycle']['receipt']
assert next(r for r in result['evidence'] if r['path'] == glyph_long)['recordedStatus'] == 'FAIL'
assert status['glyphMetricReuse']['longCycle']['maxGrowthMiB'] == 132.21875

base = root / 'artifacts/engine-functional/r16-readiness-schema'
out = Path(tempfile.mkdtemp(prefix='audit-', dir=base))
report = dict(status='MIGRATION_INTEGRITY_ONLY', qualification='NOT_RUN',
              cases=16, receiptPointers=len(resolved), uniqueReceipts=len(set(resolved)),
              diagnostics=sum(len(c.get('diagnosticPointers', [])) for c in config['cases']),
              originalGapsPreserved=True, originalReceiptsExpandedWithoutLoss=True,
              recordedFailuresAndSkipsPreserved=True, glyphLongStillFails=True,
              baseline=str(baseline_path), readiness=str(result_path),
              hashes={str(p): sha(p) for p in [Path(__file__), baseline_path, result_path, config_path, status_path]})
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(dict(result=str(out / 'result.json'), **{k: report[k] for k in ['cases', 'receiptPointers', 'uniqueReceipts', 'diagnostics']})))
