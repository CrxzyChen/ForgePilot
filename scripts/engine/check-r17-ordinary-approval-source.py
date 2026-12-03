"""Record current targeted source checks after ordinary approval integration."""
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-isolation'
out = Path(tempfile.mkdtemp(prefix='source-checks-', dir=base))
node = shutil.which('node')
assert node
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
commands = [
    ['typecheck', [node, 'node_modules/typescript/bin/tsc', '--noEmit', '--pretty', 'false']],
    ['revision', [node, '--experimental-strip-types', 'scripts/engine/check-r17-workbench-review-revision.mjs', 'artifacts/engine-functional/r17-workbench-resource-review/run-C7tbx8/config.json']],
    ['lifetime', [node, '--experimental-strip-types', 'scripts/engine/check-r17-async-authoring-lifetime.mjs']],
    ['source-recovery', [node, '--experimental-strip-types', 'scripts/engine/check-r17-source-recovery.ts', 'artifacts/engine-functional/r17-authoring-fixture-v4/prepared-A3ze5i/fixture.json']],
    ['dependency-guard', [node, '--experimental-strip-types', 'scripts/check-r10-architecture-guard.ts']],
]
inputs = [Path(__file__), Path(node), ROOT / 'package-lock.json', ROOT / 'tsconfig.json',
          ROOT / 'studio/workspace/studio-command-registry.ts',
          *[ROOT / ('studio/workspace/changesets/' + name) for name in ['index.ts', 'preview-protocol.ts', 'preview-executor.ts', 'preview-worker.ts']]]
bindings = {str(p): sha(p) for p in inputs}
record = dict(status='RUNNING', commands=[], bindings=bindings, qualification='NOT_RUN', formalAdmission=False)
print(json.dumps(dict(out=str(out), status='RUNNING')), flush=True)
for name, command in commands:
    with (out / (name + '.stdout.txt')).open('wb') as stdout, (out / (name + '.stderr.txt')).open('wb') as stderr:
        result = subprocess.run(command, cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    record['commands'].append(dict(name=name, command=command, exitCode=result.returncode,
        stdout=str(out / (name + '.stdout.txt')), stderr=str(out / (name + '.stderr.txt'))))
    (out / 'record.json').write_text(json.dumps(record, indent=2), encoding='utf8')
    print(json.dumps(dict(name=name, exitCode=result.returncode)), flush=True)
    if result.returncode:
        break
assert all(sha(p) == h for p, h in bindings.items())
record['status'] = 'PASS_TARGETED_SOURCE_CHECKS' if len(record['commands']) == len(commands) and all(c['exitCode'] == 0 for c in record['commands']) else 'FAIL'
record['outputHashes'] = {str(p): sha(p) for p in out.glob('*.txt')}
(out / 'record.json').write_text(json.dumps(record, indent=2), encoding='utf8')
print(json.dumps(dict(path=str(out / 'record.json'), status=record['status'])), flush=True)
raise SystemExit(0 if record['status'] == 'PASS_TARGETED_SOURCE_CHECKS' else 1)
