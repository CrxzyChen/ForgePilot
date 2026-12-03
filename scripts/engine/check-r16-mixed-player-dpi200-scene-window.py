"""Exact scene assertions specialized only for actual192DPI owned-panel placement."""
from pathlib import Path
import os
selected_helper = ('check-r16-mixed-player-scene-failure-audio.py'
                   if os.environ.get('R16_SCENE_AUDIO_FAILURE_ONLY') == '1'
                   else 'check-r16-mixed-player-scene-window.py')
scene_source = Path(__file__).with_name(selected_helper).read_text(encoding='utf8')
scene_prefix, scene_body = scene_source.split('\ntry:\n', 1)
exec(compile(scene_prefix, selected_helper, 'exec'))
placement_path = Path(__file__).with_name('check-r16-mixed-player-dpi200-input-window.py')
placement_source = placement_path.read_text(encoding='utf8')
placement = 'monitor_source = ' + placement_source.split('monitor_source = ', 1)[1].split("\nexec(compile('try:\\n' + body", 1)[0]
exec(compile(placement, str(placement_path), 'exec'))
specializations = {
    "assert report['dpi'] == 1": "assert report['dpi'] == 2",
    "assert report['clientPhysical'] == [1280, 720]": "assert report['clientPhysical'] == [2560, 1440]",
}
for original, specialized in specializations.items():
    assert scene_body.count(original) == 1
    scene_body = scene_body.replace(original, specialized)
report['geometrySpecialization'] = specializations
report['originalHelper'] = selected_helper
report['scope'] = 'Current Release UI200/audio32 Player16 original scene/failed-session assertions on actual192DPI. Owned panel visible; decorated outer window partially exceeds monitor. No whole-window-fit/lifecycle-repetitions/performance qualification.'
exec(compile('try:\n' + scene_body, selected_helper, 'exec'))
