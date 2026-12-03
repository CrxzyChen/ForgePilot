"""Analyze the owned native trace; a healthy diagnostic never clears a failed gate."""
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

ROOT = Path.cwd()
BASE = ROOT / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw_path = BASE / 'studio-engine-profile-prepared-xw4AjT/capture-o1YpiA/result.json'
contract = ROOT / 'docs/development/contracts/N08-POSE-DEPENDENCY-STAGES-PAUSE-FLUSH-RUN.json'
build_path = BASE / 'native-run-loop-stages-flush-build-aup5i0wg/result.json'
raw, build = read(raw_path), read(build_path)
hashes = {}

def bind(path, expected=None):
    path = Path(path).resolve()
    digest = sha(path)
    assert expected is None or digest == expected, str(path)
    hashes[str(path)] = digest

for path, digest in read(contract)['hashes'].items():
    bind(path, digest)
assert raw['status'] == 'PASS' and raw['sourcePreserved']
assert raw['exit'] == dict(code=0, signal=None)
assert raw['retirement'] == dict(checked=11, alive=[])
owners = raw['runningProcesses']['nativeIdentities']
assert len(owners) == 1 and owners[0]['args'][1:] == ['--run-loop']
native = next(p for p in build['binaries'] if p.endswith('game-runtime.exe'))
bind(native, build['binaries'][native])
bind(owners[0]['executable'], build['binaries'][native])
trace_path = build_path.parent / f"trace-{owners[0]['pid']}.json"
trace = read(trace_path)
assert trace['pid'] == owners[0]['pid'] and trace['reason'] == 'pause'
assert trace['version'] == 'n08-run-loop-stages/1'
rows = trace['rows']
assert len(rows) == trace['capacity'] == 4096
assert [r['ordinal'] for r in rows] == list(range(trace['count']-4095, trace['count']+1))
assert all(isinstance(r[k], int) and r[k] >= 0 for r in rows for k in ['wallNs', 'cpu100ns', 'cycles', 'tick', 'detail'])
for stage, count in Counter(r['stage'] for r in rows).items():
    assert trace['totals'][stage][0] >= count
    for index, key in enumerate(['wallNs', 'cpu100ns', 'cycles'], 1):
        assert trace['totals'][stage][index] >= sum(r[key] for r in rows if r['stage'] == stage)
assert 'overload' not in trace['totals']
# Use only complete tail ticks, dropping the initial partial tick and paused tail.
first_tick = next(r['tick'] for r in rows if r['stage'] == 'loop')
last_tick = max(r['tick'] for r in rows if r['stage'] == 'send')
tail = [r for r in rows if first_tick <= r['tick'] <= last_tick]
ledger_path = raw_path.parent / 'ledger.json'
ledger = read(ledger_path)['report']
assert ledger['status'] == 'COMPLETE' and ledger['closed'] and ledger['omitted'] == 0 and ledger['failure'] is None
commits = ledger['commits']
assert [c['tick'] for c in commits] == list(range(1, len(commits)+1))
assert [r['tick'] for r in tail if r['stage'] == 'execution'] == list(range(first_tick, last_tick+1))

def stats(values):
    values = sorted(values)
    assert values and all(math.isfinite(x) for x in values)
    return dict(count=len(values), mean=sum(values)/len(values), p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])

stages = {}
for stage in sorted(set(r['stage'] for r in tail)):
    cohort = [r for r in tail if r['stage'] == stage]
    stages[stage] = dict(wallMs=stats([r['wallNs']/1e6 for r in cohort]),
                         totalCpuMs=sum(r['cpu100ns']/1e4 for r in cohort),
                         totalCycles=sum(r['cycles'] for r in cohort))
execution = [r for r in tail if r['stage'] == 'execution']
residual = [r['wallNs']/1e6-commits[r['tick']]['simulationMs'] for r in execution]
waits = [r for r in tail if r['stage'] == 'wait']
frames = raw['draws']['frames']
assert len(frames) == 4200 and raw['draws']['failedDraws'] == 0
seconds = (frames[-1]['drawStartMs']-frames[599]['drawStartMs'])/1000
for p in [raw_path, ledger_path, trace_path, contract, build_path, Path(__file__)]:
    bind(p)
result = dict(identity='n08-run-loop-stages-analysis/1', status='DIAGNOSTIC_MEASURED_OVERLOAD_NOT_REPRODUCED',
    ticks=[first_tick, last_tick], completeTailTicks=len(execution), stages=stages,
    executionOutsideSimulationMs=stats(residual),
    waitRequestedMs=stats([r['detail']/1e6 for r in waits]),
    waitOvershootMs=stats([max(0, r['wallNs']-r['detail'])/1e6 for r in waits]),
    drawCallbacksPerSecond=3600/seconds,
    freshPicturesPerSecond=sum(not r['reusedPixels'] for r in frames[600:])/seconds,
    simulationHz=raw['measurement']['commitWindow']['commitsPerSecond'],
    qualification='NOT_RUN', ordinaryAdopted=False, originalOrdinaryFailureRetained=True,
    limits=['Healthy tail cannot explain the earlier 122.267635ms overload.',
            'Execution includes controller sampling and pose binary conversion; simulation residual is not just waiting.',
            'Stage intervals include observer overhead. Coarse CPU counters are aggregate observations only.',
            'Draw callbacks and fresh images are not OS scanout or physical input latency.'], hashes=hashes)
output = BASE / 'run-loop-stages-analysis.json'
assert not output.exists()
output.write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps({k:v for k,v in result.items() if k != 'hashes'}, indent=2))
