"""Record private Worker correctness without promoting unmeasured production performance."""
from pathlib import Path
import copy, datetime, hashlib, json, shutil, sys, tempfile
root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    p = Path(sys.argv[2]).resolve(); r = read(p)
    for file, h in r['hashes'].items():
        assert sha(file) == h, file
    text = (base / 'worker-ack-planning.log').read_text(encoding='utf-8-sig')
    plan = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert plan['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (plan['tasks'], plan['acceptance'], plan['accepted']) == (27, 81, 20)
    final = base / 'worker-ack-final-verification.json'; assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-worker-ack-final/1', status=r['status'], progress=str(p),
        progressSha256=sha(p), verifiedBindings=len(r['hashes']), summary=r['summary'], next=r['next'],
        planning=plan, qualification='NOT_RUN', ordinaryAdopted=False), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(final), bindings=len(r['hashes'])))); sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='worker-ack-progress-', dir=base)); aliases = {}; snapshots = []
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md', 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        p = root / prefix / name
        if p.exists():
            q = out / 'before' / prefix / name; q.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p, q)
            aliases[str(p.resolve())] = q; snapshots.append(dict(source=str(p), snapshot=str(q), sha256=sha(q)))
hashes = {}

def bind(p, expected=None):
    p = Path(p).resolve(); p = aliases.get(str(p), p); key = str(p)
    if key not in hashes:
        hashes[key] = sha(p)
    assert expected is None or hashes[key] == expected, key
    return p

def bound(p):
    return read(bind(p))

def verify(entries):
    for p, h in entries.items():
        bind(p, h)

bind(__file__)
previous = bound(base / 'certificate-parallel-final-verification.json'); bind(previous['progress'], previous['progressSha256'])
contract = bound(root / 'docs/development/contracts/N08-WORKER-PREPARATION-BEFORE-ACK.json')
for row in contract['sources']:
    bind(row['snapshot'], row['sha256'])
    if Path(row['path']).name in ['EngineViewport.tsx', 'viewport-presentation-scheduler.ts', 'viewport-worker-picture-consumer.ts']:
        bind(row['path'], row['sha256'])

gates = []
for rel in ['worker-ack-channel/run-PU3TzE', 'worker-ack-mixed/run-h7RrUn', 'render-worker-picture-lifecycle/run-1oXvNz']:
    p = bind(root / 'artifacts/engine-functional/N08' / rel / 'result.json'); g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 1 and g['cases'][0]['status'] == 'PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']); verify(g['artifactHashes']); gates.append(dict(path=str(p), details=g['cases'][0]['details']))

def check(channel, mixed, lifecycle):
    assert channel['pending'] == 0 and [p['tick'] for p in channel['publications']] == [0, 121]
    rows = {r['name']: r for r in channel['cases']}
    assert set(rows) == {'actual-successor-before-host-ack', 'coalesced-successors', 'close-pending', 'wrong-serial', 'duplicate', 'without-capability', 'device-loss'}
    assert all(r['diagnostics']['owned'] == 0 and r['diagnostics']['maxPendingPictures'] == 1 for r in rows.values())
    first = rows['actual-successor-before-host-ack']
    assert first['pixelBytes'] == 1280 * 720 * 4 and first['diagnostics']['earlyFences'] > 0 and first['diagnostics']['earlyPreparations'] > 0
    coalesced = rows['coalesced-successors']
    assert [p['tick'] for p in coalesced['publications']] == [0, 121, 135]
    assert coalesced['publications'][-1]['content'] == 'latest-after-ack'
    assert all(m.get('next') is None for m in coalesced['messages'] if m['kind'] == 'ack')
    assert len([m for m in coalesced['messages'] if m['kind'] == 'submit']) == 1
    assert rows['close-pending']['diagnostics']['earlyFences'] > 0
    for name in ['wrong-serial', 'without-capability']:
        assert rows[name]['frames'] == 1 and rows[name]['diagnostics']['earlyFences'] == 0
    assert rows['duplicate']['frames'] == 2
    assert any('CONTEXT_LOST' in s for s in rows['device-loss']['failures'])
    assert len(mixed['rows']) == 3 and mixed['pending'] == 0 and mixed['textureDifferences'] > 0
    assert all(r['allPixelsEqual'] and r['observedSnapshotRetained'] for r in mixed['rows'])
    assert [r['width'] for r in mixed['rows']] == [1280, 960, 1280]
    retired = mixed['retired']; assert not retired['forced']
    assert retired['reply']['frames'] == 3 and retired['reply']['submissions'] == 6
    assert retired['reply']['resources']['bytes'] == retired['reply']['images']['bytes'] == 0
    assert mixed['direct']['owned'] == 0 and len(lifecycle['cases']) == 13

values = [g['details'] for g in gates]; check(*values)
negative = []
for name, mutate in [
    ('no-early-gpu', lambda v: v[0]['cases'][0]['diagnostics'].update(earlyFences=0)),
    ('gpu-leak', lambda v: v[0]['cases'][1]['diagnostics'].update(owned=1)),
    ('missing-retirement-boundary', lambda v: v[0]['cases'].pop()),
    ('stale-coalesced-input', lambda v: v[0]['cases'][1]['publications'][-1].update(content='superseded')),
    ('pixel-mismatch', lambda v: v[1]['rows'][0].update(allPixelsEqual=False)),
    ('lost-original-lifecycle', lambda v: v[2]['cases'].pop()),
]:
    damaged = copy.deepcopy(values); mutate(damaged)
    try:
        check(*damaged)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)

# Preserve the actual rejected run and generated executable evidence. Its old
# input hashes describe that revision; they are not relabelled as current passes.
failure_path = bind(root / 'artifacts/engine-functional/N08/worker-ack-channel/run-Bpyxbp/result.json')
failure = read(failure_path)
assert failure['status'] == 'FAIL' and len(failure['failures']) == 1 and not failure['skips']
verify(failure['artifactHashes'])
failure_detail = bound(base / 'worker-ack-channel-JWXPxi/viewport/studio-failure.json')
assert 'prefetched successor must remain outstanding after ACK' in failure_detail['error']
observation = bound(base / 'run-loop-ordinary-user-observation-20261021.json')
assert observation['questionId'] == 'call_c1d53a49d9954c12ae5922a9c0e12e07' and observation['answer'] == '没有闪烁'
for name in ['worker-ack-channel-credit-baseline.log', 'worker-ack-channel-credit-fixed.log', 'worker-ack-mixed.log', 'worker-ack-lifecycle-final.log', 'worker-ack-types-final.log', 'worker-ack-lint.json']:
    bind(base / name)
lint = bound(base / 'worker-ack-lint.json'); assert not lint['diagnostics'] and lint['number_of_files'] == 7
assert 'error TS' not in (base / 'worker-ack-types-final.log').read_text(encoding='utf-8-sig')
summary = (
    '冻结并实现私有Worker显式before-host-ack/1能力：已验证位图等待主线程RAF时可给一个后继准备额度，'
    '绘制/位图转移仍受原回执约束，原主GPU fence、单动画事务及每RAF至多0/4ms两任务保持。'
    '真实32角色128部件验证提前动画fence实际产生，后继整帧3686400字节与直接路径一致；'
    '修复新增边界检查发现的ACK过早清除waiting问题，已预备后继时ACK不再携带第二请求，新请求只合并保留最新。'
    '7项真实Worker场景覆盖连续请求精确快照、提前准备关闭、错序/重复/无能力命令、实际设备丢失，全部GL与资源退休；'
    '当前源混合2D/3D纹理三帧六视图及1280→960→1280尺寸整帧对照通过，纹理负控500字节差异；原13项位图/GL生命周期通过。'
    '类型检查、7文件208规则lint及汇总6项破坏负控通过，实际失败记录原样保留。'
    '用户对指定原生自主Tick普通入口的没有闪烁反馈已绑定；本轮私有能力尚未进入普通EngineViewport，不宣称帧率或延迟改善。'
)
remaining = (
    '下一步将当前Worker提前准备能力作为隔离普通入口候选接线，保留当前inputPresentationRevision快速失效语义，'
    '不能直接恢复缺少该语义且使用任务时钟的旧拒绝版EngineViewport。先验证项目/资源换代、停止/恢复/关闭、设备失败和普通HUD/拾取生命周期，'
    '再按冻结条件运行同1198对象/原生自主Tick的120输入ABBA（两B P95≤100ms且≤两A均值+5ms）及4200绘制A/B（有效成功回调率至少提升5%）；'
    '未达收益不接入生产，不重复既往已拒绝的三种Worker调度试验。'
    '目前普通模拟约60Hz、成功绘制约48次/秒、输入P95上界93.1146ms仍是先前结果，本轮没有新性能测量；'
    '完整帧/Player/多DPI/长期资格及N08-02验收NOT_RUN，听音与管理员堆暂缓边界保持。'
)
record = dict(identity='n08-worker-ack-progress/1', status='PRIVATE_EARLY_PREPARATION_CORRECTNESS_PASSED_ORDINARY_NOT_INTEGRATED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), qualification='NOT_RUN', ordinaryAdopted=False,
    gates=gates, preservedFailure=str(failure_path), failureScope='Actual failed generated bundle/artifact hashes verified; historical input hashes retained, not current qualification.',
    userObservation=observation, negativeControls=negative, summary=summary, next=remaining, hashes=hashes, planSnapshots=snapshots)
p = out / 'result.json'; p.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(p.relative_to(root).as_posix()); task['implementation']['completed'].append(summary); task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(result=str(p), bindings=len(hashes))))
