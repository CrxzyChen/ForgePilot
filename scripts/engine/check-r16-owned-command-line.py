"""Actual owned-process metadata and failed-root admission checks."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

base = Path('artifacts/engine-functional/r16-owned-command-line'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)); marker = 'r16-owned-command-line-'+out.name
child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(20)', marker], creationflags=subprocess.CREATE_NO_WINDOW)
cases = []
def observe(name, *extra):
    result = subprocess.run([sys.executable, '-X', 'utf8', 'scripts/engine/owned-process-command-lines.py', str(child.pid), *extra], capture_output=True, text=True, encoding='utf8')
    (out/(name+'.json')).write_text(json.dumps({'exit': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}, indent=2), encoding='utf8')
    return result.returncode, json.loads(result.stdout)
try:
    code, first = observe('first')
    assert code == 0 and first['status'] == 'MEASURED'
    row = next(p for p in first['processes'] if p['pid'] == child.pid)
    assert row['diagnosticCommandLine']['status'] == 'MEASURED' and marker in row['diagnosticCommandLine']['value']
    cases.append({'id': 'actual-owned-child-command-line', 'status': 'PASS'})
    code, same = observe('same-birth', first['rootBirth'])
    assert code == 0 and same['rootBirth'] == first['rootBirth']
    row = next(p for p in same['processes'] if p['pid'] == child.pid)
    assert row['diagnosticCommandLine']['status'] == 'MEASURED' and marker in row['diagnosticCommandLine']['value']
    cases.append({'id': 'same-PID-birth-command-line', 'status': 'PASS'})
    code, bad = observe('wrong-birth', '1')
    assert code != 0 and bad['status'] == 'NOT_RUN'
    assert all(p.get('diagnosticCommandLine', {}).get('status') != 'MEASURED' for p in bad['processes'])
    assert all('value' not in p.get('diagnosticCommandLine', {}) for p in bad['processes'])
    cases.append({'id': 'wrong-root-birth-rejects-all-command-lines', 'status': 'PASS'})
except Exception as error:
    cases.append({'id': 'actual-owned-metadata-check', 'status': 'FAIL', 'error': repr(error)})
finally:
    child.terminate(); child.wait(timeout=5)
inputs = [Path(__file__), Path('scripts/engine/owned-process-command-lines.py'), Path('scripts/engine/owned-process-tree.py')]
result = {'identity': 'r16-owned-command-line/1', 'status': 'PASS' if len(cases) == 3 and all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'scope': 'Actual owned Python child metadata only; not Chromium classification or RSS qualification.', 'cases': cases,
          'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs},
          'artifactHashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in out.glob('*.json')}}
(out/'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'path': str(out/'result.json'), 'status': result['status'], 'cases': cases}))
sys.exit(0 if result['status'] == 'PASS' else 1)
