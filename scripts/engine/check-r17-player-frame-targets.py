import hashlib,json,queue,subprocess,tempfile,threading,time,traceback
from pathlib import Path
actor=Path("scripts/engine/check-r17-controller-gpu-diagnostics.py")
previous=Path("scripts/engine/check-r17-controller-gpu-diagnostics-v2.py")
original=Path("scripts/engine/check-r17-player-gpu-diagnostics.py")
ROOT=Path(__file__).resolve().parents[2];base=ROOT/'artifacts/engine-functional/r17-player-frame-targets';base.mkdir(exist_ok=True);out=Path(tempfile.mkdtemp(prefix='run-',dir=base));binary=ROOT/'target/debug/ai-game-player.exe'
source=ROOT/'artifacts/engine-functional/R17/player-live-decode/run-rD8kYN/result.json';prior=json.loads(source.read_text());raw=next(p for p in prior['artifactHashes'] if p.endswith('observations.json'));fixtures=json.loads(Path(raw).read_text())
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
inputs=[ROOT/'docs/design/R17-PLAYER-FRAME-TARGETS-v1.json',ROOT/'scripts/engine/check-r17-controller-gpu-diagnostics-v3.py',previous,actor,original,*sorted(Path("crates").rglob("*.wgsl")),Path(__file__),ROOT/'docs/design/R17-CONTROLLER-GPU-DIAGNOSTICS-v1.json',source,Path(raw),ROOT/'Cargo.toml',ROOT/'Cargo.lock',ROOT/'crates/player/Cargo.toml',binary,*sorted((ROOT/'crates').rglob('*.rs'))]
for fixture in fixtures:
 for p in Path(fixture['root']).rglob('*'):
  if p.is_file():
   assert sha(p)==prior['hashes'][str(p)],p
   inputs.append(p)
snapshots={};hashes={};snap=out/'inputs';snap.mkdir()
for i,p in enumerate(dict.fromkeys(inputs)):
 copied=snap/f'{i:04}';copied.write_bytes(p.read_bytes());hashes[str(p)]=sha(p);snapshots[str(p)]=str(copied.relative_to(out))
rows=[]
for fixture in fixtures:
 folder=out/fixture['id'];folder.mkdir();args=[str(binary),'--package',fixture['package'],'--native-window-input-trace','--smoke','120','--observe-player-resource-decode','native-player-live-decode/1','--player-control-stdio','native-player-control/7']
 row=dict(id=fixture['id'],args=args,root=fixture['root'],status='FAIL',requests=[]);rows.append(row)
 # Execution revision is derived from the admitted runtime, not project_revision.
 if fixture['id']=='controller-full-models':
  request_path=folder/'runtime-reference-request.json';request_path.write_text('{"ticks":0}')
  reference_path=folder/'runtime-reference.json'
  reference_args=[str(binary),'--package',fixture['package'],'--observe-runtime',str(reference_path),'--request',str(request_path)]
  reference=subprocess.run(reference_args,capture_output=True,timeout=30)
  (folder/'runtime-reference.stdout').write_bytes(reference.stdout);(folder/'runtime-reference.stderr').write_bytes(reference.stderr)
  assert reference.returncode==0,reference.stderr.decode(errors='replace')
  row['runtimeReference']=json.loads(reference_path.read_text());row['runtimeReferenceArgs']=reference_args
  assert row['runtimeReference']['status']=='completed' and row['runtimeReference']['tick']==0
 child=subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE);messages=queue.Queue();reader_errors=[];captured=[];ticks=threading.Event()
 def drain(stream,path,stdout):
  try:
   count=0
   with path.open('wb') as log:
    while line:=stream.readline(8*1024*1024+1):
     count+=len(line);assert len(line)<=8*1024*1024 and count<=32*1024*1024
     log.write(line);log.flush()
     try:value=json.loads(line)
     except (json.JSONDecodeError,UnicodeDecodeError):continue
     if stdout:
      captured.append(value)
      if value.get('protocol')=='native-player-control/7':messages.put(value)
     elif value.get('stage')=='present-submitted' and value.get('tick',0)>=10:ticks.set()
  except Exception as error:reader_errors.append(str(error))
 threads=[threading.Thread(target=drain,args=(child.stdout,folder/'stdout.jsonl',True)),threading.Thread(target=drain,args=(child.stderr,folder/'stderr.jsonl',False))]
 for thread in threads:thread.start()
 def receive():
  try:return messages.get(timeout=8)
  except queue.Empty:raise AssertionError('No versioned diagnostic response while/after window execution')
 def call(value):
  before=child.poll();assert before is None,'Window ended before read'
  wire=value if isinstance(value,bytes) else json.dumps(value,separators=(',',':')).encode()+b'\n';child.stdin.write(wire);child.stdin.flush();reply=receive();row['requests'].append(dict(input=wire.decode(),reply=reply,aliveBefore=before is None,aliveAfter=child.poll() is None));return reply
 try:
  attached=receive();row['attached']=attached;assert attached['status']=='ATTACHED' and 'audio' in attached['data'];owner=attached['owner'];assert owner.startswith('session:')
  request=dict(protocol='native-player-control/7',requestId='read:first',owner=owner,operation={'op':'read-resource-decode'})
  first=call(request);assert first['status']=='OBSERVED' and 'succeeded' not in first and first['owner']==owner
  stale=call({**request,'requestId':'read:stale','owner':'session:obsolete'});assert stale['status']=='REJECTED' and stale['error']['code']=='PLAYER_CONTROL_OWNER_STALE' and stale['data'] is None
  malformed=call(b'{\n');assert malformed['status']=='REJECTED' and malformed['error']['code']=='PLAYER_CONTROL_REQUEST_INVALID'
  assert ticks.wait(8),'No actual window presentations before second read'
  later=call({**request,'requestId':'read:later'});assert later['status']=='OBSERVED' and later['owner']==owner
  assert later['qualification']=='NOT_EVALUATED'
  assert later['data']['format']=='native-player-resource-decode-cost/1' and later['data']['records']
  assert len(json.dumps(later,separators=(',',':')).encode())<=540672
  assert all(r['aliveBefore'] and r['aliveAfter'] for r in row['requests'])
  audio=attached['data']['audio']
  if audio is not None:
   audio_request=dict(protocol='native-audio-device/1',requestId='audio:inventory',hostSession=audio['hostSession'],inventoryRevision=audio['inventoryRevision'],operation={'op':'inventory'})
   audio_reply=call({**request,'requestId':'control:audio','operation':{'op':'audio-device','request':audio_request}})
   assert audio_reply['status']=='AUDIO' and audio_reply['data']['protocol']=='native-audio-device/1'
   row['audioInventory']=audio_reply['data']
  renderer=[]
  for index in range(2):
   sampled=call({**request,'requestId':f'renderer:{index}','operation':{'op':'read-renderer-resources'}})
   assert sampled['status']=='RENDERER_OBSERVED',sampled
   data=sampled['data'];assert data['format']=='native-player-renderer-resources/3'
   assert data['ownedResourcePayloadBytes']>0 and data['deviceGeneration']>=1 and data['frame']>0
   assert data['tick']>=10 and data['sourceTick']<=data['tick']
   assert data['complete'] and len(data['records'])<=256 and data['maxReturnedBytes']==524288
   assert len(json.dumps(data,separators=(',',':')).encode())<=524288
   assert sum(r['payloadBytes'] for r in data['records'])==data['staticAssetPayloadBytes']
   assert data['staticAssetPayloadBytes']+sum(data['dynamicPayloadBytes'].values())==data['ownedResourcePayloadBytes']
   targets=data['frameTargets'];assert [v['role'] for v in targets]==['multisample-color','multisample-depth','shadow-depth']
   for target in targets:
    assert target['mipLevels']==1 and target['layers']==1 and target['bytesPerTexel']==4
    assert target['payloadBytes']==target['width']*target['height']*target['samples']*4
   assert targets[0]['width']==targets[1]['width'] and targets[0]['height']==targets[1]['height']
   assert targets[0]['samples']==targets[1]['samples']==4 and targets[2]['samples']==1
   assert targets[1]['format']==targets[2]['format']=='Depth32Float'
   assert data['frameTargetPayloadBytes']==sum(v['payloadBytes'] for v in targets)>0
   assert data['observedResourceAndTargetPayloadBytes']==data['ownedResourcePayloadBytes']+data['frameTargetPayloadBytes']
   assert 'frame-targets' not in data['unaccountedCategories'] and 'surface-swapchain-and-compositor' in data['unaccountedCategories']
   assert 'not physical VRAM' in data['frameTargetScope']

   for r in data['records']:
    assert r['payloadBytes']>=0
    for address in r['sources']:
     p=Path(fixture['root'])/address['path'];assert sha(p)==address['sha256']
   if fixture['id']=='controller-full-models':
    assert len({a['path'] for r in data['records'] for a in r['sources'] if a['path'].endswith('.glb')})>=4
   renderer.append(data)
  assert renderer[1]['frame']>renderer[0]['frame']
  assert renderer[1]['meshWork']['gpu_uploads']==renderer[0]['meshWork']['gpu_uploads']
  assert renderer[1]['textureWork']['gpu_uploads']==renderer[0]['textureWork']['gpu_uploads']
  row['rendererSnapshots']=renderer
  gpu=[]
  for index in range(2):
   reply=call({**request,'requestId':f'gpu:{index}','operation':{'op':'read-renderer-gpu'}})
   assert reply['status']=='GPU_OBSERVED',reply
   data=reply['data'];assert data['format']=='native-player-gpu-observation/2' and data['qualification']=='NOT_EVALUATED'
   assert data['presentSubmitted'] and data['frame']>0 and data['deviceGeneration']>=1 and data['tick']>=10
   assert data['sourceTick']<=data['tick'] and data['sourceSession'].startswith('session:')
   assert isinstance(data['rawStart'],str) and isinstance(data['rawEnd'],str)
   start,end=int(data['rawStart']),int(data['rawEnd']);assert end>=start and data['timestampPeriodNs']>0
   assert data['mainRenderPassMs']>=0 and abs(data['mainRenderPassMs']-(end-start)*data['timestampPeriodNs']/1000000)<1e-9
   assert data['backend'] in ['Vulkan','Dx12','Metal','Gl','BrowserWebGpu','Noop']
   assert 'excludes' in data['scope'] and len(json.dumps(data,separators=(',',':')).encode())<=16384
   gpu.append(data)
  assert gpu[1]['frame']>gpu[0]['frame'] and gpu[1]['deviceGeneration']==gpu[0]['deviceGeneration']
  row['gpuSnapshots']=gpu
  controller=[]
  for index in range(2):
   reply=call({**request,'requestId':f'controller:{index}','operation':{'op':'read-controller-gpu'}})
   assert reply['owner']==owner and reply['requestId']==f'controller:{index}' and reply['protocol']=='native-player-control/7'
   if fixture['id']!='controller-full-models':
    assert reply['status']=='REJECTED' and reply['error']['code']=='PLAYER_CONTROL_CONTROLLER_UNAVAILABLE' and reply['data'] is None,reply
   else:
    assert reply['status']=='CONTROLLER_GPU_OBSERVED',reply
    data=reply['data'];assert data['format']=='native-player-controller-gpu/1' and data['qualification']=='NOT_EVALUATED'
    package=json.loads(Path(fixture['package']).read_text());native=package['runtime']['native']
    assert data['source']['session']==gpu[0]['sourceSession'] and data['source']['revision']==row['runtimeReference']['revision'] and data['source']['scene']==package['scene']['id']
    expected_parts=[{k:p[k] for k in ['resource','sourceHash','skinId','animationPath','animationHash']} for p in native['controller']['catalog']['parts']]
    assert data['resources']['parts']==expected_parts
    for part in expected_parts:
     address=next(r for r in native['resources'] if r['id']==part['resource'])
     assert sha(Path(fixture['root'])/address['projectPath'])==part['sourceHash']
    assert data['source']['tick']>=10 and data['deviceGeneration']>=1
    assert 0<len(data['updatedInstances'])<=32 and len(set(data['updatedInstances']))==len(data['updatedInstances'])
    assert all(isinstance(v,str) and ':' in v for v in data['updatedInstances'])
    assert len(data['resources']['parts'])==4
    for name in ['controller','base']:
     address=data['resources'][name];assert sha(Path(fixture['root'])/address['path'])==address['sha256']
    for part in data['resources']['parts']:
     assert part['resource'] and part['sourceHash'] and sha(Path(fixture['root'])/part['animationPath'])==part['animationHash']
    assert data['partDeformations']==len(data['updatedInstances'])*4
    assert [p['stage'] for p in data['passes']]==['morph-skin','validate-pack']
    for p in data['passes']:
     assert isinstance(p['rawStart'],str) and isinstance(p['rawEnd'],str)
     start,end=int(p['rawStart']),int(p['rawEnd']);assert end>=start
     assert abs(p['durationMs']-(end-start)*data['timestampPeriodNs']/1000000)<1e-9
    assert int(data['passes'][0]['rawEnd'])<=int(data['passes'][1]['rawStart'])
    assert len(json.dumps(data,separators=(',',':')).encode())<=16384
    controller.append(data)
  if controller:
   assert controller[1]['source']['tick']>controller[0]['source']['tick']
  row['controllerGpuSnapshots']=controller
  closing=call({**request,'requestId':'control:close','operation':{'op':'request-close'}})
  assert closing['status']=='CLOSED' and closing['data']['teardownComplete'] is True and closing['data']['workerReleased'] and closing['data']['audioReleased'] and closing['data']['rendererReleased'] and closing['data']['windowReleased']
  child.stdin.close();assert child.wait(timeout=30)==0
  for thread in threads:thread.join(timeout=5);assert not thread.is_alive()
  assert not reader_errors,reader_errors
  terminal=next(v for v in captured if v.get('version')=='native-player-live-decode/1')
  assert terminal['owner']==owner and terminal['succeeded'] and terminal['complete'] and terminal['outstandingContexts']==0
  row.update(status='PASS',terminal=terminal,close=closing,renderedBeforeClose=True)
 except Exception:row['error']=traceback.format_exc()
 finally:
  if child.poll() is None:child.kill();child.wait()
  for thread in threads:thread.join(timeout=5)
  row['exitCode']=child.returncode;row['readerErrors']=reader_errors
  (out/'observations.json').write_text(json.dumps(rows,indent=2)+'\n')
for p,h in hashes.items():assert sha(p)==h,p
result=dict(identity='r17-player-frame-targets-probe/1',status='PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL',cases=rows,hashes=hashes,sourceSnapshots=snapshots,artifacts={str(p):sha(p) for p in out.rglob('*') if p.is_file() and snap not in p.parents},qualification='NOT_RUN',formalAdmission=False);path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(dict(path=str(path),status=result['status'],passed=sum(r['status']=='PASS' for r in rows),total=len(rows))));raise SystemExit(result['status']!='PASS')
