"""Original failed-session journey placed on an existing96DPI monitor."""
from pathlib import Path

selected_helper = 'check-r16-mixed-player-scene-failure-audio.py'
scene_source = Path(__file__).with_name(selected_helper).read_text(encoding='utf8')
scene_prefix, scene_body = scene_source.split('\ntry:\n', 1)
exec(compile(scene_prefix, selected_helper, 'exec'))
placement_path = Path(__file__).with_name('check-r16-mixed-player-dpi100-input-window.py')
placement_source = placement_path.read_text(encoding='utf8')
placement = 'class MonitorInfo' + placement_source.split('class MonitorInfo', 1)[1].split("\nexec(compile('try:\\n' + body", 1)[0]
exec(compile(placement, str(placement_path), 'exec'))
report['originalHelper'] = selected_helper
report['scope'] = 'Current Release original failed-session assertions on actual96DPI; owned window placement only, no performance or physical input acceptance.'
exec(compile('try:\n' + scene_body, selected_helper, 'exec'))
