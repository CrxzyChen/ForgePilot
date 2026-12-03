"""Posted messages to one owned ordinary Player; actual composed pixels and trace.
Does not claim physical input, photon latency, other DPIs or Release qualification.
"""
import ctypes
from ctypes import wintypes
import json
import math
import struct
import subprocess
import sys
import time
import traceback
import zlib
from pathlib import Path

binary, package, destination = sys.argv[1:4]
scroll_target = int(sys.argv[4]) if len(sys.argv) > 4 else None
root = Path(destination)
user = ctypes.WinDLL('user32', use_last_error=True)
gdi = ctypes.WinDLL('gdi32', use_last_error=True)
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
user.SetProcessDpiAwarenessContext.argtypes = [wintypes.HANDLE]
user.SetProcessDpiAwarenessContext(wintypes.HANDLE(-4))
kernel.GetProcessTimes.argtypes = [wintypes.HANDLE, *([ctypes.POINTER(wintypes.FILETIME)] * 4)]
kernel.GetProcessId.argtypes = [wintypes.HANDLE]
kernel.GetProcessId.restype = wintypes.DWORD
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
user.GetDpiForWindow.argtypes = [wintypes.HWND]
user.GetDpiForWindow.restype = wintypes.UINT
user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
user.WindowFromPoint.argtypes = [wintypes.POINT]
user.WindowFromPoint.restype = wintypes.HWND
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user.GetDC.argtypes = [wintypes.HWND]
user.GetDC.restype = wintypes.HDC
user.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
gdi.GetPixel.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi.GetPixel.restype = wintypes.DWORD
gdi.CreateCompatibleDC.argtypes = [wintypes.HDC]
gdi.CreateCompatibleDC.restype = wintypes.HDC
gdi.CreateCompatibleBitmap.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi.CreateCompatibleBitmap.restype = wintypes.HBITMAP
gdi.SelectObject.argtypes = [wintypes.HDC, wintypes.HANDLE]
gdi.SelectObject.restype = wintypes.HANDLE
gdi.BitBlt.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HDC, ctypes.c_int, ctypes.c_int, wintypes.DWORD]
gdi.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]
gdi.DeleteObject.argtypes = [wintypes.HANDLE]
gdi.DeleteDC.argtypes = [wintypes.HDC]
child = None
hwnd = None
rows = []
offset = 0
report = {'status': 'FAIL', 'scope': 'Owned current Release mixed UI200/audio32 Player, original posted input journey and live cursor retirement; no physical input/latency/other-DPI/endpoint/performance acceptance.', 'cases': [], 'failures': [], 'skips': [], 'posted': []}


def owned():
    assert child.poll() is None, 'Owned Player exited'
    assert kernel.GetProcessId(child._handle) == child.pid
    creation, exited, kt, ut = (wintypes.FILETIME() for _ in range(4))
    assert kernel.GetProcessTimes(child._handle, ctypes.byref(creation), ctypes.byref(exited), ctypes.byref(kt), ctypes.byref(ut))
    birth = str(creation.dwHighDateTime << 32 | creation.dwLowDateTime)
    assert report.setdefault('birthFiletime100ns', birth) == birth
    assert exited.dwHighDateTime == exited.dwLowDateTime == 0
    pid = wintypes.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    assert pid.value == child.pid


def window():
    matches = []
    @callback
    def visit(handle, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == child.pid:
            title = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(handle, title, 512)
            if 'R16 Player UI Input' in title.value:
                matches.append(handle)
        return True
    user.EnumWindows(visit, 0)
    return matches[0] if matches else None


def trace():
    global offset
    with (root / 'stderr.txt').open(encoding='utf-8') as source:
        source.seek(offset)
        while True:
            position = source.tell()
            line = source.readline()
            if not line or not line.endswith('\n'):
                offset = position
                break
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            if row.get('kind') == 'native-window-input-trace/1':
                assert row.get('stage') != 'trace-truncated'
                rows.append(row)
    return rows


def wait(predicate, timeout=8):
    deadline = time.perf_counter() + timeout
    while time.perf_counter() < deadline:
        assert child.poll() is None, 'Player exited before observation'
        result = predicate()
        if result:
            return result
        time.sleep(.005)
    raise AssertionError('Owned window observation timed out')


def tick():
    return max((r['tick'] for r in trace() if r.get('stage') == 'present-submitted'), default=-1)


def settle():
    before = tick()
    wait(lambda: tick() >= before + 4)


def post(message, wparam=0, lparam=0):
    owned()
    report['posted'].append({'message': message, 'wparam': wparam, 'lparam': lparam, 'tick': tick()})
    assert user.PostMessageW(hwnd, message, wparam, lparam)


def key(code, down, repeat=False):
    scan = user.MapVirtualKeyW(code, 0)
    post(0x100 if down else 0x101, code, 1 | scan << 16 | ((1 << 30) if repeat else 0) | (0 if down else 3 << 30))


def press(code):
    key(code, True)
    key(code, False)


def pointer(x, y, down):
    x, y = round(x * report['dpi']), round(y * report['dpi'])
    packed = (y & 0xffff) << 16 | (x & 0xffff)
    post(0x200, 0, packed)
    post(0x201 if down else 0x202, 1 if down else 0, packed)


def click(x, y):
    pointer(x, y, True)
    pointer(x, y, False)


def pixel(x, y):
    owned()
    point = wintypes.POINT(round(x * report['dpi']), round(y * report['dpi']))
    assert user.ClientToScreen(hwnd, ctypes.byref(point))
    cover = user.WindowFromPoint(point)
    pid = wintypes.DWORD()
    user.GetWindowThreadProcessId(cover, ctypes.byref(pid))
    assert pid.value == child.pid, 'Composed sample occluded by another application'
    dc = user.GetDC(None)
    assert dc
    try:
        value = gdi.GetPixel(dc, point.x, point.y)
    finally:
        user.ReleaseDC(None, dc)
    assert value != 0xffffffff
    owned()
    return [value & 255, value >> 8 & 255, value >> 16 & 255]


def capture(name):
    # Capture only the visible owned UI panel, not a desktop screenshot.
    owned()
    scale = report['dpi']
    x, y, width, height = (round(v * scale) for v in (40, 40, 640, 580))
    origin = wintypes.POINT(x, y)
    assert user.ClientToScreen(hwnd, ctypes.byref(origin))
    for sx, sy in [(origin.x, origin.y), (origin.x + width - 1, origin.y), (origin.x, origin.y + height - 1), (origin.x + width - 1, origin.y + height - 1)]:
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(user.WindowFromPoint(wintypes.POINT(sx, sy)), ctypes.byref(pid))
        assert pid.value == child.pid, 'Owned capture rectangle occluded'
    screen = user.GetDC(None)
    memory = gdi.CreateCompatibleDC(screen)
    bitmap = gdi.CreateCompatibleBitmap(screen, width, height)
    assert screen and memory and bitmap
    previous = gdi.SelectObject(memory, bitmap)
    try:
        assert gdi.BitBlt(memory, 0, 0, width, height, screen, origin.x, origin.y, 0x00cc0020)
        gdi.SelectObject(memory, previous)
        info = ctypes.create_string_buffer(struct.pack('<IiiHHIIiiII', 40, width, -height, 1, 32, 0, width * height * 4, 0, 0, 0, 0))
        data = ctypes.create_string_buffer(width * height * 4)
        assert gdi.GetDIBits(screen, bitmap, 0, height, data, info, 0) == height
        bgra = data.raw
        rgb = bytearray(width * height * 3)
        rgb[0::3], rgb[1::3], rgb[2::3] = bgra[2::4], bgra[1::4], bgra[0::4]
        scanlines = b''.join(b'\x00' + rgb[row * width * 3:(row + 1) * width * 3] for row in range(height))
        def chunk(kind, payload):
            return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload) & 0xffffffff)
        png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(scanlines)) + chunk(b'IEND', b'')
        (root / (name + '.png')).write_bytes(png)
    finally:
        gdi.SelectObject(memory, previous)
        gdi.DeleteObject(bitmap)
        gdi.DeleteDC(memory)
        user.ReleaseDC(None, screen)
    owned()


def resize(width, height):
    owned()
    client, outer = wintypes.RECT(), wintypes.RECT()
    assert user.GetClientRect(hwnd, ctypes.byref(client))
    assert user.GetWindowRect(hwnd, ctypes.byref(outer))
    w = round(width * report['dpi']) + outer.right - outer.left - client.right
    h = round(height * report['dpi']) + outer.bottom - outer.top - client.bottom
    assert user.SetWindowPos(hwnd, None, 0, 0, w, h, 0x02 | 0x04 | 0x10)
    settle()
    assert user.GetClientRect(hwnd, ctypes.byref(client))
    assert [client.right, client.bottom] == [round(width * report['dpi']), round(height * report['dpi'])]
    report.setdefault('resizes', []).append({'logical': [width, height], 'physical': [client.right, client.bottom], 'dpi': user.GetDpiForWindow(hwnd) / 96})


def check(name, action, expected):
    settle()
    start = len(trace())
    action()
    settle()
    decisions = [r for r in trace()[start:] if r.get('stage') == 'input-decision']
    actual = [[r['details']['action'], r['details']['value']] for r in decisions]
    case = {'id': name, 'status': 'FAIL', 'expected': expected, 'actual': actual, 'decisions': decisions, 'tick': tick(), 'row0Pixel': pixel(600, 116)}
    report['cases'].append(case)
    assert all(r['details']['accepted'] for r in decisions), json.dumps(case)
    assert actual == expected, json.dumps(case)
    case['status'] = 'PASS'


def device_rows():
    lines = (root / 'stdout.txt').read_text(encoding='utf8').splitlines(keepends=True)
    return [value for line in lines if line.endswith('\n')
            for value in [json.loads(line)] if value.get('protocol') == 'native-audio-device/1']


def inventory(snapshot, label):
    for attempt in range(3):
        request = {'protocol': 'native-audio-device/1', 'requestId': f'input:{label}-{attempt}',
                   'hostSession': snapshot['hostSession'], 'inventoryRevision': snapshot['inventoryRevision'],
                   'operation': {'op': 'inventory'}}
        report.setdefault('deviceRequests', []).append({'request': request, 'tick': tick()})
        child.stdin.write((json.dumps(request)+'\n').encode('utf8')); child.stdin.flush()
        snapshot = wait(lambda: next((r for r in device_rows() if r['requestId']==request['requestId']), None))
        if snapshot['error'] is None: break
        assert snapshot['error']['code']=='NATIVE_AUDIO_INVENTORY_STALE'
    assert snapshot['error'] is None and snapshot['status']=='ready' and snapshot['selected']
    return snapshot


try:
    with (root / 'stdout.txt').open('w', encoding='utf-8') as stdout, (root / 'stderr.txt').open('w', encoding='utf-8') as stderr:
        child = subprocess.Popen([binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace', '--audio-device-stdio'], stdin=subprocess.PIPE, stdout=stdout, stderr=stderr, cwd=root)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        report['hwnd'] = int(hwnd)
        owned()
        assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)
        wait(lambda: tick() >= 120, 15)
        attached = wait(lambda: next((r for r in device_rows() if r['requestId']=='device:attached'), None))
        report['initialInventory'] = inventory(attached, 'before')
        report['dpi'] = user.GetDpiForWindow(hwnd) / 96
        rect = wintypes.RECT()
        assert user.GetClientRect(hwnd, ctypes.byref(rect))
        report['clientPhysical'] = [rect.right, rect.bottom]
        assert report['clientPhysical'] == [round(1280 * report['dpi']), round(720 * report['dpi'])]
        report['initialRowPixel'] = pixel(600, 116)
        def composed_quadrants():
            values = [pixel(x, y) for x, y in [(62, 594), (74, 594), (62, 606), (74, 606)]]
            return values if values == [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]] else None
        report['quadrants'] = wait(composed_quadrants)
        capture('initial')
        if scroll_target is None:
            check('row0-center-ui-consumes-game-pointer', lambda: click(100, 116), [['ui:activate', 1]])
            check('half-open-row1-boundary', lambda: click(56, 128), [['ui:activate', 1]])
            check('half-open-list-right-game-pointer', lambda: click(664, 116), [['game:click', 1], ['game:click', 0]])
            check('half-open-list-bottom-game-pointer', lambda: click(100, 584), [['game:click', 1], ['game:click', 0]])
            check('tab-navigation-consumed', lambda: press(9), [])
            check('enter-activation-consumes-game-enter', lambda: press(13), [['ui:activate', 1]])
            check('space-activation-consumes-game-space', lambda: press(32), [['ui:activate', 1]])
            check('focus-row0', lambda: click(100, 116), [['ui:activate', 1]])
            check('capture-then-hide', lambda: (pointer(100, 116, True), press(72)), [['input:hide', 1], ['input:hide', 0]])
            check('hidden-capture-release-no-game-leak', lambda: pointer(100, 116, False), [])
            check('show-row0', lambda: press(74), [['input:show', 1], ['input:show', 0]])
            check('focus-row0-again', lambda: click(100, 116), [['ui:activate', 1]])
            check('space-held-disable', lambda: (key(32, True), press(68)), [['input:disable', 1], ['input:disable', 0]])
            check('disabled-space-release-no-game-leak', lambda: key(32, False), [])
            check('enable-row0', lambda: press(69), [['input:enable', 1], ['input:enable', 0]])
            check('game-key-repeat-deduplicated', lambda: (key(65, True), key(65, True, True)), [['game:key', 1]])
            # Focus releases use their own queue fence, not input-decision. The final
            # authoritative input audit below must prove its committed release.
            check('synthetic-focus-loss-fence-no-ordinary-input', lambda: post(0x8), [])
            check('late-keyup-after-blur-does-not-release-twice', lambda: key(65, False), [])
            check('focus-row0-before-enter-blur', lambda: click(100, 116), [['ui:activate', 1]])
            # Re-establish the owned window's synthetic focus state before the
            # second blur; no global foreground/focus API is called.
            check('synthetic-focus-gain', lambda: post(0x7), [])
            check('enter-held-before-blur', lambda: key(13, True), [])
            check('blur-cancels-held-UI-enter', lambda: post(0x8), [])
            check('late-UI-enter-release-no-game-leak', lambda: key(13, False), [])
            check('pointer-held-before-resize', lambda: pointer(100, 116, True), [])
            check('resize-keeps-eligible-pointer-capture', lambda: resize(1200, 680), [])
            capture('resized')
            check('resized-pointer-up-activates-once', lambda: pointer(100, 116, False), [['ui:activate', 1]])
            check('restore-client-size', lambda: resize(1280, 720), [])
            check('fresh-game-key-pair-after-blur', lambda: press(65), [['game:key', 1], ['game:key', 0]])
            check('orphan-game-keyup-is-inert', lambda: key(65, False), [])
            capture('final')
        else:
            units = -scroll_target * 3
            assert -32768 <= units <= 32767
            point = wintypes.POINT(round(100 * report['dpi']), round(116 * report['dpi']))
            post(0x200, 0, (point.y & 0xffff) << 16 | (point.x & 0xffff))
            assert user.ClientToScreen(hwnd, ctypes.byref(point))
            check('posted-wheel-no-game-input', lambda: post(0x20a, (units & 0xffff) << 16, (point.y & 0xffff) << 16 | (point.x & 0xffff)), [])
            capture('scrolled')
            # winit 0.30.13 Windows event_loop converts i16/WHEEL_DELTA to f32;
            # Player then promotes the actual line delta to f64, once, at40px.
            normalized = -struct.unpack('f', struct.pack('f', units / 120))[0] * 40
            report['wheel'] = {'target': scroll_target, 'win32Units': units, 'normalizedLogicalDelta': normalized, 'clampedTarget': max(0, min(4320, normalized)), 'exactFrozenOffset': normalized == scroll_target, 'scope': 'Actual posted wheel conversion; fractional f32 offsets do not accept exact frozen12/24px alignment.'}
            check('scrolled-half-open-bottom-is-game-input', lambda: click(100, 584), [['game:click', 1], ['game:click', 0]])
            check('scrolled-clipped-top-is-ui-input', lambda: click(56, 104), [['ui:activate', 1]])
            check('scrolled-last-physical-pixel-is-ui-input', lambda: click(663, 583), [['ui:activate', 1]])
            capture('scrolled-hit')
        report['terminalInventory'] = inventory(report['initialInventory'], 'after')
        for field in ['hostSession', 'selected', 'generation']:
            assert report['initialInventory'][field] == report['terminalInventory'][field]
        assert report['initialInventory']['generation'] == 1
        post(0x10)
        child.wait(timeout=5)
        assert child.returncode == 0
    outputs = [json.loads(line) for line in (root / 'stdout.txt').read_text(encoding='utf-8').splitlines()]
    result = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
    audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    report['audio'] = audio
    assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
    stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert len(starts) == len(stops) == 32
    assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
    assert all(r['tick'] <= 120 for r in starts)
    assert all(r['tick'] >= report['cases'][-1]['tick'] for r in stops)
    assert len({(r['session'],r['execution'],r['revision']) for r in starts+stops}) == 1
    report['audioCheck'] = {'status':'PASS','uniqueVoices':32,'starts':32,'terminalStops':32,'hotRestarts':0,'endpointSignal':'NOT_RUN'}
    report['close'] = result
    assert result['ok'] and result['close']['status'] == 'completed'
    retired = result['close']['nativeUiRetirement']
    assert retired['status'] == 'completed'
    assert retired['after']['closed'] and retired['after']['glyphResidency']['entries'] == 0
    retained = {node['id']: node for node in retired['before']['retained']}
    if scroll_target is None:
        assert retained['row-001']['text'] == '释放2', retained['row-001']
        assert retained['row-000']['text'] == '触发8', retained['row-000']
        assert retired['before']['activated'] == 8
        assert len(retired['before']['retained']) == 24
        report['cases'].append({'id': 'SDK-commits-eight-activations-and-two-distinct-key-releases-before-retirement', 'status': 'PASS', 'activationText': retained['row-000']['text'], 'releaseText': retained['row-001']['text']})
    else:
        target = report['wheel']['clampedTarget']
        first = math.floor(target / 24)
        last = min(199, math.ceil((target + 480) / 24) - 1)
        actual_rows = [node for node in retired['before']['retained'] if node['id'].startswith('row-')]
        report['wheel']['retainedRows'] = actual_rows
        assert retired['before']['activated'] == 2
        assert retired['before']['focus'] == f'row-{math.floor((target + 479) / 24):03}'
        assert [node['id'] for node in actual_rows] == [f'row-{i:03}' for i in range(first, last + 1)], report['wheel']
        for node in actual_rows:
            index = int(node['id'][4:])
            expected_y = 104 + 24 * index - target
            assert abs(node['bounds']['y'] - expected_y) <= .00001
            expected_top = max(104, expected_y)
            expected_bottom = min(584, expected_y + 24)
            assert abs(node['clipped']['y'] - expected_top) <= .00001
            assert abs(node['clipped']['height'] - (expected_bottom - expected_top)) <= .00001
        report['cases'].append({'id': 'actual-wheel-retained-range-and-half-open-clips', 'status': 'PASS', 'target': target, 'rows': len(actual_rows)})
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned()
            user.PostMessageW(hwnd, 0x10, 0, 0)
            child.wait(timeout=5)
            report['failureClose'] = json.loads((root / 'stdout.txt').read_text(encoding='utf-8'))
        except Exception:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=3)
    report['trace'] = trace()
    (root / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: report[key] for key in ['status', 'scope', 'failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
