"""Compare the existing frame profiling option through unchanged ordinary window journeys."""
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
bound = {}
historical_drift = []
build_source = Path('artifacts/engine-functional/R16/release-player-build/run-5TJet0/result.json')
build_receipt = json.loads(build_source.read_text(encoding='utf8'))
assert build_receipt['status'] == 'PASS' and not build_receipt['changedInputs']
node_only = Path('studio/runtime-host/adapters/native-runtime-client.ts').resolve()
for receipt_path, receipt in [(source, gate), (build_source, build_receipt)]:
    for group in ['hashes', 'artifactHashes']:
        for path, expected in receipt[group].items():
            actual = hashlib.sha256(Path(path).read_bytes()).hexdigest()
            if actual != expected:
                assert Path(path).resolve() == node_only, path
                historical_drift.append(dict(receipt=str(receipt_path), group=group, path=path,
                    recorded=expected, current=actual,
                    reason='Node host transport, outside the native Player/Cargo executable. Fixture bytes and every native binary/source binding still match. Original full receipt is historical, not relabeled current.'))
            bound[path] = actual
package = next(path for path in gate['hashes'] if path.endswith('input-latency.player.json'))
binary = str(Path('target/release/ai-game-player.exe').resolve())
assert any(Path(path).resolve() == Path(binary) for path in bound)
helpers = {1: 'scripts/engine/measure-r16-player-input-latency.py',
           2: 'scripts/engine/measure-r16-player-input-latency-dpi200.py'}
for path in [str(source), str(build_source), __file__, *helpers.values(),
             'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
             'scripts/engine/measure-r16-player-frame-observation.py',
             'docs/testing/R16-PLAYER-FRAME-OBSERVATION-WINDOW.json']:
    bound[path] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
base = Path('artifacts/engine-functional/r16-player-frame-observation-window')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-player-frame-observation-window/2', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'contract': 'docs/testing/R16-PLAYER-FRAME-OBSERVATION-WINDOW.json',
          'hashes': bound, 'historicalDrift': historical_drift,
          'nativeBuild': str(build_source), 'cases': [], 'failures': [], 'skips': [], 'changedInputs': []}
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
                command = [sys.executable, '-X', 'utf8', 'scripts/engine/measure-r16-player-frame-observation.py', helpers[dpi], binary, package, str(folder), 'on' if observed else 'off']
                run = subprocess.run(command, env=env, capture_output=True, text=True, encoding='utf8', timeout=90)
                (folder / 'process.json').write_text(json.dumps({'command': command,
                    'profileFrames': 3600 if observed else None,
                    'uiObservation': env.get('AI_GAME_PLAYER_OBSERVE_UI_WORK'),
                    'exit': run.returncode, 'stdout': run.stdout, 'stderr': run.stderr}, indent=2), encoding='utf8')
                assert run.returncode == 0, run.stdout + run.stderr
                measured = json.loads((folder / 'result.json').read_text(encoding='utf8'))
                assert measured['status'] == 'PASS' and measured['dpi'] == dpi
                ui = measured['close']['close']['nativeUiRetirement']['before']
                assert ui['work'] is None and ui['glyphWork'] is None
                ended = [row for row in measured['trace'] if row['stage'] == 'window-loop-ended']
                assert len(ended) == 1
                profile = ended[0]['details']['completeFrameTimings']
                if observed:
                    assert profile['status'] == 'MEASURED' and profile['version'] == 'player-complete-frame-profile/1'
                    assert 0 < profile['completedPresentations'] < 3600 and profile['rows']
                    assert profile['pendingCallbacks'] == 0
                else:
                    assert profile is None
                launch = json.loads((folder / 'player-launch.json').read_text(encoding='utf8'))
                assert launch['actual'] == launch['original'] + (['--profile-frames', '3600'] if observed else [])
                case.update(status='PASS', pid=measured['pid'], birth=measured['birthFileTime100ns'],
                            actions=len(measured['actions']), p95UpperBoundMs=measured['p95UpperBoundMs'],
                            profiledPresentations=profile['completedPresentations'] if profile else None)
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
