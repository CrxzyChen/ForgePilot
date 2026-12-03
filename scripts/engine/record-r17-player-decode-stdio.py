import copy,hashlib,json,math,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-decode-stdio';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','terminal','guard','selection']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',g.get('artifacts',{})).items())
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 gates[name]=g
 if 'changedInputs' in g:assert g['changedInputs']==g['skips']==[]
old,current=gates['baseline'],gates['current']
assert old['status']=='FAIL' and current['status']=='PASS'
assert [c['id'] for c in old['cases']]==[c['id'] for c in current['cases']] and len(current['cases'])==2
for path in ['scripts/engine/check-r17-player-decode-stdio.py','docs/design/R17-PLAYER-DECODE-STDIO-v1.json']:
 bind(path,next(h for p,h in old['hashes'].items() if Path(p).resolve()==ROOT/path))
def json_lines(text):
 values=[]
 for line in text.splitlines():
  try:values.append(json.loads(line))
  except json.JSONDecodeError:pass
 return values
def data_validate(data):
 assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert type(data['droppedRecords']) is int and data['droppedRecords']>=0 and type(data['inFlightRecords']) is int and data['inFlightRecords']>=0
 assert data['complete']==(data['droppedRecords']==0 and data['inFlightRecords']==0)
 assert len(data['records'])<=256 and len(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode())<=524288
 for row in data['records']:
  resource=row['resource'];assert resource['id']=='content:sha256/'+resource['sha256']
  assert re.fullmatch('[a-f0-9]{64}',resource['sha256']) and resource['path'] and len(resource['path'].encode())<=1024
  assert not any(part in ['','.','..'] for part in resource['path'].split('/')) and '\\' not in resource['path'] and ':' not in resource['path']
  assert row['phase'] in ['audio-decode','model-image-decode','sprite-image-decode','glb-decode','obj-decode']
  assert math.isfinite(row['elapsedMs']) and row['elapsedMs']>=0
  assert row['inputRelation']==('resource' if row['nestingDepth']==0 else 'embedded-in-resource')
  if row['succeeded']:assert not row['panicked'] and row['errorCode'] is None and row['outputPayloadBytes']>=0 and row['elementCount']>=0
  else:assert row['outputPayloadBytes'] is None and row['elementCount'] is None
def validate(reply,owner):
 assert set(reply)=={'protocol','requestId','owner','status','scope','qualification','data','error'}
 assert reply['protocol']=='native-player-diagnostics/1' and reply['owner']==owner and owner.startswith('session:')
 assert reply['scope']=='player-lifetime-decoder-invocations' and reply['qualification']=='NOT_EVALUATED'
 assert len(json.dumps(reply,ensure_ascii=False,separators=(',',':')).encode())<=540672
 if reply['status']=='OBSERVED':assert reply['error'] is None;data_validate(reply['data'])
 elif reply['status']=='ATTACHED':assert reply['error'] is None and reply['data'] is None
 else:assert reply['status'] in ['REJECTED','CLOSED'] and reply['data'] is None and reply['error']['code'].startswith('PLAYER_DIAGNOSTIC_')
for row in old['cases']:
 assert row['status']=='FAIL' and row['exitCode']==0 and row['readerErrors']==[] and row['requests']==[]
 assert 'No versioned diagnostic response while/after window execution' in row['error']
 raw=ROOT/e['baseline']['path'];values=json_lines((raw.parent/row['id']/'stdout.jsonl').read_text())
 assert not any(v.get('protocol')=='native-player-diagnostics/1' for v in values)
 assert next(v for v in values if v.get('kind')=='ai-game-player/window-smoke')['framesPresented']==180
owners=set();counts={};terminal_counts={};observed=0
for row in current['cases']:
 assert row['status']=='PASS' and row['exitCode']==0 and row['readerErrors']==[] and row['detachedWhileAlive'] and row['frames']==180
 owner=row['attached']['owner'];owners.add(owner);validate(row['attached'],owner)
 raw=ROOT/e['current']['path'];values=json_lines((raw.parent/row['id']/'stdout.jsonl').read_text())
 wire=[v for v in values if v.get('protocol')=='native-player-diagnostics/1']
 assert wire==[row['attached'],*[r['reply'] for r in row['requests']]] and len(row['requests'])==4
 assert [v['status'] for v in wire]==['ATTACHED','OBSERVED','REJECTED','REJECTED','OBSERVED']
 assert next(v for v in values if v.get('kind')=='ai-game-player/window-smoke')['framesPresented']==180
 stderr=json_lines((raw.parent/row['id']/'stderr.jsonl').read_text())
 assert any(v.get('stage')=='present-submitted' and v.get('tick',0)>=10 for v in stderr)
 for i,r in enumerate(row['requests']):
  assert r['aliveBefore'] and r['aliveAfter'] and len(r['input'].encode())<=4097
  reply=r['reply'];validate(reply,owner)
  if i in [0,3]:
   request=json.loads(r['input']);assert reply['requestId']==request['requestId'] and request['owner']==owner;observed+=1
  elif i==1:assert reply['error']['code']=='PLAYER_DIAGNOSTIC_OWNER_STALE' and reply['requestId']=='read:stale'
  else:assert r['input']=='{\n' and reply['error']['code']=='PLAYER_DIAGNOSTIC_REQUEST_INVALID'
 later=row['requests'][-1]['reply']['data'];assert later['records']
 terminal=row['terminal'];assert terminal==next(v for v in values if v.get('version')=='native-player-live-decode/1')
 assert terminal['owner']==owner and terminal['succeeded'] and terminal['complete'] and terminal['outstandingContexts']==0;data_validate(terminal['data'])
 for record in later['records']:
  assert record in terminal['data']['records'] and record['succeeded']
  path=Path(row['root'])/record['resource']['path'];bind(path,record['resource']['sha256']);assert path.stat().st_size==record['inputBytes']
  counts[record['phase']]=counts.get(record['phase'],0)+1
 for record in terminal['data']['records']:
  path=Path(row['root'])/record['resource']['path'];bind(path,record['resource']['sha256']);assert path.stat().st_size==record['inputBytes']
  terminal_counts[record['phase']]=terminal_counts.get(record['phase'],0)+1
assert observed==4 and len(owners)==2
assert sum(counts.values())>0
assert terminal_counts=={'model-image-decode':1,'sprite-image-decode':1,'audio-decode':4,'glb-decode':4,'obj-decode':1}
terminal=gates['terminal'];assert terminal['status']=='PASS' and len(terminal['cases'])==2 and terminal['failures']==[]
rows=read(next(p for p in terminal['artifactHashes'] if p.endswith('observations.json')))
for row in rows:
 assert row['status']=='PASS'
 for which in ['plain','selected']:
  assert row[which]['exitCode']==0;values=json_lines(row[which]['stdout'])
  assert next(v for v in values if v.get('kind')=='ai-game-player/window-smoke')['framesPresented']==60
  reports=[v for v in values if v.get('version')=='native-player-live-decode/1']
  if which=='plain':assert reports==[]
  else:
   assert reports==[row['report']];report=reports[0];data_validate(report['data'])
   assert report['complete'] and report['succeeded'] and report['outstandingContexts']==0
for name,prefix,total,new in [('unit','resource_decode_',21,6),('audio','native_audio_stdio::tests::',7,0)]:
 info=e[name];bind(info['log']);log=(ROOT/info['log']).read_text(encoding='utf-8-sig')
 assert info['exitCode']==0 and f'test result: ok. {total} passed; 0 failed; 0 ignored; 0 measured; {info["filtered"]} filtered out;' in log
 names=re.findall(r'^test (\S+) \.\.\. ok$',log,re.M);assert len(names)==len(set(names))==total and all(n.startswith(prefix) for n in names)
 if new:assert sum('resource_decode_stdio::tests::' in n for n in names)==new
bind(e['build']['log']);assert e['build']['exitCode']==0 and 'Finished `dev` profile' in (ROOT/e['build']['log']).read_text(encoding='utf-8-sig')
assert gates['guard']['status']=='PASS' and len(gates['guard']['cases'])==4 and gates['guard']['failures']==[]
selection=gates['selection'];assert selection['status']=='PASS' and len(selection['cases'])==9
for case in selection['cases']:assert case['exitCode']==1 and case['stdout']=='' and case['stderr']==f'[player] {case["expectedCode"]}\n'
failure=selection['selectedFailure'];assert failure['exitCode']==1
failed=json.loads(failure['stdout']);assert failed['succeeded'] is False and failed['data']['records']==[] and failed['outstandingContexts']==0 and failed['complete'] is True and 'protocol' not in failed
# Original test identities and assertions remain byte-identical to frozen baseline.
original=[]
for name in ['resource_decode_cost_tests','resource_decode_live_tests','native_audio_stdio_tests']:
 p=ROOT/'crates/player/src'/f'{name}.rs';old_hash=old['hashes'][str(p)];bind(p,old_hash);original.append(str(p))
p=ROOT/'crates/player/src/main.rs';before=(ROOT/e['baseline']['path']).parent/old['sourceSnapshots'][str(p)];marker='#[cfg(test)]\nmod tests {'
assert before.read_text()[before.read_text().index(marker):]==p.read_text()[p.read_text().index(marker):]
controls=[]
for name,mutate in [('wrong-owner',lambda v:v.update(owner='session:obsolete')),('invent-execution-success',lambda v:v.update(succeeded=True)),('hide-inflight',lambda v:v['data'].update(inFlightRecords=1,complete=True)),('inflate-budget',lambda v:v['data'].update(maxReturnedBytes=1048576))]:
 value=copy.deepcopy(current['cases'][0]['requests'][-1]['reply']);mutate(value)
 try:validate(value,current['cases'][0]['attached']['owner'])
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['crates/player/src/'+p+'.rs' for p in ['main','resource_decode_live','resource_decode_stdio']]
bind('crates/player/src/resource_decode_stdio_tests.rs');bind(__file__)
correction=BASE/'snapshot-assertion-correction.json';bind(correction);bind(BASE/'auditor-before-snapshot-correction.py')
result=dict(identity='r17-player-decode-stdio-record/1',status='SCOPED_PLAYER_RUNNING_DIAGNOSTIC_READ_IMPLEMENTED',executions=str(ep),baselineFailures=2,currentCases=2,windowRuns=2,presentationsPerRun=180,rpcRequests=8,observedReplies=4,staleRejections=2,malformedRejections=2,latestDecodeCounts=counts,terminalRegressionCases=2,terminalRegressionWindowRuns=4,newUnitTests=6,previousObserverTests=15,audioStdioTests=7,selectionRejections=9,selectedPreWindowFailures=1,dependencyGuardCases=4,originalTestSources=original,productChanges={p:bind(p) for p in changes},currentArtifacts={str(ROOT/'target/debug/ai-game-player.exe'):bind('target/debug/ai-game-player.exe'),str(ROOT/e['testBinary']):bind(e['testBinary'])},bindings=bindings,corruptionControls=controls,scope='Explicit native-player-diagnostics/1 transport reads bounded detached CPU decoder snapshots from a running standalone Player lifetime, rejects stale owners and malformed requests, and detaches without ending the window. Original audio stdio remains separate and conflicting selection is rejected.',limitations=['Player protocol only; Studio/MCP process attachment and GUI presentation remain unimplemented.','A running OBSERVED snapshot never claims overall game success, execution completion, current scene/Tick, GPU adoption or playback quality. A read admitted before close may finish its bounded output afterward.','Window dispatch performs no diagnostic pipe waits. Terminal process stdout and peer pipe consumption still follow existing process I/O behavior; this is not unresponsive-peer process-exit qualification.','No observer overhead, whole-memory/GC, GPU residency/backend phase, performance qualification or second physical audio endpoint acceptance.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
result.update(terminalDecodeCounts=terminal_counts,auditorCorrection=str(correction))
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),decodeCounts=counts)))
