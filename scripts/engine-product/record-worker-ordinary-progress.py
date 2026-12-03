"""Bind ordinary integration/lifecycle evidence and the rejected measured candidate."""
from pathlib import Path
import datetime, hashlib, importlib.util, json, shutil, sys, tempfile
module_spec = importlib.util.spec_from_file_location('worker_measurement', Path(__file__).with_name('analyze-worker-ordinary.py'))
module = importlib.util.module_from_spec(module_spec); module_spec.loader.exec_module(module)
measure = module.measure
root = Path.cwd(); base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()

if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    p = Path(sys.argv[2]).resolve(); r = read(p)
    for file, h in r['hashes'].items(): assert sha(file) == h, file
    text = (base/'worker-ordinary-planning.log').read_text(encoding='utf-8-sig')
    plan = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status'] == 'PASS_PLAN_AND_ISOLATION' and (plan['tasks'], plan['acceptance'], plan['accepted']) == (27, 81, 20)
    p2 = base/'worker-ordinary-final-verification.json'; assert not p2.exists()
    p2.write_text(json.dumps(dict(identity='n08-worker-ordinary-final/1', status=r['status'], progress=str(p), progressSha256=sha(p),
        verifiedBindings=len(r['hashes']), summary=r['summary'], next=r['next'], planning=plan, ordinaryAdopted=False, qualification='NOT_RUN'), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(p2), bindings=len(r['hashes'])))); sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='worker-ordinary-progress-', dir=base)); aliases = {}; snapshots = []
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md', 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        p = root/prefix/name
        if p.exists():
            q = out/'before'/prefix/name; q.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p,q)
            aliases[str(p.resolve())] = q; snapshots.append(dict(source=str(p), snapshot=str(q), sha256=sha(q)))
hashes = {}
def bind(p, expected=None):
    p = Path(p).resolve(); p = aliases.get(str(p), p); key = str(p)
    if key not in hashes: hashes[key] = sha(p)
    assert expected is None or hashes[key] == expected, key
    return p
def bound(p): return read(bind(p))
def verify(entries):
    for p, h in entries.items(): bind(p, h)

bind(__file__); bind(root/'scripts/engine-product/analyze-worker-ordinary.py')
prior = bound(base/'worker-ack-final-verification.json'); bind(prior['progress'], prior['progressSha256'])
contract = bound(root/'docs/development/contracts/N08-WORKER-ORDINARY-EARLY-PREPARATION.json')
for row in contract['sources']:
    bind(row['snapshot'], row['sha256'])
    if Path(row['path']).name in ['EngineViewport.tsx', 'webgl3d-renderer.ts', 'viewport-render.worker.ts', 'viewport-worker-client.ts']: bind(row['path'], row['sha256'])
manifest = bound(base/'worker-ordinary-candidate-jh2MOB/manifest.json'); bind(manifest['candidate'], manifest['sha256']); verify(manifest['hashes'])
gates = []
for rel in ['worker-ordinary-lifecycle/run-5zHlbh', 'worker-ack-channel/run-dMIxLO', 'worker-ack-mixed/run-KGLzP9',
            'render-worker-picture-lifecycle/run-JQZoiw', 'worker-ordinary-profile-window/run-0Z2jHI', 'worker-ordinary-profile-window/run-qPLbx4']:
    p = bind(root/'artifacts/engine-functional/N08'/rel/'result.json'); g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 1 and g['cases'][0]['status'] == 'PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']); verify(g['artifactHashes']); gates.append(dict(path=str(p), details=g['cases'][0]['details']))
ordinary = gates[0]['details']; assert len(ordinary['samples']) == 3 and len(ordinary['boundaries']['rows']) == 6
assert len(ordinary['release']['workerLifetimes']) == 12
for r in ordinary['release']['workerLifetimes']:
    if r['phase'] == 'retired': assert not r['forced'] and r['reply']['owned'] == r['reply']['resources']['bytes'] == r['reply']['images']['bytes'] == 0
private = gates[1]['details']; assert len(private['cases']) == 10 and private['pending'] == 0
for r in private['cases']:
    assert r['diagnostics']['owned'] == 0
    if r['name'].startswith('revision-'): assert r['frames'] == 1 and r['diagnostics']['earlyFences'] == 0
mixed = gates[2]['details']; assert len(mixed['rows']) == 3 and all(r['allPixelsEqual'] and r['observedSnapshotRetained'] for r in mixed['rows'])
assert mixed['textureDifferences'] > 0 and not mixed['retired']['forced'] and len(gates[3]['details']['cases']) == 13
analysis = bound(base/'worker-ordinary-analysis.json'); verify(analysis['hashes'])
paths = [base/'studio-engine-profile-prepared-BUaF6p/capture-xLh77t/result.json', base/'studio-engine-profile-prepared-W4PAnN/capture-Efs59A/result.json']
raw = [bound(p) for p in paths]; result = measure(*raw)
for k,v in result.items(): assert analysis[k] == v, k
assert analysis['decision'] == 'REJECT_ORDINARY_THROUGHPUT_REGRESSION' and len(analysis['negativeControls']) == 8
assert analysis['inputQualification'] == 'NOT_RUN_WINDOW_BENEFIT_REJECTED'
for name in ['worker-ordinary-lint-final.json', 'worker-ordinary-candidate-lint-context.json']:
    lint = bound(base/name); assert not lint['diagnostics'] and lint['number_of_rules'] == 208
assert bound(base/'worker-ordinary-lint-final.json')['number_of_files'] == 11
assert bound(base/'worker-ordinary-candidate-lint-context.json')['number_of_files'] == 1
types = bound(base/'worker-ordinary-types-final.log'); assert types['status'] == 'PASS' and types['sha256'] == manifest['sha256']
bind(root/'scripts/engine-product/check-worker-ordinary-types.mjs')
for p in (base/'worker-ordinary-candidate-jh2MOB').glob('*.lint*.tsx*'): bind(p)
# All setup/lint diagnostics remain visible. The initial fixture failure was an
# escaped Windows path in the test adapter, not a runtime or performance trial.
failure = bound(root/'artifacts/engine-functional/N08/worker-ordinary-entry/run-LKlngG/result.json')
assert failure['status'] == 'FAIL' and len(failure['failures']) == 1; verify(failure['artifactHashes'])
logs = ['worker-ordinary-entry.log', 'worker-ordinary-entry-fixed.log', 'worker-ordinary-lifecycle.log', 'worker-ordinary-types.log', 'worker-ordinary-types-fixed.log',
        'worker-ordinary-lint.json', 'worker-ordinary-candidate-lint.json', 'worker-ordinary-candidate-lint-fixed.json', 'worker-ordinary-candidate-lint-final.json',
        'worker-ordinary-prepare.log', 'worker-ordinary-build-A.log', 'worker-ordinary-build-B.log', 'worker-ordinary-window-A.log', 'worker-ordinary-window-B.log',
        'worker-ordinary-private-channel.log', 'worker-ordinary-private-mixed.log', 'worker-ordinary-private-lifecycle.log']
for name in logs: bind(base/name)
summary = (
    '补齐Worker私有view的有界inputPresentationRevision与新提交输入替换旧候选语义，实际非法类型/空值/超长标记在帧准入前失败。'
    '隔离EngineViewport接线通过逐项重放校验保留当前全部直接入口变更，启用before-host-ack/1且保持RAF调度，未恢复旧任务时钟。'
    '真实普通入口三帧与12稳定信封、六种缩放/可见性/来源版本/代次/设备丢失UI重试/卸载重挂边界通过，六个Worker均正常退休且GL资源归零；'
    '当前源10项私有通道、三帧六视图混合纹理整帧对照及原13项位图生命周期通过。完整候选类型检查、11源文件与1候选上下文lint通过，测试适配路径/类型配置与lint作用域诊断保留。'
    '同1198对象/32角色/原生自主Tick的完整Studio A/B各4200成功绘制：测量段有效回调47.6825613→28.0303319次/秒，退化41.2147%，未达冻结至少5%收益门槛，明确拒绝普通入口采用；'
    '绘制间隔P95由33.4→66.2ms，原生提交仍60.000338/59.999306Hz。候选主线程回调P95约0.2ms不包含Worker渲染，不能当整帧耗时改善。'
    '两侧暂停保持、停止音频/Worker资源回收、关闭项目与11进程退休及各12破坏负控通过，汇总8项负控通过。'
    '没有重采寻求有利结果，输入ABBA因窗口收益失败保持NOT_RUN；默认EngineViewport与主GPU呈现代码哈希保持，候选只存在隔离artifact。'
)
remaining = (
    '提前准备虽能在主线程回执前启动真实动画GPU事务，但完整普通Worker仍显著低于直接路径；不能继续把更短的主线程回调或私有像素PASS当性能提升。'
    '下一步使用有界、独立于资格窗口的时间戳跟踪，细分普通Worker接收/准备开始与完成/绘制/位图发送/主线程接收/RAF发布/ACK返回，'
    '确认提前额度的实际使用率、在哪个边界错过刷新周期，以及ACK限制究竟保护了哪些仍在使用的资源。'
    '先测出交接瓶颈，再决定是否需要改变图像所有权或显示交接结构；不直接重跑已拒绝的任务时钟、更多轮询、双GPU在途或同一提前准备候选。'
    '保留当前不闪烁的生产呈现与校验/失败退休；本轮没有新的输入延迟值，先前P95上界93.1146ms仍有效于原范围。'
    '新候选人工整窗闪烁问题已询问但尚无答复，静态截图不能证明无闪烁；候选项目/内容实际换代、拾取/HUD完整验证也未完成，不因私有生命周期通过而扩大声明。'
    '完整帧/Player/多DPI/长期资格和N08-02验收仍NOT_RUN，听音及管理员堆暂缓边界保持。'
)
record = dict(identity='n08-worker-ordinary-progress/1', status='ORDINARY_WORKER_CANDIDATE_REJECTED_THROUGHPUT_REGRESSION', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    ordinaryAdopted=False, qualification='NOT_RUN', gates=gates, decision=analysis, candidateManifest=manifest, summary=summary, next=remaining, hashes=hashes, planSnapshots=snapshots)
p = out/'result.json'; p.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'; plan = read(plan_path); task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(p.relative_to(root).as_posix()); task['implementation']['completed'].append(summary); task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(p), bindings=len(hashes))))
