"""Run the fixed current-source, bounded-history reference matrix once."""
import ast
import importlib.util
import inspect
import json
import os
from pathlib import Path
import sys
import traceback

ROOT = Path(__file__).resolve().parents[2]
def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value
owner = module('bounded_reference_owner', ROOT / 'scripts/engine/run-r16-memory-observer-pair.py')
read, write, sha = owner.read, owner.write, owner.sha

def idle_checks(directory, schedule):
    rows = read(directory / 'cycles.json')
    assert len(rows) == len(schedule) == 39
    identity = None
    for index, (row, planned) in enumerate(zip(rows, schedule)):
        assert row['cycle'] == planned['cycle'] == index
        assert row['calibrationArm'] == 'idle' and row['gameWorkload'] is False
        assert row['schedulingVersion'] == 2 and row['maximumStartLatenessMs'] <= 250
        assert row['audioClosed']['liveCursors'] == 0 and row['audioClosed']['contexts'] == []
        assert len(row['frames']) == row['completedFrames'] == 120 and row['committedTicks'] == 0
        assert row['dpi'] == planned['dpi'] and row['liveTransitionDpi'] == planned['liveTransitionDpi']
        for frame, plan in zip(row['frames'], planned['frames']):
            assert frame['frame'] == plan['frame'] and frame['dpi'] == plan['dpi']
            assert frame['captureClip'] == plan['clip']
            assert len(frame['captures']) == len(plan['attempts'])
            for capture, attempt in zip(frame['captures'], plan['attempts']):
                assert capture['attempt'] == attempt['attempt']
                deadline = row['openedAt'] + attempt['startOffsetMs']
                assert capture['deadline'] == deadline
                assert abs(capture['latenessMs'] - (capture['captureStarted'] - deadline)) < 1e-6
                assert capture['latenessMs'] <= 250
        for tree in [row['beforeCloseTree'], row['afterCloseTree']]:
            assert tree['status'] == 'MEASURED'
            current = (tree['rootPid'], tree['rootBirth'])
            identity = identity or current
            assert current == identity
            for metric in ['rssBytes', 'privateBytes']:
                assert tree[metric] == sum(p[metric] for p in tree['processes'])
            assert not any(p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in tree['processes'])
    return {'cycles': 39, 'frames': 4680, 'root': identity, 'scope': 'Idle schedule and absence of game workload only'}

def idle_runner(out):
    # Keep the tested suspended launch, sampling, timeout and cleanup unchanged.
    # Idle has no game resource or static game-pixel assertions to evaluate.
    original = inspect.getsource(owner.run_window)
    marker = ' evaluated=subprocess.run('
    end = original.index(marker)
    source = original[:end] + ''' checks=None
 try:
  assert reconstruction.returncode==0
  checks=idle_checks(directory,read(Path(cfg['output'])/('schedule-'+str(row['repetition'])+'.json')))
 except Exception:failure=(failure or '')+traceback.format_exc()
 receipt={'status':'FAIL' if failure else 'PASS_IDLE_REFERENCE_ARM','repetition':row['repetition'],'arm':'idle','directory':str(directory),'launch':launch,'failure':failure,'timeline':str(directory/'timeline/final.json') if timeline else None,'checks':checks,'qualification':'NOT_RUN'}
 write(directory/'result.json',receipt);return receipt
'''
    tree = ast.parse(source)
    assert len(tree.body) == 1 and isinstance(tree.body[0], ast.FunctionDef)
    path = out / 'idle-controller.py'
    path.write_text(source, encoding='utf-8')
    namespace = {**vars(owner), 'idle_checks': idle_checks}
    exec(compile(source, str(path), 'exec'), namespace)
    write(out / 'idle-controller-method.json', {'original': str(Path(owner.__file__).resolve()), 'originalSha256': sha(owner.__file__),
        'candidate': str(path), 'candidateSha256': sha(path), 'preservedPrefixBytes': end,
        'scope': 'Identical launch/observer/cleanup and raw reconstruction. Replace active-only post-exit resource/pixel checks with idle schedule checks.'})
    return namespace['run_window']

def main():
    path = Path(sys.argv[1]).resolve()
    cfg = read(path)
    assert cfg['identity'] == 'r16-current-bounded-calibration/1'
    out = path.parent
    assert [(r['repetition'], r['arm']) for r in cfg['windows']] == [(n, arm) for n in [1, 2, 3] for arm in ['active', 'idle']]
    for source, digest in cfg['hashes'].items():
        assert sha(source) == digest, source
    assert not (out / 'execution-start.json').exists(), 'ONE_SHOT_ALREADY_STARTED'
    idle = idle_runner(out)
    cfg['output'] = str(out)
    bindings = {**cfg['hashes'], str(path): sha(path), str(Path(__file__).resolve()): sha(__file__),
        str(out / 'idle-controller.py'): sha(out / 'idle-controller.py')}
    write(out / 'execution-start.json', {'status': 'STARTED', 'pid': os.getpid(), 'preparedSha256': sha(path)})
    rows, failure, environment, identities = [], None, None, set()
    try:
        for row in cfg['windows']:
            directory = Path(row['directory'])
            before = owner.inventory.environment(directory / 'environment-before.json')
            environment = environment or before
            assert before == environment
            for source, digest in bindings.items():
                assert sha(source) == digest, source
            result = owner.run_window(row, cfg) if row['arm'] == 'active' else idle(row, cfg)
            rows.append({**result, 'arm': row['arm']})
            write(out / 'progress.json', {'windows': rows, 'qualification': 'NOT_RUN'})
            assert result['status'] in ['PASS_PAIRED_ARM', 'PASS_IDLE_REFERENCE_ARM'], result['failure']
            after = owner.inventory.environment(directory / 'environment-after.json')
            assert after == before
            identity = (result['launch']['pid'], result['launch']['birth'])
            assert identity not in identities
            identities.add(identity)
            if row['arm'] == 'active':
                schedule = owner.inventory.schedule_from(read(directory / 'cycles.json'))
                write(out / ('schedule-' + str(row['repetition']) + '.json'), schedule)
            print(json.dumps({'completed': len(rows), 'total': 6, 'arm': row['arm'], 'repetition': row['repetition']}), flush=True)
    except Exception:
        failure = traceback.format_exc()
    changed = [source for source, digest in bindings.items() if sha(source) != digest]
    status = 'COLLECTED_PENDING_INDEPENDENT_REVIEW' if len(rows) == 6 and not failure and not changed else 'FAIL'
    artifacts = {str(p): sha(p) for p in out.rglob('*') if p.is_file() and
        not any(n in p.relative_to(out).parts for n in ['app', 'project', 'user-data', 'compute']) and p.name != 'prepared.json'}
    write(out / 'result.json', {'identity': cfg['identity'], 'status': status, 'windows': rows,
        'notRunArms': [{'repetition': r['repetition'], 'arm': r['arm']} for r in cfg['windows'][len(rows):]],
        'failure': failure, 'changedInputs': changed, 'hashes': bindings, 'artifactHashes': artifacts,
        'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False})
    print(json.dumps({'result': str(out / 'result.json'), 'status': status, 'failure': failure}), flush=True)
    return int(status == 'FAIL')

if __name__ == '__main__':
    raise SystemExit(main())
