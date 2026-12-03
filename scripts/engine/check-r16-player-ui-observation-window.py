"""Compare the existing UI work switch through unchanged ordinary window journeys."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

source = Path('artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json')
gate = json.loads(source.read_text(encoding='utf8'))
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
bound = {**gate['hashes'], **gate['artifactHashes']}
for path, expected in bound.items():
    assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == expected, path
package = next(path for path in gate['hashes'] if path.endswith('input-latency.player.json'))
binary = str(Path('target/release/ai-game-player.exe').resolve())
assert any(Path(path).resolve() == Path(binary) for path in bound)
helpers = {1: 'scripts/engine/measure-r16-player-input-latency.py',
           2: 'scripts/engine/measure-r16-player-input-latency-dpi200.py'}
for path in [str(source), __file__, *helpers.values(),
             'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
             'docs/testing/R16-PLAYER-UI-OBSERVATION-WINDOW.json']:
    bound[path] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
base = Path('artifacts/engine-functional/r16-player-ui-observation-window')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-player-ui-observation-window/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'contract': 'docs/testing/R16-PLAYER-UI-OBSERVATION-WINDOW.json',
          'hashes': bound, 'cases': [], 'failures': [], 'skips': [], 'changedInputs': []}
for dpi in [1, 2]:
    for repetition in range(3):
        for observed in [False, True]:
            name = f'dpi-{dpi}-rep-{repetition}-observed-{observed}'
            folder = out / name
            folder.mkdir()
            case = {'id': name, 'dpi': dpi, 'repetition': repetition,
                    'observed': observed, 'destination': str(folder), 'status': 'FAIL'}
            report['cases'].append(case)
            try:
                env = os.environ.copy()
                env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
                if observed:
                    env['AI_GAME_PLAYER_OBSERVE_UI_WORK'] = '1'
                command = [sys.executable, '-X', 'utf8', helpers[dpi], binary, package, str(folder)]
                run = subprocess.run(command, env=env, capture_output=True, text=True, encoding='utf8', timeout=90)
                (folder / 'process.json').write_text(json.dumps({'command': command,
                    'uiObservation': env.get('AI_GAME_PLAYER_OBSERVE_UI_WORK'),
                    'exit': run.returncode, 'stdout': run.stdout, 'stderr': run.stderr}, indent=2), encoding='utf8')
                assert run.returncode == 0, run.stdout + run.stderr
                measured = json.loads((folder / 'result.json').read_text(encoding='utf8'))
                assert measured['status'] == 'PASS' and measured['dpi'] == dpi
                ui = measured['close']['close']['nativeUiRetirement']['before']
                assert (ui['work'] is not None) == observed
                assert (ui['glyphWork'] is not None) == observed
                case.update(status='PASS', pid=measured['pid'], birth=measured['birthFileTime100ns'],
                            actions=len(measured['actions']), p95UpperBoundMs=measured['p95UpperBoundMs'])
            except Exception:
                case['error'] = traceback.format_exc()
                report['failures'].append(case['id'])
            print(json.dumps(case), flush=True)
            (out / 'progress.json').write_text(json.dumps(report, indent=2), encoding='utf8')
report['changedInputs'] = [path for path, expected in bound.items()
                          if hashlib.sha256(Path(path).read_bytes()).hexdigest() != expected]
report['artifactHashes'] = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                            for p in out.rglob('*') if p.is_file()}
report['status'] = 'PASS' if not report['failures'] and not report['changedInputs'] else 'FAIL'
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
