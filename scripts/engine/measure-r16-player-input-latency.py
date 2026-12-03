"""Owned Release window: posted-input to verified desktop RGB upper bounds."""
import ctypes
from ctypes import wintypes as w
import hashlib
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import time
import traceback
import zlib

binary, package, destination = sys.argv[1:4]
root = Path(destination)
u = ctypes.WinDLL('user32', use_last_error=True)
g = ctypes.WinDLL('gdi32', use_last_error=True)
k = ctypes.WinDLL('kernel32', use_last_error=True)
u.SetProcessDpiAwarenessContext.argtypes = [w.HANDLE]
assert u.SetProcessDpiAwarenessContext(w.HANDLE(-4))
callback = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
u.EnumWindows.argtypes = [callback, w.LPARAM]
u.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
u.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
u.GetClientRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
u.GetDpiForWindow.argtypes = [w.HWND]
u.GetDpiForWindow.restype = w.UINT
u.ClientToScreen.argtypes = [w.HWND, ctypes.POINTER(w.POINT)]
u.WindowFromPoint.argtypes = [w.POINT]
u.WindowFromPoint.restype = w.HWND
u.SetWindowPos.argtypes = [w.HWND, w.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.UINT]
u.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
u.MapVirtualKeyW.argtypes = [w.UINT, w.UINT]
u.MapVirtualKeyW.restype = w.UINT
u.GetDC.argtypes = [w.HWND]
u.GetDC.restype = w.HDC
u.ReleaseDC.argtypes = [w.HWND, w.HDC]
g.CreateCompatibleDC.argtypes = [w.HDC]
g.CreateCompatibleDC.restype = w.HDC
g.CreateCompatibleBitmap.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int]
g.CreateCompatibleBitmap.restype = w.HBITMAP
g.SelectObject.argtypes = [w.HDC, w.HANDLE]
g.SelectObject.restype = w.HANDLE
g.BitBlt.argtypes = [w.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.HDC, ctypes.c_int, ctypes.c_int, w.DWORD]
g.GetDIBits.argtypes = [w.HDC, w.HBITMAP, w.UINT, w.UINT, ctypes.c_void_p, ctypes.c_void_p, w.UINT]
g.DeleteObject.argtypes = [w.HANDLE]
g.DeleteDC.argtypes = [w.HDC]
k.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
k.GetProcessId.argtypes = [w.HANDLE]
k.GetProcessId.restype = w.DWORD
child = None
hwnd = None
offset = 0
traces = []
report = {'status': 'FAIL', 'qualification': 'NOT_RUN', 'actions': [], 'failures': [],
          'scope': 'Current-DPI Release posted ordinary input to observed composed RGB upper bounds. Queue/readback included; not physical input-to-photon or full R16 qualification.'}


def trace():
    global offset
    path = root / 'stderr.jsonl'
    if not path.exists():
        return traces
    with path.open(encoding='utf-8') as stream:
        stream.seek(offset)
        while True:
            position = stream.tell()
            line = stream.readline()
            if not line or not line.endswith('\n'):
                offset = position
                break
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get('kind') == 'native-window-input-trace/1':
                assert row['stage'] != 'trace-truncated'
                traces.append(row)
    return traces


def tick():
    return max((r['tick'] for r in trace() if r['stage'] == 'inputs-committed'), default=-1)


def wait(fn, timeout=10):
    end = time.perf_counter() + timeout
    while time.perf_counter() < end:
        assert child.poll() is None, 'Player exited during observation'
        result = fn()
        if result:
            return result
        time.sleep(.002)
    raise AssertionError('OWNED_OBSERVATION_TIMEOUT')


def window():
    matches = []
    @callback
    def visit(handle, _):
        pid = w.DWORD()
        u.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == child.pid:
            title = ctypes.create_unicode_buffer(512)
            u.GetWindowTextW(handle, title, 512)
            if 'R16 Player UI Input' in title.value:
                matches.append(handle)
        return True
    u.EnumWindows(visit, 0)
    return matches[0] if matches else None


def owned():
    assert child.poll() is None and k.GetProcessId(child._handle) == child.pid
    birth, exited, kernel, user = (w.FILETIME() for _ in range(4))
    assert k.GetProcessTimes(child._handle, ctypes.byref(birth), ctypes.byref(exited), ctypes.byref(kernel), ctypes.byref(user))
    identity = str(birth.dwHighDateTime << 32 | birth.dwLowDateTime)
    assert report.setdefault('birthFileTime100ns', identity) == identity
    assert exited.dwHighDateTime == exited.dwLowDateTime == 0
    pid = w.DWORD()
    u.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    assert pid.value == child.pid


def post(message, param=0, detail=0):
    assert u.PostMessageW(hwnd, message, param, detail)


def action(kind):
    # Ownership is checked immediately before the caller's timed dispatch.
    if kind == 'pointer':
        x, y = round(600 * report['dpi']), round(116 * report['dpi'])
        packed = (y << 16) | x
        post(0x200, 0, packed)
        post(0x201, 1, packed)
        post(0x202, 0, packed)
    else:
        code = 13 if kind == 'enter' else 32
        scan = u.MapVirtualKeyW(code, 0)
        post(0x100, code, 1 | scan << 16)
        post(0x101, code, 1 | scan << 16 | 3 << 30)


def capture(area=(56, 104, 128, 24)):
    started = time.perf_counter_ns()
    owned()
    assert u.GetDpiForWindow(hwnd) / 96 == report['dpi']
    rect = w.RECT()
    assert u.GetClientRect(hwnd, ctypes.byref(rect))
    assert [rect.right, rect.bottom] == report['clientPhysical']
    x, y, width, height = [round(v * report['dpi']) for v in area]
    origin = w.POINT(x, y)
    assert u.ClientToScreen(hwnd, ctypes.byref(origin))
    for sx in sorted(set([0, width - 1, *range(0, width, max(1, round(16 * report['dpi'])))])):
        for sy in sorted(set([0, height - 1, *range(0, height, max(1, round(4 * report['dpi'])))])):
            pid = w.DWORD()
            u.GetWindowThreadProcessId(u.WindowFromPoint(w.POINT(origin.x + sx, origin.y + sy)), ctypes.byref(pid))
            assert pid.value == child.pid, 'OWNED_RGB_REGION_OCCLUDED'
    screen = u.GetDC(None)
    memory = g.CreateCompatibleDC(screen)
    bitmap = g.CreateCompatibleBitmap(screen, width, height)
    assert screen and memory and bitmap
    previous = g.SelectObject(memory, bitmap)
    try:
        assert g.BitBlt(memory, 0, 0, width, height, screen, origin.x, origin.y, 0x00cc0020)
        g.SelectObject(memory, previous)
        info = ctypes.create_string_buffer(struct.pack('<IiiHHIIiiII', 40, width, -height, 1, 32, 0, width * height * 4, 0, 0, 0, 0))
        data = ctypes.create_string_buffer(width * height * 4)
        assert g.GetDIBits(screen, bitmap, 0, height, data, info, 0) == height
        bgra = data.raw
        rgb = bytearray(width * height * 3)
        rgb[0::3], rgb[1::3], rgb[2::3] = bgra[2::4], bgra[1::4], bgra[0::4]
    finally:
        g.SelectObject(memory, previous)
        g.DeleteObject(bitmap)
        g.DeleteDC(memory)
        u.ReleaseDC(None, screen)
    owned()
    return bytes(rgb), {'startedNs': str(started), 'completedNs': str(time.perf_counter_ns()),
                        'width': width, 'height': height, 'areaLogical': list(area), 'sha256': hashlib.sha256(rgb).hexdigest()}


def png(name, rgb, sample):
    width, height = sample['width'], sample['height']
    scanlines = b''.join(b'\x00' + rgb[y * width * 3:(y + 1) * width * 3] for y in range(height))
    def chunk(kind, value):
        return struct.pack('>I', len(value)) + kind + value + struct.pack('>I', zlib.crc32(kind + value) & 0xffffffff)
    encoded = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(scanlines)) + chunk(b'IEND', b'')
    path = root / (name + '.png')
    path.write_bytes(encoded)
    return str(path)


def settle():
    before = tick()
    wait(lambda: tick() >= before + 4)


try:
    with (root / 'stdout.jsonl').open('w', encoding='utf-8') as stdout, (root / 'stderr.jsonl').open('w', encoding='utf-8') as stderr:
        child = subprocess.Popen([binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace'],
                                 stdout=stdout, stderr=stderr, cwd=root)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        owned()
        assert u.SetWindowPos(hwnd, w.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)
        # Window discovery can precede the application's initial resize. The
        # frozen experiment starts after120committedTicks, not at HWND creation.
        wait(lambda: tick() >= 120, 15)
        report['dpi'] = u.GetDpiForWindow(hwnd) / 96
        assert report['dpi'] in [1, 1.5, 2]
        rect = w.RECT()
        assert u.GetClientRect(hwnd, ctypes.byref(rect))
        report['clientPhysical'] = [rect.right, rect.bottom]
        assert report['clientPhysical'] == [round(1280 * report['dpi']), round(720 * report['dpi'])]
        action('pointer')  # Focus/setup, not one of the measured20 actions.
        settle()
        setup = [r for r in trace() if r['stage'] == 'input-decision']
        assert len(setup) == 1 and setup[0]['details']['action'] == 'ui:activate' and setup[0]['details']['accepted']
        baseline, sample = capture()
        settle()
        stable, stable_sample = capture()
        assert baseline == stable, 'SETUP_TEXT_NOT_STABLE'
        report['baseline'] = {**sample, 'png': png('baseline', baseline, sample), 'setupDecision': setup[0]}
        panel, panel_sample = capture((40, 40, 640, 580))
        report['initialPanel'] = {**panel_sample, 'png': png('initial-panel', panel, panel_sample)}
        for index in range(20):
            kind = ['pointer', 'enter', 'space'][index % 3]
            boundary = len(trace())
            owned()
            started = time.perf_counter_ns()
            action(kind)
            row = {'id': index + 1, 'kind': kind, 'expectedText': '触发' + str(index + 2),
                   'startedNs': str(started), 'previousRgbSha256': hashlib.sha256(baseline).hexdigest(), 'attempts': []}
            report['actions'].append(row)
            deadline = started + 2_000_000_000
            while True:
                assert time.perf_counter_ns() < deadline, 'INPUT_PIXEL_TIMEOUT'
                events = trace()[boundary:]
                decisions = [r for r in events if r['stage'] == 'input-decision']
                assert len(decisions) <= 1, 'INPUT_DUPLICATE_OR_GAMEPLAY_LEAK'
                if not decisions:
                    time.sleep(.002)
                    continue
                decision = decisions[0]
                assert decision['details']['accepted'] and decision['details']['action'] == 'ui:activate' and decision['details']['value'] == 1
                sequence = decision['details']['receipt']['sequence']
                commits = [r for r in events if r['stage'] == 'inputs-committed' and sequence in r['details']['sequences']]
                assert len(commits) <= 1
                if not commits:
                    time.sleep(.002)
                    continue
                rgb, sample = capture()
                changes = [p for p in range(len(rgb) // 3) if rgb[p * 3:p * 3 + 3] != baseline[p * 3:p * 3 + 3]]
                sample['changedPixels'] = len(changes)
                sample['changedColumns'] = sorted({p % sample['width'] for p in changes})
                row['attempts'].append(sample)
                if len(changes) < 4:
                    time.sleep(.002)
                    continue
                assert all(round(24 * report['dpi']) <= x < sample['width'] - round(8 * report['dpi']) for x in sample['changedColumns']), 'NON_DIGIT_OR_BACKGROUND_CHANGE'
                row.update(decision=decision, commit=commits[0], acceptedCapture=sample,
                           upperBoundMs=(int(sample['completedNs']) - started) / 1_000_000,
                           acceptedPng=png('action-' + str(index + 1), rgb, sample))
                break
            settle()
            after, after_sample = capture()
            row['stableCapture'] = {**after_sample, 'png': png('stable-' + str(index + 1), after, after_sample)}
            assert rgb == after, 'ACCEPTED_PIXELS_DIFFER_FROM_STABLE_TARGET'
            assert len([r for r in trace()[boundary:] if r['stage'] == 'input-decision']) == 1
            baseline = after
        panel, panel_sample = capture((40, 40, 640, 580))
        report['finalPanel'] = {**panel_sample, 'png': png('final-panel', panel, panel_sample)}
        owned()
        post(0x10)
        child.wait(timeout=5)
        assert child.returncode == 0
    outputs = [json.loads(line) for line in (root / 'stdout.jsonl').read_text(encoding='utf-8').splitlines()]
    audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
    closed = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
    report['close'] = closed
    report['audio'] = audio
    assert closed['ok'] and closed['close']['status'] == 'completed'
    retired = closed['close']['nativeUiRetirement']
    assert retired['status'] == 'completed' and retired['after']['closed']
    assert retired['after']['glyphResidency']['entries'] == 0
    assert retired['before']['activated'] == 21
    retained = retired['before']['retained']
    assert len([r for r in retained if r['id'].startswith('row-')]) == 20
    assert next(r for r in retained if r['id'] == 'row-000')['text'] == '触发21'
    assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
    starts = [r for r in audio['records'] if r['stage'] == 'device-start-accepted']
    stops = [r for r in audio['records'] if r['stage'] == 'device-stop-issued']
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert len(starts) == len(stops) == 32
    assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
    assert all(r['tick'] <= 120 for r in starts)
    assert all(r['tick'] >= report['actions'][-1]['commit']['tick'] for r in stops)
    report['p95UpperBoundMs'] = sorted(r['upperBoundMs'] for r in report['actions'])[math.ceil(20 * .95) - 1]
    assert report['p95UpperBoundMs'] <= 100, 'INPUT_PIXEL_UPPER_BOUND_NOT_PROVEN_WITHIN100MS'
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned()
            post(0x10)
            child.wait(timeout=5)
        except Exception:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=3)
    report['trace'] = trace()
    (root / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'actions': len(report['actions']), 'p95UpperBoundMs': report.get('p95UpperBoundMs'), 'failures': report['failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
