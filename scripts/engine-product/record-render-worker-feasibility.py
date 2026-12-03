"""Record actual offscreen renderer feasibility without claiming integration."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd()
base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-RENDER-WORKER-FEASIBILITY.json'
spec=read(contract)
snapshots=[]
for source,names in {
    'scripts/engine-product/check-render-worker-feasibility.mjs':[
        'check-render-worker-feasibility-before-error-detail.mjs',
        'check-render-worker-feasibility-before-resource-dto.mjs'],
    'scripts/engine-product/render-worker-probe.ts':[
        'render-worker-probe-before-resource-identity.ts',
        'render-worker-probe-before-cadence-drain.ts',
        'render-worker-probe-before-type-cleanup.ts'],
}.items():
    snapshots.extend(dict(path=str(root/source),snapshot=str(base/name),sha256=sha(base/name)) for name in names)
hashes,substitutions={},[]


def bind(path,expected=None):
    path=pathlib.Path(path).resolve()
    actual=sha(path)
    if expected is not None and actual!=expected:
        row=next((s for s in snapshots if pathlib.Path(s['path']).resolve()==path and s['sha256']==expected),None)
        assert row,(str(path),actual,expected)
        substitutions.append(dict(source=str(path),snapshot=row['snapshot'],sha256=expected))
        path=pathlib.Path(row['snapshot']);actual=sha(path)
    assert expected is None or actual==expected,path
    hashes[str(path)]=actual
    return path


gates=[]
for name,status in [('run-gyU9JK','FAIL'),('run-TOL1FI','FAIL'),('run-PMWJDQ','FAIL'),
                    ('run-Fnzch7','FAIL'),('run-BY9fP3','PASS'),('run-MVthl6','PASS')]:
    path=bind(root/'artifacts/engine-functional/N08/render-worker-feasibility'/name/'result.json')
    r=read(path)
    assert r['status']==status and len(r['cases'])==1 and r['cases'][0]['status']==status
    assert len(r['failures'])==(1 if status=='FAIL' else 0) and not r['skips'] and not r['changedInputs']
    for p,h in {**r['hashes'],**r.get('artifactHashes',{})}.items():bind(p,h)
    gates.append(dict(path=str(path),status=status,cases=r['cases'],failures=r['failures'],skips=r['skips']))
final=gates[-1]['cases'][0]['details']
assert final['remote']['owned']==final['direct']['owned']==final['pending']==0
assert final['remote']['plans']==final['direct']['plans']==0 and final['terminated']
assert final['remote']['detachedPixels']==3 and final['requests']==4
assert [row['tick'] for row in final['rows']]==[0,121,135]
for row in final['rows']:
    assert row['allPixelsEqual'] and row['pixelBytes']==1280*720*4
    assert row['drawables']==672 and row['actors']==32 and not row['omitted2dOverlay'] and row['htmlImages']==0
    for mode in ['direct','remote']:
        v=row[mode]
        assert v['plans']==4 and v['work']['gpu']['residentDrawables']==128
        assert v['work']['gpu']['pendingOutputs']==v['work']['cadence']['pendingActors']==0
        assert v['work']['gpu']['certificateSubmissions']>0 and v['work']['gpu']['certifiedOutputs']>0
        assert v['attributes']['desynchronized'] is False and v['attributes']['preserveDrawingBuffer'] is True
guard=read(bind(root/'artifacts/r10-architecture/P68-01/run-HYkcc3/result.json'))
assert guard['status']=='PASS' and len(guard['cases'])==4 and all(c['status']=='PASS' for c in guard['cases'])
assert not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for p,h in {**guard['hashes'],**guard.get('artifactHashes',{})}.items():bind(p,h)
for row in spec['sources']:bind(row['path'],row['sha256'])
# The same complete ordinary build still represents production after this
# diagnostic-only turn. Its prior input result is a failure baseline, not a pass.
baseline=read(bind(base/'input-capture-page-prepared-ssp4gs/prepared.json'))
for key in ['sourceHashes','artifactHashes','projectHashes']:
    for p,h in baseline[key].items():bind(p,h)
for p in [contract,pathlib.Path(__file__),spec['baseline'],*base.glob('render-worker-feasibility-*.log')]:bind(p)
record=dict(identity='n08-render-worker-feasibility-progress/1',
    status='ACTUAL_FULL3D_WORKER_PIXEL_PARITY_PRODUCTION_NOT_INTEGRATED',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),
    gates=gates,architectureCases=guard['cases'],final=final,productionChanged=False,
    checks=dict(typesExit=0,initialLintExit=1,finalTargetedLintExit=0,architectureExit=0,
        lintRepair='Replace diagnostic dynamic GL wrapper any types with unknown and explicit object guards; rerun actual three-frame probe after change.'),
    failuresPreserved=[
        'First capture rejected an uncloneable AbortController; Electron original harness flattened the error to an object string. Follow-up capture preserved its DataCloneError details.',
        'Full loader Entry objects are not transport DTOs. Explicit model/animation data fields resolve the clone failure without copying abort or callback ownership.',
        'Rebuilding controller plans each frame breaks held-frame identity. Probe now retains at most16plans by key plus SHA256 of complete copied source/catalog; changed same-key content rejects.',
        'A complete publication can owe subsequent actor cadence updates. Probe now mirrors viewport continuation until pending actors drain; GPU pending-at-ready still rejects.',
    ],
    findings=[
        'Unchanged complete3D renderer executes in an actual dedicated Worker with OffscreenCanvas. Three672-drawable/32actor/128part snapshots compare all11059200RGBAbytes exactly against same-input main-thread renderer.',
        'Four actual controller resource plans remain stable across all3snapshots. Certificate/full GPU validation remains enabled; all GL objects andplans retire,3fresh output buffers detach,one Worker is acknowledged then terminated.',
        'Fixture hasno imported bitmap textures,HTMLimages orselected2D overlay. This doesnotprove textured/mixed2D composition,visible transferred-canvas presentation,physicalflicker,device recovery orordinary entry.',
        'Diagnostic polling is symmetric16ms timers and source/resource DTOs arecopied/rehashed. Generic snapshot admission andcoldwork differ fromordinary private-transfer path. Recorded own-clock callback/cold/wall andhost roundtrip timings are not an input improvement or60Hz qualification.',
        'All ordinary production source/binary/project bindings still match the existing fullbuild. Latest matching ordinary inputP95107.5740ms remainsFAIL; no budget oracceptance advanced.',
    ],
    next=[
        'Use installed packed controller/delta admission and versioned resident resource initialization for a bounded Worker owner; preserve full receipt/numeric validation and stable local plan identity.',
        'Transfer a visible canvas once and integrate the existing RAF/two-task ownership with whole mixed2D/3D publication; explicit UI input andpicking DTOs must preserve atomic presentation andpending picture.',
        'Before ordinary integration, cover textured resources,resize,device loss,resource revision,stale generation,cancel/error,project switch andnormal retirement. Then full ordinary candidate/control/repeat andsustained qualification,without changing workload orbudgets.',
    ],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='render-worker-feasibility-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('render-worker-feasibility-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成真实独立Worker完整3D渲染可行性：未改生产渲染器，OffscreenCanvas与主线程在Tick0/121/135、每帧672绘制体/32角色/128部件、1280×720下累计11059200像素字节完全一致；完整GPU证书/数值校验保留，四个资源计划身份稳定，输出3次转移并脱离，关闭后GL对象/计划/请求归零。保留4次失败（不可克隆加载器对象、资源身份丢失、误将完整帧等同动画欠账清零）及修复前脚本，最终1项真实门禁和类型/lint/架构4项通过。该夹具没有纹理图、HTML图像及2D叠层；对称16ms诊断轮询、复制/哈希冷资源和通用快照准入不等于普通入口性能，不宣称输入改善或设备恢复。普通生产源码与既有完整构建仍一致，资格NOT_RUN。')
task['implementation']['remaining'][0]='继续解决普通输入100ms/完整帧16.7ms预算（原版对照107.5740ms FAIL）。完整3D现有渲染器在独立Worker已证实三帧逐字节一致，但尚未产品集成；下一步使用既有增量/打包准入和版本化资源驻留，建立有界Worker所有者与可见画布、混合2D/3D原子发布，补纹理/resize/设备/修订/取消/项目切换回收后再做普通入口对照及持续采样。保留原负载、全部校验、60Hz权威Tick、RAF-only、两次0/4ms准备和无闪烁设置；不重复已否决微优化。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),cases=len(gates),status=record['status'])))
