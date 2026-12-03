"""Reconcile current internal UI negatives with executed ordinary host evidence."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / 'docs/testing/R16-CURRENT-UI-NEGATIVE-COVERAGE.json'
base = ROOT / 'artifacts/engine-functional/r16-current-ui-negative-coverage'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, cache, cases = {}, {}, []


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = (ROOT / path).resolve(); actual = sha(path)
    assert expected is None or expected == actual, str(path)
    bindings[str(path)] = actual


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def closure(path, status='PASS'):
    receipt = read(path)
    assert receipt['status'] == status
    for field in ['failures', 'skips', 'changedInputs']:
        assert not receipt.get(field)
    for field in ['hashes', 'artifactHashes']:
        for p, h in receipt.get(field, {}).items():
            bind(p, h)
    return receipt


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))


config = read(CONFIG)


def original_units():
    script = 'import { verifiedRustRegression } from "./scripts/r10/architecture-rust-regression.ts";const r=verifiedRustRegression();console.log(JSON.stringify({report:r.report,ignored:r.ignored.length,baselineCoverage:r.baselineCoverage.length,versions:r.versions}));'
    command = ['node', '--input-type=module', '-e', script]
    child = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
    (out / 'rust-command.json').write_text(json.dumps(dict(command=command, exit=child.returncode, stdout=child.stdout, stderr=child.stderr), indent=2), encoding='utf8')
    assert child.returncode == 0, child.stderr
    verified = json.loads(child.stdout)
    assert (ROOT / verified['report']).resolve() == (ROOT / config['rust']).resolve()
    rust = closure(config['rust'])
    all_units = [c for run in rust['runs'] for c in run['cases']]
    assert len(all_units) == 1001
    assert sum(c['status'] == 'ok' for c in all_units) == 889
    assert len(rust['ignored']) == verified['ignored'] == 112
    assert verified['baselineCoverage'] == 261
    for run in rust['runs']:
        assert run['exit'] == 0
        bind(run['log'])
    layout = read(config['layout']); protocol = read(config['oldProtocol'])
    assert [c['status'] for c in layout['cases']] == ['PASS', 'FAIL', 'PASS']
    assert 'catalog-still-unavailable' in layout['cases'][1]['id']
    original_layout = layout['cases'][0]['details']
    bind(original_layout['file'], layout['artifactHashes'][original_layout['file']])
    layout_raw = read(original_layout['file'])
    parse = lambda text: [dict(id=name, status=status) for name, status in re.findall(r'^test (\S+) \.\.\. (\S+)$', text, re.M)]
    layout_cases = parse(layout_raw['stdout'])
    assert layout_cases == original_layout['cases'] and len(layout_cases) == 52
    assert sum(c['id'].startswith('document_v2::') for c in layout_cases) == 19
    protocol_cases = protocol['cases'][0]['details']['cases']
    unit_path = next(p for p in protocol['artifactHashes'] if Path(p).name == 'units.json')
    bind(unit_path, protocol['artifactHashes'][unit_path])
    units = read(unit_path)
    assert units['exit'] == 0 and parse(units['stdout']) == protocol_cases and len(protocol_cases) == 6
    current = rust['runs'][0]['cases']
    raw = (ROOT / rust['runs'][0]['log']).read_text(encoding='utf8')
    for item in layout_cases + protocol_cases:
        assert item['status'] == 'ok'
        assert len([c for c in current if c['name'] == item['id'] and c['status'] == 'ok']) == 1
        assert len(re.findall(r'^test ' + re.escape(item['id']) + r' \.\.\. ok$', raw, re.M)) == 1
    original_ui = [p for p in layout['hashes'] if p.replace('\\', '/').startswith('crates/ui/')]
    assert len(original_ui) > 5
    for p in original_ui:
        bind(p, layout['hashes'][p])
    layout_runner = 'scripts/engine/check-r16-ui-v2-layout.ts'
    bind(layout_runner, layout['hashes'][layout_runner])
    current_ui = closure(config['uiBinding'], 'SCOPED_CURRENT_BINARY_BINDING_NOT_SESSION_GATE')
    current_binary = current_ui['cases'][0]['details']['processBinary']
    previous_binary = protocol['cases'][0]['details']['processBinary']
    assert current_binary['sha256'] == previous_binary['sha256']
    bind(current_binary['path'], current_binary['sha256'])
    bind(previous_binary['path'], previous_binary['sha256'])
    bind('scripts/r10/architecture-rust-regression.ts')
    return dict(uiCases=52, document2=19, protocolCases=6, currentRustPassed=889,
                ignoredUnaccepted=112, historicalCatalogFailure='PRESERVED',
                originalCases=layout_cases + protocol_cases,
                scope='Actual internal CPU layout/input/protocol execution; no device qualification.')


def current_resources():
    driver = closure(config['currentFontDriver'], 'CURRENT_SCOPED_CASES_PASS')
    audit = closure(config['currentFontAudit'])
    assert len(audit['cases']) == 4 and all(c['status'] == 'PASS' for c in audit['cases'])
    gates = {name: closure(path) for name, path in driver['receipts'].items()}
    expected = dict(profile=3, resources=5, host=3, renderer=1, rendererPhysical200=1)
    for name, count in expected.items():
        assert len(gates[name]['cases']) == count and all(c['status'] == 'PASS' for c in gates[name]['cases'])
    identities = read('docs/testing/R16-CURRENT-UI-RESOURCE-EVIDENCE.json')
    for name, key in [('resources', 'resourceCases'), ('host', 'hostCases')]:
        assert [c['id'] for c in gates[name]['cases']] == identities[key]
    return dict(currentOriginalCases=13, resourceCases=5, hostCases=3,
                replacement='Adopted real U+FFFD profile2, audited in both parsers and production renderer',
                oldMissingReplacementLimitation='HISTORICAL_ONLY')


def ordinary_windows():
    player = closure(config['playerAudit']); studio = closure(config['workbenchAudit'])
    assert len(player['cases']) == 5 and len(studio['cases']) == 4
    assert all(c['status'] == 'PASS' for c in player['cases'] + studio['cases'])
    return dict(playerActualDpi=192, playerInputOriginalAssertions=65, playerFontWindows=4,
                studioOriginalJourneys=87, studioChromiumDpr=[1, 1.5, 2],
                evidence='Raw captures, semantic inputs, resource lifecycle and current complete source/artifact bindings independently audited',
                limitations=config['limits'])


check('current-executed52UI-and6protocol-original-identities', original_units)
check('current13font-resource-host-renderer-cases-and-identity-preservation', current_resources)
check('current-ordinary-host-input-and-font-evidence-linked', ordinary_windows)
bind(__file__)
report = dict(identity=config['identity'], status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              qualification='NOT_RUN', formalCase='P85-01-C2', formalCaseStatus='NOT_RUN',
              cases=cases, hashes=bindings, artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
              limits=config['limits'])
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], bindings=len(bindings),
                     cases=[{k: v for k, v in c.items() if k != 'details'} for c in cases])))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
