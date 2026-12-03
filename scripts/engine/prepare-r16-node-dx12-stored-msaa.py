"""Freeze a current-source original-body probe reading actual stored MSAA samples."""
import copy,hashlib,json,os,shutil,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-node-dx12-stored-msaa';BASE.mkdir(exist_ok=True)
PRIOR=ROOT/'artifacts/engine-functional/r16-color-candidate-native/prepared-bm7ulaeu'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):
 with Path(p).open('x',encoding='utf8')as s:json.dump(v,s,indent=2)
old=read(PRIOR/'contract.json');inputs={**old['inputs']}
for p,h in inputs.items():assert digest(p)==h,p
record=ROOT/'artifacts/engine-functional/r16-color-resolve-order/record-x1lvu4fc/record.json';r=read(record)
assert r['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in r['protectedHashes'].items():assert digest(ROOT/p)==h,p
inputs[str(record)]=digest(record)
for n in ['prepare-r16-node-dx12-stored-msaa.py','run-r16-node-dx12-stored-msaa.py','check-r16-node-dx12-stored-msaa.py','private-node-stored-msaa-samples.rs']:
 p=ROOT/'scripts/engine'/n;inputs[str(p)]=digest(p)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE));workspace=out/'diagnostic-workspace';copies=[];source_changes=[]
def exact_copy(src,dst):
 src,dst=Path(src),Path(dst);dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dst)
 h=digest(src);assert digest(dst)==h;inputs[str(src)]=inputs[str(dst)]=h;return h
prior_workspace=Path(old['candidateMain']).parents[3]
modified=['crates/player/src/main.rs','crates/player/src/multisample_target.rs']
for p in prior_workspace.rglob('*'):
 if not p.is_file():continue
 rel=p.relative_to(prior_workspace);src=ROOT/rel
 if not src.is_file():continue
 dst=workspace/rel;h=exact_copy(src,dst)
 if rel.as_posix()not in modified:copies.append(dict(source=str(src),copy=str(dst),sha256=h))
def patch_file(relative,replacements):
 dst=workspace/relative;src=ROOT/relative;before=out/(Path(relative).stem+'-product-before.rs');exact_copy(src,before);value=dst.read_text(encoding='utf8')
 for a,b in replacements:
  assert value.count(a)==1,(relative,a,value.count(a));value=value.replace(a,b)
 dst.write_text(value,encoding='utf8');inputs[str(dst)]=digest(dst)
 source_changes.append(dict(source=str(src),copy=str(dst),before=str(before),beforeSha256=digest(src),afterSha256=digest(dst),replacements=replacements))
injection=r"""            if let Some(sample_output)=private_node_stored_msaa_samples::claim_output(){
                let source_format=self.config.format;
                let view_format=match source_format{wgpu::TextureFormat::Bgra8UnormSrgb=>wgpu::TextureFormat::Bgra8Unorm,wgpu::TextureFormat::Rgba8UnormSrgb=>wgpu::TextureFormat::Rgba8Unorm,_=>return Err("PRIVATE_NATIVE_SRGB_REQUIRED".into())};
                private_node_stored_msaa_samples::capture_samples(&self.device,&self.queue,&self.multisample_target._texture,view_format,self.config.width,self.config.height,"first-capture",&sample_output)?;
                let evidence=serde_json::json!({"status":"CAPTURED_NATIVE_STORED_MSAA_SAMPLES_ONLY","width":self.config.width,"height":self.config.height,"sampleCount":multisample_target::SAMPLE_COUNT,
                    "sourceFormat":format!("{source_format:?}"),"compatibleReadView":format!("{view_format:?}"),"readbackFormat":"Rgba8Unorm","readbackLayout":"sample-index,row,pixel,rgba",
                    "firstCapturePath":path.to_string_lossy(),"clearLinear":[self.clear_color.r,self.clear_color.g,self.clear_color.b,self.clear_color.a],"adapter":format!("{:?}",self.adapter_info),
                    "mainDrawResolveAndReadbackChanged":false,"captureCountPerProcess":1,"wholePerformanceQualification":"NOT_RUN"});
                fs::write(sample_output.join("first-capture.json"),serde_json::to_vec(&evidence).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
            }
"""
patch_file('crates/player/src/main.rs',[
 ('mod multisample_target;','mod multisample_target;\nmod private_node_stored_msaa_samples;'),
 ('        if let (Some(path), Some((buffer, row_bytes))) = (capture_path, readback) {','        if let (Some(path), Some((buffer, row_bytes))) = (capture_path, readback) {\n'+injection)])
# Backend selection is private/explicit;the installed product default remains unchanged.
dst=workspace/'crates/player/src/main.rs';value=dst.read_text(encoding='utf8')
backend_replacements=[
 ('        Self::create(\n            wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle()),',
  '        let mut descriptor=wgpu::InstanceDescriptor::new_without_display_handle();\n        descriptor.backends=wgpu::Backends::DX12;\n        Self::create(\n            wgpu::Instance::new(descriptor),'),
 ('''        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                compatible_surface: surface.as_ref(),
                ..Default::default()
            })
            .await
            .map_err(|error| format!("adapter request failed: {error}"))?;''',
  '''        let selected_name=std::env::var("R16_PRIVATE_ADAPTER_NAME").map_err(|e|e.to_string())?;
        let adapter=instance.enumerate_adapters(wgpu::Backends::DX12).await.into_iter().find(|a|a.get_info().name==selected_name).ok_or("PRIVATE_DX12_HARDWARE_ADAPTER_NOT_FOUND")?;''')]
for a,b in backend_replacements:assert value.count(a)==1;value=value.replace(a,b)
dst.write_text(value,encoding='utf8');inputs[str(dst)]=digest(dst)
source_changes[-1]['afterSha256']=digest(dst);source_changes[-1]['replacements'].extend(backend_replacements)
for proof in [ROOT/'artifacts/engine-functional/r16-node-stored-msaa/prepared-4rssk8m7/audit-result.json',ROOT/'artifacts/engine-functional/r16-color-deterministic-resolve/prepared-qe5io2mu/audit-result.json']:
 inputs[str(proof)]=digest(proof)
patch_file('crates/player/src/multisample_target.rs',[
 ('    _texture: wgpu::Texture,','    pub(crate) _texture: wgpu::Texture,'),
 ('        let texture = device.create_texture(','''        let compatible=[match config.format{wgpu::TextureFormat::Bgra8UnormSrgb=>wgpu::TextureFormat::Bgra8Unorm,wgpu::TextureFormat::Rgba8UnormSrgb=>wgpu::TextureFormat::Rgba8Unorm,_=>config.format}];
        let texture = device.create_texture('''),
 ('            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,','            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,'),
 ('            view_formats: &[],','            view_formats: &compatible,')])
helper=ROOT/'scripts/engine/private-node-stored-msaa-samples.rs';copied=workspace/'crates/player/src/private_node_stored_msaa_samples.rs';h=exact_copy(helper,copied);copies.append(dict(source=str(helper),copy=str(copied),sha256=h))
test_source=ROOT/'crates/player/src/animation_node_residency_test.rs';test_copy=workspace/test_source.relative_to(ROOT);assert digest(test_copy)==digest(test_source)
actors=[];neutral=[];relocations=[]
for item in old['actors']:
 if item['case']!='node':continue
 folder=out/item['gpu'];folder.mkdir();(folder/'temp').mkdir();(folder/'samples').mkdir();original=Path(item['folder'])
 for entry in old['neutralCopies']:
  prev=Path(entry['copy'])
  if not prev.is_relative_to(original):continue
  dst=folder/prev.relative_to(original);h=exact_copy(entry['source'],dst);assert h==entry['sha256'];neutral.append(dict(source=entry['source'],copy=str(dst),sha256=h))
 cases=read(original/'native/cases.json')
 for i,c in enumerate(cases):c['root']=str(folder/'resources'/str(i))
 native=folder/'native';native.mkdir();write(native/'cases.json',cases);inputs[str(native/'cases.json')]=digest(native/'cases.json')
 relocations.append(dict(source=str(original/'native/cases.json'),copy=str(native/'cases.json'),allowedChange='root-only'))
 env={k:v for k,v in item['environment'].items()if not k.startswith('R16_PRIVATE_')and k!='VK_DRIVER_FILES'}
 env['R16_PRIVATE_ADAPTER_NAME']=item['expectedAdapter'];env['WGPU_BACKEND']='dx12'
 env.update(AIGAME_NODE_RESIDENCY_OUTPUT=str(native),AIGAME_NODE_RESIDENCY_BASELINE=str(folder/'baseline'),TEMP=str(folder/'temp'),TMP=str(folder/'temp'),R16_PRIVATE_STORED_SAMPLE_OUTPUT=str(folder/'samples'))
 actors.append(dict(gpu=item['gpu'],case='node',id=item['id'],folder=str(folder),expectedAdapter=item['expectedAdapter'],environment=env))
exe=out/'current-private-stored-msaa-test.exe';command=old['compilerCommand'][:];command[1]=str(workspace/'crates/player/src/main.rs');command[-1]=str(exe)
policy=dict(identity='r16-current-source-original-node-dx12-stored-msaa-plan/1',inputs=inputs,actors=actors,neutralCopies=neutral,privateCandidateCopies=copies,privateSourceChanges=source_changes,
 testSources={'animation_node_residency_test.rs':dict(source=str(test_source),copy=str(test_copy),sha256=digest(test_source))},neutralFixtureRelocations=relocations,
 candidateMain=command[1],executable=str(exe),compilerCommand=command,compilerProfile=old['compilerProfile'],compileEnvironment=old['compileEnvironment'],removedEnvironment=old['removedEnvironment'],
 baselineCurrentProductTestExecutable=old['baselineCurrentProductTestExecutable'],originalTestIdentitiesExpected=412,originalIgnoredIdentitiesExpected=110,
 fixedInputFormat='Bgra8UnormSrgb',selectedBackend='Dx12',sourceAdmissionChanged=False,sampleCount=4,captureFramesPerProcess=1,sourceIsCurrentProductPlusPrivateReadbackAndBackendSelectionOnly=True,
 copiedProductSourceCount=len(copies)-1+len(source_changes),productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,
 actualDefaultPresentedFrames='NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
 scope='Current product Rust/fixture sources copied privately;adds first-capture sampled-view/readback plus explicit Direct3D12 backend and named hardware selection. '
 'No floatcolor/CPUdecode/transfer candidate code active. Original named node full body and golden/assertions/budgets unchanged. '
 'One native current-source private first-case sample readback each GPU,not actual product defaultbinary acceptance or performance/Studio/SDK qualification.')
write(out/'precompile-contract.json',policy)
with(out/'compiler-stdout.txt').open('xb')as stdout,(out/'compiler-stderr.txt').open('xb')as stderr:
 child=subprocess.Popen(command,cwd=ROOT,env={**os.environ,**policy['compileEnvironment']},stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
 write(out/'compiler-started.json',dict(pid=child.pid,command=command));timeout=False
 try:code=child.wait(timeout=360)
 except subprocess.TimeoutExpired:timeout=True;child.kill();code=child.wait()
write(out/'compiler-outcome.json',dict(pid=child.pid,exitCode=code,timedOut=timeout));assert code==0 and not timeout,str(out/'compiler-stderr.txt')
for n in ['precompile-contract.json','compiler-started.json','compiler-outcome.json','compiler-stdout.txt','compiler-stderr.txt']:inputs[str(out/n)]=digest(out/n)
inputs[str(exe)]=digest(exe);policy['executableSha256']=digest(exe)
for mode in ['all','ignored']:
 # Product inventory byte-bound to the exact current immutable binary;metadata-only candidate lists fresh.
 exact_copy(PRIOR/('product-'+mode+'-list.txt'),out/('product-'+mode+'-list.txt'))
 cmd=[str(exe)]+(['--ignored']if mode=='ignored'else[])+['--list','--test-threads=1'];result=subprocess.run(cmd,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW);assert result.returncode==0
 f=out/('candidate-'+mode+'-list.txt');f.write_bytes(result.stdout);inputs[str(f)]=digest(f)
 names=[v[:-6]for v in result.stdout.decode('utf8').splitlines()if v.endswith(': test')]
 expected=[v[:-6]for v in(out/('product-'+mode+'-list.txt')).read_text(encoding='utf8').splitlines()if v.endswith(': test')]
 assert names==expected and len(names)==(412 if mode=='all'else 110)
write(out/'inventory-scope-proof.json',dict(status='FROZEN_BEFORE_NAMED_NATIVE_EXECUTION',compiledTests=412,compiledIgnored=110,namedNativeActorsBeforeCorrection=0,
 hashes={str(out/(n+'-'+m+'-list.txt')):digest(out/(n+'-'+m+'-list.txt'))for n in ['product','candidate']for m in ['all','ignored']}))
policy['inputs']=inputs;write(out/'contract.json',policy)
print(json.dumps(dict(root=str(out),contract=str(out/'contract.json'),cases=2,sourceCopies=policy['copiedProductSourceCount'],neutralCopies=len(neutral))))
