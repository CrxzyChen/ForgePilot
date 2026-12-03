"""Attach only to the Player PID+birth supplied by its launching measurement."""
from pathlib import Path
import hashlib
arguments = __import__('sys').argv[:]
owned_pid = int(arguments[1])
expected_birth = str(int(arguments[2]) - 504911232000000000)
capture_binary = str(Path(arguments[3]).resolve())
capture_output = Path(arguments[4]).resolve()
capture_output.mkdir(parents=True, exist_ok=True)
helper = Path(__file__).with_name('check-r16-mixed-player-input-window.py')
definitions = helper.read_text(encoding='utf8').split('\ntry:\n', 1)[0]
assert definitions.count("'R16 Player UI Input'") == 1
definitions = definitions.replace("'R16 Player UI Input'", "'R16 Window Performance'")
__import__('sys').argv = [arguments[0], 'attached-not-spawned', 'attached-not-spawned', str(capture_output)]
exec(compile(definitions, str(helper), 'exec'))
sys.argv = arguments
from PIL import Image
kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
kernel.WaitForSingleObject.restype = wintypes.DWORD
kernel.CloseHandle.argtypes = [wintypes.HANDLE]


class Attached:
    def __init__(self):
        self.pid = owned_pid
        self._handle = kernel.OpenProcess(0x1000 | 0x100000, False, self.pid)
        assert self._handle, 'Owned process handle unavailable'
    def poll(self):
        value = kernel.WaitForSingleObject(self._handle, 0)
        assert value in [0, 258], 'Owned process wait failed'
        return None if value == 258 else 0


report['scope'] = 'Owned HWND WGC compositor frames and GDI static-patch equivalence;not native frame ID pairing or physical photon timing'
report['birthFiletime100ns'] = expected_birth
report['pid'] = owned_pid
try:
    child = Attached()
    hwnd = wait(window, 15)
    report['hwnd'] = int(hwnd)
    owned()
    assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)
    report['dpi'] = user.GetDpiForWindow(hwnd) / 96
    assert report['dpi'] == 1
    rect = wintypes.RECT(); assert user.GetClientRect(hwnd, ctypes.byref(rect))
    report['clientPhysical'] = [rect.right, rect.bottom]
    assert report['clientPhysical'] == [1280, 720]
    coordinates = [(62, 594), (74, 594), (62, 606), (74, 606)]
    expected = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]
    wait(lambda: [pixel(x, y) for x, y in coordinates] == expected, 15)
    capture('gdi-before')
    command = [capture_binary, str(int(hwnd)), str(owned_pid), expected_birth, str(root)]
    before = time.perf_counter_ns()
    with (root/'compositor.stdout.jsonl').open('w', encoding='utf8') as stdout, (root/'compositor.stderr.jsonl').open('w', encoding='utf8') as stderr:
        result = subprocess.run(command, stdout=stdout, stderr=stderr, timeout=95)
    report['observerProcess'] = {'command': command, 'exit': result.returncode, 'startedNs': str(before), 'endedNs': str(time.perf_counter_ns())}
    assert result.returncode == 0, (root/'compositor.stderr.jsonl').read_text(encoding='utf8')
    owned()
    capture('gdi-after')
    events = [json.loads(line) for line in (root/'compositor.stdout.jsonl').read_text(encoding='utf8').splitlines()]
    assert len(events) == 722 and events[0]['stage'] == 'ready' and events[-1]['stage'] == 'complete'
    assert events[0]['pid'] == owned_pid and events[0]['birthFiletime100ns'] == expected_birth
    assert events[-1]['frames'] == 720 and events[-1]['ownerStillLive'] and events[-1]['sessionClosed'] and events[-1]['poolClosed']
    frames = events[1:-1]
    assert [r['index'] for r in frames] == list(range(1, 721))
    assert all(int(b['compositorTime100ns']) > int(a['compositorTime100ns']) for a, b in zip(frames, frames[1:]))
    static = []
    for name in ['gdi-before', 'panel-001', 'panel-120', 'panel-720', 'gdi-after']:
        with Image.open(root/(name+'.png')) as image:
            assert image.size == (640, 580)
            patch = image.convert('RGB').crop((16, 88, 624, 112))
            static.append({'name': name, 'rgbSha256': hashlib.sha256(patch.tobytes()).hexdigest()})
    report['staticPatch'] = static
    assert len({r['rgbSha256'] for r in static}) == 1, 'WGC/GDI static row001 mismatch'
    report['compositor'] = {'ready': events[0], 'complete': events[-1], 'frames': frames}
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child: kernel.CloseHandle(child._handle)
    (root/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'failures': report['failures'], 'receipt': str(root/'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
