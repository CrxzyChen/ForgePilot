"""Join exact Chromium display IDs to conservatively contained ETW Present calls."""
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-DISPLAY-PRESENT-BRIDGE.json'
BASE = ROOT / 'artifacts/engine-functional/r16-display-present-bridge'
BASE.mkdir(exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(name, value):
    (OUT / name).write_text(json.dumps(value, indent=2), encoding='utf8')


def pair_events(events):
    pending, poisoned, pairs, rejected = {}, set(), [], []
    for e in events:
        key = e['headerPid'], e['threadId']
        if key in poisoned:
            rejected.append({'index': e['index'], 'reason': 'QUARANTINED_THREAD'})
        elif e['id'] == 42:
            if key in pending:
                rejected.append({'index': e['index'], 'prior': pending.pop(key)['index'], 'reason': 'DUPLICATE_START'})
                poisoned.add(key)
            else:
                pending[key] = e
        elif key not in pending:
            rejected.append({'index': e['index'], 'reason': 'END_WITHOUT_START'})
        else:
            start = pending.pop(key)
            if int(e['timestamp']) < int(start['timestamp']):
                rejected.append({'index': e['index'], 'reason': 'REVERSED_TIME'})
            else:
                pairs.append((start, e))
    rejected.extend({'index': e['index'], 'reason': 'START_WITHOUT_END'} for e in pending.values())
    return pairs, rejected


def candidates(scope, pairs):
    # Inner interval valid for every sub-microsecond remainder allowed by the
    # exporter. This shrinks the scope rather than fitting an offset/tolerance.
    start_ticks = (scope['ts'] + 1) * 10
    end_ticks = (scope['ts'] + scope['dur']) * 10
    return [(s, e) for s, e in pairs if (s['headerPid'], s['threadId']) == (scope['pid'], scope['tid'])
            and start_ticks <= int(s['timestamp']) <= int(e['timestamp']) <= end_ticks]


contract = read(CONTRACT)
cases, bindings, state = [], {}, {}


def bind(path, expected=None):
    path = path.resolve()
    digest = sha(path)
    assert expected is None or digest == expected, str(path)
    bindings[str(path)] = digest


def inputs():
    clock_path, pipeline_path = [ROOT / contract[k] for k in ['clockReceipt', 'pipelineReceipt']]
    clock, pipeline = read(clock_path), read(pipeline_path)
    assert clock['status'] == pipeline['status'] == 'PASS'
    for path in [clock_path, pipeline_path, CONTRACT, Path(__file__), ROOT / contract['priorExploration']]:
        bind(path)
    for label, expected in clock['artifactHashes'].items():
        bind(Path(label), expected)
    raw = clock_path.parent / 'raw/gpu-events.json-lines'
    header = read(clock_path.parent / 'raw/native-result.json')
    data = base64.b64decode(header['headerBase64'])
    assert header['timestampMode'] == 'RAW_ORIGINAL_CLOCK'
    assert int.from_bytes(data[256:264], 'little') == 10000000 and int.from_bytes(data[272:276], 'little') == 1
    frame_path = Path(pipeline['frameRows']['path'])
    bind(frame_path, pipeline['frameRows']['sha256'])
    chrome = ROOT / pipeline['sourceRaw'] / 'trace.json'
    bind(chrome, pipeline['hashes'][str(chrome.relative_to(ROOT))])
    trace = read(chrome)
    assert trace['metadata']['clock-domain'] == 'WIN_QPC'
    source = ROOT / contract['sourceDirectory']
    bind(source / 'sources.json')
    for row in read(source / 'sources.json'):
        bind(source / row['file'], row['sha256'])
    deps = (source / 'chromium-DEPS.txt').read_text(encoding='utf8')
    export = (source / 'export_json.cc').read_text(encoding='utf8')
    assert '9c7ce42050379be8c24a270f395e00c7347965cb' in deps
    assert 'event["ts"] = static_cast<int64_t>(it.ts() / 1000);' in export
    assert 'event["dur"] = static_cast<int64_t>(duration_ns / 1000);' in export
    state.update(raw=raw, events=trace['traceEvents'], frames=read(frame_path), pipeline=pipeline)
    return {'qpcFrequency': 10000000, 'chromeClock': 'WIN_QPC', 'upstreamExporter': 'independent integer truncation',
            'originalNarrowScopeExploration': '550matched/50unmatched retained'}


def pairing():
    events = []
    for line in state['raw'].open(encoding='utf8'):
        e = json.loads(line)
        if e['provider'] == 'ca11c036-0102-4a2d-a6ad-f03cfed5d3c9' and e['headerPid'] == 33048 and e['id'] in [42, 43]:
            events.append(e)
    pairs, rejected = pair_events(events)
    write('owned-present-pairs.json', {'pairs': pairs, 'rejected': rejected})
    assert len(events) > 0 and len(events) == len(pairs) * 2 and not rejected, rejected
    for start, end in pairs:
        result = [p for p in end['properties'] if p['name'] == 'Result']
        assert len(result) == 1 and result[0]['inType'] == 8 and result[0]['bytes'] == 4
        assert int.from_bytes(base64.b64decode(result[0]['rawBase64']), 'little') == 0
    state['pairs'] = pairs
    return {'boundaryEvents': len(events), 'successfulPairs': len(pairs), 'rejected': rejected}


def associate():
    frames, events, pairs = state['frames'], state['events'], state['pairs']
    selected = [f for f in frames if f['boundary'] == 'inside' and f['reporter']['state'] == 'STATE_PRESENTED_ALL']
    rows, used = [], Counter()
    for f in selected:
        display_id = f['reporter']['display_trace_id']
        scope_indices = [i for i in f['displayEventIndices']
                         if events[i].get('ph') == 'X'
                         and events[i].get('args', {}).get('chrome_graphics_pipeline', {}).get('step') == 'STEP_BUFFER_SWAP_POST_SUBMIT'
                         and events[i]['args']['chrome_graphics_pipeline']['display_trace_id'] == display_id]
        row = {'frameSequence': f['reporter']['frame_sequence'], 'displayTraceId': display_id,
               'surfaceTraceId': f['reporter']['surface_frame_trace_id'], 'scopeIndices': scope_indices,
               'pairCandidates': [], 'status': 'UNRESOLVED'}
        if len(scope_indices) == 1:
            scope = events[scope_indices[0]]
            found = candidates(scope, pairs)
            row['scope'] = scope
            row['pairCandidates'] = [{'startEventIndex': s['index'], 'endEventIndex': e['index'],
                                      'startQpc': s['timestamp'], 'endQpc': e['timestamp'],
                                      'presentCallWallTicks': int(e['timestamp']) - int(s['timestamp'])} for s, e in found]
            if len(found) == 1:
                row['status'] = 'UNIQUE_CONSERVATIVE_CONTAINMENT'
                used[found[0][0]['index']] += 1
        rows.append(row)
    unassociated = [{'startEventIndex': s['index'], 'endEventIndex': e['index']} for s, e in pairs if s['index'] not in used]
    write('frame-present-associations.json', {'rows': rows, 'unassociatedPairs': unassociated,
                                            'originalFrameStates': Counter(f['reporter']['state'] for f in frames),
                                            'originalFrameBoundaries': Counter(f['boundary'] for f in frames)})
    assert selected and all(r['status'] == 'UNIQUE_CONSERVATIVE_CONTAINMENT' for r in rows), Counter(r['status'] for r in rows)
    assert len(used) == len(selected) and all(count == 1 for count in used.values()), 'NON_INJECTIVE_ASSOCIATION'
    assert len(selected) == state['pipeline']['completeStates']['STATE_PRESENTED_ALL']
    return {'associatedPresentedFrames': len(selected), 'distinctPresentPairs': len(used),
            'unassociatedPairsRetained': len(unassociated), 'minimumCompleteFrames': 600,
            'frameCountQualification': 'PASS' if len(selected) >= 600 else 'FAIL', 'gpuMainPassQualification': 'NOT_RUN'}


def adversarial():
    scope = {'pid': 1, 'tid': 2, 'ts': 100, 'dur': 20}
    def e(index, eid, stamp, pid=1):
        return {'index': index, 'id': eid, 'timestamp': str(stamp), 'headerPid': pid, 'threadId': 2}
    good = (e(0, 42, 1020), e(1, 43, 1190))
    assert len(candidates(scope, [good])) == 1
    assert candidates(scope, [(e(0, 42, 1009), good[1])]) == []
    assert candidates(scope, [(good[0], e(1, 43, 1201))]) == []
    assert candidates(scope, [(e(0, 42, 1020, 3), e(1, 43, 1190, 3))]) == []
    assert len(candidates(scope, [good, (e(2, 42, 1030), e(3, 43, 1180))])) == 2
    pairs, rejected = pair_events([e(0, 42, 1020), e(1, 42, 1030), e(2, 43, 1190)])
    assert pairs == [] and len(rejected) == 2
    pairs, rejected = pair_events([e(0, 42, 1190), e(1, 43, 1020)])
    assert pairs == [] and rejected[0]['reason'] == 'REVERSED_TIME'
    return {'vectors': 7, 'scope': 'Quantization boundaries, wrong process, ambiguity, duplicate start and reversed time'}


for name, action in zip(contract['cases'], [inputs, pairing, associate, adversarial]):
    try:
        cases.append({'id': name, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': type(error).__name__ + ': ' + str(error)})
for path, expected in bindings.items():
    if sha(Path(path)) != expected:
        cases.append({'id': 'immutable-inputs', 'status': 'FAIL', 'path': path})
status = 'PASS' if len(cases) == 4 and all(c['status'] == 'PASS' for c in cases) else 'FAIL'
write('result.json', {'identity': contract['identity'], 'status': status, 'qualification': 'NOT_RUN', 'cases': cases,
                     'hashes': bindings, 'artifactHashes': {str(p): sha(p) for p in OUT.iterdir() if p.is_file()},
                     'limits': contract['limits']})
print(json.dumps({'result': str(OUT / 'result.json'), 'status': status, 'cases': cases}))
raise SystemExit(status != 'PASS')
