"""Review current source-bound replacement, ordinary, audio and lifecycle evidence."""
from pathlib import Path
import hashlib,json,re,sys
root=Path(__file__).resolve().parents[2]
config_path=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
config=read(config_path);base=Path(config['base']).resolve();evidence=[]
def bound(p):
    p=Path(p).resolve();evidence.append(dict(path=str(p),sha256=sha(p)));return read(p)
binding=bound(base/'after/build-binding.json');assert sha(binding['executable'])==binding['executableSha256']
for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
passed=set();ignored=set();executions=0
for p in config['rust']:
    report=bound(p);assert report['status']=='PASS_TARGETED_NOT_PERFORMANCE'
    for path,h in report['sourceHashes'].items():assert sha(path)==h,path
    for case in report['cases']:
        assert case['status']=='ok' and case['passed']>0 and case['failed']==case['exitCode']==0
        log=Path(p).parent/(case['filter'].replace('::','-')+'.log');evidence.append(dict(path=str(log),sha256=sha(log)))
        blocks=re.findall(r'^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)',log.read_text(encoding='utf8'),re.M|re.S)
        successes={n for n,b in blocks if b.strip().splitlines()[-1]=='ok'};skips={n for n,b in blocks if b.startswith('ignored')}
        assert len(successes)==case['passed'] and len(skips)==case['ignored']
        passed.update(successes);ignored.update(skips);executions+=len(successes)
required=['async_replacement_blocks_old_ticks_but_keeps_controls_live_and_orders_install',
    'async_replacement_cancel_waits_actual_read_retirement_and_never_installs',
    'async_replacement_sdk_scene_uses_storage_owner_without_save_configuration',
    'async_replacement_storage_panic_reports_failure_and_preserves_old_world',
    'replacement_completion_rejects_changed_session_revision_tick_and_source_before_install',
    'async_replacement_wait_is_not_tick_overload_and_retains_running_intent']
assert all(any(n.endswith('::'+suffix) for n in passed) for suffix in required)
mixed=bound(config['mixed']);assert mixed['status']=='PASS_EXPLICIT_MIXED_EQUIVALENCE' and mixed['summaries']==[['ok','1','0','0']]
for p,h in mixed['sourceHashes'].items():assert sha(p)==h,p
audio=bound(base/'direct-audio-owner-acceptance.json');assert audio['status']=='PASS_ORDINARY_DIRECT_AUDIO_NOT_FULL_QUALIFICATION'
assert audio['executableSha256']==binding['executableSha256'] and audio['totalInputSamples']==1440
collection=bound(base/'service-ordinary-results.json')
joined=bound(next(s['stdout'] for s in collection['steps'] if s['name']=='studio-frame-join'))
studio=bound(joined['path'])
trace=base/'after/window/stderr.txt';evidence.append(dict(path=str(trace),sha256=sha(trace)))
lines=[json.loads(s) for s in trace.read_text(encoding='utf8').splitlines() if s.startswith('{')]
player=next(r['details'] for r in lines if r.get('stage')=='window-loop-ended')
display={}
for name,data in [('player',player),('studio',studio)]:
    h=data['hostDispatchFinal'];p=h['preparation']
    assert h['ended'] and not h['failed'] and not h['inFlight']
    assert p['displayBatches']==h['tick'] and p['displayBatches']>=4200 and p['displaySeeds']==1
    assert p['displayCapturedObjects']>p['displayBatches'] and p['pending']==0 and p['count']==p['displayBatches']+1
    assert h['queuedDeliveries']==1 and h['deliveryBudget']['queuedBytes']==32
    assert h['replacementPreparation']['pending'] is None and h['replacementPreparation']['completedIo']==0
    display[name]=p
journeys={};negative=[]
def validate(data,mode):
    assert data['failure'] is None and data['framesPresented']==300 and data['commitLedgerWorkerClosed']
    assert data['frameProfileRetirement']['status']=='DRAINED'
    h=data['hostDispatchFinal'];assert h['ended'] and h['cancelled'] and not h['failed'] and not h['inFlight'] and not h['awaitingRestore']
    assert h['pendingInputs']==h['ownedInputs']==0 and h['preparation']['pending']==0
    assert not h['deliveryBudget']['failed']
    p=h['replacementPreparation'];assert p['pending'] is None and p['completedIo']>0
    assert p['last']['backgroundNs']>0 and p['last']['ownerFinishNs']>0
    assert data['controllerWindowConstruction']['residentOutputsAfterClose']==0
    assert data['controllerWindowConstruction']['presentation']['outputs']==128
    a=h['audioLane']['direct'];assert a['closed'] and a['failure'] is None and a['pending']==a['retainedBytes']==0 and not a['inFlight']
    if mode=='load':assert h['asyncSave']['completedIo']>0
    return p
for name,path in config['journeys'].items():
    assert name in ['native-load','native-scene','studio-load','studio-scene'];mode=name.split('-')[1]
    r=bound(path);assert r['status'] in ['PASS_ORDINARY_REPLACEMENT_NOT_PERFORMANCE','PASS_ORDINARY_STUDIO_REPLACEMENT_NOT_PERFORMANCE']
    assert r['cases'] and all(c['status']=='PASS' for c in r['cases']) and not r.get('forced') and not r.get('forcedCleanup')
    assert r['exit']==dict(code=0,signal=None)
    m=r['measurement'];assert sha(m['path'])==m['sha256'];data=bound(m['path']);prep=validate(data,mode)
    if name.startswith('native'):
        assert r['controlReplies'] and all(not x['state']['overloaded'] and not x['state']['failed'] for x in r['controlReplies'])
    else:assert not r['running']['overloadObserved'] and not r['stopped']['overloadObserved'] and not r['retirement']['alive']
    journeys[name]=dict(evidence=path,preparation=prep,frames=data['framesPresented'])
    for mutation in ['missing-preparation','missing-install','pending','failed']:
        b=json.loads(json.dumps(data));h=b['hostDispatchFinal']
        if mutation=='missing-preparation':h['replacementPreparation']['completedIo']=0
        elif mutation=='missing-install':h['replacementPreparation']['last']['ownerFinishNs']=0
        elif mutation=='pending':h['replacementPreparation']['pending']={}
        else:h['failed']=True
        try:validate(b,mode)
        except AssertionError:negative.append(name+':'+mutation)
        else:raise AssertionError('INVALID_ACCEPTED:'+name+':'+mutation)
assert set(journeys)=={'native-load','native-scene','studio-load','studio-scene'}
failures=[]
for p in config['failures']:
    r=bound(p);assert r['status'].startswith('FAIL');failures.append(p)
report=dict(identity='background-replacement-preparation-acceptance/1',status='PASS_ORDINARY_BACKGROUND_REPLACEMENT_NOT_FULL_QUALIFICATION',
    build=str(base/'after/build-binding.json'),executableSha256=binding['executableSha256'],journeys=journeys,
    rust=dict(distinct=len(passed),executions=executions,passed=sorted(passed),ignored=sorted(ignored)),explicitMixed=config['mixed'],
    frames=audio['frames'],inputs=audio['inputs'],totalInputSamples=1440,lifecycleCoverage=audio['lifecycleCoverage'],eventLoop=audio['eventLoop'],audio=audio['direct'],ordinaryDisplay=display,
    qualification=audio['qualification'],listening='OWNER_DEFERRED',preservedFailures=failures,negativeControls=negative,
    scope=['One bounded existing storage owner performs save I/O, load read/envelope decoding/checkpoint/source admission and scene source preparation.',
        'Detached prepared source and checkpoint are Send; live VM/world construction and ordered authoritative install remain simulation responsibilities.',
        'Ordered replacement owns its flight until completion; old-world input/Tick admission cannot overtake. Actual cancel/retirement, stale origin rejection and failed-session rules remain.',
        'Latest cold-operation phase timings are individual elapsed observations, not P95, total CPU, stable60Hz or photon latency.',
        'Serialized limits and one job/completion are retained; typed prepared data and candidate world are not claimed to fit a newly measured total RSS bound.'],
    evidence=evidence+[dict(path=str(config_path),sha256=sha(config_path)),dict(path=str(Path(__file__).resolve()),sha256=sha(__file__))])
out=base/'background-replacement-preparation-acceptance.json';assert not out.exists();out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),status=report['status'],distinctRust=len(passed),negativeControls=len(negative))))
