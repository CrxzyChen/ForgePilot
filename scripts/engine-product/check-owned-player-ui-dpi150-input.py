"""Original native 144-DPI journey with a verified owned-window focus precondition."""
from pathlib import Path
from hashlib import sha256

path = 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py'
source = Path(path).read_text(encoding='utf8')
needle = "        report['monitorSelection']['verifiedWindowDpi'] = user.GetDpiForWindow(result)"
assert source.count(needle) == 1
setup = """
        setup = [{'message': 0x86, 'wparam': 1, 'lparam': 0},
                 {'message': 0x7, 'wparam': 0, 'lparam': 0}]
        for event in setup:
            assert user.PostMessageW(result, event['message'], event['wparam'], event['lparam'])
        report['syntheticInitialFocusSetup'] = setup
"""
setup += "        report['nativeDpiAdapter'] = " + repr({'source': path, 'sha256': sha256(source.encode('utf8')).hexdigest()}) + "\n"
# The adapter retains the original DPI/ownership/window-fit/input assertions and
# only posts activation/focus to the PID-verified window, as in the 192-DPI helper.
exec(compile(source.replace(needle, needle + setup), path, 'exec'))
