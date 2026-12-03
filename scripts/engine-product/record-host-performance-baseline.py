"""Start N08-02 with measured current costs, retaining the schema failure."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path):
    path = (ROOT/path).resolve()
    hashes[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


failed_path = Path('artifacts/engine-functional/N08/host-player-window-baseline/run-NPuLXV/result.json')
review_path = Path('artifacts/engine-functional/N08/host-player-frame-identity-review/run-ZoXwfG/result.json')
build_path = Path('artifacts/engine-product/N04/player-release-build-Frddc8/result.json')
failed, review, build = [bind(p) for p in [failed_path, review_path, build_path]]
assert failed['status'] == 'FAIL' and len(failed['failures']) == 3
assert all('assert(gpu.every' in c['error'] for c in failed['cases'])
assert review['status'] == 'PASS' and len(review['cases']) == 4
assert review['failures'] == review['skips'] == review['changedInputs'] == []
for p, expected in {**review['hashes'], **review['artifactHashes']}.items():
    assert sha(p) == expected, p
    hashes[p] = expected
assert build['status'] == 'PASS' and build['changedInputs'] == []
assert sha(build['log']) == build['logHash']
negative = review['cases'][-1]['details']
assert len(negative['rejected']) == 11 and negative['originalRawUnchanged']
rows = []
for case in review['cases'][:3]:
    detail = case['details']
    assert case['status'] == 'PASS' and detail['qualification'] == 'NOT_RUN'
    assert detail['frames'] == 1320 and detail['measuredFrames'] == 600
    assert detail['frameWindow'] == [121, 720] and detail['dpi'] == 1
    assert detail['starts'] == detail['stops'] == 32 and detail['failures'] == []
    assert detail['coldReadyStatus'] == 'NOT_AVAILABLE_RAW_LAUNCH_CLOCK_NOT_RECORDED'
    assert detail['firstSubmittedUnixMsUpper'] is None
    assert detail['afterExitObservation'] == 'LATER_REVIEW'
    assert detail['afterExit']['processes'][0]['status'] == 'NOT_RUN'
    raw = bind(Path(detail['raw']))
    assert raw['end']['code'] == 0 and raw['end']['signal'] is None
    output = [json.loads(line) for line in raw['stdout'].strip().splitlines()]
    window = next(r for r in output if r.get('kind') == 'ai-game-player/window-smoke')
    assert window['commitLedger']['status'] == 'MEASURED'
    assert window['gpuFrameTimings']['version'] == 'player-gpu-frame-profile/2'
    rows.append(dict(repetition=detail['repetition'], dpi=detail['dpi'], sourceFrames=detail['frames'], measuredFrames=detail['measuredFrames'], values=detail['values'], sourceTickInterval=detail['sourceTickInterval'], sourceCommits=len(window['commitLedger']['commits']), sourceTickTimestampAvailability='NOT_PRESENT_IN_COMMIT_LEDGER', raw=detail['raw']))
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='host-performance-baseline-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='host-performance-baseline-progress/1', status='CURRENT_PLAYER_COST_BASELINE_REVIEWED', qualification='NOT_RUN', build=build_path.as_posix(), originalFailure=failed_path.as_posix(), review=review_path.as_posix(), rows=rows, negativeControls=negative['rejected'], hashes=hashes, limitations=[
    'Three current Release Player windows completed 1320 presentations each; fixed 600-frame post-warmup cost windows and every original post-capture assertion/budget pass after strict v2 identity validation.',
    'Original 0/3 failure remains unchanged: the prior verifier requires removed GPU frame fields. The compatibility view uses exact complete observation equality, not timestamp-nearest/ordinal pairing. Eleven corrupt identity/timestamp controls are rejected. No runtime rerun or raw mutation.',
    'Only actual DPI1 callback wall, GPU main pass and owned process costs are covered. Uploads, compute, queue wait, composed visibility, physical input and other DPI qualifications remain separate.',
    'Raw launch clock is absent; cold-ready timing is unavailable. Independent after-exit PID/birth observation occurs during review, later than capture.',
    'The opt-in commit ledger contains ordered successful ticks and simulation durations but no per-commit monotonic completion timestamps. Low simulation/draw time and presentation counts do not qualify sustained 60 Hz.',
    'N08-01 memory failure, Windows heap observer privilege failure and N06 listening deferral remain. No acceptance item is completed by this baseline; no installation or publication.'
])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] in ['NOT_STARTED', 'IMPLEMENTING'] and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['status'] = 'IMPLEMENTING'
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
task['implementation'] = dict(status='PLAYER_CURRENT_COST_BASELINE_ONLY', completed=[
    '硬件身份与采用的参考机一致；当前源码 Release Player 构建成功，保留编译日志和现有警告。',
    '三个普通入口窗口各完成 1320 呈现；原观察器因 GPU v2 已移除 frame 字段而 0/3 失败，原记录未改写。',
    '按 CPU/GPU 完整 observation 身份一一校验后，只在内存兼容视图加入实际 presentation 编号；重放全部原采集后断言，固定600帧窗口预算三组通过，11个身份/时戳负控拒绝。DPI1 回调P95约2.05–2.15ms，GPU主通道P95约0.43ms。'
], remaining=[
    '补齐真实提交的单调完成时刻及持续60Hz证据；当前commit ledger只有Tick顺序和模拟耗时，不能用呈现数替代提交吞吐。',
    '继续普通Studio入口、其他适用DPI、完整GPU/合成呈现和输入到可见资格，分别保留CPU、GPU和实际可见边界。',
    '原始记录缺启动墙钟，冷启动就绪时间保持不可用；当前成本基线不完成任何N08-02验收项。N08-01内存与Windows堆特权限制仍待解决。'
])
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], rows=rows), ensure_ascii=False))
