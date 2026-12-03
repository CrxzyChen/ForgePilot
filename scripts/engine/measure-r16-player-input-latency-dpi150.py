"""Exact existing adapter specialization; original gameplay/assertion body stays intact."""
from pathlib import Path

adapter = Path('scripts/engine/measure-r16-player-input-latency-dpi200.py')
text = adapter.read_text(encoding='utf8')
# Only the explicit display/physical geometry specialization changes.
changes = {
    'actual192DPI': 'actual144DPI',
    '[192, 192]': '[144, 144]',
    'right-left >= 1440 and bottom-top >= 1320': 'right-left >= 1080 and bottom-top >= 990',
    'Actual192DPI': 'Actual144DPI',
    '== 192': '== 144',
    '[2560, 1440]': '[1920, 1080]',
    'width = 2560 +': 'width = 1920 +',
    'height = 1440 +': 'height = 1080 +',
    '[origin.x+80, origin.y+80, origin.x+1360, origin.y+1240]': '[origin.x+60, origin.y+60, origin.x+1020, origin.y+930]',
}
for old, new in changes.items():
    assert old in text, old
    text = text.replace(old, new)
exec(compile(text, str(adapter), 'exec'))
