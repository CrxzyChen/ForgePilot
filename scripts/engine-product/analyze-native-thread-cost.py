"""Join OS thread counters to the actual native ledger; preserve incomplete windows."""
from pathlib import Path
import hashlib, json, statistics, subprocess, sys

root = Path.cwd()
prepared_path, capture = map(lambda p: Path(p).resolve(), sys.argv[1:3])
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
prepared, raw = read(prepared_path), read(capture/'result.json')
hashes = {}
def bind(p):
    p = Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p
for group in ['sourceHashes','artifactHashes','projectHashes']:
    for p,h in prepared[group].items():
        assert sha(p) == h, p
        hashes[p] = h
for p in [prepared_path,capture/'result.json',capture/'ledger.json',capture/'native-thread-cost.json',
          Path(__file__).resolve(),root/'docs/development/contracts/N08-NATIVE-THREAD-COST.json']:
    bind(p)
assert prepared['threadCost'] == 'bounded60x120/1'
trace = read(capture/'native-thread-cost.json')
assert trace and trace['overflow'] == 0 and 0 < trace['bytes'] <= 65536
assert trace['bytes'] == len(trace['text'].encode('utf-8'))
records = [json.loads(line) for line in trace['text'].strip().splitlines()]
assert 1 <= len(records) <= 120
ledger = read(capture/'ledger.json')['report']
assert ledger['status'] == 'COMPLETE' and ledger['omitted'] == 0 and ledger['failure'] is None and ledger['closed']
clock = ledger['completionClock']
assert clock['status'] == 'COMPLETE' and clock['omitted'] == 0 and clock['failure'] is None
sim = {r['tick']:r['simulationMs'] for r in ledger['commits']}
times = {r['tick']:int(r['completedAtNs']) for r in clock['commits']}
blocks = []
for i, record in enumerate(records):
    assert record['version'] == 'native-thread-cost/1' and record['block'] == i
    row = record['row']
    assert len(row) == 10 and all(isinstance(n,int) and n >= 0 for n in row)
    a,b,n,aw,ac,ay,ew,ec,ey,sw = row
    assert (a,b,n) == (i*60+1,(i+1)*60,60)
    assert b <= ledger['afterTick']
    assert abs(sum(sim[t]*1e6 for t in range(a,b+1))-sw) <= 61
    assert aw >= sw
    blocks.append(dict(first=a,last=b,ticks=n,advanceWallMs=aw/1e6/n,
        advanceCpuMs=ac/1e4/n,advanceCycles=ay/n,encodeWallMs=ew/1e6/n,
        encodeCpuMs=ec/1e4/n,encodeCycles=ey/n,simulationWallMs=sw/1e6/n,
        advanceWallCpuResidualMs=aw/1e6/n-ac/1e4/n,
        commitGapMs=None if a==1 else (times[b]-times[a-1])/1e6/n))
def aggregate(selected):
    assert selected
    keys = [k for k in selected[0] if k not in ['first','last','ticks']]
    return dict(ticks=[selected[0]['first'],selected[-1]['last']],samples=sum(r['ticks'] for r in selected),
                **{k:statistics.mean(r[k] for r in selected) for k in keys})
warm = [b for b in blocks if b['first'] > 600]
assert len(warm) >= 2
groups = [aggregate(warm[i:i+5]) for i in range(0,len(warm),5)]
owners = [r for r in raw['runningProcesses']['processes'] if r['status'] == 'MEASURED']
assert any(r['pid'] == trace['nativePid'] for r in owners)
owner_path = capture/'thread-cost-owners.json'
owner_path.write_text(json.dumps(owners,indent=2),encoding='utf-8')
done = subprocess.run([sys.executable,str(root/'scripts/engine/r18-owned-process-snapshot.py'),'retirement',str(owner_path)],
                      capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
retirement_path = capture/'thread-cost-retirement.json'
retirement_path.write_bytes(done.stdout)
assert done.returncode == 0, done.stderr.decode('utf-8',errors='replace')
retirement = read(retirement_path)
assert retirement['alive'] == [], retirement
assert raw['exit' if raw['status'] == 'PASS' else 'cleanupExit'] == {'code':0,'signal':None}
bind(owner_path);bind(retirement_path)
result = dict(identity='n08-native-thread-cost-analysis/1',status='MEASURED_DIAGNOSTIC_NOT_QUALIFIED',
    productionChanged=False,qualification='NOT_RUN',windowStatus=raw['status'],commits=ledger['afterTick'],
    drawCallbacks=len(raw['partialDraws']['frames']) if 'partialDraws' in raw else raw.get('measurement',{}).get('drawCallbacks'),
    overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),traceBytes=trace['bytes'],
    recordedBlocks=len(blocks),recordedTicks=len(blocks)*60,unobservedFinalTicks=ledger['afterTick']-len(blocks)*60,
    warm=aggregate(warm),first600=aggregate(warm[:10]),last120=aggregate(warm[-2:]),
    segments=groups,blocks=blocks,retirement=retirement,hashes=hashes,
    limits=['GetThreadTimes reports accounting units, not per-phase precision; aggregate quantization retained.',
            'Wall-minus-CPU is an unattributed residual; not a context-switch, driver, GC or browser measurement.',
            'Raw cycles are never converted into time. CPU frequency effects remain unresolved.',
            'Counters cover advance plus pose and pose encoding; simulation wall is nested, not separately CPU-timed.',
            'Tracing overhead and incomplete final blocks remain explicit; this window cannot qualify ordinary60Hz.'])
path = capture/'thread-cost-analysis.json'
path.write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in result.items() if k not in ['blocks','hashes','retirement']}))
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
