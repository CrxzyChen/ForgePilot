"""Ordinary before/after windows, with submission and authoritative clocks separate."""
import hashlib
import json
import math
from pathlib import Path
import sys

base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def stats(values):
    v=sorted(values);assert v and all(math.isfinite(x) and x>=0 for x in v)
    return dict(count=len(v),mean=sum(v)/len(v),p95=v[math.ceil(.95*len(v))-1],maximum=v[-1])
def measure(path):
    result=read(path/'window/result.json');smoke=read(path/'window/native-window.json')
    assert result['status']=='PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
    assert len(result['negativeControls'])==6 and len(result['cliControls'])==5 and result['summary']['processRetired']
    c=smoke['controllerWindowConstruction'];assert c['presentation']['outputs']==128
    assert c['passes']['mainSubmissions']==c['passes']['shadowSubmissions']==128*4200
    assert c['residentOutputsAfterClose']==0
    events=[json.loads(line) for line in (path/'window/stderr.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
    presents=[e for e in events if e.get('stage')=='present-submitted'];assert len(presents)==4200
    measured=presents[600:];duration=(presents[-1]['atMicros']-presents[599]['atMicros'])/1000
    fresh=sum(r['tick']!=presents[i+599]['tick'] for i,r in enumerate(measured))
    ledger=smoke['commitLedger']
    authoritative=dict(status='INVALID',ledgerStatus=ledger['status'],failure=ledger['failure'],omitted=ledger['omitted'],workerClosed=smoke['commitLedgerWorkerClosed'])
    if ledger['status']=='MEASURED' and not ledger['omitted'] and ledger['failure'] is None and smoke['commitLedgerWorkerClosed']:
        commits=ledger['commits'];assert len(commits)==ledger['afterTick']
        chosen=commits[600:];elapsed=(int(commits[-1]['completedAtNs'])-int(commits[599]['completedAtNs']))/1e6
        authoritative=dict(status='MEASURED',firstTick=601,lastTick=ledger['afterTick'],count=len(chosen),hz=len(chosen)*1000/elapsed,gapMs=stats([(int(r['completedAtNs'])-int(commits[i+599]['completedAtNs']))/1e6 for i,r in enumerate(chosen)]))
    return dict(cpuMs=stats([r['hostCompletePresentationMs'] for r in smoke['completeFrameTimings']['rows'][600:]]),
        gpuPassMs=stats([r['renderPassMs'] for r in smoke['gpuFrameTimings']['samples'][600:]]),
        presentCallsPerSecond=3600000/duration,newStatesPerSecond=fresh*1000/duration,presentIntervalMs=stats([(r['atMicros']-presents[i+599]['atMicros'])/1000 for i,r in enumerate(measured)]),
        authoritative=authoritative,
        adapter=smoke['staticMeshResources']['adapter'],presentMode=smoke['staticMeshResources']['presentMode'],cpuBudget='PASS' if stats([r['hostCompletePresentationMs'] for r in smoke['completeFrameTimings']['rows'][600:]])['p95']<=16.7 else 'FAIL')
before,after=measure(base/'before'),measure(base/'after')
assert before['adapter']==after['adapter'] and before['presentMode']==after['presentMode']
report=dict(identity='native-mesh-cache-comparison/1',status='MEASURED_NOT_FULL_QUALIFICATION',before=before,after=after,
    cpuMeanReductionPercent=(1-after['cpuMs']['mean']/before['cpuMs']['mean'])*100,
    cpuP95ReductionPercent=(1-after['cpuMs']['p95']/before['cpuMs']['p95'])*100,
    scope='Same content and1280x720 ordinary Release. Each4200presentations/600warmup. Commit intervals differ in duration because presentation throughput differs; fixed4200commit qualification remains separate. Submit events are not physical scanout.',
    hashes={str(base/side/'window'/name):sha(base/side/'window'/name) for side in ['before','after'] for name in ['result.json','native-window.json','stderr.txt']})
if any(r['authoritative']['status']=='INVALID' for r in [before,after]):
    report['status']='PRESENTATION_MEASURED_COMMIT_CLOCK_INVALID'
(base/'comparison.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report,indent=2))
