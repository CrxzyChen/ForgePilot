"""Freeze a one-variable output-precision comparison with the identical private binary and original bodies."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import os
import subprocess
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-color-srgb8-resolve';BASE.mkdir(exist_ok=True)
PRIOR=ROOT/'artifacts/engine-functional/r16-color-deterministic-resolve/prepared-qe5io2mu'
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
for p in [PRIOR/'contract.json',PRIOR/'audit-result.json',PRIOR/'result.json',ROOT/'artifacts/engine-functional/r16-color-candidate-native/prepared-bm7ulaeu/node-output-stage-classification.json',ROOT/'D:/game-creator/artifacts/engine-functional/r16-color-srgb8-resolve/preparation-failure-p1m_nysr/failure.json']:
 inputs[str(p)]=digest(p)
for n in ['prepare-r16-color-srgb8-resolve-v2.py','run-r16-color-srgb8-resolve.py','check-r16-color-srgb8-resolve.py','private-color-srgb8-resolve.wgsl']:
 p=ROOT/'scripts/engine'/n;inputs[str(p)]=digest(p)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE));actors=[];copies=[];relocations=[]
def exact_copy(src,dst):
 src,dst=Path(src),Path(dst);dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dst)
 h=digest(src);assert digest(dst)==h;inputs[str(src)]=inputs[str(dst)]=h
 return h
for name in ['product-all-list.txt','product-ignored-list.txt','test-list-identity-proof.json']:
 # The runner writes a fresh identity proof from the four byte-identical metadata lists.
 if name=='test-list-identity-proof.json':continue
 exact_copy(PRIOR/name,out/name)
for item in old['actors']:
 folder=out/(item['gpu']+'-'+item['case']);folder.mkdir();(folder/'temp').mkdir();original=Path(item['folder'])
 new=copy.deepcopy(item);new['folder']=str(folder);env=new['environment']
 assert env['R16_PRIVATE_SOURCE_BITS']=='16' and env['R16_PRIVATE_TARGET_BITS']=='16' and env['R16_PRIVATE_COST']=='0'
 env['R16_PRIVATE_TARGET_BITS']='8';env['TEMP']=env['TMP']=str(folder/'temp')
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
workspace=out/'diagnostic-workspace';private_copies=[];source_changes=[]
prior_workspace=Path(old['candidateMain']).parents[3]
changed={'crates/player/src/main.rs','crates/player/src/multisample_target.rs','crates/player/src/private_color_transfer.rs','crates/player/src/private-color-msaa-quantization.wgsl'}
for src in prior_workspace.rglob('*'):
 if not src.is_file():continue
 rel=src.relative_to(prior_workspace);dst=workspace/rel;h=exact_copy(src,dst)
 if rel.as_posix() not in changed:private_copies.append(dict(source=str(src),copy=str(dst),sha256=h))
def patch_file(relative,replacements):
 dst=workspace/relative;src=prior_workspace/relative;s=dst.read_text(encoding='utf8')
 for a,b in replacements:
  assert s.count(a)==1,(relative,a,s.count(a));s=s.replace(a,b)
 dst.write_text(s,encoding='utf8');inputs[str(dst)]=digest(dst)
 source_changes.append(dict(source=str(src),copy=str(dst),beforeSha256=digest(src),afterSha256=digest(dst),replacements=replacements))
patch_file('crates/player/src/main.rs',[
 ('Targets::new(&device,&config,explicit,&multisample_target.view)','Targets::new(&device,&config,explicit,&multisample_target.encoded_view)'),
 ('self.private_color_targets.resize(&self.device,&self.config,&self.multisample_target.view);','self.private_color_targets.resize(&self.device,&self.config,&self.multisample_target.encoded_view);'),
 ('if std::env::var("R16_PRIVATE_TARGET_BITS").as_deref()==Ok("16"){wgpu::TextureFormat::Rgba16Float}else{wgpu::TextureFormat::Rgba32Float}',
  'match std::env::var("R16_PRIVATE_TARGET_BITS").as_deref(){Ok("8")=>wgpu::TextureFormat::Bgra8UnormSrgb,Ok("16")=>wgpu::TextureFormat::Rgba16Float,Ok("32")|Err(_)=>wgpu::TextureFormat::Rgba32Float,_=>panic!("PRIVATE_TARGET_BITS_INVALID")}')])
patch_file('crates/player/src/multisample_target.rs',[
 ('pub view: wgpu::TextureView,','pub view: wgpu::TextureView,\n    pub encoded_view: wgpu::TextureView,'),
 ('view_formats: &[],','view_formats: &[wgpu::TextureFormat::Bgra8Unorm],'),
 ('let view = texture.create_view(&wgpu::TextureViewDescriptor::default());',
  'let view = texture.create_view(&wgpu::TextureViewDescriptor::default());\n        assert_eq!(config.format,wgpu::TextureFormat::Bgra8UnormSrgb);\n        let encoded_view=texture.create_view(&wgpu::TextureViewDescriptor{format:Some(wgpu::TextureFormat::Bgra8Unorm),..Default::default()});'),
 ('Self { _texture: texture, view }','Self { _texture: texture, view,encoded_view }')])
patch_file('crates/player/src/private_color_transfer.rs',[
 ('four-sample float attachment;encode-quantize-decode each final sample before resolve','original per-draw sRGB8 attachment;compatible UNORM view reads encoded stored bytes before fixed-linear1023 resolve')])
src=ROOT/'scripts/engine/private-color-srgb8-resolve.wgsl';dst=workspace/'crates/player/src/private-color-msaa-quantization.wgsl'
h=exact_copy(src,dst);source_changes.append(dict(source=str(prior_workspace/'crates/player/src/private-color-msaa-quantization.wgsl'),copy=str(dst),beforeSha256=digest(prior_workspace/'crates/player/src/private-color-msaa-quantization.wgsl'),afterSha256=h,replacementSource=str(src)))
for entry in old['testSources'].values():
 src=Path(entry['source']);dst=workspace/src.relative_to(ROOT);assert digest(src)==digest(dst)==entry['sha256']
test_sources={name:{**v,'copy':str(workspace/Path(v['copy']).relative_to(prior_workspace))}for name,v in old['testSources'].items()}
main=str(workspace/'crates/player/src/main.rs');exe=str(out/'private-candidate-test.exe')
command=old['compilerCommand'][:];command[1]=main;command[-1]=exe
# Same opt3/assertion/overflow profile and immutable dependency set; compilation stays private.
for proof in [ROOT/'artifacts/engine-functional/r16-node-stored-msaa/prepared-4rssk8m7/audit-result.json',ROOT/'artifacts/engine-functional/r16-resolve-precision-screen/analysis-8bt4nigz/result.json']:
 inputs[str(proof)]=digest(proof)
policy=copy.deepcopy(old);policy.update(identity='r16-private-color-srgb8-resolve-plan/1',inputs=inputs,actors=actors,neutralCopies=copies,
 privateCandidateCopies=private_copies,testSources=test_sources,candidateMain=main,compilerCommand=command,executable=exe,
 originalTestIdentitiesExpected=412,originalIgnoredIdentitiesExpected=110,selectedVariant='source16-target-srgb8-unorm-alias-fixed-linear1023-uniform-identity',
 reusedExecutable=False,independentVariable='Preserve original per-draw Bgra8UnormSrgb storage;read encoded bytes through compatibleBgra8Unorm MSAA view. Albedo source16/cpuFloat32,uniformidentity,fixedlinear1023 andstandardfinalsRGB8 remainfixed againstpriorfloating-target candidate.',
 neutralFixtureRelocations=relocations,privateSourceChanges=source_changes,pairedReferenceAudit=str(PRIOR/'audit-result.json'),
 originalGoldenAndToleranceChanged=False,productSourceChanged=False,productCorrectionAdopted=False,newProductOriginalExecutions=0,
 quantizationLimitation='Original8bit sRGB target restores intermediate per-draw storage and blending quantization absent from priorRGBA16Float target. Private one-format experiment only;no claim of driver algorithm,all-public-format support or window/performance qualification.',
 scope='Private copied renderer per-draw sRGB8 target with compatibleUNORM sample view and explicit fixedlinear1023 resolve. Encodeduniform identity preserved. '
 'Full original named morph/node bodies and all unchanged resource/golden bytes on bothGPUs. '
 'No original assertions/oracles/budgets change,no publicSDK/project admission/productsource adoption/Studio qualification.')
write(out/'precompile-contract.json',policy)
with(out/'compiler-stdout.txt').open('xb')as stdout,(out/'compiler-stderr.txt').open('xb')as stderr:
 child=subprocess.Popen(command,cwd=ROOT,env={**os.environ,**old['compileEnvironment']},stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
 write(out/'compiler-started.json',dict(pid=child.pid,command=command));timed_out=False
 try:code=child.wait(timeout=360)
 except subprocess.TimeoutExpired:timed_out=True;child.kill();code=child.wait()
write(out/'compiler-outcome.json',dict(pid=child.pid,exitCode=code,timedOut=timed_out));assert code==0 and not timed_out,str(out/'compiler-stderr.txt')
for name in ['precompile-contract.json','compiler-started.json','compiler-outcome.json','compiler-stdout.txt','compiler-stderr.txt']:
 inputs[str(out/name)]=digest(out/name)
inputs[exe]=digest(exe);policy['executableSha256']=digest(exe);metadata=[]
for mode in ['all','ignored']:
 cmd=[exe]+(['--ignored']if mode=='ignored'else[])+['--list','--test-threads=1']
 result=subprocess.run(cmd,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
 assert result.returncode==0
 f=out/('candidate-'+mode+'-list.txt');f.write_bytes(result.stdout);inputs[str(f)]=digest(f)
 names=[x[:-6]for x in result.stdout.decode('utf8').splitlines()if x.endswith(': test')]
 original=[x[:-6]for x in(out/('product-'+mode+'-list.txt')).read_text(encoding='utf8').splitlines()if x.endswith(': test')]
 assert names==original and len(names)==(412 if mode=='all'else 110)
 metadata.append(dict(command=cmd,exitCode=result.returncode,mode=mode,count=len(names),gpuContexts=0))
write(out/'inventory-scope-proof.json',dict(status='FROZEN_BEFORE_NAMED_NATIVE_EXECUTION',compiledTests=412,compiledIgnored=110,namedNativeActorsBeforeCorrection=0,
 metadataActors=metadata,priorProductListsRetained=True,hashes={str(out/(n+'-'+m+'-list.txt')):digest(out/(n+'-'+m+'-list.txt'))for n in ['product','candidate']for m in ['all','ignored']}))
policy['inputs']=inputs;write(out/'contract.json',policy)
print(json.dumps(dict(root=str(out),contract=str(out/'contract.json'),compilerExitCode=code,cases=len(actors),neutralCopies=len(copies))))
