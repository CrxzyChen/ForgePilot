import copy,hashlib,json,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
baseline_path=ROOT/'artifacts/engine-functional/R16/workbench-ui-retention/run-FU4TO1/result.json'
gate_path=ROOT/'artifacts/engine-functional/R16/workbench-ui-retention/run-R8J5pW/result.json'
prepared_path=ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/prepared-dyk1zY/prepared.json'
raw=ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/run-yluUTg'
baseline,gate,prepared=read(baseline_path),read(gate_path),read(prepared_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==1
assert gate['status']=='PASS' and len(gate['cases'])==1 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
rows=read(raw/'cycles.json');identity=read(raw/'parent-identity.json')
kinds=['view','resources','surface','glyph-cache','image-bitmap','glyph-bitmap','dom-canvas']
def validate(rows):
 assert len(rows)==39
 tokens=set();previous={}
 for i,row in enumerate(rows):
  assert row['cycle']==i and row['dpi']==[1,1.5,2][i%3]
  assert row['token'] not in tokens;tokens.add(row['token'])
  assert row['lastTick']>row['startTick'] and len(row['texts'])==12
  assert len({v['text'] for v in row['texts']})==12
  for t in row['texts']:assert t['text'].startswith('帧') and t['text'][1:].isdigit() and t['ink']>0 and t['nodes']==24 and t['dpi']==row['dpi']
  assert row['stale']['ok'] is False and row['stale']['error']['code']=='NATIVE_UI_SESSION_STALE'
  weak=row['weak'];assert weak['cycle']==i and weak['groups']['sentinel']['created']==weak['groups']['sentinel']['alive']==1
  for kind in kinds:
   group=weak['groups'][kind]
   assert group['created']>previous.get(kind,{}).get('created',0)
   assert group['created']==group['alive']+group['collected'] and group['storageBytes']==0
   assert group['collected']>=previous.get(kind,{}).get('collected',0)
   assert group['alive']==0 or 0<=group['oldestLiveCycle']<=i
  for owner in weak['owners']:
   w=owner['work'];assert w['closed'] and w['sequence'] is None and w['input']['pending']==0
   assert w['viewport']['closed'] and w['viewport']['active']==w['viewport']['pending']==0
   assert w['surface']['nodes']==w['surface']['spareNodes']==0
   assert all(w['surface']['glyphs'][p]==0 for p in ['entries','bytes','leases','measurementPixels'])
   r=w['resources'];assert r['closed'] and not r['fontRegistered'] and r['images']==r['decodedBytes']==r['sharedFont']['registeredOwners']==0
   assert r['sharedFont']['entries']==r['sharedFont']['realizations']==1
  assert len(weak['owners'])==weak['groups']['view']['alive']
  process=next(p for p in row['processes'] if p['pid']==identity['pid'])
  assert process['creationTime']==identity['creationTime']
  assert row['heap']['usedSize']<=row['heap']['totalSize'] and row['dom']['nodes']>0
  previous=weak['groups']
validate(rows)
controls=[]
for name,mutate in [('missing-cycle',lambda x:x.pop()),('live-canvas-storage',lambda x:x[8]['weak']['groups']['dom-canvas'].__setitem__('storageBytes',4)),('stale-token-accepted',lambda x:x[7]['stale'].__setitem__('ok',True)),('lost-positive-control',lambda x:x[9]['weak']['groups']['sentinel'].__setitem__('alive',0))]:
 bad=copy.deepcopy(rows);mutate(bad)
 try:validate(bad)
 except AssertionError:controls.append({'id':name,'status':'REJECTED'})
 else:raise AssertionError('Accepted corruption '+name)
bindings={}
def bind(p,h=None):
 p=str(Path(p).resolve())
 if p in bindings:assert h is None or bindings[p]==h,p
 else:bindings[p]=h or sha(p)
for p,report in [(baseline_path,baseline),(gate_path,gate)]:
 bind(p)
 for source,h in report['hashes'].items():bind(p.parent/report['sourceSnapshots'][source],h)
 for artifact,h in report['artifactHashes'].items():bind(artifact,h)
for p,h in gate['hashes'].items():bind(ROOT/p,h)
for p,h in {**prepared['sources'],**prepared['copied'],**prepared['hashes']}.items():bind(ROOT/p,h)
assert len(prepared['transforms'])==4
for transform in prepared['transforms']:
 source=ROOT/transform['source'];output=Path(transform['output']);bind(source,transform['sourceHash']);bind(output,transform['outputHash'])
 assert output.read_text(encoding='utf-8')==source.read_text(encoding='utf-8')+transform['appended']
driver_key=next(p for p in baseline['sourceSnapshots'] if Path(p).resolve()==(ROOT/'scripts/engine/check-r16-workbench-ui-retention.mjs').resolve())
before_driver=(baseline_path.parent/baseline['sourceSnapshots'][driver_key]).read_text(encoding='utf-8')
after_driver=(ROOT/'scripts/engine/check-r16-workbench-ui-retention.mjs').read_text(encoding='utf-8')
old="win.webContents.debugger.attach('1.3');"
assert before_driver.count(old)==1
assert before_driver.replace(old,"if(!win.webContents.debugger.isAttached())"+old)==after_driver
first=read(ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/run-NMtIWI/result.json')
assert first['cycles']==0 and 'Debugger is already attached' in first['failure']
process=read(raw/'process.json');result=read(raw/'result.json')
assert process['exit']==0 and not process['timedOut'] and result['cycles']==39 and result['status']=='PASS' and not result['errors']
bind(__file__)
def check(pair):p,h=pair;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(check,bindings.items()))
last=rows[-1]['weak']['groups']
summary={'cycles':39,'observedChangedTexts':468,'uniqueTokens':len({r['token'] for r in rows}),'firstHeap':rows[0]['heap'],'lastHeap':rows[-1]['heap'],'lastGroups':last,'maxAlive':{k:max(r['weak']['groups'][k]['alive'] for r in rows) for k in kinds},'oldestSurvivingCycle':{k:last[k]['oldestLiveCycle'] for k in kinds},'allSurvivingTrackedStorageZero':True}
out=Path(tempfile.mkdtemp(prefix='record-',dir=raw.parent))
record={'identity':'r16-workbench-ui-retention-record/1','status':'SCOPED_WORKBENCH_UI_RECLAMATION_OBSERVED','contract':'docs/testing/R16-WORKBENCH-UI-RETENTION-v1.json','baseline':str(baseline_path),'current':str(gate_path),'prepared':str(prepared_path),'summary':summary,'corruptionControls':controls,'bindings':bindings,'productChanges':{},'actorCorrection':'Initial 0/1 failed before collection because the real app already attached the Electron debugger. Reuse the existing attachment when present; exact single actor correction verified; original failure retained.','scope':'Current actual complete Workbench React/IPC/Worker/native UI-only lifecycle, instrumented renderer with appended weak observers. Same parent PID/birth, 39 Run/Stop cycles, 468 distinct native-authored text observations and real canvas ink. Native UI current cleared and each old resource token rejected.','interpretation':'Report the actual last groups and oldest surviving cycles. Surviving closed owners have zero tracked bitmap/canvas/image/glyph storage and font owners; observed natural reclamation does not establish native graphics release or bounded RSS. Temporary surviving objects are not asserted to be leaks.','remaining':'Historical 99-cycle mixed UI/audio RSS rebound, native allocation attribution, complete GPU presented-frame association, capacity/performance qualification and second physical audio endpoint remain separate; endpoint stays deferred. Do not repeat this unchanged UI-only probe.','qualification':'NOT_RUN','formalAdmission':False}
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(out/'record.json'),'sha256':sha(out/'record.json'),'bindings':len(bindings),'controls':len(controls),'summary':summary},ensure_ascii=False))
