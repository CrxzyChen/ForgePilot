import copy,hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
baseline_path=ROOT/'artifacts/engine-functional/R16/ui-normal-retention/run-7fTgX1/result.json'
gate_path=ROOT/'artifacts/engine-functional/R16/ui-normal-retention/run-TINAun/result.json'
baseline,gate=read(baseline_path),read(gate_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==3
assert gate['status']=='PASS' and len(gate['cases'])==3 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
raw=ROOT/'artifacts/engine-functional/r16-ui-normal-retention/run-jy8oLH'
parents=[read(raw/f'parent-{i}-cycles.json') for i in range(1,4)]
kinds=['view','resources','surface','glyph-cache','glyph-bitmap','image-bitmap','dom-canvas']
def validate(rows):
 assert len(rows)==39
 for index,row in enumerate(rows):
  assert row['cycle']==index and row['dpi']==[1,1.5,2][index%3]
  assert row['status']=='PASS' and row['publications']==12 and row['ink']>100 and row['closeCalls']==1
  before,after=row['before'],row['after']
  assert before['surface']['nodes']==24 and before['surface']['created']<=48
  assert before['resources']['images']==1 and before['resources']['decodedBytes']==1024
  assert after['closed'] and after['sequence'] is None and after['input']['pending']==0
  assert after['surface']['nodes']==after['surface']['spareNodes']==0
  glyph=after['surface']['glyphs']
  assert all(glyph[k]==0 for k in ['entries','bytes','leases','measurementPixels'])
  resource=after['resources']
  assert resource['closed'] and not resource['fontRegistered'] and resource['images']==resource['decodedBytes']==0
  assert resource['sharedFont']['entries']==resource['sharedFont']['realizations']==1
  assert resource['sharedFont']['registeredOwners']==0
  assert row['weak']['sentinel']['created']==row['weak']['sentinel']['alive']==1
  for kind in kinds:
   w=row['weak'][kind]
   assert w['created']==w['alive']+w['collected'] and w['closedStorageBytes']==0
   assert 0<=w['collected']<=w['created']
   if w['alive']:assert 0<=w['oldestLiveCycle']<=index
  for kind in ['view','resources','surface','glyph-cache','image-bitmap']:assert row['weak'][kind]['created']==index+1
  assert row['weak']['dom-canvas']['created']==44*(index+1)
  assert row['weak']['glyph-bitmap']['created']==38*(index+1)
  assert row['heap']['usedSize']<=row['heap']['totalSize'] and row['dom']['nodes']>0
for rows in parents:validate(rows)
controls=[]
for name,change in [('missing-cycle',lambda r:r.pop()),('live-bitmap-storage',lambda r:r[20]['weak']['glyph-bitmap'].__setitem__('closedStorageBytes',4)),('lost-sentinel',lambda r:r[5]['weak']['sentinel'].__setitem__('alive',0)),('unreleased-resource',lambda r:r[12]['after']['resources'].__setitem__('images',1))]:
 corrupted=copy.deepcopy(parents[0]);change(corrupted)
 try:validate(corrupted)
 except AssertionError:controls.append(dict(id=name,status='REJECTED'))
 else:raise AssertionError('Corrupt observation accepted: '+name)
bindings={}
def bind(p,h=None):
 p=Path(p).resolve();actual=sha(p);assert h is None or actual==h,str(p);bindings[str(p)]=actual
for path,report in [(baseline_path,baseline),(gate_path,gate)]:
 bind(path)
 for p,h in report['hashes'].items():bind(path.parent/report['sourceSnapshots'][p],h)
 for p,h in report['artifactHashes'].items():bind(p,h)
for p,h in gate['hashes'].items():bind(ROOT/p,h)
for i in range(1,4):
 process=read(raw/f'parent-{i}-process.json');assert process['exit']==0 and not process['timedOut']
 old=read(ROOT/f'artifacts/engine-functional/r16-ui-normal-retention/run-uqonqe/parent-{i}.json');assert old['cycles']==0 and 'View/receiver/input survived' in old['error']
summaries=[]
for i,rows in enumerate(parents,1):
 last=rows[-1];collected={k:last['weak'][k]['collected'] for k in kinds}
 # This describes observed collection, not a required GC deadline or leak-freedom gate.
 assert all(last['weak'][k]['oldestLiveCycle']==38 for k in kinds)
 summaries.append(dict(parent=i,cycles=39,publications=468,lastWeak=last['weak'],collected=collected,rendererHeapFirst=rows[0]['heap'],rendererHeapLast=last['heap'],domFirst=rows[0]['dom'],domLast=last['dom']))
bind(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=ROOT/'artifacts/engine-functional/r16-ui-normal-retention'))
record=dict(identity='r16-ui-normal-retention-record/1',status='SCOPED_NORMAL_RENDERER_RECLAMATION_OBSERVED',contract='docs/testing/R16-UI-NORMAL-RETENTION-v1.json',baseline=str(baseline_path),current=str(gate_path),scope='Three independent actual Electron renderers, current ordinary UI2 classes, historical native publication with controlled token/ordered changed-text delivery and real pinned font/PNG. Prototype observers record weak wrapper lifetimes and explicit disposal counters; no product changes or forced GC.',parents=3,cycles=117,changedPublications=1404,summary=summaries,corruptionControls=controls,bindings=bindings,productChanges={},interpretation='In all three controlled renderers the first 38 cycles of view/resource/surface/glyph-cache/image owners, 1444 glyph bitmap wrappers and 1672 DOM canvas wrappers were naturally collected. Only the latest cycle wrappers remained observable, with all tracked bitmap/canvas storage already zero. This did not reproduce persistent wrapper accumulation in the isolated ordinary UI classes. It does not establish native graphics allocation release, whole-workbench retention or bounded RSS.',actorCorrection='Initial 0/3 used a nonexistent input.work.closed field. Preserved failure/sources; corrected observation to the real pending counter plus rejected post-close input and unchanged input-work check. Production unchanged; no weakening of resource retirement or GC criterion.',next='Reuse the verified weak-reference observer in a current complete Workbench owner/publication lifecycle to distinguish caller/subscription retention from isolated UI implementation. Do not rerun this unchanged controlled probe or infer a new memory tolerance.',qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);print(json.dumps(dict(path=str(out/'record.json'),sha256=sha(out/'record.json'),bindings=len(bindings),parents=3,cycles=117,controls=len(controls))))
