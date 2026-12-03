"""Freeze source and current-phase observation before choosing a RAF split."""
import hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';contract=root/'docs/development/contracts/N08-RAF-PREPARATION.json';assert not contract.exists()
out=pathlib.Path(tempfile.mkdtemp(prefix='raf-preparation-before-',dir=base));rows=[]
for name in ['webgl3d-renderer.ts','model-shadow-pass.ts','viewport-presentation-scheduler.ts','webgl-cpu-phase-observer.ts']:
 source=root/'studio/electron/renderer'/name;snapshot=out/name;snapshot.write_bytes(source.read_bytes());rows.append(dict(path=str(source),snapshot=str(snapshot),sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest()))
spec=dict(identity='n08-raf-preparation/1',status='FROZEN_BEFORE_MEASUREMENT',sources=rows,baseline='artifacts/engine-product/N08/private-child-progress-q6runtm8/result.json',
 observation='Reuse existing opt-in CPU phase observer and ordinary120input collector. Ring retains terminal128 completed frames. Existing resources_camera/shadow_prepare_submit/visibility_prepare/lights/main_draw/overlay_composite boundaries; shadow_driver_submission is nested. Compute residual perframe before aggregating, never subtract quantiles or add nested subcosts. These are activeCPU/drivercall wall intervals, not GPUelapsed,first20input causality orfullframequalification.',
 hypothesis='Current draw-ready yield precedes shadow caster construction and main visibility/order preparation. Determine their active cost before deciding whether side-effect-free preparation can complete before RAF. Do not move visible/default framebuffer writes, compositor publication or authoritative state across that boundary.',
 invariants=['Original snapshot/resource/owner identity and cancellation must hold across any yield.','Preserve normalcomposition,retainedcompletepicture,READusage,fullnumeric/GLchecks,GPUfences,timeouts and2prechecks.','No change to100msinput/16.7msframe budgets,profile,quality or nativeorderedTick.','Do not retry rejected candidate replacement,previous-main-fence overlap or primitive-pool cache trials.'],
 qualification='NOT_RUN; current phase diagnosis only until an explicit implementation and corresponding lifecycle evidence exist.')
contract.write_bytes((json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode());print(contract)
