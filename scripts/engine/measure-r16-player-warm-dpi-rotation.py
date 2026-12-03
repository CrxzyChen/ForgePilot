"""Same-process actual monitor DPI roundtrips around the original input journey."""
from pathlib import Path

helper = Path('scripts/engine/measure-r16-player-input-latency.py')
source = helper.read_text(encoding='utf8')
definitions, body = source.split('\ntry:\n', 1)
exec(compile(definitions, str(helper), 'exec'))
user, wintypes, kernel = u, w, k
user.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
monitor_source = Path('scripts/engine/check-r16-mixed-player-dpi150-input-window.py')
monitor_definitions = 'class MonitorInfo' + monitor_source.read_text(encoding='utf8').split('class MonitorInfo', 1)[1].split('matches = ', 1)[0]
exec(compile(monitor_definitions, str(monitor_source), 'exec'))
selected = {}
for dpi in [96, 192]:
    matches = [m for m in monitors if m['effectiveDpiHR'] == 0 and m['effectiveDpi'] == [dpi, dpi]]
    assert len(matches) == 1, json.dumps(monitors)
    selected[dpi] = matches[0]
report.update(scope='Actual96/192DPI same-parent warm roundtrips with unchanged original20input assertions; no144DPI/fullR16qualification.',
              monitors=monitors, rotations=[])
original_wait = wait


def geometry(handle, dpi):
    rect = w.RECT()
    assert user.GetClientRect(handle, ctypes.byref(rect))
    return user.GetDpiForWindow(handle) == dpi and [rect.right, rect.bottom] == [1280*dpi//96, 720*dpi//96]


def place(handle, dpi):
    pid = w.DWORD()
    user.GetWindowThreadProcessId(handle, ctypes.byref(pid))
    assert child.poll() is None and pid.value == child.pid and kernel.GetProcessId(child._handle) == child.pid
    left, top, _, _ = selected[dpi]['workPhysical']
    assert user.SetWindowPos(handle, w.HWND(-1), left+8, top, 0, 0, 0x01 | 0x10)
    original_wait(lambda: geometry(handle, dpi), 8)


def wait(predicate, timeout=10):
    result = original_wait(predicate, timeout)
    if predicate is window:
        place(result, 96)
    return result


def move(dpi, label):
    owned()
    before_tick = tick()
    place(hwnd, dpi)
    report['dpi'] = dpi / 96
    report['clientPhysical'] = [1280*dpi//96, 720*dpi//96]
    settle()
    rgb, sample = capture((40, 40, 640, 580))
    settle()
    stable, stable_sample = capture((40, 40, 640, 580))
    assert rgb == stable, 'DPI_PANEL_NOT_STABLE'
    assert tick() > before_tick
    origin = w.POINT(0, 0)
    assert user.ClientToScreen(hwnd, ctypes.byref(origin))
    row = {'dpi': dpi, 'tickBefore': before_tick, 'tickAfter': tick(),
           'hwnd': int(hwnd), 'pid': child.pid, 'birth': report['birthFileTime100ns'],
           'clientPhysical': report['clientPhysical'], 'clientOriginPhysical': [origin.x, origin.y],
           'monitor': selected[dpi], 'capture': {**sample, 'png': png(label, rgb, sample)},
           'stableCapture': stable_sample}
    return rgb, row


def rotate(index):
    source_dpi = int(report['dpi'] * 96)
    target_dpi = 192 if source_dpi == 96 else 96
    previous, previous_sample = capture((40, 40, 640, 580))
    row = {'beforeActionIndex': index, 'sourceDpi': source_dpi, 'targetDpi': target_dpi,
           'before': {**previous_sample, 'png': png('rotation-'+str(index)+'-before', previous, previous_sample)}, 'moves': []}
    report['rotations'].append(row)
    boundary = len(trace())
    target, first = move(target_dpi, 'rotation-'+str(index)+'-target1'); row['moves'].append(first)
    returned, second = move(source_dpi, 'rotation-'+str(index)+'-return'); row['moves'].append(second)
    assert returned == previous, 'SOURCE_DPI_ROUNDTRIP_PIXELS_CHANGED'
    target_again, third = move(target_dpi, 'rotation-'+str(index)+'-target2'); row['moves'].append(third)
    assert target == target_again, 'TARGET_DPI_REPEAT_PIXELS_CHANGED'
    assert not [r for r in trace()[boundary:] if r['stage'] == 'input-decision'], 'DPI_MOVE_GENERATED_SEMANTIC_INPUT'
    row['status'] = 'PASS'
    # The next original timed action starts against the same text at its new DPI.
    return capture()[0]


needle = "        for index in range(20):\n            kind = ['pointer', 'enter', 'space'][index % 3]"
assert body.count(needle) == 1
body = body.replace(needle, "        for index in range(20):\n            if index in [0, 5, 10, 15]:\n                baseline = rotate(index)\n            kind = ['pointer', 'enter', 'space'][index % 3]")
needle = "            report['actions'].append(row)"
assert body.count(needle) == 1
body = body.replace(needle, "            row['dpi'] = report['dpi']\n" + needle)
exec(compile('try:\n' + body, str(helper), 'exec'))
