"""Original WGC capture on actual192DPI; verify owned panel visibility."""
from pathlib import Path
original = Path(__file__).with_name('capture-r16-owned-window.py')
prefix, body = original.read_text(encoding='utf8').split('\ntry:\n', 1)
exec(compile(prefix, str(original), 'exec'))
monitor = Path(__file__).with_name('check-r16-mixed-player-dpi200-input-window.py')
source = monitor.read_text(encoding='utf8')
monitor_definitions = source[source.index('monitor_source ='):source.index("exec(compile('try:\\n' + body")]
placement = '        assert user.SetWindowPos(result, wintypes.HWND(-1), left+8, top, 0, 0, 0x01 | 0x10)'
assert monitor_definitions.count(placement) == 1
monitor_definitions = monitor_definitions.replace(placement, "        report['monitorSelection']['initialWindowDpi'] = user.GetDpiForWindow(result)\n" + placement)
exec(compile(monitor_definitions, str(monitor), 'exec'))
specializations = {
    "assert report['dpi'] == 1": "assert report['dpi'] == 2",
    "assert report['clientPhysical'] == [1280, 720]": "assert report['clientPhysical'] == [2560, 1440]",
    'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 16, 16, 0, 0, 0x01 | 0x10)': 'assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)',
    'image.size == (640, 580)': 'image.size == (1280, 1160)',
    'crop((16, 88, 624, 112))': 'crop((32, 176, 1248, 224))',
}
for before, after in specializations.items():
    assert body.count(before) == 1
    body = body.replace(before, after)
report['geometrySpecialization'] = specializations
report['scope'] = 'Actual192DPI owned HWND capture;original720frames andall assertions preserved exceptphysicalgeometry. Initialplacement isnot warmDPIrotation.'
exec(compile('try:\n' + body, str(original), 'exec'))
