"""Retain the failed throughput candidate with its actual correctness evidence."""
import datetime
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

root = Path.cwd()
base = root/'artifacts/engine-product/N08'
spec = importlib.util.spec_from_file_location('phases', root/'scripts/engine-product/analyze-cadence-phases.py')
analysis = importlib.util.module_from_spec(spec); spec.loader.exec_module(analysis)
read, sha = analysis.read, analysis.sha
if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve(); record = read(path)
    for p, digest in record['hashes'].items():
        assert sha(p) == digest, p
    text = (base/'cadence-phases-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    final = base/'cadence-phases-final-verification.json'; assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-cadence-phases-final/1', status=record['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(record['hashes']),
        summary=record['summary'], next=record['next'], planning=planning,
        qualification='NOT_RUN', ordinaryAdopted=False), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(final), bindings=len(record['hashes'])))); sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='cadence-phases-progress-', dir=base))
aliases, snapshots, hashes = {}, [], {}
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md',
                 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        source = root/prefix/name
        if source.exists():
            target = out/'before'/prefix/name; target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target); aliases[str(source.resolve())] = target
            snapshots.append(dict(source=str(source), snapshot=str(target), sha256=sha(target)))

def bind(path, expected=None):
    path = Path(path).resolve(); path = aliases.get(str(path), path)
    digest = hashes.setdefault(str(path), sha(path))
    assert expected is None or digest == expected, str(path)
    return path

def verify(entries):
    for p, digest in entries.items():
        bind(p, digest)

bind(__file__)
prior = read(bind(base/'ordinary-frame-chain-final-verification.json'))
bind(prior['progress'], prior['progressSha256'])
for name in ['N08-CADENCE-PHASES.json', 'N08-CADENCE-PHASES-MAIN-FENCE-PROBE.json', 'N08-CADENCE-PHASES-ACTIVE-FENCE-PROBE.json']:
    bind(root/'docs/development/contracts'/name)
manifest = read(bind(base/'cadence-phases-candidate-0VDEnv/manifest.json'))
bind(manifest['contract'], manifest['contractSha256'])
for row in manifest['sources']:
    bind(row['path'], row['originalSha256']); bind(row['candidate'], row['sha256'])
gates = []
for relative, cases in [
    ('R15/selected-cadence-math/run-9yUGhQ', 3),
    ('N08/cadence-phases/run-5bvRWe', 3),
    ('N08/cadence-phases-picture/run-tTCEyc', 2),
    ('N08/cadence-phases-window/run-rUpPj5', 1),
    # Resolve the B gate from its unique raw-evidence binding below.
]:
    path = bind(root/'artifacts/engine-functional'/relative/'result.json'); gate = read(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == cases
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    verify(gate['hashes']); verify(gate['artifactHashes']); gates.append(str(path))
b_raw = base/'studio-engine-profile-prepared-K1zlf6/capture-XBVT5i/result.json'
matches = []
for path in (root/'artifacts/engine-functional/N08/cadence-phases-window').glob('run-*/result.json'):
    gate = read(path)
    if str(b_raw.resolve()) in gate.get('artifactHashes', {}):
        matches.append(path)
assert len(matches) == 1
gate = read(bind(matches[0])); assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert gate['cases'][0]['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
verify(gate['hashes']); verify(gate['artifactHashes']); gates.append(str(matches[0]))
measured = read(bind(base/'cadence-phases-analysis.json')); verify(measured['bindings'])
a_raw = base/'studio-engine-profile-prepared-nLggW3/capture-3fyHOG/result.json'
for key, value in json.loads(json.dumps(analysis.analyze(read(a_raw), read(b_raw)))).items():
    assert measured[key] == value, key
assert measured['decision'] == 'REJECT_ORDINARY_BENEFIT' and len(measured['negativeControls']) == 10
lint = read(bind(base/'cadence-phases-lint.json'))
assert not lint['diagnostics'] and lint['number_of_files'] == 7 and lint['number_of_rules'] == 208
assert 'error TS' not in (base/'cadence-phases-types.log').read_text(encoding='utf-8-sig')
failures = []
for run in ['run-HG6lnH', 'run-aA8gxv', 'run-q1zPhY']:
    path = bind(root/'artifacts/engine-functional/N08/cadence-phases-picture'/run/'result.json')
    gate = read(path); assert gate['status'] == 'FAIL' and gate['failures']
    failures.append(dict(path=str(path), status=gate['status'], failures=gate['failures']))
for directory in [root/'scripts/engine-product', base]:
    for path in directory.glob('*cadence-phases*'):
        if path.is_file() and path.name != 'cadence-phases-record.log':
            bind(path)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx') == '924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
summary = (
    '完成角色姿态错峰刷新隔离候选：保持距离cadence1/2/4和首次/修订立即刷新，仅按语义actorID分配相位；默认源码未改。'
    '原3个cadence断言和新3例通过，新增2080+15360角色决策检查及暂停/撤销/移除/最大帧边界；完整项目两源覆盖类型检查通过、7文件208规则lint通过。'
    '当前Game/Scene静态PNG、拾取、5200ms空闲、缩放/设备恢复及资源退休2例通过；测例强制主帧pending的注入缺陷和旧idle信号超时失败保留，修正只作用于测试注入，原断言/超时逻辑不变。'
    '实际1198对象普通入口A/B各4200绘制：暖机600后3600窗口47.7561→31.0301次成功绘制/s（-35.02%），新画面47.5173→31.0301/s（-34.70%）；原生模拟60.0000→59.9983Hz。'
    '各602观测帧、19264角色决策证实最大姿态帧龄仍3，A为150批128输出/49152顶点，B为602批32输出/12288顶点；减小批次却把GPU完成等待引入每帧，普通吞吐明显倒退。'
    '两窗原12负控和各11进程退休通过，分析器10项损坏负控通过；按事前5%收益且新画面不退步门槛拒绝采用，不再重采求通过，也不运行后续输入ABBA。'
    '本轮没有新生产性能收益、没有新输入延迟资格；N08-02保持IMPLEMENTING，整帧60Hz验收NOT_RUN。'
)
remaining = (
    '角色错峰已实测拒绝：128→32输出的峰值降低被每帧GPU完成等待抵消，不能靠减小批次或旧画面次数达成60Hz。'
    '下一步保持单一动画候选与完整校验，尝试在动画GPU等待期间准备不依赖新姿态的静态阴影计划，保留原阴影顺序/预算/失效和RAF最终发布；先冻结合同、核实实际重叠工作量，再用普通负载和输入门槛决定采用。'
    '先前已拒绝的CPU请求/palette/bounds提前准备、角点端点算术/批内scratch、额外轮询/双GPU候选及局部整数栅格搬运不重复；必要GL错误和全部输出校验不移除。'
    '不再请求人工闪烁确认；Player、多DPI/档位、长期与整体资格未完成，听音和管理员堆采样按既定边界暂缓。'
)
record = dict(identity='n08-cadence-phases-progress/1', status='CANDIDATE_REJECTED_ORDINARY_REGRESSION',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), summary=summary, next=remaining,
    ordinaryAdopted=False, qualification='NOT_RUN', gates=gates, preservedFailures=failures,
    analysis=str(base/'cadence-phases-analysis.json'), hashes=hashes, sourceAndPlanSnapshots=snapshots)
path = out/'result.json'; path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary); task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), bindings=len(hashes))))
