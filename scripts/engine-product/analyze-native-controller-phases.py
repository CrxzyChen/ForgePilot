"""Join private phase counters to complete owner ticks and authoritative receipts."""
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw_path, build_path = [Path(p).resolve() for p in sys.argv[1:3]]
raw, build = read(raw_path), read(build_path)
owner, = raw['runningProcesses']['nativeIdentities']
native = next(p for p in build['binaries'] if p.endswith('game-runtime.exe'))
assert sha(owner['executable']) == sha(native) == build['binaries'][native]
trace_path = build_path.parent / f"trace-{owner['pid']}.json"
trace = read(trace_path)
assert trace['pid'] == owner['pid'] and trace['reason'] in ['pause', 'overload']
assert raw['retirement'] == dict(checked=11, alive=[]) and raw['sourcePreserved']
ledger_path = raw_path.parent / 'ledger.json'
ledger = read(ledger_path)['report']
assert ledger['closed'] and ledger['failure'] is None and ledger['omitted'] == 0
commits = {c['tick']: c for c in ledger['commits']}
rows = trace['controllerPhases']
assert len(rows) <= 4096
groups = defaultdict(dict)
for row in rows:
    stage, tick, wall, cpu, cycles = row
    assert all(isinstance(v, int) and v >= 0 for v in row) and stage < 5
    assert stage not in groups[tick]
    groups[tick][stage] = row
executions = {r['tick']: r for r in trace['rows'] if r['stage'] == 'execution'}
ticks = sorted(t for t, g in groups.items() if len(g) == 5 and t in executions and t+1 in commits)
assert len(ticks) >= 600
assert ticks == list(range(ticks[0], ticks[-1]+1))

def stats(values):
    values = sorted(values)
    assert all(math.isfinite(x) for x in values)
    return dict(count=len(values), mean=sum(values)/len(values), p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])

names = ['preflight', 'advance', 'selection', 'pose', 'binary']
stages = {name: dict(wallMs=stats([groups[t][stage][2]/1e6 for t in ticks]),
                    totalCpuMs=sum(groups[t][stage][3]/1e4 for t in ticks),
                    totalCycles=sum(groups[t][stage][4] for t in ticks)) for stage, name in enumerate(names)}
residual = [executions[t]['wallNs']/1e6-sum(groups[t][s][2]/1e6 for s in range(5)) for t in ticks]
assert min(residual) >= 0
result = dict(identity='n08-native-controller-phases-analysis/1', status='MEASURED_DIAGNOSTIC',
              rawStatus=raw['status'], traceReason=trace['reason'], ticks=[ticks[0], ticks[-1]],
              phases=stages, uninstrumentedExecutionMs=stats(residual),
              advanceOutsideSimulationMs=stats([groups[t][1][2]/1e6-commits[t+1]['simulationMs'] for t in ticks]),
              qualification='NOT_RUN', ordinaryAdopted=False,
              limits=['Complete overlapping tail ticks only; elapsed includes probe overhead and OS scheduling.',
                      'Coarse thread CPU deltas are aggregate only. A healthy window cannot explain the prior overload.'],
              hashes={str(p):sha(p) for p in [raw_path, ledger_path, build_path, trace_path, Path(__file__).resolve()]})
output = raw_path.parent / 'native-controller-phases-analysis.json'
assert not output.exists()
output.write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps({k:v for k,v in result.items() if k != 'hashes'}, indent=2))
