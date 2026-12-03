"""Persist bounded same-request diagnostics without claiming performance acceptance."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-n7TB4O/capture-BM7grI'
analysis_path = folder / 'compound-timeline-analysis.json'
analysis = load(analysis_path)
assert analysis['status'] == 'PAIRED_RETAINED_DIAGNOSTIC' and analysis['windowStatus'] == 'FAIL'
assert analysis['coverage'] == dict(seen=4369, retained=4096, overwritten=273, frozenAtOverload=True,
                                    pairedTicks=[12, 193], pairs=182, nativeOrdinals=[15, 196])
assert analysis['overload']['tick'] == 193 and analysis['overload']['initialDebtNs'] == 100005636
assert analysis['pulseGaps'] == [] and analysis['normalExit'] == dict(code=0, signal=None)
hashes = {}
for p, h in analysis['hashes'].items():
    assert sha(p) == h, p
    hashes[p] = h
gate_path = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-L2BTQM/result.json'
gate = load(gate_path)
assert gate['status'] == 'FAIL' and len(gate['cases']) == len(gate['failures']) == 1
assert gate['skips'] == gate['changedInputs'] == []
for p, h in {**gate['hashes'], **gate['artifactHashes']}.items():
    assert sha(p) == h, p
    hashes[p] = h
for p in [__file__, analysis_path, gate_path, folder / 'failure.png',
          'artifacts/engine-product/N08/compound-timeline-lint-final.log',
          'artifacts/engine-product/N08/studio-engine-profile-prepared-kfqPby/helper-before-main-guard.mjs',
          'artifacts/engine-product/N08/studio-engine-profile-prepared-kfqPby/build.log']:
    hashes[str(p)] = sha(p)
record = dict(identity='n08-compound-timeline-progress/1', status='COMPOUND_REQUEST_PHASES_PAIRED', qualification='NOT_RUN',
              analysis=str(analysis_path), coverage=analysis['coverage'], overload=analysis['overload'], progress=analysis['progress'],
              phases=analysis['phases'], pairedStats=analysis['pairedStats'], nativeCommitRate=analysis['nativeCommitRate'], hashes=hashes,
              inference='For182complete paired requests, main write-to-first-stdout dominates dispatch/forward/parse intervals. It includes native work and OS/pipe waits; the current simulation ledger alone does not explain the complete interval. Native sampling, compression, serialization and waiting must be separated before choosing another protocol or solver change. Worker projection and main receiver/publication tails remain material.',
              nextAction='Measure bounded native compound handling, deflate encoding and atomic response serialization/write separately under explicit diagnostics, with same-request identity and unchanged ordinary behavior. Keep current failed window and all semantic regressions.',
              visualInspection='Inspected actual failure.png: complete neutral grid and blue actors, Combined192 at committedTick193, paused state, no missing-resource placeholder.',
              unusedDraft='First isolated build kfqPby was not launched. Inspection found shared main-process UI clients also use NativeRuntimeClient; the final helper restricts its optional trace sink to the session Worker. Original helper/build preserved.',
              limitations=['Diagnostic window failed at193ticks/146draws and is not an improvement claim relative to the ordinary163tick failure.',
                           '4096retained rows overwrite273prefix rows; no greater-than25ms pulse is recorded only within retained coverage. Last native postMessage timing may be absent because it rides the next reply.',
                           'Normal cleanup and complete193commit ledger do not prove the final PID-birth/12negative-control acceptance, which was not reached.',
                           'Native gap outside simulation is a residual including pose/encoding/serialization and OS/pipe waiting, not measured pose CPU. Nested intervals cannot be summed.',
                           'Original memory failure/admin terminal wait, deferred listening, historical ownership failures and full workload/DPI/repeat/GPU/input/long-run qualification remain.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='compound-timeline-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('合并请求的隔离分段采样在Tick193/146绘制因100.005636ms积压失败；4096行冻结，273旧行覆盖显式保留，Tick12–193的182次请求完整配对。原生请求P50/P95为6.9166/10.6582ms，主进程write→首stdout为6.3103/9.7471ms，原生模拟2.8245/4.4585ms，JSON解析0.2469/0.4544ms；Worker投影P95为3.6356ms，主接收3.0223ms，发布3.7727ms。保留区间无>25ms脉冲，181原生间隔58.748Hz；不能把管道区间当原生CPU或将诊断窗口计性能通过。')
task['implementation']['remaining'][0] = '按最新182次请求配对结果继续拆分原生合并处理、姿态/deflate编码和原子回复序列化/写出，区分CPU与管道/OS等待；同时处理Worker投影和主接收/发布尾部。保持60Hz与100ms保护，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], coverage=analysis['coverage'], nativeCommitRate=analysis['nativeCommitRate']), ensure_ascii=True))
