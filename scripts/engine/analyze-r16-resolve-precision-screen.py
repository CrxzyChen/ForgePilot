"""Screen predefined generic sample-decode precision hypotheses against the full neutral fixture."""
from pathlib import Path
import hashlib,json,math,tempfile
ROOT=Path(__file__).resolve().parents[2]
NEUTRAL=ROOT/'artifacts/engine-functional/r16-gpu-msaa-resolve-format/capture-zy7yl544'
BASE=ROOT/'artifacts/engine-functional/r16-resolve-precision-screen';BASE.mkdir(exist_ok=True)
def digest(p):
 with Path(p).open('rb')as s:return hashlib.file_digest(s,'sha256').hexdigest()
def write(p,v):
 with Path(p).open('x',encoding='utf8')as s:json.dump(v,s,indent=2)
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
audit=read(NEUTRAL/'audit-result.json');assert audit['neutralFixedFunctionResolveStageDifferenceIsolated']
inputs={str(p):digest(p)for p in [NEUTRAL/'audit-result.json',NEUTRAL/'colors.json',Path(__file__)]}
for gpu in ['nvidia','iris']:
 for n in ['bgra8unorm-srgb.raw','bgra8unorm-srgb-stored-samples-f32.raw']:
  p=NEUTRAL/gpu/n;inputs[str(p)]=digest(p)
variants=[dict(id='standard-double-no-intermediate-quantization',levels=None,rounding=None)]
for levels in [255,256,511,512,1023,1024,2047,2048,4095,4096,65535,65536]:
 for rounding in ['floor','nearest','ceil']:variants.append(dict(id=f'decode-linear-{levels}-{rounding}',levels=levels,rounding=rounding))
assert len(variants)==37
out=Path(tempfile.mkdtemp(prefix='analysis-',dir=BASE));write(out/'contract.json',dict(identity='r16-neutral-resolve-precision-hypothesis-plan/1',inputs=inputs,variants=variants,
 independentVariable='Quantize decoded stored sRGB sample linear values before average;fixed predefined37variants,standard double curve and unchanged final8bitrounding',
 target='Both actual neutral output tables,all1285cells',nativeActors=0,productSourceChanged=False,originalGoldenOrToleranceChanged=False,qualification='NOT_RUN',formalAdmission=False))
import struct
raw=(NEUTRAL/'iris/bgra8unorm-srgb-stored-samples-f32.raw').read_bytes();values=struct.unpack('<'+'f'*(1285*4*4),raw);encoded=[math.floor(v*255+.5)for v in values]
expected={g:(NEUTRAL/g/'bgra8unorm-srgb.raw').read_bytes()for g in ['nvidia','iris']}
expected={g:bytes(v for i in range(0,len(b),4)for v in [b[i+2],b[i+1],b[i],b[i+3]])for g,b in expected.items()}
enc=lambda x:12.92*x if x<=.0031308 else 1.055*x**(1/2.4)-.055
dec=lambda x:x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
results=[]
for v in variants:
 table=[dec(i/255)for i in range(256)];levels=v['levels']
 if levels is not None:
  quant={'floor':math.floor,'nearest':lambda x:math.floor(x+.5),'ceil':math.ceil}[v['rounding']];table=[quant(x*levels)/levels for x in table]
 predicted=bytearray()
 for i in range(1285):
  for channel in range(3):
   linear=sum(table[encoded[(s*1285+i)*4+channel]]for s in range(4))/4
   predicted.append(math.floor(min(1,max(0,enc(linear)))*255+.5))
  predicted.append(255)
 rows={}
 for gpu,target in expected.items():
  delta=[abs(a-b)for a,b in zip(predicted,target)];rows[gpu]=dict(differingCells=sum(predicted[i:i+4]!=target[i:i+4]for i in range(0,len(target),4)),differingChannels=sum(x>0 for x in delta),maximumByteDelta=max(delta),mean=sum(delta)/len(delta))
 results.append(dict(**v,comparisons=rows))
changed=[p for p,h in inputs.items()if digest(p)!=h];assert not changed
value=dict(identity='r16-neutral-resolve-precision-hypothesis-screen/1',status='ALL37_PREDECLARED_ANALYTICAL_HYPOTHESES_RECORDED',hashes=inputs,changedInputs=[],variants=results,
 rankedByIris=sorted([dict(id=r['id'],**r['comparisons']['iris'])for r in results],key=lambda x:(x['differingCells'],x['differingChannels'],x['id'])),
 actualDriverDecodePrecisionProven=False,actualGpuHypothesisImplementations='NOT_RUN',nativeActors=0,originalOraclesTolerancesAndBudgetsChanged=False,
 productSourceChanged=False,productCorrectionAdopted=False,qualification='NOT_RUN',formalAdmission=False,
 scope='Full neutral1285cells and predefined37generic math hypotheses. Post-hocranking only;not proof of physicaldriveralgorithm,productcompatibility or qualification.')
write(out/'result.json',value);print(json.dumps(dict(root=str(out),status=value['status'],bestIrisHypotheses=value['rankedByIris'][:6])))
