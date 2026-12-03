"""Paired UI input across real owned-window DPI changes, no synthetic DPI event."""
from pathlib import Path

movement_helper = Path('scripts/engine/measure-r16-player-warm-dpi-rotation.py')
prefix = movement_helper.read_text(encoding='utf8').split('\nneedle = ', 1)[0]
exec(compile(prefix, str(movement_helper), 'exec'))
report.update(scope='Existing paired input/half-open routing across actual96/192DPI in one ordinary parent;partialmatrix only.', cases=[])


def pair_event(kind, down, x=600):
    owned()
    if kind == 'pointer':
        px, py = round(x*report['dpi']), round(116*report['dpi'])
        packed = (py << 16) | px
        post(0x200, 1 if down else 0, packed)
        post(0x201 if down else 0x202, 1 if down else 0, packed)
    else:
        code = 13 if kind == 'enter' else 32
        scan = u.MapVirtualKeyW(code, 0)
        post(0x100 if down else 0x101, code, 1 | scan << 16 | (0 if down else 3 << 30))


def decisions_since(boundary):
    return [r for r in trace()[boundary:] if r['stage'] == 'input-decision']


try:
    with (root/'stdout.jsonl').open('w', encoding='utf8') as stdout, (root/'stderr.jsonl').open('w', encoding='utf8') as stderr:
        child = subprocess.Popen([binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace'], stdout=stdout, stderr=stderr, cwd=root)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        owned()
        wait(lambda: tick() >= 120, 15)
        report['dpi'] = 1
        report['clientPhysical'] = [1280, 720]
        assert geometry(hwnd, 96)
        action('pointer')
        settle()
        setup = [r for r in trace() if r['stage'] == 'input-decision']
        assert len(setup) == 1 and setup[0]['details']['action'] == 'ui:activate' and setup[0]['details']['accepted']
        report['setup'] = setup[0]
        for index, kind in enumerate(['pointer', 'enter', 'space']*2 + ['pointer', 'pointer']):
            boundary = len(trace())
            source_dpi = int(report['dpi']*96)
            target = 192 if source_dpi == 96 else 96
            row = {'id': index, 'kind': kind, 'boundary': boundary, 'sourceDpi': source_dpi, 'targetDpi': target,
                   'expectedActivation': index < 6, 'status': 'FAIL'}
            report['cases'].append(row)
            pair_event(kind, True)
            settle()
            assert decisions_since(boundary) == [], 'ACTIVATED_ON_DOWN'
            _, row['move'] = move(target, 'case-'+str(index)+'-held')
            assert decisions_since(boundary) == [], 'ACTIVATED_DURING_DPI_MOVE'
            row['releaseBoundary'] = len(trace())
            row['releaseX'] = 600 if index < 6 else 664
            pair_event(kind, False, row['releaseX'])
            settle()
            decisions = decisions_since(boundary)
            if index < 6:
                assert len(decisions) == 1, 'RELEASE_NOT_EXACTLY_ONE_ACTIVATION'
                d = decisions[0]
                assert d['details']['action'] == 'ui:activate' and d['details']['value'] == 1 and d['details']['accepted']
                sequence = d['details']['receipt']['sequence']
                commits = [r for r in trace()[boundary:] if r['stage'] == 'inputs-committed' and sequence in r['details']['sequences']]
                assert len(commits) == 1 and commits[0]['tick'] > d['tick']
                row.update(decision=d, commit=commits[0])
            else:
                assert decisions == [], 'HALF_OPEN_RELEASE_ACTIVATED_OR_LEAKED'
            row['duplicateBoundary'] = len(trace())
            pair_event(kind, False, row['releaseX'])
            settle()
            assert decisions_since(row['duplicateBoundary']) == [], 'DUPLICATE_RELEASE_ACTIVATED_OR_LEAKED'
            rgb, sample = capture((40, 40, 640, 580))
            row['releasedPanel'] = {**sample, 'png': png('case-'+str(index)+'-released', rgb, sample)}
            row.update(endBoundary=len(trace()), status='PASS')
        owned()
        post(0x10)
        child.wait(timeout=5)
        assert child.returncode == 0
    outputs = [json.loads(line) for line in (root/'stdout.jsonl').read_text(encoding='utf8').splitlines()]
    closed = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
    audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    report.update(close=closed, audio=audio)
    assert closed['ok'] and closed['close']['status'] == 'completed'
    retired = closed['close']['nativeUiRetirement']
    assert retired['status'] == 'completed' and retired['after']['closed']
    assert retired['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
    assert retired['after']['paintNodes'] == retired['after']['paintItems'] == 0
    assert retired['before']['activated'] == 7
    assert next(r for r in retired['before']['retained'] if r['id'] == 'row-000')['text'] == '触发7'
    assert len([r for r in retired['before']['retained'] if r['id'].startswith('row-')]) == 20
    assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
    stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert len(starts) == len(stops) == 32
    assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
    assert len({(r['session'], r['execution'], r['revision']) for r in starts+stops}) == 1
    assert all(r['tick'] <= 120 for r in starts)
    assert all(r['tick'] >= report['cases'][5]['commit']['tick'] for r in stops)
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned(); post(0x10); child.wait(timeout=5)
        except Exception:
            if child.poll() is None:
                child.kill(); child.wait(timeout=3)
    report['trace'] = trace()
    (root/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'failures': report['failures']}))
raise SystemExit(report['status'] != 'PASS')
