"""Compare original node pixels with an independently captured neutral resolve table."""
from pathlib import Path
from collections import Counter
import hashlib,json
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'artifacts/engine-functional/r16-color-msaa-quantization/prepared-g060xaap'
NEUTRAL=ROOT/'artifacts/engine-functional/r16-gpu-msaa-resolve-format/capture-zy7yl544'
ORIGINAL=ROOT/'artifacts/engine-functional/r16-original-player-residency-integrity-tests'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'));hashes={}
def bind(p):
 p=Path(p)
 with p.open('rb')as s:hashes[str(p)]=hashlib.file_digest(s,'sha256').hexdigest()
def pixels(p):
 bind(p);im=Image.open(p).convert('RGBA');assert im.size==(1280,720);data=im.tobytes()
 return [data[i:i+4]for i in range(0,len(data),4)]
audit=read(NEUTRAL/'audit-result.json');assert audit['neutralFixedFunctionResolveStageDifferenceIsolated']
bind(NEUTRAL/'audit-result.json');bind(ROOT/'crates/player/src/main.rs');bind(Path(__file__))
rows=[r for r in audit['continuousClearCoverageRows']if r['format']=='bgra8unorm-srgb']
by_gpu={g:{r['coverage']:r for r in rows if r['gpu']==g}for g in ['nvidia','iris']}
assert all(by_gpu['nvidia'][k]['storedEncodedSamples']==by_gpu['iris'][k]['storedEncodedSamples']for k in range(5))
actual_nv=pixels(ORIGINAL/'prepared-k5w1cv1i/case-3/native/case-0.png')
actual_iris=pixels(ORIGINAL/'node-adapter-isolation-fr_7e67p/case-0/native/case-0.png')
golden=pixels(ORIGINAL/'prepared-k5w1cv1i/baseline/case-0.png');assert actual_iris==golden
for p in [ORIGINAL/'prepared-k5w1cv1i/audit-result.json',ORIGINAL/'node-adapter-isolation-fr_7e67p/audit-result.json',ROOT/'artifacts/engine-functional/r16-original-player-motion-math-tests/retest-k2y0l4ew/test-binding.json']:
 bind(p)
lookup={bytes(by_gpu['iris'][k]['resolvedRgba']):bytes(by_gpu['nvidia'][k]['resolvedRgba'])for k in range(5)}
assert len(lookup)==5 and set(actual_iris)==set(lookup)
predicted=[lookup[v]for v in actual_iris];assert predicted==actual_nv
hist=Counter((a,b)for a,b in zip(actual_nv,actual_iris)if a!=b)
assert sum(hist.values())==294 and max(abs(x-y)for a,b in hist for x,y in zip(a,b))==1
quant_nv=pixels(OUT/'nvidia-node/native/case-0.png');quant_iris=pixels(OUT/'iris-node/native/case-0.png');assert quant_nv==quant_iris
quant_diff=sum(a!=b for a,b in zip(quant_nv,golden));assert quant_diff==176
value=dict(identity='r16-original-node-neutral-resolve-correspondence/1',status='ALL_FIRST_CASE_PIXEL_DELTAS_REPRODUCED_BY_INDEPENDENT_NEUTRAL_RESOLVE_TABLE',
 hashes=hashes,pixels=921600,reconstructedOriginalNvidiaDifferentPixels=0,originalNvidiaVersusIrisDifferentPixels=294,maximumByteDelta=1,
 differingColorPairs=[dict(nvidia=list(a),iris=list(b),pixels=n)for(a,b),n in hist.items()],
 neutralStoredSamplesIdenticalBothGpus=True,actualIrisOriginalCaseEqualsOriginalGolden=True,originalNativeEpoch='b32fb874 immutable binary;prior-source native outcomes retained',
 nativeGpuActorsAdded=0,originalNamedBodiesRerun=False,actualOriginalNodeMsaaSamplesReadBack=False,
 quantizeBeforeResolveCandidateDifferentPixels=quant_diff,candidateNodeCrossAdapterDifferentPixels=0,
 preservedAdHocHistogramFailure=dict(status='OWNED_INEFFICIENT_ANALYTICAL_HELPER_TERMINATED',pid=15280,parentPid=56340,gpuContexts=0,nativeBodyActors=0),
 conclusion='Equal neutral stored sRGB samples resolve differently on both GPUs. Five neutral colors reproduce every294 original first-case image delta. '
 'Strong first-case correspondence to fixed-function resolve precision;actualoriginalscene storedsamples not directlycaptured,other nodecases/defaultcurrent sourcewholequalification not proven.',
 scope='Independent neutral fullsample input and stored-sample/output captures plus complete original first-case pixel reconstruction;no golden rebasing,tolerance change,driver defect claim or product adoption.',
 productSourceChanged=False,productCorrectionAdopted=False,originalOraclesTolerancesAndBudgetsChanged=False,
 StudioMemoryLeakRootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with(OUT/'node-resolve-correspondence.json').open('x',encoding='utf8')as s:json.dump(value,s,indent=2)
print(json.dumps(dict(status=value['status'],reconstructedOriginalNvidiaDifferentPixels=0,originalNvidiaVersusIrisDifferentPixels=294,quantCandidateGoldenDifferentPixels=quant_diff)))
