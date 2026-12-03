import copy,hashlib,json,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','packaged','lifecycle','regression','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 assert g['changedInputs']==g['skips']==[];gates[name]=g
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
old=gates['baseline'];assert old['status']=='FAIL' and len(old['cases'])==len(old['failures'])==4
for row in raw(old):
 assert row['status']=='FAIL' and len(row['requests'])==1
 assert row['requests'][0]['error']['code']==('WORKSPACE_COMMAND_UNKNOWN' if row['entry']=='human-service' else 'ENGINE_MCP_TOOL_NOT_FOUND')
contract=ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v1.json';bind(contract,next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==contract))
assert [c['id'] for c in old['cases']]==[c['id'] for c in gates['current']['cases']]
assert gates['current']['status']==gates['packaged']['status']=='PASS' and len(gates['current']['cases'])==4 and len(gates['packaged']['cases'])==2
def validate(report,started):
 assert report['version']=='native-player-diagnostic-session/1' and report['sessionId']==started['sessionId'] and report['projectRevision']==started['projectRevision']
 assert report['scope']=='launch-project-and-player-lifetime' and report['qualification']=='NOT_EVALUATED'
 sample=report['sample'];assert set(sample)=={'protocol','requestId','owner','status','scope','qualification','data','error'}
 assert sample['owner']==started['playerOwner'] and sample['protocol']=='native-player-diagnostics/1' and sample['status']=='OBSERVED' and sample['scope']=='player-lifetime-decoder-invocations' and sample['qualification']=='NOT_EVALUATED' and sample['error'] is None
 data=sample['data'];assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['records'] and len(data['records'])+data['inFlightRecords']<=256 and data['complete']==(data['inFlightRecords']==0 and data['droppedRecords']==0)
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288 and len(json.dumps(report,separators=(',',':'),ensure_ascii=False).encode())<=1048576
 for record in data['records']:
  assert record['resource']['id']=='content:sha256/'+record['resource']['sha256'] and record['elapsedMs']>=0
  assert record['succeeded'] and record['errorCode'] is None and not record['panicked']
owners=set();sessions=set();requests=0;wire_count=0;rows=[]
for name in ['current','packaged']:
 g=gates[name];assert g['failures']==[]
 for row in raw(g):
  rows.append(row);assert row['status']=='PASS';requests+=len(row['requests'])
  assert row['initial']['value']['state']=='IDLE' and row['invalid']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
  for start_key,read_key,stop_key in [('start','read','stop'),('restart','newRead','finalStop')]:
   start=row[start_key]['value'];assert start['state']=='RUNNING' and start['diagnosticState']=='attached' and not start['forced'] and not start['graceful'] and start['errorCode'] is None
   assert start['sessionId'].startswith('player:') and start['playerOwner'].startswith('session:') and re.fullmatch('[a-f0-9]{64}',start['projectRevision'])
   assert 0<start['copiedFiles']<=4096 and 0<start['copiedBytes']<=512*1024*1024
   owners.add(start['playerOwner']);sessions.add(start['sessionId']);validate(row[read_key]['value'],start)
   for record in row[read_key]['value']['sample']['data']['records']:
    path=Path(row['root'])/record['resource']['path'];bind(path,record['resource']['sha256']);assert path.stat().st_size==record['inputBytes']
   stop=row[stop_key]['value'];assert stop['sessionId']==start['sessionId'] and stop['state']=='CLOSED' and stop['forced'] and not stop['graceful'] and stop['errorCode'] is None and stop['diagnosticState']=='unavailable'
  assert row['busy']['error']['code']=='PLAYER_DIAGNOSTIC_BUSY' and row['stale']['error']['code']==row['oldStop']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE' and row['closedRead']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_CLOSED'
  if row['entry']!='human-service':
   path=Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl';wire=[json.loads(l) for l in path.read_text().splitlines()];assert len(wire)==len(row['requests']);wire_count+=len(wire)
   for reply,call in zip(wire,row['requests']):
    result=reply['result'];assert result['structuredContent']==call.get('error',call.get('value'))
    assert bool(result.get('isError'))==('error' in call) and len(json.dumps(reply,separators=(',',':'),ensure_ascii=False).encode())+1<=3*1048576+8192
assert len(rows)==6 and len(owners)==len(sessions)==12 and requests==84 and wire_count==56
life=gates['lifecycle'];assert life['status']=='PASS' and len(life['cases'])==5 and life['failures']==[]
lr={r['id']:r for r in raw(life)};assert all(r['status']=='PASS' for r in lr.values())
assert lr['failure']['owner']['state']=='CLOSED' and lr['failure']['owner']['playerOwner'] is None and not lr['failure']['owner']['forced'] and lr['failure']['scratchRestored']
assert lr['cancel']['preparing']['state']=='PREPARING' and lr['cancel']['stopped']['state']=='CLOSED' and not lr['cancel']['stopped']['forced'] and lr['cancel']['scratchRestored']
assert lr['dispose']['started']['state']=='RUNNING' and lr['dispose']['closed']['state']=='CLOSED' and lr['dispose']['closed']['forced'] and lr['dispose']['scratchRestored']
bridge=lr['bridge'];assert bridge['sharedOwner'] and len(bridge['discovered'])==4 and len(bridge['calls'])==4
bstart=bridge['calls'][0]['reply']['result']['structuredContent'];bread=bridge['calls'][1]['reply']['result']['structuredContent'];validate(bread,bstart)
assert bridge['calls'][2]['reply']['result']['isError'] and bridge['calls'][3]['reply']['result']['structuredContent']['state']=='CLOSED'
assert lr['envelope']['rejectedOversized']
reg=gates['regression'];assert reg['status']=='PASS' and len(reg['cases'])==12 and reg['failures']==[]
for row in raw(reg):assert row['status']=='PASS'
guard=gates['guard'];assert guard['status']=='PASS' and len(guard['cases'])==4 and guard['failures']==[]
prepared=read(e['prepared']['path']);bind(e['prepared']['path']);assert e['prepared']['exitCode']==e['static']['exitCode']==0
assert prepared['status']=='PREPARED_NOT_MEASURED' and prepared['installed'] is False and prepared['activeClientReplaced'] is False
for field in ['sources','copied','hashes']:many(prepared[field].items())
assert any(p.endswith('player-diagnostic-worker/worker.js') or p.endswith('player-diagnostic-worker\\worker.js') for p in prepared['hashes'])
prior=read(e['priorHostReceipt']);bind(e['priorHostReceipt'])
for field in ['productChanges','currentArtifacts']:many(prior[field].items())
controls=[]
for name,mutate in [('wrong-host-session',lambda v:v.update(sessionId='player:wrong')),('wrong-source-revision',lambda v:v.update(projectRevision='0'*64)),('wrong-player-owner',lambda v:v['sample'].update(owner='session:wrong')),('invent-execution-success',lambda v:v['sample'].update(succeeded=True))]:
 value=copy.deepcopy(rows[0]['read']['value']);mutate(value)
 try:validate(value,rows[0]['start']['value'])
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['studio/workspace/player-diagnostic-worker.ts','studio/workspace/player-diagnostic-service.ts','studio/commands/player-diagnostic-commands.ts','studio/commands/native-live-tools.ts','studio/workspace/studio-command-registry.ts','studio/server/engine-mcp-server.ts','studio/server/mcp-wire-admission.ts','scripts/build-electron.mjs']
bind(__file__);bind(BASE/'auditor-before-bridge-count-correction.py')
result=dict(identity='r17-player-diagnostic-commands-record/1',status='SCOPED_PLAYER_DIAGNOSTIC_COMMANDS_IMPLEMENTED',executions=str(ep),baselineUnknownCommandFailures=4,humanSourceCases=4,packagedCases=2,ownedPlayerStarts=12,observedReplies=12,forcedStops=12,commandRequests=requests,mcpWireReplies=wire_count,lifecycleCases=5,additionalLifecycleOwnedPlayers=2,bridgeDiscoveredTools=4,originalCostRegressionCases=12,dependencyGuardCases=4,isolatedPrepared=e['prepared']['path'],actorEvolution=e['actorEvolution'],productChanges={p:bind(p) for p in changes},currentArtifacts=prior['currentArtifacts'],bindings=bindings,corruptionControls=controls,scope='Explicit Player diagnostic start/status/read/stop commands now share a project-owned lifecycle in human registry, standalone source/isolated packaged MCP and live Studio HTTP bridge. Worker compiles existing Player DTOs and stages hash-checked resources; exact host session plus Player lifetime guards reads and stop. No user-supplied executable/path/PID, no source mutation or release installation.',limitations=['RUNNING means the owned native process attached its diagnostic channel. These command actors establish process/ownership and real decoder calls, not measured presented frames, GUI interaction, audio-signal quality or performance qualification.','Stop and workspace disposal use forced OS termination; graceful=false. No save, solver rollback, audio teardown or external-I/O rollback is implied. A stopping timeout retains ownership.','Existing audio-device-stdio remains incompatible with the diagnostic protocol. Tested games retain ordinary audio playback, but simultaneous host device-control/diagnostic multiplexing is not implemented.','Launch projectRevision identifies the compiled/staged source snapshot; it is not a current source revision, scene or Tick. CPU decoder history is not GPU adoption.','Private packaged MCP was rebuilt under artifacts only. No installed client was updated or restarted. Dedicated Studio GUI presentation and whole-product qualification remain pending.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
