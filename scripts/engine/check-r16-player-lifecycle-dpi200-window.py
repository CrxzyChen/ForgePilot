"""Original thirty-cycle lifecycle on the attached actual192DPI monitor."""
from pathlib import Path

original = Path(__file__).with_name('check-r16-player-lifecycle-window.py')
prefix, body = original.read_text(encoding='utf8').split('\ntry:\n', 1)
exec(compile(prefix, str(original), 'exec'))
monitor = Path(__file__).with_name('check-r16-mixed-player-dpi200-input-window.py')
source = monitor.read_text(encoding='utf8')
placement = 'monitor_source = ' + source.split('monitor_source = ', 1)[1].split("\nexec(compile('try:\\n' + body", 1)[0]
move = '        assert user.SetWindowPos(result, wintypes.HWND(-1), left+8, top, 0, 0, 0x01 | 0x10)'
assert placement.count(move) == 1
placement = placement.replace(move, "        report['monitorSelection']['initialWindowDpi'] = user.GetDpiForWindow(result)\n" + move)
exec(compile(placement, str(monitor), 'exec'))
specializations = {
    "assert report['dpi'] == 1": "assert report['dpi'] == 2",
    "assert report['clientPhysical'] == [1280, 720]": "assert report['clientPhysical'] == [2560, 1440]",
    'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)': 'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)',
}
for before, after in specializations.items():
    assert body.count(before) == 1
    body = body.replace(before, after)
report['geometrySpecialization'] = specializations
report['scope'] = 'Actual192DPI current Release30cycles with all original lifecycle assertions. Entire tested panel visible; decorated window can exceed monitor. No warmDPI rotation or full qualification.'
exec(compile('try:\n' + body, str(original), 'exec'))
