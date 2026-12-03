"""Bind current original resource tests, raw publications and native preparation."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback

config_path = Path('docs/testing/R16-CURRENT-UI-RESOURCE-EVIDENCE.json')
config = json.loads(config_path.read_text(encoding='utf8'))
assert len(sys.argv) == 5, 'resources gate, resource-host gate, process gate, font probe required'
paths = list(map(Path, sys.argv[1:]))
resources, host, process, probe = [json.loads(p.read_text(encoding='utf8')) for p in paths]
base = Path('artifacts/engine-functional/r16-current-ui-resource-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, results, cache = {}, [], {}


def sha(path):
    key = str(Path(path).resolve())
    if key not in cache:
        cache[key] = hashlib.sha256(Path(key).read_bytes()).hexdigest()
    return cache[key]


def bind(path):
    bindings[str(path)] = sha(path)


def case(name, run):
    try:
        details = run()
        results.append(dict(id=name, status='PASS', details=details))
    except Exception as error:
        results.append(dict(id=name, status='FAIL', error=f'{type(error).__name__}: {error}', traceback=traceback.format_exc()))


def integrity():
    count = 0
    for path, receipt in zip(paths, [resources, host, process, probe]):
        assert receipt['status'] == 'PASS', str(path)
        for field in ['failures', 'skips', 'changedInputs']:
            assert not receipt.get(field), (str(path), field)
        recorded = {}
        for field in ['hashes', 'artifactHashes']:
            for source, expected in receipt.get(field, {}).items():
                identity = str(Path(source).resolve())
                assert identity not in recorded or recorded[identity] == expected
                recorded[identity] = expected
                assert sha(source) == expected, source
                bind(source)
                count += 1
        assert recorded, str(path)
        bind(path)
    for key in ['originalResources', 'originalHost', 'originalProbe']:
        bind(config[key])
    for path in config['preservedFailures']:
        failed = json.loads(Path(path).read_text(encoding='utf8'))
        assert failed['status'] == 'FAIL'
        bind(path)
    assert any('catalog-still-unavailable' in c['id'] and c['status'] == 'FAIL'
               for c in json.loads(Path(config['preservedFailures'][1]).read_text(encoding='utf8'))['cases'])
    return dict(currentCheckedBindings=count, preservedFailedSuites=2)


def original_cases_and_font():
    for receipt, field, prior in [(resources, 'resourceCases', 'originalResources'),
                                  (host, 'hostCases', 'originalHost')]:
        previous = json.loads(Path(config[prior]).read_text(encoding='utf8'))
        assert [c['id'] for c in receipt['cases']] == config[field]
        assert [c['id'] for c in previous['cases']] == config[field]
        assert all(c['status'] == 'PASS' for c in receipt['cases'])
    old_probe = json.loads(Path(config['originalProbe']).read_text(encoding='utf8'))
    original = json.loads(Path(old_probe['output']).read_text(encoding='utf8'))
    current = json.loads(Path(probe['output']).read_text(encoding='utf8'))
    assert current == original, 'All original native coverage observations must match'
    bind(old_probe['output'])
    bind(probe['output'])
    assert current['unicodeScalars'] == 1112064
    assert len(current['supported']) == 30890 and current['replacementGlyph'] == 0
    assert 0xfffd not in current['supported']
    details = [c['details'] for c in resources['cases']]
    assert details[1]['replacement'] == 'UNAVAILABLE_PENDING_FROZEN_CONTRACT_DECISION'
    assert details[2]['negativeChecks'] == 8 and details[3]['negativeChecks'] == 5
    assert details[4]['decodedBytes'] == 268435456
    assert details[4]['fifthUniqueRejected'] and details[4]['aliasAtCapacityAccepted']
    return dict(originalCaseIdentities=8, unicodeScalars=1112064, supportedScalars=30890,
                replacementGlyph=0, imageDecodeNegatives=8, imageClosureNegatives=5,
                uniqueDecodedBudgetBytes=268435456)


def raw_host_and_process():
    rows = [c['details'] for c in host['cases']]
    frames = [json.loads(Path(r['frames']).read_text(encoding='utf8')) for r in rows]
    for r in rows:
        assert str(r['frames']) in host['artifactHashes']
    assert len(frames[0]) == rows[0]['publications'] == 6
    diagnostics = [d for f in frames[0] for d in f.get('diagnostics', [])]
    assert len([d for d in diagnostics if d['code'] == 'UI_FONT_FALLBACK']) == 1
    assert rows[1]['fontRejectionNativeWrites'] == 0
    assert rows[1]['nativeRejectionPreservesTexts'] and rows[1]['continuation']
    assert rows[1]['missingGlyphReplacement'] == 'UNAVAILABLE_PENDING_OWNER_DECISION'
    text = [n['text'] for f in frames[1] for n in f.get('updates', []) if n['id'] == 'title']
    assert '尚未提交' not in text and '原生拒绝的批次' not in text
    assert '后续修改成功' in text
    assert rows[2]['oldToken'] != rows[2]['newToken'] and rows[2]['invalidReplacementPreservesLive']
    assert frames[2][-1]['token'] == rows[2]['newToken']
    preparation = process['cases'][0]['details']
    assert len(preparation['cases']) == 6 and all(c['status'] == 'ok' for c in preparation['cases'])
    binary = preparation['processBinary']
    assert sha(binary['path']) == binary['sha256']
    assert str(paths[2].resolve()) in {str(Path(p).resolve()) for p in host['hashes']}
    assert str(Path(binary['path']).resolve()) in {str(Path(p).resolve()) for p in host['artifactHashes']}
    raw_units = [p for p in process['artifactHashes'] if Path(p).name == 'units.json']
    assert len(raw_units) == 1
    command = json.loads(Path(raw_units[0]).read_text(encoding='utf8'))
    actual = [{'id': m[0], 'status': m[1]} for m in re.findall(r'^test (\S+) \.\.\. (\S+)$', command['stdout'], re.M)]
    assert command['exit'] == 0 and actual == preparation['cases']
    return dict(fallbackDiagnostics=1, rejectedFontWrites=0, atomicTextPreserved=True,
                invalidReplacementPreservesLive=True, originalNativeUnits=6,
                currentProcessBinary=binary)


case('current-bindings-and-preserved-failure-identities', integrity)
case('original-eight-case-identities-and-unchanged-font-coverage', original_cases_and_font)
case('raw-publications-atomicity-and-current-process', raw_host_and_process)
bind(config_path)
bind(Path(__file__))
result = dict(identity=config['identity'], status='PASS' if all(c['status'] == 'PASS' for c in results) else 'FAIL',
              qualification='NOT_RUN', formalProgress=32, roundAccepted=2, cases=results,
              hashes=bindings, limits=config['limits'])
(out/'result.json').write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'), status=result['status'], cases=results), ensure_ascii=False))
sys.exit(0 if result['status'] == 'PASS' else 1)
