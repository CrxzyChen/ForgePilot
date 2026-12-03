"""Freeze and preserve each complete GUI build observer verification attempt."""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from r17_gui_build_package_oracle import file_sha, read

ROOT = Path(__file__).resolve().parents[2]


def ref(p):
    p = Path(p).resolve()
    return {'path': str(p), 'sha256': file_sha(p)}


def write(p, value):
    p.write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


matrix_path = Path(sys.argv[1]).resolve()
matrix = read(matrix_path)
assert matrix['identity'] == 'r17-gui-cold-build-observer/2'
assert matrix['status'] == 'COLLECTED_SIX_GUI_COLD_BUILD_SESSIONS_REQUIRES_REVIEW'
assert matrix['mode'] == 'SIX_FRESH_GUI_BUILD_PILOT' and len(matrix['cells']) == 6
assert not matrix['changedInputs'] and matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
sources = [ROOT / 'scripts/engine' / name for name in ['verify-r17-gui-cold-build-observer-v2.py', 'r17_gui_build_package_oracle.py', 'run-r17-gui-build-verification-v2.py']]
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
expected = 'SCOPED_SIX_GUI_COLD_BUILD_OBSERVER_VERIFIED'
if completed.returncode == 0 and unchanged:
    try:
        summary = json.loads(completed.stdout.strip())
        verification = summary['verification']
        assert ref(verification['path']) == verification
        report = read(verification['path'])
        assert report['status'] == expected and report['matrix'] == before['matrix']
        assert report['verifier'] == before['sources'][0] and report['packageOracle'] == before['sources'][1]
        assert report['coverage'] == summary['coverage'] == {'cells': 6, 'actualBuildReplies': 6, 'expandedArchives': 6, 'normalExits': 6, 'requiredSkips': 0}
        assert len(report['cells']) == 6 and len(report['deadlineFindings']) == summary['deadlineFindings']
        assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
        result.update(status=expected, verification=verification, deadlineFindings=summary['deadlineFindings'])
    except Exception as error:
        result['reportError'] = repr(error)
write(out / 'result.json', result)
print(json.dumps({'attempt': ref(out / 'result.json'), **result}))
if completed.returncode:
    print(completed.stderr)
sys.exit(0 if result['status'] == expected else 1)
