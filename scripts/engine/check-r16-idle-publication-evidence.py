"""Compare observed publication effects, never infer an RSS qualification."""
import hashlib
import json
from pathlib import Path
import sys


bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def verify(gate_path):
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
    assert all(case['status'] == 'PASS' for case in gate['cases'])
    for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
        assert sha(path) == digest, path
        bindings[path] = digest
    return gate


baseline, candidate, semantics = [verify(path) for path in sys.argv[1:]]
assert len(baseline['cases']) == len(candidate['cases']) == 1
assert len(semantics['cases']) == 5
roots = [Path(gate['cases'][0]['details']['output']) for gate in [baseline, candidate]]
samples = []
analyses = []
for root in roots:
    analysis = read(root / 'listener-ownership-analysis.json')
    assert analysis['status'] == 'PASS' and len(analysis['cases']) == 4
    for path, digest in analysis['bindings'].items():
        assert sha(path) == digest, path
        bindings[path] = digest
    analyses.append(analysis)
    samples.append(read(root / 'listener-samples.json'))
module = read(roots[1] / 'module-specialization.json')
assert module['productChanged'] is False
original = Path(module['modulePath']).read_bytes().decode('utf8')
assert sha(module['modulePath']) == module['originalSha256']
assert original.count(module['before']) == 1
assert module['helper'] + original.replace(module['before'], module['after']) == module['source']
assert Path(roots[1] / 'candidate-asset-jobs-session.ts').read_bytes().decode('utf8') == module['source']
# Preserve the pre-change source so later adoption can be compared exactly.
archive = roots[1] / 'original-asset-jobs-session.ts'
assert not archive.exists()
archive.write_bytes(Path(module['modulePath']).read_bytes())
bindings[str(archive.resolve())] = sha(archive)
results = []
for series, analysis in zip(samples, analyses):
    first, last = series[0], series[-1]
    assert last['seconds'] == 120
    channels = {name: last['invocations'][name] - first['invocations'][name] for name in ['studio:asset-job:list', 'studio:workspace:snapshot', 'studio:workspace:project-references']}
    assert channels['studio:asset-job:list'] >= 100
    assert channels['studio:workspace:snapshot'] >= 10
    assert channels['studio:workspace:project-references'] >= 10
    groups = last['state']['listeners']['groups']
    totals = {method: sum(row['count'] for row in groups if row['method'] == method and row['type'] == 'keydown' and row['target'] == 'window') for method in ['addEventListener', 'removeEventListener']}
    assert totals['addEventListener'] == totals['removeEventListener']
    results.append({'ipc': channels, 'keydownCalls': totals, 'dom': analysis['domCounters'], 'afterTerminalSnapshot': analysis['afterTerminalSnapshot'], 'mainUsedHeapDelta': last['main']['heapUsed']-first['main']['heapUsed'], 'rendererUsedHeapDelta': last['heap']['usedSize']-first['heap']['usedSize']})
assert results[1]['keydownCalls']['addEventListener'] < results[0]['keydownCalls']['addEventListener'] / 2
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {
    'identity': 'r16-idle-publication-evidence/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [
        {'id': 'source-build-and-complete-observation-bindings', 'status': 'PASS'},
        {'id': 'exact-single-module-substitution-and-pre-change-source-archive', 'status': 'PASS'},
        {'id': 'original-session-regressions-and-deep-change-semantics', 'status': 'PASS'},
        {'id': 'polling-preserved-while-keydown-effect-calls-decrease', 'status': 'PASS'},
    ],
    'baseline': results[0], 'candidate': results[1],
    'finding': 'Candidate suppresses equal projection publication while polling continues. The observed Workbench effect-call count decreases; unit checks preserve nested changes, ordering, removals and original lifecycle semantics.',
    'limits': 'One nonconcurrent run per arm, not statistical memory improvement or30cycle acceptance. Heap/RSS are perturbed by instrumentation and natural GC. Terminal snapshots may forceGC. Main polling/allocation and GPU retention remain independent. Product source unchanged during experiment; original32MiB gate is not relaxed.',
    'bindings': bindings,
}
out = roots[1] / 'publication-control-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': len(report['cases']), 'bindings': len(bindings), 'baseline': results[0], 'candidate': results[1]}))
