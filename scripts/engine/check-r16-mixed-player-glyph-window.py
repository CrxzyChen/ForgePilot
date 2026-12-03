"""Current ordinary Player aggregate bound-text pressure; not performance qualification."""
from pathlib import Path
import os

definitions = Path('scripts/engine/check-r16-mixed-player-input-window.py').read_text(encoding='utf8').split('\ntry:\n', 1)[0]
exec(compile(definitions, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))
mode = os.environ['R16_GLYPH_MODE']
assert mode in ['cold', 'pressure']
report['mode'] = mode
report['scope'] = 'Current ordinary Release UI200/audio32 bound-text aggregate glyph pressure, actual system DPI; not per-frame/cache-capacity/performance qualification'
report['captures'] = []

try:
    with (root / 'stdout.txt').open('w', encoding='utf8') as stdout, (root / 'stderr.txt').open('w', encoding='utf8') as stderr:
        command = [binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace', '--audio-device-stdio']
        report['command'] = command
        child = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=stdout, stderr=stderr, cwd=root,
                                 env={**os.environ, 'AI_GAME_PLAYER_OBSERVE_UI_WORK': '1'})
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        report['hwnd'] = int(hwnd)
        owned()
        assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)
        report['dpi'] = user.GetDpiForWindow(hwnd) / 96
        wait(lambda: tick() >= 120, 15)
        attached = wait(lambda: next((r for r in device_rows() if r['requestId'] == 'device:attached'), None))
        report['initialInventory'] = inventory(attached, 'before')
        milestones = [120] if mode == 'cold' else [120, 1024, 2304, 4352, 6384, 6505]
        for target in milestones:
            wait(lambda: tick() >= target, 50)
            name = f'tick-{target}'
            before = tick()
            capture(name)
            report['captures'].append({'file': name + '.png', 'targetTick': target,
                                       'beforeTick': before, 'afterTick': tick(), 'dpi': report['dpi']})
            print(json.dumps({'mode': mode, 'targetTick': target, 'observedTick': tick()}), flush=True)
        report['terminalInventory'] = inventory(report['initialInventory'], 'after')
        for field in ['hostSession', 'selected', 'generation']:
            assert report['initialInventory'][field] == report['terminalInventory'][field]
        assert report['initialInventory']['generation'] == 1
        report['terminalTick'] = tick()
        if mode == 'cold': assert report['terminalTick'] < 240
        post(0x10)
        child.wait(timeout=5)
        assert child.returncode == 0
    outputs = [json.loads(line) for line in (root / 'stdout.txt').read_text(encoding='utf8').splitlines()]
    report['close'] = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
    audio = report['audio'] = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
    stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert len(starts) == len(stops) == 32
    assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
    assert all(r['tick'] <= 120 for r in starts)
    assert all(r['tick'] >= report['terminalTick'] for r in stops)
    assert len({(r['session'], r['execution'], r['revision']) for r in starts + stops}) == 1
    retirement = report['close']['close']['nativeUiRetirement']
    assert report['close']['ok'] and report['close']['close']['status'] == retirement['status'] == 'completed'
    before, after = retirement['before'], retirement['after']
    assert after['closed'] and after['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
    assert before['glyphWork'] is not None
    assert len(before['retained']) == before['paintNodes'] == 24
    assert len([n for n in before['retained'] if n['id'].startswith('row-')]) == 20
    assert 0 < before['glyphResidency']['entries'] <= 2048
    assert 0 < before['glyphResidency']['leasedEntries'] <= before['glyphResidency']['entries']
    assert 0 < before['glyphResidency']['payloadBytes'] <= 33554432
    if mode == 'pressure':
        assert next(n for n in before['retained'] if n['id'] == 'row-000')['text'] == chr(0x59ff)
        assert before['glyphResidency']['entries'] == 2048
        assert before['glyphWork']['evictions'] >= 1023
    report['cases'] = [{'id': mode + '-owned-mixed-window-retirement-and-terminal-residency', 'status': 'PASS'}]
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned()
            user.PostMessageW(hwnd, 0x10, 0, 0)
            child.wait(timeout=5)
        except Exception:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=3)
    try:
        report['trace'] = trace()
    except Exception:
        report['status'] = 'FAIL'
        report['failures'].append(traceback.format_exc())
    (root / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({key: report[key] for key in ['status', 'scope', 'failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
