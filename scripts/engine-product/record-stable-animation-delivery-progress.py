"""Preserve malformed time evidence separately from valid exact delivery work."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes = {}

def bind(p, expected=None):
    actual = sha(p)
    assert expected is None or actual == expected, p
    hashes[str(p)] = actual

def gate(path):
    report = load(path)
    assert report['status'] == 'PASS' and report['failures'] == report['skips'] == report['changedInputs'] == []
    assert len(report['cases']) == 1 and report['cases'][0]['status'] == 'PASS'
    for p, h in {**report['hashes'], **report['artifactHashes']}.items(): bind(p, h)
    bind(path)
    return report['cases'][0]['details']

delivery_path = 'artifacts/engine-functional/N08/stable-animation-delivery/run-TkzKB0/result.json'
delivery = gate(delivery_path)
assert delivery['nativeTicks'] == 32 and delivery['controllerPackets'] == 33
assert delivery['unchangedArrayAtHostAndReceiver'] and all(value == 0 for value in delivery['residency'].values())
profile_path = 'artifacts/engine-functional/N08/studio-engine-profile-renderer-cpu/run-WiBLuN/result.json'
profile = gate(profile_path)
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/capture-e0yXpj'
raw = load(folder / 'result.json')
assert raw['profileRuntime']['status'] == 'running' and raw['measurement']['commits'] == 945
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
counts_path = folder / 'renderer-sample-counts.json'
counts = load(counts_path)
assert counts['status'] == 'COUNT_ONLY_INVALID_TIME_DELTAS' and counts['timeAttribution'] == 'NOT_COMPUTED'
assert counts['samples'] == 11082 and counts['invalidTimeDeltas'] == [dict(index=170, node=86, delta=-41)]
assert sum(row['samples'] for row in counts['owners']) == counts['samples']
for p, h in counts['bindings'].items(): bind(p, h)
failed_log = 'artifacts/engine-product/N08/stable-animation-renderer-analysis.log'
assert 'assert(row && Number.isFinite(delta) && delta >= 0)' in pathlib.Path(failed_log).read_text(encoding='utf8')
for p in [__file__, counts_path, folder / 'result.json', failed_log,
          'docs/development/contracts/N08-STABLE-ANIMATION-DELIVERY.json',
          'docs/development/contracts/N08-STABLE-ANIMATION-RENDERER-CPU.json',
          'scripts/engine-product/analyze-current-engine-renderer-cpu.mjs',
          'scripts/engine-product/analyze-engine-renderer-cpu.mjs',
          'artifacts/engine-product/N08/current-renderer-analysis-MrxtEG/analyze.mjs',
          'artifacts/engine-product/N08/current-renderer-analysis-MrxtEG/derivation.json',
          'artifacts/engine-product/N08/stable-animation-followup-lint.log']:
    bind(p)
record = dict(identity='n08-stable-animation-delivery-progress/1', status='REAL_WORKER_AND_PUBLICATION_REUSE_VERIFIED',
              qualification='NOT_RUN', delivery=dict(gate=delivery_path, **delivery),
              diagnostic=dict(gate=profile_path, measurement=raw['measurement'], retirement=raw['retirement'],
                              analysis=str(counts_path), status=counts['status'], invalidTimeDeltas=counts['invalidTimeDeltas'],
                              owners=counts['owners'][:8], weightedAnalyzer='FAILED_PRESERVED_UNCHANGED'), hashes=hashes,
              limitations=['Sequential real Worker and structured-clone receiver checks are not actual browser MessagePort or scheduler timing. Full ordinary window still failed atTick3351.',
                           'Short capture remained running but is not a4200window or full-frame qualification. One raw negative time delta is preserved; only unweighted source-bound counts are reported, not CPU percentages/durations or unique causes.',
                           'Original hearing/admin/device holds and all performance acceptance remain unchanged.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='stable-animation-delivery-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补充真实NativeSessionHost Worker及私有发布接收链路32Tick验证，不变绘制数组在两端均保留身份、补丁绘制项为0，完整输出等值且关闭后驻留归零，本次修复相关检查累计15项。当前构建短时渲染CPU诊断仍运行于Tick945，632次完成/291次待定绘制，13个PID身份正常退役；原始11082样本含一个-41us时间增量，原耗时分析器拒绝并保留失败，仅独立统计源码样本次数，不裁剪/重排/补造耗时。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], diagnostic=counts['status']), ensure_ascii=True))
