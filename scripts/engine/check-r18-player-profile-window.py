"""Collect and independently check a real 4200-presentation ordinary Player window.

This proves collector coverage, not the R18 numerical qualification matrix.
"""
import copy
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def json_lines(path):
    return [json.loads(line) for line in Path(path).read_text(encoding='utf8').splitlines()
            if line.startswith('{')]


def verify(smoke, events):
    assert smoke['ok'] is True and smoke['framesPresented'] == 4200
    assert smoke['renderer'] == 'wgpu-surface' and smoke['capturedGpuFrame'] is False
    assert smoke['deviceRecoveryAttempts'] == 0
    assert any(kind in smoke['staticMeshResources']['adapter'] for kind in ['DiscreteGpu', 'IntegratedGpu'])
    assert all(e['stage'] != 'trace-truncated' for e in events)
    assert [e['sequence'] for e in events] == list(range(len(events)))
    configured = [e for e in events if e['stage'] == 'configured']
    assert len(configured) == 1 and configured[0]['details']['paused'] is False and configured[0]['details']['hold'] is False
    ended = [e for e in events if e['stage'] == 'window-loop-ended']
    assert len(ended) == 1 and ended[0]['details']['failure'] is None
    details = ended[0]['details']
    cpu, gpu = details['completeFrameTimings'], details['gpuFrameTimings']
    assert gpu == smoke['gpuFrameTimings']
    assert cpu['status'] == gpu['status'] == 'MEASURED'
    assert cpu['pendingCallbacks'] == 0
    assert len(cpu['discards']) == cpu['discardedIntervals']
    for discarded in cpu['discards']:
        assert discarded['reason'] and discarded['observedCallbacks'] > 0
        assert math.isfinite(discarded['observedCpuMs']) and discarded['observedCpuMs'] >= 0
    assert cpu['completedPresentations'] == 4200
    assert cpu['unretainedUnsampled']['presentations'] == 0
    assert gpu['capacity'] == gpu['queryPairs'] == 4200 and gpu['omittedSubmissions'] == 0
    assert gpu['readback'] == 'AFTER_WINDOW_LOOP' and gpu['scopeErrors'] == []
    assert gpu['timestampPeriodNs'] > 0 and math.isfinite(gpu['timestampPeriodNs'])
    rows, samples = cpu['rows'], gpu['samples']
    presents = [e for e in events if e['stage'] == 'present-submitted']
    assert len(rows) == len(samples) == len(presents) == len(smoke['frameTimings']) == 4200
    ids, ticks = set(), []
    for i, (row, sample, present) in enumerate(zip(rows, samples, presents)):
        assert row['presentation'] == i+1 and row['sampled'] is True and row['capture'] is False
        observation = row['observation']
        assert observation == sample['observation'] == present['details']['observation']
        assert observation['id'] not in ids
        ids.add(observation['id'])
        assert observation['projectId'] == smoke['projectId']
        assert row['tick'] == observation['tick'] == present['tick'] == smoke['frameTimings'][i]['tick']
        assert row['source'] == observation['source'] and row['scopeEpoch'] == observation['scopeEpoch']
        assert row['deviceGeneration'] == sample['deviceGeneration'] == observation['deviceGeneration'] == 1
        assert row['hostCallbacks'] >= 1 and row['hostCompletePresentationMs'] >= 0
        assert math.isfinite(row['hostCompletePresentationMs'])
        assert sample['presentSubmitted'] is True
        start, end = int(sample['rawStart']), int(sample['rawEnd'])
        assert 0 <= start <= end < 2**64
        duration = (end-start)*gpu['timestampPeriodNs']/1e6
        assert math.isfinite(sample['renderPassMs']) and abs(duration-sample['renderPassMs']) < 1e-9
        ticks.append(row['tick'])
    assert ticks == sorted(ticks) and ticks[-1] > ticks[0]
    dimensions = sorted(set((p['details']['width'], p['details']['height']) for p in presents))
    assert all(w > 0 and h > 0 for w, h in dimensions)
    assert sum(r['hostCallbacks'] for r in rows) + sum(d['observedCallbacks'] for d in cpu['discards']) == cpu['observedCallbacks']
    assert abs(sum(r['hostCompletePresentationMs'] for r in rows)-cpu['completedCpuMs']) < 1e-6
    assert abs(sum(d['observedCpuMs'] for d in cpu['discards'])-cpu['discardedCpuMs']) < 1e-6
    assert abs(cpu['observedCpuMs']-cpu['completedCpuMs']-cpu['discardedCpuMs']) < 1e-6
    return dict(warmupPresentations=600, measuredPresentations=3600, matchedGpuPairs=4200,
                distinctDisplayedTicks=len(set(ticks)), firstDisplayedTick=ticks[0], lastDisplayedTick=ticks[-1],
                traceEvents=len(events), discardedIntervals=cpu['discardedIntervals'], physicalSurfaceDimensions=dimensions,
                source=rows[0]['source'], adapter=smoke['staticMeshResources']['adapter'])


def main():
    base = Path(sys.argv[1]).resolve()
    assert base.is_relative_to(ROOT/'artifacts/engine-functional/r18-player-profile-window')
    build, baseline = read(base/'build-binding.json'), read(base/'baseline.json')
    out = base/'window'
    out.mkdir()
    binary, package = build['executable'], baseline['package']['path']
    hashes = {**build['sourceHashes'], **build['protectedHashes'], binary: build['executableSha256'],
              package: baseline['package']['sha256'], str(Path(__file__).resolve()): sha(__file__)}
    # Capture the complete package directory, including referenced resource bytes.
    hashes.update({str(p): sha(p) for p in Path(package).parent.rglob('*') if p.is_file()})
    assert all(sha(p) == h for p, h in hashes.items())
    command = [binary, '--package', package, '--native-window-input-trace', '--profile-frames', '4200']
    write(out/'contract.json', dict(command=command, hashes=hashes, timeoutSeconds=210,
        scope='Actual ordinary Player collection coverage. No physical input, full-frame or memory qualification.',
        qualification='NOT_RUN', formalAdmission=False))
    cli_controls = []
    selections = [
        ('missing-trace', ['--profile-frames', '1'], 'requires ordinary native window trace'),
        ('overflow', ['--native-window-input-trace', '--profile-frames', '4201'], 'requires 1..4200 presentations'),
        ('missing-count', ['--native-window-input-trace', '--profile-frames'], 'requires 1..4200 presentations'),
        ('smoke-conflict', ['--native-window-input-trace', '--profile-frames', '1', '--smoke', '1'], 'cannot combine with --smoke'),
        ('ordinary-smoke', ['--smoke', '1'], None),
    ]
    for name, flags, error in selections:
        cmd = [binary, '--package', package, *flags]
        with (out/f'cli-{name}-stdout.txt').open('xb') as so, (out/f'cli-{name}-stderr.txt').open('xb') as se:
            completed = subprocess.run(cmd, cwd=ROOT, stdout=so, stderr=se, timeout=40,
                                       creationflags=subprocess.CREATE_NO_WINDOW)
        if error is not None:
            assert completed.returncode != 0 and error in (out/f'cli-{name}-stderr.txt').read_text(encoding='utf8')
        else:
            assert completed.returncode == 0
            report = next(r for r in json_lines(out/f'cli-{name}-stdout.txt') if r.get('kind') == 'ai-game-player/window-smoke')
            assert report['framesPresented'] == 1 and report['ticksExecuted'] >= 1
            assert report['completeFrameTimings'] is None and report['gpuFrameTimings']['status'] == 'NOT_AVAILABLE'
        cli_controls.append(dict(id=name, command=cmd, exitCode=completed.returncode, status='PASS'))
    write(out/'cli-controls.json', cli_controls)
    started = time.monotonic()
    with (out/'stdout.txt').open('xb') as so, (out/'stderr.txt').open('xb') as se:
        child = subprocess.Popen(command, stdout=so, stderr=se, cwd=ROOT, creationflags=subprocess.CREATE_NO_WINDOW)
        import psutil
        write(out/'started.json', dict(pid=child.pid, birth=psutil.Process(child.pid).create_time(), command=command))
        print(json.dumps(dict(status='WINDOW_RUNNING', pid=child.pid)), flush=True)
        timed_out = False
        try:
            code = child.wait(timeout=210)
        except subprocess.TimeoutExpired:
            timed_out = True
            child.kill()
            code = child.wait(timeout=10)
    write(out/'outcome.json', dict(exitCode=code, timedOut=timed_out, elapsedSeconds=time.monotonic()-started))
    try:
        assert code == 0 and not timed_out
        smoke = [r for r in json_lines(out/'stdout.txt') if r.get('kind') == 'ai-game-player/window-smoke']
        assert len(smoke) == 1
        events = [r for r in json_lines(out/'stderr.txt') if r.get('kind') == 'native-window-input-trace/1']
        summary = verify(smoke[0], events)
        controls = []
        for kind in ['missing-pair', 'duplicate-present', 'wrong-generation', 'bad-raw-timestamp', 'truncated', 'missing-row']:
            altered = copy.deepcopy(events)
            end = next(e for e in altered if e['stage'] == 'window-loop-ended')['details']
            if kind == 'missing-pair':
                end['gpuFrameTimings']['samples'].pop()
            elif kind == 'duplicate-present':
                end['completeFrameTimings']['rows'][1]['observation']['id'] = end['completeFrameTimings']['rows'][0]['observation']['id']
            elif kind == 'wrong-generation':
                end['completeFrameTimings']['rows'][4096]['deviceGeneration'] = 2
            elif kind == 'bad-raw-timestamp':
                end['gpuFrameTimings']['samples'][4199]['rawEnd'] = '-1'
            elif kind == 'truncated':
                end['completeFrameTimings']['status'] = 'TRUNCATED'
            else:
                end['completeFrameTimings']['rows'].pop()
            altered_smoke = copy.deepcopy(smoke[0])
            altered_smoke['gpuFrameTimings'] = copy.deepcopy(end['gpuFrameTimings'])
            try:
                verify(altered_smoke, altered)
            except AssertionError:
                controls.append(kind)
            else:
                raise AssertionError('Corruption accepted: '+kind)
        assert all(sha(p) == h for p, h in hashes.items())
        result = dict(status='PASS_4200_ORDINARY_PRESENTATION_COLLECTION', summary=summary,
                      negativeControls=controls, cliControls=cli_controls)
    except Exception as error:
        result = dict(status='FAIL_COLLECTION_OR_VERIFICATION', error=repr(error))
    result.update(qualification='NOT_RUN', formalAdmission=False, hashes=hashes,
                  artifacts={str(p): sha(p) for p in out.iterdir() if p.is_file()})
    write(out/'result.json', result)
    print(json.dumps({k:v for k,v in result.items() if k not in ['hashes','artifacts']}), flush=True)
    assert result['status'].startswith('PASS'), str(out/'result.json')


if __name__ == '__main__':
    main()
