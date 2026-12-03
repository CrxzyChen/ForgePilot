"""Collect ordinary native commits independently of presentation count."""
import ctypes
from ctypes import wintypes
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time
import psutil

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def rows(path):
    return [json.loads(line) for line in Path(path).read_text(encoding='utf8').splitlines()
            if line.startswith('{')]


def close_owned_window(pid, birth, title):
    assert psutil.Process(pid).create_time() == birth
    user = ctypes.WinDLL('user32', use_last_error=True)
    callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user.EnumWindows.argtypes = [callback_type, wintypes.LPARAM]
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user.IsWindowVisible.argtypes = [wintypes.HWND]
    user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    windows = []

    @callback_type
    def visit(hwnd, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and user.IsWindowVisible(hwnd):
            text = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(hwnd, text, len(text))
            windows.append(dict(hwnd=int(hwnd), title=text.value))
        return True

    user.EnumWindows(visit, 0)
    selected = [w for w in windows if w['title'] == title]
    assert len(selected) == 1, windows
    assert psutil.Process(pid).create_time() == birth
    assert user.PostMessageW(selected[0]['hwnd'], 0x0010, 0, 0)  # WM_CLOSE, only this test process.
    return dict(pid=pid, birth=birth, selected=selected[0], ownedVisibleWindows=windows, message='WM_CLOSE')


def run_case(out, name, command, early_close=False):
    case = out/name
    case.mkdir()
    started = time.monotonic()
    with (case/'stdout.txt').open('xb') as so, (case/'stderr.txt').open('xb') as se:
        child = subprocess.Popen(command, cwd=ROOT, stdout=so, stderr=se,
                                 creationflags=subprocess.CREATE_NO_WINDOW)
        birth = psutil.Process(child.pid).create_time()
        write(case/'started.json', dict(pid=child.pid, birth=birth, command=command))
        failure = None
        try:
            if early_close:
                deadline = time.monotonic()+40
                while b'"stage":"present-submitted"' not in (case/'stderr.txt').read_bytes():
                    assert child.poll() is None, 'Process ended before first presentation'
                    assert time.monotonic() < deadline, 'First presentation timeout'
                    time.sleep(.05)
                package = read(command[command.index('--package')+1])
                write(case/'close-request.json', close_owned_window(child.pid, birth, package['project']['name']))
            code = child.wait(timeout=210)
        except BaseException as error:
            failure = error
            if child.poll() is None:
                child.kill()
                child.wait(timeout=10)
            code = child.returncode
    retired = not psutil.pid_exists(child.pid) or psutil.Process(child.pid).create_time() != birth
    result = dict(exitCode=code, timedOut=isinstance(failure, subprocess.TimeoutExpired), elapsedMs=(time.monotonic()-started)*1000,
                  failure=repr(failure) if failure is not None else None,
                  processRetired=retired)
    write(case/'outcome.json', result)
    assert retired
    if failure is not None:
        raise failure
    return case, result


def main():
    base = Path(sys.argv[1]).resolve()
    assert base.is_relative_to(ROOT/'artifacts/engine-product/N08')
    binding, baseline = read(base/'build-binding.json'), read(base/'baseline.json')
    out = base/'commit-window'
    out.mkdir()
    binary, package = binding['executable'], baseline['package']['path']
    hashes = {**binding['sourceHashes'], **binding['protectedHashes'],
              binary: binding['executableSha256'], package: baseline['package']['sha256']}
    for path in [Path(__file__).resolve(), base/'baseline.json', base/'hardware.json',
                 ROOT/'docs/development/contracts/N08-PLAYER-COMMIT-ENDPOINT.json',
                 ROOT/'docs/development/contracts/N08-PLAYER-COMMIT-ENDPOINT-STOP.json']:
        hashes[str(path)] = sha(path)
    # Same original validator and fourteen corrupt controls; only the fixed window changes.
    source = ROOT/'scripts/engine-product/check-player-commit-clock.mjs'
    original = source.read_text(encoding='utf8')
    edits = [
        ('ledger.afterTick >= 720', 'ledger.afterTick >= 4200'),
        ('fixedWindow: interval(120, 720), segments: [120, 240, 360, 480, 600].map(t => interval(t, t + 120))',
         'fixedWindow: interval(600, 4200), segments: [600, 1200, 1800, 2400, 3000, 3600].map(t => interval(t, t + 600))'),
    ]
    clock = original
    for before, after in edits:
        assert clock.count(before) == 1
        clock = clock.replace(before, after)
    clockpath = out/'commit-clock.mjs'
    clockpath.write_text(clock, encoding='utf8')
    helper = out/'measure.mjs'
    helper.write_text("""import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {measureCommitClock,rejectCorruptClocks} from './commit-clock.mjs';
const [input,elapsed,output]=process.argv.slice(2),r=JSON.parse(readFileSync(input,'utf8'));
const measurement=measureCommitClock(r,Number(elapsed)),negativeControls=rejectCorruptClocks(r,Number(elapsed));
assert.equal(measurement.fixedWindow.intervals,3600);assert.equal(measurement.segments.length,6);assert.equal(negativeControls.length,14);
writeFileSync(output,JSON.stringify({measurement,negativeControls},null,2));
""", encoding='utf8')
    for path in [source, clockpath, helper]:
        hashes[str(path)] = sha(path)
    assert all(sha(p) == h for p, h in hashes.items())
    write(out/'contract.json', dict(identity='n08-commit-endpoint-collection/1', hashes=hashes,
          clockEdits=edits, target=4200, warmup=600, intervals=3600, qualification='NOT_RUN'))
    prefix = [binary, '--package', package]
    trace = ['--native-window-input-trace']
    selections = [
        ('missing-trace', ['--profile-commits', '1'], 'PLAYER_COMMIT_PROFILE_SELECTION'),
        ('zero', trace+['--profile-commits', '0'], 'requires 1..4200 native commits'),
        ('overflow', trace+['--profile-commits', '4201'], 'requires 1..4200 native commits'),
        ('missing-count', trace+['--profile-commits'], 'requires 1..4200 native commits'),
        ('duplicate', trace+['--profile-commits', '1', '--profile-commits', '2'], 'PLAYER_COMMIT_PROFILE_SELECTION'),
        ('frame-conflict', trace+['--profile-commits', '1', '--profile-frames', '1'], 'PLAYER_COMMIT_PROFILE_SELECTION'),
        ('control-conflict', trace+['--profile-commits', '1', '--observe-player-resource-decode',
                                  'native-player-live-decode/1', '--player-control-stdio', 'native-player-control/1'],
         'PLAYER_COMMIT_PROFILE_SELECTION'),
        ('old-frame-overflow', trace+['--profile-frames', '4201'], 'requires 1..4200 presentations'),
    ]
    checks = []
    try:
        for name, flags, error in selections:
            case, result = run_case(out, name, prefix+flags)
            assert result['exitCode'] != 0 and error in (case/'stderr.txt').read_text(encoding='utf8'), name
            checks.append(name)
        case, result = run_case(out, 'old-frame-one', prefix+trace+['--profile-frames', '1'])
        assert result['exitCode'] == 0
        frame = next(r for r in rows(case/'stdout.txt') if r.get('kind') == 'ai-game-player/window-smoke')
        assert frame['framesPresented'] == 1 and frame['gpuFrameTimings']['status'] == 'MEASURED'
        assert frame['gpuFrameTimings']['capacity'] == 1 and len(frame['gpuFrameTimings']['samples']) == 1
        assert frame['completeFrameTimings']['completedPresentations'] == 1
        checks.append('old-frame-one')
        case, result = run_case(out, 'early-close', prefix+trace+['--profile-commits', '4200'], True)
        assert result['exitCode'] != 0 and 'PLAYER_COMMIT_PROFILE_INCOMPLETE' in (case/'stderr.txt').read_text(encoding='utf8')
        assert not any(r.get('kind') == 'ai-game-player/commit-profile' for r in rows(case/'stdout.txt'))
        ended = next(r for r in rows(case/'stderr.txt') if r.get('stage') == 'window-loop-ended')['details']
        assert ended['commitLedgerWorkerClosed'] and ended['commitLedger']['afterTick'] < 4200
        checks.append('early-close')
        case, result = run_case(out, 'native4200', prefix+trace+['--native-audio-cursor-trace', '--profile-commits', '4200'])
        assert result['exitCode'] == 0
        output = rows(case/'stdout.txt')
        reports = [r for r in output if r.get('kind') == 'ai-game-player/commit-profile']
        assert len(reports) == 1
        report = reports[0]
        assert report['ok'] and report['targetTick'] == 4200 and report['ticksExecuted'] >= 4200
        assert report['ticksExecuted'] == report['commitLedger']['afterTick'] == 4200
        assert report['framesPresented'] > 0 and report['completeFrameTimings'] is None
        assert report['gpuFrameTimings'] == dict(status='NOT_REQUESTED', samples=[])
        assert report['retirement'] == dict(workerReleased=True, audioReleased=True, rendererReleased=True, windowReleased=True)
        assert report['geometry'] == dict(width=1280, height=720, dpi=1)
        assert report['nativeUi']['viewport'] == [1280, 720] and report['nativeUi']['dpi'] == 1
        assert report['nativeUiRetirement']['status'] == 'completed'
        ui_after = report['nativeUiRetirement']['after']
        assert ui_after['closed'] and ui_after['retained'] == []
        assert ui_after['paintItems'] == ui_after['paintNodes'] == 0
        assert ui_after['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
        assert any(kind in report['adapter'] for kind in ['DiscreteGpu', 'IntegratedGpu'])
        audio = next(r for r in output if r.get('kind') == 'native-audio-cursor-trace/1')
        assert audio['status'] == 'complete' and audio['retired'] and audio['failure'] is None
        assert not audio['truncated'] and not audio['clockFailed']
        assert any(r['stage'] == 'device-start-accepted' for r in audio['records'])
        events = [r for r in rows(case/'stderr.txt') if r.get('kind') == 'native-window-input-trace/1']
        assert [r['sequence'] for r in events] == list(range(len(events)))
        assert not any(r['stage'] == 'trace-truncated' for r in events)
        ended = [r for r in events if r['stage'] == 'window-loop-ended']
        assert len(ended) == 1 and ended[0]['details']['failure'] is None
        assert ended[0]['details']['commitLedger'] == report['commitLedger']
        assert ended[0]['details']['completeFrameTimings'] is None
        assert 'gpuFrameTimings' not in ended[0]['details']
        assert len([r for r in events if r['stage'] == 'present-submitted']) == report['framesPresented']
        write(out/'native-window.json', report)
        analysis = subprocess.run(['node', str(helper), str(out/'native-window.json'), str(result['elapsedMs']), str(out/'measurement.json')],
                                  cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'analysis-process.json', dict(exitCode=analysis.returncode, stdout=analysis.stdout, stderr=analysis.stderr))
        assert analysis.returncode == 0, analysis.stderr
        checks.append('native4200')
        assert all(sha(p) == h for p, h in hashes.items())
        summary = dict(status='PASS_COMMIT_ENDPOINT_COLLECTION', checks=checks,
                       measurement=read(out/'measurement.json'), framesPresented=report['framesPresented'],
                       elapsedMs=result['elapsedMs'], audioRecords=len(audio['records']), traceEvents=len(events))
    except BaseException as error:
        summary = dict(status='FAIL_COLLECTION_OR_VERIFICATION', checks=checks, error=repr(error))
    summary.update(qualification='NOT_RUN', hashes=hashes,
                   artifacts={str(p): sha(p) for p in out.rglob('*') if p.is_file()})
    write(out/'result.json', summary)
    print(json.dumps({k: v for k, v in summary.items() if k not in ['hashes', 'artifacts']}), flush=True)
    assert summary['status'].startswith('PASS'), str(out/'result.json')


if __name__ == '__main__':
    main()
