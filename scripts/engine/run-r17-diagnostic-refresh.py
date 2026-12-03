import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT/'docs/testing/R17-ADDRESSED-DIAGNOSTIC-REFRESH-v1.json'
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')

profile = json.loads(PROFILE.read_text(encoding='utf-8'))
base = ROOT/'artifacts/engine-functional/r17-diagnostic-refresh'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
node = Path(shutil.which('node'))
bindings = {str(p):sha(p) for p in [PROFILE, Path(__file__), node, *[ROOT/p for p in profile['commands']]]}
write(out/'preactor.json', dict(actorsStarted=0, bindings=bindings, commands=profile['commands'], qualification='NOT_RUN', formalAdmission=False))
rows = []
for index, actor in enumerate(profile['commands']):
    with (out/f'{index}-stdout.txt').open('wb') as stdout, (out/f'{index}-stderr.txt').open('wb') as stderr:
        process = subprocess.run([str(node), actor], cwd=ROOT, stdout=stdout, stderr=stderr)
    row = dict(actor=actor, exitCode=process.returncode, stdout=str(out/f'{index}-stdout.txt'), stderr=str(out/f'{index}-stderr.txt'))
    rows.append(row)
    write(out/'processes.json', rows)
    print(json.dumps(row), flush=True)
    if process.returncode:
        break
assert all(sha(Path(p))==h for p,h in bindings.items()), 'Execution source binding changed'
write(out/'result.json', dict(status='PASS' if len(rows)==3 and all(r['exitCode']==0 for r in rows) else 'FAIL', rows=rows, bindings=bindings, qualification='NOT_RUN', formalAdmission=False))
print(json.dumps(dict(result=str(out/'result.json'))), flush=True)
assert len(rows)==3 and all(r['exitCode']==0 for r in rows)
