"""Exact scene journeys specialized only for attached144DPI window geometry."""
from pathlib import Path
import os
selected_helper = ('check-r16-mixed-player-scene-failure-audio.py'
                   if os.environ.get('R16_SCENE_AUDIO_FAILURE_ONLY') == '1'
                   else 'check-r16-mixed-player-scene-window.py')
scene_source = Path(__file__).with_name(selected_helper).read_text(encoding='utf8')
scene_prefix, scene_body = scene_source.split('\ntry:\n', 1)
exec(compile(scene_prefix, selected_helper, 'exec'))
monitor_source = Path(__file__).with_name('check-r16-mixed-player-dpi150-input-window.py').read_text(encoding='utf8')
monitor_definitions = 'class MonitorInfo' + monitor_source.split('class MonitorInfo', 1)[1].split('# The complete original journey', 1)[0]
exec(compile(monitor_definitions, 'check-r16-mixed-player-dpi150-input-window.py', 'exec'))
specializations = {
    "assert report['dpi'] == 1": "assert report['dpi'] == 1.5",
    "assert report['clientPhysical'] == [1280, 720]": "assert report['clientPhysical'] == [1920, 1080]",
}
for original, specialized in specializations.items():
    assert scene_body.count(original) == 1
    scene_body = scene_body.replace(original, specialized)
report['geometrySpecialization'] = specializations
report['originalHelper'] = selected_helper
report['scope'] = 'Current ordinary Release UI200/audio32 Player16 scene/failed-session ownership on actual144DPI attached monitor; no200%DPI/lifecycle/performance qualification'
exec(compile('try:\n' + scene_body, selected_helper, 'exec'))
