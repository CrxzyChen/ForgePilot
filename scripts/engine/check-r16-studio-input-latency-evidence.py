"""Audit current Studio input captures, including failed budget classification."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-studio-input-latency-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-studio-input-latency-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Integrity and exact classification of nine ordinary Workbench input runs; audit PASS does not override measured budget failures.',
          'cases': [], 'hashes': {}, 'measurements': []}


def digest(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def pixels(p, sample):
    with Image.open(p) as image:
        assert image.size == (sample['width'], sample['height'])
        rgba = image.convert('RGBA')
        assert rgba.getchannel('A').getextrema() == (255, 255)
        bgra = rgba.tobytes('raw', 'BGRA')
    assert hashlib.sha256(bgra).hexdigest() == sample['sha256']
    assert sample['completedAt'] >= sample['startedAt']
    return bgra


try:
    receipt = json.loads(source.read_text(encoding='utf-8'))
    assert not receipt['changedInputs'] and not receipt['skips'] and len(receipt['cases']) == 10
    assert receipt['cases'][0]['status'] == 'PASS'
    report['hashes'] = {**receipt['hashes'], **receipt['artifactHashes']}
    for p, h in report['hashes'].items():
        assert digest(p) == h, 'CHANGED_SOURCE_OR_ARTIFACT: ' + p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    build = Path(receipt['cases'][0]['details']['buildRoot'])
    root = build.parent.parent.parent
    assert root.name.startswith('run-')
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf-8'))
    assert json.loads((root / 'hardware.json').read_text())['id'] == contract['reference']['id']
    report['cases'].append({'id': 'current-build-native-source-fixtures-and-all-raw-artifact-hashes', 'status': 'PASS'})
    identities, tokens, failed, retirement_unmeasured = set(), set(), 0, 0
    for matrix_index, (dpi, repetition) in enumerate((d, r) for d in [1, 1.5, 2] for r in range(3)):
        directory = root / ('dpi-' + str(dpi) + '-rep-' + str(repetition))
        raw = json.loads((directory / 'result.json').read_text(encoding='utf-8'))
        process = json.loads((directory / 'process.json').read_text(encoding='utf-8'))
        assert raw['dpi'] == dpi and raw['repetition'] == repetition and raw['qualification'] == 'NOT_RUN'
        assert not raw['errors'] and not raw['gameplay'] and len(raw['actions']) == 20
        assert raw['initial']['dpi'] == dpi and raw['initial']['viewport'] == [1280, 720]
        assert raw['initial']['nodes'] == 24 and raw['initial']['tick'] >= 120
        for tree in [raw['liveTree']] + ([raw['closedTree']] if 'closedTree' in raw else []):
            assert tree['version'] == 'owned-process-tree/2'
            assert tree['status'] == 'MEASURED' and not tree['uncertainAncestry'] and all(p['status'] == 'MEASURED' for p in tree['processes'])
            by_pid = {p['pid']: p for p in tree['processes']}
            for p in tree['processes']:
                assert p['snapshotBirth'] == p['birthFileTime100ns']
                if p['pid'] != tree['rootPid']:
                    assert p['parent'] in by_pid and int(p['snapshotBirth']) >= int(by_pid[p['parent']]['snapshotBirth'])
            for p in tree['rejectedAncestry']:
                assert p['reason'] == 'PARENT_PID_REUSED' and int(p['snapshotBirth']) < int(p['parentSnapshotBirth'])
                assert p['pid'] not in by_pid
        identity = (raw['liveTree']['rootPid'], raw['liveTree']['rootBirth'])
        identities.add(identity)
        native = [p for p in raw['liveTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]
        assert len(native) >= 2
        if 'closedTree' in raw:
            assert identity == (raw['closedTree']['rootPid'], raw['closedTree']['rootBirth'])
            assert all(not any((p['pid'], p['birthFileTime100ns']) == (q['pid'], q['birthFileTime100ns']) for q in raw['closedTree']['processes']) for p in native)
        else:
            assert 'Command failed: python' in raw['failure'] and 'owned-process-tree.py' in raw['failure']
            retirement_unmeasured += 1
        metrics = raw['fontMetrics']
        assert metrics['dpi'] == dpi and metrics['normalization'] == 100 / (metrics['ascent'] + metrics['descent'])
        assert metrics['size'] == json.loads((directory / 'project/ui/main.ui.json').read_text(encoding='utf-8'))['nodes'][3]['text_style']['size']
        prefix = sum(metrics['prefix'])
        assert 16 <= prefix / dpi <= 32
        lower = math.floor(prefix - max(math.ceil(n) for n in metrics['digitLeft']) - 1)
        assert lower == raw['digitStartColumn']
        baseline = pixels(raw['baseline']['png'], raw['baseline'])
        assert baseline == pixels(raw['baselineComparison']['png'], raw['baselineComparison'])
        assert len(raw['treeAttempts']) >= 2
        successful_trees = []
        for attempt in raw['treeAttempts']:
            assert attempt['attempt'] in [0, 1, 2]
            if not attempt['error']:
                value = json.loads(attempt['stdout'])
                assert value['status'] == 'MEASURED'
                successful_trees.append(value)
        assert successful_trees == [raw['liveTree'], raw['closedTree']]
        previous_end = raw['baseline']['completedAt']
        values, capture_times, wait_times = [], [], []
        for phase in ['setup'] + ['action-' + str(i + 1) for i in range(20)]:
            inputs = [row for row in raw['inputs'] if row['phase'] == phase]
            assert len(inputs) == 2
            for i, entry in enumerate(inputs):
                assert entry['reply']['ok'] and entry['reply']['value']['routed'] == {'consumed': True, 'activated': None if i == 0 else 'row-000'}
                assert entry['completedAt'] >= entry['startedAt']
                token = entry['args'][2]['token']
                assert entry['reply']['value']['publication']['token'] == token
                tokens.add(token)
            assert inputs[1]['args'][2]['event']['type'] in ['pointer_up', 'key_up']
        for index, action in enumerate(raw['actions']):
            assert action['id'] == index + 1 and action['kind'] == ['pointer', 'enter', 'space'][index % 3]
            assert action['expectedText'] == '\u89e6\u53d1' + str(index + 2)
            assert action['before']['text'] == '\u89e6\u53d1' + str(index + 1)
            assert action['after']['text'] == action['expectedText'] and action['after']['tick'] >= action['before']['tick'] + 4
            assert not action['before']['errors'] and not action['after']['errors']
            assert action['before']['audio']['starts'] == 32 and action['before']['audio']['stops'] == 0 and action['before']['audio']['decodes'] == 4
            assert action['before']['audio']['liveCursors'] == 32
            assert action['previousBgraSha256'] == hashlib.sha256(baseline).hexdigest()
            assert action['startedAt'] > previous_end
            inputs = [row for row in raw['inputs'] if row['phase'] == action['phase']]
            assert inputs == action['inputs']
            assert action['startedAt'] <= inputs[0]['startedAt'] <= inputs[0]['completedAt'] <= inputs[1]['startedAt'] <= inputs[1]['completedAt']
            attempt_end = action['startedAt']
            for attempt_index, sample in enumerate(action['attempts']):
                assert attempt_end <= sample['startedAt'] <= sample['completedAt']
                bgra = pixels(sample['png'], sample)
                changes = [p for p in range(len(bgra) // 4) if bgra[p * 4:p * 4 + 4] != baseline[p * 4:p * 4 + 4]]
                columns = sorted({p % sample['width'] for p in changes})
                assert len(changes) == sample['changedPixels'] and columns == sample['changedColumns']
                if attempt_index < len(action['attempts']) - 1:
                    assert len(changes) < 4
                else:
                    assert len(changes) >= 4 and all(lower <= c < sample['width'] - round(8 * dpi) for c in columns)
                attempt_end = sample['completedAt']
            accepted = action['acceptedCapture']
            assert accepted == action['attempts'][-1]
            observed = pixels(action['acceptedPng'], accepted)
            stable = pixels(action['stableCapture']['png'], action['stableCapture'])
            assert observed == stable
            assert action['stableCapture']['startedAt'] > accepted['completedAt']
            elapsed = accepted['completedAt'] - action['startedAt']
            assert elapsed == action['upperBoundMs'] and 0 < elapsed < 2000
            values.append(elapsed)
            capture_times.append(accepted['completedAt'] - accepted['startedAt'])
            wait_times.append(accepted['startedAt'] - action['startedAt'])
            baseline = stable
            previous_end = action['stableCapture']['completedAt']
        for name in ['initialPanel', 'finalPanel']:
            pixels(raw[name]['png'], raw[name])
        assert raw['final']['text'] == '\u89e6\u53d121'
        assert raw['retiredAudio'] == {'starts': 32, 'stops': 32, 'decodes': 4, 'contexts': [], 'liveCursors': 0}
        assert raw['closed']['ok'] and raw['closed']['value'] is None
        p95 = sorted(values)[18]
        assert p95 == raw['p95UpperBoundMs']
        passed = p95 <= contract['budgets']['inputToComposedPixelP95Ms']
        completed = passed and 'closedTree' in raw
        case = receipt['cases'][matrix_index + 1]
        assert case['status'] == raw['status'] == ('PASS' if completed else 'FAIL')
        assert process['exit'] == (0 if completed else 1)
        if not completed:
            if 'closedTree' in raw:
                assert 'INPUT_COMPOSED_PIXEL_UPPER_BOUND_NOT_PROVEN_WITHIN100MS' in raw['failure']
            failed += 1
        report['measurements'].append({'dpi': dpi, 'repetition': repetition, 'p95UpperBoundMs': p95, 'maximumUpperBoundMs': max(values),
                                       'captureReadbackP95Ms': sorted(capture_times)[18], 'dispatchToCaptureStartP95Ms': sorted(wait_times)[18],
                                       'inputBudget': 'PASS' if passed else 'FAIL',
                                       'nativeRetirement': 'MEASURED' if 'closedTree' in raw else 'NOT_RUN'})
    assert len(identities) == len(tokens) == 9
    assert len(receipt['failures']) == failed and receipt['status'] == ('FAIL' if failed else 'PASS')
    report['cases'].append({'id': 'nine-unique-processes-tokens180-ordinary-inputs-and-authoritative-effects', 'status': 'PASS'})
    report['cases'].append({'id': 'all-attempt-PNGs-font-derived-boundary-stable-pixels-and-raw100ms-classification', 'status': 'PASS',
                            'budgetPasses': sum(m['inputBudget'] == 'PASS' for m in report['measurements']),
                            'budgetFailures': sum(m['inputBudget'] == 'FAIL' for m in report['measurements']),
                            'timingComponents': 'Independent P95 components are not additive; no overhead subtraction.'})
    report['cases'].append({'id': 'native-child-retirement-classification-and32audio-source-stops-per-run', 'status': 'PASS',
                            'nativeRetirementMeasured': 9 - retirement_unmeasured, 'nativeRetirementNotRun': retirement_unmeasured, 'endpointSignal': 'NOT_RUN'})
    git_baseline_path = Path('artifacts/engine-functional/R16/workspace-git-scope-baseline/run-gCSCAj/result.json')
    git_baseline = json.loads(git_baseline_path.read_text(encoding='utf-8'))
    git_source = Path('studio/workspace/workspace-git-status.ts').resolve()
    git_original = next(p for p in git_baseline['hashes'] if Path(p).resolve() == git_source)
    git_snapshot = git_baseline_path.parent / git_baseline['sourceSnapshots'][git_original]
    assert digest(git_snapshot) == git_baseline['hashes'][git_original]
    report['hashes'][str(git_baseline_path)] = digest(git_baseline_path)
    report['hashes'][str(git_snapshot)] = digest(git_snapshot)
    observer_baseline_path = Path('artifacts/engine-functional/r16-owned-process-tree-identity/run-nqgdz96x/result.json')
    observer_baseline = json.loads(observer_baseline_path.read_text())
    observer_source = Path('scripts/engine/owned-process-tree.py').resolve()
    observer_snapshot = Path(observer_baseline['sourceSnapshot'])
    assert digest(observer_snapshot) == next(h for p, h in observer_baseline['hashes'].items() if Path(p).resolve() == observer_source)
    report['hashes'][str(observer_baseline_path)] = digest(observer_baseline_path)
    report['hashes'][str(observer_snapshot)] = digest(observer_snapshot)
    common = Path('artifacts/engine-functional/r16-studio-input-latency/run-Cz52C9')
    for name, snapshot, error in [('run-TPWBun', Path('artifacts/engine-functional/r16-studio-input-latency/run-3RNpPT/probe-before-debugger-reuse-fix.mjs'), 'Debugger is already attached'),
                                  ('run-kIifn9', common / 'probe-before-font-boundary-fix.mjs', 'NON_DIGIT_OR_BACKGROUND_CHANGE')]:
        path = Path('artifacts/engine-functional/R16/studio-input-latency') / name / 'result.json'
        historical = json.loads(path.read_text(encoding='utf-8'))
        assert historical['status'] == 'FAIL' and len(historical['failures']) == 9 and not historical['changedInputs']
        assert historical['cases'][0]['status'] == 'PASS' and all(error in c['error'] for c in historical['cases'][1:])
        mapping = {Path('scripts/engine/r16-studio-input-latency-probe.mjs').resolve(): snapshot,
                   Path('scripts/engine/check-r16-studio-input-latency.ts').resolve(): common / 'runner-before-identity-observer.ts',
                   Path('docs/testing/R16-STUDIO-INPUT-LATENCY.json').resolve(): common / 'contract-before-font-boundary-fix.json',
                   git_source: git_snapshot, observer_source: observer_snapshot}
        for p, h in {**historical['hashes'], **historical['artifactHashes']}.items():
            actual = mapping.get(Path(p).resolve(), Path(p))
            assert digest(actual) == h, 'HISTORICAL_INPUT_CHANGED: ' + str(actual)
            report['hashes'][str(actual)] = h
        report['hashes'][str(path)] = digest(path)
    report['cases'].append({'id': 'eighteen-original-premeasurement-failures-and-source-contract-snapshots-preserved', 'status': 'PASS'})
    cdp_path = Path('artifacts/engine-functional/R16/studio-input-latency/run-txTC2R/result.json')
    cdp = json.loads(cdp_path.read_text(encoding='utf-8'))
    assert cdp['status'] == 'FAIL' and len(cdp['failures']) == 9 and not cdp['changedInputs']
    cdp_root = Path('artifacts/engine-functional/r16-studio-input-latency/run-bXlduG')
    mapping = {Path('scripts/engine/r16-studio-input-latency-probe.mjs').resolve(): cdp_root / 'probe-before-native-capture.mjs',
               Path('docs/testing/R16-STUDIO-INPUT-LATENCY.json').resolve(): cdp_root / 'contract-before-native-capture.json',
               git_source: git_snapshot, observer_source: observer_snapshot}
    for p, h in {**cdp['hashes'], **cdp['artifactHashes']}.items():
        actual = mapping.get(Path(p).resolve(), Path(p))
        assert digest(actual) == h, 'CDP_BASELINE_CHANGED: ' + str(actual)
        report['hashes'][str(actual)] = h
    report['hashes'][str(cdp_path)] = digest(cdp_path)
    cdp_values = []
    for p in sorted(cdp_root.glob('dpi-*/result.json')):
        value = json.loads(p.read_text(encoding='utf-8'))
        assert len(value['actions']) == 20
        p95 = sorted(a['acceptedCapture']['completedAt'] - a['startedAt'] for a in value['actions'])[18]
        assert p95 == value['p95UpperBoundMs'] > 100
        cdp_values.append({'dpi': value['dpi'], 'repetition': value['repetition'], 'p95UpperBoundMs': p95})
    assert len(cdp_values) == 9
    cdp_audit = Path('artifacts/engine-functional/r16-studio-input-latency-evidence/run-oww9g6ea/result.json')
    audit = json.loads(cdp_audit.read_text(encoding='utf-8'))
    assert audit['status'] == 'PASS' and len(audit['cases']) == 5
    script = Path('scripts/engine/check-r16-studio-input-latency-evidence.py').resolve()
    expected = next(h for p, h in audit['hashes'].items() if Path(p).resolve() == script)
    audit_snapshot = cdp_audit.parent / 'audit-source.py'
    assert digest(audit_snapshot) == expected
    report['hashes'][str(cdp_audit)] = digest(cdp_audit)
    report['hashes'][str(audit_snapshot)] = expected
    report['cases'].append({'id': 'all-nine-CDP100ms-failures-and-independent-audit-preserved-with-exact-source-snapshots',
                            'status': 'PASS', 'originalMeasurements': cdp_values})
    original_native_path = Path('artifacts/engine-functional/R16/studio-input-latency/run-2LlRT2/result.json')
    original_native = json.loads(original_native_path.read_text(encoding='utf-8'))
    assert original_native['status'] == 'FAIL' and len(original_native['failures']) == 2 and not original_native['changedInputs']
    for p, h in {**original_native['hashes'], **original_native['artifactHashes']}.items():
        actual = {git_source: git_snapshot, observer_source: observer_snapshot}.get(Path(p).resolve(), Path(p))
        assert digest(actual) == h, 'ORIGINAL_NATIVE_CAPTURE_CHANGED: ' + str(actual)
        report['hashes'][str(actual)] = h
    report['hashes'][str(original_native_path)] = digest(original_native_path)
    original_audit = Path('artifacts/engine-functional/r16-studio-input-latency-evidence/run-8bnic9ol/result.json')
    audit = json.loads(original_audit.read_text(encoding='utf-8'))
    assert audit['status'] == 'PASS' and len(audit['cases']) == 6
    audit_source = original_audit.parent / 'audit-before-git-scope.py'
    expected = next(h for p, h in audit['hashes'].items() if Path(p).resolve() == Path(__file__).resolve())
    assert digest(audit_source) == expected
    report['hashes'][str(original_audit)] = digest(original_audit)
    report['hashes'][str(audit_source)] = expected
    report['cases'].append({'id': 'original-seven-pass-two-fail-native-capture-matrix-preserved-before-product-Git-scope-fix',
                            'status': 'PASS', 'originalAudit': str(original_audit)})
    unavailable_path = Path('artifacts/engine-functional/R16/studio-input-latency/run-APi3su/result.json')
    unavailable = json.loads(unavailable_path.read_text())
    assert unavailable['status'] == 'FAIL' and len(unavailable['failures']) == 1 and not unavailable['changedInputs']
    for p, h in {**unavailable['hashes'], **unavailable['artifactHashes']}.items():
        actual = observer_snapshot if Path(p).resolve() == observer_source else Path(p)
        assert digest(actual) == h, 'PRE_BIRTH_CHECK_INPUT_CHANGED: ' + str(actual)
        report['hashes'][str(actual)] = h
    report['hashes'][str(unavailable_path)] = digest(unavailable_path)
    for index, case in enumerate(unavailable['cases'][1:]):
        if index == 6:
            assert case['status'] == 'FAIL' and 'OWNED_PROCESS_TREE_UNAVAILABLE_AFTER_THREE_RECORDED_ATTEMPTS' in case['error']
        else:
            assert case['status'] == 'PASS' and case['details']['actions'] == 20 and case['details']['p95UpperBoundMs'] <= 100
    identity_checks = Path('artifacts/engine-functional/r16-owned-process-tree-identity-checks/run-yenl8rb2/result.json')
    identity_result = json.loads(identity_checks.read_text())
    assert identity_result['status'] == 'PASS' and len(identity_result['cases']) == 4
    for p, h in identity_result['hashes'].items():
        assert digest(p) == h, 'IDENTITY_CHECK_INPUT_CHANGED: ' + p
        report['hashes'][p] = h
    report['hashes'][str(identity_checks)] = digest(identity_checks)
    report['cases'].append({'id': 'prior-eight-valid-input-windows-one-unavailable-PID-reuse-window-and-current-four-identity-checks',
                            'status': 'PASS', 'priorInputSamples': 160, 'priorUnmeasuredWindows': 1})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
