"""Freeze the measured shadow-only split before changing production ordering."""
import hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-RAF-SHADOW-PREPARATION.json'
assert not contract.exists()
out=pathlib.Path(tempfile.mkdtemp(prefix='raf-shadow-before-',dir=base));rows=[]
for name in ['webgl3d-renderer.ts','model-shadow-pass.ts','EngineViewport.tsx','viewport-presentation-scheduler.ts']:
 source=root/'studio/electron/renderer'/name;snapshot=out/name;snapshot.write_bytes(source.read_bytes())
 rows.append(dict(path=str(source),snapshot=str(snapshot),sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest()))
analysis=base/'input-capture-page-prepared-AYdkm4/capture-x7xggZ/raf-preparation-analysis.json'
assert analysis.exists()
spec=dict(identity='n08-raf-shadow-preparation/1',status='FROZEN_BEFORE_IMPLEMENTATION',sources=rows,
 observation=dict(path=str(analysis),sha256=hashlib.sha256(analysis.read_bytes()).hexdigest()),
 change='For asynchronous controller transactions, build the existing shadow caster list before draw-ready. Retain synchronous ordering. Do not move main visibility/order or shadow pass creation/submission. No new persistent cache; list belongs to original transaction and is dropped by generator return.',
 sideEffects='Preparation can upload missing mesh/model/texture resources and update private visibility/numeric caches. It is not pure CPU. Default framebuffer clear, shadow/main draw, composite and publication remain after draw-ready. Same resource allocation order and allowances.',
 invariants=['Original snapshot/scope/resource/owner cancellation, retained complete picture, normal composition.','Numeric validation, GL checks, GPU fences, READ output usage, timeouts, two preparation checks, resolution/load/quality unchanged.','100ms input and16.7ms frame budgets unchanged; measured phase residual is not all movable CPU.'],
 checks=['typecheck and targeted lint','exact pre-change versus candidate complete PNGs, pending picture, input, resize/device recovery and resource retirement','actual draw-ready cancellation and original candidate ownership at barrier','ordinary120input candidate and exact restored control; keep candidate only with justified evidence'],
 qualification='NOT_RUN')
contract.write_bytes((json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode());print(contract)
