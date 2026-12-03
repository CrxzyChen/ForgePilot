"""Freeze unchanged-instance reuse before production edits."""
import hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-PRIMITIVE-STABLE-REUSE.json';assert not contract.exists()
source=root/'studio/electron/renderer/studio-primitive-instance-pool.ts'
out=pathlib.Path(tempfile.mkdtemp(prefix='primitive-stable-before-',dir=base));snapshot=out/source.name;snapshot.write_bytes(source.read_bytes())
spec=dict(identity='n08-primitive-stable-reuse/1',status='FROZEN_BEFORE_IMPLEMENTATION',sources=[dict(path=str(source),snapshot=str(snapshot),sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest())],
 evidence='artifacts/engine-product/N08/input-capture-page-prepared-7FiAAP/capture-axM3cI/renderer-cpu-analysis.json',
 baseline='artifacts/engine-product/N08/instanced-output-usage-progress-hwv198vf/result.json',
 change='After all existing input and CPU/GPU capacity admission, reuse the existing private row and buffer only for identical ordered IDs and every Float32 lane Object.is-equal. No GL state query/bind or detached snapshot allocation on this exact unchanged path. Changed records retain original upload/copy/error cleanup.',
 ownership='Context-owned pool. Existing copied IDs and Float32 data retained; no caller array retained. begin/finish active tracking unchanged; clear/dispose/absent group releases unchanged. No new cache, capacity, resource handle, SDK or protocol.',
 invariants=['No validation/error check removed. Changed inputs still execute original path. Signed zero distinguishes edits.','64 buffers and combined16MiB plus suppliedGPUallowance retained; unchangedhit still checks tightened allowance.','Complete pixels, main/shadow,device/idle and bufferlifecycle must match frozen reference.','Normalcomposition,full3MiB numericreadback,DYNAMIC_READ,2prechecks and100msinput budget unchanged.'],
 validation=['Original14GPU branches and2allocation failures, add unchanged binding/copy work observation, signedzero and caller mutation.', 'Alternating before/current actualcontext microbenchmark, not qualification.','Actual fullwindow before/current PNG/input/Scene/idle/device and zeroownedresources.','Types/lint;ordinary120inputs and adjacent exactrestoredcontrol; retain failures.'])
contract.write_bytes((json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode());print(contract)
