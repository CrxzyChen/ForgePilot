"""Accept ordinary projection ownership only from real bound host evidence."""
from pathlib import Path
import json,hashlib,sys
root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve();mixed_path=Path(sys.argv[2]).resolve();diagnostic_path=Path(sys.argv[3]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence=[]
def bound(p):
    p=Path(p);evidence.append(dict(path=str(p),sha256=sha(p)));return read(p)
binding=bound(base/'after/build-binding.json')
assert sha(binding['executable'])==binding['executableSha256']
for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
audio=bound(base/'direct-audio-owner-acceptance.json')
assert audio['status']=='PASS_ORDINARY_DIRECT_AUDIO_NOT_FULL_QUALIFICATION'
assert audio['executableSha256']==binding['executableSha256'] and audio['totalInputSamples']==1440
rust=bound(audio['rust']['path']);assert rust['status']=='PASS_TARGETED_NOT_PERFORMANCE'
for p,h in rust['sourceHashes'].items():assert sha(p)==h,p
assert any(c['filter']=='display_preparation' and c['passed']>=6 and c['failed']==0 for c in rust['cases'])
mixed=bound(mixed_path);assert mixed['status']=='PASS_EXPLICIT_MIXED_EQUIVALENCE'
assert mixed['summaries']==[['ok','1','0','0']] and mixed['actors']==32 and mixed['frames']==12
for p,h in mixed['sourceHashes'].items():assert sha(p)==h,p
measurement=bound(diagnostic_path);assert measurement['status']=='MEASURED_BOUNDARY_NOT_PERFORMANCE_QUALIFICATION'
assert [c['label'] for c in measurement['cases']]==['before','after','after','before']
assert all(c['status']=='PASS_DIAGNOSTIC' for c in measurement['cases'])
assert all(c['binarySha256']==binding['executableSha256'] for c in measurement['cases'] if c['label']=='after')
ordinary=bound(base/'tick-preparation-review.json');collection=bound(ordinary['collection']['path'])
joined=bound(next(s['stdout'] for s in collection['steps'] if s['name']=='studio-frame-join'))
studio=bound(joined['path'])
trace_path=base/'after/window/stderr.txt';evidence.append(dict(path=str(trace_path),sha256=sha(trace_path)))
trace=[json.loads(l) for l in trace_path.read_text(encoding='utf8').splitlines() if l.startswith('{')]
player=next(r['details'] for r in trace if r.get('stage')=='window-loop-ended')
hosts=dict(player=player['hostDispatchFinal'],studio=studio['hostDispatchFinal'])
def validate(h):
    assert h['ended'] and h['cancelled'] and not h['failed']
    p=h['preparation'];assert p['displayBatches']>=4200 and p['displayBatches']==h['tick']
    assert p['displaySeeds']==1 and p['displayCapturedObjects']>p['displayBatches']
    assert p['pending']==0 and not h['deliveryBudget']['failed']
    # Ordinary finite capture drains frames before close, then retains its one
    # empty terminal Cancelled receipt in the final Control report. The existing
    # budget charges input_bytes([]) as one Value (32B). It is not a queued frame.
    assert h['queuedDeliveries']==1 and h['deliveryBudget']['queuedBytes']==32
    assert not h['inFlight'] and h['pendingInputs']==h['ownedInputs']==0 and not h['awaitingRestore']
    assert h['asyncSave']['pending'] is None and p['count']==p['displayBatches']+1
    assert h['audioLane']['delivered']==h['audioLane']['pending']==0
    return p
prepared={};negatives=[]
for name,h in hosts.items():
    prepared[name]=validate(h)
    for mutation in ['missing-batches','missing-seed','missing-objects','pending','queued','failed']:
        b=json.loads(json.dumps(h))
        if mutation=='missing-batches':b['preparation']['displayBatches']=0
        if mutation=='missing-seed':b['preparation']['displaySeeds']=0
        if mutation=='missing-objects':b['preparation']['displayCapturedObjects']=0
        if mutation=='pending':b['preparation']['pending']=1
        if mutation=='queued':b['deliveryBudget']['queuedBytes']=1
        if mutation=='failed':b['failed']=True
        try:validate(b)
        except AssertionError:negatives.append(name+':'+mutation)
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+mutation)
failures=[]
for name in ['display-compile-baseline-m8sj9qhu','immutable-mesh-checks-ae3qsau1','display-preparation-checks-k548ppvb','display-preparation-checks-3n4i76fq','display-preparation-checks-k4hk7g1r']:
    p=root/'artifacts/engine-product/N08'/name/'result.json';data=bound(p);assert data['status'].startswith('FAIL');failures.append(str(p))
report=dict(identity='display-projection-owner-acceptance/1',status='PASS_ORDINARY_DISPLAY_OWNER_NOT_FULL_QUALIFICATION',
    build=audio['build'],executableSha256=binding['executableSha256'],preparation=prepared,negativeControls=negatives,
    rust=audio['rust'],explicitMixed=mixed,diagnostic=measurement,frames=audio['frames'],inputs=audio['inputs'],
    lifecycleCoverage=audio['lifecycleCoverage'],totalInputSamples=1440,eventLoop=audio['eventLoop'],audio=audio['direct'],
    qualification=audio['qualification'],listening='OWNER_DEFERRED',preservedFailures=failures,
    scope=['Ordinary shared Studio/Player scheduler captures owned dirty inputs; existing PresentationPreparer owns conversion, camera drawing parameters and visual LOD.',
        'Gameplay camera decisions, animation clocks/root motion and authoritative state remain simulation responsibilities.',
        'Complete states coalesce only after ordered preparation; failures quarantine the stream and lifecycle retirement remains required.',
        'Existing window/render-owner CPU metric excludes simulation and PresentationPreparer execution. Diagnostic stage elapsed is separate; no stage sum is advertised as total CPU.',
        'The queue remains32MiB and per-frame reservation8MiB; derived cache has a separate8MiB bound. No claim that combined retention is unchanged.',
        'Final ordinary Control reports retain exactly one empty terminal Cancelled receipt charged32B after frame drain; presentation pending and active input/operation ownership are zero. No claim that the whole final reliable ledger is already empty.',
        'Background load preparation remains unimplemented; full matrix,60minutes and input-to-photon remain NOT_RUN.'],
    evidence=evidence+[dict(path=str(Path(__file__).resolve()),sha256=sha(__file__))])
destination=base/'display-projection-owner-acceptance.json';assert not destination.exists()
destination.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(destination),status=report['status'],preparation=prepared,frames=report['frames'])))
