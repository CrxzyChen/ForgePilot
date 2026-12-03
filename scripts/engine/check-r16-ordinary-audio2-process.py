"""Actual owned Player windows and native device JSONL; no injected host."""
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
import traceback
from audio2_loopback_observer import LoopbackObserver

binary, package, destination, mode = sys.argv[1:5]
out = Path(destination)
out.mkdir(parents=True, exist_ok=True)
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.IsWindowVisible.argtypes = [wintypes.HWND]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
child = None
hwnd = None
readers = []
events = queue.Queue()
traces = []
rows = []
report = {'status': 'FAIL', 'mode': mode, 'cases': [], 'requests': [], 'failures': [], 'skips': [], 'qualification': 'NOT_RUN'}
project_name = json.loads(Path(package).read_text(encoding='utf-8'))['project']['name']
observer = None


def read_stream(stream, filename, is_stdout):
    with (out / filename).open('wb') as sink:
        for line in iter(stream.readline, b''):
            sink.write(line)
            sink.flush()
            try:
                row = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            if is_stdout:
                rows.append(row)
                if row.get('protocol') == 'native-audio-device/1':
                    events.put(row)
            else:
                traces.append(row)


def wait(predicate, timeout=12):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        assert child.poll() is None, 'Owned Player exited before observation'
        value = predicate()
        if value:
            return value
        time.sleep(.01)
    raise AssertionError('Ordinary Player observation timed out')


def window():
    found = []
    @callback
    def visit(handle, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == child.pid and user.IsWindowVisible(handle):
            title = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(handle, title, 512)
            if project_name in title.value:
                found.append(handle)
        return True
    user.EnumWindows(visit, 0)
    return found[0] if found else None


def owned_close():
    assert child.poll() is None
    pid = wintypes.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    assert pid.value == child.pid, 'Window no longer belongs to this child'
    assert user.PostMessageW(hwnd, 0x10, 0, 0)


def tick():
    return max((r.get('tick', 0) for r in traces if r.get('stage') == 'present-submitted'), default=-1)


def reply(request_id):
    row = events.get(timeout=10)
    assert row['requestId'] == request_id, row
    assert set(row) == {'protocol', 'requestId', 'hostSession', 'inventoryRevision', 'generation', 'status', 'selected', 'devices', 'error'}, row
    return row


def send(raw, expected_id):
    report['requests'].append({'raw': raw, 'tick': tick()})
    child.stdin.write(raw.encode('utf-8') + b'\n')
    child.stdin.flush()
    return reply(expected_id)


def request(snapshot, operation, **overrides):
    value = {'protocol': 'native-audio-device/1', 'requestId': 'request:' + str(len(report['requests'])), 'hostSession': snapshot['hostSession'], 'inventoryRevision': snapshot['inventoryRevision'], 'operation': operation}
    value.update(overrides)
    return send(json.dumps(value), value['requestId'])


def success(row):
    assert row['error'] is None, row
    return row


try:
    if len(sys.argv) > 5:
        observer = LoopbackObserver(sys.argv[5], out / 'loopback')
        observer.capture('initial')
    args = [binary, '--package', package, '--native-window-input-trace', '--audio-device-stdio']
    report['command'] = args
    child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    report['pid'] = child.pid
    for stream, name, stdout in [(child.stdout, 'stdout.jsonl', True), (child.stderr, 'stderr.jsonl', False)]:
        thread = threading.Thread(target=read_stream, args=(stream, name, stdout), daemon=True)
        thread.start()
        readers.append(thread)
    snapshot = reply('device:attached')
    hwnd = wait(window)
    wait(lambda: tick() >= 3)
    report['cases'].append({'id': 'owned-ordinary-window-and-stdio-attached', 'status': 'PASS', 'tick': tick()})
    # An already queued automatic startup inventory may complete after attachment.
    for _ in range(3):
        snapshot = request(snapshot, {'op': 'inventory'})
        if snapshot['error'] is None:
            break
        assert snapshot['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE', snapshot
    success(snapshot)
    devices = snapshot['devices']
    report['inventory'] = snapshot
    available = [d for d in devices if d['available']]
    assert available, 'Actual native output endpoint unavailable'
    selected = next(d for d in available if d['isDefault'])
    assert selected['id'].startswith('audio-device:'), selected
    snapshot = success(request(snapshot, {'op': 'select', 'device': selected['id']}))
    assert snapshot['status'] == 'ready' and snapshot['selected'] == selected['id'], snapshot
    generation = snapshot['generation']
    report['selected'] = snapshot
    if observer:
        assert observer.ready['endpointCount'] == len(available) == 1
        assert observer.ready['endpoint'] == selected['label']
        observer.capture('playing')
    for raw in ['{', '{"protocol":"native-audio-device/1","protocol":"native-audio-device/1"}', json.dumps({'protocol': 'native-audio-device/1', 'requestId': 'bad:extra', 'hostSession': snapshot['hostSession'], 'inventoryRevision': snapshot['inventoryRevision'], 'operation': {'op': 'inventory'}, 'extra': True})]:
        rejected = send(raw, 'invalid')
        assert rejected['error']['code'] == 'NATIVE_AUDIO_DEVICE_REQUEST', rejected
        assert rejected['generation'] == generation and rejected['status'] == 'ready', rejected
    for override, code in [({'hostSession': 'session:stale'}, 'NATIVE_AUDIO_HOST_SESSION'), ({'inventoryRevision': snapshot['inventoryRevision'] + 1}, 'NATIVE_AUDIO_INVENTORY_STALE')]:
        rejected = request(snapshot, {'op': 'inventory'}, **override)
        assert rejected['error']['code'] == code and rejected['generation'] == generation, rejected
    report['cases'].append({'id': 'strict-framing-and-stale-requests-preserve-generation', 'status': 'PASS'})
    snapshot = success(request(snapshot, {'op': 'recover', 'device': selected['id']}))
    assert snapshot['status'] == 'ready' and snapshot['generation'] == generation + 1, snapshot
    report['recovered'] = snapshot
    if observer:
        observer.capture('recovered')
    report['cases'].append({'id': 'actual-semantic-selection-and-same-endpoint-recovery', 'status': 'PASS'})
    if mode == 'close':
        snapshot = success(request(snapshot, {'op': 'close'}))
        assert snapshot['status'] == 'closed', snapshot
        report['closed'] = snapshot
    child.stdin.close()
    if observer:
        observer.capture('closed' if mode == 'close' else 'eof')
    before = tick()
    wait(lambda: tick() >= before + 6)
    report['cases'].append({'id': 'output-close-window-continues' if mode == 'close' else 'control-eof-window-continues', 'status': 'PASS', 'beforeTick': before, 'afterTick': tick()})
    owned_close()
    child.wait(timeout=12)
    for reader in readers:
        reader.join(timeout=3)
    assert child.returncode == 0, child.returncode
    terminal = [r for r in rows if r.get('kind') == 'ai-game-player/native-close-probe']
    assert len(terminal) == 1 and terminal[0]['ok'], terminal
    assert terminal[0]['close']['status'] == 'completed', terminal
    assert not [r for r in traces if r.get('stage') == 'trace-truncated' or r.get('kind') == 'native-audio-output/1' or r.get('status') == 'failed'], traces[-10:]
    report['terminal'] = terminal[0]
    report['cases'].append({'id': 'ordinary-owned-window-retirement', 'status': 'PASS'})
    if observer:
        observer.capture('shutdown')
        report['loopback'] = observer.verify(sys.argv[6] == 'audio', mode)
        observer.close()
        observer = None
        report['cases'].append({'id': 'ordinary-window-actual-endpoint-loopback', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            hwnd = hwnd or window()
            owned_close()
            child.wait(timeout=8)
        except Exception:
            child.kill()
            child.wait(timeout=3)
            report['forcedCleanup'] = True
    for reader in readers:
        reader.join(timeout=3)
    if observer:
        try:
            observer.close()
        except Exception:
            report['failures'].append(traceback.format_exc())
            report['status'] = 'FAIL'
    report['exitCode'] = child.returncode if child else None
    (out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'status': report['status'], 'failures': report['failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
