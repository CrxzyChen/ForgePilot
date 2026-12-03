"""Pair direct Worker spans by containment and Tick; preserve failed windows."""
import hashlib
import json
import math
import pathlib
import sys

folder = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


gate, raw = read(gate_path), read(folder/'result.json')
trace, ledger = read(folder/'schedule-timeline.json'), read(folder/'ledger.json')
assert gate['status'] == raw['status'] == 'FAIL'
assert len(gate['failures']) == 1 and gate['skips'] == gate['changedInputs'] == []
assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert ledger['finalCount'] == 1
assert ledger['report']['status'] == ledger['report']['completionClock']['status'] == 'COMPLETE'
assert ledger['report']['omitted'] == ledger['report']['completionClock']['omitted'] == 0
last = raw['failedRuntime']['hostScheduleOverload']['tick']


def validate(t):
    assert t['capacity'] == 4096 and t['overwritten'] == 0 and t['frozenAtOverload']
    assert len(t['rows']) == t['seen']
    for i, r in enumerate(t['rows']):
        assert len(r) == 6 and all(math.isfinite(v) for v in r)
        assert r[0] == i and r[3] >= r[2] and str(r[1]) in t['kinds']
    assert t['rows'][-1][1] == 5 and t['rows'][-1][4] == last


validate(trace)
rows = trace['rows']
kind = lambda k: [r for r in rows if r[1] == k]


def one(items):
    assert len(items) == 1, len(items)
    return items[0]


def stats(values):
    a = sorted(values)
    return dict(count=len(a), p50=a[math.ceil(len(a)*.5)-1], p95=a[math.ceil(len(a)*.95)-1], maximum=a[-1])


pairs = []
for request in kind(10):
    tick = request[4]
    if tick < 2:
        continue
    dispatch = one([r for r in kind(16) if request[2] <= r[2] <= r[3] <= request[3]])
    ordinal = dispatch[4]
    write = one([r for r in kind(17) if r[4] == ordinal])
    parse = one([r for r in kind(15) if r[4] == ordinal])
    arrivals = sorted([r for r in kind(18) if r[4] == ordinal], key=lambda r:r[2])
    assert arrivals and dispatch[2] <= write[2] <= write[3] <= dispatch[3] <= arrivals[0][2]
    assert arrivals[-1][3] <= parse[2] <= parse[3] <= request[3]
    phase = {k:one([r for r in kind(k) if r[4] == tick]) for k in [11,12,13,14,7,8,4]}
    permit = one([r for r in kind(1) if r[4]+1 == tick and r[2] <= request[2] <= request[3] <= r[3]])
    assert request[3] <= phase[11][2] <= phase[11][3] <= phase[12][2] <= phase[12][3] <= phase[13][2]
    assert phase[13][3] <= phase[14][2] <= phase[14][3] <= phase[8][2] <= phase[8][3] <= phase[4][2] <= phase[4][3] <= permit[3]
    values = dict(requestMs=request[3]-request[2], writeToFirstArrivalMs=arrivals[0][2]-write[3], fragmentedArrivalMs=arrivals[-1][3]-arrivals[0][2], parseMs=parse[3]-parse[2],
                  projectionMs=phase[11][3]-phase[11][2], poseCompletionMs=phase[12][3]-phase[12][2], presentationMs=phase[13][3]-phase[13][2], replyPrepareMs=phase[14][3]-phase[14][2],
                  mainReplyMs=phase[8][3]-phase[8][2], publishMs=phase[4][3]-phase[4][2], permitMs=permit[3]-permit[2])
    assert all(v>=0 and math.isfinite(v) for v in values.values())
    pairs.append(dict(tick=tick, nativeOrdinal=ordinal, stdoutChunks=len(arrivals), **values))
assert [p['tick'] for p in pairs] == list(range(2,last+1))
controls = dict(missing=lambda t:t['rows'].pop(), overflow=lambda t:t.update(overwritten=1), unfrozen=lambda t:t.update(frozenAtOverload=False),
                nonfinite=lambda t:t['rows'][2].__setitem__(2,float('nan')), reversed=lambda t:t['rows'][2].__setitem__(3,t['rows'][2][2]-1))
for mutate in controls.values():
    bad=json.loads(json.dumps(trace));mutate(bad)
    try:validate(bad)
    except AssertionError:pass
    else:raise AssertionError('negative accepted')
hashes = {}
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
    assert sha(p)==h,p
    hashes[p]=h
for p in [__file__,gate_path,folder/'result.json',folder/'schedule-timeline.json',folder/'ledger.json','docs/development/contracts/N08-COLD-WORKER-STAGES.json']:
    hashes[str(p)]=sha(p)
summary={k:stats(p[k] for p in pairs) for k in pairs[0] if k.endswith('Ms')}
result=dict(identity='n08-cold-worker-stage-analysis/1',status='FAILED_COLD_WORKER_STAGES_ANALYZED',qualification='NOT_RUN',rows=trace['seen'],overwritten=trace['overwritten'],
            overload=raw['failedRuntime']['hostScheduleOverload'],pairs=pairs,summary=summary,negativeControls=list(controls),hashes=hashes,
            limitations=['Tick1 paused bootstrap excluded; every continuous Tick pairs with one request, ordinal, parse and original main permit.',
                         'Durations are elapsed wall spans, not CPU. Native wait includes native computation and OS transport; native cost tracing is required to separate them.',
                         'Worker duration subtraction stays within Worker clock. Main/Worker containment uses timeOrigin conversion only and is not hardware clock calibration.',
                         'Original collector failed before600Tick warmup; performance and full successful retirement assertions remain unachieved.'])
output=folder/'cold-worker-analysis.json'
with output.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps(dict(output=str(output),rows=trace['seen'],pairedTicks=len(pairs),summary=summary),ensure_ascii=True))
