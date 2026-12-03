"""Run original owned-window journey with exactly one logged CLI specialization."""
import json
from pathlib import Path
import runpy
import subprocess
import sys

helper, binary, package, destination, mode = sys.argv[1:6]
assert mode in ['off', 'on']
assert helper in ['scripts/engine/measure-r16-player-input-latency.py',
                  'scripts/engine/measure-r16-player-input-latency-dpi200.py']
original_spawn = subprocess.Popen
calls = 0


def spawn(arguments, *args, **kwargs):
    global calls
    expected = [binary, '--package', package, '--native-window-input-trace', '--native-audio-cursor-trace']
    assert arguments == expected and calls == 0, 'ONLY_ORIGINAL_OWNED_PLAYER_SPAWN'
    calls += 1
    command = [*arguments, *(['--profile-frames', '3600'] if mode == 'on' else [])]
    with (Path(destination) / 'player-launch.json').open('x', encoding='utf8') as stream:
        json.dump(dict(mode=mode, original=arguments, actual=command, helper=helper), stream, indent=2)
    return original_spawn(command, *args, **kwargs)


subprocess.Popen = spawn
sys.argv = [helper, binary, package, destination]
try:
    runpy.run_path(helper, run_name='__main__')
finally:
    subprocess.Popen = original_spawn
