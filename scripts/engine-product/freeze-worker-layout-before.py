"""Bind completed causal traces and freeze the private transport change inputs."""
import hashlib
import json
import math
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
read = lambda p: pathlib.Path(p).read_text(encoding='utf8')
load = lambda p: json.loads(read(p))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
out = pathlib.Path(tempfile.mkdtemp(prefix='worker-layout-before-', dir=root/'artifacts/engine-product/N08'))
hashes = {}
def bind(p, expected=None):
    actual = sha(p)
    assert expected is None or actual == expected, p
    hashes[str(p)] = actual
def stats(values):
    values = sorted(values)
    return dict(samples=len(values), p50Ms=values[(len(values)-1)//2], p95Ms=values[math.ceil(len(values)*.95)-1], maxMs=values[-1])
windows = []
for prepared_id, capture_id, gate_id in [('ZpT7Q4','R7ajdH','a3nNjx'), ('h5Fn8o','4O1jJC','sd1BNz')]:
    base = root/'artifacts/engine-product/N08'/('studio-engine-profile-prepared-'+prepared_id)
    capture = base/('capture-'+capture_id)
    gate_path = root/'artifacts/engine-functional/N08/studio-engine-profile-window'/('run-'+gate_id)/'result.json'
    gate = load(gate_path)
    assert gate['status']=='FAIL' and len(gate['cases'])==len(gate['failures'])==1
    assert gate['changedInputs']==gate['skips']==[]
    for p,h in {**gate['hashes'],**gate['artifactHashes']}.items(): bind(p,h)
    raw = load(capture/'result.json')
    timeline = load(capture/'schedule-timeline.json')
    ledger = load(capture/'ledger.json')['report']
    assert raw['status']=='FAIL' and raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
    assert ledger['omitted']==ledger['completionClock']['omitted']==timeline['overwritten']==0
    assert len(ledger['commits'])==len(ledger['completionClock']['commits'])==raw['progress']['nativeTick']
    permits = [r for r in timeline['rows'] if r[1]==1]
    start,end = min(r[2] for r in permits),max(r[3] for r in permits)
    groups = {name:[r[3]-r[2] for r in timeline['rows'] if r[1]==int(k) and r[2]>=start and r[3]<=end] for k,name in timeline['kinds'].items()}
    for p in [gate_path,base/'prepared.json',capture/'result.json',capture/'schedule-timeline.json',capture/'ledger.json']: bind(p)
    windows.append(dict(gate=str(gate_path),capture=str(capture),progress=raw['progress'],overload=raw['failedRuntime']['hostScheduleOverload'],statistics={k:stats(v) for k,v in groups.items() if v},rows=len(timeline['rows']),overwritten=0,exit=raw['cleanupExit']))
sources=[]
for source in ['studio/contracts/host-presentation.ts','studio/presentation/native-render-bridge.ts','studio/workspace/runtime-session-worker.ts','studio/resource-validation/native-controller-number-admission.ts']:
    snapshot=out/pathlib.Path(source).name
    shutil.copyfile(source,snapshot)
    sources.append(dict(source=source,snapshot=snapshot.relative_to(root).as_posix(),sha256=sha(snapshot)))
for p in ['docs/development/contracts/N08-SCHEDULE-CAUSAL-TIMELINE.json','docs/development/contracts/N08-SCHEDULE-WORKER-TIMELINE.json',__file__]: bind(p)
record=dict(identity='n08-worker-layout-before/1',status='FROZEN_BEFORE_IMPLEMENTATION',sources=sources,diagnostics=windows,hashes=hashes,limitations=['Both instrumented ordinary windows failed overload; unchanged4200target and100ms protection. Normal cleanup does not establish final PID/birth retirement controls.', 'Intervals overlap; pose roundtrip overlaps projection, reply includes render admission. Do not sum nested phases or treat them as exact CPU cost. Startup pulse gaps excluded from active interval statistics.', 'Worker metadata reuse is a scoped candidate, not a claim of unique cause or performance qualification.'])
(out/'result.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(str(out/'result.json'))
