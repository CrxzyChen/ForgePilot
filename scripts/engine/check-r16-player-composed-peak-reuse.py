"""Recheck recorded single-process peaks against exact current Player inputs."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-player-composed-peak-reuse'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
bindings, cache, cases, groups, drift = {}, {}, [], {}, []


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    actual = sha(path)
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual


def read(path):
    bind(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def strict(path):
    receipt = read(path)
    assert receipt['status'] == 'PASS'
    for field in ['failures', 'skips', 'changedInputs']:
        assert receipt.get(field, []) == []
    for field in ['hashes', 'artifactHashes']:
        for p, h in receipt.get(field, {}).items():
            bind(p, h)
    return receipt


def check(name, function):
    try:
        cases.append(dict(id=name, status='PASS', details=function()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))
    print(json.dumps(dict(stage=name, status=cases[-1]['status'])), flush=True)


def inputs():
    admission = strict(sys.argv[1])
    assert len(admission['cases']) == 2
    assert all(c['status'] == 'PASS' for c in admission['cases'])
    allowed = {
        (ROOT / 'studio/runtime-host/adapters/native-runtime-client.ts').resolve():
            'Host-side source precedes Player spawn; exact current native package and executable verified.',
        (ROOT / 'studio/runtime-host/native-session-host.ts').resolve():
            'Host-side source precedes Player spawn; exact current native package and executable verified.',
        (ROOT / 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py').resolve():
            'Different input-journey observer, outside this recorded process-memory collector; no reuse of its assertions.',
    }
    prior_audits = {
        'composed100': 'artifacts/engine-functional/r16-current-player-composed-performance/closure-91p0w866/result.json',
        'composed200': 'artifacts/engine-functional/r16-player-composed-performance-dpi200-evidence/run-9tsnscoe/result.json',
    }
    for case in admission['cases']:
        name = case['id'].removeprefix('current-compiler-exact-').removesuffix('-payload')
        row = case['details']
        assert name in prior_audits and name not in groups
        assert row['exactJsonAndBytes']
        assert (ROOT / row['originalPackage']).read_bytes() == (ROOT / row['currentPackage']).read_bytes()
        assert sha('target/release/ai-game-player.exe') == row['nativeBinarySha256']
        gate = read(row['originalGate']); audit = read(prior_audits[name])
        assert gate['status'] == 'PASS' and len(gate['cases']) == 3
        assert all(c['status'] == 'PASS' for c in gate['cases'])
        assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
        for receipt in [gate, audit]:
            for field in ['hashes', 'artifactHashes']:
                for p, h in receipt.get(field, {}).items():
                    path = (ROOT / p).resolve()
                    if sha(path) == h:
                        bind(path, h)
                    else:
                        assert field == 'hashes' and path in allowed, str(path)
                        bind(path)
                        drift.append(dict(group=name, path=str(path), original=h,
                                          current=sha(path), scope=allowed[path]))
        if name == 'composed100':
            assert audit['originalAuditStatus'] == 'FAIL'
            assert len(audit['completedCurrentCases']) == 7
            assert all(c['status'] == 'PASS' for c in audit['completedCurrentCases'])
        else:
            assert audit['status'] == 'PASS' and len(audit['cases']) == 9
            assert all(c['status'] == 'PASS' for c in audit['cases'])
        artifacts = {(ROOT / p).resolve() for p in gate['artifactHashes']}
        hardware = next(p for p in artifacts if p.name == 'hardware.json')
        groups[name] = dict(gate=gate, root=hardware.parent, hardware=read(hardware), artifacts=artifacts)
    assert set(groups) == set(prior_audits)
    return dict(exactPackages=2, recordedParents=6, changedBindings=drift,
                scope='Recorded Player process counters only; historical aggregate receipts retain their statuses.')


def raw_peaks():
    assert len(groups) == 2
    identities, rows = set(), []
    for name, group in groups.items():
        for case in group['gate']['cases']:
            measurement = case['details']
            path = group['root'] / f"raw-{measurement['repetition']}.json"
            assert path in group['artifacts']
            raw = read(path); identity = raw['identity']
            assert identity == measurement['identity']
            owner = (identity['pid'], identity['startUtcTicks'])
            assert owner not in identities; identities.add(owner)
            observations = sorted(raw['observations'], key=lambda o: o['requested']['frame'])
            assert [o['requested']['frame'] for o in observations] == [160, 400, 640, 880, 1200]
            points = []
            for observation in observations:
                assert 'error' not in observation
                os = observation['os']; summary = observation['summary']
                assert os['version'] == 'owned-window-os-observation/1'
                assert len(os['processes']) == 1
                p = os['processes'][0]
                assert all(p[k] == identity[k] for k in ['pid', 'startUtcTicks', 'role'])
                assert p['status'] == summary['processStatus'] == 'MEASURED'
                assert int(identity['startUtcTicks']) <= int(p['observedUtcBefore']) <= int(p['observedUtcAfter'])
                for key in ['rssBytes', 'peakRssBytes', 'privateBytes', 'cpuMs']:
                    assert isinstance(p[key], (int, float)) and math.isfinite(p[key]) and p[key] >= 0
                assert p['peakRssBytes'] >= p['rssBytes']
                assert summary['peakRssUpperBoundBytes'] == p['peakRssBytes']
                assert summary['rssBytes'] == p['rssBytes'] and summary['cpuMs'] == p['cpuMs']
                points.append(p)
            assert all(a['peakRssBytes'] <= b['peakRssBytes'] for a, b in zip(points, points[1:]))
            peak = max(p['peakRssBytes'] for p in points) / 1048576
            growth = max(p['rssBytes'] - points[0]['rssBytes'] for p in points) / 1048576
            assert peak == measurement['values']['playerPeakRssMiB'] <= measurement['limits']['playerPeakRssMiB']
            assert growth == measurement['values']['warmRssGrowthMiB'] <= measurement['limits']['warmRssGrowthMiB']
            assert measurement['dpi'] == (1 if name == 'composed100' else 2)
            assert measurement['afterExit']['processes'][0]['status'] == 'NOT_RUN'
            assert 'rssBytes' not in measurement['afterExit']['processes'][0]
            rows.append(dict(group=name, repetition=measurement['repetition'], identity=identity,
                             peakMiB=peak, warmGrowthMiB=growth, firstPeakMiB=points[0]['peakRssBytes'] / 1048576,
                             finalCounterUtc=points[-1]['observedUtcAfter']))
    return dict(parents=len(identities), rawSamples=30, rows=rows,
                scope='One PID per observation: OS lifetime working-set peak from launch through the last counter, including startup. Excludes later close, unobserved children and physical GPU residency.')


def environment_and_limits():
    current = strict(sys.argv[2])
    hardware_path = next(p for p in current['artifactHashes'] if p.endswith('hardware.json'))
    hardware = read(hardware_path)
    for group in groups.values():
        assert group['hardware'] == hardware
    return dict(reference=hardware['id'], scope='Recorded OS/CPU/GPU/driver/power details match the new runtime collection. No new window or acoustic qualification.',
                coldReady='firstSubmittedUnixMsUpper is submitted-frame timing, not first composed-pixel readiness; no cold visible-frame PASS is inferred.',
                decision='Reuse the six recorded single-process peak measurements for the unchanged executable and exact admitted packages. Do not launch duplicate peak-only windows. Actual150%, window observation equivalence, close-window peak and remaining original gates stay pending.')


bind(__file__)
check('current-admission-and-unchanged-recorded-counter-inputs', inputs)
check('six-original-process-peaks-recomputed-from-thirty-raw-samples', raw_peaks)
check('reference-hardware-match-and-cold-window-scope', environment_and_limits)
report = dict(identity='r16-player-composed-peak-reuse/1',
              status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
              qualification='NOT_RUN', cases=cases, hashes=bindings,
              scope='Existing process peak evidence applicability only. No new measurement or complete R16 acceptance.')
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=report['status'], path=str(out / 'result.json'))), flush=True)
sys.exit(0 if report['status'] == 'PASS' else 1)
