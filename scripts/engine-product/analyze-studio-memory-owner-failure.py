"""Attribute failed DPI groups from existing before/after-close native records."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def bind(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        hashes[str(p)] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return json.loads(p.read_text(encoding='utf8'))


matrix_path = Path(sys.argv[1]).resolve()
matrix = bind(matrix_path)
assert matrix['status'] == 'INCOMPLETE_OR_FAILED' and matrix['changedInputs'] == [] and matrix['environmentStable']
failed = [r for r in matrix['windows'] if r['numeric']['status'] == 'FAIL_SCOPED_MEMORY_CHECKS']
assert len(failed) == 1
window = failed[0]
folder = Path(window['collected']['directory'])
cycles, timeline, numeric = [bind(folder/name) for name in ['cycles.json', 'timeline/final.json', 'numeric-result.json']]
assert len(cycles) == 39 and sum(c['completedFrames'] for c in cycles) == 4680
assert timeline['status'] == 'PASS' and timeline['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
assert all(not timeline[k] for k in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures', 'changedInputs'])
assert numeric['numeric']['errors'] == []
groups = [g for g in numeric['numeric']['groups'] if g['metric'] == 'privateBytes' and g['exceeded']]
assert groups
roles = {}
for role in ['Browser', 'Tab', 'GPU']:
    metrics = [m for m in cycles[0]['afterClose'] if m['type'] == role]
    assert len(metrics) == 1
    pid = metrics[0]['pid']
    native = [p for p in cycles[0]['afterCloseTree']['processes'] if p['pid'] == pid]
    assert len(native) == 1 and native[0]['status'] == 'MEASURED'
    roles[role] = dict(pid=pid, birth=native[0]['birthFileTime100ns'])


def memory(tree, identity):
    rows = [p for p in tree['processes'] if p['pid'] == identity['pid'] and p['birthFileTime100ns'] == identity['birth']]
    assert len(rows) == 1 and rows[0]['status'] == 'MEASURED'
    return rows[0]['privateBytes']/1048576


rows = []
for cycle in cycles:
    rows.append(dict(cycle=cycle['cycle'], dpi=cycle['liveTransitionDpi'],
        owners={role: dict(beforeCloseMiB=memory(cycle['beforeCloseTree'], identity), afterCloseMiB=memory(cycle['afterCloseTree'], identity)) for role, identity in roles.items()}))
comparisons = []
for group in groups:
    selected = [r for r in rows if r['dpi'] == group['dpi'] and r['cycle'] >= 9]
    assert len(selected) == 10
    for role, identity in roles.items():
        owner = [o for o in group['owners'] if o['pid'] == identity['pid'] and o['birth'] == identity['birth']]
        assert len(owner) == 1
        deltas = {key: statistics.median(r['owners'][role][key] for r in selected[-3:])-statistics.median(r['owners'][role][key] for r in selected[:3]) for key in ['beforeCloseMiB', 'afterCloseMiB']}
        assert deltas['afterCloseMiB'] == owner[0]['signedEndpointMiB']
        comparisons.append(dict(dpi=group['dpi'], role=role, identity=identity, medianEndpointDeltasMiB=deltas, numericOwner=owner[0]))
with Path(__file__).open('rb') as stream:
    hashes[str(Path(__file__).resolve())] = hashlib.file_digest(stream, 'sha256').hexdigest()
out = Path(tempfile.mkdtemp(prefix='studio-owner-failure-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-memory-owner-failure/1', status='FAILED_WINDOW_OWNERS_CONFIRMED', qualification='NOT_RUN',
    matrix=str(matrix_path), repetition=window['collected']['repetition'], roles=roles, groups=groups, rows=rows, comparisons=comparisons, hashes=hashes,
    limitations=['Only existing complete observations are read; no new workload, idle period, cache purge or favorable retry.',
        'Before/after-close OS commit identifies persistent owners, not allocation call stacks or exact retention reasons.',
        'Independent window results are not pooled; the failed matrix remains failed.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], comparisons=comparisons)))
