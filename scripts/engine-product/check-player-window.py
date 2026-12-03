"""Real owned Player window controls; posted input is not physical-input latency evidence."""
import ctypes
from ctypes import wintypes
import json
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import time
import traceback

root = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
fixture = json.loads((out / 'fixture.json').read_text(encoding='utf8'))
binary = root / 'target/debug/ai-game-player.exe'
binary_hash = hashlib.sha256(binary.read_bytes()).hexdigest()
source_hash = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
report = dict(status='FAIL', checks=[], qualification='NOT_RUN', inputSource='Posted Win32 messages to test-owned HWND')
child = None
expected_title = json.loads(Path(fixture['packagePath']).read_text(encoding='utf8'))['project']['name']

def observations():
    result = []
    for line in (out / 'stderr.txt').read_text(encoding='utf8').splitlines():
        try:
            row = json.loads(line)
            if row.get('kind') == 'native-debug-observation/1':
                result.append(row)
        except json.JSONDecodeError:
            pass
    return result

def wait(predicate):
    end = time.monotonic() + 8
    while time.monotonic() < end:
        assert child.poll() is None, 'Player exited before control completed'
        value = predicate()
        if value:
            return value
        time.sleep(.01)
    raise AssertionError('Window control timed out')

def window():
    found = []
    @callback
    def visit(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        title = ctypes.create_unicode_buffer(512)
        user.GetWindowTextW(hwnd, title, len(title))
        if pid.value == child.pid and title.value.startswith(expected_title):
            found.append(hwnd)
        return True
    user.EnumWindows(visit, 0)
    return found[0] if found else None

def post(vk, pressed):
    scan = user.MapVirtualKeyW(vk, 0)
    assert user.PostMessageW(hwnd, 0x100 if pressed else 0x101, vk, 1 | scan << 16 | (0 if pressed else 3 << 30))

def control(vk):
    count = len(observations())
    post(vk, True)
    post(vk, False)
    row = wait(lambda: next((r for r in observations()[count:] if r['reason'] == 'control'), None))
    assert row['control']['accepted'], row
    return row

try:
    env = dict(os.environ, LOCALAPPDATA=str(out / 'host-data'))
    with (out / 'stdout.txt').open('w', encoding='utf8') as stdout, (out / 'stderr.txt').open('w', encoding='utf8') as stderr:
        child = subprocess.Popen([str(binary), '--package', fixture['packagePath'], '--native-debug-controls'], cwd=out, env=env, stdout=stdout, stderr=stderr)
        hwnd = wait(window)
        time.sleep(.35)
        assert not any(r.get('scheduleOverloaded') for r in observations()), 'ordinary window entered overload before controls'
        paused = control(0x75)
        assert paused['hostDispatch']['version'] == 'player-host-dispatch/1'
        assert paused['hostDispatch']['tick'] >= paused['tick']
        assert paused['hostDispatch']['queuedDeliveries'] <= 8
        assert paused['paused']
        if paused['tick'] == 0:
            # HWND creation precedes device initialization. An early pause is
            # legitimate; resume the ordinary host and require actual progress.
            report['coldStartPausedBeforeFirstTick'] = True
            assert not control(0x75)['paused']
            time.sleep(.1)
            paused = control(0x75)
        assert paused['paused'] and paused['tick'] > 0
        time.sleep(.1)
        post(0x44, True)
        first = control(0x76)
        assert first['tick'] in [paused['tick'], paused['tick'] + 1]
        time.sleep(.1)
        second = control(0x76)
        assert second['tick'] == first['tick'] + 1
        report['checks'].append('ordinary-window-pause-single-step-and-one-inflight-barrier')
        time.sleep(.1)
        post(0x44, False)
        third = control(0x76)
        assert third['tick'] == second['tick'] + 1
        time.sleep(.1)
        if '--projection-refresh' in sys.argv[2:]:
            assert fixture['indicatorWriteOnChange'], 'Refresh requires a real reusable projection; retain all 512 objects and 16 systems'
            armed = control(0x78)
            assert armed['control']['operation'] == 'arm-projection-baseline-loss'
            before = armed['tick']
            control(0x76)
            refreshed = wait(lambda: next((r for r in observations() if r['reason'] == 'projection-refreshed'), None))
            assert refreshed['tick'] == before + 1
            assert refreshed['presentation']['tick'] == refreshed['tick']
            assert refreshed['presentation']['commitIdentity']['tick'] == refreshed['tick']
            assert refreshed['projectionRefresh']['requested'] == refreshed['projectionRefresh']['completed'] == 1
            assert refreshed['projectionRefresh']['frames'] == 1
            assert refreshed['hostDispatch']['projectionRefresh'] is None
            assert refreshed['paused']
            report['projectionRefreshProbe'] = True
            report['indicatorWriteOnChange'] = True
            report['checks'].append('ordinary-window-missing-baseline-complete-refresh-without-extra-tick')
        resumed = control(0x75)
        assert not resumed['paused']
        time.sleep(.08)
        again = control(0x75)
        assert again['paused'] and again['tick'] > resumed['tick']
        time.sleep(.1)
        report['checks'].append('ordinary-window-resume-and-input-order')
        post(0x77, True)
        post(0x77, False)
        cancelled = wait(lambda: next((r for r in observations() if r['reason'] == 'cancel-completed'), None))
        assert cancelled['cancel']['status'] == 'completed'
        assert cancelled['cancel']['hostTerminal']['status'] == 'cancelled'
        audit = cancelled['inputAudit']
        assert audit['accepted'] == audit['applied'] == 2, audit
        assert audit['cancelled'] == audit['rejected'] == audit['truncatedEvents'] == 0, audit
        assert user.PostMessageW(hwnd, 0x10, 0, 0)
        assert child.wait(timeout=8) == 0
        report['checks'].append('ordinary-window-cancel-close-and-input-finality')
        if '--delivery-bounds' in sys.argv[2:]:
            # Successful cancellation releases the entire host owner. Earlier
            # observations retain budget reports; the terminal one is null.
            assert cancelled['hostDispatch'] is None
            budgets = [r['hostDispatch']['deliveryBudget'] for r in observations() if r.get('hostDispatch') is not None]
            assert budgets
            for b in budgets:
                assert b['version'] == 'player-delivery-bounds/1'
                assert b['capacityBytes'] == 32 * 1024 * 1024
                assert b['messageCapacityBytes'] == 8 * 1024 * 1024
                assert 0 <= b['queuedBytes'] <= b['reservedBytes'] <= b['capacityBytes'], b
                assert not b['failed'], b
            report['checks'].append('ordinary-window-host-delivery-byte-reservation-and-cancel-release')
            report['deliveryBudgets'] = budgets
        if '--recovery-bounds' in sys.argv[2:]:
            assert report.get('projectionRefreshProbe')
            stats = refreshed['projectionRefresh']
            assert stats['capacityBytes'] == 32 * 1024 * 1024
            assert 0 < stats['peakBytes'] <= stats['capacityBytes']
            assert stats['pendingBytes'] == 0 and stats['failure'] is None
            assert cancelled['projectionRefresh']['pendingBytes'] == 0
            report['checks'].append('ordinary-window-recovery-buffer-charge-and-release')
            report['recoveryBudget'] = stats
        assert hashlib.sha256(binary.read_bytes()).hexdigest() == binary_hash
        assert hashlib.sha256(Path(__file__).read_bytes()).hexdigest() == source_hash
        report.update(status='PASS', observations=observations(), exitCode=child.returncode, hashes={str(binary):binary_hash,str(Path(__file__).resolve()):source_hash}, fixtureHashes={p:hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in fixture['files']})
except Exception:
    report['error'] = traceback.format_exc()
    report['observations'] = observations()
finally:
    if child and child.poll() is None:
        child.kill()
        child.wait()
    (out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=report['status'], checks=report['checks'], output=str(out))))
sys.exit(report['status'] != 'PASS')
