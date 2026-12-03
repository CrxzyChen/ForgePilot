"""Preserve correctness evidence and failed benefit without adopting the candidate."""
from pathlib import Path
import copy,datetime,hashlib,json,shutil,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if len(sys.argv)==3 and sys.argv[1]=='verify':
    p=Path(sys.argv[2]).resolve();r=read(p)
    for file,h in r['hashes'].items():assert sha(file)==h,file
    text=(base/'certificate-parallel-planning.log').read_text(encoding='utf-8-sig');plan=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status']=='PASS_PLAN_AND_ISOLATION' and (plan['tasks'],plan['acceptance'],plan['accepted'])==(27,81,20)
    out=base/'certificate-parallel-final-verification.json';assert not out.exists()
    out.write_text(json.dumps(dict(identity='n08-certificate-parallel-final/1',status=r['status'],progress=str(p),progressSha256=sha(p),verifiedBindings=len(r['hashes']),summary=r['summary'],next=r['next'],planning=plan,qualification='NOT_RUN'),ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(dict(result=str(out),bindings=len(r['hashes']))));sys.exit(0)
out=Path(tempfile.mkdtemp(prefix='certificate-parallel-progress-',dir=base));aliases={};snapshots=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-CHECKLIST.md','ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/prefix/name
        if p.exists():
            q=out/'before'/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);aliases[str(p.resolve())]=q;snapshots.append(dict(source=str(p),snapshot=str(q),sha256=sha(q)))
hashes={}
def bind(p,expected=None):
    p=Path(p).resolve();p=aliases.get(str(p),p);key=str(p)
    if key not in hashes:hashes[key]=sha(p)
    assert expected is None or hashes[key]==expected,key
    return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():bind(p,h)
bind(__file__)
previous=bound(base/'cpu-preparation-final-verification.json');bind(previous['progress'],previous['progressSha256'])
contract=bound(root/'docs/development/contracts/N08-CERTIFICATE-PARALLEL-REDUCTION.json')
for row in contract['sources']:bind(row['path'],row['sha256']);bind(row['snapshot'],row['sha256'])
manifest=bound(base/'certificate-parallel-candidate-e7roFw/manifest.json');bind(manifest['candidate'],manifest['sha256']);bind(manifest['builder'],manifest['builderSha256'])
gatepath=root/'artifacts/engine-functional/N08/certificate-parallel-local/run-cNYqvl/result.json';gate=bound(gatepath)
assert gate['status']=='PASS' and len(gate['cases'])==1 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
verify(gate['hashes']);verify(gate['artifactHashes'])
folder=base/'certificate-parallel-local-Oylx1c';raw=bound(folder/'result.json');decision=bound(folder/'decision.json')
def check(r):
    assert r['status']=='PASS' and r['comparisons']==371 and r['invalid']==297 and r['validFallbacks']==25
    assert len(r['controls'])==6 and len(r['stageControls'])==4 and r['additionalGpuBytes']==1048576
    assert r['actualParts']==128 and r['actualVertices']==49152 and r['pairs']==30
    assert r['allocated']==r['deleted']==933 and r['ownedAfterClose']==0 and r['foreignStateRestored']
    for arm in ['original','candidate']:
        samples=r['samples'][arm];assert len(samples)==30 and [v['pair'] for v in samples]==list(range(30))
        for k in ['totalMs','enqueueMs','readMs','gpuMs']:
            values=sorted(s[k] for s in samples);assert all(v>=0 for v in values)
            assert r['timing'][arm][k]==dict(p50=(values[14]+values[15])/2,p95=values[28],max=values[-1])
    a=r['timing']['original']['totalMs'];b=r['timing']['candidate']['totalMs']
    return 1-b['p50']/a['p50']
reduction=check(raw);assert reduction==decision['reduction'] and reduction<.10 and decision['decision']=='DO_NOT_PROMOTE'
controls=[]
for name,mutate in [('missing-pair',lambda r:r['samples']['candidate'].pop()),('false-median',lambda r:r['timing']['candidate']['totalMs'].update(p50=1)),('lost-stage-fault',lambda r:r['stageControls'].pop()),('unretired-object',lambda r:r.update(ownedAfterClose=1)),('unpaid-storage',lambda r:r.update(additionalGpuBytes=0))]:
    r=copy.deepcopy(raw);mutate(r)
    try:check(r)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
for name in ['certificate-parallel-prepare.log','certificate-parallel-local.log','certificate-parallel-types.log','certificate-parallel-lint.json']:bind(base/name)
lint=bound(base/'certificate-parallel-lint.json');assert not lint['diagnostics'] and lint['number_of_files']==3
assert not (base/'certificate-parallel-types.log').read_text(encoding='utf-8-sig').strip()
summary=(
    '冻结并实现新的两阶段GPU证书隔离候选：每128顶点分成16组各8顶点并行检验，再用原整数序和状态合并；保留全部原谓词、首坏顶点、CPU回退、单次最终回读和原fence。'
    '新增32×2048 RGBA32UI中间纹理与FBO/program，静态GPU计费精确增加1048576字节，CPU数组不增加，未接入普通输出池。'
    '371数值对照含297非法输出、25合法回退，原6回读故障及新增4项中间层丢绘制/部分覆盖/最终丢绘制/旧结果污染检查通过，全部933个GL对象回收。'
    '同128部件49152顶点30交替配对完整事务，中位11.20→11.65ms退化4.02%，P95两侧约13.2ms；未达事前至少10%改善且P95不退化的门槛，明确DO_NOT_PROMOTE。'
    '证书查询区间GPU中位3.687936→3.299328ms、P95 6.462464→6.005760ms，但范围含复制/上传/证书绘制/回读请求，不能当纯着色器时间，也不能覆盖完整事务退化。'
    '候选类型检查与3文件208规则lint通过，汇总5项破坏负控通过；未重采求有利结果，后续池/分配故障/设备/普通窗口/输入验证NOT_RUN。'
    '本次外部状态覆盖原FBO/纹理/像素存储检查，不替代既往外部未活动TF失败；生产证书和输出池哈希保持，防闪烁设置未变，无新普通输入或人工画面验收。'
)
remaining=(
    'CPU提前准备与两阶段证书并行都未缩短完整呈现周期，不继续以证书布局微调替代架构优化。'
    '下一步审查普通呈现事务的动画完成依赖及已有独立渲染Worker的回执边界，明确哪些等待仅为GPU存储所有权/整帧一致性所必需，哪些可以由有界版本化结果交接取代。'
    '复用现有Worker实现与已通过的真实像素证据，但不把早期离线三帧试验当普通入口资格；先冻结新边界、失败/取消/资源换代和真实输入切换要求，再接线验证。'
    '不重复已拒绝的双GPU在途、更多轮询、状态查询删除/前移、TF/MRT/紧凑或两阶段证书候选；不得用旧姿态冒充当前Tick，仍保留所有校验、失败退休和不闪烁。'
    '现有普通原生提交约60Hz、成功绘制约48次/秒、绘制间隔P95 33.4ms，输入P95上界93.1146ms仍属前次测量；完整帧/Player/多DPI/长期资格及N08-02验收NOT_RUN，听音/管理员堆暂缓边界保持。'
)
record=dict(identity='n08-certificate-parallel-progress/1',status='TWO_STAGE_CERTIFICATE_REJECTED_COMPLETE_TRANSACTION_REGRESSION',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    qualification='NOT_RUN',productionChanged=False,gate=str(gatepath),manifest=manifest,decision=decision,numerical=dict(comparisons=raw['comparisons'],invalid=raw['invalid'],validFallbacks=raw['validFallbacks']),
    timing=raw['timing'],negativeControls=controls,summary=summary,next=remaining,hashes=hashes,planSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(result=str(path),bindings=len(hashes))))
