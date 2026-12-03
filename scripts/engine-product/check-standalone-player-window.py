"""Owned portable Player: same posted journey with and without observation."""
import hashlib
import os
import sys
from pathlib import Path
import json

job = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
engine = Path(__file__).resolve().parents[1] / 'engine'
sys.path.insert(0, str(engine))
from audio2_loopback_observer import LoopbackObserver

helper = engine / 'check-r16-mixed-player-input-window.py'
definitions = helper.read_text(encoding='utf8').split('\ntry:\n', 1)[0]
assert definitions.count('R16 Player UI Input') == 1
definitions = definitions.replace('R16 Player UI Input', job['projectName'])
sys.argv = [str(__file__), job['binary'], job['package'], job['destination']]
exec(compile(definitions, str(helper), 'exec'))
inventory_path = engine / 'check-r16-mixed-player-dpi150-input-window.py'
inventory_source = inventory_path.read_text(encoding='utf8')
inventory_code = 'class MonitorInfo' + inventory_source.split('class MonitorInfo', 1)[1].split('matches = ', 1)[0]
exec(compile(inventory_code, str(inventory_path), 'exec'))
matches = [m for m in monitors if m['effectiveDpiHR'] == 0 and m['effectiveDpi'] == [96, 96]]
assert len(matches) == 1
left, top, right, bottom = matches[0]['workPhysical']
assert right-left >= 1344 and bottom-top >= 800
row_source = definitions[definitions.index('def capture(name):'):definitions.index('def resize(')]
row_source = row_source.replace('def capture(name):', 'def row_capture(name):').replace('(40, 40, 640, 580)', '(56, 104, 608, 24)')
row_source += "    return hashlib.sha256(rgb).hexdigest()\n"
exec(compile(row_source, str(helper) + ':owned-row-capture', 'exec'))
report.update(mode=job['mode'], scope='N07 actual portable window; ordinary/observed parity, not performance or acoustic qualification', stageHashes={})
observer = None
local = root / 'local-app-data'
cwd = root / 'empty-cwd'
cwd.mkdir()
env = {k: os.environ[k] for k in ['SystemRoot', 'WINDIR', 'TEMP', 'TMP'] if k in os.environ}
env.update(PATH=str(Path(os.environ['SystemRoot']) / 'System32'), LOCALAPPDATA=str(local), APPDATA=str(root/'app-data'))
save_path = local / 'AI Game Player' / 'saves' / hashlib.sha256(job['projectId'].encode()).hexdigest() / 'campaign.json'


def stable_row(label, different=None, expected=None):
    previous, since = None, time.monotonic()
    def ready():
        nonlocal previous, since
        value = row_capture(label)
        if value != previous:
            previous, since = value, time.monotonic()
        return value if time.monotonic()-since >= .20 and value != different and (expected is None or value == expected) else None
    result = wait(ready, 10)
    report['stageHashes'][label] = result
    return result


def colors():
    return [pixel(x, y) for x, y in [(62, 594), (74, 594), (62, 606), (74, 606)]]


try:
    observer = LoopbackObserver(job['observer'], root/'loopback')
    baseline = observer.capture('initial')
    assert all(a < .0001 for a in baseline['amplitudes']), baseline
    args = [binary]
    if job['mode'] == 'observed':
        args += ['--native-window-input-trace', '--native-audio-cursor-trace']
    report['command'] = args
    report['environment'] = env
    with (root/'stdout.txt').open('w', encoding='utf8') as stdout, (root/'stderr.txt').open('w', encoding='utf8') as stderr:
        child = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr, cwd=cwd, env=env)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        owned()
        assert user.SetWindowPos(hwnd, wintypes.HWND(-1), left+16, top+16, 0, 0, 0x01 | 0x10)
        def ready_geometry():
            rect = wintypes.RECT()
            assert user.GetClientRect(hwnd, ctypes.byref(rect))
            return user.GetDpiForWindow(hwnd) == 96 and [rect.right, rect.bottom] == [1280,720]
        wait(ready_geometry)
        report['dpi'] = 1
        main_colors = [[255,0,0],[0,255,0],[0,0,255],[255,255,255]]
        wait(lambda: colors() == main_colors)
        initial = stable_row('initial')
        playing = observer.capture('playing')
        assert all(a > .0001 for a in playing['amplitudes']), playing
        press(90)  # Z: value 23 via ordinary keyboard mapping.
        saved_pixels = stable_row('value-23', different=initial)
        press(83)
        report['saveReadAttempts'] = []
        def readable_save():
            try:
                return save_path.read_bytes()
            except (FileNotFoundError, PermissionError) as error:
                report['saveReadAttempts'].append({'error':type(error).__name__, 'winerror':getattr(error,'winerror',None)})
                return None
        # A visible Windows path can still return an access/sharing denial.
        # Only a successful bounded read establishes readiness; its cause is not inferred.
        save_bytes = wait(readable_save)
        envelope = json.loads(save_bytes)
        payload = json.loads(envelope['payload'])
        checkpoint = json.loads(payload['checkpointJson'])
        state = checkpoint['state']['systems']
        values = [v['value'] for v in state.values() if isinstance(v, dict) and 'value' in v]
        assert values == [23], values
        report['savedValue'] = values[0]
        report['save'] = {'path': str(save_path), 'sha256': hashlib.sha256(save_bytes).hexdigest(), 'payload': payload}
        press(88)  # X: mutate after save.
        stable_row('value-31', different=saved_pixels)
        press(76)
        stable_row('loaded-23', expected=saved_pixels)
        press(78)
        wait(lambda: colors() == [[255,0,255]]*4)
        stable_row('alternate', expected=initial)
        capture('alternate-panel')
        press(66)
        wait(lambda: colors() == main_colors)
        before_click = stable_row('returned', expected=initial)
        click(200,116)
        stable_row('ui-click', different=before_click)
        capture('final-panel')
        after_scene = observer.capture('after-scene')
        assert all(a > .0001 for a in after_scene['amplitudes']), after_scene
        process = subprocess.run([sys.executable, '-X', 'utf8', str(engine/'owned-process-tree.py'), str(child.pid), report['birthFiletime100ns']], capture_output=True, text=True, encoding='utf8', timeout=15)
        assert process.returncode == 0, process.stderr
        tree = json.loads(process.stdout)
        assert tree['status'] == 'MEASURED' and tree['uncertainAncestry'] == []
        assert all(p['name'].lower() in ['player.exe', 'conhost.exe'] for p in tree['processes']), tree
        report['ownedTree'] = tree
        post(0x10)
        child.wait(timeout=8)
        assert child.returncode == 0
    closed = observer.capture('closed')
    assert all(a < .0001 and a < playing['amplitudes'][i]*.05 for i,a in enumerate(closed['amplitudes'])), closed
    report['loopback'] = {'ready':observer.ready,'stages':observer.stages,'scope':'OS_ENDPOINT_MIX_NOT_ACOUSTIC'}
    report['trace'] = trace()
    if job['mode'] == 'ordinary':
        assert report['trace'] == []
    else:
        rows_out = [json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf8').splitlines() if line.startswith('{')]
        audio = next(r for r in rows_out if r.get('kind') == 'native-audio-cursor-trace/1')
        assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
        active, sessions, starts, stops = set(), set(), 0, 0
        for r in audio['records']:
            key = (r['session'], r['voice']['id']) if r.get('voice') else None
            if r['stage'] == 'device-start-accepted':
                assert key not in active
                active.add(key); sessions.add(r['session']); starts += 1
                assert len(active) <= 32
            elif r['stage'] == 'device-stop-issued':
                assert key in active
                active.remove(key); stops += 1
        assert starts == stops and starts >= 96 and len(sessions) >= 3 and not active
        report['audio'] = {'starts':starts,'stops':stops,'sessions':len(sessions),'retired':True}
        assert any(r['stage'] == 'input-decision' and r['details']['action'] == 'ui:activate' and r['details']['accepted'] for r in report['trace'])
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned(); user.PostMessageW(hwnd,0x10,0,0); child.wait(timeout=5)
        except Exception:
            if child.poll() is None: child.kill(); child.wait(timeout=3)
    if observer:
        try: observer.close()
        except Exception: report['failures'].append(traceback.format_exc()); report['status']='FAIL'
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:report[k] for k in ['status','mode','failures']}))
sys.exit(0 if report['status']=='PASS' else 1)
