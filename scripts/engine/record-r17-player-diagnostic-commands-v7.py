"""Independent bounded-delivery audit; preserve failures and distinguish native/host/UI evidence."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v7'
bindings = {}
def read(path): return json.loads((ROOT/path).read_text(encoding='utf-8-sig'))
def bind(path, expected=None):
    path = (ROOT/path).resolve()
    if str(path) not in bindings:
        with path.open('rb') as file: bindings[str(path)] = hashlib.file_digest(file,'sha256').hexdigest()
    digest = bindings[str(path)]
    assert expected is None or expected == digest, str(path)
    return digest
def many(items):
    for path, digest in items: bind(path, digest)

ep = BASE/'executions.json'; e = read(ep); bind(ep); gates = {}
counts = dict(baseline=4,current=4,packaged=2,workbench=2,errorVisual=1,gui=1,host=6,oldControl=6,oldRenderer=5,oldGpu=6,sprites=4,oldCommands=4,deliveryGuards=2,guard=4,failedGuards1=2,failedGuards2=2)
for name, count in counts.items():
    path = ROOT/e[name]['path']; gate = read(path); bind(path); gates[name] = gate
    failed = name in ['baseline','failedGuards1','failedGuards2']
    assert e[name]['exitCode'] == (1 if failed else 0)
    assert gate['status'] == ('FAIL' if failed else 'PASS') and len(gate['cases']) == count
    assert gate['changedInputs'] == gate['skips'] == []
    if not failed: assert gate['failures'] == [] and all(c['status']=='PASS' for c in gate['cases'])
    if failed:
        many(((path.parent/gate['sourceSnapshots'][p]) if p in gate.get('sourceSnapshots',{}) else p, h) for p,h in gate['hashes'].items())
    else: many(gate['hashes'].items())
    many(gate.get('artifactHashes',{}).items())
def raw(gate): return read(next(p for p in gate['artifactHashes'] if p.endswith('observations.json')))
baseline = gates['baseline']; assert len(baseline['failures']) == 4
for row in raw(baseline):
    assert row['status']=='FAIL' and row['initial']['value']['state']=='IDLE'
    assert row['start']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT' and len(row['requests'])==3
for path in ['scripts/engine/check-r17-player-diagnostic-commands-v7.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v7.json']:
    bind(path, next(h for p,h in baseline['hashes'].items() if (ROOT/p).resolve()==ROOT/path))
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in gates['current']['cases']]

native = read(e['native']['path']); bind(e['native']['path']); many(native['hashes'].items()); many(native['artifacts'].items())
assert native['status']=='PASS' and len(native['cases'])==2 and all(c['status']=='PASS' and c['exitCode']==0 for c in native['cases'])
native_controller = native['cases'][1]['controllerGpuSnapshots'][0]
native_record = read(e['nativeRecord']['path']); bind(e['nativeRecord']['path'])
assert sum(t['passed'] for t in native_record['rustTests']) == 17
for t in native_record['rustTests']:
    bind(t['path'], native_record['hashes'][str(Path(t['path']).resolve())])
    assert f"test result: ok. {t['passed']} passed; 0 failed; 0 ignored;" in Path(t['path']).read_text(encoding='utf-8-sig')

def controller(report, row):
    start=row['start']['value']; sample=report['sample']; data=sample['data']; root=Path(row['root'])
    assert report['version']=='native-player-diagnostic-session/7' and report['sessionId']==start['sessionId'] and report['projectRevision']==start['projectRevision']
    assert report['scope']=='next-controller-submission-compute-pass-gpu-time' and report['qualification']=='NOT_EVALUATED'
    assert sample['protocol']=='native-player-control/6' and sample['owner']==start['playerOwner'] and sample['status']=='CONTROLLER_GPU_OBSERVED' and sample['error'] is None
    assert data['format']=='native-player-controller-gpu/1' and data['qualification']=='NOT_EVALUATED'
    assert data['source']['session']==row['gpu']['value']['sample']['data']['sourceSession']
    assert data['source']['revision']==native_controller['source']['revision'] and data['source']['scene']==native_controller['source']['scene']
    assert type(data['source']['tick']) is int and data['source']['tick']>0 and data['deviceGeneration']>=1
    assert 0<len(data['updatedInstances'])<=32 and len(set(data['updatedInstances']))==len(data['updatedInstances'])
    assert set(data['updatedInstances'])<=set(native_controller['updatedInstances'])
    assert data['resources']==native_controller['resources']
    for name in ['controller','base']: bind(root/data['resources'][name]['path'],data['resources'][name]['sha256'])
    renderer_sources=[s for r in row['renderer']['value']['sample']['data']['records'] for s in r['sources']]
    for part in data['resources']['parts']:
        bind(root/part['animationPath'],part['animationHash'])
        matches=[s for s in renderer_sources if s['sha256']==part['sourceHash']]; assert matches
        for s in matches: bind(root/s['path'],s['sha256'])
    assert data['partDeformations']==len(data['updatedInstances'])*4
    assert [p['stage'] for p in data['passes']]==['morph-skin','validate-pack']
    previous=0
    for p in data['passes']:
        assert isinstance(p['rawStart'],str) and isinstance(p['rawEnd'],str)
        a,b=int(p['rawStart']),int(p['rawEnd']); assert previous<=a<=b<2**64
        assert data['timestampPeriodNs']>0 and p['durationMs']==(b-a)*data['timestampPeriodNs']/1e6
        previous=b
    assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=16384
    assert len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
def stopped(stop,start):
    assert stop['sessionId']==start['sessionId'] and stop['playerOwner']==start['playerOwner']
    assert stop['state']=='CLOSED' and stop['graceful'] and not stop['forced'] and stop['exitCode']==0 and not stop['disposalFallback']
    assert stop['errorCode'] in [None,'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE']
    witness=stop['closeWitness']; assert type(witness['tick']) is int and witness['tick']>=0
    assert all(witness[k] is True for k in ['teardownComplete','workerReleased','audioReleased','rendererReleased','windowReleased'])

rows=[]; commands=0; wires=0; sessions=set(); owners=set(); samples=0; refusals=0
for name in ['current','packaged']:
    for row in raw(gates[name]):
        rows.append(row); assert row['status']=='PASS'; commands+=len(row['requests'])
        for sk,rk,ck in [('start','read','stop'),('restart','newRead','finalStop')]:
            start=row[sk]['value']; assert start['state']=='RUNNING' and start['version']=='native-player-diagnostic-session/7'
            assert start['diagnosticState']=='attached' and start['closeWitness'] is None
            assert re.fullmatch('[a-f0-9]{64}',start['projectRevision']) and 0<start['copiedFiles']<=4096 and 0<start['copiedBytes']<=512*1024*1024
            sessions.add(start['sessionId']); owners.add(start['playerOwner']); stopped(row[ck]['value'],start)
            sample=row[rk]['value']['sample']; assert sample['status']=='OBSERVED' and sample['owner']==start['playerOwner'] and sample['protocol']=='native-player-control/6'
            for item in sample['data']['records']:
                assert item['succeeded'] and not item['panicked'] and item['errorCode'] is None
                bind(Path(row['root'])/item['resource']['path'],item['resource']['sha256'])
        start=row['start']['value']
        for key,kind in [('renderer','RENDERER_OBSERVED'),('gpu','GPU_OBSERVED')]:
            r=row[key]['value']; assert r['sessionId']==start['sessionId'] and r['sample']['owner']==start['playerOwner'] and r['sample']['status']==kind
        r=row['renderer']['value']['sample']['data']; assert r['format']=='native-player-renderer-resources/2'
        assert r['ownedResourcePayloadBytes']==r['staticAssetPayloadBytes']+sum(r['dynamicPayloadBytes'].values())
        assert r['dynamicPayloadBytes']['spriteInstances']==40*(r['spriteWork']['bufferAllocations']-r['spriteWork']['bufferReleases'])
        assert row['gpu']['value']['sample']['data']['format']=='native-player-gpu-observation/2'
        assert row['staleController']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
        requested=[r for r in row['requests'] if r['command']=='player.diagnostics.controller-gpu' and r['args']['sessionId']==start['sessionId']]
        assert len(requested)==2
        if row['id']=='controller-full-models':
            assert len(row['controller'])==2
            for r in row['controller']: controller(r,row); samples+=1
            assert row['controller'][1]['sample']['data']['source']['tick']>row['controller'][0]['sample']['data']['source']['tick']
        else:
            assert row['controller']==[] and all(r['error']['code']=='PLAYER_CONTROL_CONTROLLER_UNAVAILABLE' for r in requested); refusals+=2
        if row['entry']!='human-service':
            wire=[json.loads(line) for line in (Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl').read_text().splitlines()]
            assert len(wire)==len(row['requests']); wires+=len(wire)
            for reply,call in zip(wire,row['requests']):
                assert reply['result']['structuredContent']==call.get('error',call.get('value'))
                assert bool(reply['result'].get('isError'))==('error' in call)
                assert len(json.dumps(reply,separators=(',',':'),ensure_ascii=False).encode())+1<=3153920
assert len(rows)==6 and len(sessions)==len(owners)==12 and samples==refusals==6

def journey(row):
    assert row['status']=='PASS' and row['sourceUnchanged'] and row['projectCloseRetired']
    assert row['before']['runtime']==row['afterNavigation']['runtime']==row['afterDiagnostic']['runtime']
    assert row['started']['version']=='native-player-diagnostic-session/7' and row['stopped']['graceful'] and not row['stopped']['forced']
    assert row['stopped']['exitCode']==0 and row['stopped']['closeWitness']['teardownComplete']
    assert row['disposeStarted']['sessionId']!=row['started']['sessionId'] and row['ownedProcess']['ParentProcessId']==row['mainPid']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['geometry']['scroll']<=row['geometry']['client']+1 and row['applicationExit']['code']==0 and row['cleanup']==[]
    if row['id']=='controller-full-models':
        assert row['controllerOpened']==row['controllerPaths'][0] and len(row['controllerPaths'])==6
        assert all(s in row['controllerText'] for s in ['控制器计算阶段','计算输入 Tick','不是显示帧','执行修订'])
    else: assert 'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE' in row['controllerUnavailable']
wb=raw(gates['workbench']); assert len(wb)==2
for row in wb: journey(row)
visual=raw(gates['errorVisual']); assert len(visual)==1; journey(visual[0]); g=visual[0]['errorGeometry']; assert 0<=g['top']<g['bottom']<=g['height']
gui=raw(gates['gui']); assert gui['status']=='PASS' and len(gui['cases'])==28 and all(c['status']=='PASS' for c in gui['cases'])
original_ids=re.findall(r"cases.push\(\{id:'([^']+)'",(ROOT/'scripts/engine/r17-player-sprite-resources-gui-controls-main.mjs').read_text())
assert len(original_ids)==21 and [c['id'] for c in gui['cases'] if c['id'] in original_ids]==original_ids
assert len(gates['host']['cases'][0]['details']['negativeCases'])==50
assert gates['host']['cases'][1]['details']['exactAccepted']==16384 and gates['host']['cases'][1]['details']['oneByteOverRejected']==16385
assert gates['host']['cases'][2]['details']['automaticRetries']==0 and gates['host']['cases'][4]['details']['writes']==0
assert len(gates['sprites']['cases'][1]['details']['negativeCases'])==22
for name in ['failedGuards1','failedGuards2']: assert len(gates[name]['failures'])==1
failure=read(next(p for p in gates['failedGuards2']['artifactHashes'] if p.endswith('failed-old-session.json')))
assert failure['error']['code']=='PLAYER_CONTROL_GPU_FRAME_DEFERRED' and failure['after']['state']=='RUNNING'
guarded=read(next(p for p in gates['deliveryGuards']['artifactHashes'] if p.endswith('ordinary-old-session.json')))
assert guarded['renderer']['sample']['data']['frame']>0 and guarded['read']['sample']['status']=='GPU_OBSERVED' and guarded['stop']['graceful']

prepared=read(e['prepared']['path']);bind(e['prepared']['path']);assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
for field in ['sources','copied','hashes']:many(prepared[field].items())
for name in ['prepareFailure','auditFormatFailure','auditSnapshotFailure']:
    for path in e[name].values():bind(path)
for name,item in e['static'].items():
    assert item['exitCode']==0
    if 'log' in item:bind(item['log']);assert not Path(item['log']).read_text(encoding='utf-8-sig').strip()
for path in e['visualReview']['screenshots']:bind(path)
for path in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']:
    bind(path,native_record['hashes'][str(ROOT/path)])
controls=[];example=next(r for r in rows if r['controller'])
for name,mutate in [('owner',lambda r:r['sample'].update(owner='session:obsolete')),('runtime-session',lambda r:r['sample']['data']['source'].update(session='session:other')),('revision',lambda r:r['sample']['data']['source'].update(revision='0'*64)),('work',lambda r:r['sample']['data'].update(partDeformations=0)),('duration',lambda r:r['sample']['data']['passes'][0].update(durationMs=999)),('resource',lambda r:r['sample']['data']['resources']['base'].update(sha256='0'*64))]:
    value=copy.deepcopy(example['controller'][0]);mutate(value)
    try:controller(value,example)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
for name,mutate in [('forced-stop',lambda r:r['stopped'].update(forced=True)),('unretired-child',lambda r:r.update(projectCloseRetired=False))]:
    value=copy.deepcopy(wb[0]);mutate(value)
    try:journey(value)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
bind(__file__)
result=dict(identity='r17-player-diagnostic-commands-record/7',status='SCOPED_CONTROLLER_GPU_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED',executions=str(ep),
    originalCases=['P88-02-C1','P88-02-C3','P88-02-C4'],baselineVersionFailures=4,humanSourceCases=4,packagedCases=2,ownedPlayerStarts=12,gracefulStops=12,
    controllerSamples=samples,explicitNonControllerRefusals=refusals,commandRequests=commands,mcpWireReplies=wires,fullWorkbenchJourneys=2,errorVisualJourneys=1,controlledGuiCases=28,
    hostCases=6,hostNegativeCases=50,deliveryGuardCases=2,oldControlCases=6,oldRendererCases=5,oldGpuCases=6,spriteCases=4,oldSession6Journeys=4,dependencyGuardCases=4,reusedNativeTests=17,
    bindings=bindings,corruptionControls=controls,scope='Session/7 selects control/6, requested two-stage controller compute data strictly admitted and manually delivered through human, source/built MCP and full Workbench. Exact source/resource identities retained; old versions unchanged.',
    preservedFailures=['Four ordinary session/7 start rejections before implementation.','Preparation guessed >500 native source count; failed before copy/build, source retained. Replaced by explicit required input membership plus complete current crate closure.','Two immediate old-session GPU requests returned a failed gate; structured followup identifies GPU_FRAME_DEFERRED before first actual presentation. V3 retains GPU assertion and explicitly observes a presented renderer snapshot first, no automatic production retry.','Initial audit assumed uniform artifact/snapshot fields across gate formats; failures retained, all available snapshots or exact current source hashes remain required.','First non-controller screenshot was scrolled away from the alert; separate focused actual Workbench journey verifies alert within viewport.'],
    limitations=['Controlled IPC tests are separate from actual Workbench; 150% content zoom is not physical DPI or input qualification.','Controller source Tick is computation input, not displayed/published frame; aggregate stage durations are not apportioned to instances.','Uploads, other animation, queue waits, complete render/compositor/scanout, observer overhead, memory trend and performance remain unqualified.','Native evidence reused only for unchanged native sources; historical full application/R16 matrix does not acquire current-source qualification.','Second physical audio output remains deferred; formal 33/48 and dependencies/budgets unchanged. No installation/publication or active-client replacement.'],
    qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),commands=commands,wireReplies=wires)))
