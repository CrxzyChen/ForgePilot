"""Retain current 3d and 2d ordinary results without promoting qualification."""
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes = {}


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        assert sha(p) == h, p
        hashes[p] = h


previous = 'artifacts/engine-product/N08/animation-clock-sharing-progress-5c9qu5fi/result.json'
bind(read(previous)['hashes'])
include(previous)
rows = []
for preset, gate_path in zip(['3d', '2d'], sys.argv[1:], strict=True):
    gate = read(gate_path)
    assert len(gate['cases']) == 1 and gate['skips'] == gate['changedInputs'] == []
    assert len(gate['failures']) == (0 if gate['status'] == 'PASS' else 1)
    assert gate['cases'][0]['status'] == gate['status']
    bind(gate['hashes'])
    bind(gate['artifactHashes'])
    include(gate_path)
    paths = [p for p in gate['artifactHashes'] if pathlib.Path(p).name == 'result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
    assert len(paths) == 1
    raw_path = pathlib.Path(paths[0])
    raw = read(raw_path)
    assert raw['status'] == gate['status']
    ledger = read(raw_path.parent / 'ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    if raw['status'] == 'PASS':
        assert raw['retirement'] == dict(checked=13, alive=[])
        assert raw['exit'] == dict(code=0, signal=None) and len(raw['negativeControls']) == 12
        m = raw['measurement']
        assert m['profile']['preset'] == preset and m['drawCallbacks'] == 4200
        assert m['commitWindow']['intervals'] == 3600 and len(m['segments']) == 6
        assert raw['pause']['afterHold'] == dict(tick=raw['pause']['tick'], status='paused')
        assert raw['sourcePreserved'] and raw['audioClosed']['liveCursors'] == 0
    else:
        assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
    rows.append(dict(preset=preset, gate=gate_path, raw=str(raw_path), status=raw['status'],
                     measurement=raw.get('measurement'), progress=raw.get('progress'),
                     error=raw.get('error'), overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'),
                     commits=len(ledger['commits']), ledger='COMPLETE', omitted=0,
                     retirement=raw.get('retirement'), exit=raw.get('exit', raw.get('cleanupExit'))))

assert len(rows) == 2
for name in ['3d-prepare', '3d-window', '2d-prepare', '2d-window', 'presets-lint']:
    p = root / ('artifacts/engine-product/N08/animation-clock-sharing-' + name + '.log')
    include(p)
    if name == 'presets-lint':
        assert not p.read_text(encoding='utf8').strip()
include(__file__)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('clock-sharing-presets-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='clock-sharing-presets-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-clock-sharing-presets/1', status='MEASURED', qualification='NOT_RUN', previous=previous,
              windows=rows, limitations=['One current window per preset; not three repetitions, full GPU/OS frames, physical input or stability acceptance.',
              'Native commit cadence, simulation CPU, draw callback CPU and draw-start cadence remain separate. All previous numeric failures and user/device deferrals remain.'], hashes=hashes)
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('共享动画时钟后继续采集原规模普通3D和2D入口，各保留完整账本、几何、暂停保持与进程回收：' + '；'.join(r['preset'] + '窗口' + r['status'] + '、' + str(r['commits']) + '提交/' + str(r['progress'].get('frames')) + '绘制' for r in rows) + '。各预设仅单窗口，未提升持续提交、完整帧/输入或CPU/GPU/OS验收状态。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), windows=[{k:r[k] for k in ['preset','status','commits','progress']} for r in rows], boundFiles=len(hashes)), ensure_ascii=True))
