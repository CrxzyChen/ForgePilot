"""Run held input across two actual monitor DPIs on three sequential parents."""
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
helper = 'scripts/engine/measure-r16-player-held-dpi.py'
for path in [str(source), __file__, helper, 'scripts/engine/measure-r16-player-warm-dpi-rotation.py', 'scripts/engine/measure-r16-player-input-latency.py',
             'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
             'docs/testing/R16-PLAYER-HELD-DPI.json']:
    bound[path] = sha(path)
base = Path('artifacts/engine-functional/r16-player-held-dpi')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-player-held-dpi/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'hashes': bound, 'cases': [], 'failures': [], 'skips': [], 'changedInputs': []}
for repetition in range(3):
    folder = out / str(repetition)
    folder.mkdir()
    case = {'id': 'same-parent-held-dpi-repetition-' + str(repetition), 'status': 'FAIL', 'destination': str(folder)}
    report['cases'].append(case)
    try:
        command = [sys.executable, '-X', 'utf8', helper, binary, package, str(folder)]
        run = subprocess.run(command, capture_output=True, text=True, encoding='utf8', timeout=120)
        (folder / 'process.json').write_text(json.dumps({'command': command, 'exit': run.returncode,
            'stdout': run.stdout, 'stderr': run.stderr}, indent=2), encoding='utf8')
        assert run.returncode == 0, run.stdout + run.stderr
        r = json.loads((folder / 'result.json').read_text(encoding='utf8'))
        assert r['status'] == 'PASS' and len(r['cases']) == 8
        assert all(v['status'] == 'PASS' for v in r['cases'])
        assert len({(v['move']['pid'], v['move']['birth'], v['move']['hwnd']) for v in r['cases']}) == 1
        case.update(status='PASS', pid=r['pid'], birth=r['birthFileTime100ns'], transitions=8, pairedInputs=8)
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
