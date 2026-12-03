"""Bind the mixed Worker picture/lifecycle slice without accepting N08-02."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-RENDER-WORKER-PICTURE.json';spec=read(contract)
snapshots=list(spec['sources'])
for source,names in {
    'studio/electron/renderer/viewport-worker-presenter.ts':['viewport-worker-presenter-before-context.ts'],
    'studio/electron/renderer/viewport-worker-picture-consumer.ts':['viewport-worker-picture-consumer-before-retirement.ts'],
    'scripts/engine-product/render-worker-picture-worker.ts':['render-worker-picture-worker-before-types.ts','render-worker-picture-worker-before-pending-close.ts'],
    'scripts/engine-product/render-worker-picture-capture.ts':['render-worker-picture-capture-before-types.ts','render-worker-picture-capture-before-pending-close.ts'],
    'scripts/engine-product/check-render-worker-picture.mjs':['check-render-worker-picture-before-pending-close.mjs'],
}.items():
    snapshots.extend(dict(path=str(root/source),snapshot=str(base/name),sha256=sha(base/name)) for name in names)
hashes,substitutions={},[]


def bind(path,expected=None):
    path=pathlib.Path(path).resolve();actual=sha(path)
    if expected is not None and actual!=expected:
        row=next((s for s in snapshots if pathlib.Path(s['path']).resolve()==path and s['sha256']==expected),None)
        assert row,(str(path),actual,expected)
        substitutions.append(dict(source=str(path),snapshot=row['snapshot'],sha256=expected));path=pathlib.Path(row['snapshot']);actual=sha(path)
    assert expected is None or actual==expected,path
    hashes[str(path)]=actual;return path


gates=[]
for path,count,scope in [
    ('artifacts/engine-functional/N08/render-worker-picture/run-V55DG1/result.json',1,'INITIAL_ACTUAL_MIXED_PIXELS_AND_HOST_RAF'),
    ('artifacts/engine-functional/N08/render-worker-picture/run-EnJkyT/result.json',1,'CONTEXT_OWNERSHIP_AND_TYPED_HARNESS'),
    ('artifacts/engine-functional/N08/render-worker-picture/run-JR7gEK/result.json',1,'FINAL_MIXED_PIXELS_AND_ACTIVE_GPU_CANCEL'),
    ('artifacts/engine-functional/N08/render-worker-picture-lifecycle/run-hOhPeF/result.json',1,'THIRTEEN_REAL_BITMAP_GL_LIFECYCLE_CASES'),
    ('artifacts/engine-functional/N08/render-worker-picture-window/run-y33K45/result.json',2,'ORDINARY_GAME_SCENE_DEVICE_AND_IDLE_REGRESSION'),
    ('artifacts/engine-functional/N08/viewport-scheduler-owner/run-qDxgDT/result.json',2,'ORIGINAL_STABLE_SCHEDULER_OWNER'),
    ('artifacts/engine-functional/N08/presentation-scheduler/run-hlWG0z/result.json',3,'ORIGINAL_TWO_TASK_RAF_SCHEDULER'),
    ('artifacts/r10-architecture/P68-01/run-Jgm9XA/result.json',4,'ARCHITECTURE_GUARD'),
]:
    path=bind(path);r=read(path)
    assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases'])
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    for p,h in {**r['hashes'],**r.get('artifactHashes',{})}.items():bind(p,h)
    gates.append(dict(path=str(path),scope=scope,cases=r['cases'],failures=r['failures'],skips=r['skips']))
final=gates[2]['cases'][0]['details'];lifecycle=gates[3]['cases'][0]['details'];ordinary=gates[4]['cases'][0]['details']
assert [r['tick'] for r in final['rows']]==[0,121,135]
for index,row in enumerate(final['rows']):
    assert row['allPixelsEqual'] and row['actors']==32 and row['drawables']==674
    assert (row['width'],row['height'])==((960,540) if index==1 else (1280,720))
    assert row['pixelBytes']==row['width']*row['height']*4
    assert row['remote']['sprite']['drawCalls']>=2 and row['remote']['sprite']['textureUploads']>0
    for mode in ['remote','direct']:
        v=row[mode];assert v['work']['gpu']['residentDrawables']==128 and v['work']['gpu']['certifiedOutputs']>0
        assert v['work']['gpu']['pendingOutputs']==v['work']['cadence']['pendingActors']==0
        assert v['attributes']['desynchronized'] is False and v['attributes']['preserveDrawingBuffer'] is True
assert sum(r['pixelBytes'] for r in final['rows'])==9446400
assert final['held']==final['receipts']==final['consumed']==8 and final['retained']==4
assert final['remote']['owned']==final['direct']['owned']==final['pending']==0 and final['terminated']
assert final['resourceSends']==1 and final['frameDetaches']==3 and final['bitmapDetaches']==1
assert final['consumer']==dict(closed=True,serial=8,pending=False,queued=False)
cancel=final['pendingGpuClose'];assert cancel['closed'] and cancel['blocked']>0 and cancel['owned']==cancel['publications']==cancel['resources']['bytes']==0
assert len(lifecycle['cases'])==13 and lifecycle['ownedAfterClose']==0
assert ordinary['actualPngEqual'] and ordinary['pointerEqual'] and ordinary['devicePngEqual'] and ordinary['ownedAfterClose']==0
for p in [contract,pathlib.Path(__file__),spec['baseline'],
          *base.glob('render-worker-picture-*.log')]:bind(p)
record=dict(identity='n08-render-worker-picture-progress/1',status='MIXED_WORKER_PICTURE_HANDOFF_IMPLEMENTED_NOT_ORDINARY_ENTRY',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),gates=gates,final=final,lifecycle=lifecycle,ordinary=ordinary,
    changedProductionSources=[dict(path=s['path'],before=s['sha256'],after=sha(s['path'])) for s in spec['sources']],
    newProductionSources=['studio/electron/renderer/webgl-surface.ts','studio/electron/renderer/viewport-worker-presenter.ts','studio/electron/renderer/viewport-worker-picture-consumer.ts'],
    checks=dict(typesExit=0,lintExit=0,architectureExit=0),
    findings=[
        'Real Worker uses the production presenter with the existing RAF/two 0/4ms preparation scheduler, resident resource owner and packed frame decoder. Typed OffscreenCanvas support removes the prior fake dataset requirement; HTMLImageElement and explicitly decoded ImageBitmap share the selected 2D sprite path.',
        'The visible host canvas receives one ImageBitmap at a time. It presents the bitmap and matching overlay identity inside one RAF, then acknowledges. Pending receipts retain old pixels and overlay identity across two host RAFs; eight receipts and four retained-picture receipts passed. Retained receipts do not transfer the discarded OffscreenCanvas buffer.',
        'Three real snapshots at ticks 0/121/135, 674 drawables,32 actors,128 GPU parts plus a rotated translucent shape and cropped translucent sprite compare all9446400 RGBA bytes with the original main-thread oracle using HTMLImageElement. Resize1280x720 to960x540 and back is functional coverage, not a reduced performance profile. Final screenshot inspected for actual 3D and both 2D overlays.',
        'A second real Worker is held at an actual pending GPU fence, then closed before first picture. It reports blocked1,publications0,ownedGL0,resourcebytes0 and no input. Thirteen additional actual bitmap/GL cases cover cancellation before RAF, correct publication/ack order,reuse,invalid receipts,double outstanding receipt,overlay/send/ack failure,context loss and latest presentation bound. These controlled scheduler tests are not input timing.',
        'Ordinary unchanged EngineViewport Game/Scene regression passes original pixels,pointer behavior,5200ms idle,new frame,actual device loss/recovery and retirement assertions. Original scheduler owner2cases and scheduling3cases pass. Types, targeted lint and architecture4cases pass.',
        'Host uses bitmap handoff instead of transferring the visible canvas directly so the host-owned overlay/picking can publish with the same frame. The extra Worker-to-host presentation boundary still needs ordinary input measurements. The new components are not wired to ordinary EngineViewport or Player. Worker generic3D image textures,resource replacement/project switch,recovery and full host overlay/input admission remain integration work. No input/frame qualification is claimed.',
    ],next=[
        'Build the ordinary viewport Worker channel around admitted resident resources, bitmap sprite ownership, frame identity and the production presenter/consumer; bind real host overlay and hit regions to the published snapshot, not the newest simulation tick.',
        'Complete resource-revision and generation replacement, imported image admission, device recovery and project-switch retirement with bounded outstanding frame ownership before switching the normal entry.',
        'Measure ordinary candidate-control-repeat input and sustained original load. Keep100ms/16.7ms budgets, authoritative ticks and no-flicker settings unchanged; latest ordinary historical baseline107.5740ms remains FAIL, not evidence for this new source revision.',
    ],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='render-worker-picture-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('render-worker-picture-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('Worker可见画面交接分片通过：有界单幅ImageBitmap交给主线程RAF，与对应叠层身份同步发布后确认，复用帧不转移已丢弃的离屏默认缓冲。真实Worker三帧674绘制体/32角色/128部件叠加带透明度、旋转和裁剪的2D形状/贴图，1280×720→960×540→1280×720共9446400像素字节与原主线程HTML图片路径完全一致；8次发布/4次旧图复用，等待期间画面与身份不变。真实GPU待完成关闭在首次输出前回收全部GL和资源，另13项位图/上下文/取消/错误确认生命周期通过。普通Game/Scene原像素、指针、空闲、设备丢失恢复与回收2项、原调度5项、架构4项及类型/lint通过。仍未切换普通EngineViewport，资源修订/项目切换及完整输入身份接线待实现，不宣称输入或帧率改善，资格NOT_RUN。')
task['implementation']['remaining'][0]='继续解决输入100ms和完整帧16.7ms预算。Worker资源驻留/增量传输及混合画面ImageBitmap交接已实际验证；下一步集成普通视口通道，按发布快照绑定真实HUD/语义拾取和输入，补图片准入、资源修订/代际替换、设备恢复和项目切换，再做普通入口对照/重复/持续测量。历史普通入口107.5740ms仍FAIL，新Worker路径未测输入；不重复已否决微优化，不改原负载/完整校验/权威Tick/无闪烁配置。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),gates=len(gates),status=record['status'])))
