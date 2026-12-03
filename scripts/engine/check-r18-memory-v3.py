"""Fixed-window regressions: no short-run or partial evidence admission."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import tempfile
from memory_acceptance_policy import load_active_policy, ROOT, reference
from r18_memory_v3 import evaluate, PERIOD

active=load_active_policy();contract=json.loads((ROOT/'docs/testing/R18-MEMORY-v3-CONTINUOUS-v2.json').read_text())
profile=next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']=='Player')
begin=1800000000000;root=dict(pid=123,birth='134366760952057533')
receipt=dict(identity='r18-memory-observation/1',host='Player',preset='mixed',status='RECORDED',changedInputs=[],
 owner=root,preflight=False,warmup=dict(status='COMPLETE',frames=600,startedAt=begin-50,endedAt=begin),
 window=dict(beginUnixMs=begin,endUnixMs=begin+3600100,elapsedMs=3600100),
 events=[dict(kind=e['kind'],status='PASS',startedMs=e['atSeconds']*1000,completedMs=e['atSeconds']*1000+1000)
         for e in contract['hosts']['Player']['events']])
samples=[]
for i in range(36003):
 due=1_000_000_000+i*PERIOD;wall=(begin-100)*1_000_000+i*PERIOD
 p=dict(pid=root['pid'],birthFileTime100ns=root['birth'],snapshotBirth=root['birth'],status='MEASURED',
        name='game-player.exe',rssBytes=100*1048576,privateBytes=200*1048576)
 tree=dict(version='owned-process-native-snapshot/2',status='MEASURED',uncertainAncestry=[],rootPid=root['pid'],rootBirth=root['birth'],
           beforeUnixNs=str(wall),afterUnixNs=str(wall+1000),processes=[p],rssBytes=p['rssBytes'],privateBytes=p['privateBytes'])
 samples.append(dict(kind='final' if i==36002 else 'regular',slot=i,dueNs=due,startedNs=due,endedNs=due+1000,
                     sample=dict(status='MEASURED',observation=tree)))
cases=[]
receipt['persistentOwners']=[root]
receipt['cohort']=deepcopy(samples[0]['sample']['observation'])
def check(name,rs=receipt,ss=samples,expected='WITHIN_NATIVE_NUMERIC_ENVELOPE',error=None,failure=None):
 r=evaluate(rs,ss,contract,profile)
 assert r['status']==expected,(name,r['status'],r['errors'])
 assert not r['formalAdmission'] and r['qualification']=='NOT_RUN'
 if error:assert any(error in e for e in r['errors']),(name,r['errors'])
 if failure:assert any(e['code']==failure for e in r['failures']),(name,r['failures'])
 cases.append(dict(id=name,status='PASS'))
 return r
check('complete-36000-slots-active-budget')
for name,key,value,error in [
 ('preflight-cannot-admit','preflight',True,'PREFLIGHT_NOT_SIXTY_MINUTES'),
 ('failed-collector','status','FAILED','COLLECTION_FAILED'),
 ('drifted-inputs','changedInputs',['source'],'COLLECTION_FAILED'),
]:
 r=deepcopy(receipt);r[key]=value;check(name,r,expected='INCOMPLETE_EVIDENCE',error=error)
r=deepcopy(receipt);r['warmup']['frames']=599;check('missing-fixed-warmup',r,expected='INCOMPLETE_EVIDENCE',error='FIXED_WARMUP')
r=deepcopy(receipt);r['window']['elapsedMs']=3599999;check('short-duration',r,expected='INCOMPLETE_EVIDENCE',error='INCOMPLETE_DURATION')
for name,edit,error in [
 ('event-missing',lambda r:r['events'].pop(),'ORIGINAL_EVENT_COVERAGE'),
 ('event-failed',lambda r:r['events'][0].update(status='FAIL'),'ORIGINAL_EVENT_FAILED'),
 ('event-overrun',lambda r:r['events'][0].update(completedMs=1320000),'EVENT_OUTSIDE'),
 ('event-too-early',lambda r:r['events'][0].update(startedMs=1199999),'EVENT_OUTSIDE'),
]:
 r=deepcopy(receipt);edit(r);check(name,r,expected='INCOMPLETE_EVIDENCE',error=error)
check('last-slot-missing',ss=samples[:-1],expected='INCOMPLETE_EVIDENCE',error='NATIVE_FINAL_MISSING')
for name,edit,error in [
 ('skipped-slot',lambda s:s.update(kind='skipped'),'NATIVE_SLOT_COVERAGE'),
 ('duplicate-slot',lambda s:s.update(slot=0),'NATIVE_SLOT_COVERAGE'),
 ('late-sample',lambda s:s.update(startedNs=s['dueNs']+PERIOD),'NATIVE_CADENCE'),
 ('overlong-query',lambda s:s.update(endedNs=s['startedNs']+PERIOD),'NATIVE_CADENCE'),
 ('unavailable',lambda s:s['sample'].update(status='NOT_RUN'),'NATIVE_UNAVAILABLE'),
 ('incoherent-tree',lambda s:s['sample']['observation'].update(privateBytes=0),'INCOHERENT_SUM'),
 ('root-replaced',lambda s:s['sample']['observation'].update(rootBirth='2'),'ROOT_CHANGED'),
 ('uncertain-ancestry',lambda s:s['sample']['observation'].update(uncertainAncestry=[1]),'NATIVE_OWNERSHIP'),
]:
 ss=samples.copy();ss[10]=deepcopy(ss[10]);edit(ss[10]);check(name,ss=ss,expected='INCOMPLETE_EVIDENCE',error=error)
# A warmup peak survives subsequent missing evidence; transition peaks cannot disappear.
for slot,name in [(0,'warmup-peak'),(12001,'transition-peak')]:
 ss=samples.copy();ss[slot]=deepcopy(ss[slot]);t=ss[slot]['sample']['observation'];t['privateBytes']=900*1048576;t['processes'][0]['privateBytes']=t['privateBytes']
 check(name,ss=ss,expected='FAIL_NATIVE_NUMERIC_ENVELOPE',failure='FAIL_CAPACITY_MARGIN')
 if slot==0:
  ss[10]=dict(kind='skipped');check('early-peak-preserved-on-later-gap',ss=ss,expected='INCOMPLETE_EVIDENCE',failure='FAIL_CAPACITY_MARGIN')
# Constant RSS cannot hide increasing private commit; shrinking owners cannot cancel growth.
ss=deepcopy(samples)
for i,row in enumerate(ss):
 t=row['sample']['observation'];growth=(i//600)*1048576;t['privateBytes']+=growth;t['processes'][0]['privateBytes']+=growth
check('private-growth-fails',ss=ss,expected='FAIL_NATIVE_NUMERIC_ENVELOPE',failure='FAIL_PRIVATE_COMMIT_DRIFT')
for i,row in enumerate(ss):
 t=row['sample']['observation'];q=dict(t['processes'][0],pid=124,birthFileTime100ns='134366760952057534',snapshotBirth='134366760952057534',
                                     name='persistent.exe',privateBytes=(100-i//600)*1048576,rssBytes=10*1048576)
 t['processes'].append(q);t['privateBytes']+=q['privateBytes'];t['rssBytes']+=q['rssBytes']
r=deepcopy(receipt);r['persistentOwners'].append(dict(pid=124,birth='134366760952057534'))
r['cohort']=deepcopy(ss[0]['sample']['observation'])
check('shrinking-owner-no-cancellation',rs=r,ss=ss,expected='FAIL_NATIVE_NUMERIC_ENVELOPE',failure='FAIL_PRIVATE_COMMIT_DRIFT')
ss=samples.copy();ss[1200]=deepcopy(ss[1200]);t=ss[1200]['sample']['observation'];q=dict(t['processes'][0],pid=125,name='unknown.exe');t['processes'].append(q)
for m in ['rssBytes','privateBytes']:t[m]+=q[m]
check('new-persistent-owner-rejected',ss=ss,expected='INCOMPLETE_EVIDENCE',error='UNDECLARED_PERSISTENT_OWNER')
ss=deepcopy(samples)
for row in ss:
 t=row['sample']['observation'];q=dict(t['processes'][0],pid=125,name='game-runtime.exe');t['processes'].append(q)
 for m in ['rssBytes','privateBytes']:t[m]+=q[m]
check('helper-name-cannot-hide-persistent-owner',ss=ss,expected='INCOMPLETE_EVIDENCE',error='HELPER_IS_PERSISTENT_OWNER')
ss=samples.copy()
for index in [2,3,4]:
 ss[index]=deepcopy(ss[index]);t=ss[index]['sample']['observation'];q=dict(t['processes'][0],pid=125,name='game-runtime.exe');t['processes'].append(q)
 for m in ['rssBytes','privateBytes']:t[m]+=q[m]
check('bounded-finite-helper-retained-in-tree-peaks',ss=ss)
ss[3]=samples[3]
check('same-helper-birth-reappeared-rejected',ss=ss,expected='INCOMPLETE_EVIDENCE',error='HELPER_IDENTITY_REAPPEARED')
out=Path(tempfile.mkdtemp(prefix='r18-method-check-',dir=ROOT/'artifacts/engine-functional/memory-v3-adoption'))/'result.json'
out.write_text(json.dumps(dict(identity='r18-memory-v3-tests/1',status='PASS',cases=cases,failures=[],skips=[],
 inputs=[reference(Path(__file__)),reference('scripts/engine/r18_memory_v3.py'),reference('docs/testing/R18-MEMORY-v3-CONTINUOUS-v2.json')],
 qualification='NOT_RUN',formalAdmission=False),indent=2)+'\n')
print(json.dumps(dict(result=str(out),passed=len(cases))))
