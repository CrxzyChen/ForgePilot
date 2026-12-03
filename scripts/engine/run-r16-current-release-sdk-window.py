"""Run the frozen current-source Release SDK window once and retain terminal collector output."""
import hashlib, json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

spec = read(BASE / 'contract.json')
assert spec['status'] == 'FROZEN_BEFORE_FIRST_NATIVE_ACTOR'
assert read(BASE / 'method-preflight.json')['status'] == 'PASS'
for p, h in spec['inputs'].items():
    assert sha(p) == h, p
assert not (BASE / 'execution-start.json').exists(), 'ONE_SHOT_ALREADY_STARTED'
(BASE / 'execution-start.json').write_bytes((json.dumps(dict(status='STARTED', contractSha256=sha(BASE / 'contract.json'),
    preflightSha256=sha(BASE / 'method-preflight.json'), runner=str(Path(__file__).resolve()), runnerSha256=sha(__file__)), indent=2)+'\n').encode('utf8'))
method = read(spec['method'])
before = {str(p.resolve()) for p in (ROOT / 'artifacts/engine-functional/R16/current-release-sdk-window').glob('run-*/result.json')}
with (BASE / 'collector-stdout.txt').open('xb') as stdout, (BASE / 'collector-stderr.txt').open('xb') as stderr:
    process = subprocess.run(['node', method['generatedCollector'], spec['build']], cwd=ROOT, stdout=stdout, stderr=stderr,
                             creationflags=subprocess.CREATE_NO_WINDOW)
after = {str(p.resolve()) for p in (ROOT / 'artifacts/engine-functional/R16/current-release-sdk-window').glob('run-*/result.json')}
fresh = sorted(after - before)
terminal = dict(status='TERMINAL', exitCode=process.returncode, resultPaths=fresh, productChanged=False, qualification='NOT_RUN')
(BASE / 'collection-terminal.json').write_bytes((json.dumps(terminal, indent=2)+'\n').encode('utf8'))
print(json.dumps(terminal), flush=True)
if fresh:
    result = read(fresh[0])
    print(json.dumps(dict(status=result['status'], cases=[dict(id=c['id'], status=c['status'], details=c.get('details', {}).get('values'), error=c.get('error')) for c in result['cases']])))
else:
    print((BASE / 'collector-stderr.txt').read_text(encoding='utf8')[-7000:])
sys.exit(process.returncode)
