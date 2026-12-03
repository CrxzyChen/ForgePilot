"""Pair bounded native ordinals and committed ticks; never sum nested intervals."""
import hashlib
import json
import math
import pathlib
import sys
from collections import defaultdict

folder = pathlib.Path(sys.argv[1]).resolve()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
trace = load(folder / 'schedule-timeline.json')
raw = load(folder / 'result.json')
ledger = load(folder / 'ledger.json')['report']
prepared = load(folder.parent / 'prepared.json')
rows = trace['rows']
assert trace['capacity'] == 4096 and len(rows) == min(trace['seen'], 4096)
assert trace['overwritten'] == trace['seen'] - len(rows)
assert [r[0] for r in rows] == list(range(trace['overwritten'], trace['seen']))
assert all(len(r) == 6 and all(math.isfinite(v) for v in r) and r[3] >= r[2] for r in rows)
assert raw['status'] == 'FAIL' and trace['frozenAtOverload']
assert rows[-1][1] == 5 and rows[-1][4] == raw['failedRuntime']['hostScheduleOverload']['tick']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')

def stats(values):
    values = sorted(values)
    return dict(count=len(values), minimum=values[0], p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1], mean=sum(values)/len(values)) if values else None

by_kind = defaultdict(list)
for row in rows: by_kind[row[1]].append(row)
phases = {trace['kinds'][str(k)]: stats(r[3]-r[2] for r in values) for k, values in by_kind.items()}
def indexed(kind):
    result = {}
    for row in by_kind[kind]:
        assert row[4] not in result, (kind, row[4])
        result[row[4]] = row
    return result

dispatches, parses, writes = indexed(26), indexed(22), indexed(23)
stdout = defaultdict(list)
for row in by_kind[24]: stdout[row[4]].append(row)
simulations = {r['tick']: r['simulationMs'] for r in ledger['commits']}
tick_phases = {kind: indexed(kind) for kind in [12, 13, 14, 15, 10, 16, 17, 20, 4]}
pairs = []
for request in by_kind[13]:
    tick = request[4]
    candidates = [d for d in dispatches.values() if request[2] <= d[2] <= d[3] <= request[3]]
    assert len(candidates) == 1, (tick, candidates)
    dispatch = candidates[0]
    ordinal = dispatch[4]
    if ordinal not in writes or ordinal not in parses or not stdout[ordinal]: continue
    if not all(tick in group for group in tick_phases.values()): continue
    write, parse = writes[ordinal], parses[ordinal]
    chunks = sorted(stdout[ordinal], key=lambda r: r[2])
    phases_at_tick = {trace['kinds'][str(k)]: group[tick][3]-group[tick][2] for k, group in tick_phases.items()}
    pair = dict(tick=tick, nativeOrdinal=ordinal, requestMs=request[3]-request[2], simulationMs=simulations[tick],
                dispatchToWorkerWriteMs=write[2]-dispatch[2], writeToFirstStdoutMs=chunks[0][2]-write[3],
                firstToLastStdoutMs=chunks[-1][3]-chunks[0][2], lastStdoutToParseEndMs=parse[3]-chunks[-1][2],
                nativeParseMs=parse[3]-parse[2], stdoutChunks=len(chunks),
                workerReadyToMainReplyStartMs=tick_phases[17][tick][2]-tick_phases[20][tick][3],
                phases=phases_at_tick)
    # This residual includes native pose/encoding/serialization and pipe/OS
    # waiting; it is not a measurement of pose CPU or of a single native phase.
    pair['nativeGapOutsideSimulationMs'] = pair['writeToFirstStdoutMs'] - pair['simulationMs']
    assert all(v >= 0 for k, v in pair.items() if k.endswith('Ms')), pair
    pairs.append(pair)
assert len(pairs) > 100 and pairs[-1]['tick'] == raw['failedRuntime']['hostScheduleOverload']['tick']
assert [p['tick'] for p in pairs] == list(range(pairs[0]['tick'], pairs[-1]['tick']+1))
paired_stats = {key: stats(p[key] for p in pairs) for key in pairs[0] if key not in ['phases', 'tick', 'nativeOrdinal']}
clock = {r['tick']: int(r['completedAtNs']) for r in ledger['completionClock']['commits']}
first, last = pairs[0]['tick'], pairs[-1]['tick']
elapsed = (clock[last] - clock[first]) / 1e6
hashes = {}
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items():
    assert sha(p) == h, p
    hashes[p] = h
for p in [__file__, folder.parent / 'prepared.json', folder / 'schedule-timeline.json', folder / 'result.json',
          folder / 'ledger.json', 'docs/development/contracts/N08-DIRECT-WORKER-TIMELINE.json']:
    hashes[str(p)] = sha(p)
stage_stats = {}
for label, lower, upper in [('beforeDynamic', first, 120), ('moving', 122, 239), ('clipChange', 240, last)]:
    stage_stats[label] = {trace['kinds'][str(kind)]: stats(r[3]-r[2] for r in by_kind[kind]
                            if lower <= r[4] + (1 if kind == 1 else 0) <= upper)
                         for kind in [1,4,12,13,14,15,16,17,20]}
# This fixture executes exactly one manual startup Tick before continuous permits.
assert all(any(p['tick'] == r[4]+1 and r[2] <= tick_phases[13][p['tick']][2] <= r[3]
               for p in pairs) for r in by_kind[1] if first <= r[4]+1 <= last)
result = dict(identity='n08-direct-worker-timeline-analysis/1', status='PAIRED_RETAINED_DIAGNOSTIC', qualification='NOT_RUN',
              windowStatus=raw['status'], progress=raw['progress'], overload=raw['failedRuntime']['hostScheduleOverload'],
              coverage=dict(seen=trace['seen'], retained=len(rows), overwritten=trace['overwritten'], frozenAtOverload=trace['frozenAtOverload'],
                            pairedTicks=[first,last], pairs=len(pairs), nativeOrdinals=[pairs[0]['nativeOrdinal'],pairs[-1]['nativeOrdinal']]),
              phases=phases, pairedStats=paired_stats, stages=stage_stats, pairs=pairs, pulseGaps=by_kind[6],
              nativeCommitRate=dict(firstTick=first,lastTick=last,intervals=last-first,elapsedMs=elapsed,hertz=(last-first)*1000/elapsed),
              normalExit=raw['cleanupExit'], hashes=hashes,
              limitations=['All phase durations include scheduling effects; the native pipe interval is not pure CPU.',
                           'Worker clock conversion is same-host performance.timeOrigin, not independent OS calibration.',
                           f'The ring overwrote {trace["overwritten"]} prefix rows. Missing initial rows are not inferred; only complete paired ticks contribute paired statistics.',
                           'Nested pose decode/admission and main reply/render intervals overlap; they must not be summed.',
                           'Diagnostic observer cost and one failed window do not establish comparative improvement or full qualification.'])
path = folder / 'direct-worker-timeline-analysis.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(path), coverage=result['coverage'], pairedStats=paired_stats, nativeCommitRate=result['nativeCommitRate']), ensure_ascii=True))
