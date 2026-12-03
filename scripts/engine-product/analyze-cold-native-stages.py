"""Native elapsed costs joined by identity, without cross-clock subtraction."""
import hashlib
import json
import math
import pathlib

folder=pathlib.Path('artifacts/engine-product/N08/studio-engine-profile-prepared-hQyEJQ/capture-69xjHz').resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
timeline=read(folder/'cold-worker-analysis.json')
raw=(folder/'native-compound-cost.jsonl').read_bytes()
receipt=read(folder/'native-compound-cost-receipt.json')
assert receipt==dict(version='native-compound-cost-collection/1',bytes=len(raw),maxBytes=65536,maxRecords=128)
assert len(raw)<=65536
rows=[json.loads(line) for line in raw.splitlines()]
handlers=[r for r in rows if r['phase']=='compound']
frames=[r for r in rows if r['phase']=='frame']
assert len(rows)==len(handlers)+len(frames)==62
assert len(handlers)==len(frames)==31
ledger=read(folder/'ledger.json')['report']
assert ledger['afterTick']==31 and len(timeline['pairs'])==30
def validate(h,f,tick):
    for r in [h,f]:
        assert r['version']=='native-compound-cost-trace/1' and r['tick']==tick and r['sequence']==tick-1
    assert h['committed_ticks']==1 and not h['gameplay_failed'] and not h['presentation_failed'] and f['cost']['response_ok']
    values={k:v for r in [h,f['cost']] for k,v in r.items() if k.endswith('_ms')}
    assert all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for v in values.values())
    assert values['step_wall_ms']<=values['advance_pose_wall_ms']
    assert values['advance_pose_wall_ms']+values['encode_wall_ms']<=values['handler_wall_ms']+1e-6
    assert abs(values['step_wall_ms']-ledger['commits'][tick-1]['simulationMs'])<1e-9
    assert isinstance(f['cost']['stdout_bytes'],int) and f['cost']['stdout_bytes']>0
    values['advance_pose_outside_step_wall_ms']=values['advance_pose_wall_ms']-values['step_wall_ms']
    return values
pairs=[]
for tick,(h,f) in enumerate(zip(handlers,frames),1):
    values=validate(h,f,tick)
    if tick>=2:pairs.append(dict(tick=tick,native=values,worker=timeline['pairs'][tick-2]))
controls=['tick','sequence','nonfinite','negative','false_success']
for control in controls:
    h,f=json.loads(json.dumps([handlers[1],frames[1]]))
    if control=='tick':h['tick']+=1
    if control=='sequence':f['sequence']+=1
    if control=='nonfinite':h['encode_wall_ms']=float('nan')
    if control=='negative':h['encode_wall_ms']=-1
    if control=='false_success':f['cost']['response_ok']=False
    try:validate(h,f,2)
    except AssertionError:pass
    else:raise AssertionError(control)
def stats(values):
    a=sorted(values);return dict(count=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1])
summary={k:stats(p['native'][k] for p in pairs) for k in pairs[0]['native']}
hashes=dict(timeline['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
for p in [__file__,folder/'cold-worker-analysis.json',folder/'native-compound-cost.jsonl',folder/'native-compound-cost-receipt.json','docs/development/contracts/N08-COLD-NATIVE-STAGES.json']:
    hashes[str(p)]=sha(p)
result=dict(identity='n08-cold-native-stages-analysis/1',status='FAILED_COLD_NATIVE_STAGES_PAIRED',qualification='NOT_RUN',records=62,nativeTicks=[1,31],continuousTicks=[2,31],summary=summary,pairs=pairs,negativeControls=controls,hashes=hashes,
            limitations=['Only31native handler/frame pairs were emitted before overload;64 is a cap, not achieved coverage. Tick1 bootstrap excluded from30continuous statistics.',
                         'Advance-plus-pose outside step includes selection/preflight and receipt work; not isolated pose CPU. All native timings are elapsed wall time.',
                         'Stdout bytes are native-reported here; worker hooks count chunks, not per-request bytes, so no independent stdout-byte equality is claimed.',
                         'Trace emits bounded stderr and can perturb scheduling. Original warmup failure remains; no performance qualification.'])
output=folder/'cold-native-analysis.json'
with output.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps(dict(output=str(output),records=62,summary=summary),ensure_ascii=True))
