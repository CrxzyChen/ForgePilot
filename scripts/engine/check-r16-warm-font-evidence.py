"""Bind the failed baseline, current warm-font checks and short RSS diagnostic.

This never upgrades a six-cycle diagnostic into the frozen 30x3 qualification.
"""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=ROOT / 'artifacts/engine-functional/r16-warm-font-verification'))
bindings = {}
cases = []


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = ROOT / path
    bindings[str(path)] = digest(path)
    return json.loads(path.read_text(encoding='utf-8'))


def check(name, action):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})


def current(path, count, status='PASS'):
    receipt = read(path)
    assert receipt['status'] == status, (path, receipt['status'])
    assert len(receipt['cases']) == count
    assert receipt['changedInputs'] == [] and receipt['skips'] == []
    if status == 'PASS':
        assert receipt['failures'] == []
        assert all(case['status'] == 'PASS' for case in receipt['cases'])
    for key in ('hashes', 'artifactHashes'):
        for source, expected in receipt.get(key, {}).items():
            actual = digest(ROOT / source)
            assert actual == expected, source
            bindings[str(ROOT / source)] = actual
    return receipt


def baseline():
    receipt = read('artifacts/engine-functional/R16/warm-font-renderer/run-tGofFz/result.json')
    assert receipt['status'] == 'FAIL' and len(receipt['failures']) == 1
    assert 'WARM_OWNER_REQUESTED_FULL_FONT_AGAIN' in receipt['failures'][0]['error']
    assert receipt['skips'] == [] and receipt['changedInputs'] == []
    before = read('artifacts/engine-functional/r16-warm-font-verification/before-j3tv3zv1/manifest.json')
    for source, entry in before['files'].items():
        assert digest(entry['snapshot']) == entry['sha256'], source
        bindings[entry['snapshot']] = entry['sha256']
    driver = ROOT / 'artifacts/engine-functional/r16-warm-font-renderer/run-VoYGeF/driver-before-negatives.ts'
    driver_key = next(p for p in receipt['hashes'] if p.replace('\\', '/').endswith('/check-r16-warm-font-renderer.ts'))
    # The recovered driver was saved by Python's Windows text writer (CRLF).
    # Bind its actual bytes AND prove that only CRLF->LF recovers the exact
    # original gate input hash; never rewrite the original snapshot or receipt.
    recovered = driver.read_bytes().replace(b'\r\n', b'\n')
    assert hashlib.sha256(recovered).hexdigest() == receipt['hashes'][driver_key], 'BASELINE_DRIVER_RECOVERY_MISMATCH'
    recovered_path = OUT / 'baseline-driver-lf.ts'
    recovered_path.write_bytes(recovered)
    bindings[str(recovered_path)] = digest(recovered_path)
    bindings[str(driver)] = digest(driver)
    for path, expected in receipt['artifactHashes'].items():
        assert digest(ROOT / path) == expected, path
        bindings[str(ROOT / path)] = expected
    raw = read('artifacts/engine-functional/r16-warm-font-renderer/run-VoYGeF/observed.json')
    assert [row['bytes'] for row in raw['reads']] == [17834600] * 3
    assert raw['verifications'] == []
    for source in ['studio/compiler/native-ui-presentation-resource-v2.ts', 'studio/electron/native-ui-resource-reply.ts']:
        assert digest(ROOT / source) == before['files'][source]['sha256'], source
        bindings[str(ROOT / source)] = digest(ROOT / source)
    return {'baseline': 'FAIL_PRESERVED', 'fullFontTransfers': 3, 'verifications': 0,
            'unchangedColdReaderAndReply': True,
            'driverRecovery': {'input': str(driver), 'exactOriginalBytes': str(recovered_path),
                               'onlyTransform': 'CRLF_TO_LF', 'sha256': receipt['hashes'][driver_key]}}


def functional():
    current(sys.argv[1], 10)
    current(sys.argv[2], 2)
    electron = current(sys.argv[3], 1)
    raw_path = Path(electron['cases'][0]['details']['receipt'])
    raw = read(raw_path)
    assert raw['status'] == 'PASS' and len(raw['cases']) == 13
    assert all(case['status'] == 'PASS' for case in raw['cases'])
    views = read(raw_path.parent / 'production-views.json')
    assert len(views['production']) == 3
    assert len([row for row in views['transfers'] if row['kind'] == 'font']) == 1
    assert len(views['verifications']) == 2
    assert len({row['live']['sha'] for row in views['production']}) == 1
    assert all(row['live']['composedNonwhitePixels'] > 10000 for row in views['production'])
    assert all(row['closed']['resources']['sharedFont']['registeredOwners'] == 0 for row in views['production'])
    return {'hostCases': 10, 'rendererCases': 2, 'actualElectronCases': 13,
            'fullFontTransfers': 1, 'freshWarmVerifications': 2,
            'nonblankComposedCaptures': 3, 'qualification': 'NOT_RUN'}


def studio():
    receipt = read(sys.argv[4])
    assert receipt['status'] in ['PASS', 'FAIL']
    current(sys.argv[4], 2, receipt['status'])
    assert receipt['cases'][0]['status'] == 'PASS'
    raw_path = Path(receipt['cases'][0]['details']['receipt'])
    raw = read(raw_path)
    assert raw['status'] == 'PASS' and raw['cycles'] == 6
    cycles = read(raw_path.parent / 'cycles.json')
    assert len(cycles) == 6
    assert all(c['completedFrames'] == 120 and c['committedTicks'] >= 120 for c in cycles)
    warm = cycles[0]['afterCloseTree']['rssBytes']
    growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in cycles]
    budgets = read(raw_path.parent / 'cycle-budgets.json')
    assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
    assert all(c['afterCloseTree']['rootBirth'] == cycles[0]['afterCloseTree']['rootBirth'] for c in cycles)
    assert all(p['status'] == 'MEASURED' for c in cycles for p in c['afterCloseTree']['processes'])
    assert all(c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == [] for c in cycles)
    passes = max(growth) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
    assert (receipt['cases'][1]['status'] == 'PASS') == passes
    return {'receiptStatus': receipt['status'], 'cycles': 6, 'completedFrames': 720,
            'growthMiB': growth, 'maximumCloseMs': max(c['closeMs'] for c in cycles),
            'budgetPass': passes, 'qualification': 'NOT_RUN',
            'scope': 'One six-cycle diagnostic; all RSS boundaries precede terminal heap snapshot. Not 30x3, GPU, latency, physical DPI or endpoint acceptance.'}


def long_studio():
    receipt = read(sys.argv[5])
    current(sys.argv[5], 2, receipt['status'])
    assert receipt['cases'][0]['status'] == 'PASS'
    raw_path = Path(receipt['cases'][0]['details']['receipt'])
    raw = read(raw_path)
    cycles = read(raw_path.parent / 'cycles.json')
    budgets = read(raw_path.parent / 'cycle-budgets.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == len(cycles) == 30
    assert not raw['errors']
    warm = cycles[0]['afterCloseTree']
    identity = (warm['rootPid'], warm['rootBirth'])
    baseline = {(p['pid'], p['birthFileTime100ns']): p for p in warm['processes']}
    rows = []
    for index, cycle in enumerate(cycles):
        tree = cycle['afterCloseTree']
        assert cycle['cycle'] == index
        assert (tree['rootPid'], tree['rootBirth']) == identity
        assert cycle['completedFrames'] == len(cycle['frames']) == 120
        assert len({frame['captureSha256'] for frame in cycle['frames']}) == 120
        assert cycle['committedTicks'] == cycle['lastTick'] - cycle['firstTick'] >= 120
        assert cycle['audioClosed']['starts'] == cycle['audioClosed']['stops'] == (index + 1) * 32
        assert cycle['audioClosed']['contexts'] == []
        processes = []
        roles = {p['pid']: p for p in cycle['afterClose']}
        for process in tree['processes']:
            assert process['status'] == 'MEASURED'
            assert process['name'] not in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']
            key = (process['pid'], process['birthFileTime100ns'])
            before = baseline.get(key)
            role = roles.get(process['pid'])
            if role:
                # Electron creationTime is Unix milliseconds; Win32 uses100ns
                # from1601. This avoids assigning a recycled PID's app role.
                unix_ms = int(process['birthFileTime100ns']) / 10000 - 11644473600000
                assert abs(role['creationTime'] - unix_ms) < 2
            processes.append({'pid': key[0], 'birth': key[1],
                              'role': role['type'] if role else 'UNAVAILABLE',
                              'rssMiB': process['rssBytes'] / 1048576,
                              'growthMiB': (process['rssBytes'] - before['rssBytes']) / 1048576 if before else None,
                              'privateGrowthMiB': (process['privateBytes'] - before['privateBytes']) / 1048576 if before else None})
        rows.append({'cycle': index + 1, 'growthMiB': (tree['rssBytes'] - warm['rssBytes']) / 1048576,
                     'closeMs': cycle['closeMs'], 'processes': processes})
    assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
    passes = all(row['growthMiB'] <= 32 and row['closeMs'] <= 2000 for row in rows)
    assert (receipt['cases'][1]['status'] == 'PASS') == passes
    path = OUT / 'long-cycle-process-growth.json'
    path.write_text(json.dumps(rows, indent=2) + '\n', encoding='utf-8')
    bindings[str(path)] = digest(path)
    return {'receiptStatus': receipt['status'], 'budgetPass': passes,
            'cycles': 30, 'distinctCompletedFrames': 3600, 'audioCursorPairs': 960,
            'maximumGrowthMiB': max(row['growthMiB'] for row in rows),
            'finalGrowthMiB': rows[-1]['growthMiB'],
            'maximumCloseMs': max(row['closeMs'] for row in rows),
            'firstOverBudgetCycle': next((row['cycle'] for row in rows if row['growthMiB'] > 32), None),
            'processGrowth': str(path), 'qualification': 'NOT_RUN',
            'scope': 'All30 original boundaries and failures retained. Per-process growth is attribution, not a leak/cause diagnosis. No rerun-to-green, forcedGC or budget change.'}


check('preserved-failed-baseline-and-cold-path', baseline)
check('current-host-renderer-and-actual-electron', functional)
check('current-six-cycle-diagnostic-with-original-budgets', studio)
if len(sys.argv) > 5:
    check('current-original30cycle-result-and-process-attribution', long_studio)
bindings[str(Path(__file__).resolve())] = digest(__file__)
result = {'identity': 'r16-warm-font-verification-evidence/1',
          'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'qualification': 'NOT_RUN', 'bindings': bindings}
target = OUT / 'result.json'
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False))
print(target)
sys.exit(0 if result['status'] == 'PASS' else 1)
