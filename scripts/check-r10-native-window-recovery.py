"""Actual Winit recovery keys via posted Win32 events; not physical input timing."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'artifacts/r10-native-window-recovery-winit-v1'
BASE.mkdir(parents=True, exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
sources = list((ROOT / 'crates/player/src').glob('*.rs')) + [ROOT / p for p in [
    'scripts/check-r10-native-window-recovery.py', 'docs/testing/R10-NATIVE-WINDOW-RECOVERY-v1.json']]
before = {str(p.relative_to(ROOT)): digest(p) for p in sources}
report = {'status': 'FAIL', 'sources': before, 'cycles': [],
          'scope': 'Real Winit window, posted Win32 keyboard messages, production load receipts and title; no hardware-input timing or pixel qualification'}
child = None
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]

def title(hwnd):
    buffer = ctypes.create_unicode_buffer(1024)
    user.GetWindowTextW(hwnd, buffer, len(buffer))
    return buffer.value

def window():
    matches = []
    @callback
    def visit(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == child.pid and 'R10 recovery window' in title(hwnd):
            matches.append(hwnd)
        return True
    user.EnumWindows(visit, 0)
    return matches[0] if matches else None

def wait(predicate):
    until = time.monotonic() + 20
    while time.monotonic() < until:
        assert child.poll() is None, 'Player exited before recovery completed'
        value = predicate()
        if value:
            return value
        time.sleep(.02)
    raise AssertionError('window transition timed out')

def key(hwnd, vk):
    scan = user.MapVirtualKeyW(vk, 0)
    assert user.PostMessageW(hwnd, 0x100, vk, 1 | scan << 16)
    assert user.PostMessageW(hwnd, 0x101, vk, 1 | scan << 16 | 3 << 30)

def records():
    result = []
    for line in (OUT / 'stderr.txt').read_text(encoding='utf-8').splitlines():
        try:
            result.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return result

try:
    build = subprocess.run(['cargo', 'build', '-p', 'ai-game-player', '--bin', 'ai-game-player'], cwd=ROOT,
                           capture_output=True, text=True, encoding='utf-8', timeout=180)
    (OUT / 'build.txt').write_text(build.stdout + build.stderr, encoding='utf-8')
    assert build.returncode == 0, build.stderr
    binary = OUT / 'Player.exe'
    shutil.copyfile(ROOT / 'target/debug/ai-game-player.exe', binary)
    scene = json.loads((ROOT / 'fixtures/r10/native-render-2d/scenes/main.game.json').read_text(encoding='utf-8'))
    registry = json.loads((ROOT / 'fixtures/r10/native-render-2d/capabilities/native-components.json').read_text(encoding='utf-8'))
    code = """exports.movement={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});
      if(ctx.tick===1&&ctx.takePersistenceResult(ctx.getState().save)?.outcome.status!=='saved')throw Error('missing save');
      if(ctx.readInput('input:move')===1)throw Error('recoverable key failure');
      ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.tick/100);
    }};"""
    program = {'version': 'native-player/2', 'program': {
        'op': 'open', 'project_revision': hashlib.sha256(code.encode()).hexdigest(),
        'input_actions': {'input:move': 'number'}, 'persistence': 'native-persistence-mailbox/1',
        'registry': registry, 'objects': [o['id'] for o in scene['objects']],
        'components': [[{'object': o['id'], 'component': c['id']}, {'component_type': c['type'], 'value': c['data']}]
                       for o in scene['objects'] for c in o['components']],
        'modules': [{'id': 'fixture:movement', 'source': 'movement.js', 'code': code}],
        'systems': [{'id': 'fixture:movement', 'module': 'fixture:movement', 'export': 'movement',
                     'writable': [{'object': 'fixture:actor', 'component': 'instance:transform'}], 'object_namespace': 'fixture'}], 'seed': 7}}
    package = {'schemaVersion': '2.0.0', 'kind': 'ai-game-studio/player-package',
               'project': {'id': 'fixture:recovery-window', 'name': 'R10 recovery window', 'version': '1'},
               'scene': scene, 'inputActions': [{'id': 'input:move', 'keys': ['KeyW']}],
               'runtime': {'tickRate': 60, 'manifest': {}, 'modules': [], 'memoryBytes': 268435456,
                           'stackBytes': 1048576, 'native': program}}
    package_file = OUT / 'player-package.json'
    package_file.write_text(json.dumps(package), encoding='utf-8')
    env = dict(os.environ, LOCALAPPDATA=str(OUT / 'host-data'), PATH=str(Path(os.environ['SystemRoot']) / 'System32'))
    slot = OUT / 'host-data/AI Game Player/saves' / hashlib.sha256(b'fixture:recovery-window').hexdigest() / 'campaign.json'
    with (OUT / 'stdout.txt').open('w', encoding='utf-8') as stdout, (OUT / 'stderr.txt').open('w', encoding='utf-8') as stderr:
        child = subprocess.Popen([str(binary), '--package', str(package_file), '--native-debug-controls'],
                                 cwd=OUT, env=env, stdout=stdout, stderr=stderr)
        hwnd = wait(window)
        wait(lambda: slot.exists() and any(r.get('reason') == 'persistence' for r in records()))
        saved = slot.read_bytes()
        for cycle in range(3):
            # Hold until the Winit failure receipt: an immediate release can coalesce into the same Tick.
            scan = user.MapVirtualKeyW(0x57, 0)
            assert user.PostMessageW(hwnd, 0x100, 0x57, 1 | scan << 16)
            wait(lambda: 'F9: load campaign' in title(hwnd))
            assert user.PostMessageW(hwnd, 0x101, 0x57, 1 | scan << 16 | 3 << 30)
            stopped = title(hwnd)
            failures = [r for r in records() if r.get('kind') == 'native-failure/1']
            assert len(failures) == cycle + 1
            assert failures[-1]['diagnostic']['code'] == 'SDK_SYSTEM_FAILED'
            if cycle == 0:
                slot.write_text('{', encoding='utf-8')
                key(hwnd, 0x78)
                wait(lambda: 'Save could not be loaded' in title(hwnd))
                slot.write_bytes(saved)
            key(hwnd, 0x78)
            wait(lambda: title(hwnd) == 'R10 recovery window')
            loaded = [r for r in records() if r.get('kind') == 'native-recovery/1' and r.get('receipt', {}).get('status') == 'loaded']
            assert len(loaded) == cycle + 1 and loaded[-1]['tick'] == 1
            assert slot.read_bytes() == saved
            report['cycles'].append({'stoppedTitle': stopped, 'failure': failures[-1], 'load': loaded[-1]})
            time.sleep(.1)
        # Fail again and exercise the advertised Esc close path.
        assert user.PostMessageW(hwnd, 0x100, 0x57, 1 | scan << 16)
        wait(lambda: 'F9: load campaign' in title(hwnd))
        key(hwnd, 0x1b)
        assert child.wait(timeout=10) == 0
    assert before == {str(p.relative_to(ROOT)): digest(p) for p in sources}
    report.update(status='PASS', pid=child.pid, binaryHash=digest(binary), packageHash=digest(package_file), exitCode=child.returncode)
except Exception as error:
    report['error'] = repr(error)
finally:
    if child is not None and child.poll() is None:
        child.kill()
        child.wait()
    (OUT / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'output': str(OUT), 'error': report.get('error')}), flush=True)
raise SystemExit(0 if report['status'] == 'PASS' else 1)
