"""Audit fresh traversal and report allocation-tree estimates with orphan samples explicit."""
from pathlib import Path
import json, hashlib, tempfile, statistics, difflib

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-language-file-walk'
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=BASE))
bindings = {}
driver = ROOT / 'scripts/engine/check-r16-language-file-walk.ts'
archive = BASE / 'driver-before-lint-comment.ts'
old_hash = hashlib.sha256(archive.read_bytes()).hexdigest()
comment = '    // Node path.relative does not use a receiver; retain its identity for restoration.\n    // eslint-disable-next-line @typescript-eslint/unbound-method\n'
assert driver.read_text().replace(comment, '') == archive.read_text()

def bind(p, expected=None):
    p = ROOT / p
    if p.resolve() == driver.resolve() and expected == old_hash:
        p = archive
    with p.open('rb') as f:
        actual = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(p)
    bindings[str(p)] = actual
    return p

def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))

def gate(p, status, count):
    g = read(p)
    assert g['status'] == status and len(g['cases']) == count
    assert g['changedInputs'] == g['skips'] == []
    for p, h in (g['hashes'] | g['artifactHashes']).items():
        bind(p, h)
    return g

baseline = 'artifacts/engine-functional/R16/language-file-walk-baseline/run-yrKkZC/result.json'
g = gate(baseline, 'FAIL', 3)
assert '150 !== 0' in g['cases'][0]['error'] and all(c['status'] == 'PASS' for c in g['cases'][1:])
current = 'artifacts/engine-functional/R16/language-file-walk/run-LWA7Yk/result.json'
g = gate(current, 'PASS', 3)
assert read(g['cases'][0]['details']['receipt']) == {'queries': 30, 'matchesPerQuery': 5, 'relativeCalls': 0}
regressions = [
    'artifacts/engine-functional/R16/reference-reuse/run-36agI6/result.json',
    'artifacts/engine-functional/R16/language-position-work/run-IphLV2/result.json',
    'artifacts/engine-functional/R16/reference-stream-hash/run-aqFYNK/result.json',
]
for p, n in zip(regressions, [6, 4, 1]):
    gate(p, 'PASS', n)
allocation = 'artifacts/engine-functional/R16/language-file-walk-allocation/run-bjsbot/result.json'
g = gate(allocation, 'PASS', 6)
arms = {'baseline': [], 'current': []}
pids = set()
for i, c in enumerate(g['cases']):
    d = c['details']; r = read(d['receipt'])
    assert r['status'] == 'PASS' and r['queries'] == 30 and r['pid'] not in pids
    pids.add(r['pid'])
    assert d['mode'] == ['baseline', 'current', 'current', 'baseline', 'baseline', 'current'][i]
    profile = read(d['profile'])['profile']; nodes = {}
    def visit(n):
        assert n['id'] not in nodes and n['selfSize'] >= 0
        nodes[n['id']] = n
        for child in n['children']:
            visit(child)
    visit(profile['head'])
    assert len(nodes) == r['nodes'] and sum(n['selfSize'] for n in nodes.values()) == r['estimatedBytes']
    assert len(profile['samples']) == r['samples'] == len({s['ordinal'] for s in profile['samples']}) > 0
    assert all(s['size'] > 0 for s in profile['samples'])
    missing = [s for s in profile['samples'] if s['nodeId'] not in nodes]
    row = {k: r[k] for k in ['estimatedBytes', 'elapsedMs', 'pid', 'queries', 'symbols', 'references']}
    row['orphanSamples'] = missing
    row['orphanSampleBytes'] = sum(s['size'] for s in missing)
    arms[d['mode']].append(row)
medians = {k: statistics.median(r['estimatedBytes'] for r in rows) for k, rows in arms.items()}
spec = read('docs/testing/R16-LANGUAGE-FILE-WALK.json')
old = bind(spec['source'], spec['sha256']).read_text()
product = Path('studio/workspace/studio-language-service.ts'); new = bind(product).read_text()
oldhead, _ = old.rsplit('  #textFiles(): string[] {', 1)
newhead, _ = new.rsplit('  #textFiles(): string[] {', 1)
assert oldhead.replace('extname, join, relative, resolve', 'extname, join, resolve') == newhead
(OUT / 'product.diff').write_text(''.join(difflib.unified_diff(old.splitlines(True), new.splitlines(True), fromfile=spec['source'], tofile=str(product))), encoding='utf8')
bind(__file__)
result = {
    'identity': 'r16-language-file-walk-evidence/1', 'status': 'PASS',
    'baseline': baseline, 'current': current, 'regressions': regressions, 'allocation': allocation,
    'arms': arms, 'medianTreeEstimatedBytes': medians,
    'estimatedTreeReductionPercent': 100 * (1 - medians['current'] / medians['baseline']),
    'hashes': bindings,
    'productChanges': 'Only language-service import and fresh textFiles traversal; one invocation-owned list and relative prefix. No cache, IO/stat/size/sort/error policy changes.',
    'historicalFailures': ['artifacts/engine-functional/R16/language-file-walk-baseline/run-6fGMJv/result.json', 'artifacts/engine-functional/R16/language-file-walk/run-jpcvVe/result.json'],
    'fixtureCorrection': 'Initial expected6matches was wrong: fixture has5. Old driver archived. These failures are not performance baselines; yrKkZC records150relative calls from frozen old product source.',
    'initialAllocationLimitation': 'DpdhOV lacked complete fixture input hashes; retained but superseded by source/fixture-bound bjsbot. Old driver archived.',
    'auditCorrection': 'Initial evidence-pszcw2kq raw audit rejected sample node references. Current audit reports all15unknown-node samples explicitly without inventing attribution. Only tree selfSize totals support the reported estimate; no claim of complete sample mapping.',
    'validation': {'typecheck': {'exit': 0, 'chunk': 'e7bc53'}, 'lint': {'firstExit': 1, 'firstChunk': 'f21571', 'finalExit': 0, 'finalChunk': '9ca7ce', 'fix': 'Comment-only Node method-reference suppression; exact measured driver archive verified.'}},
    'qualification': 'NOT_RUN',
    'limits': 'Node30warmqueries allocation-tree estimates are not WorkbenchRSS or CPU qualification. Unknown-node sample bytes remain explicit; no complete source attribution claimed. Previous original156.3984375MiB and private observer97.3515625MiB failures retained; current long test pending.',
}
(OUT / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(OUT / 'result.json'), 'medians': medians, 'reduction': result['estimatedTreeReductionPercent'], 'bindings': len(bindings)}))
