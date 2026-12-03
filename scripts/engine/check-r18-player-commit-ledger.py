"""Real Player commit-prefix and presentation-cut admission, not performance qualification."""
import copy, importlib.util, json, pathlib, subprocess, sys, time
import hashlib
import math
from r18_frame_tick_admission import check_cell

ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf-8'))
def sha(p): return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def write(p, value):
    with pathlib.Path(p).open('x', encoding='utf-8') as f: json.dump(value, f, indent=2)
def lines(p):
    return [json.loads(line) for line in pathlib.Path(p).read_text(encoding='utf-8').splitlines() if line.startswith('{')]

def assemble(smoke):
    assert smoke['commitLedgerWorkerClosed'] is True
    ledger = smoke['commitLedger']
    assert ledger['version'] == 'native-player-commit-ledger/1'
    assert ledger['status'] == 'MEASURED' and ledger['failure'] is None and ledger['omitted'] == 0
    assert ledger['session'] and ledger['revision'] and ledger['capacity'] == 43200
    before, end = ledger['beforeTick'], ledger['afterTick']
    assert [c['tick'] for c in ledger['commits']] == list(range(before+1, end+1))
    assert all(type(c['simulationMs']) in (int, float) and math.isfinite(c['simulationMs']) and c['simulationMs'] >= 0 for c in ledger['commits'])
    rows = smoke['completeFrameTimings']['rows']
    assert len(rows) == 4200
    frames = [dict(ordinal=i+1, tick=r['tick'], committedThrough=r['observation']['committedThrough'],
                   presentId=r['observation']['id']) for i, r in enumerate(rows)]
    boundary, after = frames[599]['committedThrough'], frames[-1]['committedThrough']
    assert before <= boundary < after <= end
    prefix = [c for c in ledger['commits'] if c['tick'] <= after]
    trailing = [c for c in ledger['commits'] if c['tick'] > after]
    cell = dict(warmupFrames=frames[:600], frames=frames[600:],
                simulation=dict(beforeTick=before, measurementStartTick=boundary, afterTick=after, commits=prefix))
    issues = []
    simulation = check_cell(cell, 600, 3600, lambda code, path: issues.append(dict(code=code, path=path)), '/player')
    assert not issues, issues
    assert len(simulation) == after-boundary
    return cell, trailing, dict(commits=len(prefix), measuredCommits=len(simulation), trailingCommits=len(trailing),
                               beforeTick=before, measurementStartTick=boundary, afterTick=after)

def main():
    base = pathlib.Path(sys.argv[1]).resolve()
    assert base.is_relative_to(ROOT/'artifacts/engine-functional/r18-player-commit-ledger')
    out = base/'window'; out.mkdir()
    binding = read(base/'build-binding.json')
    previous = read(ROOT/'artifacts/engine-functional/r18-player-profile-window/work-5feslds7/baseline.json')
    binary, package = binding['executable'], previous['package']['path']
    hashes = {**binding['sourceHashes'], **binding['protectedHashes'], binary: binding['executableSha256'],
              package: previous['package']['sha256'], str(pathlib.Path(__file__).resolve()): sha(__file__),
              'scripts/engine/r18_frame_tick_admission.py': sha('scripts/engine/r18_frame_tick_admission.py'),
              'scripts/engine/check-r18-player-profile-window.py': sha('scripts/engine/check-r18-player-profile-window.py')}
    hashes.update({str(p): sha(p) for p in pathlib.Path(package).parent.rglob('*') if p.is_file()})
    assert all(sha(p) == v for p, v in hashes.items())
    command = [binary, '--package', package, '--native-window-input-trace', '--profile-frames', '4200']
    write(out/'contract.json', dict(command=command, hashes=hashes, timeoutSeconds=210,
        missingAssertions=['independent contiguous commits', 'shared CPU/GPU/present frontier', '600/3600commit cut assembly'],
        stopCondition='One current complete collection plus corruption controls; no performance or unchanged capacity-only repeats.'))
    controls = []
    for name, args, error in [
        ('missing-trace', ['--profile-frames', '4200'], 'ordinary native window trace'),
        ('overflow', ['--native-window-input-trace', '--profile-frames', '4201'], '1..4200'),
        ('missing-count', ['--native-window-input-trace', '--profile-frames'], '1..4200'),
        ('smoke-conflict', ['--native-window-input-trace', '--smoke', '1', '--profile-frames', '4200'], 'cannot combine'),
        ('ordinary-smoke', ['--smoke', '1'], None)]:
        result = subprocess.run([binary, '--package', package, *args], capture_output=True, text=True, timeout=45, creationflags=subprocess.CREATE_NO_WINDOW)
        (out/(name+'-stdout.txt')).write_text(result.stdout, encoding='utf-8')
        (out/(name+'-stderr.txt')).write_text(result.stderr, encoding='utf-8')
        if error: assert result.returncode != 0 and error in result.stderr
        else:
            assert result.returncode == 0
            ordinary = next(x for x in lines(out/(name+'-stdout.txt')) if x.get('kind') == 'ai-game-player/window-smoke')
            assert 'commitLedger' not in ordinary and ordinary['completeFrameTimings'] is None
        controls.append(dict(id=name, status='PASS', exitCode=result.returncode))
    write(out/'cli-controls.json', controls)
    started = time.monotonic()
    with (out/'stdout.txt').open('xb') as so, (out/'stderr.txt').open('xb') as se:
        child = subprocess.Popen(command, cwd=ROOT, stdout=so, stderr=se, creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'started.json', dict(pid=child.pid, command=command)); print(json.dumps(dict(stage='window', pid=child.pid)), flush=True)
        code = child.wait(timeout=210)
    write(out/'outcome.json', dict(exitCode=code, seconds=time.monotonic()-started)); assert code == 0
    smoke = next(x for x in lines(out/'stdout.txt') if x.get('kind') == 'ai-game-player/window-smoke')
    events = [x for x in lines(out/'stderr.txt') if x.get('kind') == 'native-window-input-trace/1']
    spec = importlib.util.spec_from_file_location('original_window', ROOT/'scripts/engine/check-r18-player-profile-window.py')
    original = importlib.util.module_from_spec(spec); spec.loader.exec_module(original)
    original_summary = original.verify(smoke, events)
    assert original_summary['physicalSurfaceDimensions'] == [(1280, 720)]
    ended = next(x['details'] for x in events if x['stage'] == 'window-loop-ended')
    assert ended['commitLedger'] == smoke['commitLedger']
    assert ended['commitLedgerWorkerClosed'] is True
    cell, trailing, summary = assemble(smoke)
    negatives = []
    for kind in ['missing-commit', 'duplicate-commit', 'missing-frontier', 'ahead-frontier', 'truncated', 'failed', 'worker-open', 'wrong-boundary']:
        altered = copy.deepcopy(smoke)
        if kind == 'missing-commit': altered['commitLedger']['commits'].pop(5)
        elif kind == 'duplicate-commit': altered['commitLedger']['commits'][5] = altered['commitLedger']['commits'][4]
        elif kind == 'missing-frontier': del altered['completeFrameTimings']['rows'][8]['observation']['committedThrough']
        elif kind == 'ahead-frontier': altered['completeFrameTimings']['rows'][8]['observation']['committedThrough'] = 0
        elif kind == 'truncated': altered['commitLedger']['status'] = 'TRUNCATED'
        elif kind == 'failed': altered['commitLedger']['failure'] = 'STEP_FAILED'
        elif kind == 'worker-open': altered['commitLedgerWorkerClosed'] = False
        else: altered['commitLedger']['beforeTick'] += 1
        try: assemble(altered)
        except (AssertionError, KeyError): negatives.append(dict(id=kind, status='REJECTED'))
        else: raise AssertionError('Corruption accepted: '+kind)
    assert all(sha(p) == v for p, v in hashes.items())
    write(out/'cell.json', cell); write(out/'trailing-commits.json', trailing)
    write(out/'result.json', dict(status='PASS_REAL_PLAYER_COMMIT_FRONTIER_COLLECTION', summary=summary,
        originalWindowChecks=original_summary, negativeControls=negatives, cliControls=controls,
        hashes=hashes, artifacts={str(p): sha(p) for p in out.iterdir() if p.is_file()},
        qualification='NOT_RUN', formalAdmission=False))
    print(json.dumps(dict(status='PASS_REAL_PLAYER_COMMIT_FRONTIER_COLLECTION', summary=summary)), flush=True)

if __name__ == '__main__': main()
