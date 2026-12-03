"""Bind the resident Worker transport slice while keeping integration unaccepted."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-RENDER-WORKER-RESIDENT-TRANSPORT.json';spec=read(contract)
snapshots=list(spec['sources'])
for source,names in {
    'studio/electron/renderer/viewport-worker-content.ts':['viewport-worker-content-before-texture-dimensions.ts','viewport-worker-content-before-header-fields.ts'],
    'scripts/engine-product/check-render-worker-resident.mjs':['check-render-worker-resident-before-bitmap-fixture.mjs','check-render-worker-resident-before-bitmap-lifecycle.mjs'],
    'scripts/engine-product/check-render-worker-content.mjs':['check-render-worker-content-before-header-fields.mjs'],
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
for path,count,status,scope in [
    ('artifacts/engine-functional/N08/render-worker-resident/run-PRe4Vd/result.json',1,'FAIL','UNINITIALIZED_BITMAP_FIXTURE_FAILURE'),
    ('artifacts/engine-functional/N08/render-worker-resident/run-gfg4ck/result.json',1,'PASS','INITIAL_RESIDENT_TRANSPORT'),
    ('artifacts/engine-functional/N08/render-worker-resident/run-fU0Z9D/result.json',1,'PASS','BITMAP_REPLACEMENT_AND_DIMENSIONS'),
    ('artifacts/engine-functional/N08/render-worker-resident/run-DGlFSd/result.json',1,'PASS','FINAL_ACTUAL_WORKER_WHOLE_3D_PARITY_AND_LIFETIME'),
    ('artifacts/engine-functional/N08/render-worker-content/run-D95d4n/result.json',3,'PASS','INITIAL_FRAME_AND_RESOURCE_BOUNDARIES'),
    ('artifacts/engine-functional/N08/render-worker-content/run-eNuivN/result.json',3,'PASS','TEXTURE_DIMENSION_REVISION_FRAME_CHECKS'),
    ('artifacts/engine-functional/N08/render-worker-content/run-rCIiqX/result.json',3,'PASS','FINAL_EXACT_HEADERS_AND_ELEVEN_FRAME_CORRUPTIONS'),
    ('artifacts/engine-functional/N08/worker-render-fields/run-zfWNm2/result.json',3,'PASS','ORIGINAL_REAL136TICK_WORKER_FIELDS'),
    ('artifacts/engine-functional/R15/studio-controller-number-wire/run-h7eCHD/result.json',3,'PASS','ORIGINAL_NUMBER_WIRE_REGRESSION_ONLY'),
    ('artifacts/engine-functional/R15/studio-worker-controller-wire/run-WD42wn/result.json',2,'PASS','ORIGINAL_WORKER_CONTROLLER_REGRESSION_ONLY'),
    ('artifacts/r10-architecture/P68-01/run-rAigRi/result.json',4,'PASS','FINAL_ARCHITECTURE_GUARD'),
]:
    path=bind(path);r=read(path)
    assert r['status']==status and len(r['cases'])==count and all(c['status']==status for c in r['cases'])
    assert len(r['failures'])==(count if status=='FAIL' else 0) and not r['skips'] and not r['changedInputs']
    for p,h in {**r['hashes'],**r.get('artifactHashes',{})}.items():bind(p,h)
    gates.append(dict(path=str(path),status=status,scope=scope,cases=r['cases'],failures=r['failures'],skips=r['skips']))
final=gates[3]['cases'][0]['details'];unit=gates[6]['cases']
assert final['resourceSends']==1 and final['frameDetaches']==3 and final['remote']['detachedPixels']==3
assert final['remote']['owned']==final['direct']['owned']==final['pending']==0 and final['terminated']
assert final['remote']['resident']==dict(revision=0,models=0,animations=0,bitmaps=0,bytes=0,decodedBytes=0,gpuBytes=0)
assert len(final['negatives']['cases'])==6 and final['negatives']['bitmapClosed'] and final['negatives']['baselinePreserved'] and final['negatives']['validBitmapReplacementAndDispose']
assert len(unit[1]['details']['cases'])==11 and unit[1]['details']['noContinuationAfterFailure']
assert unit[2]['details']['overBudgetRejected'] and unit[2]['details']['disposedBytes']==0
assert [r['tick'] for r in final['rows']]==[0,121,135]
for row in final['rows']:
    assert row['pixelBytes']==1280*720*4 and row['allPixelsEqual'] and row['actors']==32 and row['drawables']==672
    assert row['remote']['resident']['revision']==1 and row['remote']['resident']['models']==row['remote']['resident']['animations']==4
    assert row['remote']['resident']['bytes']==6961484
    assert not row['omitted2dOverlay'] and row['htmlImages']==0
    for mode in ['direct','remote']:
        v=row[mode];assert v['work']['gpu']['residentDrawables']==128 and v['work']['gpu']['certifiedOutputs']>0
        assert v['work']['gpu']['pendingOutputs']==v['work']['cadence']['pendingActors']==0
        assert v['attributes']['desynchronized'] is False and v['attributes']['preserveDrawingBuffer'] is True
for p in [contract,pathlib.Path(__file__),spec['baseline'],'studio/electron/renderer/viewport-worker-content.ts',
          'artifacts/r10-native-render-bridge-v1/run-kZHm02/result.json',
          *base.glob('render-worker-resident-*.log'),*base.glob('render-worker-content-*.log'),*base.glob('render-worker-original-*.log')]:bind(p)
record=dict(identity='n08-render-worker-resident-progress/1',
    status='RESIDENT_RESOURCE_AND_PACKED_DELTA_WORKER_SLICE_IMPLEMENTED_NOT_ORDINARY_ENTRY',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),gates=gates,final=final,unit=unit,
    changedProductionSources=[dict(path=s['path'],before=s['sha256'],after=sha(s['path'])) for s in spec['sources']],
    newProductionSource='studio/electron/renderer/viewport-worker-content.ts',
    checks=dict(typesExit=0,lintExit=0,architectureExit=0,originalRenderBridgeExit=0),
    findings=[
        'New explicit native-presentation-transfer/1 uses original full transferred numeric admission andlazy immutable presentation fields. Existing generic andnative-worker-transfer callersretain theirdecoder semantics; originalnumberwire3cases,Workerwire2cases and136TickWorkerfields3cases pass unchanged.',
        'RealWorker receivesone4model/4animation resource revision estimated6961484bytes, then3packed/delta framebuffers detach. Three672drawable/32actor/128part1280x720 output frames compare all11059200RGBAbytes with unchanged mainthreadoracle. No repeated resourcepayload inframe messages.',
        'Six actualWorker resource negatives preserve the oldrevision. Real2x2ImageBitmap replacement closesoldbitmap, mismatchedsize closesonlyrejectedbitmap,dispose closescurrentbitmap andisidempotent. These areownership checks,not textured-scene draw acceptance.',
        'Eleven framecorruptions includingreplay,stalegeneration,resourceversion,negativeTick,duplicatesequence,extraheaders,protocol,missingcontroller andlast-laneNaN reject andpoisonowner. Priorimmutable snapshot remains unchanged; subsequentcontinuation rejects. Resourcebyte/countlimits,replacement anddispose checks pass.',
        'Initial actualWorker check failed because a blank OffscreenCanvas hadno initializedpixelbuffer forcreateImageBitmap. Preserved failure andchecker; draw2Dtestpixels beforebitmapcreation fixedthefixture. No assertion orproduction admission wasweakened.',
        'Cold/sourcecopy/reference timing differs fromordinary privatepipeline; own-clock callback samples are retained butnot input/framequalification. Newcontent path is testedinsideactualWorker yetnot wired toordinary EngineViewport,visiblecanvas,mixed2D/3D ordevice lifecycle. AllN08-02acceptance remainsNOT_RUN.',
    ],next=[
        'Integrate transferred visible canvas andexisting RAF/two-task scheduler withthe bounded content owner, preserving pendingframe anderror publication.',
        'Move selected2D overlay into the same Worker composite; return stable semantic picking andframe identity, keephostinput dispatch independent.',
        'Complete textured-scene,resize,device-loss,recovery,resource-revision,stalegeneration,cancel/projectswitch andretirement checks beforeordinaryentry trials. Then candidate-control-repeat andsustained originalload qualification.',
    ],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='render-worker-resident-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('render-worker-resident-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('实现并在真实Worker验证资源驻留/增量打包内容所有者：资源修订只发送一次，4模型/4动画估算6961484B；三帧672绘制体/32角色/128部件共11059200像素字节与原主线程渲染一致，3次数值缓冲及3次输出缓冲转移脱离。新增明确native-presentation-transfer/1使用原完整数值准入，普通旧调用不变；原数值线3项、Worker控制器2项、136Tick字段3项及桥接回归通过。11类帧损坏拒绝并关闭所有者，旧快照保持；6类资源错误、真实2×2位图替换/错误尺寸/重复销毁回收通过，关闭后GL/资源/计划/请求归零。保留首轮空画布位图创建失败及修复脚本；类型/lint/架构4项通过。尚未接普通EngineViewport、可见画布、混合2D/3D及设备生命周期，不宣称输入或帧率改善，资格NOT_RUN。')
task['implementation']['remaining'][0]='继续解决输入100ms和完整帧16.7ms预算。Worker资源驻留/增量打包内容所有者已实际验证；下一步接可见画布和既有RAF/两次0/4ms调度，迁移同帧2D叠层并保留语义拾取/输入身份，补纹理、resize、设备、修订、取消与项目切换回收后接普通入口并做对照/持续采样。最新普通入口匹配基线107.5740ms仍FAIL；新路径尚未获得普通入口性能证据，不重复已否决微优化，不改原负载/校验/权威Tick/无闪烁配置。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),gates=len(gates),status=record['status'])))
