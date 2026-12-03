"""Join the bounded later native window with same-request Worker evidence."""
import hashlib
import json
import math
import pathlib
import sys

folder = pathlib.Path(sys.argv[1]).resolve()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

timeline = read(folder/'cold-worker-analysis.json')
raw = (folder/'native-compound-cost.jsonl').read_bytes()
receipt = read(folder/'native-compound-cost-receipt.json')
assert receipt == dict(version='native-compound-cost-collection/1',bytes=len(raw),maxBytes=65536,maxRecords=128)
assert len(raw) <= 65536
rows = [json.loads(line) for line in raw.splitlines()]
handlers = [r for r in rows if r['phase'] == 'compound']
frames = [r for r in rows if r['phase'] == 'frame']
assert len(rows) == len(handlers)+len(frames) <= 128
assert len(handlers) == len(frames) <= 64
ledger = read(folder/'ledger.json')['report']
assert len(handlers) == min(64, max(0, ledger['afterTick']-100))
worker = {r['tick']:r for r in timeline['pairs']}
assert len(worker) == len(timeline['pairs'])

def validate(h, f, tick):
    for r in [h, f]:
        assert r['version'] == 'native-compound-cost-trace/1' and r['tick'] == tick and r['sequence'] == tick-1
    assert h['committed_ticks'] == 1 and not h['gameplay_failed'] and not h['presentation_failed'] and f['cost']['response_ok']
    values = {k:v for r in [h, f['cost']] for k,v in r.items() if k.endswith('_ms')}
    assert all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for v in values.values())
    assert values['step_wall_ms'] <= values['advance_pose_wall_ms']
    assert values['advance_pose_wall_ms']+values['encode_wall_ms'] <= values['handler_wall_ms']+1e-6
    assert abs(values['step_wall_ms']-ledger['commits'][tick-1]['simulationMs']) < 1e-9
    assert isinstance(f['cost']['stdout_bytes'],int) and f['cost']['stdout_bytes'] > 0
    values['advance_pose_outside_step_wall_ms'] = values['advance_pose_wall_ms']-values['step_wall_ms']
    return values

pairs = []
for tick, (h,f) in enumerate(zip(handlers,frames),101):
    values = validate(h,f,tick)
    assert tick in worker
    pairs.append(dict(tick=tick,native=values,worker=worker[tick]))
controls = []
if pairs:
    for control in ['tick','sequence','nonfinite','negative','false_success']:
        h,f = json.loads(json.dumps([handlers[0],frames[0]]))
        if control == 'tick': h['tick'] += 1
        if control == 'sequence': f['sequence'] += 1
        if control == 'nonfinite': h['encode_wall_ms'] = float('nan')
        if control == 'negative': h['encode_wall_ms'] = -1
        if control == 'false_success': f['cost']['response_ok'] = False
        try: validate(h,f,101)
        except AssertionError: controls.append(control)
        else: raise AssertionError(control)

def stats(values):
    a = sorted(values)
    return dict(count=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1])

summary = {}
for name,selected in [('beforeTransition',[p for p in pairs if p['tick']<=120]),('afterTransition',[p for p in pairs if p['tick']>=121])]:
    summary[name] = {k:stats(p['native'][k] for p in selected) for k in selected[0]['native']} if selected else None
hashes = dict(timeline['hashes'])
for p,h in hashes.items(): assert sha(p) == h, p
for p in [__file__,folder/'cold-worker-analysis.json',folder/'native-compound-cost.jsonl',folder/'native-compound-cost-receipt.json','docs/development/contracts/N08-DYNAMIC-NATIVE-TRACE.json']:
    hashes[str(p)] = sha(p)
result = dict(identity='n08-dynamic-native-trace-analysis/1',status='FAILED_ORDINARY_WINDOW_PAIRED' if pairs else 'WINDOW_NOT_REACHED',qualification='NOT_RUN',
    records=len(rows),nativeTicks=[101,100+len(handlers)] if handlers else [],summary=summary,pairs=pairs,negativeControls=controls,hashes=hashes,
    limitations=['Native stages are elapsed wall time, not isolated CPU; advance outside step includes preflight,pose,receipt work.',
        'Pairing uses sequence and Tick only; no subtraction across native and JS clock origins.',
        'Bounded stderr can perturb scheduling. Original overload/zero-input failure remains; no performance qualification.'])
output = folder/'dynamic-native-analysis.json'
with output.open('x',encoding='utf8') as f: json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps(dict(output=str(output),records=len(rows),summary=summary),ensure_ascii=True))
