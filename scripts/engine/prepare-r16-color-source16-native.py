"""Freeze a one-variable output-precision comparison with the identical private binary and original bodies."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-color-source16-native';BASE.mkdir(exist_ok=True)
PRIOR=ROOT/'artifacts/engine-functional/r16-color-candidate-native/prepared-bm7ulaeu'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def digest(p):
 with Path(p).open('rb') as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):
 with Path(p).open('x',encoding='utf8') as s:json.dump(v,s,indent=2)
old=read(PRIOR/'contract.json');audit=read(PRIOR/'audit-result.json')
assert audit['status']=='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY'
assert [x['nativeStatus']for x in audit['outcomes']]==['PASS','FAIL','PASS','FAIL']
inputs={**old['inputs']}
for p,h in inputs.items():assert digest(p)==h,p
for p in [PRIOR/'contract.json',PRIOR/'audit-result.json',PRIOR/'result.json',PRIOR/'node-output-stage-classification.json']:
 inputs[str(p)]=digest(p)
for n in ['prepare-r16-color-source16-native.py','run-r16-color-source16-native.py','check-r16-color-source16-native.py']:
 p=ROOT/'scripts/engine'/n;inputs[str(p)]=digest(p)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE));actors=[];copies=[];relocations=[]
def exact_copy(src,dst):
 src,dst=Path(src),Path(dst);dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dst)
 h=digest(src);assert digest(dst)==h;inputs[str(src)]=inputs[str(dst)]=h
 return h
for name in ['product-all-list.txt','product-ignored-list.txt','candidate-all-list.txt','candidate-ignored-list.txt','inventory-scope-correction.json','test-list-identity-proof.json']:
 # The runner writes a fresh identity proof from the four byte-identical metadata lists.
 if name=='test-list-identity-proof.json':continue
 exact_copy(PRIOR/name,out/name)
for item in old['actors']:
 if item['case']!='morph':continue
 folder=out/(item['gpu']+'-'+item['case']);folder.mkdir();(folder/'temp').mkdir();original=Path(item['folder'])
 new=copy.deepcopy(item);new['folder']=str(folder);env=new['environment']
 assert env['R16_PRIVATE_SOURCE_BITS']=='16' and env['R16_PRIVATE_TARGET_BITS']=='16' and env['R16_PRIVATE_COST']=='0'
 env['R16_PRIVATE_TARGET_BITS']='16';env['R16_PRIVATE_FLOAT32']='0';env['R16_PRIVATE_TRANSFER']='0';env['TEMP']=env['TMP']=str(folder/'temp')
 for entry in old['neutralCopies']:
  prev=Path(entry['copy'])
  if not prev.is_relative_to(original):continue
  dest=folder/prev.relative_to(original);h=exact_copy(entry['source'],dest);assert h==entry['sha256']
  copies.append(dict(source=entry['source'],copy=str(dest),sha256=h))
 if item['case']=='morph':
  src=original/'fixture.json';value=read(src);value['root']=str(folder/'resources');dest=folder/'fixture.json'
  write(dest,value);env['AIGAME_MORPH_DRAW_FIXTURE']=str(dest)
 else:
  src=original/'native/cases.json';value=read(src)
  for i,c in enumerate(value):c['root']=str(folder/'resources'/str(i))
  dest=folder/'native/cases.json';dest.parent.mkdir();write(dest,value)
  env['AIGAME_NODE_RESIDENCY_OUTPUT']=str(folder/'native');env['AIGAME_NODE_RESIDENCY_BASELINE']=str(folder/'baseline')
 inputs[str(src)]=digest(src);inputs[str(dest)]=digest(dest)
 relocations.append(dict(source=str(src),copy=str(dest),allowedChange='root-only neutral fixture relocation'))
 actors.append(new)
policy=copy.deepcopy(old);policy.update(identity='r16-private-color-source16-native-original-test-plan/1',inputs=inputs,actors=actors,neutralCopies=copies,
 originalTestIdentitiesExpected=412,originalIgnoredIdentitiesExpected=110,selectedVariant='source16-nativeBgra8UnormSrgb-noTerminalTransfer',
 reusedExecutable=True,reusedCompilerOutcome=str(PRIOR/'compiler-outcome.json'),reusedCompileContract=str(PRIOR/'contract.json'),
 independentVariable='CPU colour-source half16 standarddecode only;native sRGB output target/MSAAresolve retained;no explicit terminal transfer',neutralFixtureRelocations=relocations,
 pairedReferenceAudit=str(PRIOR/'audit-result.json'),compilerInvocations=0,newProductOriginalExecutions=0,
 scope='Identical immutable private candidate binary and unchanged complete original morph/node bodies, byte-identical golden/neutralresources on bothGPUs. '
 'Only CPU color texture decode tohalf16;nativeBgra8UnormSrgb/MSAAresolve unchanged. Full original morph preparations/assertions retained. '
 'No original assertions/oracles/budgets change,no publicSDK/project admission/productsource adoption/Studio qualification.')
write(out/'contract.json',policy)
print(json.dumps(dict(root=str(out),contract=str(out/'contract.json'),compilerInvocations=0,cases=len(actors),neutralCopies=len(copies))))
