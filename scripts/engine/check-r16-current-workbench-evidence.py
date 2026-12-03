"""Current journey coverage with historical source-closure failures preserved."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-current-workbench-journeys'))
bindings, cases = {}, []


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = ROOT / path
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf-8'))


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def closure(path):
    value = read(path)
    for key in ['hashes', 'artifactHashes']:
        for source, expected in value.get(key, {}).items():
            actual = sha(ROOT / source)
            assert actual == expected, source
            bindings[str(ROOT / source)] = actual
    return value


config = read(sys.argv[1])


def runner_changes():
    manifest = read(config['before'])
    for name, entry in manifest['files'].items():
        assert sha(entry['snapshot']) == entry['sha256'], name
        bindings[entry['snapshot']] = entry['sha256']
        before = Path(entry['snapshot']).read_text(encoding='utf-8')
        current = (ROOT / name).read_text(encoding='utf-8')
        if name.endswith('.ts'):
            expected = before.replace(
                "const buildReceiptPath = 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';",
                "const buildReceiptPath = process.argv[3] ?? 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';")
            expected = expected.replace(
                "const priorApp = resolve('artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');",
                "const priorApp = resolve(buildReceipt.cases[0].details.appRoot ?? 'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');")
            expected = expected.replace('          fullWorkbench: true,', '          fullWorkbench: true,\n          buildReceipt: buildReceiptPath,')
        else:
            scenes = name.endswith('scenes-evidence.py')
            key = "build_path = " if scenes else "build_path="
            variable = 'receipt' if scenes else 'gate'
            expected = before.replace(key + "'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json'",
                "build_path = " + variable + "['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')")
        assert expected != before and current == expected, name
        bindings[str(ROOT / name)] = sha(ROOT / name)
    return {'files': 6, 'changes': 'Explicit build/appRoot dependency and receipt binding only; all journey/auditor assertions and original case identities unchanged.'}


def current_journeys():
    build = closure(config['composition'])
    assert build['status'] == 'PASS' and not build['changedInputs'] and not build['skips']
    for field in ['releaseRuntimeReceipt', 'releasePlayerReceipt']:
        release = closure(build['cases'][0]['details'][field])
        assert release['status'] == 'PASS' and len(release['cases']) == 1
    parents, rows, count = set(), [], 0
    for family, paths in config['journeys'].items():
        dpis = []
        expected = 11 if family == 'scenes' else 9
        for path in paths:
            gate = closure(path)
            assert gate['status'] == 'PASS' and gate['changedInputs'] == [] and gate['skips'] == []
            assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
            details = gate['cases'][0]['details']
            assert details['cases'] == expected and details['buildReceipt'] == config['composition']
            raw = read(details['receipt'])
            assert raw['status'] == 'PASS' and not raw['errors']
            assert len(raw['cases']) == expected and all(c['status'] == 'PASS' for c in raw['cases'])
            if family == 'input':
                assert [row['title'] for row in raw['toolbarClicks']] == ['运行游戏', '停止']
                assert len(raw['inputs']) == 67 and len(raw['gameplay']) == 29
            count += expected
            rows.append({'family': family, 'gate': path, 'cases': expected, 'receipt': details['receipt']})
        audit = closure(config['audits'][family])
        failed = [c for c in audit['cases'] if c['status'] != 'PASS']
        expected_failure = {'input': 'preserved-first-150-percent-wheel-unit-failure',
                            'scenes': 'original-owner-boundary-failure-and-source-preserved'}.get(family)
        assert [c['id'] for c in failed] == ([expected_failure] if expected_failure else [])
        assert audit['status'] == ('FAIL' if expected_failure else 'PASS')
        if failed:
            assert 'native-ui-backend-v2.ts' in failed[0]['error']
        assert len(audit['samples']) == 3
        for sample in audit['samples']:
            dpis.append(sample['dpi'])
            parent = tuple(sample['parent'])
            assert parent not in parents
            parents.add(parent)
        assert sorted(dpis) == [1, 1.5, 2]
    assert count == 87 and len(parents) == 9
    return {'journeyCases': count, 'independentParents': len(parents), 'rows': rows,
            'inputAudit': '4PASS/1historicalFAIL', 'scenesAudit': '7PASS/1historicalFAIL', 'sourceAudit': '4PASS',
            'scope': 'Chromium DPR1/1.5/2 current full Workbench functional journeys; not physical OS focus, performance, RSS, endpoint or fullP85 acceptance.'}


def historical_failures():
    observations = []
    for family, path in config['historicalFailures'].items():
        gate = read(path)
        assert gate['status'] == 'FAIL' and not gate['changedInputs']
        for artifact, expected in gate['artifactHashes'].items():
            assert sha(ROOT / artifact) == expected, artifact
            bindings[str(ROOT / artifact)] = expected
        drift = [p for p, h in gate['hashes'].items() if not (ROOT / p).is_file() or sha(ROOT / p) != h]
        assert drift
        if family == 'input':
            raw = read('artifacts/engine-functional/r16-mixed-workbench-input-trace/run-jdGALx/result.json')
            sent = [s for s in raw['sends'] if s.get('nativeType') == 'wheel']
            received = [r for r in raw['inputs'] if r['args'][2]['event']['type'] == 'wheel']
            assert len(sent) == len(received) == 1 and sent[0]['event']['deltaY'] == -12
            assert received[0]['args'][2]['event']['delta'] == 8
            assert [raw['failureState']['rows'][i]['rect']['height'] for i in [0, -1]] == [16, 8]
        else:
            raw = read('artifacts/engine-functional/r16-mixed-workbench-scenes/run-CXrNox/workbench-result.json')
            assert 'strictly unequal' in raw['failure']
        assert raw['status'] == 'FAIL'
        observations.append({'family': family, 'gate': path, 'status': 'FAIL_PRESERVED',
                             'historicalSourceDrift': drift,
                             'scope': 'Original recorded artifacts verified. Drift is not excused as current complete source closure.'})
    return observations


def startup_observation():
    failed = read(config['startupFailure'])
    assert failed['status'] == 'FAIL' and not failed['changedInputs']
    probe = 'scripts/engine/r16-mixed-workbench-input-probe.mjs'
    snapshot = ROOT / 'artifacts/engine-functional/r16-mixed-workbench-input-trace/run-4IetIY/probe-before-start-observation.mjs'
    assert sha(snapshot) == failed['hashes'][probe]
    bindings[str(snapshot)] = sha(snapshot)
    for artifact, expected in failed['artifactHashes'].items():
        assert sha(ROOT / artifact) == expected, artifact
        bindings[str(ROOT / artifact)] = expected
    raw = read('artifacts/engine-functional/r16-mixed-workbench-input-trace/run-4IetIY/result.json')
    assert raw['status'] == 'FAIL' and raw['cases'] == [] and raw['failureState']['tick'] == 0
    assert 'OBSERVATION_TIMEOUT' in raw['failure']
    # The executable assertions (apart from extra report writes) remain exact.
    before = snapshot.read_text(encoding='utf-8').splitlines()
    current = (ROOT / probe).read_text(encoding='utf-8').splitlines()
    assert [line.strip() for line in before if 'assert' in line] == [line.strip() for line in current if 'assert' in line]
    assert 'i<500' in '\n'.join(current) and 'setTimeout(r,10)' in '\n'.join(current)
    bindings[str(ROOT / probe)] = sha(ROOT / probe)
    return {'failure': config['startupFailure'], 'baseline': 'FAIL_PRESERVED',
            'change': 'Two animationframes after initial resize before single native toolbar click; capture click targets and failure DOM. Original assertions/events/timeouts retained.',
            'limit': 'Passing settled-window runs support this measurement correction; first failure did not record click target, so sole cause is not proven.'}


check('six-runner-and-auditor-dependency-edits-only', runner_changes)
check('current87journeys-nine-parents-and-original-audit-verdicts', current_journeys)
check('historical-failures-and-all-original-artifacts-preserved', historical_failures)
check('first-current-startup-failure-and-observer-correction', startup_observation)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-current-workbench-journeys-evidence/1',
          'status': 'SCOPED_CURRENT_EVIDENCE_PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'cases': cases, 'bindings': bindings}
target = out / 'result.json'
target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(target), 'status': report['status'], 'cases': cases}, ensure_ascii=False))
sys.exit(0 if report['status'] == 'SCOPED_CURRENT_EVIDENCE_PASS' else 1)
