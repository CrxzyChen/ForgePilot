"""Record implemented held-backbuffer behavior and its rejected ordinary window."""
from pathlib import Path
import datetime, hashlib, importlib.util, json, shutil, sys, tempfile

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve()
    r = read(path)
    for file, digest in r['hashes'].items():
        assert sha(file) == digest, file
    text = (base / 'worker-held-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    final = base / 'worker-held-final-verification.json'
    assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-worker-held-final/1', status=r['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(r['hashes']),
        summary=r['summary'], next=r['next'], planning=planning,
        ordinaryAdopted=False, qualification='NOT_RUN'), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(final), bindings=len(r['hashes']))))
    sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='worker-held-progress-', dir=base))
aliases, snapshots, hashes = {}, [], {}
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md',
                 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        source = root / prefix / name
        if source.exists():
            target = out / 'before' / prefix / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            aliases[str(source.resolve())] = target
            snapshots.append(dict(source=str(source), snapshot=str(target), sha256=sha(target)))


def bind(p, expected=None):
    p = Path(p).resolve()
    p = aliases.get(str(p), p)
    key = str(p)
    if key not in hashes:
        hashes[key] = sha(p)
    assert expected is None or hashes[key] == expected, key
    return p


def bound(p):
    return read(bind(p))


def verify(entries):
    for p, digest in entries.items():
        bind(p, digest)


def gate(relative):
    p = bind(root / 'artifacts/engine-functional/N08' / relative / 'result.json')
    g = read(p)
    assert g['status'] == 'PASS' and g['cases']
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes'])
    verify(g['artifactHashes'])
    return g['cases'][0]['details']


bind(__file__)
previous = bound(base / 'worker-handoff-final-verification.json')
bind(previous['progress'], previous['progressSha256'])
contract = bound(root / 'docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json')
frozen = bound(base / 'worker-held-before-uv1l0dte/snapshots.json')
for row in contract['sources']:
    snapshot = next(r for r in frozen if r['path'] == row['path'] and r['sha256'] == row['sha256'])
    bind(snapshot['snapshot'], row['sha256'])
    snapshots.append(snapshot)
held = gate('worker-held-channel/run-sfmrYw')
assert len(held['cases']) == 16 and held['pending'] == 0
assert held['cases'][0]['producerRafFrozen']
assert held['cases'][0]['pixelBytes'] == held['cases'][0]['firstPixelBytes'] == 1280 * 720 * 4
assert all(r['diagnostics']['owned'] == 0 for r in held['cases'])
ack = gate('worker-ack-channel/run-aXBEZ0')
assert len(ack['cases']) == 10
ordinary = gate('worker-ordinary-lifecycle/run-TbDF8P')
assert len(ordinary['samples']) == 3 and len(ordinary['boundaries']['rows']) == 6
assert ordinary['release']['owned'] == 0
retired = [r for r in ordinary['release']['workerLifetimes'] if r['phase'] == 'retired']
assert len(retired) == 6 and all(not r['forced'] and r['reply']['owned'] == 0 for r in retired)
mixed = gate('worker-held-mixed/run-VujjpS')
assert len(mixed['rows']) == 3 and all(r['allPixelsEqual'] for r in mixed['rows'])
assert mixed['retired']['reply']['submissions'] == 6 and not mixed['retired']['forced']
original = gate('render-worker-picture-lifecycle/run-D1l6Dy')
assert len(original['cases']) == 13 and original['ownedAfterClose'] == 0
gate('worker-held-profile-window/run-q59cYO')
gate('worker-held-profile-window/run-GMyTi2')
analysis = bound(base / 'worker-held-analysis.json')
verify(analysis['hashes'])
spec = importlib.util.spec_from_file_location('worker_held_analysis', root / 'scripts/engine-product/analyze-worker-held.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
a = bound(base / 'studio-engine-profile-prepared-hscGDg/capture-LD7Ple/result.json')
b = bound(base / 'studio-engine-profile-prepared-FLU6sh/capture-XuJwuF/result.json')
for k, v in module.measure(a, b).items():
    assert analysis[k] == v, k
assert analysis['relativeGain'] < .05 and len(analysis['negativeControls']) == 12
for relative in ['worker-held-profile-window/run-JgjkmW', 'worker-held-profile-window/run-qquqin']:
    failed = bound(root / 'artifacts/engine-functional/N08' / relative / 'result.json')
    assert failed['status'] == 'FAIL'
    verify(failed['hashes'])
    verify(failed['artifactHashes'])
for name, files in [('worker-held-lint.json', 11), ('worker-held-candidate-lint.json', 1)]:
    lint = bound(base / name)
    assert not lint['diagnostics'] and lint['number_of_files'] == files and lint['number_of_rules'] == 208
for p in base.glob('worker-held-*.log'):
    if p.name not in ['worker-held-record.log', 'worker-held-planning.log', 'worker-held-sync.log']:
        bind(p)
for name in ['prepare-worker-held-candidate.mjs', 'prepare-worker-held-profile.mjs',
             'capture-worker-held-profile.mjs', 'diagnose-worker-held-cold.mjs',
             'check-worker-held-channel.mjs', 'worker-held-channel-probe.mjs',
             'check-worker-held-mixed.mjs', 'analyze-worker-held.py']:
    bind(root / 'scripts/engine-product' / name)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx') == '924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
summary = (
    '实现显式draw-before-host-ack/1私有能力：沿用一个提前额度，在Worker正常RAF中完成一个后继后台画面；ACK前不转移，ACK到达后仅转移已绘制画面，无需新增Worker RAF。'
    '保持一张分离位图+一张持有后台画面，持有时拒绝额外提交，主线程仍在RAF发布匹配位图与overlay。真实32角色128部件16项用例通过，'
    '包括冻结后续Worker RAF仍能在ACK时转移、旧位图保持不变、首帧/后继整帧像素对照、持有时关闭/丢失设备/错序/过期/重复ACK/尺寸变化及GL回收。'
    '原提前准备10项、原位图生命周期13项、三帧六次提交中的三张最终画面混合像素对照、当前普通候选六个生命周期边界及六Worker回收通过；混合像素用例是串行请求，不冒充混合材质的持有重叠覆盖。'
    '当前源与候选类型检查、11源文件和1候选lint通过。完整普通Studio同1198对象A/B各4200回调，600热身/3600测量，成功绘制47.9252366→46.5717982次/秒，下降2.82406%，未达5%门槛，拒绝默认采用。'
    '候选实际3070次持有/3070次转移，停止时无持有画面；逻辑RGBA字节上界3686400不代表物理GPU/驱动显存。两组原生提交约60Hz、绘制间隔P95为33.4/33.5ms，不能声称稳定60FPS。'
    '两组暂停/停止/关闭和各11进程回收、原各12负控及分析12负控通过。B首次冷启动30秒未出首帧失败完整保留；后续仅冷启动诊断成功，未定位间歇原因，随后唯一完整性能样本仍不达标。'
    '输入ABBA因吞吐门槛失败未运行；默认直接入口未变，未安装或替换活动客户端。用户已要求停止闪烁追问，主线不再以人工闪烁反馈为等待条件。'
)
remaining = (
    'draw-before-host-ack候选私有实现与普通生命周期已有证据，但完整吞吐下降2.82406%，明确拒绝默认采用；不要重跑同一候选寻优或把主线程回调0.2ms当完整渲染成本。'
    '主线回到当前默认直接路径，依据已测每次成功绘制后主GPU完成、动画准备/证书完成及RAF发布的等待边界，选择能减少必等工作或重复工作的下一项变更；'
    '新机制先冻结合同与失败基线，再用真实负载验证正确性及完整窗口收益，只有通过收益门槛才做输入ABBA与普通入口集成。'
    '若再次采用Worker入口，必须先解决本轮间歇冷启动超时，并补混合材质持有重叠、HUD/拾取、内容/项目切换及物理资源计费范围。'
    '不再等待人工闪烁验收，保留现有安全绘制上下文。原生Tick约60Hz不代表画面稳定60Hz；本轮没有新的输入延迟结果，历史P95上界93.1146ms不扩展到此候选。'
    '完整帧/Player/多DPI/长期和N08-02验收仍NOT_RUN，听音与管理员堆采样暂缓保持原范围。'
)
record = dict(identity='n08-worker-held-progress/1', status='IMPLEMENTED_PRIVATE_REJECTED_ORDINARY_THROUGHPUT',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), ordinaryAdopted=False,
              qualification='NOT_RUN', analysis=analysis, summary=summary, next=remaining,
              hashes=hashes, sourceAndPlanSnapshots=snapshots)
path = out / 'result.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), bindings=len(hashes))))
