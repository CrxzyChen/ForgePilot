"""Owned terminal device-loss control using the existing development injection."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()


current_path = ROOT/'artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json'
baseline_path = ROOT/'artifacts/engine-functional/r16-player-gpu-close-build/prepared-kh1Xoj/build-binding.json'
current, baseline = read(current_path), read(baseline_path)
hashes = {**current['sourceHashes'], **current['protectedHashes']}
fixture_gate = read(ROOT/'artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json')
package = Path(next(p for p in fixture_gate['hashes'] if p.endswith('input-latency.player.json')))
for p, h in fixture_gate['hashes'].items():
    if Path(p).resolve().is_relative_to(package.parent.resolve()): hashes[p] = h
for binding in [current, baseline]: hashes[binding['executable']] = binding['executableSha256']
for p, h in hashes.items(): assert sha(p) == h, p
for p in [current_path, baseline_path, Path(__file__), ROOT/'docs/testing/R16-GPU-FAULT-WINDOW-RETIREMENT-v1.json']:
    hashes[str(p.resolve())] = sha(p)
base = ROOT/'artifacts/engine-functional/r16-gpu-fault-window-retirement'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = dict(identity='r16-gpu-fault-window-retirement/1', status='RUNNING', hashes=hashes, cases=[], qualification='NOT_RUN', formalAdmission=False)
(out/'preactor.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
for label, binding in [('baseline', baseline), ('current', current)]:
    folder = out/label
    folder.mkdir()
    command = [binding['executable'], '--package', str(package), '--native-window-input-trace', '--native-audio-cursor-trace', '--profile-frames', '120']
    env = os.environ.copy()
    env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
    env['AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME'] = '120'
    case = dict(label=label, command=command, injection={'AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME':'120'}, status='FAIL')
    child = None
    try:
        with (folder/'stdout.jsonl').open('xb') as stdout, (folder/'stderr.jsonl').open('xb') as stderr:
            before_mono, before_utc = time.perf_counter_ns(), time.time_ns()
            child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
            case['pid'] = child.pid
            case['exit'] = child.wait(timeout=20)
            after_utc, after_mono = time.time_ns(), time.perf_counter_ns()
        case.update(startUtcNs=str(before_utc), endUtcNs=str(after_utc), elapsedMonotonicNs=str(after_mono-before_mono), forced=False)
        assert abs((after_utc-before_utc)-(after_mono-before_mono)) <= 20_000_000, 'CLOCK_BRIDGE_DRIFT'
        outputs = [json.loads(s) for s in (folder/'stdout.jsonl').read_text(encoding='utf8').splitlines()]
        stderr_text = (folder/'stderr.jsonl').read_text(encoding='utf8')
        trace = []
        for line in stderr_text.splitlines():
            try: row = json.loads(line)
            except ValueError: continue
            if row.get('kind') == 'native-window-input-trace/1': trace.append(row)
        assert trace and [r['sequence'] for r in trace] == list(range(len(trace)))
        present = [r for r in trace if r['stage'] == 'present-submitted']
        case['finalPresentToExitUpperMs'] = (after_utc-int(present[-1]['clockBridge']['unixBeforeNs']))/1e6
        assert 0 <= case['finalPresentToExitUpperMs'] <= 2000
        if label == 'baseline':
            assert case['exit'] != 0 and 'panicked' in stderr_text and 'Buffer::map_async' in stderr_text
            case['status'] = 'EXPECTED_BASELINE_PANIC'
        else:
            assert case['exit'] == 0 and 'panicked' not in stderr_text
            ended = [r for r in trace if r['stage'] == 'window-loop-ended']
            assert len(ended) == 1 and ended[0]['details']['failure'] is None
            smoke = next(r for r in outputs if r.get('kind') == 'ai-game-player/window-smoke')
            gpu = smoke['gpuFrameTimings']
            assert gpu == ended[0]['details']['gpuFrameTimings']
            assert smoke['framesPresented'] == 120 and smoke['deviceRecoveryAttempts'] == 0
            assert gpu['status'] == 'FAIL' and gpu['reason'].startswith('GPU_PROFILE_SCOPED_ERROR:') and gpu['scopeErrors']
            ui = smoke['nativeUiRetirement']
            assert ui == ended[0]['details']['nativeUiRetirement'] and ui['status'] == 'completed'
            assert ui['after']['closed'] and ui['after']['glyphResidency']['entries'] == 0
            audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
            assert audio['status'] == 'complete' and audio['retired'] and audio['failure'] is None and not audio['truncated']
            starts = [r['voice']['id'] for r in audio['records'] if r['stage'] == 'device-start-accepted']
            stops = [r['voice']['id'] for r in audio['records'] if r['stage'] == 'device-stop-issued']
            assert len(starts) == len(stops) == 32 and set(starts) == set(stops)
            case.update(status='PASS_EXPLICIT_GPU_FAILURE_AND_RETIREMENT', gpu=gpu, ui=ui, audioPairs=32)
    except Exception:
        case['error'] = traceback.format_exc()
    finally:
        if child is not None and child.poll() is None:
            child.kill(); child.wait(timeout=5)
            case['forced'] = True
    report['cases'].append(case)
    (folder/'process.json').write_text(json.dumps(case, indent=2)+'\n', encoding='utf8')
    print(json.dumps({k:case.get(k) for k in ['label','status','exit','finalPresentToExitUpperMs','error']}), flush=True)
report['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
report['artifactHashes'] = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
report['status'] = 'PASS_SCOPED_FAULT_RETIREMENT' if [c['status'] for c in report['cases']] == ['EXPECTED_BASELINE_PANIC','PASS_EXPLICIT_GPU_FAILURE_AND_RETIREMENT'] and not report['changedInputs'] else 'FAIL'
(out/'result.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out/'result.json'), status=report['status'])), flush=True)
sys.exit(report['status'] != 'PASS_SCOPED_FAULT_RETIREMENT')
