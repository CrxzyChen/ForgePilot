"""Read existing post-measurement ownership and exact process-tree samples."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT/'artifacts/engine-functional/r16-glyph-bitmap-owners'))
bindings, cases = {}, []


def bind(path, expected=None):
    path = ROOT/path
    with path.open('rb') as f:
        actual = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def closure(path):
    value = read(path)
    for name in ['hashes', 'artifactHashes']:
        for source, expected in value.get(name, {}).items():
            bind(source, expected)
    return value


def owners():
    analysis = closure('artifacts/engine-functional/r16-glyph-bitmap-owners/run-2j0ujwmf/result.json')
    assert analysis['status'] == 'PASS' and len(analysis['stages']) == 1
    stage = analysis['stages'][0]
    assert stage['cycles'] == 6
    raw = read(Path(stage['raw'])/'closed-renderer.heapsnapshot')
    meta, nodes, edges, strings = raw['snapshot']['meta'], raw['nodes'], raw['edges'], raw['strings']
    nf = {v: i for i, v in enumerate(meta['node_fields'])}
    ef = {v: i for i, v in enumerate(meta['edge_fields'])}
    ns, es = len(nf), len(ef)
    nt, et = meta['node_types'][nf['type']], meta['edge_types'][ef['type']]
    assert len(nodes) == raw['snapshot']['node_count']*ns
    assert len(edges) == raw['snapshot']['edge_count']*es
    counts, starts = Counter(), [0]
    for offset in range(0, len(nodes), ns):
        counts[(nt[nodes[offset+nf['type']]], strings[nodes[offset+nf['name']]])] += 1
        starts.append(starts[-1]+nodes[offset+nf['edge_count']]*es)
    assert starts[-1] == len(edges)
    names = ['AudioContext', 'OfflineAudioContext', 'AudioBuffer', 'AudioBufferSourceNode', 'ImageBitmap', 'OffscreenCanvas', 'OffscreenCanvasRenderingContext2D']
    assert all(counts[('native', name)] == 0 for name in names)
    assert counts[('native', 'CanvasRenderingContext2D')] == 1
    paths = read('artifacts/engine-functional/r16-glyph-bitmap-owners/run-2j0ujwmf/cycles-6-paths.json')
    contexts = [p for p in paths if p['candidate']['type'] == 'native' and p['candidate']['name'] == 'CanvasRenderingContext2D']
    assert len(contexts) == 1
    path = contexts[0]['pathFromSyntheticRoot']; previous = 0
    for row in path:
        target, edge = row['node'], row['incoming']
        offset = edge['edgeIndex']*es
        assert starts[previous] <= offset < starts[previous+1]
        assert et[edges[offset+ef['type']]] == edge['type'] != 'weak'
        assert edges[offset+ef['to_node']] == target['nodeIndex']*ns
        node = target['nodeIndex']*ns
        assert strings[nodes[node+nf['name']]] == target['name']
        assert nodes[node+nf['id']] == target['id']
        previous = target['nodeIndex']
    assert previous == contexts[0]['candidate']['nodeIndex']
    assert any(row['incoming']['name'] == 'ui2PixelObserver' for row in path)
    assert any(row['node']['name'] == '<canvas width="0" height="0">' for row in path)
    return {'nodes': raw['snapshot']['node_count'], 'edges': raw['snapshot']['edge_count'],
            'representedNativeCounts': {name: counts[('native', name)] for name in names},
            'remaining2DContext': {'count': 1, 'owner': 'window.ui2PixelObserver', 'canvas': [0, 0]},
            'limits': 'Terminal snapshot may collect GC and represents one six-cycle parent. Absence of native wrappers does not prove driver release or explain RSS.'}


def process_growth():
    gate = closure('artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-f1erZD/result.json')
    assert gate['status'] == 'FAIL' and [c['status'] for c in gate['cases']] == ['PASS', 'FAIL']
    cycles = read(Path(gate['cases'][0]['details']['receipt']).parent/'cycles.json')
    assert len(cycles) == 30
    root = cycles[0]['afterCloseTree']; warm = {(p['pid'], p['birthFileTime100ns']): p for p in root['processes']}
    summaries = []
    for c in cycles:
        tree = c['afterCloseTree']; assert tree['rootPid'] == root['rootPid'] and tree['rootBirth'] == root['rootBirth']
        assert all(p['status'] == 'MEASURED' for p in tree['processes'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        role = {p['pid']: p['type'] for p in c['afterClose']}
        seen, rows = set(), []
        for p in tree['processes']:
            identity = p['pid'], p['birthFileTime100ns']; seen.add(identity)
            before = warm.get(identity)
            rows.append({'pid': p['pid'], 'birth': p['birthFileTime100ns'], 'role': role.get(p['pid'], p['name']),
                         'status': 'SAME_BIRTH' if before else 'NEW_PROCESS',
                         'growthBytes': p['rssBytes']-(before['rssBytes'] if before else 0)})
        for identity, p in warm.items():
            if identity not in seen:
                rows.append({'pid': p['pid'], 'birth': p['birthFileTime100ns'], 'role': p['name'], 'status': 'RETIRED_PROCESS', 'growthBytes': -p['rssBytes']})
        assert sum(r['growthBytes'] for r in rows) == tree['rssBytes']-root['rssBytes']
        summaries.append({'cycle': c['cycle']+1, 'rssGrowthMiB': (tree['rssBytes']-root['rssBytes'])/1048576, 'processes': rows})
    peak = max(summaries, key=lambda row: row['rssGrowthMiB'])
    assert peak['cycle'] == 29 and peak['rssGrowthMiB'] == 116.921875
    report = {'cycles': summaries, 'peak': peak,
              'limits': 'RSS from exact original process-tree samples. Role labels from adjacent Electron metadata only; no cross-run subtraction or allocator attribution.'}
    (OUT/'process-growth.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
    bind(OUT/'process-growth.json')
    return {'peak': peak, 'originalBudgetMiB': 32, 'originalVerdict': 'FAIL'}


for name, fn in [('current-terminal-native-counts-and-actual-strong-observer-path', owners),
                 ('thirty-original-process-tree-samples-by-pid-and-birth', process_growth)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
bind(__file__)
result = {'identity': 'r16-glyph-bitmap-owners-evidence/1', 'status': 'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN'}
(OUT/'result.json').write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps({'status': result['status'], 'output': str(OUT/'result.json'), 'cases': cases}))
raise SystemExit(0 if result['status']=='PASS' else 1)
