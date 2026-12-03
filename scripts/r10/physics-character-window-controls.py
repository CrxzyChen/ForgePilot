"""Exercise one owned Winit window using posted messages; not physical-input timing."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import subprocess
import sys
import time

binary, package, directory = map(Path, sys.argv[1:4])
directory.mkdir(parents=True, exist_ok=True)
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
child = None
report = {'status': 'FAIL', 'inputSource': 'posted Win32 messages to owned Player HWND'}
expected_title = json.loads(package.read_text(encoding='utf-8'))['project']['name']
env = dict(os.environ, PATH=str(Path(os.environ['SystemRoot']) / 'System32'), LOCALAPPDATA=str(directory / 'host-data'))

def rows():
    result = []
    for line in (directory / 'stderr.txt').read_text(encoding='utf-8').splitlines():
        try:
            result.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return result

def wait(predicate):
    until = time.monotonic() + 20
    while time.monotonic() < until:
        assert child.poll() is None, 'Player exited unexpectedly'
        value = predicate()
        if value:
            return value
        time.sleep(.02)
    raise AssertionError('window transition timed out')

def window():
    found = []
    @callback
    def visit(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        title = ctypes.create_unicode_buffer(512)
        user.GetWindowTextW(hwnd, title, len(title))
        if pid.value == child.pid and title.value == expected_title:
            found.append(hwnd)
        return True
    user.EnumWindows(visit, 0)
    return found[0] if found else None

def post(vk, pressed):
    scan = user.MapVirtualKeyW(vk, 0)
    assert user.PostMessageW(hwnd, 0x100 if pressed else 0x101, vk, 1 | scan << 16 | (0 if pressed else 3 << 30))

def key(vk):
    post(vk, True)
    post(vk, False)

def observations():
    return [r for r in rows() if r.get('kind') == 'native-debug-observation/1']

def control(vk):
    count = len(observations())
    key(vk)
    result = wait(lambda: observations()[count:] or None)[0]
    assert result['control']['accepted'], result
    return result

def position(row):
    actor = next(d for d in row['presentation']['payload']['drawables'] if d['objectId'] == 'fixture:body')
    return actor['transform3d']['position']

try:
    with (directory / 'stdout.txt').open('w', encoding='utf-8') as stdout, (directory / 'stderr.txt').open('w', encoding='utf-8') as stderr:
        child = subprocess.Popen([str(binary), '--package', str(package), '--native-debug-controls'], cwd=directory, env=env, stdout=stdout, stderr=stderr)
        hwnd = wait(window)
        time.sleep(.5)
        paused = control(0x75)  # F6
        assert paused['paused']
        time.sleep(.4)  # allow the one pre-pause in-flight Tick to finish
        post(0x44, True)
        time.sleep(.1)
        first = control(0x76)  # F7 receipt observes the state before this step
        assert first['tick'] in [paused['tick'], paused['tick'] + 1]
        assert position(first) == position(paused)
        time.sleep(.3)
        second = control(0x76)
        assert second['paused'] and second['tick'] == first['tick'] + 1
        assert position(second)[0] > position(first)[0] + .01
        time.sleep(.3)
        post(0x44, False)
        time.sleep(.1)
        third = control(0x76)
        assert third['tick'] == second['tick'] + 1
        assert position(third)[0] > position(second)[0] + .01
        time.sleep(.3)
        fourth = control(0x76)
        assert fourth['tick'] == third['tick'] + 1
        assert position(fourth) == position(third), 'released input still moved character'
        time.sleep(.3)
        resumed = control(0x75)
        assert not resumed['paused']
        post(0x44, True)
        time.sleep(.3)
        paused_again = control(0x75)
        assert paused_again['paused'] and paused_again['tick'] > resumed['tick']
        post(0x44, False)
        time.sleep(.3)
        settled = control(0x76)
        assert position(settled)[0] > position(fourth)[0] + .01
        time.sleep(.3)
        key(0x77)  # F8 cancellation consumes any committed in-flight receipt
        done = wait(lambda: next((r for r in observations() if r['reason'] == 'cancel-completed'), None))
        assert done['cancel']['status'] == 'completed' and not done['cancel']['inFlight']
        audit = done['inputAudit']
        assert audit['accepted'] == audit['submitted'] == audit['applied'] == 4, audit
        assert audit['rejected'] == audit['cancelled'] == audit['truncatedEvents'] == 0
        accepted = {e['sequence']: e for e in audit['events'] if e['stage'] == 'accepted'}
        for stage in ['accepted', 'submitted', 'applied']:
            assert [e['sequence'] for e in audit['events'] if e['stage'] == stage] == [1, 2, 3, 4]
        inputs = [{'tick': e['tick'] - 1, 'action': accepted[e['sequence']]['action'], 'value': accepted[e['sequence']]['value']}
                  for e in audit['events'] if e['stage'] == 'applied']
        request = directory / 'replay-request.json'
        request.write_text(json.dumps({'ticks': done['tick'], 'inputs': inputs}), encoding='utf-8')
        observed = directory / 'replay.json'
        replay = subprocess.run([str(binary), '--package', str(package), '--observe-runtime', str(observed), '--request', str(request)], cwd=directory, env=env, capture_output=True, text=True, timeout=30)
        assert replay.returncode == 0, replay.stderr
        replayed = json.loads(observed.read_text(encoding='utf-8'))
        assert replayed['renderSnapshot']['payload'] == done['presentation']['payload'], 'window/replay presentation differs'
        assert user.PostMessageW(hwnd, 0x10, 0, 0)
        assert child.wait(timeout=10) == 0
        report.update(status='PASS', pid=child.pid, paused=paused, steps=[first, second, third, fourth], resumed=resumed, pausedAgain=paused_again, done=done, replayInputs=inputs, exitCode=child.returncode)
except Exception as error:
    report['error'] = repr(error)
finally:
    if child is not None and child.poll() is None:
        child.kill()
        child.wait()
    (directory / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'directory': str(directory), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
