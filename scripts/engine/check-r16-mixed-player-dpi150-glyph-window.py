"""Exact glyph journey with the validated read-only attached-monitor placement."""
from pathlib import Path
glyph_source = Path('scripts/engine/check-r16-mixed-player-glyph-window.py').read_text(encoding='utf8')
glyph_prefix, glyph_body = glyph_source.split('\ntry:\n',1)
exec(compile(glyph_prefix, 'scripts/engine/check-r16-mixed-player-glyph-window.py', 'exec'))
monitor_source = Path('scripts/engine/check-r16-mixed-player-dpi150-input-window.py').read_text(encoding='utf8')
monitor_definitions = 'class MonitorInfo' + monitor_source.split('class MonitorInfo',1)[1].split('# The complete original journey',1)[0]
exec(compile(monitor_definitions, 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'exec'))
report['scope'] = 'Current ordinary Release UI200/audio32 exact aggregate3072glyph journey on actual144DPI attached monitor; no200%DPI/performance/endpoint qualification'
exec(compile('try:\n' + glyph_body, 'scripts/engine/check-r16-mixed-player-glyph-window.py', 'exec'))
