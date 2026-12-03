"""Audit varied-sample output stages and retain every numerical mismatch."""
import hashlib,json,math,struct,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]).resolve();assert out.is_relative_to(ROOT/'artifacts/engine-functional/r16-gpu-msaa-resolve-format')
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
policy=read(out/'capture-contract.json');receipt=read(out/'result.json');hashes={}
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
for key in ['hashes','artifactHashes']:
 for p,h in receipt[key].items():
  assert digest(p)==h,p;assert p not in hashes or hashes[p]==h;hashes[p]=h
hashes[str(out/'result.json')]=digest(out/'result.json')
assert receipt['status']=='PASS_TWO_NEUTRAL_GPU_MSAA_OUTPUT_CAPTURES_ONLY' and not receipt['changedInputs']
assert receipt['originalTestExecutions']==0 and receipt['productRebuilt']is False and receipt['originalOraclesTolerancesAndBudgetsChanged']is False
assert len(receipt['actors'])==len(policy['actors'])==2 and policy['colors']==1285
compiler=read(out/'compiler-outcome.json');assert compiler['exitCode']==0 and not compiler['timedOut']
assert digest(policy['executable'])==policy['executableSha256']
fixture=read(out/'colors.json');colors=fixture['colors'];assert len(colors)==1285 and len({r['id']for r in colors})==1285
formats=['rgba32float','rgba8unorm','rgba8unorm-srgb','bgra8unorm-srgb'];arrays={};sample_arrays={};clear=[];exact=[];float_resolve=[]
expected=b''.join(struct.pack('<I',v)for sample in range(4)for row in colors for v in row['sampleF32Bits'][sample])
def compare(a,b,stride):
 assert len(a)==len(b)
 d=[abs(x-y)for x,y in zip(a,b)]
 return dict(differingSamples=sum(a[i:i+stride]!=b[i:i+stride]for i in range(0,len(a),stride)),differingBytes=sum(v>0 for v in d),maximumByteDelta=max(d))
for actor,planned in zip(receipt['actors'],policy['actors']):
 folder=Path(planned['folder']);report=actor['actualReport'];name=actor['name'];arrays[name]={};sample_arrays[name]={}
 assert actor==read(folder/'outcome.json') and actor['status']=='PASS' and actor['exitCode']==0 and not actor['timedOut']
 assert read(folder/'started.json')==dict(pid=actor['pid'],command=planned['command'])
 assert actor['command']==planned['command'] and actor['selectedEnvironment']==planned['environment']
 assert report==read(folder/'stdout.txt') and planned['expectedAdapter']in report['adapter'] and 'backend: Vulkan'in report['adapter']
 assert report['colors']==1285 and [r['name']for r in report['formats']]==formats
 assert '@builtin(sample_index)'in report['shader']
 for row in report['formats']:
  fmt=row['name'];stride=16 if fmt=='rgba32float'else 4;raw=(folder/(fmt+'.raw')).read_bytes()
  assert len(raw)==row['rawBytes']==1285*stride and row['width']==1285 and row['height']==1 and row['sampleCount']==4 and row['blend']is False
  assert row['rowPitch']==math.ceil(1285*stride/256)*256
  if fmt=='bgra8unorm-srgb':raw=bytes(v for i in range(0,len(raw),4)for v in [raw[i+2],raw[i+1],raw[i],raw[i+3]])
  arrays[name][fmt]=raw
  stored=(folder/(fmt+'-stored-samples-f32.raw')).read_bytes();assert len(stored)==1285*4*16
  floats=struct.unpack('<'+'f'*(1285*4*4),stored);assert all(math.isfinite(v) and 0<=v<=1 for v in floats)
  if fmt=='rgba32float':
   assert stored==expected;sample_arrays[name][fmt]=stored
   actual=struct.unpack('<'+'f'*(1285*4),raw);errors=[]
   for i,c in enumerate(colors):
    for ch in range(4):
     input_values=[struct.unpack('<f',struct.pack('<I',c['sampleF32Bits'][k][ch]))[0]for k in range(4)]
     errors.append(abs(actual[i*4+ch]-sum(input_values)/4))
   float_resolve.append(dict(gpu=name,maximumFloatErrorAgainstIndependentDoubleAverage=max(errors),inputSamplesBitExact=True))
  else:
   encoded=bytes(math.floor(v*255+.5)for v in floats);sample_arrays[name][fmt]=encoded
   if 'srgb'in fmt:
    desired=bytes(v for sample in range(4)for c in colors[:1280]for v in(c['encodedBackground']if sample<c['coverage']else[0,0,0,255]))
    first1280=bytes(encoded[(sample*1285)*4:(sample*1285+1280)*4]for sample in []) if False else b''.join(encoded[(sample*1285)*4:(sample*1285+1280)*4]for sample in range(4))
    exact.append(dict(gpu=name,format=fmt,**compare(first1280,desired,4),storedEncodedIntegerInputsExact=first1280==desired))
    for i in range(1280,1285):
     clear.append(dict(gpu=name,format=fmt,coverage=colors[i]['coverage'],resolvedRgba=list(raw[i*4:i*4+4]),storedEncodedSamples=[list(encoded[(sample*1285+i)*4:(sample*1285+i)*4+4])for sample in range(4)]))
cross={f:compare(arrays['nvidia'][f],arrays['iris'][f],16 if f=='rgba32float'else 4)for f in formats}
stored_cross={f:compare(sample_arrays['nvidia'][f],sample_arrays['iris'][f],16 if f=='rgba32float'else 4)for f in formats}
assert stored_cross['rgba32float']['differingBytes']==0
stage_isolated=all(x['storedEncodedIntegerInputsExact']for x in exact) and all(stored_cross[f]['differingBytes']==0 for f in ['rgba8unorm-srgb','bgra8unorm-srgb'])
value=dict(identity='r16-neutral-varied-msaa-resolve-format-audit/1',status='PASS_EXACT_NEUTRAL_VARIED_SAMPLE_CAPTURE_AUDIT_ONLY',
 cases=[dict(id=k,status='PASS')for k in ['frozen-neutral-per-sample-input-and-dependencies','two-terminal-owned-hardware-actors','four-resolved-formats-and-all-sixteen-stored-sample-rows','stored-float-samples-bit-exact','independent-resolved-and-stored-stage-comparison']],
 hashes=hashes,changedInputs=[],failures=[],skips=[],actors=receipt['actors'],neutralCells=1285,formatsPerActor=4,storedSamplesPerFormat=5140,floatFieldsPerActor=82240,
 crossAdapterResolved=cross,crossAdapterStoredSamples=stored_cross,encodedIntegerSampleProofs=exact,floatResolveAverageComparisons=float_resolve,continuousClearCoverageRows=clear,
 storedSrgbSamplesIdenticalAcrossAdapters=stage_isolated,neutralFixedFunctionResolveStageDifferenceIsolated=stage_isolated and cross['bgra8unorm-srgb']['differingBytes']>0,
 originalNativeTestExecutions=0,productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,
 originalNodeRootCause='NOT_YET_PROVEN_BY_THIS_NEUTRAL_PROBE',baselineHistoricalHardware='UNKNOWN',driverDefectClaim=False,actualPresentedFrames='NOT_RUN',
 StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
 scope='Neutral varied-sample source colors without texture/model/lighting/blending. Capture native resolved bytes and each stored sample through compatible non-sRGB view. '
 'Equal stored samples and differing resolved outputs isolate only this neutral resolve stage;not original node full-scene cause,baselineGPU provenance,driver defect,product adoption or wholequalification.')
with(out/'audit-result.json').open('x',encoding='utf8')as s:json.dump(value,s,indent=2)
print(json.dumps(dict(status=value['status'],neutralCells=1285,crossAdapterResolved=cross,crossAdapterStoredSamples=stored_cross,neutralResolveStageIsolated=value['neutralFixedFunctionResolveStageDifferenceIsolated'],continuousClearCoverageRows=clear)))
