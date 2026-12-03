"""Reject whole shadow depth reuse based on its ordinary-path zero-hit census."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes, substitutions = {}, []
test_path = root/'scripts/engine-product/check-shadow-depth-reuse-observer.mjs'
snapshots = [base/'check-shadow-depth-reuse-observer-before-lint.mjs', base/'check-shadow-depth-reuse-observer-before-order-case.mjs']


def digest(path):
    with pathlib.Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = digest(path)
    if expected is not None and actual != expected:
        assert path == test_path
        snapshot = next(p for p in snapshots if digest(p) == expected)
        substitutions.append(dict(source=str(path), snapshot=str(snapshot), sha256=expected))
        path = snapshot; actual = digest(path)
    assert expected is None or actual == expected, path
    hashes[str(path)] = actual
    return path


contract = bind('docs/development/contracts/N08-SHADOW-DEPTH-REUSE-CENSUS.json')
spec = read(contract)
for row in spec['sources']: bind(row['path'], row['sha256'])
gates = []
for name, count in [
    ('artifacts/engine-functional/N08/shadow-depth-reuse-observer/run-nagML4/result.json', 2),
    ('artifacts/engine-functional/N08/shadow-depth-reuse-observer/run-X6jO4Y/result.json', 2),
    ('artifacts/engine-functional/N08/shadow-depth-reuse-observer/run-nlbJwT/result.json', 2),
    ('artifacts/engine-functional/N08/shadow-depth-reuse-census/run-ywsf9h/result.json', 1),
]:
    path = bind(name); g = read(path)
    assert g['status'] == 'PASS' and len(g['cases']) == count and all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    for p, h in {**g['hashes'], **g.get('artifactHashes', {})}.items(): bind(p, h)
    gates.append(dict(path=str(path), cases=g['cases']))
for name in ['studio-engine-profile-prepared-wOYH5V', 'input-composed-marker-prepared-Y0v6Qy', 'input-capture-page-prepared-KXRsw4']:
    prepared = read(bind(base/name/'prepared.json'))
    assert prepared['profile']['objects'] == 1198 and not prepared['installed'] and not prepared['activeClientReplaced']
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for p, h in prepared[key].items(): bind(p, h)
folder = base/'input-capture-page-prepared-KXRsw4/capture-h5pCgS'
raw_path = bind(folder/'result.json'); raw = read(raw_path)
analysis = read(bind(folder/'input-latency-analysis.json'))
assert raw['status'] == 'PASS' and raw['retirement'] == dict(checked=13, alive=[])
assert raw['exit'] == dict(code=0, signal=None) and raw['sourcePreserved']
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['budget'] == 'FAIL'
assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5 and analysis['commits'] == 1590
for p, h in analysis['hashes'].items(): bind(p, h)
work = raw['shadowDepth']
assert work['identity'] == 'n08-shadow-depth-reuse-census/1'
assert work['frames'] == 697 and work['comparisons'] == 696 and work['equalFrames'] == 0
assert work['changes'] == {'model-matrix':677, 'deformedBuffer':189, 'outputVersion':189}
assert work['maximumCasters'] == 1152 and work['deformedCasters'] == 89216
assert work['retainedFrames'] == 1 and work['retainedBytesEstimate'] == 387328 < work['boundBytes']
assert gates[2]['cases'][0]['details']['fieldControls'] == 29
for p in [pathlib.Path(__file__), base/'shadow-depth-reuse-census-build.log',
          'scripts/engine-product/shadow-depth-reuse-census.mjs',
          'scripts/engine-product/shadow-depth-reuse-observer.ts', test_path, spec['baseline'], *snapshots]: bind(p)
for d in base.glob('shadow-depth-reuse-census-adapter-*'):
    for p in d.iterdir():
        if p.is_file(): bind(p)
record = dict(identity='n08-shadow-depth-reuse-census-progress/1',
    status='WHOLE_SHADOW_DEPTH_REUSE_REJECTED_ZERO_ORDINARY_HITS', qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), contract=str(contract),
    gates=gates, productionUnchanged=spec['sources'], raw=str(raw_path), work=work,
    input=analysis['upperBoundMs'], observer=analysis['acceptedObserverMs'],
    negativeControls=analysis['negativeControls'], retirement=raw['retirement'],
    checks=dict(initialLintExit=1, finalTargetedLintExit=0,
        repair='Removed unnecessary spread around a freshly sliced invalid-shape test array; exact prior checker retained. Added explicit ordered-caster permutation case and reran both checker cases.'),
    findings=[
        'Ordinary697shadow submissions contain1152casters each and89216deformedcaster observations.696adjacent comparisons havezeroequal signatures:677model-matrixchanges,189deformedbuffer/outputversionchanges. Counts overlap; do not add them.',
        'Existing frozen per-output bounds objects distinguish actual validated row content across buffer reuse. This diagnostic propagation didnotadd a production protocol,cache,skip,GLcall,orchange anyshader orrenderstate.',
        'Complete shadow texture reuse hasnoobserved opportunity atthis workload; do notimplement a production cache basedonlyon infrequent animation deformation submissions. Actor/world matrix movement invalidates depth independently.',
        'InputP95110.3342ms isdiagnosticandstillfails100ms; no speedup orregression attributed to the observer.120originalpixelinputs,complete1590commitledger,5inputnegativecontrolsand13normalretirements pass.',
        'Observer retainsoneframe387328estimatedbytesbelow4MiB;29field/light/count/order corruption scenarios andcapacity/missingversion/invalidnumeric/stopcases pass. These areobserverchecks,notproductionreusequalification.',
    ], next='Keep production unchanged. Continue reducing repeated CPU preparation/validation on unchanged caster substructures or earlier host work; any partial shadow reuse requires itsown resource/version/state/budget proof and ordinary comparison. Do not retrywholetexture reuse,priorcandidatecutovers,oradditionalpolls fromthis evidence.',
    sourceSubstitutions=substitutions, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='shadow-depth-reuse-census-progress-', dir=base))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('shadow-depth-reuse-census-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通窗口阴影内容复用可行性统计完成，未改生产：697次提交各1152投射体、89216次变形行版本观察；696相邻比较零完整命中，677次模型矩阵变化、189次变形输出/缓冲变化（集合重叠不相加）。已排除整张阴影深度图复用，不能从动画GPU输出刷新较少推断阴影不变。观察器29字段/顺序/光源等变更与容量/无版本/非法数值/停止检查通过，只保留一帧387328B；初次lint冗余展开失败与源码存档。完整120输入P95=110.3342ms仍FAIL，1590提交账本、5输入负控、13进程正常回收通过；诊断不作为普通性能资格。')
task['implementation']['remaining'][0] = '继续解决普通输入100ms和完整帧16.7ms预算：保留普通对照106.4054ms FAIL，候选阶段诊断108.1559ms FAIL。整张阴影图复用在696次比较中零命中，模型矩阵持续变化，已排除；继续针对未变化子结构的重复CPU准备/校验或更早宿主工作寻找可验证改进。不要重复已否决的候选替换、主屏障重叠、增轮询或整张阴影缓存。完整验证、原负载、60Hz权威Tick、RAF-only、两次准备及无闪烁设置保持；全预设/重复/设备资格未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), status=record['status'])))
