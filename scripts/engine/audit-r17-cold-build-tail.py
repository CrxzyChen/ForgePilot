"""Independently audit one completed cold-build cell without recollection."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
assert len(sys.argv) == 2
gate_path = Path(sys.argv[1]).resolve(); gate = read(gate_path)
bindings = {}
def bind(p, expected=None):
    key = str((ROOT / p).resolve())
    if key not in bindings: bindings[key] = sha(key)
    if expected is not None: assert bindings[key] == expected, key
    return bindings[key]
bind(gate_path); bind(Path(__file__).resolve())
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for p, h in (gate['hashes'] | gate['artifactHashes']).items(): bind(p, h)
raw_path = Path(next(p for p in gate['artifactHashes'] if p.endswith('samples.json')))
data = read(raw_path); pre = read(raw_path.parent / 'preactor.json')
profile_path = 'docs/testing/R17-COLD-BUILD-TAIL-v1.json'; profile = read(profile_path)
fixture = read(profile['fixture']); seed = next(s for s in fixture['presets'] if s['preset'] == data['preset'])
for k in ['entry', 'preset', 'buildProfile', 'mode', 'repetition']: assert pre[k] == data[k]
assert gate['cases'][0]['id'] == '/'.join(str(data[k]) for k in ['repetition', 'entry', 'preset', 'buildProfile', 'mode'])
for hardware in [pre['hardware'], read(raw_path.parent / 'hardware-after.json')]:
    assert hardware['id'] == pre['hardware']['id']
    assert hashlib.sha256(json.dumps(hardware['details'], ensure_ascii=False, separators=(',', ':')).encode()).hexdigest() == hardware['id']
samples = data['samples']; assert len(samples) == 108
expected_order = [(phase, i) for phase, n in [('warm', 8), ('measured', 100)] for i in range(n)]
seen_dirs = set(); pids = set(); last_closed = -math.inf
def check_interval(row, launch, exit_record):
    assert row['status'] == 'VERIFIED' and row['ownedCloneRemoved'] and not row['originalOutputPathsLive']
    for key in ['startedAt', 'receivedAt', 'requestMs', 'launchMs', 'preRequestMs']: assert math.isfinite(row[key])
    assert row['requestMs'] == row['receivedAt'] - row['startedAt'] >= 0
    assert row['launchMs'] == row['receivedAt'] - launch['launchedAt'] >= row['requestMs']
    assert row['preRequestMs'] == row['launchMs'] - row['requestMs']
    assert row['deadlineExceeded'] == (row['launchMs'] > 60000 or row['requestMs'] > 60000)
    assert launch['pid'] == exit_record['pid'] and isinstance(launch['pid'], int) and launch['pid'] > 0
    assert exit_record['code'] == 0 and exit_record['signal'] is None and not exit_record['forced']
    assert exit_record['closedAt'] >= row['receivedAt'] and exit_record['closeUnixMs'] >= exit_record['launchUnixMs']
    assert exit_record['launchUnixMs'] == launch['launchUnixMs'] and exit_record['launchedAt'] == launch['launchedAt']
def check_phase(s):
    assert s['format'] == 'workspace-command-cost/2' and s['command'] == 'build.windows'
    assert s['complete'] and s['state'] == 'SUCCEEDED' and s['droppedRecords'] == 0
    assert s['maxRecords'] == 128 and s['maxReturnedBytes'] == 65536 and len(s['records']) <= 128
    assert s['timing'] == 'inclusive-monotonic-wall-time-not-additive'
    for i, r in enumerate(s['records']):
        assert r['id'] == i and r['status'] == 'SUCCEEDED'
        assert all(math.isfinite(r[k]) for k in ['startMs', 'endMs', 'durationMs'])
        assert r['startMs'] >= 0 and r['durationMs'] == r['endMs'] - r['startMs'] >= 0
        if i == 0: assert r['phase'] == 'command' and r['parentId'] is None and r['startMs'] == 0
        else:
            assert isinstance(r['parentId'], int) and 0 <= r['parentId'] < i
            p = s['records'][r['parentId']]
            assert p['startMs'] <= r['startMs'] <= r['endMs'] <= p['endMs']
    required = read('docs/design/R17-GAME-BUILD-PHASES-v2.json')['phases']
    for phase in required:
        if phase != 'build-report-read': assert any(r['phase'] == phase for r in s['records'])

for row, (phase, index) in zip(samples, expected_order, strict=True):
    assert (row['phase'], row['index']) == (phase, index)
    directory = Path(row['directory']); assert directory.parent == raw_path.parent / 'samples'
    assert str(directory) not in seen_dirs; seen_dirs.add(str(directory))
    clone = Path(row['root'])
    if 'scratchLayout' in row:
        assert row['scratchLayout'] == 'workspace-disposable/1'
        assert clone.parent == ROOT / '.local/disposable/cold-build' and clone.name.startswith('run-')
    else:
        assert clone == directory / 'project'
    assert not clone.exists()
    assert row['sourceBefore'] == row['sourceAfter'] == seed['sourceHashes']
    wire = Path(row['wire']); assert wire == directory / 'wire.jsonl'
    wire_bytes = wire.read_bytes(); assert wire_bytes.endswith(b'\n') and wire_bytes.count(b'\n') == 1 and len(wire_bytes) == row['bytes']
    reply = json.loads(wire_bytes); assert reply == row['reply'] and reply['id'] == 1 and reply['jsonrpc'] == '2.0'
    result = reply['result']; assert result['isError'] is False
    report = result['structuredContent']; assert json.loads(result['content'][0]['text']) == report
    assert len(wire_bytes) <= 3 * 262144 + 8192
    request = read(directory / 'request.json')
    assert request == {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': 'build.windows', 'arguments': {'profile': data['buildProfile'], **({'costObservation': 'workspace-command-cost/2'} if data['mode'] == 'on' else {})}}}
    launch, exit_record = read(str(wire) + '-launch.json'), read(str(wire) + '-exit.json')
    assert row['exit'] == exit_record; check_interval(row, launch, exit_record)
    assert launch['launchedAt'] >= last_closed; last_closed = exit_record['closedAt']; pids.add(launch['pid'])
    assert launch['mode'] == data['entry'] and exit_record['totalBytes'] == row['bytes']
    if data['mode'] == 'on':
        assert row['cost'] == result['_meta']['ai-game/build-cost']; check_phase(row['cost'])
    else: assert row['cost'] is None and '_meta' not in result
    retained = row['retained']; assert set(retained['payload']) == set(report['files'])
    assert report['ok'] and report['profile'] == data['buildProfile'] and len(report['files']) + 1 == report['fileCount']
    for logical, item in retained['payload'].items():
        assert item['sha256'] == report['files'][logical]; bind(item['path'], item['sha256'])
    for key in ['archive', 'report', 'manifest']:
        item = retained[key]; assert Path(item['path']).name == item['sha256']; bind(item['path'], item['sha256'])
    assert retained['archive']['sha256'] == report['zipSha256'] and read(retained['report']['path']) == report
    manifest = read(retained['manifest']['path'])
    assert manifest == {**report, 'outputDirectory': '.', 'zipPath': report['packageName'] + '.zip', 'zipSha256': None}
    with zipfile.ZipFile(retained['archive']['path']) as archive:
        members = [m for m in archive.infolist() if not m.is_dir()]
        expected_zip = {report['packageName'] + '/' + p: h for p, h in report['files'].items()}
        expected_zip[report['packageName'] + '/BUILD-MANIFEST.json'] = retained['manifest']['sha256']
        assert len(members) == len(expected_zip) and {m.filename for m in members} == set(expected_zip)
        for member in members:
            digest = hashlib.sha256()
            with archive.open(member) as source:
                for chunk in iter(lambda: source.read(1024 * 1024), b''): digest.update(chunk)
            assert digest.hexdigest() == expected_zip[member.filename], member.filename
groups = []
for phase, count in [('warm', 8), ('measured', 100)]:
    for metric in ['launchMs', 'requestMs']:
        values = sorted(r[metric] for r in samples if r['phase'] == phase)
        assert len(values) == count
        groups.append({'phase': phase, 'metric': metric, 'n': count, 'p50': values[math.ceil(count * .5) - 1],
                       'p95': values[math.ceil(count * .95) - 1], 'max': values[-1], 'exceedances': sum(v > 60000 for v in values), 'targetMs': 60000})
assert groups == data['groups'] == gate['cases'][0]['details']['groups']
controls = []; first = samples[0]; launch = read(first['wire'] + '-launch.json'); exit_record = read(first['wire'] + '-exit.json')
for name in ['duration', 'deadline', 'forced-exit', 'pid-mismatch', 'missing-clone-retirement']:
    r, e = copy.deepcopy(first), copy.deepcopy(exit_record)
    if name == 'duration': r['requestMs'] += 1
    if name == 'deadline': r['deadlineExceeded'] = not r['deadlineExceeded']
    if name == 'forced-exit': e['forced'] = True
    if name == 'pid-mismatch': e['pid'] += 1
    if name == 'missing-clone-retirement': r['ownedCloneRemoved'] = False
    try: check_interval(r, launch, e)
    except AssertionError: controls.append({'id': name, 'status': 'REJECTED'})
    else: raise AssertionError(name)
protected = read('artifacts/engine-functional/r17-mcp-build-phases/record-p3isuq5v/record.json')['protected']
for p, h in protected.items(): bind(p, h)
out = Path(tempfile.mkdtemp(prefix='audit-', dir=ROOT / 'artifacts/engine-functional/r17-cold-build-tail')) / 'record.json'
record = {'identity': 'r17-cold-build-tail-cell-audit/1', 'status': 'PASS_ONE_FIXED_COLD_BUILD_CELL',
          'gate': str(gate_path), 'cell': {k: data[k] for k in ['entry', 'preset', 'buildProfile', 'mode', 'repetition']},
          'groups': groups, 'processInstances': 108, 'distinctPids': len(pids), 'pidReuseCount': 108-len(pids),
          'completeReplies': 108, 'preservedArchives': 108, 'expandedArchiveContentsVerified': 108, 'ownedClonesRemoved': 108,
          'controls': controls, 'hashes': bindings, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False,
          'limits': 'One of72frozen cells; no aggregate qualification. Actual spawn/close instances, not OS birth identity. Content-addressed artifact bytes remain; original output paths deliberately retired. No OS-cold, memory or pure module/transport timing claim.'}
out.write_bytes((json.dumps(record, ensure_ascii=False, indent=2) + '\n').encode())
print(json.dumps({'path': str(out), 'sha256': sha(out), 'status': record['status'], 'groups': groups, 'bindings': len(bindings)}))
