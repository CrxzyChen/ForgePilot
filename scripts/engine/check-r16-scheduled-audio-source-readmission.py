"""Map only the exact adopted two-module candidate; preserve original receipts."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
POLICY = 'docs/testing/R16-SCHEDULED-AUDIO-SOURCE-READMISSION.json'
BASE = ROOT / 'artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r'
hashes, projections, cache = {}, [], {}


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    actual = sha(path)
    if expected is not None and actual != expected:
        mapping = source_map.get(str(path))
        assert mapping and expected == mapping['originalHash'], str(path)
        assert actual == mapping['currentHash']
        snapshot = mapping['originalSnapshot']
        assert sha(snapshot) == expected
        hashes[str(Path(snapshot).resolve())] = expected
        projections.append(dict(source=str(path), originalHash=expected, currentHash=actual,
                                snapshot=snapshot, scope='Exact declared adopted audio module only'))
    hashes[str(path)] = actual


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def receipt(path, status='PASS'):
    value = read(path)
    assert value['status'] == status and not value.get('changedInputs') and not value.get('skips'), str(path)
    if status == 'PASS':
        assert not value.get('failures')
    for field in ['hashes', 'artifactHashes']:
        for item, expected in value.get(field, {}).items():
            if field == 'artifactHashes':
                assert sha(item) == expected, 'Artifact cannot be projected: ' + item
            bind(item, expected)
    return value


def reverse(source, patches):
    for patch in reversed(patches):
        assert source.count(patch['replacement']) == 1
        source = source.replace(patch['replacement'], patch['original'])
    return source


def main():
    global source_map
    source_map = {}
    policy = read(POLICY)
    validation = receipt(policy['sourceValidation'])
    assert validation['identity'] == 'r16-scheduled-audio-product-source-validation/3'
    assert [c['status'] for c in validation['cases']] == ['PASS'] * 3
    source_map = {m['product']: m for m in validation['cases'][0]['details']}
    assert set(source_map) == {str((ROOT / p).resolve()) for p in [
        'studio/electron/renderer/native-audio-output-v2.ts',
        'studio/electron/renderer/native-audio-web-device-v2.ts']}
    authority = read(policy['authority'])
    assert not authority['additionalOwnerApprovalRequiredForImplementation']
    method = read(policy['candidateMethod'])
    for source, expected in {**method['productSources'], **method['candidateSources']}.items():
        bind(source, expected)
    for group in method['groups']:
        recipe = read(group['method'])
        for source, expected in {**recipe['hashes'], **recipe['generatedHashes']}.items():
            bind(source, expected)
        measured = (ROOT / group['root'] / 'audio-output-measured.ts').read_text(encoding='utf8')
        observer = Path(recipe['observer']).read_text(encoding='utf8')
        assert measured.endswith('\n' + observer)
        original = reverse(measured[:-len('\n' + observer)], recipe['patches'])
        snapshot = source_map[recipe['source']]['originalSnapshot']
        assert original == Path(snapshot).read_text(encoding='utf8')
        assert reverse((Path(group['root']) / 'build-measured.mjs').read_text(encoding='utf8'),
                       recipe['buildPatches']) == (ROOT / 'scripts/build-electron.mjs').read_text(encoding='utf8')
        assert recipe['controlsBeforeCaptureRequired']
    diagnostic = receipt(policy['candidateDiagnostic'], 'FAIL')
    assert [c['id'] for c in diagnostic['failures']] == [
        'off-original-immediate-start-clock-gate-retained',
        'on-input-ack-enclosed-by-one-actual-await',
        'on-original-immediate-start-clock-gate-retained']
    spec = importlib.util.spec_from_file_location('preserved_scheduled_inspection',
        ROOT / 'scripts/engine/check-r16-scheduled-audio-candidate.py')
    scheduled = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scheduled)
    bind(spec.origin)
    cases, groups = [], []
    for group in diagnostic['groups']:
        capture = receipt(group['capture'])
        signal = receipt(group['signal'])
        assert len(signal['cases']) == 15 and all(c['status'] == 'PASS' for c in signal['cases'])
        raw = read(group['raw'])
        assert raw['lastTick'] >= 700
        if group['name'] == 'on':
            _, detail = scheduled.associated(raw)
            work = scheduled.work_check(raw)
            cases.append(dict(id='on-current-scheduled-direct-clocks-and-source-work', status='PASS', details=dict(clock=detail, work=work)))
        else:
            detail = scheduled.check_scheduled(raw)
            ack = scheduled.input_check(raw)
            cases.append(dict(id='off-current-scheduled-clocks-and-actual-pending-input-ack', status='PASS', details=dict(clock=detail, input=ack)))
        groups.append(group)
    controls = next(c for c in diagnostic['cases'] if c['id'] == 'original-six-and-five-scheduled-corruption-controls')
    assert controls['status'] == 'PASS' and len(controls['details']) == 11
    assert [c['id'] for c in controls['details']][:6] == [
        'wrong-seek-frame', 'duplicate-source-start', 'missing-semantic-voice',
        'wrong-generation', 'wrong-play-sequence', 'wrong-source-offset']
    device, output, ui, guard = [receipt(policy[k]) for k in [
        'currentDevice', 'currentOutput', 'currentUi', 'actualDependencyGuard']]
    assert len(device['cases']) == 1 and len(output['cases']) == 11 and len(ui['cases']) == 1 and len(guard['cases']) == 4
    actual = read(device['cases'][0]['details']['result'])
    assert len(actual['realStarts']) == 96 and actual['actualWebAudio']
    assert ui['cases'][0]['details']['assertions'] == 6 and ui['cases'][0]['details']['dpi'] == 1.5
    old_ui = receipt(policy['historicalUi'])
    assert [c['id'] for c in old_ui['cases']] == [f'P85-01-C{i}' for i in range(1, 5)]
    assert [c['status'] for c in old_ui['cases']] == ['PASS'] * 4
    cases.append(dict(id='unaffected-original-ui-and-current-audio-hook-applicability', status='PASS',
                      details=dict(original=policy['historicalUi'], currentIntegration=policy['currentUi'],
                                   mapping=policy['uiApplicability'], originalCases=[c['id'] for c in old_ui['cases']])))
    cases.append(dict(id='current-default-output-and-real-dependency-guard', status='PASS',
                      details=dict(device=policy['currentDevice'], realStarts=96, output=policy['currentOutput'], originalOutputCases=11,
                                   guard=policy['actualDependencyGuard'], guardCases=4)))
    cases.append(dict(id='original-six-and-five-scheduled-corruption-controls', status='PASS', details=controls['details']))
    bind(__file__)
    changed = [p for p, h in hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    assert not changed
    out = Path(tempfile.mkdtemp(prefix='source-readmission-', dir=BASE))
    report = dict(identity=policy['identity'], status='PASS', cases=cases, failures=[], skips=[], changedInputs=[],
                  hashes=hashes, projections=projections, groups=groups,
                  retainedFailures=diagnostic['failures'], additionalRetainedFailures=policy['retainedFailures'],
                  mappings=source_map, currentProductChanged=True, physicalEndpointCount=1,
                  actualDistinctDeviceSwitch='NOT_RUN', formalAudioAcceptance='NOT_RUN', qualification='NOT_RUN',
                  scope='Declared two-source applicability; actual immutable recordings and compiled candidate transforms checked. Original receipts are unchanged. No whole R16 qualification.')
    path = out / 'result.json'
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=report['status'], path=str(path), cases=len(cases), bindings=len(hashes), projections=len(projections))))


if __name__ == '__main__':
    main()
