"""Audit passive real-Workbench observations, never promote RSS qualification."""
import hashlib
import json
import sys
from pathlib import Path


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


receipt_path = Path(sys.argv[1])
receipt = read(receipt_path)
assert receipt['status'] == 'PASS' and receipt['changedInputs'] == []
assert len(receipt['cases']) == 1 and receipt['cases'][0]['status'] == 'PASS'
bindings = {**receipt['hashes'], **receipt['artifactHashes']}
for path, expected in bindings.items():
    assert sha(path) == expected, path
raw = Path(receipt['cases'][0]['details']['output'])
specialization = read(raw / 'specialization.json')
original = Path(specialization['original']).read_text(encoding='utf-8')
candidate = Path(specialization['candidate']).read_text(encoding='utf-8')
assert sha(specialization['original']) == specialization['originalSha256']
assert sha(specialization['candidate']) == specialization['candidateSha256']
reversed_source = candidate
for edit in reversed(specialization['edits']):
    assert reversed_source.count(edit['after']) == 1
    reversed_source = reversed_source.replace(edit['after'], edit['before'])
assert reversed_source == original, 'Original workload/assertions not exactly recovered'
assert not any(command in candidate for command in [
    'HeapProfiler.', 'collectGarbage', 'takeHeapSnapshot', 'Tracing.requestMemoryDump',
])
cycles = read(raw / 'cycles.json')
assert len(cycles) == 30
observations = read(raw / 'process-observations.json')
assert len(observations) == 61
for i, observation in enumerate(observations):
    assert observation['observation'] == i
    attempts = observation['attempts']
    assert 1 <= len(attempts) <= 3
    for j, attempt in enumerate(attempts):
        assert attempt['attempt'] == j
        record = read(raw / f'process-observation-{i}-{j}.json')
        assert record == {'observation': i, 'label': observation['label'], 'sample': attempt}
    assert not attempts[-1]['error']
    actual = json.loads(attempts[-1]['stdout'])
    expected = (read(raw / 'initial-process-tree.json') if i == 0 else
                cycles[(i - 1) // 2]['beforeCloseTree' if i % 2 else 'afterCloseTree'])
    assert actual == expected
root_birth = read(raw / 'initial-process-tree.json')['rootBirth']
renderer_identity = None
rows = []
for i, c in enumerate(cycles):
    assert c == read(raw / f'cycle-{i}.json')
    assert c['cycle'] == i and c['completedFrames'] == 120 and len(c['frames']) == 120
    assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
    assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
    assert c['audioReady']['resourceRequests'] == (i + 1) * 4
    assert c['audioReady']['wavHashes'] == (i + 1) * 8 and c['audioReady']['decodes'] == 4
    tree = c['afterCloseTree']
    assert tree['rootBirth'] == root_birth
    assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
    roles = {m['pid']: m['type'] for m in c['afterClose']}
    role_rss = {}
    for process in tree['processes']:
        role = roles.get(process['pid'], 'UNMAPPED:' + process['name'])
        role_rss[role] = role_rss.get(role, 0) + process['rssBytes']
        if role == 'Tab':
            identity = [process['pid'], process['birthFileTime100ns']]
            renderer_identity = renderer_identity or identity
            assert identity == renderer_identity
    assert sum(role_rss.values()) == tree['rssBytes']
    p = c['passiveRetention']
    weak = p['audioWeak']
    assert weak['created'] == {'context': i + 1, 'offline': 4, 'source': (i + 1) * 32,
                               'gain': (i + 1) * 32, 'pcm': 4}
    for kind, created in weak['created'].items():
        assert 0 <= weak['alive'][kind] <= created
        assert weak['collected'][kind] == created - weak['alive'][kind]
        assert 0 <= weak['finalized'][kind] <= weak['collected'][kind]
    assert weak['contextStates'].get('context:running', 0) == 0
    rows.append({'cycle': i + 1, 'closedDpi': c['liveTransitionDpi'],
                 'rssBytes': tree['rssBytes'], 'roleRssBytes': role_rss,
                 'mainHeap': p['mainHeap'], 'mainSpaces': p['mainSpaces'],
                 'rendererHeap': p['rendererHeap'], 'dom': p['dom'], 'audioWeak': weak})
for row in rows:
    row['growthMiB'] = (row['rssBytes'] - rows[0]['rssBytes']) / 1048576
    row['roleGrowthMiB'] = {role: (value - rows[0]['roleRssBytes'].get(role, 0)) / 1048576
                            for role, value in row['roleRssBytes'].items()}
peak = max(rows, key=lambda row: row['growthMiB'])
report = {
    'identity': 'r16-passive-workbench-retention-analysis/1',
    'status': 'OBSERVATIONS_VERIFIED_NOT_PERFORMANCE_ACCEPTANCE',
    'receipt': str(receipt_path), 'receiptSha256': sha(receipt_path),
    'checkedBindings': len(bindings), 'originalProbeRecoveredExactly': True,
    'rendererIdentity': renderer_identity, 'rootBirth': root_birth,
    'cycles': 30, 'frames': 3600, 'ticks': sum(c['committedTicks'] for c in cycles),
    'processObservations': len(observations),
    'processAttempts': sum(len(o['attempts']) for o in observations),
    'audioPairs': 960, 'nativeDecodes': 4, 'resourceRequests': 120, 'wavHashes': 240,
    'first': rows[0], 'peak': peak, 'last': rows[-1], 'rows': rows,
    'limits': [
        'Instrumentation changes allocation and scheduling. RSS below or above32MiB here does not replace the original qualification failure.',
        'Heap capacity/usage and external/native/process observations overlap; do not sum them into an exclusive RSS explanation.',
        'Collected weak references establish JS wrapper reclamation, not native allocation lifetime. Surviving recent wrappers need not be leaked.',
    ],
    'qualification': 'NOT_RUN',
}
output = raw / 'passive-retention-analysis.json'
output.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'analysis': str(output), 'checkedBindings': len(bindings),
                  'peakGrowthMiB': peak['growthMiB'], 'lastGrowthMiB': rows[-1]['growthMiB'],
                  'lastAudioWeak': rows[-1]['audioWeak']}))
