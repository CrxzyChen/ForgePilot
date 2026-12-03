"""Independent source-bound audit of thirty ordinary Player scene lifetimes."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert len(sys.argv) == 4, 'lifecycle gate, current build receipt, current Rust receipt'
gate_path, build_path, rust_path = map(Path, sys.argv[1:])
gate = read(gate_path)
raw_path = next(Path(p) for p in gate['artifactHashes'] if p.replace('\\', '/').endswith('/window/result.json'))
raw = read(raw_path); root = raw_path.parent
cases = []; hashes = {str(Path(__file__)): digest(__file__)}


def case(name, function):
    try: cases.append({'id': name, 'status': 'PASS', 'details': function()})
    except Exception: cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def bind(path):
    record = read(path); hashes[str(path)] = digest(path)
    assert not record.get('changedInputs', [])
    for p, h in (record.get('hashes', {}) | record.get('artifactHashes', {}) | record.get('binaries', {})).items():
        assert digest(p) == h, p; hashes[p] = h
    return record


def closure():
    bind(gate_path); build = bind(build_path); rust = bind(rust_path)
    assert build['status'] == rust['status'] == 'PASS'
    assert Path(build['cases'][0]['details']['currentRust']).resolve() == rust_path.resolve()
    old = read('artifacts/r10-architecture/rust-regression/run-I3UxKn/result.json')
    rows = lambda r: {(i, c['name']): c['status'] for i, run in enumerate(r['runs']) for c in run['cases']}
    prior, current = rows(old), rows(rust)
    assert len(prior) == 994 and len(current) == 996
    assert all(current[k] == v for k, v in prior.items())
    assert sum(v == 'ok' for v in current.values()) == 884 and len(rust['ignored']) == 112
    assert all(run['exit'] == 0 for run in rust['runs'])
    process = read(root/'process.json')
    assert process['exit'] == (0 if raw['status'] == 'PASS' else 1) and not process.get('error')
    assert process['command'][4] == raw['command'][0]
    baseline_path = Path('artifacts/engine-functional/R16/player-lifecycle-observation-baseline/run-qE5OfO/result.json')
    baseline = read(baseline_path); hashes[str(baseline_path)] = digest(baseline_path)
    assert baseline['status'] == 'FAIL'
    for p, h in baseline['artifactHashes'].items():
        assert digest(p) == h; hashes[p] = h
    baseline_cargo = read(next(iter(baseline['artifactHashes'])))
    assert baseline_cargo['exit'] == 101 and len(baseline_cargo['cases']) == 1 and baseline_cargo['cases'][0]['status'] == 'FAILED'
    for p, h in baseline['hashes'].items():
        source = baseline_path.parent/baseline['sourceSnapshots'][p]
        assert digest(source) == h; hashes[str(source)] = h
    cargo_path = next(iter(baseline['artifactHashes']))
    assert digest(cargo_path) == baseline['artifactHashes'][cargo_path]
    cargo = read(cargo_path); hashes[cargo_path] = digest(cargo_path)
    assert cargo['exit'] == 101 and len(cargo['cases']) == 1 and cargo['cases'][0]['status'] == 'FAILED'
    assert digest('crates/player/src/native_audio_cursor_trace_output_tests.rs') == baseline['hashes']['crates/player/src/native_audio_cursor_trace_output_tests.rs']
    assert any(name == cargo['cases'][0]['name'] and status == 'ok' for (_, name), status in current.items())
    return {'currentRust': 996, 'passed': 884, 'originalIgnoredUnaccepted': 112, 'capacityFailureBaselinePreserved': True}
case('current-source-Release-and-original-test-ledger', closure)


def preserved_window_failure():
    first_path = Path('artifacts/engine-functional/R16/player-lifecycle-dpi100/run-DT1Gfo/result.json')
    first = read(first_path); assert first['status'] == 'FAIL' and not first['changedInputs']
    hashes[str(first_path)] = digest(first_path)
    preservation_path = Path('artifacts/engine-functional/r16-player-lifecycle-preservation/run-Y2sAao/manifest.json')
    preservation = read(preservation_path); hashes[str(preservation_path)] = digest(preservation_path)
    replacements = {Path(p).resolve(): row for p, row in preservation.items()}
    for p, h in (first['hashes'] | first['artifactHashes']).items():
        replacement = replacements.get(Path(p).resolve())
        actual = replacement['snapshot'] if replacement else p
        assert digest(actual) == h, p; hashes[actual] = h
    failed_root = Path('artifacts/engine-functional/r16-player-lifecycle/run-Y2sAao/window')
    failed = read(failed_root/'result.json')
    assert failed['status'] == 'FAIL' and len(failed['cycles']) == 25
    assert sum(c['status'] == 'PASS' for c in failed['cycles']) == 24
    rows = []
    for line in (failed_root/'stderr.txt').read_text(encoding='utf8').splitlines():
        try: value = json.loads(line)
        except ValueError: continue
        if value.get('kind') == 'native-window-input-trace/1': rows.append(value)
    assert rows[-1]['stage'] == 'trace-truncated' and rows[-1]['sequence'] == 16384 and rows[-1]['details']['limit'] == 16384
    assert len(rows) == 16385
    baseline_path = Path('artifacts/engine-functional/R16/player-lifecycle-window-trace-baseline/run-MdknwI/result.json')
    baseline = read(baseline_path); hashes[str(baseline_path)] = digest(baseline_path)
    assert baseline['status'] == 'FAIL'
    for p, h in baseline['artifactHashes'].items():
        assert digest(p) == h; hashes[p] = h
    failed_case = read(next(iter(baseline['artifactHashes'])))
    assert failed_case['exit'] == 101 and len(failed_case['cases']) == 1
    assert failed_case['cases'][0]['status'] == 'FAILED' and failed_case['cases'][0]['name'].endswith('::r16_window_trace_capacity_preserves_thirty_composed_lifetimes')
    for p, h in baseline['hashes'].items():
        snapshot = baseline_path.parent/baseline['sourceSnapshots'][p]
        assert digest(snapshot) == h; hashes[str(snapshot)] = h
    source = 'crates/player/src/window_input_probe.rs'
    before = (baseline_path.parent/baseline['sourceSnapshots'][source]).read_text(encoding='utf8')
    expected = before.replace('const MAX_RECORDS: usize = 16_384;', '// Bounded ordinary 30-cycle composition diagnostics exceed 16K events.\n// Only this counter lives in-process; events are streamed, never retained here.\nconst MAX_RECORDS: usize = 65_536;')
    assert Path(source).read_text(encoding='utf8') == expected, 'ORIGINAL_WINDOW_TRACE_ASSERTIONS_CHANGED'
    rust = read(rust_path)
    assert any(c['name'].endswith('::r16_window_trace_capacity_preserves_thirty_composed_lifetimes') and c['status'] == 'ok' for run in rust['runs'] for c in run['cases'])
    return {'originalTruncatedRun': 'FAIL', 'completedClosedCycles': 24, 'capturedFrames': 3000, 'oldLimit': 16384, 'newBoundedLimit': 65536, 'testsPreserved': True}
case('real-truncation-and-failed-capacity-baselines-preserved', preserved_window_failure)

trace = []
for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
    try: event = json.loads(line)
    except ValueError: continue
    if event.get('kind') == 'native-window-input-trace/1': trace.append(event)


def lifetimes():
    assert len(raw['cycles']) == 30
    project = Path(raw['command'][2]).parent
    for name in ['main', 'alternate']:
        document = read(project/f'ui/{name}.ui.json')
        assert sum(n['parent'] == 'list' for n in document['nodes']) == 200
    assert trace == raw['trace'] and [r['sequence'] for r in trace] == list(range(len(trace)))
    assert not any(r['stage'] == 'trace-truncated' for r in trace)
    retires = [r for r in trace if r['stage'] == 'ui-retired']
    changes = [r for r in trace if r['stage'] == 'persistence']
    assert len(retires) == 30 and len(changes) == 59
    assert len({r['details']['originSession'] for r in retires}) == 30
    frame_count = 0
    for index, cycle in enumerate(raw['cycles']):
        assert cycle['cycle'] == index + 1 and cycle['pid'] == raw['pid'] and cycle['birthFiletime100ns'] == raw['birthFiletime100ns']
        retirement = retires[index]
        assert cycle['retirementEvent'] == retirement and trace[retirement['sequence'] + 1]['stage'] == 'persistence'
        r = retirement['details']['retirement']
        assert r['status'] == 'completed' and r['after']['closed']
        assert r['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
        assert len([n for n in r['before']['retained'] if n['id'].startswith('row-')]) == 20
        ticks = [r for r in trace if cycle['openSequence'] < r['sequence'] <= cycle['liveEndSequence'] and r['stage'] == 'inputs-committed']
        assert len(ticks) == cycle['committedTicks'] >= 120
        assert len(cycle['frames']) == 120 and len({f['rgbSha256'] for f in cycle['frames']}) == 120
        previous_end = 0
        for frame in cycle['frames']:
            p = root/frame['path']
            assert digest(p) == frame['pngSha256']
            with Image.open(p) as image:
                assert image.size == (608, 24) and image.mode == 'RGB'
                assert hashlib.sha256(image.tobytes()).hexdigest() == frame['rgbSha256']
            assert int(frame['endedNs']) >= int(frame['startedNs']) >= previous_end
            previous_end = int(frame['endedNs'])
            assert trace[frame['precedingPresentSequence']]['stage'] == 'present-submitted'
            assert frame['observedTraceSequence'] <= cycle['liveEndSequence']
            frame_count += 1
        with Image.open(root/f'cycle-{index + 1:02}/live-panel.png') as live, Image.open(root/f'cycle-{index + 1:02}/closed-panel.png') as closed:
            assert live.size == closed.size == (640, 580)
            expected = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 255)] if index % 2 == 0 else [(255, 0, 255)] * 4
            positions = [(22, 554), (34, 554), (22, 566), (34, 566)]
            assert [live.getpixel(p) for p in positions] == expected
            assert [closed.getpixel(p) for p in positions] != expected
    assert raw['dpi'] == 1 and raw['clientPhysical'] == [1280, 720]
    return {'sameParentCycles': 30, 'actualDpi': 1, 'distinctComposedFrames': frame_count, 'sceneTransitions': 59, 'zeroGlyphRetirements': 30}
case('raw-scenes-completed-composition-and-UI-retirement', lifetimes)


def audio():
    outputs = [json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
    value = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    assert value == raw['audio'] and value['status'] == 'complete' and value['retired'] and not value['truncated'] and not value['clockFailed'] and value['failure'] is None
    assert len(value['records']) <= value['limit'] == 4096
    live = set(); sessions = {}; active = None; completed = set(); starts = stops = 0
    for sequence, r in enumerate(value['records']):
        assert r['sequence'] == sequence
        if r['stage'] == 'device-start-accepted':
            if active != r['session']:
                assert not live and r['session'] not in completed
                if active: completed.add(active)
                active = r['session']
            key = (r['session'], r['voice']['id']); assert key not in live; live.add(key)
            sessions.setdefault(r['session'], set()).add(r['voice']['id']); starts += 1
        elif r['stage'] == 'device-stop-issued':
            key = (r['session'], r['voice']['id']); assert key in live; live.remove(key); stops += 1
    assert not live and starts == stops == 960 and len(sessions) == 30
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert all(voices == expected for voices in sessions.values())
    for cycle in raw['cycles']:
        session = cycle['retirementEvent']['details']['originSession']
        opened = [r for r in value['records'] if r['stage'] == 'device-start-accepted' and r['session'] == session]
        closed = [r for r in value['records'] if r['stage'] == 'device-stop-issued' and r['session'] == session]
        assert len(opened) == len(closed) == 32
        assert max(int(r['unixAfterNs']) for r in opened) < int(cycle['preClose']['beforeUnixNs'])
        assert min(int(r['unixBeforeNs']) for r in closed) > int(cycle['preClose']['afterUnixNs'])
        assert max(int(r['unixAfterNs']) for r in closed) < int(cycle['postClose']['beforeUnixNs'])
    assert len(raw['inventories']) == 31 and {r['generation'] for r in raw['inventories']} == {1}
    assert len({(r['hostSession'], r['selected']) for r in raw['inventories']}) == 1
    return {'liveSessions': 30, 'matchedCursorPairs': 960, 'actualEndpointInventories': 31, 'traceRecords': len(value['records'])}
case('real-device-cursor-retirement-order-and-endpoint-brackets', audio)


def memory():
    assert len(raw['observations']) == 60
    unavailable = 0
    for boundary in raw['observations']:
        assert 1 <= len(boundary['attempts']) <= 3 and boundary['selected'] == len(boundary['attempts']) - 1
        for i, attempt in enumerate(boundary['attempts']):
            value = json.loads(attempt['stdout'])
            assert int(attempt['endedNs']) >= int(attempt['startedNs'])
            assert attempt['command'][-2:] == [str(raw['pid']), raw['birthFiletime100ns']]
            if i != boundary['selected']:
                assert value['status'] == 'NOT_RUN'; unavailable += 1
                assert int(boundary['attempts'][i + 1]['startedNs']) - int(attempt['endedNs']) >= 20000000
            else:
                assert value == boundary['value'] and value['status'] == 'MEASURED' and attempt['exit'] == 0
                assert value['rootPid'] == raw['pid'] and value['rootBirth'] == raw['birthFiletime100ns']
                assert all(p['status'] == 'MEASURED' for p in value['processes'])
                assert value['rssBytes'] == sum(p['rssBytes'] for p in value['processes'])
    baseline = raw['cycles'][0]['postClose']['rssBytes']
    growth = []; close = []
    for index, cycle in enumerate(raw['cycles']):
        assert cycle['preClose'] == raw['observations'][index * 2]['value']
        assert cycle['postClose'] == raw['observations'][index * 2 + 1]['value']
        delta = (cycle['postClose']['rssBytes'] - baseline) / 1048576
        assert delta == cycle['growthMiB'] and cycle['rssWithinBudget'] == (delta <= 32)
        assert cycle['closeWithinBudget'] == (cycle['closeMs'] <= 2000)
        growth.append(delta); close.append(cycle['closeMs'])
    assert all(g <= 32 for g in growth), f'RSS_BUDGET_EXCEEDED max={max(growth)} final={growth[-1]}'
    assert all(t <= 2000 for t in close)
    return {'samples': 60, 'unavailableAttemptsPreserved': unavailable, 'maxGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1], 'maxCloseMs': max(close)}
case('every-closed-owned-process-working-set-within-frozen-budget', memory)

base = Path('artifacts/engine-functional/r16-player-lifecycle-evidence'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
result = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'scope': 'Current ordinaryPlayer30cycles actualDPI1;not fullR16qualification', 'cases': cases, 'hashes': hashes, 'qualification': 'NOT_RUN'}
(out/'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': result['status'], 'passed': sum(c['status'] == 'PASS' for c in cases), 'total': len(cases), 'output': str(out)}))
sys.exit(0 if result['status'] == 'PASS' else 1)
