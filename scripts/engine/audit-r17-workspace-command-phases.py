"""Audit bounded phase records and preserve the original missing-module baseline."""
import copy
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    return hashlib.sha256((ROOT / p).read_bytes()).hexdigest()
def write(p, v):
    (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())

baseline = Path('artifacts/engine-functional/R17/workspace-command-phases/run-eVjFqm/result.json')
final = Path('artifacts/engine-functional/R17/workspace-command-phases/run-WJuiPv/result.json')
b, f = read(baseline), read(final)
assert b['status'] == 'FAIL' and len(b['cases']) == 6 and not b['skips']
assert all(c['status'] == 'FAIL' and 'ERR_MODULE_NOT_FOUND' in c['error'] for c in b['cases'])
assert f['status'] == 'PASS' and len(f['cases']) == 7 and not f['failures'] and not f['skips'] and not f['changedInputs']
assert [c['id'] for c in b['cases']] == [c['id'] for c in f['cases'][1:]]
checker = 'scripts/engine/check-r17-workspace-command-phases.mjs'
old_key = next(k for k in b['sourceSnapshots'] if k.endswith('check-r17-workspace-command-phases.mjs'))
old = (ROOT / baseline.parent / b['sourceSnapshots'][old_key]).read_text(encoding='utf-8')
new = (ROOT / checker).read_text(encoding='utf-8')
new_original = '\n'.join(line for line in new.split('\n') if "{id:'late-async-context-retired-and-unsupported-selection-rejected'" not in line)
assert old == new_original, 'Original six cases or baseline setup changed'
bindings = {str(baseline): sha(baseline), str(final): sha(final), checker: sha(checker),
            str(Path(__file__).resolve()): sha(Path(__file__).resolve())}
for key, digest in f['hashes'].items():
    assert sha(key) == digest, key
    assert sha(final.parent / f['sourceSnapshots'][key]) == digest, key
    bindings[key] = digest
for key, digest in f['artifactHashes'].items():
    assert sha(key) == digest
    bindings[key] = digest
raw_path = next(iter(f['artifactHashes']))
raw = read(raw_path)
def validate(s):
    assert s['format'] == 'workspace-command-cost/1'
    assert s['state'] in ['SUCCEEDED', 'FAILED']
    assert s['maxRecords'] == 128 and s['maxReturnedBytes'] == 65536
    assert 1 <= len(s['records']) <= 128 and len(json.dumps(s).encode()) <= 65536
    assert s['complete'] == (s['droppedRecords'] == 0)
    assert s['timing'] == 'inclusive-monotonic-wall-time-not-additive'
    for i, row in enumerate(s['records']):
        assert row['id'] == i and row['status'] in ['SUCCEEDED', 'FAILED']
        assert all(isinstance(row[k], (int, float)) and math.isfinite(row[k]) for k in ['startMs', 'endMs', 'durationMs'])
        assert 0 <= row['startMs'] <= row['endMs']
        assert row['durationMs'] == row['endMs'] - row['startMs']
        if i == 0:
            assert row['parentId'] is None and row['phase'] == 'command' and row['startMs'] == 0 and row['status'] == s['state']
        else:
            assert isinstance(row['parentId'], int) and 0 <= row['parentId'] < i
            parent = s['records'][row['parentId']]
            assert parent['startMs'] <= row['startMs'] <= row['endMs'] <= parent['endMs']
    return True
samples = []
for row in raw:
    for key in ['sample', 'a', 'b']:
        if key in row:
            samples.append(row[key])
    samples.extend(x['sample'] for x in row.get('observed', []))
assert len(samples) == 150
assert all(validate(s) for s in samples)
journeys = [r for r in raw if 'preset' in r]
assert sorted(r['preset'] for r in journeys) == ['2d', '3d', 'mixed']
for row in journeys:
    assert row['sourceParity'] and row['sourceRestored'] and row['forward'] == row['undo'] == 24
    assert len(row['observed']) == 48 and all(x['sample']['complete'] and x['sample']['state'] == 'SUCCEEDED' for x in row['observed'])
controls = []
for name in ['parent', 'duration', 'nonfinite', 'overflow-complete', 'root-status', 'record-bound']:
    bad = copy.deepcopy(samples[1])
    if name == 'parent': bad['records'][1]['parentId'] = 1
    if name == 'duration': bad['records'][1]['durationMs'] += 1
    if name == 'nonfinite': bad['records'][1]['endMs'] = float('nan')
    if name == 'overflow-complete': bad['droppedRecords'] = 1
    if name == 'root-status': bad['records'][0]['status'] = 'FAILED'
    if name == 'record-bound': bad['records'] *= 50
    try:
        validate(bad)
    except AssertionError:
        controls.append({'id': name, 'status': 'REJECTED'})
    else:
        raise AssertionError(name)
guard = 'artifacts/r10-architecture/P68-01/run-MtEqEu/result.json'
g = read(guard)
assert len(g['cases']) == 4 and all(c['status'] == 'PASS' for c in g['cases']) and not g['failures'] and not g['skips']
conflicts = 'artifacts/r9-history-conflicts-45qn3b/result.json'
c = read(conflicts)
assert len(c['checks']) == 10 and all(x['passed'] for x in c['checks'])
assert all(sha(p) == h for p, h in c['sources'].items())
atomic = 'artifacts/atomic-rename-10z4FK/result.json'
a = read(atomic)
assert a['status'] == 'PASS' and a['targetRemainsPresent'] and a['permanentErrorPreserved']
for p in [guard, conflicts, atomic]: bindings[p] = sha(p)
protected = read('artifacts/engine-functional/r17-human-authoring-tail/audit-jxAsQg/record.json')['protected']
assert all(sha(p) == h for p, h in protected.items())
out = Path(tempfile.mkdtemp(prefix='audit-', dir=ROOT / 'artifacts/engine-functional/r17-workspace-command-phases')) / 'record.json'
record = {'identity': 'r17-workspace-command-phases-audit/1', 'status': 'PASS_SELECTED_PHASE_IMPLEMENTATION',
          'baseline': str(baseline), 'finalGate': str(final), 'cases': 7, 'originalSixCasesUnchanged': True,
          'observedCommands': 144, 'defaultCommands': 144, 'validatedSnapshots': len(samples), 'controls': controls,
          'hashes': bindings, 'protected': protected, 'guardCases': 4, 'historyConflictCases': 10,
          'executionReceipts': [
              {'command': 'node scripts/check-p35-workspace-lock.ts', 'exitCode': 0, 'evidence': 'Session output: crossProcessExclusion, forcedExitPreparedRollback, forcedExitAppliedRecovery, legacyLiveOwnerPreserved, legacyDeadOwnerArchived all true; hundredLocksMs 109.01509999999996. No standalone raw log captured.'},
              {'command': 'node scripts/check-p35-history-recovery.ts', 'exitCode': 0, 'evidence': 'Session output: undo/redo x first-file/applied-journal recovered and historyConsistent; externalEditPreserved true. No standalone raw log captured.'},
              {'command': 'npx tsc --noEmit', 'exitCode': 0, 'session': 68806},
              {'command': 'npx eslint <four changed workspace files>', 'status': 'CONFIGURATION_ERROR', 'evidence': 'ESLint 10.12.0 could not find eslint.config; repository uses oxlint. Not counted as lint pass.'},
              {'command': 'npx oxlint studio/workspace/workspace-command-cost.ts studio/workspace/workspace-write-lock.ts studio/workspace/transactions/index.ts studio/workspace/studio-command-registry.ts', 'exitCode': 0, 'chunk': 'bb258e'}],
          'limits': '144 source registry observations validate phase shape and functional parity only. Intervals are inclusive, not additive or pure CPU/disk. No observer overhead, GUI, cold build, memory or P95 qualification. The old 2150.537ms sample remains unattributed. No original source witness is invented from collector metadata.',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out, record)
print(json.dumps({'path': str(out), 'sha256': sha(out), 'snapshots': len(samples), 'bindings': len(bindings), 'controls': len(controls)}))
