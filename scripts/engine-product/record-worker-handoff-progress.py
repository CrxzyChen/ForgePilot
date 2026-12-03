"""Preserve a diagnostic trace and its actual waiting boundaries, without adoption."""
from pathlib import Path
import datetime,hashlib,importlib.util,json,shutil,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if len(sys.argv)==3 and sys.argv[1]=='verify':
    p=Path(sys.argv[2]).resolve();r=read(p)
    for file,h in r['hashes'].items():assert sha(file)==h,file
    text=(base/'worker-handoff-planning.log').read_text(encoding='utf-8-sig');plan=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status']=='PASS_PLAN_AND_ISOLATION' and (plan['tasks'],plan['acceptance'],plan['accepted'])==(27,81,20)
    final=base/'worker-handoff-final-verification.json';assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-worker-handoff-final/1',status=r['status'],progress=str(p),progressSha256=sha(p),verifiedBindings=len(r['hashes']),summary=r['summary'],next=r['next'],planning=plan,qualification='DIAGNOSTIC_ONLY',ordinaryAdopted=False),ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(dict(result=str(final),bindings=len(r['hashes']))));sys.exit(0)
out=Path(tempfile.mkdtemp(prefix='worker-handoff-progress-',dir=base));aliases={};snapshots=[];hashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-CHECKLIST.md','ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/prefix/name
        if p.exists():
            q=out/'before'/prefix/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q);aliases[str(p.resolve())]=q;snapshots.append(dict(source=str(p),snapshot=str(q),sha256=sha(q)))
def bind(p,expected=None):
    p=Path(p).resolve();p=aliases.get(str(p),p);key=str(p)
    if key not in hashes:hashes[key]=sha(p)
    assert expected is None or hashes[key]==expected,key
    return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():bind(p,h)
bind(__file__)
prior=bound(base/'worker-ordinary-final-verification.json');bind(prior['progress'],prior['progressSha256'])
contract=bound(root/'docs/development/contracts/N08-WORKER-HANDOFF-TIMELINE.json')
held=bound(root/'docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json')
assert held['qualification']=='NOT_IMPLEMENTED' and not held['ordinaryAdopted']
for row in held['sources']:
    p=bind(row['path'],row['sha256']);q=out/'sources'/p.name;q.parent.mkdir(exist_ok=True);shutil.copyfile(p,q);bind(q,row['sha256']);snapshots.append(dict(source=str(p),snapshot=str(q),sha256=row['sha256']))
for row in contract['sources']:bind(row['path'],row['sha256'])
gatepath=bind(root/'artifacts/engine-functional/N08/worker-handoff-timeline/run-ngQR14/result.json');gate=read(gatepath)
assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
verify(gate['hashes']);verify(gate['artifactHashes'])
analysis=bound(base/'worker-handoff-analysis.json');verify(analysis['hashes'])
raw=bound(base/'studio-engine-profile-prepared-ckyEVS/capture-y8CROc/result.json')
assert raw['retirement']==dict(checked=11,alive=[]) and raw['exit']==dict(code=0,signal=None)
module_spec=importlib.util.spec_from_file_location('handoff_analysis',root/'scripts/engine-product/analyze-worker-handoff.py');module=importlib.util.module_from_spec(module_spec);module_spec.loader.exec_module(module)
recomputed=module.analyze(raw)
for k,v in recomputed.items():assert analysis[k]==v,k
assert analysis['samples']==300 and analysis['earlyPreparationFrames']==300 and analysis['readyBeforeAckFrames']==202 and analysis['workerRafBlockedByAckFrames']==300
assert analysis['hostEvents']==2368 and analysis['workerEvents']==5673 and len(analysis['negativeControls'])==6
assert analysis['statistics']['prepareToReadyMs']['samples']==216
lint=bound(base/'worker-handoff-lint.json');assert not lint['diagnostics'] and lint['number_of_files']==3 and lint['number_of_rules']==208
for name in ['worker-handoff-build.log','worker-handoff-capture.log','worker-handoff-analysis.log','worker-handoff-analysis-missing-ready.log','worker-handoff-analyzer-before-optional-ready.py']:bind(base/name)
summary=(
    '对已拒绝的普通Worker候选增加独立有界时间线，固定观察位图serial600–901并分析601–900，主线程2368事件/Worker5673事件均未溢出；'
    '每realm固定786432字节缓冲，结束/退休后一次导出，没有逐帧诊断IPC、附加GPU轮询或调度变更。原普通窗口4200绘制、暂停/停止/关闭、11进程退休和12负控均通过，分析6项破坏负控通过。'
    '300连续周期平均34.0547ms，可核对分段为Worker→主线程0.2392、主线程RAF等待11.8717、主线程发布0.2040、ACK返回/准入1.0274、ACK→最终绘制15.4733、最终绘制/导出5.2390ms。'
    '所有300帧都使用回执前准备且Worker RAF都遇到回执阻挡；202帧已在ACK前准备好。216帧在准备任务中观察到ready，其余84帧由RAF完成准备，未伪造缺失时间戳。'
    '主线程接收→RAF发布中位12.30ms，ACK→最终绘制中位15.50ms；位图导出平均0.013ms/P950.1001ms，消息发送→主线程平均0.2389ms/P951.0ms，主要新增交接等待不是位图复制。'
    '准备同步服务平均5.8937ms、绘制同步服务5.3207ms可能含原生/驱动等待，且与ACK阶段重叠，不得当纯GPU/CPU耗时或把区间相加成可节省时间。'
    '本诊断不替代先前无诊断A/B退化41.2147%的拒绝结论；生产源哈希未变，未重新输入验收或采用候选。'
)
remaining=(
    '下一步按新冻结N08-WORKER-HELD-BACKBUFFER.json实现显式draw-before-host-ack私有候选：已有提前额度允许在正常Worker RAF中完成一个后继后台画面，ACK前不转移该画面；'
    'ACK释放前一张位图后，仅转移已绘制的持有画面，无需再等Worker RAF。主线程仍一次只收一张位图，并只在其RAF发布位图和匹配overlay。'
    '严格限制一张已转移位图+一张持有后台画面，不在任务中绘制，不覆盖未转移后台画面，不引入第二GPU动画事务或额外轮询，保留main fence、输入替换、所有准入校验和失败退休。'
    '先用真实控制器验证旧位图在后台绘制期间像素不变、首帧/后继整帧对照、ACK无新增RAF即转移、持有时取消/设备丢失/错序/重复ACK/资源换代及内存计费，再接当前普通入口生命周期与冻结A/B/输入ABBA。'
    '这是改变已测得ACK对后继绘制的前置条件，不能简化成重跑已拒绝的任务时钟或双GPU在途；当前仅冻结，NOT_IMPLEMENTED。'
    '默认生产保持不闪烁的直接路径，输入P95上界93.1146ms仍是此前范围内结果；完整帧/Player/多DPI/长期与N08-02验收NOT_RUN，听音/管理员堆暂缓不变。'
)
record=dict(identity='n08-worker-handoff-progress/1',status='DIAGNOSTIC_IDENTIFIED_SERIAL_RAF_HANDOFF_WAIT',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    qualification='DIAGNOSTIC_ONLY',ordinaryAdopted=False,gate=str(gatepath),analysis=analysis,summary=summary,next=remaining,hashes=hashes,sourceAndPlanSnapshots=snapshots)
p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(p.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(p),bindings=len(hashes))))
