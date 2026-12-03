"""Bind actual Worker streaming and process ownership without claiming ordinary adoption."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(path):
    p=Path(path).resolve();key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();r=read(path)
    for p,h in r['hashes'].items():assert sha(p)==h,p
    text=(base/'run-loop-worker-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    target=base/'run-loop-worker-final-verification.json';assert not target.exists()
    final=dict(identity='n08-run-loop-worker-final/1',status=r['status'],progress=str(path),progressSha256=sha(path),
        verifiedBindings=len(r['hashes']),privateRuntime=r['privateRuntime'],currentRuntime=r['currentRuntime'],
        ordinaryAdopted=False,qualification='NOT_RUN',mixed=r['mixed'],gates=r['gates'],planning=planning,
        currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),next=r['next'])
    target.write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(r['hashes']))));sys.exit(0)

hashes={}
def bind(path):
    p=Path(path).resolve();hashes[str(p)]=sha(p);return p
def bound(path):return read(bind(path))
def verify(entries):
    for p,h in entries.items():assert sha(p)==h,p;bind(p)
def gate(path,count,failures=0):
    p=bind(path);g=read(p)
    assert g['status']==('FAIL' if failures else 'PASS')
    assert len(g['cases'])==count and len(g['failures'])==failures
    assert sum(c['status']=='PASS' for c in g['cases'])==count-failures
    assert not g['skips'] and not g.get('changedInputs',[])
    for original,h in g['hashes'].items():
        target=p.parent/g['sourceSnapshots'][original] if original in g.get('sourceSnapshots',{}) else Path(original)
        assert sha(target)==h,original;bind(target)
    verify(g.get('artifactHashes',{}));return g

bind(__file__)
for name in ['N08-RUN-LOOP-WORKER-DELIVERY.json','N08-RUN-LOOP-WORKER-PIPES.json']:
    c=bound(root/'docs/development/contracts'/name)
    for s in c['snapshots']:assert sha(s['snapshot'])==s['sha256'];bind(s['snapshot'])
    if 'failure' in c:
        f=c['failure'];assert sha(f['log'])==f['sha256'];bind(f['log'])
previous=bound(base/'run-loop-session-final-verification.json')
assert sha(previous['progress'])==previous['progressSha256'];bind(previous['progress'])
for key in ['privateRuntime','currentRuntime']:
    assert sha(previous[key]['path'])==previous[key]['sha256'];bind(previous[key]['path'])
built=bound(base/'native-run-loop-build-fq2pz_fe/result.json');assert built['status']=='PASS' and not built['changedInputs']
verify(built['hashes']);verify(built['binaries'])
gates={}
for key,rel,count,failures in [
    ('first-worker','run-loop-worker/run-Uvowgv',7,1),
    ('second-worker','run-loop-worker/run-TmvEOz',7,1),
    ('worker','run-loop-worker/run-aLxwvz',7,0),
    ('pipes','worker-stdio/run-ZwEFBa',7,0),
    ('delivery','run-loop-delivery/run-HcLV4N',3,0),
]:
    p=root/'artifacts/engine-functional/N08'/rel/'result.json';g=gate(p,count,failures)
    gates[key]=dict(path=str(p),cases=count,failures=failures)
    if key=='worker':
        mixed=g['cases'][-1]['details']
        assert (mixed['actors'],mixed['objects'],mixed['warmup'],mixed['measured'])==(32,1198,120,480)
        assert mixed['total']>=600 and mixed['nativeRequests']<50 and mixed['parentTickPullRequests']==0
        assert not mixed['ordinaryAdopted'] and mixed['qualification']=='NOT_RUN'
        assert g['cases'][5]['details']['deliveredBeforeFailure']==64
architecture=root/'artifacts/r10-architecture/P68-01/run-q1QD0t/result.json';gate(architecture,4)
gates['architecture']=dict(path=str(architecture),cases=4,failures=0)
lint=bound(base/'run-loop-worker-oxlint-confirmed.json');assert lint['exitCode']==0 and not lint['output']['diagnostics'] and lint['output']['number_of_files']==9
text=bind(base/'run-loop-worker-typecheck-verified.log').read_text(encoding='utf-8-sig')
assert 'tsc --noEmit' in text and 'error TS' not in text
for name in ['run-loop-worker-separated-smoke.log','run-loop-worker-input-order.log']:bind(base/name)

summary=(
    'native-run-loop/1 已显式接入现有 Session Worker/NativeSessionHost：Worker主动推送完整准入后的提交、画面/音频/UI，'
    '父宿主每16条返回累计信用，无逐Tick拉取请求，控制/输入/暂停仍独立交接。交付64条/64MiB、单条4MiB、5s超时，'
    '接收者抛错/异步消费者/信用超限或超时均失败退休，不丢弃后继续；父宿主持有真实原生句柄。'
    '修复Windows自主读写线程在旧共用同步管道句柄下的启动超时：显式native-worker-pipes/2使用独立stdin/stdout/stderr，'
    '沿用有界启动、字节计数和回收；原请求回复模式保留v1。真实挂起输入读取时仍能输出，取消及部分打开失败全部回收。'
    '7项Worker集成、7项管道（含原5项）、3项信用、4项架构检查、类型检查及9文件lint通过；'
    '包含12Tick完整画面/音频/UI等价、40输入实际Tick与接收先于应用、暂停/关闭竞争、编译Worker复用新世界、Worker强制退出、'
    '坏消费者和阻塞父宿主64条信用耗尽退出。首两轮6/7因控制回复重复推进展示观察编号而失败，修复重复记账后原相等断言通过；'
    '第二轮误落入未运行的非Windows分支的补丁同时修正，原失败源码/结果保留。'
    f"同1198对象/32角色600Tick（120热身/480测量）真实Worker+父宿主平均{mixed['meanHz']:.6f}Hz，"
    f"提交间隔P95 {mixed['nativeGapMs']['p95']:.4f}ms/max {mixed['nativeGapMs']['max']:.4f}ms，"
    f"原生模拟P95 {mixed['simulationMs']['p95']:.4f}ms，原生控制/信用{mixed['nativeRequests']}条、父宿主逐Tick拉取0。"
    '此非普通Studio窗口/输入资格；普通默认入口与不闪烁配置未切换，无新人工画面验收。'
)
remaining=(
    '将已验证的自主Session Worker提交流接入NativeStudioRuntime/control Worker普通入口：'
    '以原生实际Tick替代预封输入帧来更新输入审计/录制，保留物理释放保护、未确认失败与代际隔离；'
    '连续提交经新stream consumer发布，停止/暂停排空，冷保存/恢复/场景切换处理尚未应用的输入。'
    '补齐原生持久化暂停到既有宿主I/O分派/结果回送，保持失败会话与完整提交账本，再做普通入口生命周期、4200draw、120input及长期资格。'
    '当前普通运行仍7e6485a6、不闪烁呈现设置不改；N08-02保持IMPLEMENTING、全部验收NOT_RUN。'
    'N06实际听音、N08管理员堆采样及Player资格仍待验收。'
)
out=Path(tempfile.mkdtemp(prefix='run-loop-worker-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
r=dict(identity='n08-run-loop-worker-progress/1',status='PRIVATE_WORKER_STREAM_VERIFIED_CONTROLLER_INTEGRATION_PENDING',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),hashes=hashes,gates=gates,mixed=mixed,
    privateRuntime=previous['privateRuntime'],currentRuntime=previous['currentRuntime'],ordinaryAdopted=False,
    qualification='NOT_RUN',summary=summary,next=remaining,planSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
