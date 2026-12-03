import copy,hashlib,json,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v2';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','packaged','lifecycle','client','retirement','v1Commands','v1Lifecycle','v1Client','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 assert g['changedInputs']==g['skips']==[];gates[name]=g
 if name!='baseline':assert g['status']=='PASS' and g['failures']==[] and all(c['status']=='PASS' for c in g['cases'])
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
old=gates['baseline'];assert old['status']=='FAIL' and len(old['cases'])==len(old['failures'])==4
for row in raw(old):
 assert row['status']=='FAIL' and len(row['requests'])==3 and row['start']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
 assert row['initial']['value']['state']=='IDLE' and 'sessionId' not in row['start'].get('value',{})
for relative in ['scripts/engine/check-r17-player-diagnostic-commands-v2.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v2.json']:
 bind(relative,next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==ROOT/relative))
assert [c['id'] for c in old['cases']]==[c['id'] for c in gates['current']['cases']]
def validate(report,started):
 assert report['version']=='native-player-diagnostic-session/2' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='launch-project-and-player-lifetime' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert set(sample)=={'protocol','requestId','owner','status','qualification','data','error'}
 assert sample['owner']==started['playerOwner'] and sample['protocol']=='native-player-control/1' and sample['status']=='OBSERVED' and sample['qualification']=='NOT_EVALUATED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['records'] and len(data['records'])+data['inFlightRecords']<=256 and data['complete']==(data['inFlightRecords']==0 and data['droppedRecords']==0)
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288 and len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 for record in data['records']:
  assert record['resource']['id']=='content:sha256/'+record['resource']['sha256'] and record['elapsedMs']>=0
  assert record['succeeded'] and record['errorCode'] is None and not record['panicked']
def stopped(value,started):
 assert value['sessionId']==started['sessionId'] and value['playerOwner']==started['playerOwner'] and value['version']=='native-player-diagnostic-session/2'
 assert value['state']=='CLOSED' and value['forced'] is False and value['graceful'] is True and value['exitCode']==0 and value['errorCode'] is None and not value['disposalFallback']
 witness=value['closeWitness'];assert set(witness)=={'teardownComplete','tick','workerReleased','audioReleased','rendererReleased','windowReleased'}
 assert type(witness['tick']) is int and witness['tick']>=0 and all(v is True for k,v in witness.items() if k!='tick')
owners=set();sessions=set();requests=0;wire_count=0;rows=[];inventories=0;stale=0
for name,total in [('current',4),('packaged',2)]:
 g=gates[name];assert len(g['cases'])==total
 for row in raw(g):
  rows.append(row);assert row['status']=='PASS';requests+=len(row['requests'])
  assert row['initial']['value']['state']=='IDLE' and row['invalid']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
  for sk,rk,ck in [('start','read','stop'),('restart','newRead','finalStop')]:
   start=row[sk]['value'];assert start['state']=='RUNNING' and start['diagnosticState']=='attached' and not start['forced'] and not start['graceful'] and start['closeWitness'] is None and start['errorCode'] is None
   assert start['sessionId'].startswith('player:') and start['playerOwner'].startswith('session:') and re.fullmatch('[a-f0-9]{64}',start['projectRevision'])
   assert 0<start['copiedFiles']<=4096 and 0<start['copiedBytes']<=512*1024*1024
   owners.add(start['playerOwner']);sessions.add(start['sessionId']);validate(row[rk]['value'],start);stopped(row[ck]['value'],start)
   for record in row[rk]['value']['sample']['data']['records']:
    p=Path(row['root'])/record['resource']['path'];bind(p,record['resource']['sha256']);assert p.stat().st_size==record['inputBytes']
  discovery=row['discovery']['value'];assert discovery['sessionId']==row['start']['value']['sessionId'] and discovery['playerOwner']==row['start']['value']['playerOwner'] and discovery['source']=='attach-snapshot'
  if discovery['audio'] is not None:
   inventories+=1;first=row['audio']['value'];assert first['source']=='request-reply' and first['audio']['hostSession']==discovery['audio']['hostSession']
   if 'audioRetry' in row:
    stale+=1;assert first['audio']['error']['code']=='NATIVE_AUDIO_INVENTORY_STALE'
   final=row.get('audioRetry',row['audio'])['value']['audio'];assert final['error'] is None and final['devices'] and final['protocol']=='native-audio-device/1'
  assert row['badAudio']['error']['code']=='PLAYER_CONTROL_PROTOCOL' and row['staleAudio']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
  assert row['busy']['error']['code']=='PLAYER_DIAGNOSTIC_BUSY' and row['stale']['error']['code']==row['oldStop']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and row['closedRead']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_CLOSED'
  if row['entry']!='human-service':
   wire=[json.loads(l) for l in (Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl').read_text().splitlines()];assert len(wire)==len(row['requests']);wire_count+=len(wire)
   for reply,call in zip(wire,row['requests']):
    assert reply['result']['structuredContent']==call.get('error',call.get('value')) and bool(reply['result'].get('isError'))==('error' in call)
    assert len(json.dumps(reply,separators=(',',':'),ensure_ascii=False).encode())+1<=3*1048576+8192
assert len(rows)==6 and len(owners)==len(sessions)==12 and inventories==3
life=gates['lifecycle'];assert len(life['cases'])==6
lr={r['id']:r for r in raw(life)};assert all(r['status']=='PASS' for r in lr.values())
assert lr['failure']['owner']['state']=='CLOSED' and lr['failure']['owner']['playerOwner'] is None and not lr['failure']['owner']['graceful'] and lr['failure']['scratchRestored']
assert lr['cancel']['preparing']['state']=='PREPARING' and lr['cancel']['stopped']['state']=='CLOSED' and not lr['cancel']['stopped']['forced'] and not lr['cancel']['stopped']['graceful'] and lr['cancel']['scratchRestored']
stopped(lr['dispose']['closed'],lr['dispose']['started']);assert lr['dispose']['scratchRestored']
bridge=lr['bridge'];assert bridge['sharedOwner'] and len(bridge['discovered'])==5 and 'player.diagnostics.audio' in bridge['discovered'] and len(bridge['calls'])==5
calls=bridge['calls'];bstart=calls[0]['reply']['result']['structuredContent'];validate(calls[1]['reply']['result']['structuredContent'],bstart)
assert calls[2]['name']=='player.diagnostics.audio' and calls[2]['reply']['result']['structuredContent']['playerOwner']==bstart['playerOwner']
assert calls[3]['reply']['result']['isError'];stopped(calls[4]['reply']['result']['structuredContent'],bstart)
f=lr['stop-failure'];assert f['controlledCloseFailure'] and f['pending']['state']=='STOPPING' and not f['pending']['forced'] and not f['pending']['graceful']
assert f['forced']['state']=='CLOSED' and f['forced']['forced'] and not f['forced']['graceful'] and f['forced']['closeWitness'] is None
assert lr['envelope']['rejectedOversized']
rr={r['id']:r for r in raw(gates['retirement'])};assert len(rr)==6 and all(r['status']=='PASS' and r['controlledProcess'] for r in rr.values())
for name,r in rr.items():
 assert r['final']['graceful']==(name in ['witness-exit0','witness-timeout-retry'])
 if r['final']['closeWitness'] is not None:assert r['returnedWitnessIsolated']
assert rr['witness-timeout-retry']['pending']['state']=='STOPPING' and not rr['witness-timeout-retry']['pending']['graceful'] and len(rr['witness-timeout-retry']['writes'])==1
assert rr['dispose-failed-close-force']['final']['disposalFallback'] and rr['dispose-failed-close-force']['final']['forced'] and rr['dispose-failed-close-force']['kills']==1
assert len(gates['client']['cases'])==6 and len(raw(gates['client']))==6
for r in raw(gates['client']):assert r['status']=='PASS'
for name,total in [('v1Commands',4),('v1Lifecycle',5),('v1Client',8),('guard',4)]:assert len(gates[name]['cases'])==total
for row in raw(gates['v1Commands']):
 assert row['status']=='PASS'
 for key in ['stop','finalStop']:assert row[key]['value']['forced'] and not row[key]['value']['graceful'] and row[key]['value']['version']=='native-player-diagnostic-session/1'
for row in raw(gates['v1Lifecycle']):assert row['status']=='PASS'
prepared=read(e['prepared']['path']);bind(e['prepared']['path']);assert e['prepared']['exitCode']==0 and prepared['installed'] is False and prepared['activeClientReplaced'] is False
for field in ['sources','copied','hashes']:many(prepared[field].items())
assert any(p.replace('\\','/').endswith('player-diagnostic-worker/worker.js') for p in prepared['hashes'])
assert all(info['exitCode']==0 for info in e['static'].values())
prior=read(e['priorCommandsReceipt']);bind(e['priorCommandsReceipt'])
for p in ['scripts/engine/check-r17-player-diagnostic-commands.mjs','scripts/engine/check-r17-player-diagnostic-lifecycle.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v1.json']:
 bind(p,prior['bindings'][str(ROOT/p)])
native=read(e['priorNativeReceipt']);bind(e['priorNativeReceipt'])
for field in ['productChanges','currentArtifacts']:many(native[field].items())
controls=[]
for name,mutate in [('missing-witness',lambda v:v.update(closeWitness=None)),('nonzero-exit',lambda v:v.update(exitCode=1)),('forced-graceful',lambda v:v.update(forced=True)),('invent-rollback',lambda v:v['closeWitness'].update(rollbackComplete=True))]:
 value=copy.deepcopy(rows[0]['stop']['value']);mutate(value)
 try:stopped(value,rows[0]['start']['value'])
 except (AssertionError,TypeError):controls.append(name)
 else:raise AssertionError(name)
changes=['studio/workspace/player-diagnostic-service.ts','studio/contracts/native-player-control.ts','studio/contracts/native-player-diagnostics.ts','studio/runtime-host/adapters/native-player-control-client.ts','studio/commands/player-diagnostic-commands.ts','studio/server/engine-mcp-server.ts','studio/server/mcp-wire-admission.ts']
bind(__file__)
result=dict(identity='r17-player-diagnostic-commands-record/2',status='SCOPED_PLAYER_DIAGNOSTIC_V2_IMPLEMENTED',executions=str(ep),baselineVersionFailures=4,humanSourceCases=4,packagedCases=2,ownedPlayerStarts=12,observedReplies=12,gracefulStops=12,commandRequests=requests,mcpWireReplies=wire_count,audioInventorySuccesses=inventories,explicitAudioRevisionRetries=stale,lifecycleCases=6,additionalLifecycleOwnedPlayers=3,bridgeDiscoveredTools=5,controlledProtocolCases=6,controlledRetirementCases=6,originalV1CommandCases=4,originalV1LifecycleCases=5,originalV1ClientCases=8,dependencyGuardCases=4,isolatedPrepared=e['prepared']['path'],productChanges={p:bind(p) for p in changes},currentArtifacts=native['currentArtifacts'],bindings=bindings,corruptionControls=controls,scope='Explicit v2 Player diagnostic sessions use native combined control in human registry, source/isolated packaged MCP and the live Studio HTTP bridge. Audio discovery and original typed device requests share the owned pipe; graceful stop requires detached validated release witness and actual exit0/no signal. Failed stop retains ownership; force and disposal fallback are explicitly reported. v1 remains explicitly forced.',limitations=['RUNNING means diagnostic attachment, not measured rendering or GUI acceptance. Command actors prove real process ownership and decoder/device requests, not audio signal quality or performance.','Six controlled host retirement cases replace only the main-thread child transport after real worker preparation. They are failure/state evidence, not extra real windows.','Audio acceptance covers discovery and inventory including explicit stale-revision recovery, not physical switching/playback quality or the deferred second endpoint.','Close witness is not a save or solver/external-I/O rollback receipt. No GUI, complete file/field/Tick attribution, GPU/backend attribution, observer overhead, whole-memory or performance qualification.','Isolated bundles rebuilt and exercised only under artifacts; installed client unchanged.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),requests=requests,wireReplies=wire_count)))
