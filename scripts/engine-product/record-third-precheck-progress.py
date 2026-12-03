"""Keep the rejected third task experiment and verify exact scheduler restoration."""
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
contract=root/'docs/development/contracts/N08-THIRD-PREPARATION-CHECK.json'
spec=read(contract)
restoration=read(base/'third-precheck-restoration.json')
assert restoration['status']=='RESTORED_EXACT_TWO_ATTEMPT_BASELINE'
assert sha(restoration['source'])==sha(restoration['snapshot'])==restoration['beforeSha256']==restoration['restoredSha256']
snapshots=list(spec['sources'])+[dict(path=restoration['source'],snapshot=restoration['candidate'],sha256=restoration['candidateSha256'])]
hashes,substitutions={},[]


def bind(path,expected=None):
    path=pathlib.Path(path).resolve();actual=sha(path)
    if expected is not None and actual!=expected:
        row=next((s for s in snapshots if pathlib.Path(s['path']).resolve()==path and s['sha256']==expected),None)
        assert row,path
        substitutions.append(dict(source=str(path),snapshot=row['snapshot'],sha256=expected))
        path=pathlib.Path(row['snapshot']).resolve();actual=sha(path)
    assert expected is None or actual==expected,path
    hashes[str(path)]=actual
    return path


def gate(path,count,scope):
    path=bind(path);r=read(path)
    assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases'])
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    for p,h in {**r['hashes'],**r.get('artifactHashes',{})}.items():bind(p,h)
    return dict(path=str(path),scope=scope,status=r['status'],cases=r['cases'])


gates=[]
for path,count,scope in [
    ('artifacts/engine-functional/N08/third-precheck-owner-before/run-8PgjcY/result.json',2,'FROZEN_ORIGINAL_TWO_ATTEMPT_ASSERTIONS'),
    ('artifacts/engine-functional/N08/third-precheck-owner-candidate/run-WpYJZ6/result.json',2,'EXPERIMENTAL_THIRD_ATTEMPT_LIFETIME'),
    ('artifacts/engine-functional/N08/third-precheck-bounds/run-sZnUkD/result.json',3,'EXPERIMENTAL_BOUNDS_ERROR_RAF_ONLY_DISPOSAL'),
    ('artifacts/engine-functional/N08/third-precheck-window/run-coPxfi/result.json',2,'EXPERIMENTAL_ACTUAL_THIRD_TASK_PIXELS_LIFECYCLE'),
    ('artifacts/r10-architecture/P68-01/run-bwXKV7/result.json',4,'EXPERIMENTAL_ARCHITECTURE_GUARD'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-kgKWj3/result.json',1,'EXPERIMENTAL_FIRST_120INPUT_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-QZ1QBn/result.json',1,'EXACT_BEFORE_CONTROL_CURRENT_RESTORED_PRODUCTION'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-u5BrD2/result.json',1,'EXPERIMENTAL_REPEAT_120INPUT_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/viewport-scheduler-owner/run-KmOGiM/result.json',2,'RESTORED_ORIGINAL_CURRENT_OWNER_ASSERTIONS'),
]:gates.append(gate(path,count,scope))
quality=gates[3]['cases'][0]['details']
assert quality['actualPngEqual'] and quality['pointerEqual'] and quality['devicePngEqual'] and quality['ownedAfterClose']==0
assert quality['preparationAttempts']['before'].get('3',0)==0 and quality['preparationAttempts']['current']['3']>0
assert quality['asyncProbe']['unchangedComposedFrames']==2 and not quality['asyncProbe']['errors']
assert quality['asyncProbe']['readbacksBeforeReady']==quality['asyncProbe']['blockingWaits']==quality['asyncProbe']['ownedSyncs']==0
assert gates[0]['cases'][0]['details']['preparationLimitPreserved']==2
assert gates[1]['cases'][0]['details']['preparationLimitPreserved']==3
assert gates[-1]['cases'][0]['details']['preparationLimitPreserved']==2

for name in ['studio-engine-profile-prepared-mVuN45','input-composed-marker-prepared-emhQSH','input-capture-page-prepared-SJAOZ9','third-precheck-control-486b7w21']:
    r=read(bind(base/name/'prepared.json'))
    assert r['profile']['objects']==1198 and not r['installed'] and not r['activeClientReplaced']
    for key in ['sourceHashes','artifactHashes','projectHashes']:
        for p,h in r[key].items():bind(p,h)
inputs=[]
for name in ['input-capture-page-prepared-SJAOZ9/capture-O0YEll','third-precheck-control-486b7w21/capture-87tGO4','input-capture-page-prepared-SJAOZ9/capture-KLyodV']:
    folder=base/name;raw=read(bind(folder/'result.json'));a=read(bind(folder/'input-latency-analysis.json'))
    assert a['status']=='COLLECTION_VALIDATED' and a['budget']=='FAIL' and a['upperBoundMs']['samples']==120 and len(a['negativeControls'])==5
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']['code']==0 and raw['sourcePreserved']
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    for p,h in a['hashes'].items():bind(p,h)
    inputs.append(dict(raw=str(folder/'result.json'),analysis=a,retirement=raw['retirement']))
p95=[r['analysis']['upperBoundMs']['p95'] for r in inputs]
assert not (p95[0]<=p95[1]-5 and p95[2]<=p95[1]-5)
previous_path=bind(base/'certified-fallback-progress-ntx674_2/result.json');previous=read(previous_path)
for p,h in previous['hashes'].items():bind(p,h)
checks=read(bind(base/'third-precheck-checks.json'));assert all(v==0 for v in checks.values())
for p in [contract,pathlib.Path(__file__),base/'third-precheck-restoration.json',base/'third-precheck-build.log',restoration['candidate']]:bind(p)
record=dict(identity='n08-third-precheck-progress/1',status='THIRD_PREPARATION_ATTEMPT_REJECTED_EXACT_RESTORE',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),gates=gates,quality=quality,checks=checks,
    inputs=inputs,inputP95Ms=p95,restoration=restoration,reusedCurrentEvidence=dict(path=str(previous_path),verifiedBindings=len(previous['hashes']),scope='All prior retained fallback-work source/evidence hashes match again after exact scheduler restoration; reuse current Game/Scene,sustained,types/lint/guard evidence.'),
    findings=[
        'Frozen original2-attempt assertions and explicit3-attempt variants both passed.1000requests still share oneRAF/one task; budget cannot be reset by content/request storms; ready/idle stop,error/dispose/RAF reset behave correctly.',
        'Actual Game third preparations3 and Scene1 occurred, with exact complete image/pointer/device parity and no pending publication before readiness. Functional correctness did not establish latency benefit.',
        'Ordinary candidate104.9187,control103.5825,candidate105.579ms all fail100ms. Neither candidate meets predeclared5ms benefit. Restore exact scheduler; do not keep an unproven added timer.',
        'Prior certified fallback-only work optimization remains installed and fully bound. No third-precheck sustained or causal capture run because candidate rejected before retention; neither is claimed completed.',
    ],next='Continue unresolved input100ms and complete-frame16.7ms budgets with deeper preparation/publication critical-path work. Do not add further polls based only on unobserved waiting. Preserve two0/4ms preparation tasks,RAF-only publication,fullvalidation,original workload and current no-flicker settings.',
    sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='third-precheck-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('third-precheck-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成第三次有界准备检查实验并精确撤回：冻结两次额度2项、三次额度2项与3项边界/错误/取消检查通过；真实Game执行第三次3次、Scene1次，完整像素/输入/等待旧画面/设备/回收2项通过。普通输入候选104.9187ms、相邻原版103.5825ms、候选复测105.579ms均FAIL100ms，均未达预设至少5ms收益；已逐字节恢复两次0/4ms策略，原调度所有权2项重新通过。复核上一轮8532绑定，保留已验证回退工作削减及持续窗口证据；未运行被否决候选的持续/因果门禁，不宣称其通过。N08-02资格仍NOT_RUN。')
task['implementation']['remaining'][0]='继续解决普通输入100ms与完整帧16.7ms预算：最新匹配恢复后生产的相邻原版P95=103.5825ms仍FAIL；第三次准备检查104.9187/105.579ms无收益，已恢复两次0/4ms策略。保留证书成功时回退分块128→0和空状态区间削减；继续深入准备/发布关键路径与前沿落后，不能把未观测等待直接当GPU或追加轮询。保持完整校验、普通负载、60Hz权威Tick、RAF-only和无闪烁配置；全预设/重复/完整帧/设备资格未完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),gates=len(gates),p95=p95,status=record['status'])))
