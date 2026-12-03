"""Thirty normal same-process SDK scene close/reopens; actual owned composition."""
from pathlib import Path
import hashlib

helper = Path(__file__).with_name('check-r16-mixed-player-input-window.py')
definitions, entry = helper.read_text(encoding='utf8').split('\ntry:\n', 1)
assert entry.startswith("    with (root / 'stdout.txt').open")
exec(compile(definitions, str(helper), 'exec'))
# Reuse the same owned GDI primitive; only the capture rectangle and return metadata differ.
row_source = definitions[definitions.index('def capture(name):'):definitions.index('def resize(')]
row_source = row_source.replace('def capture(name):', 'def row_capture(name):').replace('(40, 40, 640, 580)', '(56, 104, 608, 24)')
row_source += "    return {'rgbSha256': hashlib.sha256(rgb).hexdigest(), 'pngSha256': hashlib.sha256(png).hexdigest(), 'path': name + '.png', 'width': width, 'height': height}\n"
exec(compile(row_source, str(helper) + ':owned-row-capture', 'exec'))
report.update(scope='ActualDPI1 ordinary Player16 UI200/audio32 to no-UI/inactive-one-voice audio2 scene (zero playing cursors);30cycles samePID+birth. Not allDPI,sourceexport/reopen,three-repetition,steady-performance or fullR16acceptance.', cycles=[], observations=[])
observer = Path(__file__).with_name('owned-process-tree.py').resolve()


def process_sample(label):
    owned()
    boundary = {'label': label, 'attempts': []}
    report['observations'].append(boundary)
    for attempt in range(3):
        args = [sys.executable, '-X', 'utf8', str(observer), str(child.pid), report['birthFiletime100ns']]
        start = time.perf_counter_ns()
        try:
            result = subprocess.run(args, capture_output=True, text=True, encoding='utf8', timeout=10)
        except Exception as error:
            text = lambda v: v.decode('utf8', errors='replace') if isinstance(v, bytes) else v
            boundary['attempts'].append({'command': args, 'startedNs': str(start), 'endedNs': str(time.perf_counter_ns()), 'status': 'NOT_RUN', 'error': str(error), 'killed': isinstance(error, subprocess.TimeoutExpired), 'stdout': text(getattr(error, 'stdout', None)), 'stderr': text(getattr(error, 'stderr', None))})
            raise
        raw = {'command': args, 'startedNs': str(start), 'endedNs': str(time.perf_counter_ns()), 'exit': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}
        boundary['attempts'].append(raw)
        value = json.loads(result.stdout)
        if value['status'] == 'MEASURED':
            assert result.returncode == 0 and str(value['rootBirth']) == report['birthFiletime100ns']
            boundary['selected'] = attempt
            boundary['value'] = value
            owned()
            return value
        assert value['status'] == 'NOT_RUN'
        if attempt < 2: time.sleep(.020)
    raise AssertionError('All fixed process observations unavailable')


def stage(name):
    return [row for row in trace() if row['stage'] == name]


def settle():
    count = len(stage('present-submitted'))
    wait(lambda: len(stage('present-submitted')) >= count + 4)


def colors():
    return [pixel(x, y) for x, y in [(62, 594), (74, 594), (62, 606), (74, 606)]]


try:
    with (root/'stdout.txt').open('w', encoding='utf8') as stdout, (root/'stderr.txt').open('w', encoding='utf8') as stderr:
        args = [binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace', '--audio-device-stdio']
        report['command'] = args
        child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=stdout, stderr=stderr, cwd=root)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        report['hwnd'] = int(hwnd)
        owned()
        assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)
        report['dpi'] = user.GetDpiForWindow(hwnd) / 96
        assert report['dpi'] == 1
        client = wintypes.RECT()
        assert user.GetClientRect(hwnd, ctypes.byref(client))
        report['clientPhysical'] = [client.right, client.bottom]
        assert report['clientPhysical'] == [1280, 720]
        attached = wait(lambda: next((r for r in device_rows() if r['requestId'] == 'device:attached'), None), 15)
        report['inventories'] = [inventory(attached, 'initial')]
        for cycle in range(30):
            name = f'cycle-{cycle + 1:02}'
            folder = root/name; folder.mkdir()
            record = {'cycle': cycle + 1, 'pid': child.pid, 'birthFiletime100ns': report['birthFiletime100ns'], 'frames': [], 'status': 'FAIL'}
            report['cycles'].append(record)
            expected = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]] if cycle % 2 == 0 else [[255, 0, 255]] * 4
            if cycle:
                boundary = len(stage('persistence'))
                press(66 if cycle % 2 == 0 else 67)
                wait(lambda: len(stage('persistence')) == boundary + 1, 15)
            wait(lambda: colors() == expected, 15)
            record['openSequence'] = trace()[-1]['sequence']
            record['imageColors'] = colors()
            seen = set()
            deadline = time.perf_counter() + 20
            while len(record['frames']) < 120:
                assert time.perf_counter() < deadline, '120distinct completed captures timed out'
                previous = stage('present-submitted')[-1]['sequence']
                wait(lambda: stage('present-submitted')[-1]['sequence'] > previous)
                before = time.perf_counter_ns()
                frame = row_capture(name + '/frame-' + str(len(record['frames']) + 1).zfill(3))
                frame.update(startedNs=str(before), endedNs=str(time.perf_counter_ns()), precedingPresentSequence=previous, observedTraceSequence=trace()[-1]['sequence'])
                if frame['rgbSha256'] not in seen:
                    seen.add(frame['rgbSha256']); record['frames'].append(frame)
            capture(name + '/live-panel')
            record['liveEndSequence'] = trace()[-1]['sequence']
            record['committedTicks'] = len([r for r in trace() if record['openSequence'] < r['sequence'] <= record['liveEndSequence'] and r['stage'] == 'inputs-committed'])
            assert record['committedTicks'] >= 120
            record['preClose'] = process_sample(name + '-live')
            boundary = len(stage('persistence'))
            retire_count = len(stage('ui-retired'))
            start = time.perf_counter_ns()
            press(78)
            wait(lambda: len(stage('persistence')) == boundary + 1, 15)
            record['closeMs'] = (time.perf_counter_ns() - start) / 1e6
            assert len(stage('ui-retired')) == retire_count + 1
            record['retirementEvent'] = stage('ui-retired')[-1]
            retired = record['retirementEvent']['details']['retirement']
            assert retired['status'] == 'completed' and retired['after']['closed']
            assert retired['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
            settle()
            record['postClose'] = process_sample(name + '-closed')
            record['growthMiB'] = (record['postClose']['rssBytes'] - report['cycles'][0]['postClose']['rssBytes']) / 1048576
            record['rssWithinBudget'] = record['growthMiB'] <= 32
            record['closeWithinBudget'] = record['closeMs'] <= 2000
            report['inventories'].append(inventory(report['inventories'][-1], name + '-closed'))
            capture(name + '/closed-panel')
            record['status'] = 'PASS' if record['rssWithinBudget'] and record['closeWithinBudget'] else 'FAIL'
            (root/'partial.json').write_text(json.dumps(report, indent=2), encoding='utf8')
        post(0x10)
        child.wait(timeout=5)
        assert child.returncode == 0
    outputs = [json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
    report['close'] = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
    report['audio'] = audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    assert report['close']['ok'] and report['close']['close']['status'] == 'completed'
    assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
    stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
    assert len(starts) == len(stops) == 960
    assert len({r['session'] for r in starts}) == 30
    live = set(); active = None; retired_sessions = set()
    for row in audio['records']:
        if row['stage'] == 'device-start-accepted':
            if row['session'] != active:
                assert not live and row['session'] not in retired_sessions
                if active: retired_sessions.add(active)
                active = row['session']
            key = (row['session'], row['voice']['id']); assert key not in live; live.add(key)
        elif row['stage'] == 'device-stop-issued':
            key = (row['session'], row['voice']['id']); assert key in live; live.remove(key)
    assert not live
    report['maxGrowthMiB'] = max(c['growthMiB'] for c in report['cycles'])
    assert all(c['status'] == 'PASS' for c in report['cycles']), 'Lifecycle budget failed;all30cycles retained'
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned(); user.PostMessageW(hwnd, 0x10, 0, 0); child.wait(timeout=5)
        except Exception:
            if child.poll() is None: child.kill(); child.wait(timeout=3)
    try: report['trace'] = trace()
    except Exception:
        report['failures'].append(traceback.format_exc())
        report['trace'] = []
        for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
            try: value = json.loads(line)
            except ValueError: continue
            if value.get('kind') == 'native-window-input-trace/1': report['trace'].append(value)
    (root/'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({k: report[k] for k in ['status', 'scope', 'failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
