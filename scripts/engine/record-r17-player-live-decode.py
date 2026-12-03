import copy,hashlib,json,math,re,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=ROOT/'artifacts/engine-functional/r17-player-live-decode';bindings={}
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
 p=(ROOT/p).resolve()
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 assert expected is None or h==expected,str(p)
 bindings[str(p)]=h;return h
def many(items):
 with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
ep=BASE/'executions.json';e=read(ep);bind(ep);gates={}
for name in ['baseline','current','regressions','inspection','host','guard','selection']:
 p=ROOT/e[name]['path'];g=read(p);bind(p)
 many(((p.parent/g['sourceSnapshots'][path],h) for path,h in g['hashes'].items()) if name=='baseline' else g['hashes'].items())
 many(g.get('artifactHashes',g.get('artifacts',{})).items())
 assert e[name]['exitCode']==(1 if name=='baseline' else 0)
 gates[name]=g
 if 'changedInputs' in g:assert g['changedInputs']==g['skips']==[]
raw=lambda g:read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))
old,current=gates['baseline'],gates['current']
assert old['status']=='FAIL' and len(old['failures'])==2 and current['status']=='PASS' and current['failures']==[]
assert [c['id'] for c in old['cases']]==[c['id'] for c in current['cases']] and len(current['cases'])==2
for path in ['scripts/engine/check-r17-player-live-decode.mjs','docs/design/R17-PLAYER-LIVE-DECODE-v1.json']:
 bind(path,next(h for p,h in old['hashes'].items() if Path(p).resolve()==ROOT/path))
def json_lines(text):
 values=[]
 for line in text.splitlines():
  try:values.append(json.loads(line))
  except json.JSONDecodeError:pass
 return values
def validate(report):
 assert report['version']=='native-player-live-decode/1' and report['qualification']=='NOT_EVALUATED'
 assert report['scope']=='player-lifetime-decoder-invocations' and report['addressMode']=='content-sha256-and-project-path'
 assert report['owner'].startswith('session:') and len(report['owner'])<=256
 assert isinstance(report['outstandingContexts'],int) and report['outstandingContexts']>=0
 data=report['data']
 assert data['format']=='native-player-resource-decode-cost/1' and data['maxRecords']==256 and data['maxReturnedBytes']==524288
 assert data['complete']==(data['droppedRecords']==0 and data['inFlightRecords']==0)
 assert report['complete']==(report['outstandingContexts']==0 and data['complete'])
 assert len(data['records'])<=256 and len(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode())<=524288
 assert len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode())<=540672
 for row in data['records']:
  resource=row['resource'];assert resource['id']=='content:sha256/'+resource['sha256']
  assert re.fullmatch('[a-f0-9]{64}',resource['sha256']) and resource['path'] and len(resource['path'].encode())<=1024
  assert not any(part in ['','.','..'] for part in resource['path'].split('/')) and '\\' not in resource['path'] and ':' not in resource['path']
  assert row['phase'] in ['audio-decode','model-image-decode','sprite-image-decode','glb-decode','obj-decode']
  assert math.isfinite(row['elapsedMs']) and row['elapsedMs']>=0
  assert row['inputRelation']==('resource' if row['nestingDepth']==0 else 'embedded-in-resource')
  if row['succeeded']:
   assert not row['panicked'] and row['errorCode'] is None and row['outputPayloadBytes']>=0 and row['elementCount']>=0
  else:assert row['outputPayloadBytes'] is None and row['elementCount'] is None
for row in raw(old):
 assert row['status']=='FAIL'
 for which in ['plain','selected']:
  assert row[which]['exitCode']==0
  output=json_lines(row[which]['stdout']);assert not any(v.get('version')=='native-player-live-decode/1' for v in output)
  assert next(v for v in output if v.get('kind')=='ai-game-player/window-smoke')['framesPresented']==60
rows=raw(current);counts={};owners=set()
for row in rows:
 assert row['status']=='PASS'
 for which in ['plain','selected']:
  assert row[which]['exitCode']==0
  values=json_lines(row[which]['stdout']);window=next(v for v in values if v.get('kind')=='ai-game-player/window-smoke')
  assert window['ok'] and window['framesPresented']==60 and window['renderer']=='wgpu-surface'
  reports=[v for v in values if v.get('version')=='native-player-live-decode/1']
  if which=='plain':assert reports==[];continue
  assert reports==[row['report']]
 report=row['report'];validate(report);owners.add(report['owner'])
 assert report['complete'] and report['succeeded'] and report['errorCode'] is None and report['outstandingContexts']==0
 for record in report['data']['records']:
  assert record['succeeded'] and record['nestingDepth']==0
  path=Path(row['root'])/record['resource']['path'];bind(path,record['resource']['sha256']);assert path.stat().st_size==record['inputBytes']
  counts[record['phase']]=counts.get(record['phase'],0)+1
assert len(owners)==2 and counts=={'model-image-decode':1,'sprite-image-decode':1,'audio-decode':4,'glb-decode':4,'obj-decode':1}
bind(e['unit']['log']);log=(ROOT/e['unit']['log']).read_text(encoding='utf-8-sig')
assert 'test result: ok. 15 passed; 0 failed; 0 ignored; 0 measured; 416 filtered out;' in log
names=re.findall(r'^test (resource_decode_\S+) \.\.\. ok$',log,re.M);assert len(names)==len(set(names))==15
assert sum('resource_decode_live::tests::' in n for n in names)==7
assert e['unit']['exitCode']==e['build']['exitCode']==0
bind(e['build']['log']);assert 'Finished `dev` profile' in (ROOT/e['build']['log']).read_text(encoding='utf-8-sig')
reg=gates['regressions'];bind(reg['binary'],reg['binarySha256']);passed=0;ignored=[]
for case in reg['cases']:
 assert case['exitCode']==0 and case['summary']['failed']==0
 text=Path(case['log']).read_text(encoding='utf-8-sig');parsed=re.findall(r'^test (\S+) \.\.\. (.+)$',text,re.M)
 assert [list(pair) for pair in parsed]==case['cases']
 assert sum(outcome=='ok' for _,outcome in parsed)==case['summary']['passed']
 assert sum(outcome.startswith('ignored') for _,outcome in parsed)==case['summary']['ignored']
 passed+=case['summary']['passed'];ignored.extend(n for n,status in parsed if status.startswith('ignored'))
assert passed==59 and len(ignored)==10
inspection=gates['inspection'];bind(inspection['binary'],inspection['binarySha256']);assert inspection['status']=='PASS' and len(inspection['cases'])==7
for case in inspection['cases']:
 assert case['status']=='PASS' and json.loads(case['selected']['stdout'])==case['report']
 assert case['selected']['exitCode']==case['plain']['exitCode'] and case['selected']['stderr']==case['plain']['stderr']
assert gates['host']['status']=='PASS' and len(gates['host']['cases'])==4 and gates['host']['failures']==[]
assert gates['guard']['status']=='PASS' and len(gates['guard']['cases'])==4 and gates['guard']['failures']==[]
selection=gates['selection'];assert selection['status']=='PASS' and len(selection['cases'])==6
for case in selection['cases']:assert case['exitCode']==1 and case['stdout']=='' and case['stderr']=='[player] PLAYER_DECODE_OBSERVATION_SELECTION\n'
failure=selection['selectedFailure'];assert failure['exitCode']==1
failed=json.loads(failure['stdout']);validate(failed);assert failed['succeeded'] is False and failed['data']['records']==[] and failed['complete'] is True
bind(e['originalTests']);identities=read(e['originalTests']);bind(identities['baselineBinary']['path'],identities['baselineBinary']['sha256'])
for item in identities['modules']:
 if 'testSource' in item:bind(item['testSource'],item['sha256'])
 else:
  text=Path(item['path']).read_text();suffix=text[text.index('#[cfg(test)]\nmod tests {'):];assert hashlib.sha256(suffix.encode()).hexdigest()==item['normalizedSha256']
controls=[]
for name,mutate in [('hide-context',lambda r:r.update(outstandingContexts=1)),('invent-identity',lambda r:r['data']['records'][0]['resource'].update(id='mesh:guessed')),('inflate-budget',lambda r:r['data'].update(maxReturnedBytes=1048576)),('mislabel-lifetime',lambda r:r.update(scope='current-scene-tick'))]:
 value=copy.deepcopy(rows[0]['report']);mutate(value)
 try:validate(value)
 except AssertionError:controls.append(name)
 else:raise AssertionError(name)
changes=['crates/player/src/'+p+'.rs' for p in ['resource_decode_cost','resource_decode_live','main','resource_read_lane','native_audio_host','native_audio_port_v2','native_player_worker','static_texture_source','static_mesh_gpu','native_audio_residency','native_ui_bundle_v3','animation_selected_resources','animation_draw','animation_node_draw']]
bind(__file__)
result=dict(identity='r17-player-live-decode-record/1',status='SCOPED_PLAYER_WINDOW_AND_BACKGROUND_DECODE_IMPLEMENTED',executions=str(ep),baselineFailures=2,currentCases=2,windowRuns=4,presentationsPerRun=60,actualDecodeCounts=counts,newUnitTests=7,previousObserverTests=8,originalRegressionPasses=59,originalRegressionIgnores=ignored,inspectionCases=7,hostImageCases=4,selectionRejections=6,selectedPreWindowFailures=1,dependencyGuardCases=4,productChanges={p:bind(p) for p in changes},currentArtifacts={inspection['binary']:inspection['binarySha256'],reg['binary']:reg['binarySha256']},bindings=bindings,corruptionControls=controls,scope='Explicit process-lifetime Player selection now records real UI/sprite, static/selected/animated mesh and background PCM decoder invocations. Real ordinary-window fixtures produced eleven immutable content-addressed rows, no outstanding contexts, while default runs produced no report. Contexts cross only explicit simulation/audio/read-lane boundaries.',limitations=['Terminal stdout snapshot only, not live Studio/MCP read API. Records describe actual decoder invocations across the owner lifetime, not current scene/revision/Tick, accepted GPU resources or successful playback.','Real window fixture covered UI/sprite, four audio clips, four controller GLBs and OBJ. Embedded-image nesting remains covered by existing decoder tests and actual stdin inspection, not a new textured live-window fixture.','Ten original fixture/device ignores remain unexecuted and unaccepted. Native window playback is not captured signal, second endpoint or listening quality qualification.','CPU decode includes validation and audio synchronous sample visitor; reads/GPU upload/residency/backend phases and startup audio package verification remain outside these timers.','No observer overhead, whole-memory/GC, GUI product presentation or performance qualification. Final in-flight/context counts are reported without waiting to manufacture closure; tested runs happened to close completely.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(out),sha256=hashlib.sha256(out.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),decodeCounts=counts)))
