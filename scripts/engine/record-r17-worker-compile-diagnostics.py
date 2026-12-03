import copy
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(p,expected=None):
    p=(ROOT/Path(p)).resolve();h=hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h==expected,str(p)
    assert str(p) not in bindings or bindings[str(p)]==h
    bindings[str(p)]=h;return h
def gate(path,count,historical=False):
    p=ROOT/path;r=read(p);bind(p)
    status='FAIL' if historical else 'PASS'
    assert r['status']==status and len(r['cases'])==count and all(c['status']==status for c in r['cases'])
    assert r['skips']==[] and r['changedInputs']==[] and len(r['failures'])==(count if historical else 0)
    for q,h in r['hashes'].items():
        if q in r.get('sourceSnapshots',{}):bind(p.parent/r['sourceSnapshots'][q],h)
        if not historical:bind(q,h)
    for q,h in r.get('artifactHashes',{}).items():bind(q,h)
    print(json.dumps(dict(auditedGate=path,bindings=len(bindings))),flush=True)
    return r

base=ROOT/'artifacts/engine-functional/r17-worker-compile-diagnostics';out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
before_path='artifacts/engine-functional/R17/worker-compile-diagnostics/run-IfJwhU/result.json'
after_path='artifacts/engine-functional/R17/worker-compile-diagnostics/run-5ndHpk/result.json'
before=gate(before_path,9,True);after=gate(after_path,9)
actor='scripts/engine/check-r17-worker-compile-diagnostics.mjs'
assert before['hashes'][actor]==after['hashes'][actor]
assert [c['id'] for c in before['cases']]==[c['id'] for c in after['cases']]
raw=lambda r:read(next(p for p in r['artifactHashes'] if p.endswith('observations.json')))
old_rows,rows=raw(before),raw(after)
profile=read(ROOT/'docs/testing/R17-WORKER-COMPILE-DIAGNOSTICS-v1.json')
source=read(ROOT/profile['sourceProfile']);fixture=read(ROOT/profile['fixture'])
expected=[]
for line_number,line in enumerate(source['source'].splitlines(),1):
    if ' = ;' not in line:continue
    offset=line.index(';',line.index(' = ;'));column=len(line[:offset].encode('utf-16-le'))//2+1
    expected.append(dict(path=source['path'],code='TS1109',message='Expression expected.',severity='error',source='typescript',location=dict(status='AVAILABLE',line=line_number,column=column,endLine=line_number,endColumn=column+1)))
assert len(expected)==2
assert {(r['preset'],r['entry']) for r in rows}=={(s['preset'],e) for s in fixture['presets'] for e in profile['entries']}
commands=['runtime.start','runtime.read_state','runtime.start','runtime.advance_ticks','runtime.stop','runtime.read_state']
def lifecycle(row):
    assert row['sourceRestored'] is True
    assert [q['command'] for q in row['requests']]==commands
    assert row['requests'][0]['args']==dict(ticks=1,continuous=False,recordInputs=False,seed=1701)
    assert row['failedState']['value']['status']=='failed' and 'sessionId' not in row['failedState']['value']
    recovered=row['recovered']['value'];advanced=row['advanced']['value']
    assert recovered['status']=='paused' and recovered['tick']==1 and recovered['sessionId'].startswith('session:')
    assert advanced['status']=='paused' and advanced['tick']==2 and advanced['sessionId']==recovered['sessionId'] and advanced['generation']==recovered['generation']
    assert recovered['diagnostics']==advanced['diagnostics']==[]
    assert row['stopped']['value']['status']==row['finalState']['value']['status']=='stopped'
    assert 'sessionId' not in row['finalState']['value']
    if row['entry']=='human-service':assert row['idleResidency']==dict(idle=0,retiring=0)
def validate(row):
    assert row['status']=='PASS' and row['expected']==expected;lifecycle(row)
    error=row['failed']['error']
    assert error['code']=='NATIVE_COMPILE_FAILED' and error['message']==source['path']
    assert error['details']==dict(version='native-compile-diagnostics/1',path=source['path'],diagnosticsStatus='COMPLETE',maxReturnedBytes=1048576,diagnostics=expected)
    assert row['requests'][0]['error']==error

wire_replies=0
for old,row in zip(old_rows,rows):
    validate(row);lifecycle(old)
    assert old['status']=='FAIL' and (old['preset'],old['entry'])==(row['preset'],row['entry'])
    assert old['failed']['error']['code']=='NATIVE_COMPILE_FAILED' and old['failed']['error']['details']==['Expression expected.']*2
    seed=next(s for s in fixture['presets'] if s['preset']==row['preset'])
    for p,h in seed['sourceHashes'].items():bind(Path(row['root'])/p,h)
    # An explicitly retained next gap: persistent state still has the old
    # generic failure summary. This repair covers the startup error response.
    state=row['failedState']['value']['diagnostics']
    assert len(state)==1 and state[0]['file']=='' and state[0]['line']==state[0]['column']==0
    if row['entry']!='human-service':
        wire=Path(row['root'])/'wire.jsonl'
        replies=[json.loads(line) for line in wire.read_text(encoding='utf-8').splitlines()]
        assert [r['id'] for r in replies]==list(range(1,7))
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
assert wire_replies==36

product='studio/workspace/runtime-session-worker.ts'
old=((ROOT/before_path).parent/before['sourceSnapshots'][product]).read_text(encoding='utf-8');current=(ROOT/product).read_text(encoding='utf-8')
assert current==old.replace("import { ProjectError } from '../contracts/project.ts';", "import { ProjectError } from '../contracts/project.ts';\nimport { NativeCompileError } from '../contracts/native-compile-error.ts';").replace('details: e.details,','details: error instanceof NativeCompileError ? error.diagnosticDetails : e.details,')
patch=out/'runtime-session-worker.ts.diff';patch.write_text(''.join(difflib.unified_diff(old.splitlines(True),current.splitlines(True))),encoding='utf-8');bind(patch)
changes={product:dict(before=before['hashes'][product],after=bind(product),diff=str(patch))}
prior=read(ROOT/profile['baselineDelivery'])
drift=[p for p,h in prior['sources'].items() if (ROOT/p).is_file() and hashlib.sha256((ROOT/p).read_bytes()).hexdigest()!=h]
assert drift==[product],drift
prepared_path='artifacts/engine-functional/r17-mcp-output-native/prepared-HsJgWH/prepared.json';prepared=read(ROOT/prepared_path);bind(prepared_path)
for p,h in {**prepared['sources'],**prepared['copied'],**prepared['hashes']}.items():bind(p,h)
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
host_path='artifacts/r10-native-session-host-v1/run-PslZur/result.json';host=read(ROOT/host_path);bind(host_path)
assert host['correctness']=='PASS' and len(host['runs'])==3 and all(r['tick']==32 for r in host['runs'])
assert host['workerCrash']==dict(childExited=True,pendingRejected=True,residency=dict(worker=0,native=0,requests=0))
for p,h in host['hashes'].items():bind(p,h)
guard_path='artifacts/r10-architecture/P68-01/run-VUBOPH/result.json';gate(guard_path,4)
controls=[]
for name,mutate in [
    ('dropped-location',lambda x:x['failed']['error']['details']['diagnostics'][0].pop('location')),
    ('wrong-compiler-code',lambda x:x['failed']['error']['details']['diagnostics'][0].update(code='TS9999')),
    ('partial-diagnostics',lambda x:x['failed']['error']['details']['diagnostics'].pop()),
    ('failed-owner-advertised-active',lambda x:x['failedState']['value'].update(sessionId='session:fake')),
    ('no-recovery-tick',lambda x:x['advanced']['value'].update(tick=1)),
    ('source-not-restored',lambda x:x.update(sourceRestored=False)),
    ('idle-worker-left',lambda x:x.update(idleResidency=dict(idle=1,retiring=0))),
]:
    corrupt=copy.deepcopy(rows[0]);mutate(corrupt)
    try:validate(corrupt)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__);bind(base/'verification/tsconfig.json')
record=dict(identity='r17-worker-compile-diagnostics-record/1',status='SCOPED_WORKER_COMPILE_DIAGNOSTIC_REPAIR_VERIFIED',baseline=before_path,current=after_path,baselineFailures=9,currentCases=9,locatedCompilerErrors=18,recoveredTicks=18,completeMcpReplies=wire_replies,preparedDelivery=prepared_path,productChanges=changes,originalHostRegression=host_path,dependencyGuard=guard_path,staticVerification=dict(lintAndTypecheck=dict(exitCode=0,toolChunk='23b6e2')),corruptionControls=controls,bindings=bindings,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48',scope='Ordinary runtime startup with recordInputs=false reaches actual native-session Worker compilation. Three presets through human registry, source MCP and private ordinary Rust/Electron MCP preserve full compiler error diagnostics, remain failed without an active session, restore source, advance two real Ticks and stop. Other worker error forwarding and lifecycle source is unchanged.',limitations=['runtime.read_state still loses compiler file/line/column in its stored failure summary; explicitly observed in all nine rows and remains a functional follow-up.', 'No actual GUI clicks, physical output, solver rollback, performance/memory or complete original-case qualification.', 'Observed failed/stop state and original host cleanup tests do not establish every allocation or external-I/O rollback.', 'Previous full source closures binding runtime-session-worker.ts remain historical; do not rerun unrelated long matrices or label them current.'])
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
