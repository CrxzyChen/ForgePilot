"""One ordinary Winit session; explicit debug single steps, not physical input qualification."""
import ctypes, json, subprocess, sys, time
from ctypes import wintypes
from pathlib import Path
binary, package, destination = sys.argv[1:4]
root = Path(destination); root.mkdir(parents=True, exist_ok=True)
user = ctypes.WinDLL('user32', use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
child = None
report = {'identity': 'native-static-lod-window/1', 'status': 'FAIL', 'failures': [], 'skips': []}
def trace():
    rows = []
    for line in (root/'stderr.txt').read_text(encoding='utf-8').splitlines():
        try: value = json.loads(line)
        except json.JSONDecodeError: continue
        if value.get('kind') == 'native-window-input-trace/1': rows.append(value)
    return rows
def wait(predicate):
    until = time.perf_counter() + 20
    while time.perf_counter() < until:
        result = predicate()
        if result: return result
        assert child.poll() is None, 'Player exited before observation'
        time.sleep(.005)
    raise AssertionError('LOD paused publication timed out')
def window():
    handles = []
    @callback
    def visit(hwnd, _):
        pid = wintypes.DWORD(); user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == child.pid:
            title = ctypes.create_unicode_buffer(512); user.GetWindowTextW(hwnd, title, len(title))
            if 'Static resource LOD' in title.value: handles.append(hwnd)
        return True
    user.EnumWindows(visit, 0)
    return handles[0] if handles else None
def presented(tick):
    return next((r for r in trace() if r['stage'] == 'present-submitted' and r['tick'] == tick), None)
try:
    with (root/'stdout.txt').open('w', encoding='utf-8') as stdout, (root/'stderr.txt').open('w', encoding='utf-8') as stderr:
        child = subprocess.Popen([binary, '--package', package, '--native-debug-controls', '--native-window-input-probe', '--smoke', '1', '--smoke-tick', '8'], stdout=stdout, stderr=stderr, cwd=root)
        hwnd = wait(window); rows = [wait(lambda: presented(0))]
        for tick in range(1, 9):
            scan = user.MapVirtualKeyW(0x76, 0)
            assert user.PostMessageW(hwnd, 0x100, 0x76, 1 | scan << 16)
            assert user.PostMessageW(hwnd, 0x101, 0x76, 1 | scan << 16 | 3 << 30)
            rows.append(wait(lambda: presented(tick)))
        child.wait(timeout=10); assert child.returncode == 0
    report['trace'] = trace(); report['publications'] = rows
    receipt = json.loads((root/'stdout.txt').read_text(encoding='utf-8')); report['receipt'] = receipt
    assert receipt['ticksExecuted'] == 8 and receipt['framesPresented'] == 1 and receipt['ok'] is True
    resources = receipt['staticMeshResources']; report['resourceWork'] = resources
    work = resources['work']
    assert work['read_attempts'] == 2, work
    assert work['decoded_models'] == 2, work
    assert work['gpu_uploads'] == 2, work
    assert not any(r['stage'] == 'trace-truncated' for r in report['trace'])
    report['status'] = 'PASS'
except Exception as error:
    report['failures'].append(str(error))
finally:
    if child and child.poll() is None: child.kill(); child.wait(timeout=5)
    (root/'result.json').write_text(json.dumps(report, ensure_ascii=False)+'\n', encoding='utf-8')
print(json.dumps({k: v for k, v in report.items() if k not in ['trace', 'receipt', 'publications', 'resourceWork']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
