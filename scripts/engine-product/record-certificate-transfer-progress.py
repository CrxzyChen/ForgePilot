"""Preserve the local transfer gain and the ordinary-window rejection together."""
from pathlib import Path
import datetime, hashlib, importlib.util, json, shutil, sys, tempfile

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    p = Path(sys.argv[2]).resolve()
    record = read(p)
    for path, digest in record['hashes'].items():
        assert sha(path) == digest, path
    text = (base / 'certificate-transfer-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    final = base / 'certificate-transfer-final-verification.json'
    assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-certificate-transfer-final/1', status=record['status'],
        progress=str(p), progressSha256=sha(p), verifiedBindings=len(record['hashes']),
        summary=record['summary'], next=record['next'], planning=planning,
        qualification='NOT_RUN', ordinaryAdopted=False), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(final), bindings=len(record['hashes']))))
    sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='certificate-transfer-progress-', dir=base))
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


def gate(relative, cases=1):
    p = bind(root / 'artifacts/engine-functional/N08' / relative / 'result.json')
    g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == cases
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes'])
    verify(g['artifactHashes'])
    return g['cases'][0]['details']


bind(__file__)
prior = bound(base / 'worker-held-final-verification.json')
bind(prior['progress'], prior['progressSha256'])
for name in ['N08-CERTIFICATE-BOUNDED-SQUARE.json', 'N08-CERTIFICATE-GPU-STAGES.json',
             'N08-CERTIFICATE-INTEGER-RASTER-TRANSFER.json', 'N08-CERTIFICATE-RASTER-TRANSFER-INTEGRATION.json']:
    contract = bound(root / 'docs/development/contracts' / name)
    verify(contract.get('hashes', {}))
    if 'source' in contract:
        source = contract['source']
        bind(source['path'], source['sha256'])
        bind(source['snapshot'], source['sha256'])
square = gate('certificate-square-local/run-iuQ4RE')
assert square['squareMath']['vectors'] == 459724 and square['decision'] == 'DO_NOT_PROMOTE'
gpu = gate('certificate-gpu-stages/run-6AG6ew')
assert len(gpu['stageRows']) == 30 and gpu['comparisons'] == 360
local = gate('certificate-raster-transfer-local/run-BuQzvN')
assert local['comparisons'] == 361 and len(local['transferControls']) == 3
assert local['decision'] == 'ELIGIBLE_FOR_INTEGRATION_VALIDATION'
lifecycle = gate('certificate-raster-transfer-lifecycle/run-LDOFc0')
assert len(lifecycle['cases']) == 10 and len(lifecycle['faults']) == len(lifecycle['allocationPattern']) + 2
assert lifecycle['ownedAfterClose'] == 0 and lifecycle['allocated'] == lifecycle['deleted']
picture = gate('certificate-raster-transfer-picture/run-kKq9wX', 2)
assert picture['actualPngEqual'] and picture['pointerEqual'] and picture['devicePngEqual']
assert picture['ownedAfterClose'] == 0 and picture['asyncProbe']['ownedSyncs'] == 0
gate('worker-ordinary-profile-window/run-9QaYuo')
gate('worker-ordinary-profile-window/run-fmKyZa')
analysis = bound(base / 'certificate-transfer-analysis.json')
verify(analysis['hashes'])
spec = importlib.util.spec_from_file_location('certificate_transfer', root / 'scripts/engine-product/analyze-certificate-transfer.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
a = bound(base / 'studio-engine-profile-prepared-KFmkXa/capture-qAgHoH/result.json')
b = bound(base / 'studio-engine-profile-prepared-CiRYlb/capture-cR37Oj/result.json')
for k, v in module.measure(a, b).items():
    assert analysis[k] == v, k
assert module.stages(gpu['stageRows']) == analysis['gpuStages']
assert len(analysis['negativeControls']) == 8 and len(analysis['stageNegativeControls']) == 6
lint = bound(base / 'certificate-raster-transfer-lint.json')
assert not lint['diagnostics'] and lint['number_of_files'] == 10 and lint['number_of_rules'] == 208
types = json.loads((base / 'certificate-raster-transfer-types.log').read_text(encoding='utf-8-sig'))
overlay = bound(base / 'certificate-raster-transfer-candidate-4MZZhT/overlay.json')
assert types['status'] == 'PASS' and types['candidate'] == overlay['candidate'] and types['sha256'] == overlay['sha256']
assert overlay['source'] == str(root/'studio/electron/renderer/skin-output-certificate.ts')
for pattern in ['certificate-square-*', 'certificate-gpu-stages-*', 'certificate-raster-transfer-*']:
    for p in base.glob(pattern):
        if p.is_file() and p.suffix in ['.log', '.mjs']:
            bind(p)
for name in ['certificate-square-local.log', 'certificate-gpu-stages.log', 'certificate-transfer-analysis.log']:
    bind(base / name)
for pattern in ['*certificate-square*', '*certificate-gpu-stages*', '*certificate-raster-transfer*', 'analyze-certificate-transfer.py']:
    for p in (root/'scripts/engine-product').glob(pattern):
        if p.is_file():
            bind(p)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx') == '924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
summary = (
    '新冻结并实现仅产物的单位向量整数平方简化：严格上界65551与原64位加法/阈值保持判定等价；459724组实际GPU与BigInt原式对照、360原数值场景和六故障通过。'
    '30交替完整流水线中位11.00→11.05ms无收益，拒绝该算术候选。随后对当前原路径做四个不重叠GPU查询，30样本平均skin0.1926、输入搬运3.7628、证书栅格0.5334、pack0.0793ms，搬运占观测区间82.37%；'
    '这些GPU区间含辅助命令及可能的提交空档，不冒充纯着色器/完整Studio帧。'
    '针对搬运实现新整数栅格传输候选：从原变形缓冲以uvec4顶点属性直接写原RGBA32UI输入纹理，替代COPY中转缓冲和PIXEL_UNPACK上传；原证书谓词、128顶点块、回读、fence及完整CPU回退不变。'
    '每次传输前以NaN位图样清空，遗漏/部分/旧结果传输不能被认证；传输后释放VAO对外部源缓冲的引用。361原数值/整段边界/源位保持、原六故障及三传输故障通过，GPU负载计费减少4194304字节、CPU增加16字节。'
    '全构造分配故障、十项实际池生命周期/预算回退/错误回收/丢失设备重建和精确分配计费通过；当前Game/Scene图像/指针/5200ms空闲/尺寸/设备恢复两项通过；候选全项目类型检查、十文件208规则lint通过。'
    '局部128部件49152顶点30交替完整流水线中位10.40→7.35ms，下降29.33%，P95为13.8→11.5ms，进入普通入口验证。'
    '但完整Studio同1198对象A/B各4200绘制仅47.30636→47.98202有效回调/秒（+1.42826%），未达冻结5%门槛；剔除显式复用后新画面率47.21438→47.11568/秒，没有改善。'
    '原生Tick均约60Hz，绘制间隔P95均33.4ms；各12负控、暂停/停止/关闭和各11进程回收通过。分析八窗口负控与六分段负控通过。'
    '因此拒绝普通采用、输入ABBA未运行，生产源未修改；局部GPU收益和内存负载节省均不替代全产品资格。两个采样前换行匹配失败保留；类型检查复用工具的固定EngineViewport文字标签不准确，实际覆盖由overlay.source=skin-output-certificate.ts和已验证候选hash确定。'
)
remaining = (
    '当前整数平方优化无局部收益，整数栅格传输虽局部流水线改善29.33%并少4MiB计费，但普通成功回调仅+1.42826%、新画面率未改善，均未采用，不重复寻优采样。'
    '下一步在完整普通入口关联上一主帧完成、动画提交/输入搬运、准备任务恢复与实际新画面发布的同一候选时间线，确认局部省下的时间由哪段必等链路吸收；'
    '不要再根据单独证书GPU时间猜测全链路瓶颈，也不重试已否决的额外轮询/双GPU候选/任务发布方案。'
    '测清新的关键等待或重复工作后再作针对性架构调整，保留所有校验、资源所有权、原生有序Tick和失败退休。默认直接路径保持，停止人工闪烁追问。'
    '本轮无新的输入结果、Player/多DPI/长期/完整帧资格；N08-02保持IMPLEMENTING，原听音/管理员堆采样暂缓与实际失败基线不变。'
)
record = dict(identity='n08-certificate-transfer-progress/1', status='LOCAL_TRANSFER_GAIN_REJECTED_ORDINARY_THRESHOLD',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), ordinaryAdopted=False,
              qualification='NOT_RUN', summary=summary, next=remaining, analysis=analysis,
              hashes=hashes, sourceAndPlanSnapshots=snapshots)
p = out / 'result.json'
p.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(result=str(p), bindings=len(hashes))))
