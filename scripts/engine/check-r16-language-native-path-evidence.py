"""Audit the adopted traversal, independent allocation arms and original lifecycle result."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-language-native-path'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
spec = read('docs/testing/R16-LANGUAGE-NATIVE-PATH.json')
baseline = 'artifacts/engine-functional/R16/language-native-path-baseline/run-tlY2v0/result.json'
candidate = 'artifacts/engine-functional/R16/language-native-path/run-HRjuHv/result.json'
allocation = 'artifacts/engine-functional/R16/language-native-path-allocation/run-CiSwm1/result.json'
regressions = [
    ('artifacts/engine-functional/R16/reference-reuse/run-XOarWl/result.json', 6),
    ('artifacts/engine-functional/R16/language-position-work/run-YqDFt3/result.json', 4),
    ('artifacts/engine-functional/R16/language-file-walk/run-L3NBwK/result.json', 3),
    ('artifacts/engine-functional/R16/reference-stream-hash/run-GqkmVc/result.json', 1),
    ('artifacts/engine-functional/R16/public-audio2-delivery/run-T4NSyc/result.json', 6),
]
bindings, cases = {}, []


def check(name, run):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': run()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def gate(path, status, count, historical=False):
    r = read(path)
    assert r['status'] == status and len(r['cases']) == count
    assert r['skips'] == r['changedInputs'] == []
    bindings[str(path)] = sha(path)
    for source, expected in {**r['hashes'], **r['artifactHashes']}.items():
        target = source
        if historical and source.replace('\\', '/').endswith(spec['product']):
            target = spec['original']
        assert sha(target) == expected, target
        bindings[target] = expected
    return r


def implementation():
    assert sha(spec['original']) == spec['originalSha256']
    assert sha(spec['candidate']) == spec['candidateSha256']
    old = (root / spec['original']).read_text(encoding='utf8')
    expected = old.replace("import { extname, join, resolve } from 'node:path';", "import { extname, join, resolve, sep } from 'node:path';")
    assert expected.count(spec['before']) == 1
    expected = expected.replace(spec['before'], spec['after'])
    assert expected == (root / spec['candidate']).read_text(encoding='utf8')
    assert expected == (root / spec['product']).read_text(encoding='utf8')
    for path in [spec['product'], 'docs/testing/R16-LANGUAGE-NATIVE-PATH.json', str(Path(__file__))]:
        bindings[path] = sha(path)
    b = gate(baseline, 'FAIL', 5, True)
    c = gate(candidate, 'PASS', 5, True)
    assert len(b['failures']) == 1 and '300 !== 0' in b['failures'][0]['error']
    before = read(next(iter(b['artifactHashes'])))
    after = read(next(iter(c['artifactHashes'])))
    assert before['joinCalls'] == 300 and after['joinCalls'] == 0
    assert before['queries'] == after['queries'] == 30
    assert [r['details'] for r in b['cases'][1:]] == [r['details'] for r in c['cases'][1:]]
    return {'onlyChange': 'Trusted native directory-entry concatenation and filtering before path allocation',
            'freshEnumerationJoinCallsBefore': 300, 'after': 0, 'candidateCases': 5,
            'originalIoPathCallsCompared': 13, 'originalErrors': 12, 'realJunctionError': 'EISDIR'}


def measured():
    r = gate(allocation, 'PASS', 7, True)
    arms = {'baseline': [], 'current': []}
    pids, graphs, unknown = set(), set(), []
    for i, case in enumerate(r['cases'][:6]):
        d = case['details']
        assert d['mode'] == ['baseline', 'current', 'current', 'baseline', 'baseline', 'current'][i]
        assert d['pid'] not in pids and d['queries'] == 30
        pids.add(d['pid']); graphs.add(d['graphSha256'])
        profile = read(d['profile'])['profile']
        nodes = {}
        def visit(node):
            assert node['id'] not in nodes
            nodes[node['id']] = node
            for child in node['children']:
                visit(child)
        visit(profile['head'])
        assert sum(n['selfSize'] for n in nodes.values()) == d['estimatedBytes']
        assert len(profile['samples']) == d['samples']
        missing = [s for s in profile['samples'] if s['nodeId'] not in nodes]
        unknown.append({'pid': d['pid'], 'samples': len(missing), 'bytes': sum(s['size'] for s in missing)})
        arms[d['mode']].append(d['estimatedBytes'])
    assert len(graphs) == 1
    medians = {mode: statistics.median(values) for mode, values in arms.items()}
    reduction = 1 - medians['current'] / medians['baseline']
    assert reduction >= .1
    assert reduction == r['cases'][6]['details']['reduction']
    return {'arms': arms, 'medianBytes': medians, 'reduction': reduction, 'requiredReduction': .1,
            'unknownSampleNodes': unknown, 'fullGraphSha256': next(iter(graphs)), 'scope': 'Sampled cumulative allocation, not retained memory or Workbench RSS.'}


def regression():
    for path, count in regressions:
        r = gate(path, 'PASS', count)
        assert r['failures'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    return {'originalReferenceCases': 14, 'currentPublicAdmissionCases': 6}


def lifecycle():
    path, audit_path, window_path = sys.argv[1:4]
    r = read(path)
    gate(path, r['status'], 2)
    a = read(audit_path)
    assert a['status'] == 'PASS' and len(a['cases']) == 5
    for p, h in a['hashes'].items():
        assert sha(p) == h
        bindings[p] = h
    gate(window_path, 'PASS', 1)
    raw = Path(r['cases'][0]['details']['receipt']).parent
    cycles = read(raw / 'cycles.json')
    assert len(cycles) == 30
    baseline_rss = cycles[0]['afterCloseTree']['rssBytes']
    growth = [(c['afterCloseTree']['rssBytes'] - baseline_rss) / 1048576 for c in cycles]
    bindings[audit_path] = sha(audit_path)
    return {'actualStatus': r['status'], 'cycles': 30, 'peakGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1],
            'over32MiBBoundaries': sum(g > 32 for g in growth), 'maxCloseMs': max(c['closeMs'] for c in cycles),
            'qualification': 'NOT_INFERRED_FROM_ALLOCATION_REDUCTION'}


check('exact-adopted-source-and-baseline-work', implementation)
check('six-independent-allocation-arms-and-full-value-parity', measured)
check('original-regressions-and-current-public-admission', regression)
check('current-original-lifecycle-and-real-window-result', lifecycle)
report = {'identity': spec['identity'], 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': cases, 'output': str(out)}, ensure_ascii=False))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
