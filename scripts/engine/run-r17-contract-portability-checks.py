"""Capture current repair regressions, including failures, without admission."""
import hashlib
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-contract-portability-repair'
OUT = Path(tempfile.mkdtemp(prefix='checks-', dir=BASE))
NODE = Path(shutil.which('node')).resolve()
scripts = [
    'scripts/check-r10-architecture-contracts.ts',
    'scripts/check-r10-architecture-guard.ts',
    'scripts/engine/check-r17-portable-utf8.mjs',
    'scripts/engine/check-r17-contract-portability-links.mjs',
    'scripts/engine/check-r17-compile-diagnostic-contract.ts',
    'scripts/engine/check-r17-player-control-host.mjs',
    'scripts/engine/check-r17-player-renderer-host.mjs',
    'scripts/engine/check-r17-player-gpu-host.mjs',
    'scripts/engine/check-r17-player-upload-host.mjs',
    'scripts/engine/check-r17-player-static-upload-host.mjs',
    'scripts/engine/check-r17-player-mesh-upload-host.mjs',
    'scripts/engine/check-r17-player-controller-upload-host.mjs',
    'scripts/engine/check-r17-player-frame-host.mjs',
    'scripts/engine/check-r17-animation-source-host.mjs',
    'scripts/engine/check-r16-ui-host-v2.ts',
]
commands = [[str(NODE), 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false']]
commands += [[str(NODE), path] for path in scripts]
paths = sorted((ROOT / 'studio/contracts').rglob('*.ts'))
paths += [ROOT / path for path in scripts + [
    'scripts/r10/contract-evolution.ts', 'scripts/r10/architecture-contracts.ts',
    'scripts/r10/architecture-inventory.ts', 'scripts/r10/evidence.ts',
    'scripts/engine/evidence.ts', 'docs/design/ENGINE-CONTRACT-EVOLUTION.json',
    'docs/design/R17-CONTRACT-PORTABILITY-REPAIR-v1.json', 'schemas/game-sdk-description.schema.json',
    'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    'tsconfig.json', '.oxlintrc.json',
]] + [Path(__file__).resolve()]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


hashes = {str(path): sha(path) for path in paths}
for path in paths:
    target = OUT / 'source-snapshots' / path.relative_to(ROOT)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(path.read_bytes())
write(OUT / 'before.json', {'commands': commands, 'node': {'path': str(NODE), 'sha256': sha(NODE)}, 'hashes': hashes})
result = {'identity': 'r17-contract-portability-checks/1', 'status': 'RUNNING', 'checks': [], 'hashes': hashes, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(OUT / 'result.json', result)
print(json.dumps({'started': str(OUT), 'checks': len(commands)}), flush=True)
for index, command in enumerate(commands):
    started = time.monotonic()
    completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace')
    (OUT / f'{index:02d}.stdout.txt').write_text(completed.stdout, encoding='utf8')
    (OUT / f'{index:02d}.stderr.txt').write_text(completed.stderr, encoding='utf8')
    row = {'index': index, 'command': command, 'exitCode': completed.returncode, 'elapsedMs': (time.monotonic() - started) * 1000}
    result['checks'].append(row)
    write(OUT / 'result.json', result)
    print(json.dumps({**row, 'stdout': completed.stdout[-1600:]}), flush=True)
result['changedInputs'] = [str(path) for path in paths if sha(path) != hashes[str(path)]]
result['status'] = 'COMMANDS_PASSED_COVERAGE_REVIEW_REQUIRED' if all(row['exitCode'] == 0 for row in result['checks']) and not result['changedInputs'] else 'FAILURES_PRESERVED_REVIEW_REQUIRED'
write(OUT / 'result.json', result)
print(json.dumps({'result': str(OUT / 'result.json'), 'status': result['status']}), flush=True)
