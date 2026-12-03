"""Validate pre-fix diagnostic provenance, workload and raw allocation/GC records."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


base = Path('artifacts/engine-functional/r16-main-residency-range')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
gate_path = Path('artifacts/engine-functional/R16/main-residency-range/run-vyiYKo/result.json')
gate = read(gate_path)
root = Path(gate['cases'][0]['details']['output'])
analysis_path = root / 'main-residency-analysis.json'
analysis = read(analysis_path)
fast = read('docs/testing/R16-REFERENCE-UTF8-FAST-HASH.json')
aliases = {Path(fast['source']).resolve(): Path(fast['snapshot']),
           Path('scripts/engine/analyze-r16-main-residency-range.ts').resolve(): base / 'analyzer-before-type-fix.ts'}
inputs = [Path(__file__), gate_path, analysis_path, Path('docs/testing/R16-MAIN-RESIDENCY-RANGE.json'),
          Path('docs/testing/R16-REFERENCE-UTF8-FAST-HASH.json'), *aliases.values()]
cases = []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as e:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(e)})


def closure():
    assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
    bindings = 0
    historical = []
    for report in [gate, analysis]:
        for path, digest in (report['hashes'] | report.get('artifactHashes', {})).items():
            p = Path(path)
            if sha(p) != digest:
                substitute = aliases.get(p.resolve())
                assert substitute and sha(substitute) == digest, path
                historical.append({'source': path, 'snapshot': str(substitute)})
            bindings += 1
    spec = read(root / 'specialization.json')
    assert sha(spec['original']) == spec['originalSha256']
    original = Path(spec['original']).read_text(encoding='utf8')
    candidate = Path(spec['candidate']).read_text(encoding='utf8')
    assert sha(spec['candidate']) == spec['candidateSha256']
    for edit in reversed(spec['edits']):
        assert candidate.count(edit['after']) == 1
        candidate = candidate.replace(edit['after'], edit['before'])
    assert candidate == original
    return {'bindings': bindings, 'historicalSourceMappings': historical, 'exactProbeReverse': True}


check('pre-fix-revision-closure-and-exact-original-probe-reversal', closure)


def workload():
    raw, cycles = read(root / 'workbench-result.json'), read(root / 'cycles.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == len(cycles) == 18
    assert not raw['errors'] and not [e for e in raw['consoleErrors'] if e['level'] >= 3]
    observations = read(root / 'process-observations.json')
    assert len(observations) == 37
    tokens, identities = set(), set()
    trees = {}
    for i, o in enumerate(observations):
        assert o['observation'] == i
        assert 1 <= len(o['attempts']) <= 3
        for j, attempt in enumerate(o['attempts']):
            assert attempt['attempt'] == j
            assert read(root / f'process-observation-{i}-{j}.json') == {'observation': i, 'label': o['label'], 'sample': attempt}
        assert all(a['error'] for a in o['attempts'][:-1]) and not o['attempts'][-1]['error']
        tree = json.loads(o['attempts'][-1]['stdout'])
        assert tree['status'] == 'MEASURED'
        assert sum(p['rssBytes'] for p in tree['processes']) == tree['rssBytes']
        identities.add((tree['rootPid'], tree['rootBirth']))
        trees[o['label']] = tree
    for i, c in enumerate(cycles):
        assert c == read(root / f'cycle-{i}.json') and c['cycle'] == i
        assert c['token'] not in tokens
        tokens.add(c['token'])
        assert len(c['frames']) == c['completedFrames'] == 120 and c['committedTicks'] >= 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        for j, f in enumerate(c['frames']):
            dpi = [1, 1.5, 2][(i + (j >= 60)) % 3]
            assert f['frame'] == j and f['dpi'] == dpi and f['physical'] == [200 * dpi, 24 * dpi]
        assert c['audioReady']['liveCursors'] == 32 and c['audioReady']['decodes'] == (i + 1) * 4
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        assert c['retiredObserver'] == {'width': 0, 'height': 0}
        for prefix in ['before', 'after']:
            assert c[prefix + 'CloseTree'] == trees[f'{prefix}-close-{i}']
    assert len(identities) == 1
    return {'cycles': 18, 'frames': 2160, 'ticks': sum(c['committedTicks'] for c in cycles),
            'audioPairs': 576, 'processBoundaries': 37}


check('all-original-per-cycle-observations-and-complete-raw-rows', workload)


def profiles():
    prior = 0
    sources = read(root / 'main-script-sources.json')
    captured = {r['scriptId']: r for r in sources['rows']}
    assert sources['requested'] == len(captured)
    summary = []
    for i, cycle in enumerate([5, 11, 17]):
        p = read(root / f'main-allocations-{cycle}.json')['reply']['profile']
        nodes = {}
        stack = [p['head']]
        while stack:
            n = stack.pop()
            assert n['id'] not in nodes and n['selfSize'] >= 0
            nodes[n['id']] = n
            stack.extend(n['children'])
            script_id = n['callFrame']['scriptId']
            if script_id != '0':
                assert script_id in captured
        row = analysis['profiles'][i]
        assert row['cycle'] == cycle and row['cumulativeTreeBytes'] == sum(n['selfSize'] for n in nodes.values())
        assert row['cumulativeSampleBytes'] == sum(s['size'] for s in p['samples'])
        assert row['windowBytes'] == sum(s['size'] for s in p['samples'] if s['ordinal'] > prior)
        assert row['windowBytes'] == sum(s['bytes'] for s in row['windowBySource'])
        assert row['cumulativeTreeBytes'] == sum(s['bytes'] for s in row['bySource'])
        assert row['unknownSamples'] == sum(s['nodeId'] not in nodes for s in p['samples'])
        assert len({s['ordinal'] for s in p['samples']}) == len(p['samples'])
        prior = max(s['ordinal'] for s in p['samples'])
        summary.append({'cycle': cycle, 'treeBytes': row['cumulativeTreeBytes'], 'windowBytes': row['windowBytes'], 'unknownSamples': row['unknownSamples']})
    for r in captured.values():
        if r['status'] == 'CAPTURED':
            p = root / r['file']
            assert sha(p) == r['sha256'] and p.stat().st_size == r['bytes']
    gc = read(root / 'natural-gc.json')
    assert gc['forced'] is False and gc['gcOverflow'] == 0 and len(gc['gcEvents']) == analysis['gcEvents']
    for row in analysis['heapAndGc']:
        current = read(root / f"main-spaces-{row['cycle']}.json")
        assert row['spaces'] == current['spaces'] and row['to'] == current['at']
        selected = [e for e in gc['gcEvents'] if row['from'] <= e['startTime'] <= row['to']]
        assert sum(k['count'] for k in row['gcKinds'].values()) == len(selected)
    return {'profiles': summary, 'capturedScripts': sum(r['status'] == 'CAPTURED' for r in captured.values()),
            'unavailableScripts': sum(r['status'] != 'CAPTURED' for r in captured.values()), 'naturalGcEvents': len(gc['gcEvents'])}


check('raw-profile-window-totals-source-bytes-and-natural-GC', profiles)
report = {'identity': 'r16-main-residency-range/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'scope': 'Pre UTF8-fast-hash diagnostic integrity only; no RSS or retained-leak proof.',
          'cases': cases, 'hashes': {str(p): sha(p) for p in inputs}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), 'status': report['status'], 'cases': cases}))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
