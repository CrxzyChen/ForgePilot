"""Run original input assertions with an explicit, PID-owned synthetic focus setup."""
from pathlib import Path

source = Path('scripts/engine/check-r16-mixed-player-input-window.py').read_text(encoding='utf8')
definitions, body = source.split('\ntry:\n', 1)
exec(compile(definitions, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))
original_wait = wait


def wait(predicate, timeout=8):
    result = original_wait(predicate, timeout)
    if predicate is window:
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(result, ctypes.byref(pid))
        assert child.poll() is None and pid.value == child.pid
        assert kernel.GetProcessId(child._handle) == child.pid
        # Winit emits Focused(false) only after both activation and focus were true.
        # No global foreground API or physical input is used.
        setup = [{'message': 0x86, 'wparam': 1, 'lparam': 0},
                 {'message': 0x7, 'wparam': 0, 'lparam': 0}]
        for event in setup:
            assert user.PostMessageW(result, event['message'], event['wparam'], event['lparam'])
        report['syntheticInitialFocusSetup'] = setup
    return result


exec(compile('try:\n' + body, 'scripts/engine/check-r16-mixed-player-input-window.py', 'exec'))
