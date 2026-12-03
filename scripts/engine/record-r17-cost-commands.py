import copy
import hashlib
import json
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(path,expected=None):
 p=(ROOT/path).resolve()
 with p.open('rb') as stream:h=hashlib.file_digest(stream,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h
 return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
base=ROOT/'artifacts/engine-functional/r17-cost-commands';ep=base/'executions.json';e=read(ep);bind(ep)
gates={}
for key in ['baseline','current','lifecycleInitial','lifecycleIntermediate','lifecycle','guard']:
 path=ROOT/e[key]['path'];g=read(path);bind(path)
 historic=key in ['baseline','lifecycleInitial','lifecycleIntermediate']
 many([(path.parent/g['sourceSnapshots'][p],h) for p,h in g['hashes'].items()] if historic else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());gates[key]=g
 failed=key in ['baseline','lifecycleInitial']
 assert g['status']==('FAIL' if failed else 'PASS') and e[key]['exitCode']==int(failed)
 assert g['skips']==g['changedInputs']==[]
 assert len(g['failures'])==({'baseline':9,'lifecycleInitial':4}.get(key,0))
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
assert len(gates['current']['cases'])==9 and len(gates['lifecycle']['cases'])==5 and len(gates['guard']['cases'])==4
assert [c['id'] for c in gates['baseline']['cases']]==[c['id'] for c in gates['current']['cases']]
actor=ROOT/'scripts/engine/check-r17-cost-commands.mjs'
bind(actor,next(h for p,h in gates['baseline']['hashes'].items() if Path(p).resolve()==actor))
contract=ROOT/'docs/design/R17-COST-COMMANDS-v1.json'
bind(contract,next(h for p,h in gates['baseline']['hashes'].items() if Path(p).resolve()==contract))
for row in raw(gates['baseline']):
 assert row['status']=='FAIL' and len(row['requests'])==6
 for key in ['disabled','enabled','systems','resources','unsupported']:assert row[key].get('error')

prepared=read(e['prepared']['path']);bind(e['prepared']['path'])
for key in ['sources','copied','hashes']:many(prepared[key].items())
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
assert bind(Path(prepared['applicationRoot'])/'bin/game-runtime.exe')==bind('target/debug/game-runtime.exe')

def validate_report(report):
 assert report['version']=='native-cost-report/1' and report['qualification']=='NOT_EVALUATED'
 assert len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode('utf-8'))<=1048576
 assert report['status']=='OBSERVED'
 sample=report['sample']
 if report['domain']=='systems':
  data=sample['data'];assert data['format']=='native-system-cost/1'
  assert data['max_records']==256 and data['max_returned_bytes']==524288
  assert data['complete']==(data['dropped_records']==0) and len(data['records'])<=256
  assert sample['startTick']<sample['committedThroughTick'] and sample['failedTick'] is False
  for r in data['records']:
   assert r['system_id']=='system:neutral' and r['module_id']=='module:neutral' and r['source']=='scripts/neutral.ts'
   assert sample['startTick']<=r['tick']<sample['committedThroughTick']
   assert r['elapsed_ms']>=0 and r['call_succeeded'] is True
 else:
  assert report['domain']=='resource-fingerprints'
  prep=sample['preparation'];assert prep['version']=='native-resource-preparation-cost/1' and prep['operation']=='open' and prep['status']=='PREPARED'
  assert prep['projectRevision'] and sample['executionRevision']
  data=prep['data'];assert data['format']=='native-resource-fingerprint-cost/1'
  assert data['maxRecords']==256 and data['maxReturnedBytes']==524288
  assert data['complete']==(data['droppedRecords']==0) and len(data['records'])<=256
  for r in data['records']:assert r['operationSucceeded'] is True and r['path'] and r['resources'] and r['elapsedMs']>=0
 assert len(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8'))<=524288

rows=raw(gates['current']);wire_count=0;system_records=0;resource_records=0
assert {(r['preset'],r['entry']) for r in rows}=={(p,e) for p in ['2d','3d','mixed'] for e in ['human-service','source-mcp','packaged-mcp']}
for row in rows:
 assert row['status']=='PASS' and len(row['requests'])==15
 for key in ['repeated','nextSample','resources']:validate_report(row[key]['value'])
 assert row['disabled']['value']['status']==row['restartDisabled']['value']['status']=='DISABLED'
 assert row['noSession']['value']['status']=='NO_SESSION'
 assert row['unsupported']['value']['status']=='UNAVAILABLE' and row['unsupported']['value']['reason']=='NOT_IMPLEMENTED'
 assert row['invalid'].get('error') and row['preserved']['value']['sessionId']==row['enabled']['value']['sessionId']
 assert row['nextSample']['value']['sample']['committedThroughTick']==2
 assert row['repeated']['value']['sample']['session']==row['resources']['value']['sample']['session']==row['enabled']['value']['sessionId']
 assert row['restarted']['value']['sessionId']!=row['enabled']['value']['sessionId']
 # The actor deliberately mutates the first returned object. Verify the retained repeated read against the original wire/source values.
 assert row['systems']['value']['sample']['data']['records'][0]['source']=='consumer-mutation.ts'
 for key in ['repeated','nextSample']:system_records+=len(row[key]['value']['sample']['data']['records'])
 for r in row['resources']['value']['sample']['preparation']['data']['records']:
  path=Path(row['root'])/r['path'];assert path.stat().st_size==r['hashedBytes'];bind(path,r['contentHash']);resource_records+=1
 if row['entry']!='human-service':
  wire=Path(row['root'])/'wire.jsonl';replies=[json.loads(line) for line in wire.read_text(encoding='utf-8').splitlines()];assert len(replies)==16
  assert [r['id'] for r in replies]==list(range(1,17))
  for reply in replies:
   result=reply['result'];assert json.loads(result['content'][0]['text'])==result['structuredContent']
  assert replies[7]['result']['isError'] is True
  assert replies[3]['result']['structuredContent']==row['repeated']['value']
  assert replies[4]['result']['structuredContent']==row['resources']['value']
  wire_count+=len(replies)
  launch=read(str(wire)+'-launch.json')
  if row['entry']=='packaged-mcp':
   assert Path(launch['launch']['command']).resolve()==(Path(prepared['applicationRoot'])/'bin/aigame-mcp.exe').resolve()
   assert launch['launch']['env']['AIGAME_STUDIO_NODE_RUNTIME']==prepared['runtimeExecutable']
assert wire_count==96 and system_records==18 and resource_records==30
correction=read('docs/testing/R17-COST-LIFECYCLE-FIXTURE-CORRECTION-v1.json')
bind('docs/testing/R17-COST-LIFECYCLE-FIXTURE-CORRECTION-v1.json')
assert correction['originalActorSha256']==next(h for p,h in gates['lifecycleInitial']['hashes'].items() if p.endswith('check-r17-cost-lifecycle.mjs'))
for row in raw(gates['lifecycle']):
 assert row['status']=='PASS'
 if 'preset' in row:
  assert row['failed']['status']=='FAILED' and row['failed']['projectRevision'] is None
  assert row['recovered']['status']=='PREPARED' and row['recovered']['operation']=='save-revision'
  assert row['storageBoundary']=={'slot':'cost','version':3}
  assert row['restore']['operation']=='restore' and row['closedClears'] is True
 elif row['id']=='stale-read':
  assert row['invalid']==['NATIVE_COST_DOMAIN']*5 and len(row['unavailable'])==3
  assert all(r['status']=='UNAVAILABLE' and r['reason']=='NOT_IMPLEMENTED' for r in row['unavailable'])
 else:assert row['envelopeRejected'] is True and row['boundDiscoveryPreserved'] is True
host=read(e['host']['path']);bind(e['host']['path']);many(host['hashes'].items())
assert host['correctness']=='PASS' and len(host['runs'])==3 and all(r['tick']==32 for r in host['runs'])
assert host['workerCrash']['childExited'] is True and host['workerCrash']['pendingRejected'] is True
control=read(e['control']['path']);bind(e['control']['path']);many(control['hashes'].items())
assert control['originalActorStatus']=='FAIL' and control['historicalAssertion']['acceptedAsCurrentPass'] is False
adapt=read(e['control']['adaptation']);bind(e['control']['adaptation']);many(adapt['hashes'].items());bind(adapt['transformedPath'],adapt['transformedSha256'])
assert adapt['assertionsReplaced']==0 and adapt['oneHistoricalAssertionCaughtAndRecordedFail'] is True
assert e['static']['exitCode']==0 and (ROOT/e['static']['typecheckOutput']).read_text()=='';bind(e['static']['typecheckOutput'])
controls=[]
for name,source,mutate in [
 ('fabricated-qualified-status',rows[0]['repeated']['value'],lambda r:r.update(qualification='PASS')),
 ('wrong-system-address',rows[0]['repeated']['value'],lambda r:r['sample']['data']['records'][0].update(source='wrong.ts')),
 ('hidden-dropped-system-record',rows[0]['repeated']['value'],lambda r:r['sample']['data'].update(dropped_records=1)),
 ('invented-resource-budget',rows[0]['resources']['value'],lambda r:r['sample']['preparation']['data'].update(maxReturnedBytes=1048576)),
]:
 corrupted=copy.deepcopy(source);mutate(corrupted)
 try:validate_report(corrupted)
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['studio/runtime-host/native-resource-preparation-cost.ts','studio/runtime-host/native-project-session.ts','studio/runtime-host/native-session-host.ts','studio/workspace/runtime-session-worker.ts','studio/workspace/runtime-control-service.ts','studio/workspace/studio-command-registry.ts','studio/commands/native-live-tools.ts','studio/server/engine-mcp-server.ts','studio/server/mcp-wire-admission.ts']
bind(__file__)
result=dict(identity='r17-cost-commands-record/1',status='SCOPED_ORDINARY_COST_COMMANDS_IMPLEMENTED',executions=str(ep),baseline=e['baseline']['path'],current=e['current']['path'],lifecycle=e['lifecycle']['path'],prepared=e['prepared']['path'],baselineFailures=9,entryCases=9,lifecycleCases=5,fullMcpReplies=96,systemRows=18,resourceRows=30,originalHostRuns=3,dependencyGuardCases=4,controlOriginalStatus='FAIL_WITH_SCOPED_CONTINUATION_PASS',productChanges={p:bind(p) for p in changes},bindings=bindings,corruptionControls=controls,scope='Explicit native-cost-observation/1 selection and bounded runtime.read_costs for system callbacks and resource fingerprints through human registry, source MCP and private packaged Rust/Electron MCP. Defaults off, latest-only detached reports, session replacement invalidation, source/execution revisions distinguished.',limitations=['No GUI click-through or ordinary bound live Studio interaction qualification; human-service is the actual command registry and bound discovery is a targeted schema check.','Resource decode, GPU residency and backend phases explicitly UNAVAILABLE/NOT_IMPLEMENTED.','Observed elapsed wall time is not CPU time, total Tick/frame cost or performance/observer/memory qualification.','Failed preparation records do not establish persistence/solver/external I/O rollback. Recovery test deliberately rejects storage after checkpoint_physics reaches the callback.','Controlled delayed RPC and oversized complete envelope validate boundaries, not high-load timing or large-media capacity.','Original control test.run historical assertion still FAIL; scoped continuation is not original-suite acceptance.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=base));path=out/'record.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),entryCases=9,lifecycleCases=5,fullMcpReplies=wire_count)))
