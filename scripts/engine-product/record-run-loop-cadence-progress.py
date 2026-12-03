"""Current autonomous-owner render waits; no product optimization claim."""
from pathlib import Path
import datetime,hashlib,json,shutil,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if len(sys.argv)==3 and sys.argv[1]=='verify':
    p=Path(sys.argv[2]).resolve();r=read(p)
    for file,h in r['hashes'].items():assert sha(file)==h,file
    text=(base/'run-loop-cadence-planning.log').read_text(encoding='utf-8-sig')
    plan=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status']=='PASS_PLAN_AND_ISOLATION' and (plan['tasks'],plan['acceptance'],plan['accepted'])==(27,81,20)
    out=base/'run-loop-cadence-final-verification.json';assert not out.exists()
    out.write_text(json.dumps(dict(identity='n08-run-loop-cadence-final/1',status=r['status'],progress=str(p),progressSha256=sha(p),
        verifiedBindings=len(r['hashes']),summary=r['summary'],next=r['next'],planning=plan,qualification='NOT_RUN'),ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(out),bindings=len(r['hashes']))));sys.exit(0)
out=Path(tempfile.mkdtemp(prefix='run-loop-cadence-progress-',dir=base));aliases={};snapshots=[]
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
previous=bound(base/'run-loop-ordinary-final-verification.json');bind(previous['progress'],previous['progressSha256'])
contract=bound(root/'docs/development/contracts/N08-RUN-LOOP-CADENCE.json');verify(contract['sourceHashes'])
repair=bound(root/'docs/development/contracts/N08-RUN-LOOP-CADENCE-OWNERS.json');verify(repair['hashes'])
gatepath=root/'artifacts/engine-functional/N08/run-loop-cadence/run-KnXF8f/result.json';gate=bound(gatepath)
assert gate['status']=='PASS' and len(gate['cases'])==1 and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
verify(gate['hashes']);verify(gate.get('artifactHashes',{}))
folder=base/'studio-engine-profile-prepared-ZK0a2i/capture-GRdSgB';raw=bound(folder/'result.json')
assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=11,alive=[])
assert len(raw['negativeControls'])==12 and raw['measurement']['drawCallbacks']==4200 and raw['ledger']['report']['status']=='COMPLETE'
assert len(raw['runningProcesses']['nativeIdentities'])==1 and '--run-loop' in raw['runningProcesses']['nativeIdentities'][0]['args']
assert raw['glAttributes']['preserveDrawingBuffer'] and not raw['glAttributes']['desynchronized']
seal=bound(folder/'cadence-passive-result.json');assert seal['scalar']['frames']==256 and seal['scalar']['overflow']==0
passive=bound(folder/'cadence-passive-analysis.json');verify(passive['hashes']);assert len(passive['negativeControls'])==8
owners=bound(folder/'run-loop-cadence-owners-analysis.json');verify(owners['hashes']);assert len(owners['negativeControls'])==10 and owners['incompleteBoundaryControl']
assert owners['submissions']==52 and owners['completed']==51 and len(owners['incomplete'])==1
assert owners['readinessOwners']=={'same-callback':50,'earlier-callback':2}
assert passive['fences']['counts']=={'previous-main-frame-pending':1,'animation-output-pending':43,'new-animation-output-submitted':8,'unclassified':0}
assert passive['longGaps']==passive['longWithPending']==51
for name in ['run-loop-cadence-build.log','run-loop-cadence-window.log','run-loop-cadence-analysis.log',
    'run-loop-cadence-submission.log','run-loop-cadence-owners.log','run-loop-cadence-owners-2.log']:bind(base/name)
for file in (base/'run-loop-cadence-owners-before-fix-90986ce1').iterdir():bind(file)
summary=(
    '在当前自主原生普通入口复测原256RAF被动诊断，未增加轮询/定时器/浏览器跟踪/GPU查询，生产源码不变。'
    '同1198对象/32角色完整4200draw与12负控、5397原生提交及11进程正常退出通过；平均59.99893Hz，模拟P95 4.5706ms，绘制间隔P95 33.4ms。'
    '4.4215秒诊断内204成功/52待完成；52分为1上一主帧等待、43动画输出等待、8新动画提交、0未知。51个>25ms成功绘制间隔均包含待完成回调。'
    '52动画提交分属10首任务/34第二4ms任务/8RAF；回调开始到提交平均7.90577ms/P95 10.6ms，'
    '50同回调主帧getError平均1.022ms；扣除该已观测区间后其余回调墙钟平均6.92308ms，不能称纯CPU、GC或驱动执行。'
    '51完整动画fence首次观察就绪平均7.68431ms/P95 13.9ms；1结束边界未完成保留，不编造完成时间。'
    '原归属分析器要求主帧同回调完成且所有动画都完成的假设失败保留；同数据修正跨回调关联并增加实际draw-success与main-fence角色交叉验证，'
    '保留首次角色负控未拒绝的分析器失败；最终8被动负控、10归属负控及1未完成边界控制通过。'
    '不重复已拒绝的三次轮询、求逆/有限值扫描、状态查询前移或双GPU在途试验；本轮无新增输入延迟、物理呈现或人工闪烁验收。'
)
remaining=(
    '当前自主普通入口的待完成重点是动画输出：先冻结并实现仅限已拥有且不可变资源/快照的CPU准备候选，'
    '检查请求构造、palette与bounds哪些可在上一主帧GPU完成前准备，按真实身份复用给后续事务，避免新增全世界重复工作。'
    '保持GPU上传/回读/数值校验和主帧屏障原顺序，所有可见绘制仍仅RAF；提前阶段失败须在原验证边界报告，取消/换代不能发布旧候选。'
    '先验证隔离、失败顺序、版本失效、内存上界与真实使用计数，再用预定普通窗口/输入对照决定采用；未证明收益前不切换生产。'
    '当前8ms准备墙钟不是纯CPU成本，1.022ms getError和GPU首次观察就绪也不构成完整驱动归因；不重复历史失败微优化。'
    '仍需完整帧、多档位/DPI/Player/长期资格；N08-02全部验收NOT_RUN，保留音频听音、管理员堆采样及本轮人工无闪烁待验收。'
)
record=dict(identity='n08-run-loop-cadence-progress/1',status='AUTONOMOUS_ORDINARY_ANIMATION_WAIT_AND_SUBMISSION_BOUNDARIES_MEASURED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',productionChanged=False,
    gate=str(gatepath),raw=str(folder/'result.json'),passive=passive,owners=owners,measurement=raw['measurement'],
    summary=summary,next=remaining,hashes=hashes,planSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(result=str(path),bindings=len(hashes))))
