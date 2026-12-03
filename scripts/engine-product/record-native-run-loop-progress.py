"""Bind the explicit native port; this is not ordinary Studio adoption."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

root = Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache = {}
def sha(p):
    p = Path(p).resolve()
    key = (str(p), p.stat().st_size, p.stat().st_mtime_ns)
    if key not in cache:
        cache[key] = hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve()
    result = read(path)
    aliases = {(s['original'], s['sha256']): s['snapshot'] for s in result['planSnapshots']}
    for p, h in result['hashes'].items():
        assert sha(aliases.get((p, h), p)) == h, p
    text = (base/'native-run-loop-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    final = dict(identity='n08-native-run-loop-final/1', status=result['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(result['hashes']),
        privateRuntime=result['privateRuntime'], currentRuntime=result['currentRuntime'],
        ordinaryPrepared=result['ordinaryPrepared'], ordinaryAdopted=False, qualification='NOT_RUN',
        mixed=result['mixed'], planning=planning, currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        next=result['next'])
    target = base/'native-run-loop-final-verification.json'
    assert not target.exists(), 'Never overwrite a historical verification receipt.'
    target.write_text(json.dumps(final, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(target), bindings=len(result['hashes']))))
    sys.exit(0)

assert len(sys.argv) == 5, 'Pass final native, mixed, legacy native and architecture gate receipts.'
hashes, aliases = {}, {}
def bind(p):
    p = Path(p).resolve()
    h = sha(p)
    assert str(p) not in hashes or hashes[str(p)] == h
    hashes[str(p)] = h
    return p
def bound(p):
    return read(bind(p))
def verify(entries):
    for original, h in entries.items():
        p = str(Path(original).resolve())
        target = p if sha(p) == h else aliases.get((p, h))
        assert target and sha(target) == h, original
        bind(target)

for name in ['N08-NATIVE-RUN-LOOP.json', 'N08-NATIVE-RUN-LOOP-WAIT.json', 'N08-NATIVE-RUN-LOOP-IO-BUDGET.json']:
    c = bound(root/'docs/development/contracts'/name)
    for s in c['snapshots']:
        assert sha(s['snapshot']) == s['sha256']
        bind(s['snapshot'])
        aliases[(s['source'], s['sha256'])] = s['snapshot']
    verify(c.get('evidence', {}))
client_before = bound(base/'native-run-loop-client-before-n9th1o2d/snapshot.json')
assert sha(client_before['snapshot']) == client_before['sha256']
aliases[(client_before['source'], client_before['sha256'])] = str(bind(client_before['snapshot']))
bind(__file__)

def check_gate(path, count, failures=0):
    gate = bound(path)
    assert gate['status'] == ('FAIL' if failures else 'PASS')
    assert len(gate['cases']) == count and len(gate['failures']) == failures
    assert sum(c['status'] == 'PASS' for c in gate['cases']) == count - failures
    assert sum(c['status'] == 'FAIL' for c in gate['cases']) == failures
    assert not gate['skips'] and not gate['changedInputs']
    verify(gate['hashes'])
    verify(gate.get('artifactHashes', {}))
    return gate

gates = {}
for key, path, count, failures in [
    ('first-native', root/'artifacts/engine-functional/N08/native-run-loop/run-ZsI16R/result.json', 11, 2),
    ('wait-native', root/'artifacts/engine-functional/N08/native-run-loop/run-UCmA7R/result.json', 13, 0),
    ('wait-mixed', root/'artifacts/engine-functional/N08/native-run-loop-mixed/run-WHQylX/result.json', 2, 0),
    ('client', root/'artifacts/engine-functional/N08/native-run-loop-client/run-wrNDYn/result.json', 6, 0),
    ('final-native', Path(sys.argv[1]), 13, 0),
    ('final-mixed', Path(sys.argv[2]), 2, 0),
    ('legacy-native', Path(sys.argv[3]), 4, 0),
]:
    gate = check_gate(path, count, failures)
    gates[key] = dict(path=str(Path(path).resolve()), cases=count, failures=failures)
    if key == 'final-mixed':
        mixed = gate['cases'][1]['details']
        assert mixed['actors'] == 32 and mixed['objects'] == 1198
        assert mixed['measured'] == 480 and mixed['warmup'] == 120
        assert mixed['total'] >= 600 and mixed['creditsEvery'] == 16
        assert mixed['exit'] == dict(code=0, signal=None)
    if key == 'final-native':
        fatal_records = 0
        for artifact in gate['artifactHashes']:
            row = read(artifact)
            if row.get('exit', {}).get('code') not in [0, None]:
                structured = [json.loads(line) for line in row['stderr'].splitlines() if line.startswith('{')]
                assert any(r.get('version') == 'native-run-loop/1' and r.get('event') == 'failed'
                    and r.get('delivery') == 'unconfirmed' and r.get('retry') is False for r in structured), artifact
                fatal_records += 1
        assert fatal_records >= 8, fatal_records

architecture = bound(sys.argv[4])
assert architecture['status'] == 'PASS'
assert len(architecture['cases']) == 4 and all(c['status'] == 'PASS' for c in architecture['cases'])
assert not architecture['skips'] and not architecture['failures']
verify(architecture['hashes'])
verify(architecture.get('artifactHashes', {}))
gates['architecture'] = dict(path=str(Path(sys.argv[4]).resolve()), cases=4, failures=0)

for name, tests in [('native-run-loop-build-mf930tfe', 24), ('native-run-loop-build-231jcxhx', 24),
                    ('native-run-loop-build-fq2pz_fe', 26)]:
    b = bound(base/name/'result.json')
    assert b['status'] == 'PASS' and not b['changedInputs'] and len(b['runs']) == 3
    verify(b['hashes']); verify(b['binaries'])
    for index, run in enumerate(b['runs']):
        assert run['status'] == 'PASS' and run['exit'] == 0
        assert sha(run['log']) == run['logHash']; bind(run['log'])
        if index < 2:
            assert len(run['cases']) == [24, tests][index]
            assert all(status == 'ok' for _, status in run['cases'])
    if tests == 26:
        binary = next(p for p in b['binaries'] if p.endswith('game-runtime.exe'))
        private_runtime = dict(path=binary, sha256=sha(binary), build=str(base/name/'result.json'))

previous = bound(base/'late-input-rejection-final-verification.json')
assert sha(previous['progress']) == previous['progressSha256']; bind(previous['progress'])
current = previous['currentRuntime']
assert sha(current['path']) == current['sha256']; bind(current['path'])
prepared = previous['ordinaryPrepared']
bind(prepared if isinstance(prepared, str) else prepared['path'])
lint = bound(base/'native-run-loop-oxlint-confirmed.json')
assert lint['exitCode'] == 0 and lint['output']['diagnostics'] == [] and lint['output']['number_of_files'] == 4
typecheck = bind(base/'native-run-loop-typecheck.log')
assert 'tsc --noEmit' in typecheck.read_text(encoding='utf-8-sig')
assert 'error TS' not in typecheck.read_text(encoding='utf-8-sig')

summary = (
    "已实现显式 native-run-loop/1 原生自主端口及有界客户端，尚未安装到普通 Studio。"
    "原生单线程持有世界/VM/共享 HostSchedule，输入由原生分配实际 Tick，"
    "每16个提交返回一次累计信用，无逐Tick请求。最终私有端口13项、客户端6项、"
    "混合负载2项和旧原生协议4项通过；Rust会话24项/进程26项无失败或跳过。"
    "32角色20Tick世界差量、全部f64姿态和物理检查点与旧适配器一致。"
    f"1198对象/32角色原生自主运行{mixed['total']}Tick，120热身/480采样，"
    f"平均{mixed['meanHz']:.4f}Hz、提交间隔P95={mixed['nativeGapMs']['p95']:.4f}ms、"
    f"最大={mixed['nativeGapMs']['max']:.4f}ms；此为原生+完整姿态准入测试，不是普通窗口/输入资格。"
    "最初通道超时版本P95约30.2ms已保留，改为复用既有Windows高精度有界等待。"
    "保留首轮9/11真实失败；修正关闭旧会话前不可重开和EOF检测竞争的测试流程。"
)
remaining = (
    "将 native-run-loop/1 接入普通 NativeProjectSession/NativeSessionHost/control Worker："
    "复用现有世界/姿态完整准入，消费有界提交流；输入审计与录制使用原生实际目标Tick，"
    "暂停/退出排空至原生确认的提交边界，恢复/切场景取消旧输入，存档I/O仍留宿主。"
    "保留父宿主的实际进程句柄和失败退休，移除每Tick请求/回执对下一Tick的必等依赖。"
    "通过普通入口生命周期、完整账本、4200draw和120input后才考虑采用；保持现有不闪烁呈现配置。"
    "当前普通运行仍为7e6485a6基线；稳定60Hz/60FPS未获资格，N08-02仍IMPLEMENTING。"
    "Player资格、N06实际听音和N08管理员堆采样仍待验收。"
)
out = Path(tempfile.mkdtemp(prefix='native-run-loop-progress-', dir=base))
snapshots = []
for parent in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p = root/parent/name
        if p.exists():
            q = out/'before'/parent/name; q.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p, q)
            snapshots.append(dict(original=str(p), snapshot=str(q), sha256=sha(q)))
result = dict(identity='n08-native-run-loop-progress/1', status='PRIVATE_NATIVE_PORT_VERIFIED_ORDINARY_INTEGRATION_PENDING',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), ordinaryAdopted=False,
    currentRuntime=current, ordinaryPrepared=prepared, privateRuntime=private_runtime,
    qualification='NOT_RUN', mixed=mixed, gates=gates, summary=summary, next=remaining,
    hashes=hashes, planSnapshots=snapshots)
path = out/'result.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), bindings=len(hashes))))
