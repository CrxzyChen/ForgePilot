"""Audit actual native scene stored samples; preserve original harness failures and exact references."""
import hashlib,json,math,re,sys
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]).resolve();assert out.is_relative_to(ROOT/'artifacts/engine-functional/r16-node-dx12-stored-msaa')
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'));policy=read(out/'contract.json');receipt=read(out/'result.json');hashes={}
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def bind(p,h=None):
 p=str(Path(p).resolve());h=digest(p)if h is None else h;assert digest(p)==h,p
 assert p not in hashes or hashes[p]==h;hashes[p]=h
for key in ['hashes','artifactHashes']:
 for p,h in receipt[key].items():bind(p,h)
bind(out/'result.json')
assert receipt['status']=='COMPLETE_PRIVATE_ORIGINAL_BODY_OUTCOMES_RECORDED'and not receipt['changedInputs']
assert receipt['candidateOriginalBodyExecutions']==2 and receipt['currentProductOriginalExecutions']==0
assert receipt['productSourceChanged']is False and receipt['productCorrectionAdopted']is False and receipt['originalOraclesTolerancesAndBudgetsChanged']is False
assert policy['sourceIsCurrentProductPlusPrivateReadbackAndBackendSelectionOnly']and policy['fixedInputFormat']=='Bgra8UnormSrgb'and policy['captureFramesPerProcess']==1
compiler=read(out/'compiler-outcome.json');assert compiler['exitCode']==0 and not compiler['timedOut']
for item in policy['privateCandidateCopies']+policy['neutralCopies']:
 assert digest(item['source'])==digest(item['copy'])==item['sha256']
for item in policy['privateSourceChanges']:
 assert digest(item['source'])==digest(item['before'])==item['beforeSha256']and digest(item['copy'])==item['afterSha256']
 value=Path(item['source']).read_text(encoding='utf8')
 for a,b in item['replacements']:assert value.count(a)==1;value=value.replace(a,b)
 assert value==Path(item['copy']).read_text(encoding='utf8')
for item in policy['testSources'].values():assert digest(item['source'])==digest(item['copy'])==item['sha256']
proof=read(out/'test-list-identity-proof.json');assert proof['originalTestIdentities']==412 and proof['originalIgnoredIdentities']==110
for mode in ['all','ignored']:assert proof['lists']['product-'+mode]==proof['lists']['candidate-'+mode]
neutral_path=ROOT/'artifacts/engine-functional/r16-gpu-msaa-resolve-format/capture-zy7yl544/audit-result.json';neutral=read(neutral_path);bind(neutral_path)
assert neutral['neutralFixedFunctionResolveStageDifferenceIsolated']
neutral_rows={g:{r['coverage']:r for r in neutral['continuousClearCoverageRows']if r['gpu']==g and r['format']=='bgra8unorm-srgb'}for g in ['nvidia','iris']}
original_base=ROOT/'artifacts/engine-functional/r16-original-player-residency-integrity-tests'
controls={'nvidia':original_base/'prepared-k5w1cv1i/case-3/native/case-0.png','iris':original_base/'node-adapter-isolation-fr_7e67p/case-0/native/case-0.png'}
def pixels(p):
 bind(p);im=Image.open(p).convert('RGBA');assert im.size==(1280,720);return im.tobytes()
samples={};images={};outcomes=[];contexts=0;pixel_count=1280*720
for actor,item in zip(receipt['actors'],policy['actors']):
 folder=Path(item['folder']);name=actor['gpu'];assert actor==read(folder/'outcome.json')
 assert actor['command']==[policy['executable'],'--exact',item['id'],'--ignored','--nocapture','--test-threads=1']
 assert read(folder/'started.json')==dict(id=item['id'],pid=actor['pid'],command=actor['command'])
 assert actor['selectedEnvironment']==item['environment']and not any(k in actor['selectedEnvironment']for k in ['R16_PRIVATE_FLOAT32','R16_PRIVATE_TRANSFER','R16_PRIVATE_TEXTURE_DECODE','R16_PRIVATE_COST'])
 assert not actor['timedOut']and actor['hardwareAdapterAccepted']and actor['currentProductOriginalExecution']is False
 stdout=(folder/'stdout.txt').read_text(encoding='utf8');stderr=(folder/'stderr.txt').read_text(encoding='utf8')
 assert stdout.count('running 1 test')==stdout.count('test '+item['id']+' ... ')==1
 actual=[x for x in stderr.splitlines()if x.startswith('animation-profile-adapter ')];assert actual==actor['actualAdapterRaw'] and all('backend: Dx12'in s for s in actual);contexts+=len(actual)
 passed=actor['nativeHarnessStatus']=='PASS';assert passed==(actor['exitCode']==0)
 assert re.search(r'test result: '+(r'ok\. 1 passed; 0 failed;'if passed else r'FAILED\. 0 passed; 1 failed;')+r' 0 ignored; 0 measured; 411 filtered out;',stdout)
 if passed:
  assert len(actual)==3 and len(read(folder/'native/node.json'))==3
  for i in range(3):assert pixels(folder/'native'/f'case-{i}.png')==pixels(folder/'baseline'/f'case-{i}.png')
 else:assert actor['exitCode']==101 and len(actual)==1 and 'animation_node_residency_test.rs:68:13:'in stderr and not(folder/'native/node.json').exists()
 meta=read(folder/'samples/first-capture.json');assert meta['status']=='CAPTURED_NATIVE_STORED_MSAA_SAMPLES_ONLY'
 assert meta['width']==1280 and meta['height']==720 and meta['sampleCount']==4 and meta['sourceFormat']=='Bgra8UnormSrgb'and meta['compatibleReadView']=='Bgra8Unorm'and meta['readbackFormat']=='Rgba8Unorm'
 assert meta['captureCountPerProcess']==1 and meta['mainDrawResolveAndReadbackChanged']is False and meta['clearLinear']==[.018,.027,.045,1]
 assert meta['firstCapturePath']==str(folder/'native/case-0.png')and item['expectedAdapter']in meta['adapter']
 sample_path=folder/'samples/first-capture-stored-samples-rgba8.raw';bind(sample_path);data=sample_path.read_bytes();assert len(data)==pixel_count*4*4
 assert len(list((folder/'samples').glob('*.raw')))==1 and len(list((folder/'samples').glob('*.json')))==1
 samples[name]=data;image=pixels(folder/'native/case-0.png');images[name]=image;control=pixels(controls[name]);control_diff=sum(image[i:i+4]!=control[i:i+4]for i in range(0,len(image),4))
 histogram={i:0 for i in range(5)};prediction=bytearray();palette={bytes([0,0,0,255]),bytes([36,46,60,255])};unknown=0
 for i in range(pixel_count):
  rgba=[data[(sample*pixel_count+i)*4:(sample*pixel_count+i+1)*4]for sample in range(4)]
  if any(v not in palette for v in rgba):unknown+=1;prediction.extend([0,0,0,0]);continue
  count=sum(v==bytes([36,46,60,255])for v in rgba);histogram[count]+=1;prediction.extend(neutral_rows[name][count]['resolvedRgba'])
 prediction_diff=sum(image[i:i+4]!=prediction[i:i+4]for i in range(0,len(image),4))
 golden=pixels(folder/'baseline/case-0.png');golden_diff=sum(image[i:i+4]!=golden[i:i+4]for i in range(0,len(image),4))
 outcomes.append(dict(gpu=name,id=actor['id'],nativeStatus=actor['nativeHarnessStatus'],gpuContexts=len(actual),storedSamplesBytes=len(data),captureCount=1,
  previousOriginalFirstCaseControlDifferentPixels=control_diff,nativeGoldenDifferentPixels=golden_diff,unknownStoredColorPixels=unknown,backgroundSampleCoverageHistogram=histogram,
  neutralVulkanResolveTablePredictionDifferentPixels=prediction_diff,completeOriginalBodyPassed=passed,warmValidationAndRelease='FULL_ORIGINAL_BODY_PASSED'if passed else'NOT_REACHED_AFTER_GOLDEN_ASSERTION'))
backend_comparisons=[]
for gpu in ['nvidia','iris']:
 old_folder=ROOT/'artifacts/engine-functional/r16-node-stored-msaa/prepared-4rssk8m7'/gpu
 src=old_folder/'samples/first-capture-stored-samples-rgba8.raw';bind(src);old_samples=src.read_bytes()
 old_image=pixels(old_folder/'native/case-0.png')
 backend_comparisons.append(dict(gpu=gpu,storedSamplesComparedWithVulkanDifferentBytes=sum(a!=b for a,b in zip(samples[gpu],old_samples)),
  resolvedImageComparedWithVulkanDifferentPixels=sum(images[gpu][i:i+4]!=old_image[i:i+4]for i in range(0,len(old_image),4))))
sample_delta=sum(a!=b for a,b in zip(samples['nvidia'],samples['iris']));image_delta=sum(images['nvidia'][i:i+4]!=images['iris'][i:i+4]for i in range(0,len(images['nvidia']),4))
isolated=sample_delta==0 and image_delta>0 and all(r['previousOriginalFirstCaseControlDifferentPixels']==r['unknownStoredColorPixels']==r['neutralVulkanResolveTablePredictionDifferentPixels']==0 for r in outcomes)
result=dict(identity='r16-actual-native-node-dx12-stored-msaa-audit/1',status='PASS_ACTUAL_NATIVE_STORED_SAMPLE_OUTCOME_AUDIT_ONLY',
 cases=[dict(id=k,status='PASS')for k in ['current-product-source-plus-private-readback-only','same-412compiled-and110compiled-ignored-test-identities','two-terminal-unchanged-original-node-bodies','complete-first-capture-native-samples-and-reference-bytes','independent-actual-stored-samples-and-neutral-resolve-prediction']],
 hashes=hashes,changedInputs=[],failures=[],skips=[],actors=receipt['actors'],outcomes=outcomes,diagnosticGpuContexts=contexts,
 actualFirstNativeSceneStoredSampleReadbacks=2,storedRgbaSamples=7372800,storedSampleBytes=29491200,crossAdapterStoredSampleDifferentBytes=sample_delta,
 crossAdapterResolvedDifferentPixels=image_delta,actualFirstNodeResolveStageDifferenceIsolated=isolated,backendComparisonsWithActualVulkan=backend_comparisons,selectedBackend='Dx12',currentProductOriginalExecutions=0,candidateOriginalBodyExecutions=2,
 candidateCompleteNativePassCount=sum(r['completeOriginalBodyPassed']for r in outcomes),originalTestIdentities=412,originalIgnoredIdentities=110,
 productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,publicProjectSdkAdmission=False,
 baselineOriginalDeviceProvenance='UNKNOWN',driverDefectClaim=False,actualPresentedFrames='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
 scope='Actual first native scene MSAA samples captured in a current-product source copy with sampledview/readback instrumentation only. '
 'Original pixels compared with prior originalcontrolbytes;original named bodies/golden/assertions/budgets unchanged. '
 'Compare actual stored sample bytes/resolved images with Vulkan. Dx12 is explicitly selected privately;existing product default remains unchanged. '
 'No product defaultbinary/nativeledger promotion,candidate correction,wholehost/SDK/GPUperformance/RSSqualification or driverdefect claim.')
with(out/'audit-result.json').open('x',encoding='utf8')as s:json.dump(result,s,indent=2)
print(json.dumps(dict(status=result['status'],outcomes=outcomes,crossStoredDifferentBytes=sample_delta,crossResolvedDifferentPixels=image_delta,actualFirstNodeResolveStageDifferenceIsolated=isolated,backendComparisons=backend_comparisons)))
