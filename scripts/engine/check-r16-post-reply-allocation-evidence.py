"""Audit current two-process allocation diagnostics, not lifecycle qualification."""
import hashlib
import json
import pathlib
import sys
import tempfile
import traceback

root = pathlib.Path(__file__).resolve().parents[2]
receipt_path = pathlib.Path(sys.argv[1])
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
r = read(receipt_path)
raw = pathlib.Path(r['cases'][0]['details']['output'])
analysis_path = raw / 'post-reply-allocation-analysis.json'
a = read(analysis_path)
out = pathlib.Path(tempfile.mkdtemp(prefix='evidence-', dir=root / 'artifacts/engine-functional/r16-post-reply-allocation'))
bindings, cases = {}, []


def check(name, run):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': run()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error), 'traceback': traceback.format_exc()})


def verify_bindings():
    assert r['status'] == 'PASS' and len(r['cases']) == 1
    assert r['failures'] == r['skips'] == r['changedInputs'] == []
    assert a['status'] == 'ANALYZED' and a['qualification'] == 'NOT_RUN'
    for report in [r, a]:
        for path, expected in {**report['hashes'], **report.get('artifactHashes', {})}.items():
            assert sha(path) == expected, path
            bindings[path] = expected
    for path in [str(receipt_path), str(analysis_path), str(pathlib.Path(__file__))]:
        bindings[path] = sha(path)
    return {'bindings': len(bindings)}


def workload():
    manifest = read(raw / 'specialization.json')
    assert sha(manifest['original']) == manifest['originalSha256']
    assert sha(manifest['candidate']) == manifest['candidateSha256']
    text = (root / manifest['candidate']).read_text(encoding='utf8')
    for edit in reversed(manifest['edits']):
        assert text.count(edit['after']) == 1
        text = text.replace(edit['after'], edit['before'])
    assert text == (root / manifest['original']).read_text(encoding='utf8')
    assert read(raw / 'build.json')['exit'] == 0
    assert read(raw / 'process.json')['exit'] == 0
    reconstructed = read(raw / 'reconstruction.json')
    assert reconstructed['afterChildExit'] and reconstructed['cycles'] == 6 and reconstructed['observations'] == 13
    cycles = read(raw / 'cycles.json')
    assert len(cycles) == 6
    parent = cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth']
    ticks = captures = 0
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] >= 120
        assert c['audioReady']['starts'] == c['audioClosed']['stops'] == 32 * (i + 1)
        assert c['audioReady']['decodes'] == c['audioClosed']['decodes'] == 4 * (i + 1)
        assert c['audioReady']['liveCursors'] == 32
        assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
        for tree in [c['beforeCloseTree'], c['afterCloseTree']]:
            assert (tree['rootPid'], tree['rootBirth']) == parent
            assert all(p['status'] == 'MEASURED' for p in tree['processes'])
            assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        assert sha(raw / f'cycle-{i}-last-row.png') == c['frames'][-1]['captureSha256']
        ticks += c['committedTicks']
        captures += sum(len(f['captures']) for f in c['frames'])
    return {'cycles': 6, 'distinctFrames': 720, 'captureAttempts': captures, 'committedTicks': ticks, 'audioStartStopPairs': 192,
            'parent': parent, 'originalProbeRecoveredExactly': True}


def allocation():
    results = []
    for role in ['main', 'renderer']:
        profile = read(raw / (role + '-allocations-5.json'))['reply']['profile']
        nodes = {}
        def visit(node):
            assert node['id'] not in nodes
            nodes[node['id']] = node
            for child in node.get('children', []):
                visit(child)
        visit(profile['head'])
        unknown = [s for s in profile['samples'] if s['nodeId'] not in nodes]
        measured = next(p for p in a['profiles'] if p['role'] == role)
        assert measured['cumulativeTreeBytes'] == sum(n['selfSize'] for n in nodes.values())
        assert measured['cumulativeSampleBytes'] == sum(s['size'] for s in profile['samples'])
        assert measured['unknownSamples'] == len(unknown)
        assert measured['unknownBytes'] == sum(s['size'] for s in unknown)
        sources = read(raw / (role + '-script-sources.json'))
        for row in sources['rows']:
            if row['status'] == 'CAPTURED':
                assert sha(raw / row['file']) == row['sha256']
        results.append({'role': role, 'treeBytes': measured['cumulativeTreeBytes'], 'samples': len(profile['samples']),
                        'unknownSamples': len(unknown), 'scripts': len(sources['rows']),
                        'unavailableScripts': sum(row['status'] != 'CAPTURED' for row in sources['rows'])})
    gc = read(raw / 'natural-gc.json')
    assert gc['forced'] is False and gc['gcOverflow'] == 0
    assert a['gcEvents'] == len(gc['gcEvents'])
    return {'profiles': results, 'mainNaturalGcEvents': len(gc['gcEvents']), 'scope': 'Cumulative sampled allocation; no retained-memory or causal RSS claim.'}


check('current-build-inputs-and-analysis-bindings', verify_bindings)
check('exact-probe-transformation-and-original-per-cycle-workload', workload)
check('raw-profiles-sources-and-unattributed-samples', allocation)
report = {'identity': 'r16-post-reply-allocation/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': cases, 'output': str(out)}, ensure_ascii=False))
raise SystemExit(0 if report['status'] == 'PASS' else 1)
