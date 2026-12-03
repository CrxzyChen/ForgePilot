"""Record verified native diagnostics and retain the failed performance gate."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-wO8ieh/capture-1ZqoQJ'
analysis_path = folder / 'native-compound-cost-analysis.json'
analysis = load(analysis_path)
assert analysis['status'] == 'PAIRED_NATIVE_DIAGNOSTIC' and analysis['windowStatus'] == 'FAIL'
assert analysis['coverage']['records'] == 128 and analysis['coverage']['pairedTicks'] == [1,64]
assert analysis['coverage']['timeline']['overwritten'] == 0
assert analysis['overload']['tick'] == 145 and analysis['overload']['initialDebtNs'] == 100282152
assert analysis['normalExit'] == dict(code=0, signal=None)
hashes = {}
def bind(mapping):
    for p, h in mapping.items():
        assert sha(p) == h, p
        hashes[p] = h
bind(analysis['hashes'])
gates = [
    ('artifacts/engine-functional/N08/native-compound-cost/run-jtd78L/result.json', 'PASS'),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-ntBMuc/result.json', 'FAIL'),
]
for p, expected in gates:
    gate = load(p)
    assert gate['status'] == expected and len(gate['cases']) == 1
    assert gate['changedInputs'] == gate['skips'] == []
    assert len(gate['failures']) == (1 if expected == 'FAIL' else 0)
    bind(gate['hashes']); bind(gate['artifactHashes'])
    hashes[p] = sha(p)
builds = [
    'artifacts/engine-product/N08/studio-commit-clock-build-iwp8nf/result.json',
    'artifacts/engine-product/N08/player-commit-clock-build-nBXigj/result.json',
]
for p in builds:
    build = load(p)
    assert build['status'] == 'PASS' and build['changedInputs'] == []
    assert all(r['status'] == 'PASS' and r['exit'] == 0 for r in build['runs'])
    bind(build['hashes']); bind(build['binaries'])
    for run in build['runs']:
        assert sha(run['log']) == run['logHash']
        hashes[run['log']] = run['logHash']
    hashes[p] = sha(p)
assert len(load(builds[0])['runs'][0]['cases']) == 20
assert all(c['status'] == 'ok' for c in load(builds[0])['runs'][0]['cases'])
player_log = pathlib.Path(load(builds[1])['runs'][0]['log']).read_text(encoding='utf8')
assert '5 passed; 0 failed; 0 ignored;' in player_log
process_log = root / 'artifacts/engine-product/N08/native-compound-cost-process-tests-final.log'
assert '16 passed; 0 failed; 0 ignored;' in process_log.read_text(encoding='utf8')
before_path = root / 'artifacts/engine-product/N08/native-compound-cost-before-7wd9pn1f/result.json'
for source in load(before_path)['sources']:
    assert sha(source['snapshot']) == source['sha256']
    hashes[source['snapshot']] = source['sha256']
for p in [__file__, analysis_path, process_log, before_path, folder / 'failure.png',
          root / 'artifacts/engine-product/N08/native-compound-cost-before-7wd9pn1f/test-initializer-before.json',
          root / 'artifacts/engine-product/N08/native-compound-cost-process-tests.log',
          root / 'artifacts/engine-product/N08/native-compound-cost-lint-final.log']:
    hashes[str(p)] = sha(p)
record = dict(identity='n08-native-compound-cost-progress/1', status='BOUNDED_NATIVE_TIMING_IMPLEMENTED_AND_PAIRED',
              qualification='NOT_RUN', analysis=str(analysis_path), coverage=analysis['coverage'],
              nativeStats=analysis['nativeStats'], longestPipeFlush=analysis['longestPipeFlush'],
              playbackCommitRate=analysis['playbackCommitRate'], overload=analysis['overload'], progress=analysis['progress'],
              implementation='Explicit --trace-compound-cost, disabled by default, records at most64handlers and64atomic frame writes on stderr. Default bytes, clocks, admission, physics, commit/failure semantics and scheduler unchanged.',
              verification=dict(processTests=16, nativeSessionTests=20, playerLedgerTests=5,
                                realSessionEquivalence='66ticks x32actors trace-on/off; all non-timing receipt values, complete presentation/audio/UI and physical saves equal; exact64cap; quiet default stderr; no retained native process.'),
              inference='Ticks2–64 show advance+pose outside existing step at2.9803/4.863ms P50/P95, versus encoder0.5172/0.8373ms and atomic frame preparation0.2051/0.3882ms. These are wall times and the residual includes preflight/receipt work. Tick9 pipe flush25.9131ms overlaps a main pulse gap37.8304ms; this is correlation, not unique stall attribution.',
              nextAction='Reduce verified repeated work in the committed presentation path while preserving dynamic validation and complete pose/physics equality, then test the current ordinary entry without diagnostics. Keep main-loop stalls separately visible; do not weaken60Hz/100ms protection.',
              visualInspection='Inspected actual failure.png: complete neutral grid and blue actors, Combined144 atTick145, paused, no missing-resource placeholder.',
              initialFailure='Initial process test compile failed on5test Connection initializers missing the diagnostic counter; fixed those initializers to0. Original failed log and pre-edit test files retained; original15test assertions unchanged.',
              limitations=analysis['limitations'] + [
                  'Functional trace equivalence ran alongside a build; its timing is not performance evidence. The failed actual window ran separately on current Release receipts.',
                  '145commits are complete with zero omissions and normal cleanup, but4200draws/final PID-birth negatives were not reached.',
                  'Memory failure and elevated-terminal wait, user-deferred hearing, device/DPI/GPU/input/long-run and repeated workload acceptance remain unresolved.'
              ], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='native-compound-cost-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('原生合并请求增加默认关闭的64次handler/64次原子写出诊断；16项进程、20项会话、5项Player账本测试和真实32actor×66Tick开关对照通过，完整物理/呈现一致且默认stderr安静。隔离窗口Tick145/111绘制因100.282152ms积压失败，145次请求完整配对、0覆盖/遗漏；Tick2–64推进与姿态减step的P50/P95为2.9803/4.863ms，编码0.5172/0.8373ms、帧准备0.2051/0.3882ms。Tick9管道flush25.9131ms与主脉冲37.8304ms重叠；只证明相关，非CPU归因。排除暂停bootstrap后143原生间隔58.4956Hz；全部性能验收仍未通过。')
task['implementation']['remaining'][0] = '基于原生分段配对继续消除已确认的提交态呈现重复工作，保留全部动态验证/完整姿态和物理等价；重新验证无诊断普通入口并单独保留主进程停顿证据。不得把推进减step余量当姿态CPU；保持60Hz/100ms保护，完成全部负载/DPI/重复/真实呈现/输入/持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], verification=record['verification']), ensure_ascii=True))
