"""Targeted Rust cases; preserve actual failures and the existing ignored case."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
out = Path(tempfile.mkdtemp(prefix='immutable-mesh-checks-', dir=root/'artifacts/engine-product/N08'))
paths = [root/p for p in subprocess.check_output(['rg', '--files', 'crates', 'third-party'], cwd=root, text=True, encoding='utf-8').splitlines() if Path(p).suffix in {'.rs', '.wgsl', '.toml', '.lock'}]
paths += [root/'Cargo.toml', root/'Cargo.lock', Path(__file__).resolve(), root/'docs/development/contracts/N08-IMMUTABLE-MESH-REUSE.json']
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes = {str(p): sha(p) for p in paths}
report = dict(status='RUNNING', cases=[], sourceHashes=hashes)
try:
    for name in (sys.argv[1:] or ['immutable_mesh_versions', 'player_delivery', 'native_persistence_window::tests', 'snapshot', 'native_controller_attachments', 'native_player_dispatch::tests']):
        command = ['cargo', 'test', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player', name, '--', '--nocapture', '--test-threads=1']
        result = subprocess.run(command, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW, timeout=600)
        (out/(name.replace('::', '-')+'.log')).write_bytes(result.stdout)
        text = result.stdout.decode('utf-8', errors='replace')
        summaries = re.findall(r'test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;', text)
        assert len(summaries) == 1, (name, text[-3000:])
        status, passed, failed, ignored = summaries[0]
        row = dict(filter=name, status=status, passed=int(passed), failed=int(failed), ignored=int(ignored), exitCode=result.returncode)
        report['cases'].append(row)
        assert result.returncode == 0 and status == 'ok' and int(passed) > 0 and int(failed) == 0, row
    for path, expected in hashes.items():
        assert sha(path) == expected, path
    report['status'] = 'PASS_TARGETED_NOT_PERFORMANCE'
except Exception as error:
    report['status'] = 'FAIL'
    report['error'] = str(error)
finally:
    (out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(dict(out=str(out), status=report['status'], cases=report['cases'], error=report.get('error'))))
if report['status'] == 'FAIL':
    raise SystemExit(1)
