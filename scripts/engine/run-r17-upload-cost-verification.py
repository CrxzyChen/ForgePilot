"""Preserve every independent verification attempt and its exact verifier source."""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
kind, argument = sys.argv[1:3]
assert kind in ['host', 'gui']
matrix_path = Path(argument).resolve()
matrix = json.loads(matrix_path.read_text(encoding='utf8'))
assert matrix['status'] == 'PASS', 'Wait for a successful terminal matrix before verification'
assert len(matrix['cells']) == (45 if kind == 'host' else 15)
verifier = ROOT / f'scripts/engine/verify-r17-upload-{kind}-cost.mjs'
node = Path(shutil.which('node')).resolve()
out = Path(tempfile.mkdtemp(prefix='verification-attempt-', dir=matrix_path.parent.parent))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


sources = [verifier, ROOT / 'scripts/engine/evidence.ts', ROOT / 'scripts/r10/architecture-inventory.ts', Path(__file__).resolve()]
source_hashes = {str(path): sha(path) for path in sources}
for index, path in enumerate(sources):
    (out / f'{index}-{path.name}').write_bytes(path.read_bytes())
command = [str(node), str(verifier), str(matrix_path)]
before = {'command': command, 'matrix': {'path': str(matrix_path), 'sha256': sha(matrix_path)}, 'node': {'path': str(node), 'sha256': sha(node)}, 'sources': source_hashes}
(out / 'before.json').write_text(json.dumps(before, indent=2) + '\n', encoding='utf8')
started = time.monotonic()
completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
(out / 'stdout.txt').write_text(completed.stdout, encoding='utf8')
(out / 'stderr.txt').write_text(completed.stderr, encoding='utf8')
result = {'identity': 'r17-upload-cost-verification-attempt/1', 'kind': kind, 'exitCode': completed.returncode, 'elapsedMs': (time.monotonic() - started) * 1000, 'status': 'FAIL', 'before': before, 'changedSources': [str(path) for path in sources if sha(path) != source_hashes[str(path)]], 'qualification': 'NOT_RUN', 'formalAdmission': False}
if completed.returncode == 0 and not result['changedSources']:
    try:
        summary = json.loads(completed.stdout.strip())
        verification = Path(summary['verification'])
        report = json.loads(verification.read_text(encoding='utf8'))
        assert report['status'] == ('SCOPED_COLLECTION_VERIFIED' if kind == 'host' else 'SCOPED_GUI_COLLECTION_VERIFIED')
        assert report['matrix'] == before['matrix']
        assert report['formalAdmission'] is False and report['qualification'] == 'NOT_RUN'
        result['verification'] = {'path': str(verification), 'sha256': sha(verification)}
        result['status'] = 'SCOPED_COLLECTION_VERIFIED'
    except Exception as error:
        result['reportError'] = repr(error)
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'attempt': str(out / 'result.json'), 'status': result['status'], 'verification': result.get('verification')}))
sys.exit(0 if result['status'] == 'SCOPED_COLLECTION_VERIFIED' else 1)
