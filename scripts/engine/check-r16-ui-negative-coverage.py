"""Assemble actual original UI rejection evidence without promoting formal cases."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
config_path = root / 'docs/testing/R16-UI-NEGATIVE-COVERAGE.json'
read = lambda path: json.loads(Path(path).read_text(encoding='utf8'))
config = read(config_path)
base = root / 'artifacts/engine-functional/r16-ui-negative-coverage'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, cache, rows = {}, {}, []


def sha(path):
    path = Path(path).resolve()
    if path not in cache:
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        cache[path] = digest.hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = Path(path).resolve()
    actual = sha(path)
    if expected is not None:
        assert actual == expected, f'CHANGED_BINDING:{path}'
    bindings[str(path)] = actual


def receipt(key):
    path = root / config[key]
    bind(path)
    return read(path)


def current_receipt(key):
    value = receipt(key)
    assert value['status'] == 'PASS', key
    assert not any(value.get(field) for field in ['failures', 'skips', 'changedInputs'])
    for field in ['hashes', 'artifactHashes']:
        for label, expected in value.get(field, {}).items():
            bind(label, expected)
    assert value.get('hashes'), key
    return value


def raw_cases(text):
    return [{'id': name, 'status': status} for name, status in
            re.findall(r'^test (\S+) \.\.\. (\S+)$', text, re.M)]


def check(identity, action):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'details': action()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})


def layout_identity():
    script = 'import { verifiedRustRegression } from "./scripts/r10/architecture-rust-regression.ts"; const r = verifiedRustRegression(); console.log(JSON.stringify({report:r.report,ignored:r.ignored.length,baselineCoverage:r.baselineCoverage.length,versions:r.versions}));'
    command = ['node', '--input-type=module', '-e', script]
    actual = subprocess.run(command, cwd=root, capture_output=True, timeout=30)
    (out / 'rust-inventory-command.json').write_text(json.dumps({
        'command': command, 'exitCode': actual.returncode,
        'stdout': actual.stdout.decode('utf8'), 'stderr': actual.stderr.decode('utf8')}, indent=2), encoding='utf8')
    assert actual.returncode == 0
    verified = json.loads(actual.stdout)
    assert Path(verified['report']).resolve() == (root / config['rust']).resolve()
    rust = current_receipt('rust')
    all_cases = [c for run in rust['runs'] for c in run['cases']]
    assert len(all_cases) == 998
    assert sum(c['status'] == 'ok' for c in all_cases) == 886
    assert sum(c['status'].startswith('ignored') for c in all_cases) == len(rust['ignored']) == 112
    assert all(c['status'] == 'PASS' for c in rust['baselineCoverage']) and len(rust['baselineCoverage']) == 261
    for run in rust['runs']:
        bind(run['log'])
        assert run['exit'] == 0
    layout = receipt('layout')
    assert layout['status'] == 'FAIL'
    first, rejected, clippy = layout['cases']
    assert first['status'] == clippy['status'] == 'PASS'
    assert rejected['status'] == 'FAIL' and 'catalog-still-unavailable' in rejected['id']
    details = first['details']
    for path in [details['file'], details['identity']]:
        bind(path, layout['artifactHashes'][path])
    original = raw_cases(read(details['file'])['stdout'])
    assert original == details['cases'] and len(original) == 52
    assert all(c['status'] == 'ok' for c in original)
    assert sum(c['id'].startswith('document_v2::') for c in original) == 19
    assert len({c['id'] for c in original}) == 52
    current = rust['runs'][0]['cases']
    raw = Path(rust['runs'][0]['log']).read_text(encoding='utf8')
    for case in original:
        assert len([c for c in current if c['name'] == case['id'] and c['status'] == 'ok']) == 1
        assert len(re.findall(r'^test ' + re.escape(case['id']) + r' \.\.\. ok$', raw, re.M)) == 1
    identity = read(details['identity'])
    bind(identity['binary'], identity['sha256'])
    return {'originalUiLibraryTests': 52, 'legacy': 33, 'document2': 19,
            'matchedActualCurrentRustCases': 52, 'fullRustPassed': 886,
            'ignoredUnaccepted': 112, 'originalSuiteStatus': 'FAIL',
            'scope': 'Internal CPU admission,layout and focus/capture assertions only.'}


def protocol_resources():
    process = current_receipt('process')
    audit = current_receipt('resourceAudit')
    assert len(audit['cases']) == 3 and all(c['status'] == 'PASS' for c in audit['cases'])
    prepared = process['cases'][0]['details']
    units_paths = [p for p in process['artifactHashes'] if Path(p).name == 'units.json']
    assert len(units_paths) == 1
    units = read(units_paths[0])
    assert units['exit'] == 0
    actual = raw_cases(units['stdout'])
    assert actual == prepared['cases'] and len(actual) == 6
    assert all(c['status'] == 'ok' for c in actual)
    bind(prepared['processBinary']['path'], prepared['processBinary']['sha256'])
    resource_config_path = root / 'docs/testing/R16-CURRENT-UI-RESOURCE-EVIDENCE.json'
    bind(resource_config_path)
    resource_config = read(resource_config_path)
    results = []
    for key, originals in [('resources', 'resourceCases'), ('host', 'hostCases')]:
        current = current_receipt(key)
        assert [c['id'] for c in current['cases']] == resource_config[originals]
        assert all(c['status'] == 'PASS' for c in current['cases'])
        results.extend({'id': c['id'], 'scope': key, 'status': c['status']} for c in current['cases'])
    assert len(results) == 8
    details = [c['details'] for c in current_receipt('resources')['cases']]
    assert details[1]['replacement'] == 'UNAVAILABLE_PENDING_FROZEN_CONTRACT_DECISION'
    assert details[2]['negativeChecks'] == 8 and details[3]['negativeChecks'] == 5
    return {'protocolCases': actual, 'resourceCases': results, 'originalResourceCases': 8,
            'imageDecodeNegatives': 8, 'imageClosureNegatives': 5,
            'scope': 'Native protocol/internal resource host only; no ordinary window result.'}


def source_scope():
    layout = receipt('layout')
    source_labels = [label for label in layout['hashes'] if label.replace('\\', '/').startswith('crates/ui/')]
    assert len(source_labels) > 5
    for label in source_labels:
        bind(label, layout['hashes'][label])
    script = 'scripts/engine/check-r16-ui-v2-layout.ts'
    bind(script, layout['hashes'][script])
    source = Path(script).read_text(encoding='utf8')
    assert 'legacy-source-bytes-preserved-and-v2-target-catalog-still-unavailable' in source
    assert 'assert.throws(' in source and 'NATIVE_UI_CATALOG_INVALID' in source
    return {'unchangedUiSourceFiles': len(source_labels), 'originalLayoutScriptBytes': 'MATCH',
            'originalFailedCatalogAssertion': 'PRESERVED', 'formalCaseStatus': 'NOT_RUN',
            'remaining': config['limits']}


for identity, action in zip(config['cases'], [layout_identity, protocol_resources, source_scope]):
    check(identity, action)
bind(config_path)
bind(Path(__file__))
result = {'identity': config['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in rows) else 'FAIL',
          'passed': sum(c['status'] == 'PASS' for c in rows), 'failed': sum(c['status'] == 'FAIL' for c in rows),
          'qualification': 'NOT_RUN', 'formalCase': config['formalCase'], 'formalCaseStatus': 'NOT_RUN',
          'cases': rows, 'hashes': bindings,
          'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()}, 'limits': config['limits']}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'],
                  'passed': result['passed'], 'failed': result['failed'], 'bindings': len(bindings)}))
raise SystemExit(result['status'] != 'PASS')
