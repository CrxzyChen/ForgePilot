"""Unchanged glyph journey on the actual192DPI owned-panel placement."""
from pathlib import Path

original = Path('scripts/engine/check-r16-mixed-player-glyph-window.py')
prefix, body = original.read_text(encoding='utf8').split('\ntry:\n', 1)
exec(compile(prefix, str(original), 'exec'))
placement_path = Path('scripts/engine/check-r16-mixed-player-dpi200-input-window.py')
source = placement_path.read_text(encoding='utf8')
placement = 'monitor_source = ' + source.split('monitor_source = ', 1)[1].split("\nexec(compile('try:\\n' + body", 1)[0]
exec(compile(placement, str(placement_path), 'exec'))
report['scope'] = 'Actual192DPI current Release UI200/audio32 unchanged3072scalar pressure. Tested panel visible; decorated window can exceed monitor. Aggregate functional evidence only.'
exec(compile('try:\n' + body, str(original), 'exec'))
