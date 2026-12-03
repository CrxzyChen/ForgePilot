"""Preserve each independent common/full capture verification attempt."""
import hashlib
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


def write(p, value):
    p.write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


matrix_path = Path(sys.argv[1]).resolve()
matrix = read(matrix_path)
assert matrix['mode'] in ['PILOT', 'FULL_PER_SLOT_PAIR']
pilot = matrix['mode'] == 'PILOT'
assert matrix['status'] == ('COLLECTED_CAPTURE_PAIR_PILOT_REQUIRES_REVIEW' if pilot else 'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW')
cells, forward = (6, 144) if pilot else (18, 15552)
assert len(matrix['cells']) == cells and not matrix['changedInputs']
assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
sources = [ROOT / 'scripts/engine' / name for name in [
    'verify-r17-workbench-capture-cost-pair-v2.py',
    'r17_authoring_source_oracle.py',
    'r17_authoring_pair_source_oracle.py',
    'run-r17-workbench-capture-pair-verification-v2.py',
]]
out = Path(tempfile.mkdtemp(prefix='verification-attempt-', dir=matrix_path.parent.parent))
for source in sources:
    (out / source.name).write_bytes(source.read_bytes())
command = [sys.executable, '-X', 'utf8', str(sources[0]), str(matrix_path)]
before = {'command': command, 'matrix': ref(matrix_path), 'sources': [ref(p) for p in sources], 'python': ref(sys.executable), 'pythonVersion': sys.version}
write(out / 'before.json', before)
print(json.dumps({'attempt': str(out)}), flush=True)
started = time.monotonic()
completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
for name, text in [('stdout', completed.stdout), ('stderr', completed.stderr)]:
    (out / (name + '.txt')).write_text(text, encoding='utf8')
unchanged = ref(matrix_path) == before['matrix'] and [ref(p) for p in sources] == before['sources'] and ref(sys.executable) == before['python']
result = {'status': 'FAIL', 'exitCode': completed.returncode, 'elapsedMs': (time.monotonic() - started) * 1000, 'inputsUnchanged': unchanged, 'qualification': 'NOT_RUN', 'formalAdmission': False}
expected_status = 'SCOPED_CAPTURE_PAIR_PILOT_VERIFIED' if pilot else 'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED'
if completed.returncode == 0 and unchanged:
    try:
        summary = json.loads(completed.stdout.strip())
        verification = summary['verification']
        assert ref(verification['path']) == verification
        report = read(verification['path'])
        assert report['status'] == expected_status and report['matrix'] == before['matrix']
        assert report['verifier'] == before['sources'][0] and report['sourceOracles'] == before['sources'][1:3]
        coverage = report['coverage']
        assert coverage == summary['coverage']
        assert coverage['cells'] == cells and coverage['forward'] == coverage['verifiedUndos'] == forward
        assert coverage['actions'] == forward * 7 and coverage['requiredSkips'] == 0
        assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == cells // 2
        assert coverage['measuredGroups'] == (0 if pilot else 1008)
        assert coverage['pilotGroups'] == (336 if pilot else 0)
        assert len(report['sourcePairs']) == cells // 2
        assert len(report['distributions']) == (336 if pilot else 2016)
        assert len(report['pairedDescriptiveMetrics']) == (528 if pilot else 3168)
        assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
        result.update(status=expected_status, verification=verification)
    except Exception as error:
        result['reportError'] = repr(error)
write(out / 'result.json', result)
print(json.dumps({'attempt': ref(out / 'result.json'), **result}))
if completed.returncode:
    print(completed.stderr)
sys.exit(0 if result['status'] == expected_status else 1)
