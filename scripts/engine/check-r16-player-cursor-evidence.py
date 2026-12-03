"""Current Player observer evidence; never upgrades ignored or performance cases."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback

base = Path('artifacts/engine-functional/r16-player-cursor-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-player-cursor-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Current ordinary Player semantic controls/output-owner trace and stable endpoint signal; not full R16 qualification.', 'cases': [], 'hashes': {}}
cached = {}


def digest(path):
    key = str(Path(path).resolve())
    if key not in cached:
        cached[key] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    return cached[key]


def read(path):
    report['hashes'][str(path)] = digest(path)
    return json.loads(Path(path).read_text(encoding='utf-8'))


def verify(values):
    for path, expected in values.items():
        assert digest(path) == expected, 'CHANGED_INPUT: ' + path
        report['hashes'][path] = expected


def case(name, work):
    try:
        report['cases'].append({'id': name, 'status': 'PASS', 'details': work()})
    except Exception:
        report['cases'].append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


old_path = 'artifacts/r10-architecture/rust-regression/run-CBhbHA/result.json'
current_path = 'artifacts/r10-architecture/rust-regression/run-dMCzvu/result.json'


def baseline():
    path = 'artifacts/engine-functional/R16/player-audio-cursor-observation-baseline/run-G0BwBD/result.json'
    r = read(path)
    assert r['status'] == 'FAIL' and len(r['cases']) == 2 and len(r['failures']) == 1
    assert r['cases'][0]['status'] == 'PASS' and 'PLAYER_OWNER_CURSOR_TRACE_NOT_EXPOSED' in r['cases'][1]['error']
    verify({str(Path(path).parent / s): r['hashes'][p] for p, s in r['sourceSnapshots'].items()})
    return {'path': path, 'passed': 1, 'failed': 1, 'status': 'FAIL_RETAINED'}


def rust():
    old, current = read(old_path), read(current_path)
    assert current['status'] == 'PASS' and not current['changedInputs']
    verify(current['hashes'])
    verify(current['binaries'])
    cases = lambda r: {(c['target'], c['name']): c['status'] for run in r['runs'] for c in run['cases']}
    before, after = cases(old), cases(current)
    assert len(before) == 985 and len(after) == 991
    assert all(after.get(key) == value for key, value in before.items()), 'ORIGINAL_CASE_CHANGED'
    added = [key for key in after if key not in before]
    assert len(added) == 6 and all(after[key] == 'ok' and 'audio_cursor_trace' in key[1] for key in added)
    assert current['ignored'] == old['ignored'] and len(current['ignored']) == 112
    for run in current['runs']:
        assert run['exit'] == 0 and not run.get('error')
        assert all(not s['failed'] and not s['filtered'] for s in run['summaries'])
        report['hashes'][run['log']] = digest(run['log'])
    return {'path': current_path, 'total': 991, 'passed': 879, 'originalCasesPreserved': 985, 'added': added, 'ignoredUnaccepted': 112}


def original_assertions():
    old = read(old_path)
    path = Path('crates/player/src/native_audio_port_v2_tests.rs')
    content = path.read_text(encoding='utf-8')
    restored, count = re.subn(r'\n#\[test\]\nfn player_audio_cursor_trace_records_only_successfully_admitted_rows\(\) \{.*?\n\}\n', '', content, count=1, flags=re.S)
    expected = next(h for p, h in old['hashes'].items() if p.replace('\\', '/') == path.as_posix())
    assert count == 1 and hashlib.sha256(restored.encode()).hexdigest() == expected
    return {'file': str(path), 'originalBytesAfterRemovingOneAddedTest': expected, 'originalAssertionsUnchanged': True}


def actual():
    receipts = [
        ('artifacts/engine-functional/R16/public-audio-journey-source/run-ZYF774/result.json', 1),
        ('artifacts/engine-functional/R16/player-audio-cursor-journey-capture/run-gXZadI/result.json', 1),
        ('artifacts/engine-functional/r16-player-audio-control-clocks/run-cux5m4u1/result.json', 7),
        ('artifacts/engine-functional/r16-player-audio-signal-analysis/run-622r5wkd/result.json', 15),
    ]
    details = []
    for path, count in receipts:
        r = read(path)
        assert r['status'] == 'PASS' and len(r['cases']) == count and all(c['status'] == 'PASS' for c in r['cases'])
        assert not r.get('changedInputs') and not r.get('skips')
        assert r['qualification'] == 'NOT_RUN'
        verify({**r['hashes'], **r.get('artifactHashes', {})})
        details.append({'path': path, 'cases': count})
    return details


def failure():
    path = 'artifacts/engine-functional/r16-player-cursor-observer-tests/failure-z3r28lhv/result.json'
    r = read(path)
    assert r['status'] == 'FAIL' and r['passed'] == 5 and r['failed'] == 1
    verify({r['snapshot']: r['sha256']})
    return {'path': path, 'status': 'FAIL_RETAINED', 'scope': 'Preserved direct tool-output excerpt and failed test source, not a full captured Cargo log.'}


def guard():
    path = 'artifacts/r10-architecture/P68-01/run-idkNOS/result.json'
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == 4 and all(c['status'] == 'PASS' for c in r['cases'])
    verify(r['hashes'])
    verify(r.get('artifactHashes', {}))
    return {'path': path, 'cases': 4}


for name, work in [('frozen-missing-observation-baseline', baseline), ('current-full-Rust-and-original-case-preservation', rust),
                   ('original-port-assertions-byte-preserved', original_assertions), ('ordinary-window-source-cursors-and-endpoint', actual),
                   ('initial-test-assumption-failure-preserved', failure), ('actual-TS-Cargo-dependency-guard', guard)]:
    case(name, work)
report['hashes'][__file__] = digest(__file__)
report['status'] = 'PASS' if all(c['status'] == 'PASS' for c in report['cases']) else 'FAIL'
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
