"""Fixed recorder entry with file output;console rendering cannot gate its timer."""
import argparse
import contextlib
import json
from pathlib import Path
import runpy
import sys
import traceback

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('request', type=Path)
parser.add_argument('--validate-only', action='store_true')
args = parser.parse_args()
request_path = args.request.resolve()
assert request_path.is_relative_to(root / 'artifacts/engine-functional/r16-studio-wpr-window')
request = json.loads(request_path.read_text(encoding='utf8'))
control = Path(request['control']).resolve()
assert control == request_path.parent / 'wpr-control'
assert request['identity'] == 'r16-studio-wpr-window/1'
assert str(Path(__file__).resolve()) in request['hashes'], 'FILE_OUTPUT_ENTRY_NOT_BOUND'
assert not (control / 'state.json').exists(), 'ONE_SHOT_ALREADY_USED'
control.mkdir(exist_ok=True)
assert not (control / 'recorder.stdout').exists(), 'FILE_OUTPUT_ENTRY_ALREADY_USED'
sys.argv = [str(root / 'scripts/engine/capture-r16-studio-wpr.py'), str(request_path)]
if args.validate_only:
    sys.argv.append('--validate-only')
exit_code = 0
with (control / 'recorder.stdout').open('x', encoding='utf8') as stdout, (control / 'recorder.stderr').open('x', encoding='utf8') as stderr:
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            runpy.run_path(sys.argv[0], run_name='__main__')
        except SystemExit as error:
            exit_code = error.code
        except BaseException:
            traceback.print_exc()
            exit_code = 1
raise SystemExit(exit_code)
