"""Ordinary Player window, frozen SDK ticks and separate continuous endpoint PCM."""
import ctypes
from ctypes import wintypes as w
import json
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
import traceback

binary, package, observer_binary, destination = sys.argv[1:5]
cursor_trace = '--cursor-trace' in sys.argv[5:]
out = Path(destination)
out.mkdir(parents=True, exist_ok=False)
capture = out / 'loopback'
capture.mkdir()
project_name = json.loads(Path(package).read_text(encoding='utf-8'))['project']['name']
user = ctypes.WinDLL('user32', use_last_error=True)
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
callback_type = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
user.EnumWindows.argtypes = [callback_type, w.LPARAM]
user.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
user.IsWindowVisible.argtypes = [w.HWND]
user.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
kernel.QueryPerformanceCounter.argtypes = [ctypes.POINTER(ctypes.c_longlong)]
kernel.QueryPerformanceFrequency.argtypes = [ctypes.POINTER(ctypes.c_longlong)]
kernel.GetSystemTimePreciseAsFileTime.argtypes = [ctypes.POINTER(w.FILETIME)]
kernel.GetSystemTimePreciseAsFileTime.restype = None
frequency = ctypes.c_longlong()
assert kernel.QueryPerformanceFrequency(ctypes.byref(frequency))
player = observer = None
hwnd = None
threads = []
rows, trace = [], []
observer_events, device_events = queue.Queue(), queue.Queue()
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'scope': 'Ordinary debug Player frozen SDK journey capture; numerical/transition/counter/Release acceptance separate.', 'clockBridges': [], 'requests': []}


def utc_ns():
    # Same explicit Windows UTC clock as the maintained Studio observer.
    # Python 3.12 time.time_ns may use the coarser wall-clock API on Windows.
    value = w.FILETIME()
    kernel.GetSystemTimePreciseAsFileTime(ctypes.byref(value))
    return (((value.dwHighDateTime << 32) | value.dwLowDateTime) - 116444736000000000) * 100


def clock_bridge():
    counter = ctypes.c_longlong()
    before = utc_ns()
    assert kernel.QueryPerformanceCounter(ctypes.byref(counter))
    after = utc_ns()
    value = {'unixBeforeNs': str(before), 'unixAfterNs': str(after), 'qpc100ns': counter.value * 10_000_000 // frequency.value,
             'utcApi': 'GetSystemTimePreciseAsFileTime'}
    report['clockBridges'].append(value)
    return value


def reader(stream, path, sink, event_queue=None):
    with path.open('wb') as file:
        for line in iter(stream.readline, b''):
            file.write(line)
            file.flush()
            try:
                row = json.loads(line)
                sink.append(row)
                if event_queue and (event_queue is observer_events or row.get('protocol') == 'native-audio-device/1'):
                    event_queue.put(row)
            except (ValueError, UnicodeError):
                continue


def stream_thread(stream, path, sink, event_queue=None):
    thread = threading.Thread(target=reader, args=(stream, path, sink, event_queue), daemon=True)
    thread.start()
    threads.append(thread)


def observer_request(op):
    observer.stdin.write(json.dumps({'op': op}).encode() + b'\n')
    observer.stdin.flush()
    reply = observer_events.get(timeout=10)
    assert reply.get('op') == op, reply
    return reply


def tick():
    return max((r.get('tick', 0) for r in trace if r.get('stage') == 'inputs-committed'), default=0)


def wait(predicate, timeout=24):
    deadline = time.monotonic() + timeout
    next_bridge = 0
    while time.monotonic() < deadline:
        assert player.poll() is None, 'Owned Player exited early'
        if time.monotonic() >= next_bridge:
            clock_bridge()
            next_bridge = time.monotonic() + .25
        value = predicate()
        if value:
            return value
        time.sleep(.01)
    raise AssertionError('Ordinary SDK journey timed out')


def window():
    found = []
    @callback_type
    def visit(handle, _):
        pid = w.DWORD()
        user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == player.pid and user.IsWindowVisible(handle):
            title = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(handle, title, 512)
            if project_name in title.value:
                found.append(handle)
        return True
    user.EnumWindows(visit, 0)
    return found[0] if found else None


def close_window():
    pid = w.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    assert pid.value == player.pid
    assert user.PostMessageW(hwnd, 0x10, 0, 0)


def inventory(snapshot, number):
    request = {'protocol': 'native-audio-device/1', 'requestId': 'journey:inventory-' + str(number), 'hostSession': snapshot['hostSession'], 'inventoryRevision': snapshot['inventoryRevision'], 'operation': {'op': 'inventory'}}
    report['requests'].append({'request': request, 'tick': tick(), 'clock': clock_bridge()})
    player.stdin.write(json.dumps(request).encode() + b'\n')
    player.stdin.flush()
    reply = device_events.get(timeout=10)
    assert reply['requestId'] == request['requestId'], reply
    return reply


try:
    observer = subprocess.Popen([observer_binary, str(capture)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    stream_thread(observer.stdout, capture / 'stdout.jsonl', [], observer_events)
    stream_thread(observer.stderr, capture / 'stderr.txt', [])
    ready = observer_events.get(timeout=15)
    assert ready['status'] == 'ready' and ready['discontinuityFlags'] == 'RAW_WASAPI_GETBUFFER'
    report['observerReady'] = ready
    time.sleep(.25)
    clock_bridge()
    report['captureStart'] = observer_request('start')
    time.sleep(.55)  # Frozen half-second silence before starting the actual host.
    command = [binary, '--package', package, '--native-window-input-trace', '--audio-device-stdio']
    if cursor_trace:
        command.append('--native-audio-cursor-trace')
    report['command'] = command
    report['launchClock'] = clock_bridge()
    player = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    report['pid'] = player.pid
    stream_thread(player.stdout, out / 'player-stdout.jsonl', rows, device_events)
    stream_thread(player.stderr, out / 'player-stderr.jsonl', trace)
    snapshot = device_events.get(timeout=15)
    assert snapshot['requestId'] == 'device:attached', snapshot
    hwnd = wait(window)
    wait(lambda: tick() >= 60)
    for number in range(3):
        snapshot = inventory(snapshot, number)
        if snapshot['error'] is None:
            break
        assert snapshot['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE', snapshot
    assert snapshot['error'] is None and snapshot['status'] == 'ready', snapshot
    available = [d for d in snapshot['devices'] if d['available']]
    assert len(available) == ready['endpointCount'] == 1
    assert snapshot['selected'] == available[0]['id'] and available[0]['label'] == ready['endpoint']
    report['inventory'] = snapshot
    wait(lambda: tick() >= 700)
    if cursor_trace:
        # Generation is monotonic within this concrete host. Bracketing the
        # journey with real inventory replies proves no endpoint replacement.
        initial_inventory = snapshot
        for number in range(3, 6):
            snapshot = inventory(snapshot, number)
            if snapshot['error'] is None:
                break
            assert snapshot['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE', snapshot
        assert snapshot['error'] is None and snapshot['status'] == 'ready'
        assert snapshot['generation'] == initial_inventory['generation'] == 1
        assert snapshot['hostSession'] == initial_inventory['hostSession']
        assert snapshot['selected'] == initial_inventory['selected']
        report['terminalInventory'] = snapshot
    report['lastTick'] = tick()
    report['closeClock'] = clock_bridge()
    close_window()
    player.wait(timeout=8)
    assert player.returncode == 0, player.returncode
    time.sleep(.55)
    report['captureStop'] = observer_request('stop')
    observer.stdin.close()
    observer.wait(timeout=8)
    assert observer.returncode == 0, observer.returncode
    for thread in threads:
        thread.join(timeout=3)
    report['lastTick'] = tick()
    terminal = [r for r in rows if r.get('kind') == 'ai-game-player/native-close-probe']
    assert len(terminal) == 1 and terminal[0]['ok'] and terminal[0]['close']['status'] == 'completed'
    assert not any(r.get('stage') == 'trace-truncated' for r in trace)
    if cursor_trace:
        cursor = [r for r in rows if r.get('kind') == 'native-audio-cursor-trace/1']
        assert len(cursor) == 1 and cursor[0]['status'] == 'complete'
        assert cursor[0]['retired'] and not cursor[0]['truncated'] and not cursor[0]['clockFailed']
        report['cursorTrace'] = cursor[0]
    report['terminal'] = terminal[0]
    report['traceRows'] = len(trace)
    report['status'] = 'CAPTURED_NOT_QUALIFIED'
except Exception:
    report['error'] = traceback.format_exc()
finally:
    if player and player.poll() is None:
        try:
            hwnd = hwnd or window()
            if hwnd:
                close_window()
                player.wait(timeout=5)
        except Exception:
            pass
        if player.poll() is None:
            player.kill()
            player.wait(timeout=3)
    if observer and observer.poll() is None:
        observer.kill()
        observer.wait(timeout=3)
    for thread in threads:
        thread.join(timeout=3)
    report['playerExit'] = player.returncode if player else None
    report['observerExit'] = observer.returncode if observer else None
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'CAPTURED_NOT_QUALIFIED' else 1)
