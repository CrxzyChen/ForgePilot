"""Retain the exact verifier and every boundary-verification attempt."""
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
matrix = Path(sys.argv[1]).resolve()
verifier = ROOT / 'scripts/engine/verify-r17-authoring-delivery-boundary.py'
out = Path(tempfile.mkdtemp(prefix='delivery-verification-attempt-', dir=matrix.parent.parent))


def ref(p):
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


for source in [verifier, Path(__file__).resolve()]:
    (out / source.name).write_bytes(source.read_bytes())
command = [sys.executable, str(verifier), str(matrix)]
before = {'command': command, 'matrix': ref(matrix), 'verifier': ref(verifier), 'python': ref(Path(sys.executable))}
(out / 'before.json').write_text(json.dumps(before, indent=2) + '\n', encoding='utf8')
print(json.dumps({'attempt': str(out)}), flush=True)
result = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
for name, text in [('stdout', result.stdout), ('stderr', result.stderr)]:
    (out / (name + '.txt')).write_text(text, encoding='utf8')
unchanged = ref(verifier) == before['verifier'] and ref(matrix) == before['matrix']
(out / 'result.json').write_text(json.dumps({'exitCode': result.returncode, 'inputsUnchanged': unchanged}, indent=2) + '\n', encoding='utf8')
print(result.stdout + result.stderr)
sys.exit(result.returncode if unchanged else 1)
