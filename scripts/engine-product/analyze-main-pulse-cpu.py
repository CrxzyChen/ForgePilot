"""Attribute retained pulse intervals without calling process CPU main-thread CPU."""
import hashlib
import json
import math
import pathlib
import sys

load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
gate_path, raw_path = map(pathlib.Path, sys.argv[1:])
gate, raw = load(gate_path), load(raw_path)
assert gate['changedInputs'] == gate['skips'] == []
assert len(gate['cases']) == 1 and gate['status'] == gate['cases'][0]['status'] == raw['status']
hashes = {}
def bind(path, expected=None):
    actual = sha(path)
    assert expected is None or expected == actual, path
    hashes[str(path)] = actual
for p, h in {**gate['hashes'], **gate['artifactHashes']}.items(): bind(p, h)
folder = raw_path.parent
prepared_path = folder.parent / 'prepared.json'
prepared = load(prepared_path)
assert prepared['profile']['mainPulseCpu'] == 'fixed512scalar-rolling-ring'
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items(): bind(p, h)
pulse_path, schedule_path = folder / 'main-pulse-cpu.json', folder / 'schedule-timeline.json'
pulse, schedule = load(pulse_path), load(schedule_path)
assert pulse['timeOrigin'] == schedule['timeOrigin']
assert pulse['capacity'] == 512 and len(pulse['rows']) == min(pulse['seen'], 512)
assert pulse['overwritten'] == max(0, pulse['seen'] - 512)
assert [r[0] for r in pulse['rows']] == list(range(pulse['overwritten'], pulse['seen']))
assert len(schedule['rows']) == min(schedule['seen'], schedule['capacity'])
assert [r[0] for r in schedule['rows']] == list(range(schedule['overwritten'], schedule['seen']))
for row in pulse['rows']:
    assert len(row) == 8 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in row)
    assert row[2] >= row[1] and all(v >= 0 for v in row[3:])
for a, b in zip(pulse['rows'], pulse['rows'][1:]): assert a[2] == b[1]
overload = raw.get('failedRuntime', {}).get('hostScheduleOverload')
if overload:
    assert pulse['frozenAtOverload']
    marker = next(row for row in schedule['rows'] if row[1] == 5)
    assert abs(pulse['rows'][-1][2] - marker[3]) < 2
else: assert not pulse['frozenAtOverload']
exit_result = raw.get('exit') if raw['status'] == 'PASS' else raw.get('cleanupExit')
assert exit_result == dict(code=0, signal=None) and not raw.get('forcedCleanup')
ledger = load(folder / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits'])
active = [row for row in pulse['rows'] if row[7] >= 2]
assert active
def stats(values):
    ordered = sorted(values)
    return dict(count=len(values), p50=ordered[math.ceil(len(values) * .5) - 1], p95=ordered[math.ceil(len(values) * .95) - 1], maximum=ordered[-1], total=sum(values))
def interval(row):
    start, end = row[1:3]
    return dict(ordinal=row[0], startMs=start, endMs=end, wallMs=end-start, processCpuMs=(row[3]+row[4])/1000,
                userMs=row[3]/1000, systemMs=row[4]/1000, eventLoopActiveMs=row[5], eventLoopIdleMs=row[6], lastPublishedTick=row[7],
                overlappingSchedule=[dict(kind=schedule['kinds'][str(item[1])], id=item[4], startMs=item[2], endMs=item[3]) for item in schedule['rows'] if item[1] != 6 and item[2] < end and item[3] > start])
for path in [__file__, gate_path, raw_path, prepared_path, pulse_path, schedule_path, folder / 'ledger.json', 'docs/development/contracts/N08-MAIN-PULSE-CPU.json']:
    bind(path)
result = dict(identity='n08-main-pulse-cpu-analysis/1', status='RETAINED_INTERVALS_COLLECTED_NOT_CAUSALLY_QUALIFIED', qualification='NOT_RUN',
              gate=str(gate_path), raw=str(raw_path), windowStatus=raw['status'], overload=overload, commits=len(ledger['commits']),
              coverage=dict(pulseSeen=pulse['seen'], pulseRetained=len(pulse['rows']), pulseOverwritten=pulse['overwritten'],
                            scheduleSeen=schedule['seen'], scheduleRetained=len(schedule['rows']), scheduleOverwritten=schedule['overwritten'], frozenAtOverload=pulse['frozenAtOverload']),
              activeStats=dict(wallMs=stats([r[2]-r[1] for r in active]), processCpuMs=stats([(r[3]+r[4])/1000 for r in active]),
                               eventLoopActiveMs=stats([r[5] for r in active]), eventLoopIdleMs=stats([r[6] for r in active])),
              longIntervals=[interval(row) for row in active if row[2]-row[1] > 25], finalIntervals=[interval(row) for row in active[-8:]],
              normalExit=exit_result, hashes=hashes,
              limitations=['CPU is cumulative process user+system time including auxiliary threads and OS accounting quantization; never assign it exclusively to the main thread.',
                           'Node event-loop active/idle spans native scheduling and wait bookkeeping; neither these deltas nor overlapping async phases identify a unique OS/Electron cause.',
                           'Fixed rolling rings retain only declared coverage. Diagnostic overhead and any runtime overload remain; no frame/latency/performance qualification.'])
path = folder / 'main-pulse-cpu-analysis.json'
with path.open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(path=str(path), windowStatus=raw['status'], overload=overload, coverage=result['coverage'], stats=result['activeStats'], longIntervals=result['longIntervals']), ensure_ascii=True))
