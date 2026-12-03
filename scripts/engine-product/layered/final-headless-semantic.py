"""Validate retained headless outputs against the original opaque-session contract."""
import copy,json,re,zipfile
from pathlib import Path
from sources import ROOT,sha,native_sources,host_sources,write_new
b=ROOT/'artifacts/engine-product/N11';src=b/'final-headless-01';out=b/'final-headless-semantic-01';out.mkdir(exist_ok=False);pins={}
def read(path):
 pins[path.relative_to(ROOT).as_posix()]=sha(path)
 return json.loads(path.read_bytes())
prior=read(src/'result.json');old_inputs=read(src/'inputs.json')
for p,h in old_inputs.items():assert sha(ROOT/p)==h,p
assert prior['status']=='FAIL' and not prior['exactOutputEquality'] and prior['sourcesUnchanged']
assert all(r['exit']==0 and r['processRetired'] for r in prior['runs'])
assert native_sources()==read(b/'final-before-01/native.json') and host_sources()==read(b/'final-before-01/host.json')
test='crates/player/src/native_player_physics_save_tests.rs';runtime='crates/engine-runtime/src/admission/mod.rs'
archive=b/'baseline-20261111/source.zip';pins[archive.relative_to(ROOT).as_posix()]=sha(archive)
original=zipfile.ZipFile(archive).read(test).decode().replace('\r','')
current=(ROOT/test).read_text(encoding='utf8')
rule='observed["renderSnapshot"]["sessionId"] = plain["renderSnapshot"]["sessionId"].clone();'
assert rule in original and rule in current
assert '// Each independent host has its own opaque session identity' in original
assert 'getrandom::fill(&mut nonce)' in (ROOT/runtime).read_text(encoding='utf8')
for p in [test,runtime]:pins[p]=sha(ROOT/p)
before=read(src/'baseline.json');after=read(src/'final.json');differences=[]
def diff(x,y,path=''):
 if type(x)!=type(y):differences.append(path);return
 if isinstance(x,dict):
  for k in sorted(x.keys()|y.keys()):
   if k not in x or k not in y:differences.append(path+'/'+k)
   else:diff(x[k],y[k],path+'/'+k)
 elif isinstance(x,list):
  if len(x)!=len(y):differences.append(path+'/length')
  for i,(xx,yy) in enumerate(zip(x,y)):diff(xx,yy,path+'/'+str(i))
 elif x!=y:differences.append(path)
diff(before,after)
ids=[v['renderSnapshot']['sessionId'] for v in [before,after]]
assert all(re.fullmatch(r'session:[0-9a-f]{32}',v) for v in ids) and ids[0]!=ids[1]
assert differences==['/renderSnapshot/sessionId'],differences
adjusted=copy.deepcopy(after);adjusted['renderSnapshot']['sessionId']=before['renderSnapshot']['sessionId']
assert adjusted==before
assert all(v['tick']==180 and v['status']=='completed' and v['backend']=='game-runtime' for v in [before,after])
request=read(src/'request.json');assert request['ticks']==180 and len(request['inputs'])==2
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
write_new(out/'inputs.json',pins)
write_new(out/'result.json',dict(status='PASS_ORIGINAL_HEADLESS_SEMANTICS',rawRun='artifacts/engine-product/N11/final-headless-01/result.json',originalStrictComparison='FAIL_RETAINED_DISTINCT_OPAQUE_SESSION_IDENTITIES',ticks=180,inputChanges=2,sourcesUnchanged=True,exactOutputEquality=False,distinctValidSessionIdentities=True,differentPaths=differences,allOtherOutputExactlyEqual=True,contractSources=[test,runtime],scope='Recheck retained raw outputs under the pre-existing assertion in both baseline source archive and current tests. Only the independent opaque session identity is compared by its distinct-valid-identity contract; all other JSON fields exactly match. No production change, new native run, clock conversion or ignored content field.'))
print('PASS_ORIGINAL_HEADLESS_SEMANTICS',out)
