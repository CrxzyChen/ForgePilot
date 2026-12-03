"""Partition observed renderer work; never assign unobserved time to the GPU."""
import copy
import hashlib
import json
import math
import pathlib
import subprocess
import sys

read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw = pathlib.Path(sys.argv[1]).resolve()
r = read(raw)
original = pathlib.Path('scripts/engine-product/analyze-current-presentation-queue.py').resolve()
namespace = {}
exec(compile(original.read_text(encoding='utf8').split('raw=pathlib.Path(sys.argv[1])')[0], str(original), 'exec'), namespace)
stats = namespace['stats']


def validate(record):
    assert record['receiverTraceIdentity'] == 'n08-input-renderer-blocks/1'
    assert record['rafClockPrecisionMs'] == 0.000001
    trace = record['presentationInputTrace']
    rows = trace['rows']
    assert trace['overflow'] == 0 and 0 < len(rows) <= 32768
    assert all(len(e) == 5 and all(isinstance(v, (float, int)) and math.isfinite(v) for v in e) for e in rows)
    assert all(e[0] in range(1, 24) for e in rows)
    assert all(b[1] >= a[1] for a, b in zip(rows, rows[1:]))
    active, seen, spans, raf = None, set(), [], []
    pairs = {22: (23, 'receiver'), 5: (6, 'draw'), 7: (8, 'preparation')}
    for e in rows:
        kind, at, serial, _, extra = e
        if kind in pairs:
            assert active is None, ('overlapping-work', active, e)
            if kind == 22:
                assert serial > 0 and int(serial) == serial and serial not in seen
                seen.add(serial)
            active = e
        elif kind in [23, 6, 8]:
            assert active is not None and pairs[active[0]][0] == kind
            if kind == 23:
                assert serial == active[2]
            spans.append(dict(kind=pairs[active[0]][1], start=active[1], end=at, durationMs=at-active[1], serial=active[2]))
            active = None
        elif kind == 17:
            assert 0 <= extra <= at + record['rafClockPrecisionMs']
            raf.append(dict(id=serial, suppliedAt=extra, enteredAt=at, offsetMs=at-extra))
    assert active is None and seen and raf
    return spans, raf


spans, raf = validate(r)
negative = []
def first(x, kind):
    return next(e for e in x['presentationInputTrace']['rows'] if e[0] == kind)

for name, corrupt in [
    ('missing-receiver-end', lambda x: x['presentationInputTrace']['rows'].remove(first(x, 23))),
    ('duplicate-receiver-serial', lambda x: [e.__setitem__(2, first(x, 22)[2]) for e in x['presentationInputTrace']['rows'] if e[0] in [22, 23]]),
    ('reversed-receiver', lambda x: first(x, 22).__setitem__(0, 23)),
    ('overlapping-receiver', lambda x: first(x, 23).__setitem__(0, 22)),
    ('future-raf', lambda x: first(x, 17).__setitem__(4, first(x, 17)[1]+1)),
    ('nonfinite-raf', lambda x: first(x, 17).__setitem__(4, float('nan'))),
    ('missing-raf', lambda x: first(x, 17).pop()),
    ('unknown-kind', lambda x: first(x, 17).__setitem__(0, 24)),
    ('overflow', lambda x: x['presentationInputTrace'].__setitem__('overflow', 1)),
]:
    broken = copy.deepcopy(r)
    corrupt(broken)
    try:
        validate(broken)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)

# Explicit projection preserves each original event byte-for-byte as JSON data.
# Run the unchanged original analyzer, including all fourteen corruption checks.
projected = copy.deepcopy(r)
projected['presentationInputTrace']['rows'] = [e for e in projected['presentationInputTrace']['rows'] if e[0] <= 21]
projected['diagnosticTraceProjection'] = dict(source=str(raw), sha256=sha(raw), removedKinds=[22, 23])
folder = raw.parent / 'original-event-projection'
folder.mkdir()
projection = folder / 'result.json'
projection.write_text(json.dumps(projected) + '\n', encoding='utf8')
subprocess.run([sys.executable, str(original), str(projection)], check=True, stdout=subprocess.DEVNULL)
original_analysis = folder / 'current-presentation-queue-analysis.json'
previous = read(original_analysis)
assert len(previous['negativeControls']) == 6 and len(previous['queueNegativeControls']) == 8


def partition(start, end):
    assert end >= start
    occupied = {kind: sum(max(0, min(end, s['end'])-max(start, s['start'])) for s in spans if s['kind'] == kind) for kind in ['receiver', 'draw', 'preparation']}
    remainder = end-start-sum(occupied.values())
    assert remainder >= -1e-8
    return dict(totalMs=end-start, **occupied, unobservedMs=remainder)


cohort = []
for old, times in zip(previous['cohort'], r['inputRendererTimes']):
    commit = next(e[1] for e in r['presentationInputTrace']['rows'] if e[0] == 9 and e[4] == old['inputSequence'])
    publication = next(e[1] for e in r['presentationInputTrace']['rows'] if e[0] == 14 and e[1] >= commit and e[3] >= old['commitTick'])
    cohort.append(dict(**old, beforeCommit=partition(times['started'], commit), afterCommit=partition(commit, publication)))
tasks = []
for task in previous['queue']['finished']:
    if task['kind'] == 'task' and task['terminal'] == 'entered':
        due = task['queuedAt']+task['requestedDelayMs']
        # Early timer entry is recorded, not made into a negative waiting interval.
        tasks.append(dict(**task, enteredBeforeRequestedMs=max(0, due-task['terminalAt']), beyondRequested=partition(min(due, task['terminalAt']), task['terminalAt'])))
summary = dict(
    original=previous['summary'],
    observedCallbacks={k: stats([s['durationMs'] for s in spans if s['kind'] == k]) for k in ['receiver', 'draw', 'preparation']},
    inputIntervals={phase: {key: stats([v[phase][key] for v in cohort]) for key in cohort[0][phase]} for phase in ['beforeCommit', 'afterCommit']},
    taskIntervals={str(delay): {key: stats([v['beyondRequested'][key] for v in tasks if v['requestedDelayMs'] == delay]) for key in tasks[0]['beyondRequested']} for delay in [0, 4]},
    rafSuppliedTimestampOffsetMs=stats([v['offsetMs'] for v in raf]),
    negativeRafOffsets=[v for v in raf if v['offsetMs'] < 0],
    tailInputs=[v for v in cohort if v['upperBoundMs'] > 100],
)
paths = [raw, pathlib.Path(__file__).resolve(), original, projection, original_analysis,
         pathlib.Path('docs/development/contracts/N08-INPUT-RENDERER-BLOCKS.json'),
         pathlib.Path('docs/development/contracts/N08-INPUT-RENDERER-RAF-PRECISION.json')]
report = dict(identity='n08-input-renderer-blocks-analysis/1', status='FULL120_OBSERVED_WORK_PARTITIONED', qualification='NOT_RUN', summary=summary, cohort=cohort, tasks=tasks, receiverSpans=[s for s in spans if s['kind'] == 'receiver'], raf=raf, negativeControls=negative, originalNegativeControls=previous['negativeControls']+previous['queueNegativeControls'], hashes={str(p): sha(p) for p in paths}, limitations=[
    'Observed spans contain synchronous JavaScript and driver calls, not pure JavaScript CPU time. Unobserved remainder is not assigned to GPU or compositor.',
    'RAF supplied timestamp offset is not hardware missed-vsync or physical presentation latency. Raw negative precision offsets are retained.',
    'Input commit event observes renderer store admission, not native authoritative commit. Publication event is draw submission; PNG upper bound includes observation.',
    'Instrumentation and original workloads remain; diagnostic result is not ordinary-path performance qualification.',
])
out = raw.parent / 'input-renderer-blocks-analysis.json'
assert not out.exists()
out.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out), summary={k: v for k, v in summary.items() if k != 'tailInputs'}, tailCount=len(summary['tailInputs']), negativeControls=negative)))
