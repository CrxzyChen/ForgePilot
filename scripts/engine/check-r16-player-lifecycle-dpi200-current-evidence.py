"""Current lifecycle evidence with unchanged historical audit failures retained."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

assert len(sys.argv) == 5, 'driver, Release, Rust, original failed aggregate audit'
driver_path, build_path, rust_path, original_path = map(Path, sys.argv[1:])
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {str(Path(__file__)): digest(__file__)}
cases = []
driver = read(driver_path)
rust = read(rust_path)
original = read(original_path)
audits = []
raws = []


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


def designated_and_audited():
    assert driver['status'] == 'PASS' and len(driver['cases']) == 3
    assert not driver['failures'] and not driver['skips']
    assert original['status'] == 'FAIL' and len(original['cases']) == 5
    assert [c['status'] for c in original['cases']] == ['PASS', 'FAIL', 'FAIL', 'FAIL', 'FAIL']
    hashes[str(original_path)] = digest(original_path)
    seen = set()
    previous_end = 0
    for index, item in enumerate(driver['cases'], 1):
        assert item['status'] == 'PASS' and item['details']['repetition'] == index
        process_path = item['details']['process']
        process = read(process_path)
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
        assert identity not in seen
        seen.add(identity)
        assert raw['status'] == 'PASS' and not raw['failures'] and not raw['skips']
        assert len(raw['cycles']) == 30
        assert all((c['pid'], c['birthFiletime100ns']) == identity for c in raw['cycles'])
        audit_process_path = original_path.parent / f'audit-{index}.json'
        audit_process = read(audit_process_path)
        hashes[str(audit_process_path)] = digest(audit_process_path)
        assert audit_process['exit'] == 1
        assert Path(audit_process['command'][4]).resolve() == Path(item['details']['gate']).resolve()
        summary = json.loads(audit_process['stdout'].strip().splitlines()[-1])
        audit_path = Path(summary['output']) / 'result.json'
        audit = bind(audit_path)
        assert audit['status'] == 'FAIL' and [c['status'] for c in audit['cases']] == ['FAIL', 'FAIL', 'PASS', 'PASS', 'PASS', 'PASS']
        assert 'assert len(prior) == 994 and len(current) == 996' in audit['cases'][0]['error']
        assert 'AssertionError: studio/compiler/native-ui-backend-v2.ts' in audit['cases'][1]['error']
        audits.append({'repetition': index, 'audit': str(audit_path), 'cases': audit['cases']})
        raws.append({'repetition': index, 'raw': str(raw_path), 'gate': item['details']['gate'], 'data': raw})
    return {'designatedSequentialParents': sorted(seen), 'originalAuditStatus': 'FAIL',
            'originalPassingMeasuredCases': 12, 'historicalFailuresRetained': 6,
            'audits': [{'repetition': a['repetition'], 'path': a['audit']} for a in audits]}


case('three-designated-parents-and-all-original-audit-outcomes', designated_and_audited)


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


def totals():
    assert len(audits) == len(raws) == 3
    summaries = []
    for audit, raw in zip(audits, raws):
        by_id = {c['id']: c['details'] for c in audit['cases'] if c['status'] == 'PASS'}
        life = by_id['raw-scenes-completed-composition-and-UI-retirement']
        audio = by_id['real-device-cursor-retirement-order-and-endpoint-brackets']
        memory = by_id['every-closed-owned-process-working-set-within-frozen-budget']
        geometry = by_id['actual192DPI-owned-monitor-and-original-fixture']
        assert life == {'sameParentCycles': 30, 'actualDpi': 2, 'distinctComposedFrames': 3600, 'sceneTransitions': 59, 'zeroGlyphRetirements': 30}
        assert audio['matchedCursorPairs'] == 960 and audio['actualEndpointInventories'] == 31
        assert memory['samples'] == 60 and memory['maxGrowthMiB'] <= 32 and memory['maxCloseMs'] <= 2000
        assert geometry['GetDpiForWindow'] == 192 and geometry['actualUiDpi'] == 2
        assert geometry['reopenedAdmittedUiSources'] == 29 and geometry['originalFixtureAssertionsPreserved']
        summaries.append({'repetition': raw['repetition'], 'gate': raw['gate'], 'raw': raw['raw'], 'audit': audit['audit'], **memory,
                          'committedTicks': sum(c['committedTicks'] for c in raw['data']['cycles'])})
    return {'cycles': 90, 'distinctCompletedFrames': 10800, 'zeroGlyphRetirements': 90,
            'matchedAudioCursorPairs': 2880, 'sceneTransitions': 177, 'sourceReopens': 87,
            'actualWindowDpi': 192, 'endpointInventories': 93, 'processBoundaries': 180,
            'repetitions': summaries, 'warmDpiRotation': 'NOT_RUN'}


case('all-ninety-measured-lifetimes-without-selected-reruns', totals)
contract = Path('docs/testing/R16-PLAYER-LIFECYCLE-CURRENT-EVIDENCE.json')
hashes[str(contract)] = digest(contract)
base = Path('artifacts/engine-functional/r16-player-lifecycle-dpi200-current-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'status': 'SCOPED_CURRENT_EVIDENCE_PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'historicalAuditStatus': 'FAIL', 'originalAudit': str(original_path), 'cases': cases,
          'hashes': hashes, 'qualification': 'NOT_RUN',
          'scope': 'Current fixed200% lifecycle only. Original historical failures retained;no fullR16qualification.'}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'passed': sum(c['status'] == 'PASS' for c in cases), 'total': len(cases),
                  'historicalAuditStatus': report['historicalAuditStatus'], 'receipt': str(out / 'result.json'),
                  'failures': [c for c in cases if c['status'] != 'PASS']}))
sys.exit(0 if all(c['status'] == 'PASS' for c in cases) else 1)
