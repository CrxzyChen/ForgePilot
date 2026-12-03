"""Archive the rejected CPU-only candidate and the exact ordinary-window observation."""
from pathlib import Path
import datetime,hashlib,json,shutil,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if len(sys.argv)==3 and sys.argv[1]=='verify':
    p=Path(sys.argv[2]).resolve();r=read(p)
    for file,h in r['hashes'].items():assert sha(file)==h,file
    text=(base/'cpu-preparation-planning.log').read_text(encoding='utf-8-sig')
    plan=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status']=='PASS_PLAN_AND_ISOLATION' and (plan['tasks'],plan['acceptance'],plan['accepted'])==(27,81,20)
    out=base/'cpu-preparation-final-verification.json';assert not out.exists()
    out.write_text(json.dumps(dict(identity='n08-cpu-preparation-final/1',status=r['status'],progress=str(p),progressSha256=sha(p),
        verifiedBindings=len(r['hashes']),summary=r['summary'],next=r['next'],analysis=r['analysis'],planning=plan,qualification='NOT_RUN'),ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(out),bindings=len(r['hashes']))));sys.exit(0)
out=Path(tempfile.mkdtemp(prefix='cpu-preparation-progress-',dir=base));aliases={};snapshots=[]
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-CHECKLIST.md','ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/prefix/name
        if p.exists():
            q=out/'before'/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            aliases[str(p.resolve())]=q;snapshots.append(dict(source=str(p),snapshot=str(q),sha256=sha(q)))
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
previous=bound(base/'run-loop-cadence-final-verification.json');bind(previous['progress'],previous['progressSha256'])
contract=bound(root/'docs/development/contracts/N08-CPU-PREPARATION-AHEAD.json')
for row in contract['snapshots']:bind(row['source'],row['sha256']);bind(row['snapshot'],row['sha256'])
analysis=bound(base/'cpu-preparation-analysis.json');verify(analysis['hashes'])
assert analysis['decision']=='REJECT_INSUFFICIENT_WINDOW_BENEFIT' and analysis['relativeGain']<.05
assert len(analysis['negativeControls'])==10 and not analysis['productionAdopted']
assert analysis['inputQualification']=='NOT_RUN_WINDOW_BENEFIT_REJECTED'
gates=[]
for name in ['run-PxvQsc','run-OcL3PA']:
    path=root/'artifacts/engine-functional/N08/cpu-preparation-window'/name/'result.json';gate=bound(path)
    assert gate['status']=='PASS' and len(gate['cases'])==1 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    verify(gate['hashes']);verify(gate['artifactHashes']);gates.append(str(path))
for name in ['cpu-preparation-build-A.log','cpu-preparation-build-B.log','cpu-preparation-typecheck-2.log','cpu-preparation-lint.json',
    'cpu-preparation-window-A.log','cpu-preparation-window-B.log','cpu-preparation-analysis.log']:bind(base/name)
lint=bound(base/'cpu-preparation-lint.json');assert not lint['diagnostics'] and lint['number_of_files']==5
observation=bound(base/'run-loop-ordinary-user-observation-20261021.json')
assert observation['questionId']=='call_c1d53a49d9954c12ae5922a9c0e12e07' and observation['answer']=='没有闪烁'
summary=(
    '用户对call_c1d53a49d9954c12ae5922a9c0e12e07所问原生自主普通入口窗口明确回复没有闪烁，单独绑定原问题，不扩展到后续候选。'
    '按冻结合同实现仅CPU提前准备请求/palette/bounds的隔离候选，仍等待上一主帧GPU屏障，无新增GPU在途、轮询或呈现任务。'
    '同1198对象/32角色A/B各4200draw、600热身/3600测量、真实128部件15项缓存/失效/错误顺序/容量/清理检查、原12负控与各11进程正常退出通过；类型检查和5文件208规则lint通过。'
    '候选3984次准备全部成功，3969次消费、14次废弃、窗口结束保留1项128请求，实际提前3474048次joint-corner变换；计数守恒，不将热身和整个运行计数冒充3600窗口专属计数。'
    '成功回调47.640158→47.798291次/秒，仅提升0.33193%，低于预定5%门槛，明确拒绝采用；两窗绘制间隔P95均33.4ms，回调CPU墙钟P95由6.9升到8.7ms。'
    '原生平均59.998724/59.999743Hz，Tick间隔P95 17.9521/18.0458ms；不能称完整帧或物理呈现稳定60Hz。'
    '新增10项分析负控通过；不以功能PASS覆盖收益失败，不重抽时序求有利结果，后续候选输入ABBA因收益拒绝保持NOT_RUN。'
    '候选未被普通源码导入，保留原防闪烁配置preserveDrawingBuffer=true/desynchronized=false、RAF-only及0/4ms两任务；原生产120输入P95 93.1146ms基线未被本轮重测或替换。'
)
remaining=(
    'CPU准备提前到主帧等待期间已有3969次真实消费但未改善绘制周期，候选拒绝，不再重复该机制或已失败的更多轮询/双GPU在途实验。'
    '下一步围绕动画GPU提交到验证完成的必等边界检查实际命令、上传及回读/数值检查的重复量，优先减少每Tick重复准备或交接；'
    '保持原验证与失败退休、主帧屏障和RAF发布，不把首次观察就绪时长直接称作纯GPU执行时间。新机制须先冻结失败与失效边界，再实测普通窗口及输入收益。'
    '当前原生提交约60Hz，成功绘制仍约48次/秒、间隔P95 33.4ms；完整帧、多档位/DPI/Player/长期资格尚未完成，N08-02验收全部NOT_RUN。'
    '原生自主普通入口本次人工无闪烁已收讫，CPU候选窗口人工反馈另行待收；音频听音和管理员堆采样仍按原边界待验收。'
)
record=dict(identity='n08-cpu-preparation-progress/1',status='CPU_PREPARATION_WINDOW_BENEFIT_REJECTED_PRODUCTION_UNCHANGED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',productionChanged=False,
    gates=gates,analysis=analysis,observation=observation,summary=summary,next=remaining,hashes=hashes,planSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(result=str(path),bindings=len(hashes))))
