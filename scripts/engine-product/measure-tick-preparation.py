"""Bounded ordinary Player stage diagnosis; never performance qualification."""
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(base/'build-binding.json')
fixture = read(base/'baseline.json')['package']
out = Path(tempfile.mkdtemp(prefix='tick-preparation-window-', dir=root/'artifacts/engine-product/N08'))
hashes = {**binding['sourceHashes'], binding['executable']: binding['executableSha256'], fixture['path']: fixture['sha256'], str(Path(__file__).resolve()): sha(__file__)}
command = [binding['executable'], '--package', fixture['path'], '--native-window-input-trace', '--profile-frames', '3000']
report = dict(identity='tick-preparation-window/1', status='RUNNING', qualification='NOT_RUN_DIAGNOSTIC', command=command, hashes=hashes, warmupTicks=600, selection={'AI_GAME_PLAYER_WORKER_PROFILE': '3600'}, hardware=read(base/'hardware.json'))
def save(): (out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
def stats(values):
    assert values and all(math.isfinite(v) and v >= 0 for v in values)
    ordered = sorted(values)
    return dict(count=len(values), mean=sum(values)/len(values), p50=ordered[math.ceil(len(values)*.5)-1], p95=ordered[math.ceil(len(values)*.95)-1], maximum=max(values))
try:
    for p, h in hashes.items(): assert sha(p) == h, p
    save(); print(json.dumps(dict(out=str(out), status='MEASURING')), flush=True)
    env = {**os.environ, 'AI_GAME_PLAYER_WORKER_PROFILE': '3600'}
    if len(sys.argv)>2 and sys.argv[2]=='inline':
        env['AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC']='1'
        report['selection']['AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC']='1'
    started = time.monotonic()
    with (out/'stdout.txt').open('xb') as stdout, (out/'stderr.txt').open('xb') as stderr:
        child = subprocess.run(command, cwd=root, env=env, stdout=stdout, stderr=stderr, timeout=160, creationflags=subprocess.CREATE_NO_WINDOW)
    report.update(exitCode=child.returncode, elapsedSeconds=time.monotonic()-started)
    assert child.returncode == 0
    lines = [json.loads(v) for v in (out/'stderr.txt').read_text(encoding='utf8').splitlines() if v.startswith('{')]
    traces = [v for v in lines if v.get('version') == 'native-worker-cost-profile/1']
    assert len(traces) == 1
    trace = traces[0]; assert trace['status'] == 'MEASURED' and trace['omittedTicks'] == 0 and not trace['pending']
    rows = trace['rows']; assert len(rows) >= 3000 and all(r['status'] == 'completed' for r in rows)
    for a, b in zip(rows, rows[1:]): assert a['tick'] == b['beforeTick'] and a['session'] == b['beforeSession'] and a['revision'] == b['beforeRevision']
    samples = [r for r in rows if 600 < r['tick'] <= 3000]; assert len(samples) == 2400
    keys = ['stepMs', 'snapshotMs', 'controllerMs', 'outputAdmissionMs', 'workerTotalMs', 'workerResidualMs', 'stepResidualMs']
    report['metrics'] = {key: stats([r[key] for r in samples]) for key in keys}
    stages = samples[0]['stepPhases']
    report['phases'] = {name: dict(ms=stats([r['stepPhases'][name]['ms'] for r in samples]), units=stats([r['stepPhases'][name]['units'] for r in samples])) for name in stages}
    details=samples[0].get('preparationDetails',{})
    report['details']={name:dict(ms=stats([r['preparationDetails'][name]['ms'] for r in samples]),units=stats([r['preparationDetails'][name]['units'] for r in samples])) for name in details}
    consumer=[r for r in lines if r.get('version')=='native-pose-preparation-cost/1' and 600<r['tick']<=3000]
    if not report['selection'].get('AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC'):
        assert len(consumer)==2400 and all(r['actors']==32 for r in consumer)
        assert [(r['tick'],r['session'],r['revision']) for r in consumer]==[(r['tick'],r['session'],r['revision']) for r in samples]
        report['consumer']={key:stats([r[key] for r in consumer]) for key in ['mathMs','packingMs','admissionMs','paletteMs','reservedBytes']}
    for r in samples:
        assert sum(v['ms'] for v in r['stepPhases'].values()) <= r['stepMs'] + 1e-6
        assert sum(r[k] for k in ['stepMs','snapshotMs','controllerMs','outputAdmissionMs']) <= r['workerTotalMs'] + 1e-6
    for p, h in hashes.items(): assert sha(p) == h, p
    report['status'] = 'MEASURED_NOT_QUALIFIED'
except Exception as error:
    report.update(status='FAIL', error=str(error))
finally:
    save(); print(json.dumps(dict(out=str(out), status=report['status'], metrics=report.get('metrics'), phases=report.get('phases'), error=report.get('error'))), flush=True)
if report['status'] == 'FAIL': sys.exit(1)
