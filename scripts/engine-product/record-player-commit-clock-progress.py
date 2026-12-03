"""Record bounded observer delivery without converting measurements into qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path = Path(sys.argv[1]).resolve()
gate = json.loads(gate_path.read_text(encoding='utf8'))
assert gate['identity'] == 'engine-product-development/1' and gate['task'] == 'player-commit-clock-window'
assert gate['status'] == 'PASS' and len(gate['cases']) == 3
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
hashes = {**gate['hashes'], **gate['artifactHashes'], str(gate_path):sha(gate_path), str(Path(__file__).resolve()):sha(__file__)}
for p, h in hashes.items():
    assert sha(ROOT/p) == h, p
rows = []
for case in gate['cases']:
    assert case['status'] == 'PASS'
    d = case['details']; clock = d['commitClock']
    assert clock['status'] == 'MEASURED' and clock['qualification'] == 'NOT_RUN'
    assert len(d['negativeControls']) == 14 and len(set(d['negativeControls'])) == 14
    assert clock['fixedWindow']['firstTick'] == 120 and clock['fixedWindow']['lastTick'] == 720
    assert clock['fixedWindow']['intervals'] == 600 and len(clock['segments']) == 5
    assert d['frames'] == 1320 and d['frameWindow'] == [121, 720] and d['measuredFrames'] == 600
    assert d['starts'] == d['stops'] == 32 and d['failures'] == []
    assert d['firstSubmittedUnixMsUpper'] >= 0 and d['afterExit']['processes'][0]['status'] == 'NOT_RUN'
    rows.append(dict(repetition=d['repetition'], clock=clock, costs=d['values'], firstSubmittedUnixMsUpper=d['firstSubmittedUnixMsUpper']))
before_path = ROOT/'artifacts/engine-product/N08/commit-clock-before-q0efn5w9/result.json'
before = json.loads(before_path.read_text(encoding='utf8'))
assert before['status'] == 'MISSING_COMPLETION_CLOCK_CONFIRMED'
assert sha(before['priorRaw']) == before['priorRawSha256']
hashes[before['priorRaw']] = before['priorRawSha256']
hashes[str(before_path)] = sha(before_path)
for item in before['sources']:
    assert sha(item['snapshot']) == item['sha256']
    hashes[item['snapshot']] = item['sha256']
out = Path(tempfile.mkdtemp(prefix='player-commit-clock-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='player-commit-clock-progress/1', status='PLAYER_COMMIT_CLOCK_MEASURED', qualification='NOT_RUN',
              gate=str(gate_path), before=str(before_path), rows=rows, hashes=hashes,
              limitations=['Three current-DPI ordinary Player short windows only; no new throughput tolerance or qualification threshold.',
                           'Successful step hook timestamps precede projection/reply; callback, GPU pass, presentation submission and visible composition remain distinct.',
                           'Studio commit completion timestamps and sustained throughput qualification remain; memory failure, Windows diagnostic privilege gate and listening deferral remain.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
impl = task['implementation']; impl['status'] = 'PLAYER_COMMIT_CLOCK_MEASURED'
impl['completed'].append('Player 按需账本新增有界单调提交完成时刻；5项账本/真实Worker状态对照测试通过。当前Release三组普通窗口各1320呈现，固定Tick120–720的600间隔完成测量；14项异常时戳负控拒绝，原CPU/GPU/进程成本断言保留并通过。新的原始记录保留启动墙钟。')
impl['remaining'] = [
    'Player已测短窗口提交时刻与吞吐，仍需Studio真实提交时刻及适用档案持续60Hz资格；不得将短窗口MEASURED或低回调耗时记作验收通过。',
    '继续普通Studio入口、其他适用DPI、完整GPU/合成呈现和输入到可见资格，分别保留CPU、GPU和实际可见边界。',
    '新采集补齐启动墙钟，历史缺失记录不重写；本次不完成N08-02验收项。N08-01内存失败、Windows堆特权限制和N06听音暂缓仍保留。',
]
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], rows=rows), ensure_ascii=False))
