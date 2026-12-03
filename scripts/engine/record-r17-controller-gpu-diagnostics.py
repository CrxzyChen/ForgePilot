"""Bind the native-only controller diagnostic receipt to actual runs and retained failures."""
import argparse, hashlib, json, re, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-controller-gpu-diagnostics'

def sha(path):
    with Path(path).open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()

def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--current', required=True)
    parser.add_argument('--shadow', required=True)
    parser.add_argument('--guard', required=True)
    args = parser.parse_args()
    bindings = {}

    def bind(path, expected=None):
        path = Path(path).resolve()
        digest = sha(path)
        assert expected is None or digest == expected, str(path)
        bindings[str(path)] = digest
        return digest

    def receipt(path, current=False):
        path = Path(path).resolve()
        bind(path)
        value = read(path)
        for original, digest in value.get('hashes', {}).items():
            if current:
                bind(original, digest)
            snapshot = value.get('sourceSnapshots', {}).get(original)
            if snapshot:
                bind(path.parent / snapshot, digest)
        for artifact, digest in value.get('artifacts', {}).items():
            bind(artifact, digest)
        return value

    baseline = receipt(BASE / 'run-sqzcp7q7/result.json')
    assert baseline['status'] == 'FAIL' and len(baseline['cases']) == 2
    assert all(c['status'] == 'FAIL' and c['exitCode'] == 1 for c in baseline['cases'])
    for case in baseline['cases']:
        assert 'PLAYER_CONTROL_SELECTION' in (BASE / 'run-sqzcp7q7' / case['id'] / 'stderr.jsonl').read_text()
    first = receipt(BASE / 'run-ku0x9i81/result.json')
    assert [c['status'] for c in first['cases']] == ['PASS', 'FAIL']
    failed = first['cases'][1]
    reply = failed['requests'][-1]['reply']
    assert reply['status'] == 'CONTROLLER_GPU_OBSERVED'
    assert reply['data']['source']['session'] == failed['gpuSnapshots'][0]['sourceSession']
    assert reply['data']['source']['session'] != reply['owner']
    second = receipt(BASE / 'run-sqje0bke/result.json')
    assert [c['status'] for c in second['cases']] == ['PASS', 'FAIL']
    assert second['cases'][1]['requests'][-1]['reply']['status'] == 'CONTROLLER_GPU_OBSERVED'

    current = receipt(args.current, True)
    assert current['identity'] == 'r17-controller-gpu-diagnostics-probe/3'
    assert current['status'] == 'PASS' and len(current['cases']) == 2
    observations = []
    for case in current['cases']:
        assert case['status'] == 'PASS' and case['exitCode'] == 0 and not case['readerErrors']
        assert case['close']['status'] == 'CLOSED' and case['close']['data']['teardownComplete']
        assert case['terminal']['outstandingContexts'] == 0
        assert all(r['aliveBefore'] for r in case['requests'])
        for gpu in case['gpuSnapshots']:
            shadow = gpu['shadowRenderPass']
            expected = 'MEASURED' if case['id'] == 'controller-full-models' else 'NOT_EXECUTED'
            assert shadow['status'] == expected
            if expected == 'MEASURED':
                a, b = int(shadow['rawStart']), int(shadow['rawEnd'])
                assert a <= b <= int(gpu['rawStart'])
                assert abs(shadow['durationMs'] - (b-a)*gpu['timestampPeriodNs']/1e6) < 1e-9
            else:
                assert shadow == dict(status=expected, rawStart=None, rawEnd=None, durationMs=None)
        observations.extend(case['controllerGpuSnapshots'])
        if case['controllerGpuSnapshots']:
            assert case['runtimeReference']['status'] == 'completed' and case['runtimeReference']['tick'] == 0
            assert all(c['source']['revision'] == case['runtimeReference']['revision'] for c in case['controllerGpuSnapshots'])
    assert len(observations) == 2 and observations[1]['source']['tick'] > observations[0]['source']['tick']
    for observation in observations:
        assert len(observation['resources']['parts']) == 4
        assert observation['partDeformations'] == len(observation['updatedInstances']) * 4
        assert [p['stage'] for p in observation['passes']] == ['morph-skin', 'validate-pack']
        for stage in observation['passes']:
            start, end = int(stage['rawStart']), int(stage['rawEnd'])
            assert end >= start
            assert abs(stage['durationMs']-(end-start)*observation['timestampPeriodNs']/1e6) < 1e-9
    shadow = receipt(args.shadow, True)
    assert shadow['status'] == 'PASS' and len(shadow['cases']) == 2
    assert all(c['status'] == 'PASS' and c['exitCode'] == 0 for c in shadow['cases'])

    tests = []
    for filename, count in [('extended-tests.log', 2), ('protocol-tests-selected.log', 12), ('render-gpu-tests.log', 3)]:
        path = BASE / filename
        bind(path)
        text = path.read_text(encoding='utf-8-sig')
        summary = re.findall(r'test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;', text)
        assert summary == [(str(count), '0', '0')], filename
        assert len(re.findall(r'^test [\w:]+ \.\.\. ok$', text, re.M)) == count
        tests.append(dict(path=str(path), passed=count, failed=0, ignored=0))
    # These unchanged test/production modules retain their previous source evidence.
    for relative in ['player_control_stdio.rs', 'player_control_stdio_tests.rs', 'renderer_gpu_diagnostics.rs']:
        path = ROOT / 'crates/player/src' / relative
        bind(path, first['hashes'][str(path)])
    guard = receipt(args.guard, True)
    assert guard['status'] == 'PASS' and not guard['failures'] and not guard['skips'] and not guard['changedInputs']
    assert len(guard['cases']) == 4 and all(c['status'] == 'PASS' for c in guard['cases'])
    drift = receipt(ROOT / 'artifacts/r10-architecture/P68-01/run-zTKBl0/result.json')
    assert drift['status'] == 'FAIL' and len(drift['changedInputs']) == 3
    assert all(c['status'] == 'PASS' for c in drift['cases'])
    for name in ['current-tests.log', 'protocol-tests.log', 'current-build.log', 'extended-build.log']:
        bind(BASE / name)
    assert '0 passed; 0 failed; 0 ignored' in (BASE / 'protocol-tests.log').read_text(encoding='utf-8-sig')
    assert 'Finished `dev` profile' in (BASE / 'extended-build.log').read_text(encoding='utf-8-sig')
    protected = {
        'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
        'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
        'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
    }
    for path, digest in protected.items():
        bind(ROOT / path, digest)
    bind(__file__)
    output = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)) / 'record.json'
    value = dict(identity='r17-controller-gpu-native-record/1', status='SCOPED_NATIVE_CONTROLLER_GPU_VERIFIED',
        originalCases=['P88-02-C1', 'P88-02-C3', 'P88-02-C4'], nativeWindows=2, controllerSamples=observations,
        oldControlShadowWindows=2, rustTests=tests, dependencyGuardCases=4,
        receipts=dict(baseline=str(BASE/'run-sqzcp7q7/result.json'), firstActorFailure=str(BASE/'run-ku0x9i81/result.json'), secondActorFailure=str(BASE/'run-sqje0bke/result.json'),
            current=args.current, shadow=args.shadow, guard=args.guard),
        preservedFailures=['Old executable rejects control/6 in both windows.', 'Actor v1 conflates control owner and runtime session: 1/2, retained.',
            'Actor v2 incorrectly equates project revision with derived execution revision: 1/2, retained. Standalone v3 checks against the actual zero-Tick admitted runtime reference.',
            'Initial Rust check failed on Debug/exhaustive event handling; fixed before real tests.',
            'Initial protocol test filter ran zero tests; rejected as evidence and replaced by explicit 12-test filter.',
            'First guard ran during three source edits: four cases passed but source drift correctly failed; stable rerun passes.'],
        verification='Actual two-stage compute; off/on exact native vertex bytes and work parity for full and selected actor updates; held request waits for changed work; catalog/source replacement, expiry, unsupported timestamps, late callback and device loss controls. Ordinary owned requests verify runtime identity and resource hashes, existing main/shadow/decode/audio and witnessed shutdown.',
        limits=['Native protocol only: host/Studio/MCP delivery NOT_IMPLEMENTED.',
            'Source Tick denotes computation input, not displayed/published frame. Invalid candidate publication remains governed by existing residency validation.',
            'GPU uploads, other animation, queue waits, rendering/presentation/compositor/scanout and complete frame qualification excluded.',
            'No numeric performance or memory qualification, no budget relaxation; formal 33/48 and dependencies unchanged; second physical audio output deferred.',
            'R16 observer matrix remains evidence for its frozen application/source era; this native change does not inherit current-source full-suite qualification.'],
        hashes=bindings, qualification='NOT_RUN', formalAdmission=False)
    output.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(path=str(output), sha256=sha(output), bindings=len(bindings), status=value['status'])))

if __name__ == '__main__':
    main()
