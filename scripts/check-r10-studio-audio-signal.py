import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys

root = Path.cwd()
flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
prepared = subprocess.run(['node', 'scripts/prepare-r10-studio-audio-signal.ts'] + [flag for flag in ['--lifecycle','--concurrency'] if flag in sys.argv], capture_output=True, text=True, encoding='utf-8', timeout=120, creationflags=flags)
if prepared.returncode:
    print(prepared.stdout + prepared.stderr)
    sys.exit(prepared.returncode)
out = Path(json.loads(prepared.stdout.strip().splitlines()[-1])['out'])
(out / 'prepare.log').write_text(prepared.stdout + prepared.stderr, encoding='utf-8')
spec = json.loads((out / 'fixture.json').read_text(encoding='utf-8'))['spec']
report = {'status': 'FAIL', 'rounds': [], 'hardwareSignalCaptured': False, 'listeningQualified': False, 'performanceQualification': False}
digest = lambda path: hashlib.sha256(Path(path).read_bytes()).hexdigest()

def identities():
    for name in ['inputs.json', 'generated.json']:
        for path, expected in json.loads((out / name).read_text(encoding='utf-8')).items():
            assert digest(path) == expected, f'Input changed: {path}'

def between(value, bounds, label):
    assert bounds[0] <= value <= bounds[1], f'{label}: {value} not in {bounds}'

try:
    identities()
    env = dict(os.environ)
    env.pop('ELECTRON_RUN_AS_NODE', None)
    process = subprocess.run([str(root / 'node_modules/electron/dist/electron.exe'), str(out / 'main.cjs')], env=env, capture_output=True, text=True, encoding='utf-8', timeout=120, creationflags=flags)
    (out / 'electron.log').write_text(process.stdout + process.stderr, encoding='utf-8')
    assert process.returncode == 0, f'Electron exit {process.returncode}: {process.stderr[-1000:]}'
    captured = json.loads((out / 'capture.json').read_text(encoding='utf-8'))
    assert captured['status'] == 'CAPTURED', captured
    assert len(captured['results']) == spec['repetitions']
    limits = spec['assertions']
    for index in range(spec['repetitions']):
        raw = json.loads((out / f'round-{index}.json').read_text(encoding='utf-8'))
        assert raw['status'] == 'CAPTURED' and not raw['errors'], raw.get('error')
        assert [c['id'] for c in raw['captures']] == spec['stages']
        metrics = []
        previous_end = -1
        for capture in raw['captures']:
            samples, rate = capture['samples'], capture['rate']
            assert rate == raw['sampleRate'] and rate > 0
            assert len(samples) == math.ceil(rate * spec['captureSeconds'])
            assert capture['firstFrame'] > previous_end
            previous_end = capture['firstFrame'] + len(samples) - 1
            assert sum(not math.isfinite(x) for x in samples) <= limits['maxNonfiniteSamples']
            rms = math.sqrt(sum(x * x for x in samples) / len(samples))
            peak = max(abs(x) for x in samples)
            crossings = sum(a <= 0 < b for a, b in zip(samples, samples[1:]))
            frequency = crossings * rate / len(samples)
            row = {'id': capture['id'], 'frames': len(samples), 'firstFrame': capture['firstFrame'], 'rms': rms, 'peak': peak, 'frequencyHz': frequency}
            metrics.append(row)
            if capture['id'] in ['bus-mute', 'global-pause', 'guest-pause', 'stop']:
                assert peak <= limits['silencePeakMax'], row
            else:
                between(frequency, limits['frequencyHz'], capture['id'] + ' frequency')
                if capture['id'] == 'loop':
                    between(rms, limits['fullGainRms'], 'full RMS')
                    between(peak, limits['fullGainPeak'], 'full peak')
                else:
                    between(rms / metrics[0]['rms'], limits['halfGainRmsRatio'], capture['id'] + ' gain ratio')
        for field in ['loads', 'decodes', 'starts']:
            assert raw['work'][field] == limits[field], raw['work']
        for field in ['activeVoices', 'residentBytes', 'reservedBytes']:
            assert raw['work'][field] == limits['final' + field[0].upper() + field[1:]], raw['work']
        if 'lifecycle' in spec:
            policy = spec['lifecycle']
            assert len(raw['lifecycle']) == policy['cycles']
            assert raw['finalContextState'] == policy['finalContextState']
            previous = raw['work']
            for cycle, row in enumerate(raw['lifecycle']):
                assert row['cycle'] == cycle
                running, stopped = row['running'], row['stopped']
                assert running['activeVoices'] == policy['perCycle']['runningVoices']
                assert running['residentBytes'] == policy['perCycle']['residentBytes']
                assert running['reservedBytes'] == 0
                for field in ['loads', 'decodes', 'starts']:
                    assert running[field] - previous[field] == policy['perCycle']['additional' + field[0].upper() + field[1:]]
                    assert stopped[field] == running[field]
                assert stopped['activeVoices'] == policy['perCycle']['afterStopVoices']
                assert stopped['residentBytes'] == policy['perCycle']['afterStopResidentBytes']
                assert stopped['reservedBytes'] == policy['perCycle']['afterStopReservedBytes']
                previous = stopped
        concurrent_metrics = []
        if 'concurrency' in spec:
            policy = spec['concurrency']
            expected = policy['expected']
            c = raw['concurrency']
            assert c['rejected'] == expected['overflowError']
            assert c['before'] == c['after'], 'Rejected replacement changed counters'
            assert c['before']['activeVoices'] == policy['voices']
            assert c['before']['residentBytes'] == expected['residentBytes']
            for field in ['loads','decodes','starts']:
                assert c['before'][field] - c['baseline'][field] == expected['additional'+field[0].upper()+field[1:]]
            assert all(c['stopped'][field] == 0 for field in ['activeVoices','residentBytes','reservedBytes'])
            assert [v['id'] for v in c['captures']] == ['concurrent-before','concurrent-after','concurrent-stop']
            for v in c['captures']:
                samples = v['samples']
                assert len(samples) == math.ceil(v['rate'] * spec['captureSeconds'])
                assert all(math.isfinite(x) for x in samples)
                rms = math.sqrt(sum(x*x for x in samples)/len(samples))
                peak = max(abs(x) for x in samples)
                hz = sum(a <= 0 < b for a,b in zip(samples,samples[1:])) * v['rate']/len(samples)
                concurrent_metrics.append({'id':v['id'],'rms':rms,'peak':peak,'frequencyHz':hz})
                if v['id'] == 'concurrent-stop':
                    assert peak <= expected['stopPeakMax']
                else:
                    between(rms,expected['signalRms'],'concurrent RMS')
                    between(hz,expected['frequencyHz'],'concurrent frequency')
                    assert peak <= expected['peakMax']
            between(concurrent_metrics[1]['rms']/concurrent_metrics[0]['rms'], expected['afterRejectionRmsRatio'], 'rejection signal continuity')
        report['rounds'].append({'round': index, 'metrics': metrics, 'concurrencyMetrics': concurrent_metrics, 'work': raw['work'], 'lifecycleCycles': len(raw.get('lifecycle', [])), 'finalContextState': raw['finalContextState'], 'rawSha256': digest(out / f'round-{index}.json')})
    identities()
    report.update(status='PASS', versions=captured['versions'], hashesVerified=True, graphSignalCaptured=True)
except Exception as error:
    report['error'] = str(error)
finally:
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'out': str(out), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
