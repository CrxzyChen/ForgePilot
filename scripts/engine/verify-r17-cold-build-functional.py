"""Finish cold-build comparisons from captured bytes; never recollect failed evidence."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


original = Path('artifacts/engine-functional/R17/current-cold-build-functional/run-8xq0eO/result.json')
gate = read(original)
assert gate['status'] == 'FAIL' and len(gate['cases']) == 3 and len(gate['failures']) == 2
assert gate['skips'] == gate['changedInputs'] == []
assert all("reading 'replaceAll'" in case['error'] for case in gate['failures'])
actor = Path('scripts/engine/check-r17-current-cold-build-functional.mjs')
snapshot = original.parent / 'actor-before.mjs'
assert actor.read_text(encoding='utf8').replace("value.report && value.mode === 'default'", "value.mode === 'default'") == snapshot.read_text(encoding='utf8')
bindings = {}


def bind(path, expected=None):
    path = str(Path(path).resolve())
    actual = sha(path)
    assert expected is None or actual == expected, path
    bindings[path] = actual


for path, digest in gate['hashes'].items():
    bind(snapshot if Path(path).resolve() == actor.resolve() else path, digest)
for path, digest in gate['artifactHashes'].items():
    bind(path, digest)
for path in [original, actor, Path(__file__)]:
    bind(path)
profile = read('docs/testing/R17-CURRENT-COLD-BUILD-FUNCTIONAL-v1.json')
fixture = read(profile['fixture'])
phase_gate = read(profile['buildPhaseGate'])
phase_raw = read(next(p for p in phase_gate['artifactHashes'] if p.endswith('observations.json')))
for path, digest in (phase_gate['hashes'] | phase_gate['artifactHashes']).items():
    bind(path, digest)
rows = read(next(p for p in gate['artifactHashes'] if p.endswith('observations.json')))
assert [row['preset'] for row in rows] == ['2d', '3d', 'mixed']
cases = []
for row in rows:
    assert row['reply']['id'] == 1 and row['reply']['result']['isError'] is False
    assert '_meta' not in row['reply']['result']
    assert row['exit']['code'] == 0 and row['exit']['forced'] is False
    assert row['launchMs'] >= row['requestMs'] >= 0
    report = row['reply']['result']['structuredContent']
    assert report['ok'] is True
    bind(report['zipPath'], report['zipSha256'])
    for path, digest in report['files'].items():
        bind(Path(report['outputDirectory']) / path, digest)
    references = [v for v in phase_raw if v.get('report') and v['mode'] == 'default' and v['profile'] == 'development' and v['root'].replace('\\', '/').endswith('/' + row['preset'] + '/development/default')]
    assert len(references) == 1
    assert report['files'] == references[0]['report']['files']
    assert report['reproducibleCoreHash'] == references[0]['report']['reproducibleCoreHash']
    seed = next(s for s in fixture['presets'] if s['preset'] == row['preset'])
    for path, digest in seed['sourceHashes'].items():
        bind(Path(row['root']) / path, digest)
    row['sourceUnchanged'] = row['payloadParity'] = True
    cases.append(dict(id=f"P88-02-C4/{row['preset']}/fresh-process-build", status='PASS', details=dict(originalExecutionStatus=next(c['status'] for c in gate['cases'] if '/' + row['preset'] + '/' in c['id']), freshProcesses=1, firstToolCall='build.windows', payloadParity=True, sourceUnchanged=True, numericalQualification='NOT_RUN')))
out = Path(tempfile.mkdtemp(prefix='reverified-', dir='artifacts/engine-functional/r17-current-cold-build-functional'))
raw = out / 'observations.json'; raw.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
result = dict(status='PASS', scope='EXISTING_COLD_BUILD_BYTES_REVERIFIED_AFTER_SUCCESS_ROW_READER_CORRECTION', originalExecution=str(original), originalExecutionSha256=sha(original), recollectedBuilds=0, cases=cases, failures=[], skips=[], changedInputs=[], hashes=bindings, artifactHashes={str(raw.resolve()): sha(raw)}, qualification='NOT_RUN', formalAdmission=False)
target = out / 'result.json'; target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(target), sha256=sha(target), originalFailuresPreserved=2, currentAssertionsPassed=3, recollectedBuilds=0)))
