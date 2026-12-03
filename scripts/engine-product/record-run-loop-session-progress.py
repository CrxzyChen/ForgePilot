"""Record private session integration; ordinary entry and qualification stay pending."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

root = Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache = {}
def sha(path):
    p = Path(path).resolve()
    key = (str(p), p.stat().st_size, p.stat().st_mtime_ns)
    if key not in cache:
        cache[key] = hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve()
    r = read(path)
    for p, h in r['hashes'].items():
        assert sha(p) == h, p
    text = (base/'run-loop-session-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    target = base/'run-loop-session-final-verification.json'
    assert not target.exists()
    final = dict(identity='n08-run-loop-session-final/1', status=r['status'], progress=str(path),
        progressSha256=sha(path), verifiedBindings=len(r['hashes']), privateRuntime=r['privateRuntime'],
        currentRuntime=r['currentRuntime'], ordinaryAdopted=False, qualification='NOT_RUN', mixed=r['mixed'],
        gates=r['gates'], planning=planning, currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'), next=r['next'])
    target.write_text(json.dumps(final, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(target), bindings=len(r['hashes']))))
    sys.exit(0)

hashes = {}
def bind(path):
    p = Path(path).resolve()
    hashes[str(p)] = sha(p)
    return p
def bound(path):
    return read(bind(path))
def verify(entries):
    for p, h in entries.items():
        assert sha(p) == h, p
        bind(p)
def gate(path, count, failures=0):
    p = bind(path)
    g = read(p)
    assert g['status'] == ('FAIL' if failures else 'PASS')
    assert len(g['cases']) == count and len(g['failures']) == failures
    assert sum(c['status'] == 'PASS' for c in g['cases']) == count-failures
    assert not g['skips'] and not g.get('changedInputs', [])
    for original, h in g['hashes'].items():
        target = p.parent/g['sourceSnapshots'][original] if original in g.get('sourceSnapshots', {}) else Path(original)
        assert sha(target) == h, original
        bind(target)
    verify(g.get('artifactHashes', {}))
    return g

bind(__file__)
contract = bound(root/'docs/development/contracts/N08-RUN-LOOP-SESSION-ADMISSION.json')
for s in contract['snapshots']:
    assert sha(s['snapshot']) == s['sha256']
    bind(s['snapshot'])
verify(contract['evidence'])
previous = bound(base/'native-run-loop-final-verification.json')
assert sha(previous['progress']) == previous['progressSha256']
bind(previous['progress'])
for key in ['privateRuntime', 'currentRuntime']:
    assert sha(previous[key]['path']) == previous[key]['sha256']
    bind(previous[key]['path'])
built = bound(base/'native-run-loop-build-fq2pz_fe/result.json')
assert built['status'] == 'PASS' and not built['changedInputs']
verify(built['hashes']); verify(built['binaries'])
gates = {}
for key, rel, count, failures in [
    ('first-session', 'N08/run-loop-session-admission/run-piqCd6', 6, 2),
    ('second-session', 'N08/run-loop-session-admission/run-5bOAvC', 6, 0),
    ('session', 'N08/run-loop-session-admission/run-XWdCFj', 8, 0),
    ('session-client', 'N08/run-loop-session-client/run-fICmIF', 5, 0),
    ('transport', 'N08/native-run-loop-client/run-zEVIEz', 7, 0),
    ('existing-pose', 'N08/binary-pose-delivery/run-o9ZNBw', 4, 0),
]:
    p = root/'artifacts/engine-functional'/rel/'result.json'
    g = gate(p, count, failures)
    gates[key] = dict(path=str(p), cases=count, failures=failures)
    if key == 'session':
        mixed = g['cases'][-1]['details']
        assert (mixed['actors'], mixed['objects'], mixed['warmup'], mixed['measured']) == (32, 1198, 120, 480)
        assert mixed['total'] >= 600 and mixed['work']['requests'] < 50
        assert not mixed['ordinaryAdopted'] and mixed['qualification'] == 'NOT_RUN'
architecture_path = root/'artifacts/r10-architecture/P68-01/run-eeSmXO/result.json'
gate(architecture_path, 4)
gates['architecture'] = dict(path=str(architecture_path), cases=4, failures=0)
lint = bound(base/'run-loop-session-oxlint-confirmed.json')
assert lint['exitCode'] == 0 and not lint['output']['diagnostics'] and lint['output']['number_of_files'] == 8
typecheck = bind(base/'run-loop-session-typecheck-verified.log').read_text(encoding='utf-8-sig')
assert 'tsc --noEmit' in typecheck and 'error TS' not in typecheck
for name in ['run-loop-session-smoke.log', 'run-loop-session-smoke-diagnostic.log',
             'run-loop-session-wire-diagnostic.log', 'run-loop-session-smoke-fixed.log']:
    bind(base/name)

summary = (
    '显式 native-run-loop/1 已接入既有 NativeProjectSession，共用完整回执/世界差量/姿态准入，信用只在准入完成后返回。'
    '新增有界64提交/64MiB单消费者；输入保留原生实际Tick与独立源值；暂停绕过等待读取并排空确认边界，关闭排空并回收进程。'
    '8项真实会话、5项有界客户端、7项传输、4项旧姿态回归、4项架构检查通过，类型检查及8文件lint通过。'
    '覆盖20Tick完整渲染/物理状态一致、真实输入重放一致、暂停/关闭竞争、物理恢复、损坏姿态、进程退出、已知游戏脚本失败；'
    '捕获冷帧保留原始负零/数字字节，控制回执畸形失败关闭。'
    f"同1198对象/32角色通过完整会话准入600Tick（120热身/480测量）：平均{mixed['meanHz']:.6f}Hz，"
    f"提交间隔P95 {mixed['nativeGapMs']['p95']:.4f}ms/max {mixed['nativeGapMs']['max']:.4f}ms，"
    f"原生模拟P95 {mixed['simulationMs']['p95']:.4f}ms；600Tick仅{mixed['work']['requests']}条控制/累计信用消息。"
    '首轮4/6的身份比较及物理检查点测试错误保留，按实际合同修正并保留完整状态相等断言；首次多传tick控制字段导致原生拒绝的诊断保留。'
    '此为私有会话集成，普通Studio/Player尚未切换，无新窗口或输入延迟资格；用户无闪烁反馈记录为此前所见候选，呈现设置不变。'
)
remaining = (
    '继续把已验证 NativeProjectSession 自主提交流接到现有 NativeSessionHost/session Worker/control Worker普通入口；'
    '保留父宿主进程句柄、有界展示和可靠音频/UI交付，避免消费者的下一次请求成为原生Tick必等条件。'
    '审计/录制按原生实际Tick记账，暂停/停止排空提交，恢复/切场景显式处理旧输入，复用宿主持久化I/O与失败处理。'
    '尚需这些上层集成及普通入口生命周期、4200draw、120input和长期资格；当前普通运行保持7e6485a6及不闪烁配置。'
    'N08-02保持IMPLEMENTING、全部验收NOT_RUN；N06实际听音、N08管理员堆采样、Player资格仍待验收。'
)
out = Path(tempfile.mkdtemp(prefix='run-loop-session-progress-', dir=base))
snapshots = []
for parent in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p = root/parent/name
        if p.exists():
            q = out/'before'/parent/name; q.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p, q)
            snapshots.append(dict(original=str(p), snapshot=str(q), sha256=sha(q)))
r = dict(identity='n08-run-loop-session-progress/1', status='PRIVATE_SESSION_ADMISSION_VERIFIED_ORDINARY_INTEGRATION_PENDING',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), hashes=hashes, gates=gates, mixed=mixed,
    privateRuntime=previous['privateRuntime'], currentRuntime=previous['currentRuntime'], ordinaryAdopted=False,
    qualification='NOT_RUN', summary=summary, next=remaining, planSnapshots=snapshots)
path = out/'result.json';path.write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json';plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), bindings=len(hashes))))
