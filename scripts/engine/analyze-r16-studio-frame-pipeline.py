"""Read-only, exact-integer reconstruction of Chromium compositor frame records.

This reports pipeline wall latency, not exclusive CPU or GPU main-pass time.
Raw event indices and all boundary/unmatched records remain addressable.
"""
import collections
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def stats(values):
    values = sorted(values)
    return {'samples': len(values), 'meanMs': sum(values) / len(values),
            'p95NearestRankMs': values[math.ceil(len(values) * .95) - 1],
            'minimumMs': values[0], 'maximumMs': values[-1]} if values else {'samples': 0}


root = Path(sys.argv[1])
result = read(root / 'result.json')
trace_path = root / 'trace.json'
events = read(trace_path)['traceEvents']
renderer = next(m['pid'] for m in result['metrics'] if m['type'] == 'Tab')
marks = {}
for name in ('r16-measured-start', 'r16-measured-end'):
    matches = [e for e in events if e['name'] == name and e['pid'] == renderer]
    assert len(matches) == 1, name
    marks[name] = matches[0]['ts']
lo, hi = marks.values()
assert hi > lo
base = Path('artifacts/engine-functional/r16-studio-frame-pipeline')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))

# Chromium reuses local async track IDs; only simultaneous active records
# share a pairing slot. Preserve original order for equal timestamps.
active, pairs, unmatched, collisions = {}, [], [], []
for index, e in sorted(enumerate(events), key=lambda x: (x[1].get('ts', -1), x[0])):
    if e['name'] != 'PipelineReporter' or e['ph'] not in ('b', 'e'):
        continue
    key = (e['pid'], e.get('scope'), json.dumps(e.get('id2', e.get('id')), sort_keys=True))
    if e['ph'] == 'b':
        if key in active:
            collisions.append({'previous': active[key], 'next': index})
        active[key] = index
    elif key not in active:
        unmatched.append({'phase': 'e', 'index': index})
    else:
        begin = active.pop(key)
        pairs.append((begin, index))
unmatched.extend({'phase': 'b', 'index': i} for i in active.values())

draws = collections.defaultdict(list)
surfaces, displays = collections.defaultdict(list), collections.defaultdict(list)
for index, e in enumerate(events):
    if e['name'] == 'DrawFrame':
        a = e['args']
        draws[(e['pid'], a['layerTreeId'], a['frameSeqId'])].append(index)
    a = e.get('args', {}).get('chrome_graphics_pipeline')
    if a:
        if 'surface_frame_trace_id' in a:
            surfaces[a['surface_frame_trace_id']].append(index)
        if 'display_trace_id' in a:
            displays[a['display_trace_id']].append(index)

rows = []
for begin, end in pairs:
    b, e = events[begin], events[end]
    if b['pid'] != renderer or e['ts'] < lo or b['ts'] > hi:
        continue
    f = b['args']['frame_reporter']
    boundary = ('inside' if lo <= b['ts'] and e['ts'] <= hi else
                'crosses-both' if b['ts'] < lo and e['ts'] > hi else
                'crosses-start' if b['ts'] < lo else 'crosses-end')
    draw = draws[(renderer, f['layer_tree_host_id'], f['frame_sequence'])]
    surface = surfaces.get(f.get('surface_frame_trace_id'), [])
    display = displays.get(f.get('display_trace_id'), [])
    aggregation = [i for i in display if
                   events[i]['args']['chrome_graphics_pipeline']['step'] == 'STEP_SURFACE_AGGREGATION' and
                   f.get('surface_frame_trace_id') in events[i]['args']['chrome_graphics_pipeline'].get('aggregated_surface_frame_trace_ids', [])]
    rows.append({'beginEventIndex': begin, 'endEventIndex': end,
                 'beginUs': b['ts'], 'endUs': e['ts'], 'latencyMs': (e['ts'] - b['ts']) / 1000,
                 'boundary': boundary, 'reporter': f, 'drawEventIndices': draw,
                 'surfaceEventIndices': surface, 'displayEventIndices': display,
                 'matchingAggregationEventIndices': aggregation})

inside = [r for r in rows if r['boundary'] == 'inside']
presented = [r for r in inside if r['reporter']['state'] == 'STATE_PRESENTED_ALL']
joins = collections.Counter()
for r in presented:
    joins['oneDraw' if len(r['drawEventIndices']) == 1 else 'nonUniqueOrMissingDraw'] += 1
    joins['aggregationWithSameSurfaceAndDisplay' if r['matchingAggregationEventIndices'] else 'missingAggregation'] += 1
    steps = {events[i]['args']['chrome_graphics_pipeline']['step'] for i in r['surfaceEventIndices']}
    for step in ('STEP_RECEIVE_BEGIN_FRAME', 'STEP_SUBMIT_COMPOSITOR_FRAME', 'STEP_RECEIVE_COMPOSITOR_FRAME'):
        joins[step + ('_present' if step in steps else '_missing')] += 1

measured_unmatched = [r for r in unmatched if events[r['index']]['pid'] == renderer and lo <= events[r['index']]['ts'] <= hi]
checks = [
    {'id': 'raw-trace-no-reported-data-loss', 'pass': result['traceComplete']['dataLossOccurred'] is False},
    {'id': 'reused-async-track-ids-pair-without-collision', 'pass': not collisions},
    {'id': 'no-unpaired-renderer-reporter-in-measured-bracket', 'pass': not measured_unmatched},
    {'id': 'complete-presented-pipelines-join-draw-and-viz-by-exact-ids',
     'pass': bool(presented) and all(len(r['drawEventIndices']) == 1 and r['matchingAggregationEventIndices'] for r in presented)},
]
report = {
    'identity': 'r16-studio-frame-pipeline/1', 'status': 'PASS' if all(c['pass'] for c in checks) else 'FAIL',
    'qualification': 'NOT_RUN', 'sourceRaw': str(root), 'rendererPid': renderer, 'markersUs': marks,
    'cases': [{'id': c['id'], 'status': 'PASS' if c['pass'] else 'FAIL'} for c in checks],
    'allTraceReporterPairs': len(pairs), 'collisions': collisions, 'unmatched': unmatched,
    'measuredUnmatched': measured_unmatched,
    'boundaries': dict(collections.Counter(r['boundary'] for r in rows)),
    'completeStates': dict(collections.Counter(r['reporter']['state'] for r in inside)),
    'presentedJoins': dict(joins),
    'presentedPipelineWallLatency': stats([r['latencyMs'] for r in presented]),
    'limits': 'PipelineReporter wall latency begins at BeginFrame time and ends at reported presentation. It includes scheduling and display waiting; it is not exclusive CPU frame processing or GPU main-pass duration. All marker-crossing records are retained separately, not silently included in a complete-frame sample. Single instrumented DPR1 run does not qualify frozen 600frames x3/DPI or 60Hz Tick rate. GPU-device scopes remain unbound to full main pass; CPU and GPU budgets NOT_RUN.',
    'references': ['https://raw.githubusercontent.com/chromium/chromium/152.0.7977.65/cc/metrics/compositor_frame_reporter.cc'],
    'hashes': {str(p): sha(p) for p in [Path(__file__), trace_path, root / 'result.json']},
}
(out / 'frames.json').write_text(json.dumps(rows, indent=2), encoding='utf8')
report['frameRows'] = {'path': str(out / 'frames.json'), 'sha256': sha(out / 'frames.json')}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), **report}))
sys.exit(0 if report['status'] == 'PASS' else 1)
