"""Audit idle control scheduling and full PID/birth RSS; never subtract its RSS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


gate_path = Path(sys.argv[1])
gate = read(gate_path)
contract_path = Path('docs/testing/R16-IDLE-SHELL-DPI-CONTROL.json')
contract = read(contract_path)
source_path = Path(contract['sourceGate'])
source = read(source_path)
root = Path(gate['cases'][0]['details']['output'])
source_root = Path(source['cases'][0]['details']['receipt']).parent
base = Path('artifacts/engine-functional/r16-idle-shell-dpi-control')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
cases = []
inputs = [Path(__file__), gate_path, source_path, contract_path]
comparison = {}


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def closure():
    bindings = 0
    for report in [gate, source]:
        assert not report['changedInputs'] and not report['skips']
        for path, digest in (report['hashes'] | report['artifactHashes']).items():
            assert sha(path) == digest, path
            bindings += 1
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert source['status'] == 'FAIL'
    assert [c['status'] for c in source['cases']] == ['PASS', 'FAIL']
    raw = read(root / 'control-result.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == 30 and raw['captures'] == 3600
    assert raw['versions'] == read(source_root / 'workbench-result.json')['versions']
    assert not [e for e in raw['consoleErrors'] if e['level'] >= 3]
    return {'bindings': bindings, 'sameElectronVersions': True, 'originalGameFailurePreserved': True}


check('current-source-build-artifact-closure-and-original-failure', closure)


def scheduling():
    cycles, original = read(root / 'cycles.json'), read(source_root / 'cycles.json')
    schedule = read(root / 'schedule.json')
    assert len(cycles) == len(original) == len(schedule) == 30
    late = []
    elapsed, requested = 0, 0
    for i, (c, src, plan) in enumerate(zip(cycles, original, schedule)):
        assert c == read(root / f'cycle-{i}.json')
        assert c['cycle'] == plan['cycle'] == src['cycle'] == i
        assert c['sourceMinimumMs'] == plan['minimumRoundMs'] == src['totalMs']
        assert c['completedAt'] - c['startedAt'] >= src['totalMs']
        elapsed += c['completedAt'] - c['startedAt']
        requested += src['totalMs']
        assert len(c['frames']) == len(plan['frames']) == len(src['frames']) == 120
        assert len(c['bounds']) == 2
        for b, frame in zip(c['bounds'], [0, 60]):
            dpi = [1, 1.5, 2][(i + (frame >= 60)) % 3]
            assert b['frame'] == frame and b['dpi'] == dpi
            assert b['contentBounds']['width'] == 2000 * dpi and b['contentBounds']['height'] == 1600 * dpi
        for j, (f, p, old) in enumerate(zip(c['frames'], plan['frames'], src['frames'])):
            dpi = [1, 1.5, 2][(i + (j >= 60)) % 3]
            assert f['frame'] == p['frame'] == old['frame'] == j
            assert f['dpi'] == p['dpi'] == old['dpi'] == dpi
            assert p['minimumOffsetMs'] == old['completedAt'] - src['frames'][0]['completedAt']
            assert f['deadline'] == c['startedAt'] + p['minimumOffsetMs']
            assert f['completedAt'] >= f['captureStarted'] >= f['deadline']
            assert f['physical'] == [200 * dpi, 24 * dpi]
            assert len(f['sha256']) == 64
            late.append(f['captureStarted'] - f['deadline'])
        last = root / f'cycle-{i}-shell.png'
        assert sha(last) == c['frames'][-1]['sha256']
        png = last.read_bytes()
        assert list((int.from_bytes(png[16:20], 'big'), int.from_bytes(png[20:24], 'big'))) == c['frames'][-1]['physical']
        for s in [c['before'], c['after']]:
            assert s['workbench'] and not s['gameUI']
            assert s['runtime'] is None or s['runtime']['status'] != 'running'
    return {'rounds': 30, 'captures': 3600, 'sourceMinimumTotalMs': requested,
            'actualRoundTotalMs': elapsed, 'maximumCaptureDeadlineLatenessMs': max(late),
            'limits': 'Minimum scheduling deadlines, not exact event-duration replay. Shell top-left captures differ from changing game rows.'}


check('original-frame-deadlines-DPI-content-geometry-and-idle-state', scheduling)


def processes():
    observations, cycles = read(root / 'process-observations.json'), read(root / 'cycles.json')
    assert len(observations) == 61
    identities, by_label, attempts = set(), {}, 0
    for i, row in enumerate(observations):
        assert row['observation'] == i and row['label'] not in by_label
        assert 1 <= len(row['attempts']) <= 3
        assert all(a['error'] for a in row['attempts'][:-1]) and not row['attempts'][-1]['error']
        for j, sample in enumerate(row['attempts']):
            assert sample['attempt'] == j and sample['completedAt'] >= sample['startedAt']
            assert read(root / f'process-observation-{i}-{j}.json') == {'observation': i, 'label': row['label'], 'sample': sample}
            attempts += 1
        tree = json.loads(row['attempts'][-1]['stdout'])
        assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
        identities.add((tree['rootPid'], tree['rootBirth']))
        nodes = {p['pid']: p for p in tree['processes']}
        assert len(nodes) == len(tree['processes'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in nodes.values())
        assert tree['privateBytes'] == sum(p['privateBytes'] for p in nodes.values())
        for p in nodes.values():
            assert p['status'] == 'MEASURED' and p['snapshotBirth'] == p['birthFileTime100ns']
            if p['pid'] != tree['rootPid']:
                assert int(p['birthFileTime100ns']) >= int(nodes[p['parent']]['birthFileTime100ns'])
            assert p['name'].lower() not in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']
        by_label[row['label']] = tree
    assert len(identities) == 1
    for i, c in enumerate(cycles):
        assert c['beforeEndTree'] == by_label[f'before-end-{i}']
        assert c['afterEndTree'] == by_label[f'after-end-{i}']
    return {'boundaries': 61, 'attempts': attempts, 'parent': list(identities)[0], 'nativeRuntimeAbsentAtEveryBoundary': True}


check('complete-birth-validated-process-trees-and-raw-attempts', processes)


def series(cycles, tree_key, metric_key, memory_key):
    baseline = {(p['pid'], p['birthFileTime100ns']): p for p in cycles[0][tree_key]['processes']}
    known_roles = {}
    rows = []
    for c in cycles:
        current = {(p['pid'], p['birthFileTime100ns']): p for p in c[tree_key]['processes']}
        metrics = {m['pid']: m for m in c[metric_key]}
        for key, p in current.items():
            metric = metrics.get(key[0])
            if metric:
                assert abs((int(key[1]) - 116444736000000000) / 10000 - metric['creationTime']) < 0.01
                known_roles[key] = metric['type']
        roles = {}
        for key in baseline.keys() | current.keys():
            role = known_roles.get(key, 'UNKNOWN')
            delta = (current.get(key, {}).get('rssBytes', 0) - baseline.get(key, {}).get('rssBytes', 0)) / 1048576
            roles[role] = roles.get(role, 0) + delta
        growth = (c[tree_key]['rssBytes'] - cycles[0][tree_key]['rssBytes']) / 1048576
        assert abs(sum(roles.values()) - growth) < 1e-9
        rows.append({'cycle': c['cycle'], 'growthMiB': growth, 'roleGrowthMiB': roles,
                     'mainHeapTotalMiB': c[memory_key]['heapTotal'] / 1048576,
                     'mainHeapUsedMiB': c[memory_key]['heapUsed'] / 1048576})
    return {'peak': max(rows, key=lambda r: r['growthMiB']), 'last': rows[-1],
            'boundariesOver32MiB': sum(r['growthMiB'] > 32 for r in rows), 'rows': rows}


def compare():
    comparison['idle'] = series(read(root / 'cycles.json'), 'afterEndTree', 'afterEnd', 'mainMemory')
    comparison['game'] = series(read(source_root / 'cycles.json'), 'afterCloseTree', 'afterClose', 'afterCloseMain')
    assert comparison['game']['peak']['growthMiB'] == 121.01171875
    comparison['scope'] = 'Separate first-boundary baselines, descriptive comparison only. No RSS subtraction or adjusted acceptance; no gameplay in control, no claim of equivalent loads or causality.'
    return {mode: {k: v for k, v in value.items() if k != 'rows'} for mode, value in comparison.items() if isinstance(value, dict)}


check('separate-complete-growth-series-and-role-accounting', compare)
comparison_path = out / 'comparison.json'
comparison_path.write_text(json.dumps(comparison, indent=2) + '\n', encoding='utf8')
report = {'identity': contract['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'scope': 'Control integrity and descriptive comparison; original game memory FAIL remains.',
          'cases': cases, 'hashes': {str(p): sha(p) for p in inputs},
          'artifactHashes': {str(comparison_path): sha(comparison_path)}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
