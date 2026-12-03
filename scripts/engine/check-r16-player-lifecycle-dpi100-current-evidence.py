"""Current lifecycle evidence at96DPI with unchanged historical audit failures retained."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

import subprocess

assert len(sys.argv) == 4, "driver, Release, Rust"
driver_path, build_path, rust_path = map(Path, sys.argv[1:])
read = lambda p: json.loads(Path(p).read_text(encoding="utf8"))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {str(Path(__file__)): digest(__file__)}
cases = []
driver, rust = read(driver_path), read(rust_path)
audits, raws = [], []
base = Path("artifacts/engine-functional/r16-player-lifecycle-dpi100-current-evidence")
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix="run-", dir=base))

def case(name, function):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': function()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def bind(path):
    record = read(path)
    hashes[str(path)] = digest(path)
    assert not record.get('changedInputs', [])
    for p, h in (record.get('hashes', {}) | record.get('artifactHashes', {}) | record.get('binaries', {})).items():
        assert digest(p) == h, p
        hashes[p] = h
    return record


def current_ledger():
    for path in [driver_path, build_path, rust_path]:
        assert bind(path)['status'] == 'PASS'
    assert Path(read(build_path)['cases'][0]['details']['currentRust']).resolve() == rust_path.resolve()
    old_path = Path('artifacts/r10-architecture/rust-regression/run-I3UxKn/result.json')
    prior_path = Path('artifacts/r10-architecture/rust-regression/run-rtJYiH/result.json')
    old, prior = read(old_path), read(prior_path)
    for p in [old_path, prior_path]:
        hashes[str(p)] = digest(p)
    rows = lambda r: {(i, c['name']): c['status'] for i, run in enumerate(r['runs']) for c in run['cases']}
    a, b, c = map(rows, [old, prior, rust])
    assert old['status'] == prior['status'] == rust['status'] == 'PASS'
    assert (len(a), len(b), len(c)) == (994, 996, 1001)
    assert tuple(sum(v == 'ok' for v in r.values()) for r in [a, b, c]) == (882, 884, 889)
    assert all(b.get(k) == v and c.get(k) == v for k, v in a.items())
    assert all(c.get(k) == v for k, v in b.items())
    added = {
        (0, 'tests::oversized_or_partial_frame_cannot_dispatch_a_suffix'),
        (0, 'tests::admission_rejects_unknown_fields_and_non_integer_ids_or_waits'),
        (1, 'native_ui_window_v2::tests::replacement_paint_preserves_source_deduplicates_and_retires_diagnostics_atomically'),
        (1, 'ui_glyph_cache_v2::tests::profile2_replacement_is_derived_bounded_and_has_real_raster_payload'),
        (1, 'window_exit::tests::idle_exit_finishes_without_an_external_wake'),
    }
    assert set(c) - set(b) == added and all(c[k] == 'ok' for k in added)
    ignored = [{k for k, v in r.items() if v.startswith('ignored')} for r in [a, b, c]]
    assert ignored[0] == ignored[1] == ignored[2] and len(ignored[0]) == len(rust['ignored']) == 112
    assert all(run['exit'] == 0 and not run.get('error') for run in rust['runs'])
    assert all(not s['failed'] and not s['filtered'] for run in rust['runs'] for s in run['summaries'])
    return {'originalCases': 994, 'priorLifecycleCases': 996, 'currentCases': 1001,
            'currentPassed': 889, 'ignoredUnaccepted': 112, 'addedPassingTests': sorted(added)}


case('current-source-and-exact-test-ledger-extension', current_ledger)


def baselines():
    output = []
    for path in [
        Path('artifacts/engine-functional/R16/player-lifecycle-observation-baseline/run-qE5OfO/result.json'),
        Path('artifacts/engine-functional/R16/player-lifecycle-window-trace-baseline/run-MdknwI/result.json'),
    ]:
        baseline = read(path)
        hashes[str(path)] = digest(path)
        assert baseline['status'] == 'FAIL'
        for p, h in baseline['artifactHashes'].items():
            assert digest(p) == h
            hashes[p] = h
        for p, h in baseline['hashes'].items():
            snapshot = path.parent / baseline['sourceSnapshots'][p]
            assert digest(snapshot) == h
            hashes[str(snapshot)] = h
        cargo = read(next(iter(baseline['artifactHashes'])))
        assert cargo['exit'] == 101 and len(cargo['cases']) == 1 and cargo['cases'][0]['status'] == 'FAILED'
        name = cargo['cases'][0]['name']
        assert any(c['name'] == name and c['status'] == 'ok' for run in rust['runs'] for c in run['cases'])
        if 'window-trace' in str(path):
            source = 'crates/player/src/window_input_probe.rs'
            before = (path.parent / baseline['sourceSnapshots'][source]).read_text(encoding='utf8')
            expected = before.replace('const MAX_RECORDS: usize = 16_384;', '// Bounded ordinary 30-cycle composition diagnostics exceed 16K events.\n// Only this counter lives in-process; events are streamed, never retained here.\nconst MAX_RECORDS: usize = 65_536;')
            assert Path(source).read_text(encoding='utf8') == expected, 'ORIGINAL_WINDOW_TRACE_ASSERTIONS_CHANGED'
        else:
            source = 'crates/player/src/native_audio_cursor_trace_output_tests.rs'
            assert digest(source) == baseline['hashes'][source]
        output.append({'baseline': str(path), 'failedThenPassingTest': name})
    first_path = Path('artifacts/engine-functional/R16/player-lifecycle-dpi100/run-DT1Gfo/result.json')
    first = read(first_path)
    hashes[str(first_path)] = digest(first_path)
    assert first['status'] == 'FAIL' and not first['changedInputs']
    for p, h in first['artifactHashes'].items():
        assert digest(p) == h, p
        hashes[p] = h
    failed_root = Path('artifacts/engine-functional/r16-player-lifecycle/run-Y2sAao/window')
    failed = read(failed_root / 'result.json')
    assert failed['status'] == 'FAIL' and len(failed['cycles']) == 25
    assert sum(c['status'] == 'PASS' for c in failed['cycles']) == 24
    trace = []
    for line in (failed_root / 'stderr.txt').read_text(encoding='utf8').splitlines():
        try:
            value = json.loads(line)
        except ValueError:
            continue
        if value.get('kind') == 'native-window-input-trace/1':
            trace.append(value)
    assert len(trace) == 16385 and trace[-1]['stage'] == 'trace-truncated'
    assert trace[-1]['sequence'] == trace[-1]['details']['limit'] == 16384
    return {'baselines': output, 'originalFailedCaptureArtifacts': len(first['artifactHashes']),
            'originalTruncationPreserved': True, 'historicalWholeSourceClosure': 'FAIL_RETAINED'}


case('failed-capacity-and-truncation-evidence-with-original-assertions', baselines)


def designated():
    assert driver['status'] == 'PASS' and len(driver['cases']) == 3
    assert not driver['failures'] and not driver['skips'] and not driver['changedInputs']
    previous_end = 0
    identities = set()
    for index, item in enumerate(driver['cases'], 1):
        assert item['status'] == 'PASS' and item['details']['repetition'] == index
        process_path = item['details']['process']
        process = read(process_path)
        hashes[process_path] = digest(process_path)
        assert process['exit'] == 0 and not process.get('error')
        assert process['startedUnixMs'] >= previous_end
        assert process['endedUnixMs'] > process['startedUnixMs']
        previous_end = process['endedUnixMs']
        assert process['receipt'] == item['details']['gate'] and len(process['discovered']) == 1
        gate = bind(item['details']['gate'])
        assert gate['status'] == 'PASS' and len(gate['cases']) == 1
        raw_path = Path(gate['cases'][0]['details']['receipt'])
        raw = read(raw_path)
        identity = (raw['pid'], raw['birthFiletime100ns'])
        assert identity not in identities
        identities.add(identity)
        assert raw['status'] == 'PASS' and not raw['failures'] and not raw['skips']
        assert raw['dpi'] == 1 and raw['clientPhysical'] == [1280, 720]
        assert len(raw['cycles']) == 30
        assert all((c['pid'], c['birthFiletime100ns']) == identity for c in raw['cycles'])
        command = [sys.executable, '-X', 'utf8', 'scripts/engine/check-r16-player-lifecycle-evidence.py',
                   item['details']['gate'], str(build_path), str(rust_path)]
        completed = subprocess.run(command, capture_output=True, text=True, encoding='utf8', timeout=300)
        audit_process = out / f'audit-{index}.json'
        audit_process.write_text(json.dumps({'command': command, 'exit': completed.returncode,
                                            'stdout': completed.stdout, 'stderr': completed.stderr}, indent=2), encoding='utf8')
        hashes[str(audit_process)] = digest(audit_process)
        assert completed.returncode == 1, completed.stdout + completed.stderr
        summary = json.loads(completed.stdout.strip().splitlines()[-1])
        audit_path = Path(summary['output']) / 'result.json'
        audit = bind(audit_path)
        assert audit['status'] == 'FAIL'
        assert [c['status'] for c in audit['cases']] == ['FAIL', 'FAIL', 'PASS', 'PASS', 'PASS']
        assert 'assert len(prior) == 994 and len(current) == 996' in audit['cases'][0]['error']
        assert 'AssertionError: studio/compiler/native-ui-backend-v2.ts' in audit['cases'][1]['error']
        audits.append({'path': str(audit_path), 'data': audit})
        raws.append({'repetition': index, 'raw': str(raw_path), 'gate': item['details']['gate'], 'data': raw})
    return {'designatedSequentialParents': sorted(identities), 'originalHistoricalFailures': 6,
            'originalMeasuredPassingCases': 9, 'auditPaths': [a['path'] for a in audits]}


case('three-designated-sequential-parents-and-original-audit-outcomes', designated)


def totals():
    assert len(raws) == len(audits) == 3
    summaries = []
    for raw_item, audit_item in zip(raws, audits):
        raw = raw_item['data']
        details = {c['id']: c['details'] for c in audit_item['data']['cases'] if c['status'] == 'PASS'}
        life = details['raw-scenes-completed-composition-and-UI-retirement']
        assert life == {'sameParentCycles': 30, 'actualDpi': 1, 'distinctComposedFrames': 3600,
                        'sceneTransitions': 59, 'zeroGlyphRetirements': 30}
        audio = details['real-device-cursor-retirement-order-and-endpoint-brackets']
        assert audio['matchedCursorPairs'] == 960 and audio['actualEndpointInventories'] == 31
        memory = details['every-closed-owned-process-working-set-within-frozen-budget']
        assert memory['samples'] == 60 and memory['maxGrowthMiB'] <= 32 and memory['maxCloseMs'] <= 2000
        project = Path(raw['command'][2]).parent
        source_hashes = [digest(project / 'ui/main.ui.json'), digest(project / 'ui/alternate.ui.json')]
        assert source_hashes[0] != source_hashes[1]
        for index, cycle in enumerate(raw['cycles']):
            before = cycle['retirementEvent']['details']['retirement']['before']
            assert before['dpi'] == 1 and before['viewport'] == [1280, 720]
            assert before['sourceSha256'] == source_hashes[index % 2]
            title = next(n['text'] for n in before['retained'] if n['id'] == 'title')
            assert title == ('主场景生命周期' if index % 2 == 0 else '新场景生命周期')
        process = read(Path(raw_item['raw']).parent / 'process.json')
        assert process['command'][3].replace('\\', '/').endswith('/check-r16-player-lifecycle-dpi100-ready-window.py')
        monitor = raw['monitorSelection']
        assert monitor['readOnlyDisplayConfiguration'] and monitor['verifiedWindowDpi'] == 96
        assert monitor['selected'] in monitor['inventory']
        assert monitor['selected']['effectiveDpi'] == [96, 96]
        left, top, right, bottom = monitor['selected']['workPhysical']
        x, y, xx, yy = monitor['initialOuterPhysical']
        assert left <= x < xx <= right and top <= y < yy <= bottom
        observations = raw['initialGeometryObservations']
        assert observations[0]['phase'] == 'discovered'
        assert observations[-1] == {'phase': 'waiting', 'dpi': 96, 'clientPhysical': [1280, 720]}
        assert raw['geometrySpecialization'] == {
            'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)':
            'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)'}
        summaries.append({'repetition': raw_item['repetition'], 'raw': raw_item['raw'], 'gate': raw_item['gate'],
                          'audit': audit_item['path'], **memory,
                          'committedTicks': sum(c['committedTicks'] for c in raw['cycles']),
                          'initialGeometryObservations': observations,
                          'alternatingUiSourceHashes': source_hashes})
    return {'cycles': 90, 'distinctCompletedFrames': 10800, 'zeroGlyphRetirements': 90,
            'matchedAudioCursorPairs': 2880, 'sceneTransitions': 177, 'sourceReopens': 87,
            'actualWindowDpi': 96, 'endpointInventories': 93, 'processBoundaries': 180,
            'repetitions': summaries, 'warmDpiRotation': 'NOT_RUN'}


case('all-ninety-lifetimes-original-budgets-and-admitted-source-reopens', totals)


def first_set():
    path = Path('artifacts/engine-functional/R16/player-lifecycle-dpi100-repetitions/run-RSBDNq/result.json')
    initial = bind(path)
    assert initial['status'] == 'FAIL' and not initial['changedInputs'] and not initial['skips']
    assert [c['status'] for c in initial['cases']] == ['PASS', 'FAIL', 'PASS']
    original_raws = []
    for index in range(1, 4):
        process = read(f'artifacts/engine-functional/r16-player-lifecycle-dpi100-repetitions/run-Jeauxd/repetition-{index}.json')
        gate = bind(process['receipt'])
        assert gate['status'] == ('FAIL' if index == 2 else 'PASS')
        raw_path = next(Path(p) for p in gate['artifactHashes'] if p.replace('\\', '/').endswith('/window/result.json'))
        raw = read(raw_path)
        assert len(raw['cycles']) == (0 if index == 2 else 30)
        if index == 2:
            assert raw['status'] == 'FAIL' and raw['dpi'] == 1 and raw['clientPhysical'] == [1904, 984]
            assert any("assert report['clientPhysical'] == [1280, 720]" in f for f in raw['failures'])
            presented = [r for r in raw['trace'] if r['stage'] == 'present-submitted']
            assert presented and [presented[0]['details']['width'], presented[0]['details']['height']] == [1280, 720]
        else:
            assert raw['status'] == 'PASS' and all(c['status'] == 'PASS' for c in raw['cycles'])
        original_raws.append({'repetition': index, 'gate': process['receipt'], 'raw': str(raw_path),
                              'status': raw['status'], 'cycles': len(raw['cycles'])})
    # Verify the current fixture copy changes only paths/dependency binding.
    original = Path('scripts/engine/check-r16-player-lifecycle.ts').read_text(encoding='utf8')
    expected = original.replace("resolve('artifacts/engine-functional/r16-player-lifecycle')",
                                "resolve('artifacts/engine-functional/r16-player-lifecycle-dpi100-ready')")
    expected = expected.replace("'player-lifecycle-dpi100'", "'player-lifecycle-dpi100-ready'")
    expected = expected.replace("resolve('scripts/engine/check-r16-player-lifecycle-window.py')",
                                "resolve('scripts/engine/check-r16-player-lifecycle-dpi100-ready-window.py')")
    expected = expected.replace('[process.argv[1]!, ...Object.keys',
        "[process.argv[1]!, 'scripts/engine/check-r16-player-lifecycle.ts', 'scripts/engine/check-r16-player-lifecycle-dpi100-ready-window.py', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'docs/testing/R16-PLAYER-LIFECYCLE-DPI100-READY.json', ...Object.keys")
    assert Path('scripts/engine/check-r16-player-lifecycle-dpi100-ready.ts').read_text(encoding='utf8') == expected
    return {'originalDesignatedSet': str(path), 'status': 'FAIL_PRESERVED', 'repetitions': original_raws,
            'candidate': 'Entire fresh designated set; original1/3 passes not spliced into acceptance.',
            'limits': 'Observed initial size mismatch and later correct presentation support readiness hypothesis; initial flags and exact cause unrecorded. No product size fix claimed.'}


case('first-designated-failure-preserved-and-readiness-only-fixture-change', first_set)


def observer_failure():
    manifest_path = Path('artifacts/engine-functional/r16-player-lifecycle-dpi100-ready-observer/before-i5m0giq9/manifest.json')
    manifest = read(manifest_path)
    snapshot = Path(manifest['snapshot'])
    helper = Path(manifest['source'])
    assert digest(snapshot) == manifest['sha256']
    before = snapshot.read_text(encoding='utf8')
    expected = before.replace("inventory = 'class MonitorInfo'", "inventory_code = 'class MonitorInfo'")
    expected = expected.replace("exec(compile(inventory, str(inventory_path), 'exec'))",
        "exec(compile(inventory_code, str(inventory_path), 'exec'))\nassert callable(inventory), 'Original audio inventory helper must remain callable'")
    assert expected != before and helper.read_text(encoding='utf8') == expected
    for p in [manifest_path, snapshot, helper]:
        hashes[str(p)] = digest(p)

    def preserved(path):
        record = read(path)
        hashes[str(path)] = digest(path)
        assert not record['changedInputs']
        for p, h in (record['hashes'] | record['artifactHashes']).items():
            actual = snapshot if Path(p).resolve() == helper.resolve() else Path(p)
            assert digest(actual) == h, p
            hashes[str(actual)] = h
        return record

    failed = preserved(manifest['failure'])
    assert failed['status'] == 'FAIL' and [c['status'] for c in failed['cases']] == ['FAIL'] * 3
    process_paths = sorted(p for p in failed['artifactHashes'] if Path(p).name.startswith('repetition-'))
    assert len(process_paths) == 3
    for p in process_paths:
        process = read(p)
        gate = preserved(process['receipt'])
        assert gate['status'] == 'FAIL' and len(gate['cases']) == 1
        raw_path = next(Path(f) for f in gate['artifactHashes'] if f.replace('\\', '/').endswith('/window/result.json'))
        raw = read(raw_path)
        assert raw['status'] == 'FAIL' and raw['cycles'] == []
        assert any("TypeError: 'str' object is not callable" in f for f in raw['failures'])
    return {'failedSet': manifest['failure'], 'windows': 3, 'measuredCycles': 0,
            'status': 'FAIL_PRESERVED', 'correction': 'Rename inventory source-text variable to avoid overwriting original audio inventory function; assert callable before execution. No product or original lifecycle assertion change.'}


case('observer-name-collision-failure-and-exact-correction-preserved', observer_failure)
contract = Path('docs/testing/R16-PLAYER-LIFECYCLE-DPI100-READY.json')
hashes[str(contract)] = digest(contract)
report = {'status': 'SCOPED_CURRENT_EVIDENCE_PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'historicalAuditStatus': 'FAIL', 'cases': cases, 'hashes': hashes, 'qualification': 'NOT_RUN',
          'scope': 'Current fixed96DPI lifecycle after initial geometry readiness; original designated failure and historical failures retained. No warmDPI rotation or fullR16qualification.'}
target = out / 'result.json'
target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': report['status'], 'receipt': str(target),
                  'passed': sum(c['status'] == 'PASS' for c in cases), 'total': len(cases),
                  'failures': [c for c in cases if c['status'] != 'PASS']}, ensure_ascii=False))
sys.exit(0 if report['status'] == 'SCOPED_CURRENT_EVIDENCE_PASS' else 1)


