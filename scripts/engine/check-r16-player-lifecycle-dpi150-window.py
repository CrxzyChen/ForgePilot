"""Original thirty-cycle lifecycle on the attached actual144DPI monitor."""
from pathlib import Path
original = Path(__file__).with_name('check-r16-player-lifecycle-window.py')
prefix, body = original.read_text(encoding='utf8').split('\ntry:\n', 1)
exec(compile(prefix, str(original), 'exec'))
monitor = Path(__file__).with_name('check-r16-mixed-player-dpi150-input-window.py')
source = monitor.read_text(encoding='utf8')
monitor_definitions = 'class MonitorInfo' + source.split('class MonitorInfo', 1)[1].split('# The complete original journey', 1)[0]
placement = '        assert user.SetWindowPos(result, wintypes.HWND(-1), left+16, top+16, 0, 0, 0x01 | 0x10)'
assert monitor_definitions.count(placement) == 1
monitor_definitions = monitor_definitions.replace(placement, "        report['monitorSelection']['initialWindowDpi'] = user.GetDpiForWindow(result)\n" + placement)
exec(compile(monitor_definitions, str(monitor), 'exec'))
specializations = {
    "assert report['dpi'] == 1": "assert report['dpi'] == 1.5",
    "assert report['clientPhysical'] == [1280, 720]": "assert report['clientPhysical'] == [1920, 1080]",
    'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)': 'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)',
}
for before, after in specializations.items():
    assert body.count(before) == 1
    body = body.replace(before, after)
report['geometrySpecialization'] = specializations
report['scope'] = 'Actual144DPI ordinary current Release Player30cycles;all original lifecycle assertions retained. Initial owned-window placement does not establish warm1/1.5/2DPI rotation or full qualification.'
exec(compile('try:\n' + body, str(original), 'exec'))
