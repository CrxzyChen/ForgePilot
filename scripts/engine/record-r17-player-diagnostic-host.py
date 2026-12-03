import copy,hashlib,json,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-host';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','firstImplementation','current','guard']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 historical=name in ['baseline','firstImplementation']
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if historical else g['hashes'].items())
 many(g.get('artifactHashes',{}).items());assert e[name]['exitCode']==(1 if historical else 0)
 gates[name]=g;assert g['changedInputs']==g['skips']==[]
old=gates['baseline'];first=gates['firstImplementation'];current=gates['current']
assert old['status']=='FAIL' and len(old['failures'])==len(old['cases'])==7
assert all('ERR_MODULE_NOT_FOUND' in c['error'] for c in old['cases'])
assert first['status']=='FAIL' and len(first['failures'])==2
assert current['status']=='PASS' and len(current['cases'])==8 and current['failures']==[]
assert [c['id'] for c in current['cases']][:7]==[c['id'] for c in old['cases']]
contract=ROOT/'docs/design/R17-PLAYER-DIAGNOSTIC-HOST-v1.json'
bind(contract,next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==contract))
actor=ROOT/'scripts/engine/check-r17-player-diagnostic-host.mjs'
assert bind(actor)!=next(h for p,h in old['hashes'].items() if (ROOT/p).resolve()==actor)
bind(e['correction']);assert read(e['correction'])['baseline']==e['baseline']['path']
for row in first['cases'][:2]:assert row['status']=='FAIL' and 'Invalid Player diagnostic response' in row['error']
for p in first['artifactHashes']:
 if p.endswith('.stderr.txt'):assert '--profile-frames requires ordinary native window trace' in (ROOT/p).read_text()
def validate(reply,owner,request_id):
 assert set(reply)=={'protocol','requestId','owner','status','scope','qualification','data','error'}
 assert reply['protocol']=='native-player-diagnostics/1' and reply['owner']==owner and reply['requestId']==request_id
 assert reply['status']=='OBSERVED' and reply['error'] is None and reply['qualification']=='NOT_EVALUATED' and reply['scope']=='player-lifetime-decoder-invocations'
 data=reply['data'];assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['complete']==(data['inFlightRecords']==0 and data['droppedRecords']==0)
 assert len(data['records'])+data['inFlightRecords']<=256
 assert len(json.dumps(data,separators=(',',':'),ensure_ascii=False).encode())<=524288
 assert len(json.dumps(reply,separators=(',',':'),ensure_ascii=False).encode())<=540672
 for record in data['records']:
  assert record['resource']['id']=='content:sha256/'+record['resource']['sha256']
  assert record['elapsedMs']>=0 and record['succeeded'] and not record['panicked'] and record['errorCode'] is None
raw=next(p for p in current['artifactHashes'] if p.endswith('observations.json'));rows=read(raw);assert len(rows)==8 and all(r['status']=='PASS' for r in rows)
owners=set();wire_reads=0;terminal_counts={}
for row in rows[:2]:
 assert row['closed']=={'code':0,'signal':None} and row['detachedAlive'] and row['window']['framesPresented']==180
 owner=row['owner'];owners.add(owner)
 wire=(Path(raw).parent/(row['id']+'.stdout.jsonl')).read_text();values=[json.loads(line) for line in wire.splitlines() if line]
 diagnostics=[v for v in values if v.get('protocol')=='native-player-diagnostics/1'];assert len(diagnostics)==3 and diagnostics[0]['status']=='ATTACHED' and diagnostics[0]['owner']==owner
 for i,reply in enumerate(diagnostics[1:],1):validate(reply,owner,f'host:read:{i}');wire_reads+=1
 assert row['second']==diagnostics[2] and row['second']['data']['records']
 # The actor intentionally mutates the first caller result, leaving the actual pipe evidence intact.
 assert row['first']['data']['records']==[] and diagnostics[1]['data']['records']
 terminal=row['terminal'];assert terminal==next(v for v in values if v.get('version')=='native-player-live-decode/1')
 assert terminal['succeeded'] and terminal['complete'] and terminal['outstandingContexts']==0 and terminal['owner']==owner
 for record in terminal['data']['records']:terminal_counts[record['phase']]=terminal_counts.get(record['phase'],0)+1
assert len(owners)==2 and wire_reads==4 and sum(terminal_counts.values())==11
by_id={row['id']:row for row in rows}
assert len(by_id['strict']['rejected'])==len(set(by_id['strict']['rejected']))==25
assert len(by_id['framing']['outcomes'])==6 and len(by_id['lifecycle']['outcomes'])==10
assert by_id['boundary']['exactFrameBytes']==540672 and by_id['boundary']['constructorRejections']==5 and by_id['boundary']['coalescedLateReplyRejected']
assert by_id['fragmentation']['oneRequestAtATime'] and by_id['fragmentation']['partialExplicit']
guard=gates['guard'];assert guard['status']=='PASS' and len(guard['cases'])==4 and guard['failures']==[]
assert e['static']['exitCode']==0
prior=read(e['priorPlayerProtocolReceipt']);bind(e['priorPlayerProtocolReceipt'])
# This turn changes no Player Rust, executable or prior selected unit binary.
for field in ['productChanges','currentArtifacts']:many(prior[field].items())
rust=0
for path,h in old['hashes'].items():
 if path.endswith('.rs'):bind(path,h);rust+=1
controls=[]
for name,mutate in [('wrong-owner',lambda v:v.update(owner='session:wrong')),('invent-success',lambda v:v.update(succeeded=True)),('wrong-request',lambda v:v.update(requestId='host:read:old')),('hide-inflight',lambda v:v['data'].update(inFlightRecords=1,complete=True))]:
 value=copy.deepcopy(rows[0]['second']);mutate(value)
 try:validate(value,rows[0]['owner'],'host:read:2')
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
bind(__file__)
changes=['studio/contracts/native-player-diagnostics.ts','studio/runtime-host/adapters/native-player-diagnostics-client.ts']
result=dict(identity='r17-player-diagnostic-host-record/1',status='SCOPED_HOST_DIAGNOSTIC_CLIENT_IMPLEMENTED',executions=str(ep),missingAdapterBaselineCases=7,currentCases=8,windowRuns=2,presentationsPerRun=180,observedReplies=4,strictCorruptions=25,framingCases=6,lifecycleCases=10,constructorBudgetRejections=5,terminalDecodeCounts=terminal_counts,dependencyGuardCases=4,unchangedRustSources=rust,actorCorrection=e['correction'],priorPlayerProtocolReceipt=e['priorPlayerProtocolReceipt'],productChanges={p:bind(p) for p in changes},currentArtifacts=prior['currentArtifacts'],bindings=bindings,corruptionControls=controls,scope='A trusted host can attach a bounded diagnostics client to its exclusively selected Player child pipe, validate owner/request/schema, perform a single read including during handshake, and detach without killing the game. Two actual windows each completed 180 frames after two host reads and diagnostic EOF.',limitations=['Host transport building block only. No existing Studio standalone Player owner was found; ordinary window launch/ownership, Studio/MCP command discovery and GUI presentation still require implementation. Headless runtime.read_costs is unchanged.','Existing audio-device-stdio and diagnostic stdio remain mutually exclusive. Audio playback in tested windows continues, but this does not establish simultaneous host device control or a shared protocol.','Baseline had seven missing-module failures before any window execution. Current actor has eight cases after documented mandatory launch-flag and boundary-test corrections; do not claim identical actor or 0/8 baseline.','Twenty-five corrupted responses, six framing cases, ten lifecycle cases and five constructor budgets use controlled retained data/transports, not real device faults or hostile OS pipe tests.','No performance, observer overhead, memory/GC, GPU/backend or second physical endpoint qualification. No diagnostic snapshots are cached; one bounded receive buffer may remain allocated while attached. A neutral one-shot stdin error handler survives detach solely for late EPIPE and retains no client.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),unchangedRustSources=rust)))
