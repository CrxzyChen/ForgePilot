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

profile_path = ROOT / 'docs/testing/R17-COLD-BUILD-TAIL-v1.json'
profile = read(profile_path)
first_gate = Path(sys.argv[1]).resolve()
assert len(sys.argv) == 2
first = read(first_gate)
assert first['status'] == 'PASS' and len(first['cases']) == 1 and not first['failures'] and not first['skips'] and not first['changedInputs']
assert first['cases'][0]['id'] == '1/source-mcp/2d/development/off'
for p, h in (first['hashes'] | first['artifactHashes']).items():
    assert sha(p) == h, p
first_raw = Path(next(p for p in first['artifactHashes'] if p.endswith('samples.json'))).parent
out = Path(tempfile.mkdtemp(prefix='matrix-', dir=ROOT / 'artifacts/engine-functional/r17-cold-build-tail'))
path = out / 'result.json'
actor = ROOT / 'scripts/engine/measure-r17-cold-build-tail.mjs'
bindings = {str(p): sha(p) for p in [Path(__file__).resolve(), actor, profile_path]}
# Same source/binary epoch across cells, excluding first cell's private project and measurements.
bindings.update({str(Path(p).resolve()): h for p, h in first['hashes'].items()
                 if not Path(p).resolve().is_relative_to(first_raw)})
result = {'identity': profile['identity'], 'status': 'RUNNING', 'bindings': bindings,
          'cells': [{'entry': 'source-mcp', 'preset': '2d', 'buildProfile': 'development', 'repetition': 1, 'mode': 'off', 'gate': str(first_gate), 'gateSha256': sha(first_gate),
                     'raw': str(first_raw), 'status': 'PASS', 'exitCode': 0,
                     'timingGroups': [g for g in read(first_raw / 'samples.json')['groups'] if g['phase'] == 'measured'],
                     'deadlineExceeded': first['cases'][0]['details']['deadlineExceeded'],
                     'collection': 'FIRST_FROZEN_CELL_ALREADY_EXECUTED_ONCE'}],
          'qualification': 'NOT_RUN', 'formalAdmission': False}
def save():
    path.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
save()
print(json.dumps({'matrix': str(path)}), flush=True)
schedule = [(r, e, p, b, m) for r in profile['repetitions'] for e in profile['entries'] for p in profile['presets'] for b in profile['profiles'] for m in (['on', 'off'] if r == 2 else ['off', 'on'])]
for repetition, entry, preset, build_profile, mode in schedule[1:]:
    drift = [p for p, h in bindings.items() if not Path(p).is_file() or sha(p) != h]
    if drift:
        result['changedInputs'] = drift
        result['stopReason'] = 'INPUT_DRIFT_BEFORE_NEXT_CELL'
        save()
        break
    name = f'{repetition}-{entry}-{preset}-{build_profile}-{mode}'
    cell = {'entry': entry, 'preset': preset, 'buildProfile': build_profile, 'repetition': repetition, 'mode': mode, 'status': 'RUNNING', 'startUnix': time.time()}
    result['cells'].append(cell)
    save()
    command = ['node', str(actor), entry, preset, build_profile, mode, str(repetition)]
    stdout_path, stderr_path = out / (name + '.stdout.txt'), out / (name + '.stderr.txt')
    with stdout_path.open('w', encoding='utf-8') as stdout, stderr_path.open('w', encoding='utf-8') as stderr:
        process = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr)
        cell['pid'] = process.pid
        cell['command'] = command
        save()
        try:
            code = process.wait(timeout=profile['cellDeadlineSeconds'])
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
        cell['deadlineExceeded'] = read(row['gate'])['cases'][0].get('details', {}).get('deadlineExceeded')
        cell.update(gate=row['gate'], gateSha256=sha(row['gate']), raw=row['raw'], status=row['status'], timingGroups=[g for g in row['groups'] if g['phase'] == 'measured'])
    else:
        cell['status'] = 'INCOMPLETE_NO_UNIQUE_GATE'
    save()
    cell['stdoutSha256'] = sha(stdout_path)
    cell['stderrSha256'] = sha(stderr_path)
    save()
    print(json.dumps({'completed': name, 'status': cell['status']}), flush=True)
    if code != 0 or cell['status'] != 'PASS':
        break
result['notRun'] = [{'repetition': r, 'entry': e, 'preset': p, 'buildProfile': b, 'mode': m} for r, e, p, b, m in schedule[len(result['cells']):]]
result['changedInputs'] = [p for p, h in bindings.items() if not Path(p).is_file() or sha(p) != h]
result['status'] = 'PASS_72_SELECTED_COLD_BUILD_CELLS' if len(result['cells']) == 72 and all(c['status'] == 'PASS' for c in result['cells']) and not result['changedInputs'] else 'INCOMPLETE_OR_FAILED'
result['timingGroups'] = [{**{k:c[k] for k in ['entry','preset','buildProfile','mode','repetition']},**g} for c in result['cells'] for g in c.get('timingGroups', [])]
result['exceedingGroups'] = [g for g in result['timingGroups'] if g['p95'] is None or g['p95'] > profile['coldBuildDeadlineMs'] or g['exceedances']]
result['deadlineExceededAllSamples'] = sum(c.get('deadlineExceeded') or 0 for c in result['cells'])
if result['status'] == 'PASS_72_SELECTED_COLD_BUILD_CELLS' and (result['exceedingGroups'] or result['deadlineExceededAllSamples']):
    result['status'] = 'FUNCTIONAL_COMPLETE_COLD_DEADLINE_EXCEEDED'
save()
print(json.dumps({'matrix': str(path), 'status': result['status'], 'groups': len(result['timingGroups']), 'exceeding': len(result['exceedingGroups'])}), flush=True)
