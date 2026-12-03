import copy
import difflib
import hashlib
import json
from pathlib import Path
import tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(p,expected=None):
    p=(ROOT/Path(p)).resolve()
    with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or h==expected,str(p)
    assert str(p) not in bindings or bindings[str(p)]==h
    bindings[str(p)]=h;return h
def bind_many(items):
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda item:bind(*item),items))
def gate(path,count,historical=False):
    p=ROOT/path;r=read(p);bind(p)
    status='FAIL' if historical else 'PASS'
    assert r['status']==status and len(r['cases'])==count and all(c['status']==status for c in r['cases'])
    assert r['skips']==[] and r['changedInputs']==[] and len(r['failures'])==(count if historical else 0)
    items=[]
    for q,h in r['hashes'].items():
        if q in r.get('sourceSnapshots',{}):items.append((p.parent/r['sourceSnapshots'][q],h))
        if not historical:items.append((q,h))
    items.extend(r.get('artifactHashes',{}).items());bind_many(items)
    print(json.dumps(dict(auditedGate=path,bindings=len(bindings))),flush=True)
    return r

base=ROOT/'artifacts/engine-functional/r17-compile-state-diagnostics';out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
before_path='artifacts/engine-functional/R17/compile-state-diagnostics/run-pB1xBW/result.json'
after_path='artifacts/engine-functional/R17/compile-state-diagnostics/run-fUbVZJ/result.json'
before=gate(before_path,9,True);after=gate(after_path,9)
actor='scripts/engine/check-r17-compile-state-diagnostics.mjs'
assert before['hashes'][actor]==after['hashes'][actor]
assert [c['id'] for c in before['cases']]==[c['id'] for c in after['cases']]
raw=lambda r:read(next(p for p in r['artifactHashes'] if p.endswith('observations.json')))
old_rows,rows=raw(before),raw(after)
profile=read(ROOT/'docs/testing/R17-COMPILE-STATE-DIAGNOSTICS-v1.json');source=read(ROOT/profile['sourceProfile']);fixture=read(ROOT/profile['fixture'])
expected=[]
for number,line in enumerate(source['source'].splitlines(),1):
    if ' = ;' not in line:continue
    offset=line.index(';',line.index(' = ;'));column=len(line[:offset].encode('utf-16-le'))//2+1
    expected.append(dict(code='TS1109',message='Expression expected.',severity='error',tick=0,phase='game-runtime',systemId=None,objectId=None,moduleId=None,file=source['path'],line=number,column=column,endLine=number,endColumn=column+1,locationStatus='AVAILABLE',diagnosticsStatus='COMPLETE'))
assert len(expected)==2 and [x['column'] for x in expected]==[52,23]
assert {(r['preset'],r['entry']) for r in rows}=={(s['preset'],e) for s in fixture['presets'] for e in profile['entries']}
commands=['runtime.start','runtime.read_state','runtime.read_trace','runtime.read_state','runtime.start','runtime.advance_ticks','runtime.stop','runtime.read_state']
def lifecycle(row):
    assert row['sourceRestored'] is True and [q['command'] for q in row['requests']]==commands
    assert row['requests'][0]['args']==dict(ticks=1,continuous=False,recordInputs=False,seed=1701)
    assert row['failedState']['value']['status']=='failed' and 'sessionId' not in row['failedState']['value']
    recovered=row['recovered']['value'];advanced=row['advanced']['value']
    assert recovered['status']=='paused' and recovered['tick']==1 and advanced['tick']==2
    assert recovered['sessionId']==advanced['sessionId'] and recovered['generation']==advanced['generation']
    assert recovered['diagnostics']==advanced['diagnostics']==row['finalState']['value']['diagnostics']==[]
    assert row['stopped']['value']['status']==row['finalState']['value']['status']=='stopped'
    assert 'sessionId' not in row['finalState']['value']
    if row['entry']=='human-service':assert row['idleResidency']==dict(idle=0,retiring=0)
def validate(row):
    assert row['status']=='PASS';lifecycle(row)
    error=row['failed']['error'];assert error['code']=='NATIVE_COMPILE_FAILED' and error['details']['diagnosticsStatus']=='COMPLETE'
    assert len(error['details']['diagnostics'])==2
    for key in ['failedState','failedTrace','repeatedState']:
        assert row[key]['value']['diagnostics']==expected
        assert len(json.dumps(row[key]['value']['diagnostics'],ensure_ascii=False,separators=(',',':')).encode('utf-8'))<=1048576
    for actual,desired in zip(error['details']['diagnostics'],expected):
        assert actual['path']==desired['file'] and actual['code']==desired['code'] and actual['message']==desired['message']
        assert actual['location']==dict(status='AVAILABLE',line=desired['line'],column=desired['column'],endLine=desired['endLine'],endColumn=desired['endColumn'])

wire_replies=0
for old,row in zip(old_rows,rows):
    validate(row);lifecycle(old)
    assert old['status']=='FAIL' and (old['preset'],old['entry'])==(row['preset'],row['entry'])
    assert old['failed']['error']==row['failed']['error'],'Startup error DTO must stay unchanged.'
    for key in ['failedState','failedTrace','repeatedState']:
        old_diagnostics=old[key]['value']['diagnostics']
        assert len(old_diagnostics)==1 and old_diagnostics[0]['file']=='' and old_diagnostics[0]['line']==old_diagnostics[0]['column']==0
    seed=next(s for s in fixture['presets'] if s['preset']==row['preset'])
    for p,h in seed['sourceHashes'].items():bind(Path(row['root'])/p,h)
    if row['entry']=='human-service':
        # The original response object in requests is the intentional mutation
        # probe; failedState saved a detached pre-mutation copy before probing.
        assert row['requests'][1]['value']['diagnostics'][0]['file']=='consumer-mutation.ts'
        assert row['requests'][1]['value']['diagnostics'][0]['line']==999
    else:
        wire=Path(row['root'])/'wire.jsonl';replies=[json.loads(line) for line in wire.read_text(encoding='utf-8').splitlines()]
        assert [r['id'] for r in replies]==list(range(1,9))
        for reply,request in zip(replies,row['requests']):
            result=reply['result'];is_error='error' in request
            assert bool(result.get('isError'))==is_error
            assert result['structuredContent']==request['error' if is_error else 'value']
            assert json.loads(result['content'][0]['text'])==result['structuredContent']
        launch=read(str(wire)+'-launch.json');assert launch['mode']==row['entry'] and launch['pid']>0
        if row['entry']=='packaged-mcp':
            assert Path(launch['launch']['command']).name=='aigame-mcp.exe'
            assert Path(launch['launch']['env']['AIGAME_STUDIO_NODE_RUNTIME']).name=='electron.exe'
        wire_replies+=len(replies)
assert wire_replies==48

product=['studio/workspace/runtime-control-service.ts','studio/workspace/workspace-types.ts','studio/workspace/native-runtime-compile-diagnostics.ts'];changes={}
type_epoch_path='artifacts/r10-architecture/P68-01/run-VUBOPH/result.json'
type_epoch=read(ROOT/type_epoch_path);bind(type_epoch_path)
type_path='studio/workspace/workspace-types.ts'
type_bytes=(ROOT/type_path).read_bytes()
type_added_lines=[b'    endLine?: number;',b'    endColumn?: number;',b"    locationStatus?: 'AVAILABLE' | 'UNAVAILABLE';",b"    diagnosticsStatus?: 'COMPLETE' | 'OMITTED_OVER_BUDGET' | 'OMITTED_INVALID';",b"    pathStatus?: 'OMITTED_OVER_BUDGET';"]
type_original=type_bytes
for line in type_added_lines:
    assert type_original.count(line)==1
    if line+b'\r\n' in type_original:type_original=type_original.replace(line+b'\r\n',b'')
    else:type_original=type_original.replace(line+b'\n',b'')
assert hashlib.sha256(type_original).hexdigest()==type_epoch['hashes'][type_path]
type_snapshot=out/'workspace-types.before-reconstructed.ts';type_snapshot.write_bytes(type_original);bind(type_snapshot,type_epoch['hashes'][type_path])
for p in product:
    snapshot=type_snapshot if p==type_path else (ROOT/before_path).parent/before['sourceSnapshots'][p] if p in before['sourceSnapshots'] else None
    old=snapshot.read_text(encoding='utf-8') if snapshot else '';current=(ROOT/p).read_text(encoding='utf-8');assert old!=current
    patch=out/(Path(p).name+'.diff');patch.write_text(''.join(difflib.unified_diff(old.splitlines(True),current.splitlines(True))),encoding='utf-8');bind(patch)
    changes[p]=dict(before=type_epoch['hashes'][p] if p==type_path else before['hashes'].get(p),after=bind(p),diff=str(patch),added=snapshot is None)
prior=read(ROOT/profile['baselineDelivery'])
drift=[p for p,h in prior['sources'].items() if (ROOT/p).is_file() and hashlib.sha256((ROOT/p).read_bytes()).hexdigest()!=h]
assert sorted(drift)==sorted(p for p in product[:2] if p in prior['sources']),drift
prepared_path='artifacts/engine-functional/r17-mcp-output-native/prepared-Ss3P4W/prepared.json';prepared=read(ROOT/prepared_path);bind(prepared_path)
bind_many({**prepared['sources'],**prepared['copied'],**prepared['hashes']}.items())
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
contract_path='artifacts/engine-functional/R17/compile-state-contract/run-wzSVc9/result.json';gate(contract_path,4)
publication_path='artifacts/engine-functional/R17/compile-state-publication/run-UUguSe/result.json';publication=gate(publication_path,3)
published=raw(publication)
assert len(published)==3
for row in published:
    assert row['status']=='PASS' and row['sourceRestored'] is True and row['idleResidency']==dict(idle=0,retiring=0)
    assert row['repeatedSnapshot']['diagnostics']==row['failedQuery']['diagnostics']==expected
    assert row['failedSnapshot']['diagnostics'][0]['message']=='snapshot consumer mutation'
    compile_events=[e for e in row['events'] if e['status']=='failed' and e['diagnostics'][0]['code']=='TS1109']
    assert compile_events and all(e['diagnostics']==expected for e in compile_events)
    e=row['resourceError'];assert e['code']=='NATIVE_RESOURCE_HASH_MISMATCH'
    assert row['resourceState']['diagnostics']==[dict(code=e['code'],message=e['message'],severity='error',tick=0,phase='game-runtime',systemId=None,objectId=None,moduleId=None,file='',line=0,column=0)]
    assert row['recovered']['tick']==row['final']['tick']==1 and row['stopped']['diagnostics']==[]
host_path='artifacts/r10-native-session-host-v1/run-qfiDTK/result.json';host=read(ROOT/host_path);bind(host_path)
assert host['correctness']=='PASS' and len(host['runs'])==3 and all(r['tick']==32 for r in host['runs'])
assert host['workerCrash']==dict(childExited=True,pendingRejected=True,residency=dict(worker=0,native=0,requests=0))
bind_many(host['hashes'].items())
guard_path='artifacts/r10-architecture/P68-01/run-HXBsEz/result.json';gate(guard_path,4)
original_control_path=base/'verification/original-control-before.json';original_control=read(original_control_path);bind(original_control_path);bind(original_control['actor'])
assert original_control['status']=='FAIL' and original_control['actualCode']=='TEST_SUITE_EMPTY' and original_control['expectedCode']=='NATIVE_STUDIO_COMMAND_UNSUPPORTED'
assert "assert.rejects(registry.executeAsync('test.run'), {\n    code: 'NATIVE_STUDIO_COMMAND_UNSUPPORTED'," in (ROOT/original_control['actor']).read_text(encoding='utf-8')
registry='studio/workspace/studio-command-registry.ts';assert before['hashes'][registry]==after['hashes'][registry]

controls=[]
for name,mutate in [
    ('lost-state-file',lambda x:x['failedState']['value']['diagnostics'][0].update(file='')),
    ('wrong-utf16-column',lambda x:x['failedState']['value']['diagnostics'][0].update(column=53)),
    ('trace-retains-generic-summary',lambda x:x['failedTrace']['value'].update(diagnostics=[])),
    ('repeated-state-contaminated',lambda x:x['repeatedState']['value']['diagnostics'][0].update(file='consumer-mutation.ts')),
    ('silent-partial-list',lambda x:x['failedState']['value']['diagnostics'].pop()),
    ('failure-leaks-after-recovery',lambda x:x['recovered']['value'].update(diagnostics=expected)),
    ('failed-owner-active',lambda x:x['failedState']['value'].update(sessionId='session:fake')),
    ('source-not-restored',lambda x:x.update(sourceRestored=False)),
]:
    corrupt=copy.deepcopy(rows[0]);mutate(corrupt)
    try:validate(corrupt)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__);bind(base/'verification/tsconfig.json');bind(base/'prepare-actor.py');bind(base/'verification/audit-type-binding-correction.json')
record=dict(identity='r17-compile-state-diagnostics-record/1',status='SCOPED_COMPILE_STATE_DIAGNOSTIC_REPAIR_VERIFIED',baseline=before_path,current=after_path,baselineFailures=9,currentCases=9,locatedCompilerErrors=18,stateAndTraceRowComparisons=54,recoveredTicks=18,completeMcpReplies=wire_replies,preparedDelivery=prepared_path,productChanges=changes,boundedContract=contract_path,publication=publication_path,publicationCases=3,publicationRecoveryTicks=6,originalHostRegression=host_path,dependencyGuard=guard_path,unresolvedOriginalControl=str(original_control_path),staticVerification=dict(lint=dict(exitCode=0,toolChunk='ce3a6f'),targetedTypecheck=dict(exitCode=0,toolChunk='38bb14')),corruptionControls=controls,bindings=bindings,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48',scope='Three presets through human registry, source MCP and private ordinary Rust/Electron MCP: failed state, failed trace and repeated state now retain all real compiler errors with UTF-16 locations; startup DTO is unchanged. Returned objects are detached, recovery advances actual Ticks and clears diagnostics. Three real publication/resource-error probes and exact 1MiB mapped-array boundaries pass.',limitations=['Original check-r10-native-studio-control.ts still has an unresolved historical test.run-unavailable assertion. It failed before this change, stopped at that assertion and is not counted as a passing control suite.', 'No GUI click-through, physical output, arbitrary semantic typecheck, solver rollback, performance/memory or full original-case qualification.', 'The mapped diagnostic array bound is separate from whole state, publication and MCP-envelope budgets. No claim of full transport admission from this bound.', 'Prior receipts binding runtime-control-service.ts or workspace-types.ts retain their historical closure. No unrelated long matrix is silently refreshed.'])
record['typeOnlySourceEvidence']=dict(path=type_path,beforeAuthority=type_epoch_path,reconstructedBefore=str(type_snapshot),beforeSha256=type_epoch['hashes'][type_path],method='Remove only five added optional fields from current bytes and require the exact historical dependency-guard hash. This is a verified reconstruction, not an original baseline snapshot or runtime bundle input.',currentSha256=changes[type_path]['after'])
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
