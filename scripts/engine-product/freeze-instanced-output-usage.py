"""Freeze the one-line post-instancing readback usage experiment before editing."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-INSTANCED-OUTPUT-USAGE.json'
assert not contract.exists()
source=root/'studio/electron/renderer/webgl-animation-skinner.ts'
out=pathlib.Path(tempfile.mkdtemp(prefix='instanced-output-usage-before-',dir=base))
snapshot=out/source.name;snapshot.write_bytes(source.read_bytes())
spec=dict(identity='n08-instanced-output-usage/1',status='FROZEN_BEFORE_CHANGE',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
 sources=[dict(path=str(source),snapshot=str(snapshot),sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest())],
 baseline='artifacts/engine-product/N08/gpu-service-progress-wahpi9bb/result.json',
 previousHintContract='docs/development/contracts/N08-CONTIGUOUS-OUTPUT-READ-HINT.json',
 ownerFeedback=dict(message='没有闪烁',scope='Owner reports no observed whole-Studio flicker in this test; not universal hardware qualification.'),
 change='Only newly allocated private contiguous output arena bufferData usage DYNAMIC_READ to DYNAMIC_DRAW. Recycled arenas retain their allocation usage. No legacy buffer or staging allocation change.',
 hypothesis='Matched upstream Chromium source registers READ usages for shadow copies and WebGL fence queries await their updates. DRAW may avoid eager shadow readback but may increase later blocking getBufferSubData. Source is not binary attestation or causal proof. Instancing materially changed workload since previous COPY versus READ trial.',
 invariants=['Full 3MiB output readback and all numeric fields validated before publication.','All GL errors, GPU fences, timeouts, two prechecks, quality and ordinary compositor retained.','No source protocol, scheduler, ownership, resource capacity or lifecycle change.','Original 1198 objects,32 actors,128 parts,720p,600 warmup,120 input and100ms budget unchanged.'],
 validation=['Before/current actual GPU whole PNG and continuous ticks, pointer/Scene,5200ms idle,device loss/recovery and zero owned resources.','Targeted types/lint and fresh ordinary input capture with original pixel/ledger/audio/13 process retirement assertions.','Adjacent exact-restored READ control; retain failure and trailing query boundaries. Reject without end-to-end benefit.'],
 decision='NOT_MEASURED')
contract.write_bytes((json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode());print(contract)
