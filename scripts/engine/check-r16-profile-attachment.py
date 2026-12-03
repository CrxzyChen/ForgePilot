"""Baseline and controls for attaching partial measured profiles without promotion."""
import copy,hashlib,importlib.util,json,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
path=ROOT/'scripts/engine/check-r16-acceptance-v2.py';spec=importlib.util.spec_from_file_location('adapter',path);adapter=importlib.util.module_from_spec(spec);spec.loader.exec_module(adapter)
base=ROOT/'artifacts/engine-functional/r16-profile-attachment';base.mkdir(exist_ok=True);out=Path(tempfile.mkdtemp(prefix='checks-',dir=base));cases=[]
def check(name,fn):
 try:fn();cases.append({'id':name,'status':'PASS'})
 except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
def rejects(fn):
 try:fn()
 except ValueError:return
 raise AssertionError('Invalid profile admitted')
def result(task='P86-02'):
 return {'task':task,'status':'INCOMPLETE','currentProfileStatus':'NOT_RUN','qualification':'NOT_RUN','formalAdmission':False,'policyCases':[{'id':task+'-C'+str(i),'dimensions':{'capacity':'NOT_RUN','performance':'NOT_RUN'} if i==2 else {'functional':'FAIL'},'profileRefs':[],'originalStatus':'FAIL' if i==1 else 'PASS','originalError':'preserved' if i==1 else None} for i in range(1,5)]}
profile={'identity':'r16-current-timeline-numeric-profile/1','status':'CURRENT_SCOPED_MEMORY_PROFILE','scope':'CURRENT_STUDIO_MIXED_LIFECYCLE_MEMORY_ONLY','qualification':'INCOMPLETE','formalAdmission':False,'numericFailures':[],'diagnosticAlerts':[{'metric':'R16.postCycleRssGrowthMiB','verdict':'ALERT'}]}
ref={'path':'bound-profile.json','sha256':'a'*64}
def partial():
 r=result();old=copy.deepcopy(r);adapter.attach_memory_profile(r,ref,profile)
 assert r['status']=='INCOMPLETE' and r['currentProfileStatus']=='SCOPED_PROFILE_AVAILABLE_QUALIFICATION_INCOMPLETE' and r['formalAdmission'] is False
 for a,b in zip(old['policyCases'],r['policyCases']):
  assert a['dimensions']==b['dimensions'] and a['originalStatus']==b['originalStatus'] and a['originalError']==b['originalError']
 assert len(r['policyCases'][1]['profileRefs'])==1 and not any(c['profileRefs'] for i,c in enumerate(r['policyCases']) if i!=1)
check('partial-profile-attached-without-legacy-or-dimension-promotion',partial)
def failure():
 p=copy.deepcopy(profile);p['numericFailures']=[{'metric':'R16.studioViewportPeakRssMiB'}];r=result();adapter.attach_memory_profile(r,ref,p);assert r['status']=='FAIL' and r['currentProfileStatus']=='SCOPED_PROFILE_NUMERIC_FAILURE'
check('hard-numeric-failure-not-hidden',failure)
for field,value in [('identity','other'),('scope','WHOLE_R16'),('qualification','PASS'),('formalAdmission',True)]:
 def invalid(field=field,value=value):
  p=copy.deepcopy(profile);p[field]=value;rejects(lambda:adapter.attach_memory_profile(result(),ref,p))
 check('reject-invalid-'+field,invalid)
def wrong_case():
 r=result();r['policyCases'][1]['id']='invented';rejects(lambda:adapter.attach_memory_profile(r,ref,profile))
check('missing-target-case-rejected',wrong_case)
def mapping():
 for task,target in [('P85-02',4),('P86-01',4),('P86-02',2)]:
  r=result(task);r['status']='FAIL';adapter.attach_memory_profile(r,ref,profile);assert r['status']=='FAIL' and len(r['policyCases'][target-1]['profileRefs'])==1
check('exact-original-case-mapping-and-failure-preservation',mapping)
def duplicate():
 r=result();adapter.attach_memory_profile(r,ref,profile);rejects(lambda:adapter.attach_memory_profile(r,ref,profile))
check('duplicate-attachment-rejected',duplicate)
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
report={'identity':'r16-profile-attachment-controls/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':{str(p):sha(p) for p in [path,Path(__file__),ROOT/'docs/testing/R16-TIMELINE-PROFILE-ADMISSION-v1.json']},'qualification':'NOT_RUN','formalAdmission':False}
(out/'adapter-source.py').write_bytes(path.read_bytes());(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'passed':sum(c['status']=='PASS' for c in cases),'total':len(cases)},ensure_ascii=False));raise SystemExit(report['status']!='PASS')
