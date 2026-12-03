"""One addressed ordinary Player A-to-B-to-A attempt with two packet observers."""
import argparse
import ctypes
from ctypes import wintypes as w
import hashlib
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import time
import traceback


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('method')
    parser.add_argument('--inventory-only', action='store_true')
    args = parser.parse_args()
    method_path = Path(args.method).resolve()
    method = json.loads(method_path.read_text(encoding='utf8'))
    assert method['identity'] == 'r16-two-device-player-journey/1'
    for path, expected in method['hashes'].items():
        assert sha(path) == expected, 'CHANGED_INPUT: ' + path
    out = Path(tempfile.mkdtemp(prefix='inventory-' if args.inventory_only else 'attempt-', dir=method_path.parent))
    report = dict(identity=method['identity'], status='FAIL', scope='ORDINARY_PLAYER_TWO_REAL_ENDPOINTS',
                  method=str(method_path), hashes={str(method_path):sha(method_path), **method['hashes']},
                  qualification='NOT_RUN', physicalJourney='NOT_RUN', playerLaunched=False,
                  observerStreamsStarted=0, requests=[], markers=[], clockBridges=[], failures=[], changedInputs=[], skips=[])
    player = None
    observers = {}
    threads = []
    stdout_rows, trace_rows = [], []
    device_events = queue.Queue()
    reader_errors = []
    hwnd = None
    process_birth = None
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
    kernel.GetProcessTimes.argtypes = [w.HANDLE] + [ctypes.POINTER(w.FILETIME)] * 4
    kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel.OpenProcess.restype = w.HANDLE
    kernel.CloseHandle.argtypes = [w.HANDLE]
    frequency = ctypes.c_longlong()
    assert kernel.QueryPerformanceFrequency(ctypes.byref(frequency))
    project_name = json.loads(Path(method['package']).read_text(encoding='utf8'))['project']['name']

    def qpc():
        counter = ctypes.c_longlong()
        assert kernel.QueryPerformanceCounter(ctypes.byref(counter))
        return counter.value * 10_000_000 // frequency.value

    def bridge():
        before = time.time_ns()
        clock = qpc()
        after = time.time_ns()
        result = dict(unixBeforeNs=str(before), unixAfterNs=str(after), qpc100ns=clock)
        report['clockBridges'].append(result)
        return result

    def birth(handle):
        times = [w.FILETIME() for _ in range(4)]
        assert kernel.GetProcessTimes(handle, *(ctypes.byref(t) for t in times))
        return times[0].dwHighDateTime * 2**32 + times[0].dwLowDateTime

    def reader(stream, path, rows, event_queue=None, devices=False):
        try:
            with path.open('wb') as file:
                size = 0
                while True:
                    line = stream.readline(2_097_153)
                    if not line:
                        break
                    size += len(line)
                    assert len(line) <= 2_097_152 and size <= 33_554_432, 'CAPTURE_LOG_BOUND'
                    file.write(line)
                    file.flush()
                    try:
                        row = json.loads(line)
                    except (ValueError, UnicodeError):
                        continue
                    rows.append(row)
                    if event_queue is not None and (not devices or row.get('protocol') == 'native-audio-device/1'):
                        event_queue.put(row)
        except Exception:
            reader_errors.append(traceback.format_exc())

    def stream_thread(stream, path, rows, event_queue=None, devices=False):
        thread = threading.Thread(target=reader, args=(stream, path, rows, event_queue, devices), daemon=True)
        thread.start()
        threads.append(thread)

    def tick():
        return max((r.get('tick', 0) for r in trace_rows if r.get('stage') == 'inputs-committed'), default=0)

    def wait(predicate, timeout=24):
        deadline = time.monotonic() + timeout
        next_bridge = 0
        while time.monotonic() < deadline:
            assert not reader_errors, reader_errors
            assert player.poll() is None, 'OWNED_PLAYER_EXITED_EARLY'
            if time.monotonic() >= next_bridge:
                bridge()
                next_bridge = time.monotonic() + .25
            value = predicate()
            if value:
                return value
            time.sleep(.01)
        raise AssertionError('ORDINARY_SDK_JOURNEY_TIMEOUT')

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
                    found.append((handle, title.value))
            return True
        assert user.EnumWindows(visit, 0)
        assert len(found) <= 1, 'OWNED_WINDOW_AMBIGUOUS'
        if found:
            report['ownedWindowTitle'] = found[0][1]
            return found[0][0]
        return None

    def close_window():
        assert player.poll() is None and hwnd is not None
        pid = w.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        assert pid.value == player.pid, 'OWNED_WINDOW_PID_CHANGED'
        title = ctypes.create_unicode_buffer(512)
        user.GetWindowTextW(hwnd, title, 512)
        assert title.value == report['ownedWindowTitle'] and project_name in title.value, 'OWNED_WINDOW_TITLE_CHANGED'
        handle = kernel.OpenProcess(0x1000, False, pid.value)
        assert handle
        try:
            assert birth(handle) == process_birth, 'OWNED_PROCESS_BIRTH_CHANGED'
            assert user.PostMessageW(hwnd, 0x10, 0, 0)
        finally:
            kernel.CloseHandle(handle)

    def observer_request(role, op, name=None):
        actor = observers[role]
        request = dict(op=op)
        if name is not None:
            request['name'] = name
        actor['process'].stdin.write(json.dumps(request).encode() + b'\n')
        actor['process'].stdin.flush()
        reply = actor['events'].get(timeout=10)
        assert reply.get('op') == op and (name is None or reply.get('name') == name), reply
        return reply

    def marker(name, kind, action_tick=None):
        before = qpc()
        marks = {role:observer_request(role, 'mark', name) for role in observers}
        after = qpc()
        assert all(before <= r['qpc100ns'] <= after for r in marks.values()), 'OBSERVER_MARK_CLOCK'
        result = dict(name=name, kind=kind, actionTick=action_tick, observedTick=tick(),
                      qpcBefore100ns=before, qpc100ns=after, observerMarks=marks)
        report['markers'].append(result)
        return result

    def control(snapshot, operation, name):
        request = dict(protocol='native-audio-device/1', requestId='two-device:' + name,
                       hostSession=snapshot['hostSession'], inventoryRevision=snapshot['inventoryRevision'], operation=operation)
        frame = json.dumps(request).encode() + b'\n'
        assert len(frame) <= 4097
        event = dict(request=request, beforeTick=tick(), beforeQpc100ns=qpc(), clock=bridge())
        report['requests'].append(event)
        player.stdin.write(frame)
        player.stdin.flush()
        reply = device_events.get(timeout=10)
        event.update(reply=reply, afterTick=tick(), afterQpc100ns=qpc())
        assert reply['requestId'] == request['requestId'] and reply['hostSession'] == snapshot['hostSession'], reply
        return reply

    def inventory(snapshot, prefix):
        for number in range(3):
            snapshot = control(snapshot, dict(op='inventory'), prefix + '-' + str(number))
            if snapshot['error'] is None:
                assert snapshot['status'] == 'ready'
                return snapshot
            assert snapshot['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE', snapshot
        raise AssertionError('NATIVE_AUDIO_INVENTORY_STALE')

    try:
        command = [method['observer'], str(out / 'inventory'), 'default', '--inventory-only']
        probe = subprocess.run(command, capture_output=True, timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
        (out / 'inventory.stdout.txt').write_bytes(probe.stdout)
        (out / 'inventory.stderr.txt').write_bytes(probe.stderr)
        report['inventoryCommand'] = command
        assert probe.returncode == 0, 'OBSERVER_INVENTORY_FAILED'
        actual = json.loads(probe.stdout)
        report['actualInventory'] = actual
        assert actual['status'] == 'INVENTORY_ONLY_NOT_ACCEPTED' and actual['streamsCreated'] == 0
        if args.inventory_only:
            report['status'] = 'INVENTORY_ONLY_NOT_ACCEPTED'
        else:
            assert actual['fixtureReady'] and actual['endpointCount'] == 2, 'TWO_ENDPOINT_FIXTURE_REQUIRED'
            lock = method_path.parent / 'one-physical-attempt.json'
            with lock.open('x', encoding='utf8') as file:
                json.dump(dict(destination=str(out), methodSha256=sha(method_path), begunAtQpc100ns=qpc()), file)
            for role in ('default', 'other'):
                destination = out / role
                destination.mkdir()
                actor = subprocess.Popen([method['observer'], str(destination), role], stdin=subprocess.PIPE,
                                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
                observers[role] = dict(process=actor, events=queue.Queue())
                stream_thread(actor.stdout, destination / 'stdout.jsonl', [], observers[role]['events'])
                stream_thread(actor.stderr, destination / 'stderr.txt', [])
                ready = observers[role]['events'].get(timeout=15)
                assert ready['status'] == 'ready' and ready['role'] == role and ready['endpointCount'] == 2
                assert ready['inventory'] == actual['inventory'] and ready['discontinuityFlags'] == 'RAW_WASAPI_GETBUFFER'
                observers[role]['ready'] = ready
                report['observerStreamsStarted'] += 2
            report['observerReady'] = {role:a['ready'] for role,a in observers.items()}
            assert len({r['endpointIdentity'] for r in report['observerReady'].values()}) == 2
            time.sleep(.25)
            report['captureStart'] = {role:observer_request(role, 'start') for role in observers}
            time.sleep(.55)
            report['launchClock'] = bridge()
            report['launchQpc100ns'] = qpc()
            command = [method['player'], '--package', method['package'], '--native-window-input-trace',
                       '--audio-device-stdio', '--native-audio-cursor-trace']
            report['command'] = command
            player = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
            report['playerLaunched'] = True
            report['pid'] = player.pid
            process_birth = birth(player._handle)
            report['processBirthFiletime'] = process_birth
            stream_thread(player.stdout, out / 'player-stdout.jsonl', stdout_rows, device_events, True)
            stream_thread(player.stderr, out / 'player-stderr.jsonl', trace_rows)
            snapshot = device_events.get(timeout=15)
            assert snapshot['requestId'] == 'device:attached'
            hwnd = wait(window)
            wait(lambda:tick() >= 60)
            snapshot = inventory(snapshot, 'initial-inventory')
            available = [d for d in snapshot['devices'] if d['available']]
            assert len(available) == 2 and len({d['id'] for d in available}) == 2
            defaults = [d for d in available if d['isDefault']]
            others = [d for d in available if not d['isDefault']]
            assert len(defaults) == len(others) == 1
            ids = dict(default=defaults[0]['id'], other=others[0]['id'])
            assert snapshot['generation'] == 1 and snapshot['selected'] == ids['default']
            report['inventory'] = snapshot
            report['nativeRoleIds'] = ids
            actions = [(t+1, 'stage', t) for t in (60,120,180,240,300,360,420,480,510,540,600,660)]
            actions += [(90, 'switch', 'other'), (210, 'switch', 'default')]
            for target_tick, kind, value in sorted(actions):
                wait(lambda:tick() >= target_tick)
                if kind == 'stage':
                    marker('stage-' + str(value), kind, value)
                else:
                    previous = snapshot
                    snapshot = control(snapshot, dict(op='select', device=ids[value]), 'select-' + value)
                    assert snapshot['error'] is None and snapshot['status'] == 'ready', snapshot
                    assert snapshot['selected'] == ids[value] and snapshot['generation'] == previous['generation'] + 1
                    assert snapshot['inventoryRevision'] == previous['inventoryRevision'] and snapshot['devices'] == previous['devices']
                    assert tick() < (121 if value == 'other' else 241), 'SWITCH_CROSSED_NEXT_SDK_ACTION'
                    marker('switch-' + value, kind)
            wait(lambda:tick() >= 700)
            snapshot = inventory(snapshot, 'terminal-inventory')
            assert snapshot['selected'] == ids['default'] and snapshot['generation'] == 3
            assert snapshot['devices'] == report['inventory']['devices'] and snapshot['inventoryRevision'] == report['inventory']['inventoryRevision']
            report['terminalInventory'] = snapshot
            report['closeClock'] = bridge()
            report['closeQpc100ns'] = qpc()
            close_window()
            player.wait(timeout=8)
            assert player.returncode == 0
            report['closeCompletedQpc100ns'] = qpc()
            time.sleep(.55)
            report['captureStop'] = {role:observer_request(role, 'stop') for role in observers}
            for actor in observers.values():
                actor['process'].stdin.close()
                actor['process'].wait(timeout=8)
                assert actor['process'].returncode == 0
            for thread in threads:
                thread.join(timeout=3)
                assert not thread.is_alive(), 'CAPTURE_READER_NOT_FINISHED'
            assert not reader_errors, reader_errors
            terminal = [r for r in stdout_rows if r.get('kind') == 'ai-game-player/native-close-probe']
            cursor = [r for r in stdout_rows if r.get('kind') == 'native-audio-cursor-trace/1']
            assert len(terminal) == 1 and terminal[0]['ok'] and terminal[0]['close']['status'] == 'completed'
            assert len(cursor) == 1 and cursor[0]['status'] == 'complete' and cursor[0]['retired']
            assert not cursor[0]['truncated'] and not cursor[0]['clockFailed'] and cursor[0]['failure'] is None
            assert not any(r.get('stage') == 'trace-truncated' for r in trace_rows)
            report.update(terminal=terminal[0], cursorTrace=cursor[0], lastTick=tick(), traceRows=len(trace_rows),
                          status='CAPTURED_NOT_QUALIFIED', physicalJourney='CAPTURED_A_TO_B_TO_A_NOT_ACCEPTED')
    except Exception:
        report['error'] = traceback.format_exc()
        report['failures'].append('capture-or-hardware-precondition')
    finally:
        if player and player.poll() is None:
            try:
                hwnd = hwnd or window()
                if hwnd:
                    close_window()
                    player.wait(timeout=5)
            except Exception:
                report['cleanupError'] = traceback.format_exc()
            if player.poll() is None:
                player.kill()
                player.wait(timeout=3)
        for actor in observers.values():
            if actor['process'].poll() is None:
                actor['process'].kill()
                actor['process'].wait(timeout=3)
        for thread in threads:
            thread.join(timeout=3)
        report['playerExit'] = player.returncode if player else None
        report['observerExits'] = {role:a['process'].returncode for role,a in observers.items()}
        report['readerErrors'] = reader_errors
        report['changedInputs'] = [p for p,h in report['hashes'].items() if sha(p) != h]
        if report['changedInputs'] or reader_errors:
            report['status'] = 'FAIL'
        report['artifactHashes'] = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
        write(out / 'result.json', report)
    print(json.dumps(dict(status=report['status'], path=str(out / 'result.json'), playerLaunched=report['playerLaunched'],
                          observerStreamsStarted=report['observerStreamsStarted'], physicalJourney=report['physicalJourney'])))
    return 0 if report['status'] in ('CAPTURED_NOT_QUALIFIED','INVENTORY_ONLY_NOT_ACCEPTED') else 1


if __name__ == '__main__':
    raise SystemExit(main())
