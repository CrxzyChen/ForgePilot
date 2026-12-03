"""Record split GPU intervals, preserving observer overhead and failed input budgets."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'));hashes={}
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
    for p,h in mapping.items():assert sha(bind(p))==h,p
contract_path=bind(root/'docs/development/contracts/N08-CONTROLLER-GPU-STAGES.json');contract=read(contract_path)
previous=bind(root/contract['baseline'])
gates=[]
for name in ['unit','tail','repeat']:
    log=bind(base/('controller-gpu-stages-'+name+'.log'))
    matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1
    path=bind(pathlib.Path(matches[0])/'result.json');g=read(path)
    assert g['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs']
    assert all(c['status']=='PASS' for c in g['cases']);verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(path=str(path),scope=g['scope'],cases=g['cases']))
assert len(gates[0]['cases'])==2
windows=[]
for capture in ['capture-CH3loz','capture-yXIRpl']:
    path=bind(base/'input-capture-page-prepared-CPNFjP'/capture/'result.json');raw=read(path)
    latency=read(bind(path.parent/'input-latency-analysis.json'));stage=read(bind(path.parent/'input-tail-stage-analysis.json'));gpu=read(bind(path.parent/'controller-gpu-stages-analysis.json'))
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
    assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3
    assert gpu['status']=='MEASURED_NOT_QUALIFIED' and len(gpu['negativeControls'])==10
    for x in [latency,stage,gpu]:verify(x['hashes'])
    assert all(not s['pending'] and s['queries']['created']==s['queries']['deleted'] for s in gpu['stages'].values())
    windows.append(dict(raw=str(path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],gpu=gpu['stages'],paired=gpu['pairedMeasured']))
for p in base.glob('controller-gpu-stages-*.log'):bind(p)
bind(base/'controller-gpu-stages-before-escape-fix.mjs')
for name in ['controller-gpu-stage-observer.ts','prepare-controller-gpu-stages.mjs','check-controller-gpu-stages.mjs','analyze-controller-gpu-stages.py','record-controller-gpu-stages.py']:bind(root/'scripts/engine-product'/name)
for row in contract['sources']:assert sha(bind(row['path']))==row['sha256']
out=pathlib.Path(tempfile.mkdtemp(prefix='controller-gpu-stages-progress-',dir=base))
report=dict(identity='n08-controller-gpu-stages-progress/1',status='SEPARATE_INTERVALS_MEASURED_NOT_QUALIFIED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract_path),gates=gates,windows=windows,unchangedProduction=contract['sources'],
    findings=['Diagnostic build uses two bounded existing query observers sequentially, both associated with the same actual completion fence.2lifecycle cases cover ordering,context,fence,availability,cancellation,disjoint andincomplete states;10data-negative controls cover eachcapture. First builder escaping failure/log/source preserved; corrected builder/typecheck pass.',
    'First151pairs:deformationGPU P50=5.489664/P95=16.726016ms,gatherP50=2.3808/P95=2.507776ms. Repeat139pairs:deformationP50=6.197248/P95=18.161664ms,gatherP50=2.44224/P95=4.017152ms. All580queries and13processes perwindow retired,none pending.',
    'Host deformation submission P95=2.0/1.9ms;gather submission P95=0.1/0.1ms. These CPU intervals are distinct from GPU elapsed. Never subtract clocks/intervals orsumquantiles. GPU brackets include scheduling,not pure shader/memory bandwidth.',
    'InputP95=142.8942/146.7046msFAIL. Two queries andtheir boundary may perturb scheduling; these are not default-path qualification or predictions of savings. Current unmodified production prior baseline106.8632ms remainsFAIL; do not replace it with these diagnostic results.',
    'Code inspection confirms128separate outputs and128gather copies for a fully changed32actor*4part batch. Source shader microchanges showed no benefit; contiguous private output ranges can remove these copies but require explicit range ownership/render offsets/lifecycle validation before adoption.'],
    next='Implement a private contiguous output batch in ordinary controller presentation. Keep full admission,finite/bounds validation,whole-set publication,cancel/device failure handling,bounded read chunks andmemory accounting. Propagate output range offsets to main/outline/tangent/shadow bindings. Test mixed cached/new ranges andheld oldframes; measure ordinary input before adoption. No shader/scheduler/quality/budget changes.',
    limitations=['N08-02 remainsIMPLEMENTING/all3acceptanceNOT_RUN; fullframe/defaultinput/physicalscanout/memory qualifications incomplete.','Owner-confirmednoflicker andN06listening/adminheapterminal deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);assert not any('controller-gpu-stages-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('拆分动画变形/首块汇集GPU查询，绑定同一真实栅栏；两轮151/139对查询全部回收，10项数据负例和2项计时器生命周期检查通过。汇集GPU中位数2.3808/2.44224ms、P95=2.507776/4.017152ms，变形P95=16.726016/18.161664ms；宿主提交P95仅2.0/1.9ms及0.1/0.1ms，禁止跨时钟相减。诊断输入P95=142.8942/146.7046ms均FAIL，明确额外查询边界扰动，不替代106.8632ms原路径基线；保留首次构建转义失败，生产未改。')
task['implementation']['remaining'][0]='实现普通controller呈现的私有连续输出批次，消除32角色×4部件全变更批次的128次汇集复制；先冻结输出范围所有权，保持完整准入/有限值/边界验证、整批发布、取消/设备失败、分块回读和实际内存计数，传播主画面/切线/轮廓/阴影偏移，验证缓存与新范围混用及旧帧隔离。再测普通输入；分段GPU查询存在扰动，不能预测节省或宣称预算通过。保留2次预检查、无闪烁设置与既定质量/规模/预算和设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows))))
