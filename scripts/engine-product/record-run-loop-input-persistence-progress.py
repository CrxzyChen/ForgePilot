"""Bind native input/persistence boundaries without claiming controller adoption."""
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
    text=(base/'run-loop-input-persistence-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    target=base/'run-loop-input-persistence-final-verification.json';assert not target.exists()
    final=dict(identity='n08-run-loop-input-persistence-final/1',status=r['status'],progress=str(path),progressSha256=sha(path),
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
contract=bound(root/'docs/development/contracts/N08-RUN-LOOP-CONTROLLER.json')
originals={str(Path(s['source']).resolve()):s for s in contract['snapshots']}
for s in originals.values():assert sha(s['snapshot'])==s['sha256'];bind(s['snapshot'])
previous=bound(base/'run-loop-worker-final-verification.json')
assert sha(previous['progress'])==previous['progressSha256'];bind(previous['progress'])
assert sha(previous['currentRuntime']['path'])==previous['currentRuntime']['sha256'];bind(previous['currentRuntime']['path'])
built_path=base/'native-run-loop-build-cvar3hkh/result.json';built=bound(built_path)
assert built['status']=='PASS' and not built['changedInputs']
verify(built['hashes']);verify(built['binaries'])
for run,count in zip(built['runs'],[24,28,0]):
    assert run['status']=='PASS' and run['exit']==0 and len(run['cases'])==count
    assert all(s=='ok' for _,s in run['cases']);assert sha(run['log'])==run['logHash'];bind(run['log'])
private=next(p for p in built['binaries'] if p.endswith('game-runtime.exe'))
before=bound(root/'artifacts/r10-architecture/rust-regression/run-KfIGRY/result.json')
assert before['status']=='PASS' and not before['changedInputs']
assert all(r['exit']==0 and not r.get('error') for r in before['runs'])
assert all(r['status']=='PASS' for r in before['baselineCoverage'])
assert [sum(s['passed'] for s in r['summaries']) for r in before['runs'][:2]]==[636,444]
assert [sum(s['ignored'] for s in r['summaries']) for r in before['runs'][:2]]==[2,129]
for p,h in before['hashes'].items():
    target=Path(p).resolve()
    if sha(target)!=h:
        old=originals[str(target)];assert old['sha256']==h;target=Path(old['snapshot'])
    assert sha(target)==h;bind(target)
for r in before['runs']:bind(r['log'])

gates={}
for key,rel,count,failures in [
    ('initial-failure','run-loop-input-persistence/run-zPKi6D',12,2),
    ('input-persistence','run-loop-input-persistence/run-LfEY99',13,0),
    ('client','run-loop-session-client/run-SyZ7qO',7,0),
    ('worker','run-loop-worker/run-mHkvBJ',7,0),
    ('native','native-run-loop/run-t4KDWk',13,0),
    ('legacy-lifecycle','session-schedule-persistence-lifecycle/run-8PK7ae',6,0),
    ('legacy-native','session-schedule-native/run-6eU8Ru',4,0),
]:
    p=root/'artifacts/engine-functional/N08'/rel/'result.json';g=gate(p,count,failures)
    gates[key]=dict(path=str(p),cases=count,failures=failures)
    if key=='worker':
        mixed=g['cases'][-1]['details']
        assert (mixed['actors'],mixed['objects'],mixed['warmup'],mixed['measured'])==(32,1198,120,480)
        assert mixed['total']>=600 and mixed['nativeRequests']<50 and mixed['parentTickPullRequests']==0
        assert not mixed['ordinaryAdopted'] and mixed['qualification']=='NOT_RUN'
architecture=root/'artifacts/r10-architecture/P68-01/run-6czW2q/result.json';gate(architecture,4)
gates['architecture']=dict(path=str(architecture),cases=4,failures=0)
lint=bound(base/'run-loop-controller-oxlint-confirmed.json')
assert lint['exitCode']==0 and not lint['output']['diagnostics'] and lint['output']['number_of_files']==6
for p in lint['files']:bind(p)
text=bind(base/'run-loop-controller-typecheck-final.log').read_text(encoding='utf-8-sig')
assert 'tsc --noEmit' in text and 'error TS' not in text
observation=bound(base/'run-loop-controller-user-observation-20261021.json')
assert observation['answer']=='没有闪烁' and observation['qualification']=='USER_OBSERVATION_ONLY'
interrupted=bound(base/'run-loop-controller-input-persistence-interrupted.json')
assert interrupted['status']=='INCOMPLETE_HUNG'
for p in (root/'artifacts/engine-functional/N08/run-loop-input-persistence/run-vhiUsV/inputs').iterdir():bind(p)
for name in ['run-loop-controller-input-persistence-1.log','run-loop-controller-input-persistence-2.log',
             'run-loop-controller-input-persistence-3.log','run-loop-controller-input-persistence-4.log',
             'run-loop-controller-build.log','run-loop-controller-rust-before.log']:bind(base/name)

summary=(
    '自主原生输入增加可选target_tick：原生权威Tick验证64Tick窗口、每Tick256及安全整数；省略时选择最早可用Tick，'
    '按目标Tick稳定排序，未来输入不会堵住当前帧；普通256与释放256独立容量保留。Session/Worker/Host完整传递实际目标与释放身份。'
    '新增prepareRunLoop及native-run-loop-persistence/1：完整暂停排空后复用既有宿主存档分派；冷操作前明确取消原生未来输入，'
    '同世界保存/缺失/已知I/O失败后按原Tick重接纳并返回旧新token映射；载入/换场景则取消旧输入并更新Worker画面/元数据。'
    '无提交的恢复暂停同样校验已安装持久化协议；部分重接纳、坏回执或未知失败退休，停止抢先时不发起新存档写入，不声称撤销已完成I/O。'
    '13项真实输入/持久化检查含连续Worker自动暂停恢复、2D/3D物理保存及下一求解步相等、场景切换、未来输入、释放、重复分派、'
    '缺失/失败I/O、部分重接纳故障和存档/停止竞争通过；7项接纳负控、7项Worker、13项原生端、原有6项Studio生命周期及4项调度通过。'
    'Rust修改前636项引擎/444项Player通过，原131项忽略保留；新隔离构建24项会话及28项进程单测通过；类型/4项架构/6文件lint通过。'
    '保留首轮夹具未给空输入默认值导致停顿、直接测试客户端预准入失败未释放的诊断，以及第二轮10/12内置组件重复声明失败；'
    '修正测试夹具、有限等待和测试客户端回收后通过，未放松产品断言。'
    f"同1198对象/32角色600Tick复测平均{mixed['meanHz']:.6f}Hz，提交间隔P95 {mixed['nativeGapMs']['p95']:.4f}ms/"
    f"max {mixed['nativeGapMs']['max']:.4f}ms，模拟P95 {mixed['simulationMs']['p95']:.4f}ms，"
    f"原生控制/信用{mixed['nativeRequests']}条、父宿主逐Tick拉取0。"
    '新增用户回覆确认所问Worker架构窗口没有闪烁，仅属于原问题窗口观察；本轮未新开Studio窗口或改变呈现设置。'
    '候选5baae3f9仍为私有显式路径，普通入口保持7e6485a6；不能据私有测试宣称稳定60FPS、新输入延迟或Player资格。'
)
remaining=(
    '将已验证的自主Session Worker输入/持久化边界接入NativeStudioRuntime与runtime-owner普通控制器：'
    '用原生实际Tick更新审计和录制，按token映射接续同世界存档输入，世界替换取消旧审计并重同步物理状态；'
    '加入异步输入接纳和完整暂停/停止排空，复用原展示/UI/audio/成本采样，保留释放保护、未知失败、代际隔离。'
    '补齐手动检查点/存档/恢复与待应用输入的冷操作边界，再做普通入口生命周期、4200draw、120input及长期资格。'
    '本轮prepareRunLoop/serviceRunLoopPersistence已验证，可直接复用，不重复实现宿主I/O。普通默认与不闪烁呈现设置尚未切换；'
    'N08-02保持IMPLEMENTING、全部验收NOT_RUN；N06实际听音、N08管理员堆采样及Player资格仍待验收。'
)
out=Path(tempfile.mkdtemp(prefix='run-loop-input-persistence-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
r=dict(identity='n08-run-loop-input-persistence-progress/1',status='PRIVATE_INPUT_PERSISTENCE_VERIFIED_CONTROLLER_INTEGRATION_PENDING',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),hashes=hashes,gates=gates,mixed=mixed,
    privateRuntime=dict(path=private,sha256=built['binaries'][private]),currentRuntime=previous['currentRuntime'],ordinaryAdopted=False,
    qualification='NOT_RUN',summary=summary,next=remaining,planSnapshots=snapshots)
path=out/'result.json';path.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
