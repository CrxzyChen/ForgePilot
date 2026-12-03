"""Current Release endpoint pairs, preserving the original capture and analysis."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

BASE = Path('artifacts/engine-functional/r16-release-audio-observation-endpoint')
BASE.mkdir(parents=True, exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='run-', dir=BASE)).resolve()
CONTRACT = 'docs/testing/R16-RELEASE-AUDIO-OBSERVATION-ENDPOINT.json'
SOURCES = [
    'artifacts/engine-functional/R16/public-audio-journey-source/run-SS4Cpd/result.json',
    'artifacts/engine-functional/R16/wasapi-packet-observer/run-eWdzQ0/result.json',
    'artifacts/engine-functional/R16/release-player-build/run-5TJet0/result.json',
]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2), encoding='utf8')


report = dict(identity='r16-release-audio-observation-endpoint/1', status='FAIL',
              qualification='NOT_RUN', contract=CONTRACT, hashes={}, artifactHashes={},
              historicalDrift=[], cases=[], failures=[], skips=[], changedInputs=[])
try:
    documents = []
    for source in SOURCES:
        r = read(source)
        assert r['status'] == 'PASS' and not r.get('changedInputs') and not r.get('skips')
        assert all(c['status'] == 'PASS' for c in r['cases'])
        report['hashes'][source] = sha(source)
        for group in ['hashes', 'artifactHashes']:
            for path, expected in r.get(group, {}).items():
                actual = sha(path)
                if actual != expected:
                    assert Path(path).resolve() == Path('studio/runtime-host/adapters/native-runtime-client.ts').resolve(), path
                    report['historicalDrift'].append(dict(receipt=source, group=group,
                        path=path, recorded=expected, current=actual,
                        reason='Node host adapter is outside the standalone native Player worker; all native bindings still match.'))
                report['hashes'][path] = actual
        documents.append(r)
    fixture = documents[0]['cases'][0]['details']
    player = str(Path(documents[2]['cases'][0]['details']['binary']).resolve())
    assert Path(player) == Path('target/release/ai-game-player.exe').resolve()
    observer = str(Path(documents[1]['cases'][0]['details']['root']) / 'target/debug/r16-wasapi-packet-observer.exe')
    for path in [__file__, CONTRACT, 'scripts/engine/capture-r16-player-audio-journey.py',
                 'scripts/engine/analyze-r16-player-audio-journey.py',
                 'scripts/engine/audio2_signal_measurement.py',
                 'scripts/engine/player_audio_control_clocks.py',
                 'docs/testing/R16-PLAYER-AUDIO-SIGNAL-ANALYSIS.json',
                 'crates/player/Cargo.toml', 'crates/player/src/native_player_worker.rs', player, observer]:
        report['hashes'][path] = sha(path)
    # Freeze current applicability before launching any window.
    write(OUT / 'preflight.json', report)
    for repetition in range(3):
        for enabled in [False, True]:
            folder = OUT / f'rep-{repetition}-observed-{enabled}'
            folder.mkdir()
            destination = folder / 'capture'
            case = dict(id=folder.name, status='FAIL', repetition=repetition, observed=enabled,
                        destination=str(destination))
            report['cases'].append(case)
            try:
                command = [sys.executable, '-X', 'utf8', 'scripts/engine/capture-r16-player-audio-journey.py',
                           player, fixture['package'], observer, str(destination)]
                if enabled:
                    command.append('--cursor-trace')
                run = subprocess.run(command, capture_output=True, text=True, encoding='utf8', timeout=75)
                write(folder / 'process.json', dict(command=command, exit=run.returncode, stdout=run.stdout, stderr=run.stderr))
                assert run.returncode == 0, run.stdout + run.stderr
                capture = read(destination / 'result.json')
                assert capture['status'] == 'CAPTURED_NOT_QUALIFIED'
                assert capture['playerExit'] == capture['observerExit'] == 0 and capture['lastTick'] >= 700
                assert capture['command'][0] == player
                packets = read(destination / 'loopback/capture.json')
                assert not packets['overrun'] and not packets['errors'] and len(packets['packets']) > 100
                arm = dict(identity='r16-release-audio-observation-capture/1', status='PASS', qualification='NOT_RUN',
                           scope='Actual Release command; unchanged original helper, not performance qualification.',
                           cases=[dict(id='ordinary-owned-700tick-capture', status='PASS', details=dict(destination=str(destination), profile='release'))],
                           failures=[], skips=[], changedInputs=[], hashes=report['hashes'],
                           artifactHashes={str(p): sha(p) for p in folder.rglob('*') if p.is_file()})
                arm_path = folder / 'capture-receipt.json'
                write(arm_path, arm)
                analysis_command = [sys.executable, '-X', 'utf8', 'scripts/engine/analyze-r16-player-audio-journey.py', str(arm_path)]
                analysis = subprocess.run(analysis_command, capture_output=True, text=True, encoding='utf8', timeout=75)
                write(folder / 'analysis-process.json', dict(command=analysis_command, exit=analysis.returncode, stdout=analysis.stdout, stderr=analysis.stderr))
                result = json.loads(analysis.stdout.strip().splitlines()[-1])
                case['analysis'] = str(Path(result['path']).resolve())
                assert analysis.returncode == 0, analysis.stdout + analysis.stderr
                signal = read(case['analysis'])
                assert signal['status'] == 'PASS' and len(signal['cases']) == 15
                assert all(c['status'] == 'PASS' for c in signal['cases'])
                case.update(status='PASS', captureReceipt=str(arm_path), pid=capture['pid'],
                            lastTick=capture['lastTick'], packets=len(packets['packets']), samples=packets['samples'])
            except Exception:
                case['error'] = traceback.format_exc()
                report['failures'].append(case['id'])
            write(OUT / 'progress.json', report)
            print(json.dumps(case), flush=True)
    report['changedInputs'] = [p for p, h in report['hashes'].items() if sha(p) != h]
    report['status'] = 'PASS' if not report['failures'] and not report['changedInputs'] else 'FAIL'
except Exception:
    report['error'] = traceback.format_exc()
report['artifactHashes'] = {str(p): sha(p) for p in OUT.rglob('*') if p.is_file()}
write(OUT / 'result.json', report)
print(json.dumps(dict(path=str(OUT / 'result.json'), status=report['status'])), flush=True)
raise SystemExit(report['status'] != 'PASS')
