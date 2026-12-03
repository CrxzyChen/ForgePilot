"""Audit bounded reads, unchanged API assertions and exact historical wire bytes."""
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-package-read-race/run-xAIbe9/result.json',
    race='artifacts/engine-functional/R17/P88-02-package-read-race/run-HLNxLm/result.json',
    reader='artifacts/engine-functional/R17/P88-02-package-bounded-reader/run-hjk7Ap/result.json',
    api='artifacts/engine-functional/R17/P88-02-package-frame-api/run-Q36gQM/result.json',
    mcp='artifacts/engine-functional/R17/P88-02-package-frame-read/run-d5LLTJ/result.json',
    media='artifacts/engine-functional/R17/P88-02-mcp-package-media/run-O8OJ5n/result.json',
    guard='artifacts/r10-architecture/P68-01/run-zXWLSf/result.json',
    static='artifacts/engine-functional/r17-package-read-verification/run-6p7e_cau/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def text(p): return Path(p).read_text(encoding='utf8')


data = {k: read(ROOT / p) for k, p in paths.items()}
bindings = 0
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = (ROOT / paths[label]).parent / report['sourceSnapshots'][p] if label == 'baseline' else Path(p)
        assert sha(target) == h, (label, p)
        bindings += 1
    for p, h in report.get('artifactHashes', {}).items():
        assert sha(p) == h, p
        bindings += 1
prepared_path = next(p for p in data['mcp']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items():
    assert sha(p) == h, p
    bindings += 1
baseline_actor_key = next(p for p in data['baseline']['hashes'] if p.endswith('check-r17-package-read-race.ts'))
baseline_actor = (ROOT / paths['baseline']).parent / data['baseline']['sourceSnapshots'][baseline_actor_key]
assert re.findall(r'assert(?:\.\w+)?\([^;]+;', text(baseline_actor)) == re.findall(r'assert(?:\.\w+)?\([^;]+;', text(ROOT / 'scripts/engine/check-r17-package-read-race.ts'))
history = ROOT / 'artifacts/engine-functional/R17/P88-02-package-frame-api/run-THD7jT'
old_api, new_api = text(history / 'actor-before.ts'), text(ROOT / 'scripts/engine/check-r17-package-frame-api.ts')
case_block = lambda s: s.split('const cases = [', 1)[1].split('try {\n  const deps', 1)[0]
assert case_block(old_api) == case_block(new_api)
old_mcp, new_mcp = text(history / 'mcp-actor-before.mjs'), text(ROOT / 'scripts/engine/check-r17-package-frame-read.mjs')
assert new_mcp.replace("observer, 'scripts/engine/package-read-observation.mjs', profilePath", 'observer, profilePath') == old_mcp
for label in ['baseline', 'race']:
    data[label + 'Raw'] = [read(next(p for p in data[label]['artifactHashes'] if p.endswith(c['id'] + '.json'))) for c in data[label]['cases']]
    if label == 'race': assert data[label + 'Raw'] == [c['details'] for c in data[label]['cases']]
raw_path = next(p for p in data['mcp']['artifactHashes'] if p.endswith('observations.json'))
data['mcpRaw'] = read(raw_path)
prior_path = ROOT / 'artifacts/engine-functional/R17/P88-02-package-frame-read/run-VO6fVN/result.json'
prior = read(prior_path)
wire_hashes = []
for i in range(5):
    new = next(p for p in data['mcp']['artifactHashes'] if p.endswith(f'{i}-wire.jsonl'))
    old = next(p for p in prior['artifactHashes'] if p.endswith(f'{i}-wire.jsonl'))
    assert sha(old) == prior['artifactHashes'][old] == sha(new)
    wire_hashes.append(sha(new))
log = [json.loads(line) for line in text(Path(raw_path).with_name('reads.jsonl')).splitlines()]
assert log == [e for row in data['mcpRaw']['observations'] for e in row['reads']]


def audit(d):
    b = d['baseline']
    assert b['status'] == 'FAIL' and len(b['cases']) == len(b['failures']) == 4
    assert b['skips'] == b['changedInputs'] == []
    for label, count in [('race', 4), ('reader', 9), ('api', 5), ('mcp', 1), ('media', 2), ('guard', 4)]:
        r = d[label]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in r['cases'])
    for v in d['baselineRaw']:
        assert v['mutated'] and v['maxRequest'] == v['max'] + 1
        # Historical returnedBytes combines high-level and internal fs returns;
        # preserve it, explicitly exclude it from work/allocation metrics.
        assert v['returnedBytes'] == 2 * (v['max'] + 1)
        assert v['succeeded'] == (v['kind'] == 'receipt')
        assert v['code'] == (None if v['kind'] == 'receipt' else 'PACKAGE_VERIFICATION_TAMPERED')
    for v in d['raceRaw']:
        assert v['mutated'] and not v['succeeded'] and v['code'] == 'PACKAGE_FILE_BUDGET'
        assert v['fileApiReturnedBytes'] == 0 and v['returnedBytes'] <= v['max'] + 1 and v['maxRequest'] <= 65536
        assert v['opens'] == v['closes'] == 1 and v['remainingDescriptors'] == 0
        if v['stage'] == 'after-path-stat': assert v['returnedBytes'] == 0
    r = d['reader']['cases']
    assert r[0]['details']['variants'] == 30 and r[0]['details']['fullDomainCapacityQualification'] == 'NOT_RUN'
    assert r[1]['details']['calls'] > 9000 and r[1]['details']['returned'] == 65539
    assert r[2]['details']['returned'] == 11 and r[2]['details']['sentinelStopsGrowth']
    assert r[3]['details']['returned'] == 3 and r[3]['details']['closed']
    assert r[4]['details']['noRead'] and r[4]['details']['closed']
    assert r[5]['details']['closed'] and r[6]['details']['allClosed'] and r[7]['details']['noOpen']
    assert r[8]['details'] == dict(logicalReads=2, eachBytes=131073, internalCallsNotDoubleCounted=True)
    raw = d['mcpRaw']
    assert raw['code'] == 0 and not raw['killed'] and raw['sourceUnchanged'] and raw['archivedBytesRestored']
    assert raw['qualification'] == raw['packageExecution'] == 'NOT_RUN'
    obs = raw['observations']
    assert [v['frameReads'] for v in obs] == [1, 1, 1, 0, 0]
    assert [v['receiptReads'] for v in obs] == [1] * 5
    assert [v['code'] for v in obs] == [None, 'PACKAGE_VERIFICATION_TAMPERED', None, 'PACKAGE_VERIFICATION_TAMPERED', 'PACKAGE_FILE_BUDGET']
    for i, v in enumerate(obs):
        assert v['isError'] == (i not in [0, 2])
        assert all(e['bytes'] == 33554432 for e in v['reads'] if e['kind'] == 'frame')
    for i, c in enumerate(d['media']['cases']):
        v = c['details']
        assert v['exitCode'] == 0 and not v['killed'] and v['sourceUnchanged'] and v['artifactUnchanged']
        if i == 0: assert v['returnedBytes'] == 33554432 and v['returnedHash'] == v['expectedHash']
        else: assert v['code'] == 'PACKAGE_FILE_BUDGET' and v['imageCount'] == 0
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'hidden-failure': lambda d: d['race']['failures'].append('lost'),
    'hidden-skip': lambda d: d['reader']['skips'].append('lost'),
    'missing-case': lambda d: d['api']['cases'].pop(),
    'source-drift': lambda d: d['mcp']['changedInputs'].append('lost'),
    'oversize-success': lambda d: d['raceRaw'][2].update(succeeded=True),
    'unbounded-read': lambda d: d['raceRaw'][1].update(returnedBytes=999999999),
    'descriptor-leak': lambda d: d['raceRaw'][1].update(closes=0),
    'short-read-truncated': lambda d: d['reader']['cases'][1]['details'].update(returned=3),
    'repeated-frame-read': lambda d: d['mcpRaw']['observations'][0].update(frameReads=2),
    'fabricated-package-qualification': lambda d: d['mcpRaw'].update(packageExecution='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-package-bounded-read-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-package-bounded-read/1', status='PASS_SCOPED_BOUNDED_FILE_ACQUISITION', receipts=paths,
              prepared=prepared_path, bindings=bindings, scopedChecks=25, negativeControls=controls,
              originalApiAssertionsUnchanged=True, originalMcpActorAssertionsUnchanged=True, raceAssertionsUnchanged=True,
              completeFiveReplyHashes=wire_hashes, historicalWireOracle=str(prior_path),
              historicalCounterCaveat='Original race returnedBytes double-counted fs.readFileSync plus its internal readSync. Not used as work/allocation evidence; maxRequest and receipt success independently prove the violation. Current actor separates both layers.',
              preservedFailures=['run-xAIbe9 0/4 true product baseline', 'run-THD7jT 2/5 obsolete readFileSync-only observation', 'run-mHUdi5 8/9 truncation injector incorrectly counted its own descriptor', 'run-vabqpuli readonly lstatSync TypeScript observer assignment'],
              qualification='NOT_RUN', retentionQualification='NOT_RUN', nativePackageExecution='NOT_RUN', formalAdmission=False,
              formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Observable descriptor changes are rejected; no atomic filesystem transaction or ancestor-replacement guarantee.',
                           '256MiB archive limit tested with small files, not a full-capacity native package run.',
                           'No memory/latency improvement or current full RSS qualification claimed.'],
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(), prior_path, history/'actor-before.ts', history/'mcp-actor-before.mjs', *[ROOT / p for p in paths.values()]]})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=25, negativeControls=len(controls), bindings=bindings)))
