"""Admit the single list-work repair before a new, separately frozen GUI pair."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost'
cache = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    path = Path(path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def checked(reference):
    assert ref(reference['path']) == reference, reference['path']
    return read(reference['path'])


attempt_path, prepared_path, integration_path = [Path(v).resolve() for v in sys.argv[1:4]]
attempt = read(attempt_path)
assert attempt['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert attempt['exitCode'] == 0 and attempt['inputsUnchanged']
verified = checked(attempt['verification'])
assert verified['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
assert verified['coverage']['cells'] == 9 and verified['coverage']['requiredSkips'] == 0
assert verified['coverage']['forward'] == verified['coverage']['verifiedUndos'] == 7776
assert verified['coverage']['actions'] == 54432 and verified['sourceOracleTransitions'] == 7776
matrix = checked(verified['matrix'])
assert matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW' and not matrix['changedInputs']
for key in ['profile', 'contract', 'verifier', 'sourceOracle']:
    assert ref(verified[key]['path']) == verified[key]

integration = read(integration_path)
folder = integration_path.parent
production = read(folder / 'result.json')
assert production['status'] == 'SCOPED_INTEGRATED_LIST_OPTIMIZATION_VERIFIED'
assert production['error'] is None and len(production['results']) == 4
assert all(row['exitCode'] == 0 for row in production['results'])
source = ROOT / 'studio/workspace/changesets/index.ts'
assert Path(production['source']['path']).resolve() == source
assert ref(source) == production['source'] == integration['sourceAfter']
assert sha(folder / 'before.ts') == integration['sourceBefore']['sha256']
assert sha(folder / 'after.ts') == integration['sourceAfter']['sha256']
work = checked(production['results'][1]['evidence'])
assert not work['error'] and work['targetFailures'] == 0 and work['zeroDecodeTarget'] == 'PASS'
assert len(work['cases']) == 9 and sum(len(case['calls']) for case in work['cases']) == 27
for case in work['cases']:
    assert case['semantics'] == 'PASS'
    assert all(call['work']['base64Decodes'] == call['work']['decodedBytes'] == 0 for call in case['calls'])
crash = checked(production['results'][3]['evidence'])
assert crash['passed'] and len(crash['checks']) == 8
for action in ['apply', 'rollback']:
    for boundary in ['first-file', 'applied-journal', 'receipt', 'after-commit']:
        assert sum(c['action'] == action and c['boundary'] == boundary and c['passed'] and c['childExit'] == 77 for c in crash['checks']) == 1
for row in production['results']:
    for key in ['stdout', 'stderr']:
        assert ref(row[key]['path']) == row[key]

differences = []
for path, old in matrix['bindings'].items():
    current = sha(path)
    if current != old:
        assert Path(path).resolve() == source, path
        assert old == integration['sourceBefore']['sha256']
        assert current == integration['sourceAfter']['sha256']
        differences.append({'path': str(source), 'beforeSha256': old, 'afterSha256': current,
                            'beforeSnapshot': ref(folder / 'before.ts'), 'afterSnapshot': ref(folder / 'after.ts')})
assert len(differences) == 1

prepared = read(prepared_path)
assert prepared['status'] == 'PREPARED_NOT_MEASURED'
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
assert read(prepared_path.parent / 'build-result.json')['exitCode'] == 0
for group in ['sources', 'copied', 'hashes']:
    for path, expected in prepared[group].items():
        assert sha(path) == expected, path
assert prepared['sources']['studio/workspace/changesets/index.ts'] == sha(source)
parity = {}
for name in ['sdk', 'schemas', 'templates']:
    def manifest(root):
        return {p.relative_to(root).as_posix(): sha(p) for p in root.rglob('*') if p.is_file()}
    current = manifest(ROOT / name)
    assert current == manifest(Path(prepared['applicationRoot']) / name)
    parity[name] = len(current)

out = Path(tempfile.mkdtemp(prefix='current-authoring-revision-', dir=BASE))
(out / Path(__file__).name).write_bytes(Path(__file__).read_bytes())
report = {
    'identity': 'r17-authoring-product-revision/1',
    'status': 'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED',
    'historicalFullCollection': attempt['verification'],
    'historicalAttempt': ref(attempt_path),
    'prepared': ref(prepared_path),
    'integration': ref(integration_path),
    'productionChecks': ref(folder / 'result.json'),
    'sourceChanges': differences,
    'resourceParity': parity,
    'checker': ref(__file__),
    'historicalAboveReferenceP95': len(verified['aboveReferenceP95']),
    'currentGuiLatency': 'NOT_RUN',
    'qualification': 'NOT_RUN',
    'formalAdmission': False,
    'limits': 'Only the explicitly bound changeset list repair differs from the verified historical collection. All other historical bindings and every current prepared-app binding were checked. This admits source revision and build provenance only; freeze a successor pair profile and verify its current pilot before the unchanged full sample schedule. Historical failures stay historical; no prior arm is reused as a current arm.'
}
(out / 'revision.json').write_bytes((json.dumps(report, indent=2) + '\n').encode('utf8'))
print(json.dumps(ref(out / 'revision.json')))
