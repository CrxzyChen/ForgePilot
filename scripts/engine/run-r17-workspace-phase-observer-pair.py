"""Continue the frozen schedule after its first observed cell, without replacement."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

profile_path = ROOT / 'docs/testing/R17-WORKSPACE-PHASE-OBSERVER-PAIR-v1.json'
profile = read(profile_path)
first_gate = Path(sys.argv[1]).resolve()
assert len(sys.argv) == 2
first = read(first_gate)
assert first['status'] == 'PASS' and len(first['cases']) == 1 and not first['failures'] and not first['skips'] and not first['changedInputs']
assert first['cases'][0]['id'] == '2d/repetition-1/off'
for p, h in (first['hashes'] | first['artifactHashes']).items():
    assert sha(p) == h, p
first_raw = Path(next(p for p in first['artifactHashes'] if p.endswith('samples.json'))).parent
out = Path(tempfile.mkdtemp(prefix='matrix-', dir=ROOT / 'artifacts/engine-functional/r17-workspace-phase-observer-pair'))
path = out / 'result.json'
actor = ROOT / 'scripts/engine/measure-r17-workspace-phase-observer-pair.mjs'
bindings = {str(p): sha(p) for p in [Path(__file__).resolve(), actor, profile_path]}
# Same source/binary epoch across cells, excluding first cell's private project and measurements.
bindings.update({str(Path(p).resolve()): h for p, h in first['hashes'].items()
                 if not Path(p).resolve().is_relative_to(first_raw)})
result = {'identity': profile['identity'], 'status': 'RUNNING', 'bindings': bindings,
          'cells': [{'preset': '2d', 'repetition': 1, 'mode': 'off', 'gate': str(first_gate), 'gateSha256': sha(first_gate),
                     'raw': str(first_raw), 'status': 'PASS', 'exitCode': 0,
                     'timingGroups': [g for g in read(first_raw / 'samples.json')['groups'] if g['phase'] == 'measured'],
                     'collection': 'FIRST_FROZEN_CELL_ALREADY_EXECUTED_ONCE'}],
          'qualification': 'NOT_RUN', 'formalAdmission': False}
def save():
    path.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
save()
print(json.dumps({'matrix': str(path)}), flush=True)
schedule = [(r, p, m) for r in profile['repetitions'] for p in profile['presets'] for m in (['on', 'off'] if r == 2 else ['off', 'on'])]
for repetition, preset, mode in schedule[1:]:
    for p, h in bindings.items():
        assert sha(p) == h, p
    name = f'{repetition}-{preset}-{mode}'
    cell = {'preset': preset, 'repetition': repetition, 'mode': mode, 'status': 'RUNNING', 'startUnix': time.time()}
    result['cells'].append(cell)
    save()
    command = ['node', str(actor), preset, str(repetition), mode]
    stdout_path, stderr_path = out / (name + '.stdout.txt'), out / (name + '.stderr.txt')
    with stdout_path.open('w', encoding='utf-8') as stdout, stderr_path.open('w', encoding='utf-8') as stderr:
        process = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr)
        cell['pid'] = process.pid
        cell['command'] = command
        save()
        try:
            code = process.wait(timeout=profile['limits']['childDeadlineSeconds'])
        except subprocess.TimeoutExpired:
            cell['status'] = 'TIMED_OUT_PROCESS_STILL_REQUIRES_OWNED_CLEANUP'
            result['status'] = 'INCOMPLETE'
            save()
            raise
    cell.update(exitCode=code, endUnix=time.time(), stdout=str(stdout_path), stderr=str(stderr_path))
    completions = []
    for line in stdout_path.read_text(encoding='utf-8').splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if 'gate' in row:
            completions.append(row)
    if len(completions) == 1:
        row = completions[0]
        cell.update(gate=row['gate'], gateSha256=sha(row['gate']), raw=row['raw'], status=row['status'], timingGroups=row['timingGroups'])
    else:
        cell['status'] = 'INCOMPLETE_NO_UNIQUE_GATE'
    save()
    print(json.dumps({'completed': name, 'status': cell['status']}), flush=True)
    if code != 0 or cell['status'] != 'PASS':
        break
result['notRun'] = [{'repetition': r, 'preset': p, 'mode': m} for r, p, m in schedule[len(result['cells']):]]
result['changedInputs'] = [p for p, h in bindings.items() if sha(p) != h]
result['status'] = 'PASS_EIGHTEEN_SELECTED_OBSERVER_CELLS' if len(result['cells']) == 18 and all(c['status'] == 'PASS' for c in result['cells']) and not result['changedInputs'] else 'INCOMPLETE_OR_FAILED'
result['timingGroups'] = [g for c in result['cells'] for g in c.get('timingGroups', [])]
result['exceedingGroups'] = [g for g in result['timingGroups'] if g['timingStatus'] != 'WITHIN_TARGET']
save()
print(json.dumps({'matrix': str(path), 'status': result['status'], 'groups': len(result['timingGroups']), 'exceeding': len(result['exceedingGroups'])}), flush=True)
