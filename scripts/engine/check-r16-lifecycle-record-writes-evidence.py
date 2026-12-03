"""Check recorded-value replay, exact probe edits, and lossless live reconstruction."""
import hashlib, json, statistics, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-lifecycle-record-writes'))
bindings = {}

def bind(p, h=None):
    p = ROOT / p
    with p.open('rb') as f:
        value = hashlib.file_digest(f, 'sha256').hexdigest()
    assert h is None or h == value, str(p)
    bindings[str(p)] = value
    return p

def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))

def gate(p):
    g = read(p)
    assert g['changedInputs'] == g['skips'] == []
    for f, h in (g['hashes'] | g['artifactHashes']).items():
        bind(f, h)
    return g

replay_path, live_path, live_audit_path = sys.argv[1:]
replay = gate(replay_path)
assert replay['status'] == 'PASS' and len(replay['cases']) == 6
spec = read('docs/testing/R16-LIFECYCLE-RECORD-WRITES.json')
source = gate(spec['sourceGate']); assert source['status'] == 'FAIL'
original_cycles = read(Path(spec['raw']) / 'cycles.json')
original_obs = read(Path(spec['raw']) / 'process-observations.json')
arms = {'whole': [], 'row': []}; identities = set()
for i, c in enumerate(replay['cases']):
    d = c['details']; r = read(d['receipt']); folder = Path(d['receipt']).parent
    process = read(folder / 'process.json')
    assert r['status'] == 'PASS' and process['exit'] == 0 and process['pid'] == r['parent']['pid']
    identity = (r['parent']['pid'], r['parent']['creationTime']); assert identity not in identities; identities.add(identity)
    assert r['mode'] == ['whole', 'row', 'row', 'whole', 'whole', 'row'][i]
    assert r['cycles'] == 30 and r['observations'] == r['attempts'] == 61 and r['writeCount'] == 91
    assert r['canonicalBytesEqual'] and r['serializedBytes'] == sum(w['bytes'] for w in r['writes'])
    if r['mode'] == 'whole':
        assert read(folder / 'cycles.json') == original_cycles
        assert read(folder / 'process-observations.json') == original_obs
    else:
        assert [read(folder / f'cycle-{n}.json') for n in range(30)] == original_cycles
        for o in original_obs:
            row = read(folder / f"process-observation-{o['observation']}-0.json")
            assert row == {'observation': o['observation'], 'label': o['label'], 'sample': o['attempts'][0]}
    profile = read(d['profile'])['profile']; nodes = {}
    def visit(n):
        assert n['id'] not in nodes and n['selfSize'] >= 0
        nodes[n['id']] = n
        for child in n['children']:
            visit(child)
    visit(profile['head'])
    assert len(nodes) == r['nodes'] and sum(n['selfSize'] for n in nodes.values()) == r['estimatedBytes']
    assert len(profile['samples']) == r['samples'] == len({s['ordinal'] for s in profile['samples']})
    assert all(s['size'] > 0 for s in profile['samples'])
    unknown = [s for s in profile['samples'] if s['nodeId'] not in nodes]
    arms[r['mode']].append({k: r[k] for k in ['serializedBytes', 'estimatedBytes', 'measuredMs', 'parent']} | {'unknownNodeSamples': unknown, 'unknownNodeSampleBytes': sum(s['size'] for s in unknown)})

live = gate(live_path); assert len(live['cases']) == 2 and live['cases'][0]['status'] == 'PASS'
folder = Path(live['cases'][0]['details']['receipt']).parent
special = read(folder / 'specialization.json'); assert special['productChange'] is False
old = bind(special['original'], special['originalSha256']).read_bytes()
candidate = bind(special['candidate'], special['candidateSha256']).read_bytes()
assert len(special['edits']) == 3
for edit in reversed(special['edits']):
    assert candidate.count(edit['after'].encode()) == 1
    candidate = candidate.replace(edit['after'].encode(), edit['before'].encode(), 1)
assert candidate == old
assert read(folder / 'syntax.json')['exit'] == 0
assert read(folder / 'process.json')['exit'] == 0
reconstruction = read(folder / 'reconstruction.json'); assert reconstruction['afterChildExit'] and reconstruction['childExit'] == 0
cycles = read(folder / 'cycles.json'); observations = read(folder / 'process-observations.json')
assert len(cycles) == reconstruction['cycles'] == 30 and len(observations) == reconstruction['observations'] == 61
assert [read(folder / f'cycle-{i}.json') for i in range(30)] == cycles
attempts = 0
for i, row in enumerate(observations):
    assert row['observation'] == i
    for j, sample in enumerate(row['attempts']):
        attempts += 1; assert sample['attempt'] == j
        assert read(folder / f'process-observation-{i}-{j}.json') == {'observation': i, 'label': row['label'], 'sample': sample}
assert attempts == reconstruction['attempts']
assert [o['label'] for o in observations] == ['initial'] + [f'{when}-close-{i}' for i in range(30) for when in ['before', 'after']]
for c in cycles:
    for when, offset in [('before', 1), ('after', 2)]:
        assert json.loads(observations[2 * c['cycle'] + offset]['attempts'][-1]['stdout']) == c[when + 'CloseTree']
audit = read(live_audit_path)
assert audit['status'] == 'PASS' and len(audit['cases']) == 5 and all(c['status'] == 'PASS' for c in audit['cases'])
for p, h in audit['hashes'].items():
    bind(p, h)
medians = {k: statistics.median(r['estimatedBytes'] for r in rows) for k, rows in arms.items()}
warm = cycles[0]['afterCloseTree']['rssBytes']; growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in cycles]
assert (live['status'] == 'PASS') == (all(v <= 32 for v in growth) and all(c['closeMs'] <= 2000 for c in cycles))
bind(__file__)
result = {'identity': 'r16-lifecycle-record-writes-evidence/1', 'status': 'PASS', 'replay': replay_path, 'live': live_path, 'originalAudit': live_audit_path, 'arms': arms, 'medianTreeEstimatedBytes': medians, 'treeAllocationReductionPercent': 100 * (1 - medians['row'] / medians['whole']), 'originalProbeRestoredExactly': True, 'liveRecords': {'cycles': 30, 'observations': 61, 'attempts': attempts, 'frames': 3600, 'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': 960}, 'liveGateStatus': live['status'], 'peakGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1], 'overBudgetCycles': sum(v > 32 for v in growth), 'peakCycleIndex': growth.index(max(growth)), 'maximumCloseMs': max(c['closeMs'] for c in cycles), 'hashes': bindings, 'qualification': 'NOT_RUN', 'productAdopted': False, 'limits': 'Only record writes and diagnostic paths differ. Original full mutable observer,arrays,frames,voices,DPI,first warm baseline and budgets unchanged. Aggregate reconstruction runs after child exit; all per-record values retained. Replay tree estimates do not prove current RSS improvement. Original product140.30078125MiB failure remains unchanged.'}
(OUT / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({k: result[k] for k in ['liveGateStatus', 'peakGrowthMiB', 'finalGrowthMiB', 'treeAllocationReductionPercent']} | {'output': str(OUT / 'result.json')}))
