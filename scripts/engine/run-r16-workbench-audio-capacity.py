"""Run one original39cycle window and verify its newly observed audio owners."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    prepared_path = Path(sys.argv[1]).resolve()
    cfg = read(prepared_path)
    assert cfg['identity'] == 'r16-workbench-audio-capacity/1'
    out = prepared_path.parent
    assert len(cfg['windows']) == 1 and cfg['windows'][0]['mode'] == 'off'
    bindings = dict(cfg['hashes'])
    for path, digest in bindings.items():
        assert sha(path) == digest, path
    for path in [prepared_path, Path(__file__).resolve(), ROOT / 'scripts/engine/run-r16-memory-observer-pair.py']:
        bindings[str(path)] = sha(path)
    marker = out / 'execution-start.json'
    with marker.open('x', encoding='utf-8') as stream:
        json.dump({'identity': cfg['identity'], 'preparedSha256': sha(prepared_path)}, stream)
    spec = importlib.util.spec_from_file_location('original_lifecycle_owner', ROOT / 'scripts/engine/run-r16-memory-observer-pair.py')
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    failure = None
    summary = None
    row = None
    try:
        row = runner.run_window(cfg['windows'][0], cfg)
        assert row['status'] == 'PASS_PAIRED_ARM', row['failure']
        folder = Path(row['directory'])
        cycles = read(folder / 'cycles.json')
        workload = read(folder / 'workbench-result.json')
        resources = read(folder / 'resource-audit.json')
        assert len(cycles) == 39 and workload['status'] == 'PASS' and not workload['errors']
        assert len(workload['cases']) == 1 and workload['cases'][0]['status'] == 'PASS'
        assert resources['observedResourceAndWorkChecks'] == 'PASS' and not resources['failures']
        assert resources['completedFrames'] == 4680 and resources['committedTicks'] >= 4680
        assert row['launch']['terminalExitCode'] == row['launch']['exitCode'] == 0
        ids = set()
        snapshots = []
        for index, cycle in enumerate(cycles):
            assert cycle['cycle'] == index
            ready, closed = cycle['residencyReady'], cycle['residencyClosed']
            assert ready['cycle'] == closed['cycle'] == index
            live = [owner for owner in ready['owners'] if not owner['residency']['closed']]
            assert len(live) == 1 and live[0]['cycle'] == index
            owner = live[0]
            assert owner['id'] == cycle['audioOwnerId'] and owner['id'] not in ids
            ids.add(owner['id'])
            state = owner['residency']
            assert state['activeVoices'] == 32 and state['retainedClips'] == 4
            assert state['retainedDeviceOwners'] == 1 and 0 < state['residentBytes'] <= 256 * 1024 * 1024
            assert state['queuedUniqueClips'] == state['pendingResourceLanes'] == state['reservedBytes'] == 0
            assert state['activeDeviceOperations'] == state['queuedDeviceOperations'] == 0
            retired = [event for event in closed['retired'] if event['id'] == owner['id']]
            assert retired and all(event['status'] == 'FULFILLED' and event['cycle'] == index for event in retired)
            for observed in [*closed['owners'], *closed['retired']]:
                state = observed['residency']
                assert state['closed'] is True and all(value == 0 for key, value in state.items() if key != 'closed')
            assert closed['created'] <= 128 and len(closed['retired']) <= 256
            snapshots.append({'cycle': index, 'ownerId': owner['id'],
                              'residentBytesWhilePlaying': owner['residency']['residentBytes'],
                              'retired': retired[-1]['residency']})
        for dpi in [1, 1.5, 2]:
            with Image.open(folder / f'capture-pair-{dpi}-cdp.png') as a, Image.open(folder / f'capture-pair-{dpi}-electron.png') as b:
                assert a.size == b.size and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()
        summary = {'cycles': 39, 'distinctAudioOwners': len(ids), 'closedOwners': len(ids),
                   'frames': resources['completedFrames'], 'committedTicks': resources['committedTicks'],
                   'audioStartStopPairs': cycles[-1]['audioClosed']['starts'], 'snapshots': snapshots,
                   'originalResourceAssertions': 'PASS', 'staticPixelPairs': 3,
                   'normalExit': True, 'qualification': 'NOT_RUN'}
    except Exception:
        failure = traceback.format_exc()
    changed = [path for path, digest in bindings.items() if not Path(path).is_file() or sha(path) != digest]
    artifacts = {}
    folder = Path(cfg['windows'][0]['directory'])
    for path in folder.iterdir():
        if path.is_file():
            artifacts[str(path)] = sha(path)
    result = {'identity': cfg['identity'], 'status': 'PASS_ORDINARY_AUDIO_OWNER_LIFECYCLE' if not failure and not changed else 'FAIL',
              'window': row, 'summary': summary, 'failure': failure, 'changedInputs': changed,
              'bindings': bindings, 'artifactHashes': artifacts, 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Current ordinary mixed Workbench audio2 owners, explicit boundary snapshots. Lifetime audio capacity is collected in owner snapshots and requires the separate capacity verifier. No whole-process memory trend or observation-neutrality qualification.'}
    write(out / 'result.json', result)
    print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'],
                      'summary': {k: v for k, v in (summary or {}).items() if k != 'snapshots'}, 'failure': failure}), flush=True)
    return int(result['status'] == 'FAIL')


if __name__ == '__main__':
    raise SystemExit(main())
