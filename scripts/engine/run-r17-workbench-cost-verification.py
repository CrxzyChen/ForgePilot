"""Freeze the full Workbench verifier and preserve each terminal-matrix attempt."""
import hashlib
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
matrix_path = Path(sys.argv[1]).resolve()
matrix = json.loads(matrix_path.read_text(encoding='utf8'))
assert matrix['status'] == 'COLLECTED_FULL_MATRIX_REQUIRES_REVIEW', 'Wait for terminal complete collection'
assert matrix['mode'] == 'FULL_PER_SLOT' and len(matrix['cells']) == 9
verifier = ROOT / 'scripts/engine/verify-r17-workbench-authoring-cost.py'
out = Path(tempfile.mkdtemp(prefix='cost-verification-attempt-', dir=matrix_path.parent.parent))


def ref(p):
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


sources = [verifier, ROOT / 'scripts/engine/r17_authoring_source_oracle.py', Path(__file__).resolve()]
for source in sources:
    (out / source.name).write_bytes(source.read_bytes())
command = [sys.executable, str(verifier), str(matrix_path)]
before = {'command': command, 'matrix': ref(matrix_path), 'sources': [ref(p) for p in sources], 'python': ref(Path(sys.executable)), 'pythonVersion': sys.version}
(out / 'before.json').write_text(json.dumps(before, indent=2) + '\n', encoding='utf8')
print(json.dumps({'attempt': str(out)}), flush=True)
started = time.monotonic()
completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
for name, text in [('stdout', completed.stdout), ('stderr', completed.stderr)]:
    (out / (name + '.txt')).write_text(text, encoding='utf8')
unchanged = ref(matrix_path) == before['matrix'] and [ref(p) for p in sources] == before['sources']
result = {'exitCode': completed.returncode, 'elapsedMs': (time.monotonic() - started) * 1000, 'inputsUnchanged': unchanged, 'status': 'FAIL', 'qualification': 'NOT_RUN', 'formalAdmission': False}
if completed.returncode == 0 and unchanged:
    try:
        summary = json.loads(completed.stdout.strip())
        verification = Path(summary['verification']['path'])
        assert ref(verification) == summary['verification']
        report = json.loads(verification.read_text(encoding='utf8'))
        assert report['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED'
        assert report['matrix'] == before['matrix']
        assert report['sourceOracle'] == before['sources'][1]
        assert report['sourceOracleTransitions'] == 7776
        assert report['coverage']['cells'] == 9 and report['coverage']['forward'] == report['coverage']['verifiedUndos'] == 7776
        assert report['coverage']['actions'] == 54432 and report['coverage']['measuredGroups'] == 504
        assert report['coverage']['requiredSkips'] == 0
        assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
        result.update(status=report['status'], verification=ref(verification))
    except Exception as error:
        result['reportError'] = repr(error)
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'attempt': str(out / 'result.json'), **result}))
if completed.returncode:
    print(completed.stderr)
sys.exit(0 if result['status'] == 'SCOPED_FULL_COLLECTION_VERIFIED' else 1)
