"""Run the actual two-monitor warm DPI journey sequentially on three parents."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

source = Path('artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json')
gate = json.loads(source.read_text(encoding='utf8'))
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
bound = {**gate['hashes'], **gate['artifactHashes']}
sha = lambda path: hashlib.sha256(Path(path).read_bytes()).hexdigest()
for path, expected in bound.items():
    assert sha(path) == expected, path
package = next(path for path in gate['hashes'] if path.endswith('input-latency.player.json'))
binary = str(Path('target/release/ai-game-player.exe').resolve())
assert any(Path(path).resolve() == Path(binary) for path in bound)
helper = 'scripts/engine/measure-r16-player-warm-dpi-rotation.py'
for path in [str(source), __file__, helper, 'scripts/engine/measure-r16-player-input-latency.py',
             'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
             'docs/testing/R16-PLAYER-WARM-DPI-ROTATION.json']:
    bound[path] = sha(path)
base = Path('artifacts/engine-functional/r16-player-warm-dpi-rotation')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-player-warm-dpi-rotation/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'hashes': bound, 'cases': [], 'failures': [], 'skips': [], 'changedInputs': []}
for repetition in range(3):
    folder = out / str(repetition)
    folder.mkdir()
    case = {'id': 'same-parent-warm-dpi-repetition-' + str(repetition), 'status': 'FAIL', 'destination': str(folder)}
    report['cases'].append(case)
    try:
        command = [sys.executable, '-X', 'utf8', helper, binary, package, str(folder)]
        run = subprocess.run(command, capture_output=True, text=True, encoding='utf8', timeout=120)
        (folder / 'process.json').write_text(json.dumps({'command': command, 'exit': run.returncode,
            'stdout': run.stdout, 'stderr': run.stderr}, indent=2), encoding='utf8')
        assert run.returncode == 0, run.stdout + run.stderr
        r = json.loads((folder / 'result.json').read_text(encoding='utf8'))
        assert r['status'] == 'PASS' and len(r['actions']) == 20 and len(r['rotations']) == 4
        assert all(v['status'] == 'PASS' and len(v['moves']) == 3 for v in r['rotations'])
        assert len({(v['pid'], v['birth'], v['hwnd']) for row in r['rotations'] for v in row['moves']}) == 1
        assert [a['dpi'] for a in r['actions']] == [2]*5 + [1]*5 + [2]*5 + [1]*5
        case.update(status='PASS', pid=r['pid'], birth=r['birthFileTime100ns'], transitions=12,
                    p95UpperBoundMs=r['p95UpperBoundMs'])
    except Exception:
        case['error'] = traceback.format_exc()
        report['failures'].append(case['id'])
    print(json.dumps(case), flush=True)
    (out / 'progress.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if case['status'] != 'PASS':
        report['skips'] = ['remaining repetitions not attempted after first failure']
        break
report['changedInputs'] = [path for path, expected in bound.items() if sha(path) != expected]
report['artifactHashes'] = {str(p): sha(p) for p in out.rglob('*') if p.is_file()}
report['status'] = 'PASS' if len(report['cases']) == 3 and not report['failures'] and not report['changedInputs'] and not report['skips'] else 'FAIL'
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
