"""Independently validate complete mixed-workload audio retirement observations."""
import copy
import datetime
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
COUNTERS = {'retainedClips', 'queuedUniqueClips', 'pendingResourceLanes',
            'residentBytes', 'reservedBytes', 'activeVoices', 'retainedDeviceOwners',
            'activeDeviceOperations', 'queuedDeviceOperations'}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def require(value, code):
    if not value:
        raise ValueError(code)


def residency(row, closed):
    require(isinstance(row, dict) and set(row) == COUNTERS | {'closed'}, 'INCOMPLETE_COUNTERS')
    require(row['closed'] is closed, 'WRONG_CLOSE_STATE')
    require(all(type(row[key]) is int and row[key] >= 0 for key in COUNTERS), 'INVALID_COUNTER')
    if closed:
        require(all(row[key] == 0 for key in COUNTERS), 'RETAINED_CLOSED_OWNER')


def inspect(cycles):
    require(len(cycles) == 39, 'INCOMPLETE_CYCLES')
    known = {}
    for index, cycle in enumerate(cycles):
        require(cycle['cycle'] == index, 'CYCLE_IDENTITY')
        ready, closed = cycle['residencyReady'], cycle['residencyClosed']
        require(ready['cycle'] == closed['cycle'] == index, 'BOUNDARY_IDENTITY')
        live = [row for row in ready['owners'] if row['residency']['closed'] is False]
        require(len(live) == 1, 'LIVE_OWNER_COUNT')
        row = live[0]
        require(type(row['id']) is int and row['id'] > 0 and row['id'] not in known and
                row['id'] == cycle['audioOwnerId'] and row['cycle'] == index, 'LIVE_OWNER_IDENTITY')
        known[row['id']] = index
        state = row['residency']
        residency(state, False)
        require(state['retainedClips'] == 4 and state['activeVoices'] == 32 and state['retainedDeviceOwners'] == 1, 'CHANGED_LIVE_WORKLOAD')
        require(0 < state['residentBytes'] <= 256 * 1024 * 1024, 'LIVE_PCM_CAPACITY')
        require(all(state[key] == 0 for key in ['queuedUniqueClips', 'pendingResourceLanes',
                                               'reservedBytes', 'activeDeviceOperations', 'queuedDeviceOperations']), 'UNSETTLED_READY_OWNER')
        require(len(known) <= ready['created'] <= closed['created'] <= 128 and len(closed['retired']) <= 256, 'OBSERVER_CAPACITY')
        recorded = set()
        for event in closed['retired']:
            require(event['id'] in known and known[event['id']] == event['cycle'], 'RETIREMENT_IDENTITY')
            require(event['status'] == 'FULFILLED', 'FAILED_RETIREMENT')
            residency(event['residency'], True)
            recorded.add(event['id'])
        require(recorded == set(known), 'MISSING_RETIREMENT')
        alive = set()
        for owner in closed['owners']:
            require(owner['id'] in known and owner['id'] not in alive and known[owner['id']] == owner['cycle'], 'CLOSED_OWNER_IDENTITY')
            alive.add(owner['id'])
            residency(owner['residency'], True)
        require(cycle['audioClosed']['contexts'] == [] and cycle['audioClosed']['liveCursors'] == 0, 'DEVICE_NOT_CLOSED')
    return {'cycles': len(cycles), 'matchedRetiredOwners': len(known),
            'distinctFrames': sum(row['completedFrames'] for row in cycles),
            'committedTicks': sum(row['committedTicks'] for row in cycles),
            'audioStartStopPairs': cycles[-1]['audioClosed']['starts']}


def main():
    path = Path(sys.argv[1]).resolve()
    result = read(path)
    require(result['status'] == 'PASS_ORDINARY_AUDIO_OWNER_LIFECYCLE' and
            result['failure'] is None and result['changedInputs'] == [], 'FAILED_COLLECTION')
    bindings = {**result['bindings'], **result['artifactHashes'], str(path): sha(path)}
    for source, digest in bindings.items():
        require(sha(source) == digest, 'CHANGED_INPUT:' + source)
    folder = Path(result['window']['directory'])
    cycles = read(folder / 'cycles.json')
    summary = inspect(cycles)
    require(summary['distinctFrames'] == 4680 and summary['audioStartStopPairs'] == 1248, 'INCOMPLETE_WORKLOAD')
    require(result['window']['launch']['exitCode'] == result['window']['launch']['terminalExitCode'] == 0, 'ABNORMAL_EXIT')
    patches = read(path.parent / 'patches.json')
    source = Path(read(path.parent / 'studio/method.json')['source'])
    # Patch records contain original line endings; compare exact decoded bytes.
    actor = (folder / 'probe.mjs').read_bytes().decode('utf-8')
    for patch in reversed(patches['actor']):
        require(actor.count(patch['after']) == 1, 'PATCH_IDENTITY')
        actor = actor.replace(patch['after'], patch['before'])
    require(actor == source.read_bytes().decode('utf-8'), 'ORIGINAL_ASSERTIONS_CHANGED')
    observed_paths = read(path.parent / 'runtime-path-observation.json')
    launch = result['window']['launch']
    roots = [row for row in observed_paths if row['ProcessId'] == launch['pid']]
    require(len(roots) == 1, 'MISSING_ACTUAL_ROOT')
    created = datetime.datetime.fromisoformat(roots[0]['CreationDate']).astimezone(datetime.timezone.utc)
    delta = created - datetime.datetime(1601, 1, 1, tzinfo=datetime.timezone.utc)
    birth = (delta.days * 86400 + delta.seconds) * 10000000 + delta.microseconds * 10
    require(0 <= int(launch['birth']) - birth < 10, 'WRONG_ACTUAL_ROOT_BIRTH')
    app = path.parent / 'app'
    for name in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']:
        owners = [row for row in observed_paths if row['Name'] == name]
        require(len(owners) == 1, 'MISSING_ACTUAL_NATIVE_PATH')
        require(owners[0]['ParentProcessId'] == launch['pid'], 'WRONG_ACTUAL_NATIVE_PARENT')
        executable = Path(owners[0]['ExecutablePath']).resolve()
        require(executable == (app / 'target/debug' / name).resolve(), 'WRONG_NATIVE_PATH')
        require(bindings[str(executable)] == sha(executable), 'CHANGED_NATIVE_BINARY')
    controls = []

    def rejects(name, mutation, expected):
        candidate = copy.deepcopy(cycles)
        mutation(candidate)
        try:
            inspect(candidate)
        except ValueError as error:
            require(str(error) == expected, 'WRONG_REJECTION:' + name + ':' + str(error))
            controls.append({'id': name, 'status': 'PASS', 'rejection': str(error)})
            return
        raise ValueError('CORRUPTION_ADMITTED:' + name)

    rejects('missing-counter', lambda rows: rows[0]['residencyClosed']['retired'][0]['residency'].pop('pendingResourceLanes'), 'INCOMPLETE_COUNTERS')
    rejects('pending-io-after-close', lambda rows: rows[0]['residencyClosed']['retired'][0]['residency'].update(pendingResourceLanes=1), 'RETAINED_CLOSED_OWNER')
    rejects('retained-device-after-close', lambda rows: rows[0]['residencyClosed']['retired'][0]['residency'].update(retainedDeviceOwners=1), 'RETAINED_CLOSED_OWNER')
    rejects('failed-close-callback', lambda rows: rows[0]['residencyClosed']['retired'][0].update(status='REJECTED'), 'FAILED_RETIREMENT')
    rejects('missing-retirement-callback', lambda rows: rows[0]['residencyClosed'].update(retired=[]), 'MISSING_RETIREMENT')
    rejects('boolean-zero-counter', lambda rows: rows[0]['residencyClosed']['retired'][0]['residency'].update(reservedBytes=False), 'INVALID_COUNTER')
    rejects('foreign-owner-callback', lambda rows: rows[0]['residencyClosed']['retired'][0].update(id=999), 'RETIREMENT_IDENTITY')
    rejects('missing-cycle', lambda rows: rows.pop(), 'INCOMPLETE_CYCLES')
    for item in [Path(__file__).resolve(), path.parent / 'runtime-path-observation.json', source,
                 path.parent / 'audit-attempt-1.json', path.parent / 'verifier-before-line-ending-correction.py']:
        bindings[str(item)] = sha(item)
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=path.parent.parent))
    record = {'identity': 'r16-workbench-audio-residency-admission/1', 'status': 'PASS_SCOPED_ORDINARY_AUDIO_RETIREMENT',
              'originalCases': ['P85-02-C4', 'P86-02-C2'], 'summary': summary,
              'collection': {'path': str(path), 'sha256': sha(path)}, 'controls': controls,
              'preservedAuditFailure': str(path.parent / 'audit-attempt-1.json'),
              'bindings': bindings, 'failures': [], 'skips': [], 'qualification': 'NOT_RUN',
              'formalAdmission': False, 'formalTasksPromoted': 0,
              'scope': '39 actual mixed Workbench lifecycles with explicit audio2 ready/closed owner counters and completion callbacks. No physical-memory or all-time queue/PCM peak qualification.',
              'remaining': ['Independent bounded-retention method', 'Observer equivalence', 'Other owner and performance dimensions']}
    target = out / 'record.json'
    target.write_text(json.dumps(record, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(target), 'sha256': sha(target), 'summary': summary, 'controls': len(controls)}))


if __name__ == '__main__':
    main()
