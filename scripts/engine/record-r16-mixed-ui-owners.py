"""Audit native delivery identity and independently reduce actual UI close counters."""
import copy
import datetime
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def paths(observation, launch, app, bindings):
    roots = [r for r in observation if r['ProcessId'] == launch['pid']]
    require(len(roots) == 1, 'ROOT_IDENTITY')
    created = datetime.datetime.fromisoformat(roots[0]['CreationDate']).astimezone(datetime.timezone.utc)
    delta = created - datetime.datetime(1601, 1, 1, tzinfo=datetime.timezone.utc)
    birth = (delta.days * 86400 + delta.seconds) * 10000000 + delta.microseconds * 10
    require(0 <= int(launch['birth']) - birth < 10, 'ROOT_BIRTH')
    result = []
    for name in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']:
        rows = [r for r in observation if r['Name'] == name]
        require(len(rows) == 1 and rows[0]['ParentProcessId'] == launch['pid'], 'NATIVE_PARENT_OR_COVERAGE')
        row = rows[0]
        exe = Path(row['ExecutablePath']).resolve()
        require(exe == (app / 'target/debug' / name).resolve(), 'NATIVE_PATH')
        require(str(exe) in bindings and sha(exe) == bindings[str(exe)], 'NATIVE_BINARY')
        result.append({'name': name, 'pid': row['ProcessId'], 'path': str(exe), 'sha256': bindings[str(exe)]})
    return result


def main():
    verified_path, preparation = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    verified, cfg = read(verified_path), read(preparation)
    require(verified['status'] == 'PASS_SCOPED_MIXED_UI_RETIREMENT' and not verified['failures'] and
            not verified['skips'] and len(verified['controls']) == 15, 'UI_VERIFICATION_INCOMPLETE')
    for name, digest in verified['bindings'].items():
        require(sha(name) == digest, 'CHANGED_VERIFIED_INPUT:' + name)
    folder = Path(cfg['windows'][0]['directory'])
    collection = read(preparation.parent / 'result.json')
    observation_path = preparation.parent / 'runtime-path-observation.json'
    observation = read(observation_path)
    native = paths(observation, collection['window']['launch'], Path(cfg['applicationRoot']), verified['bindings'])
    controls = []
    for name, mutate, code in [
        ('missing-native', lambda a: a.__setitem__(slice(None), [r for r in a if r['Name'] != 'game-runtime.exe']), 'NATIVE_PARENT_OR_COVERAGE'),
        ('foreign-parent', lambda a: next(r for r in a if r['Name'] == 'ui-runtime-v2.exe').__setitem__('ParentProcessId', 1), 'NATIVE_PARENT_OR_COVERAGE'),
        ('wrong-executable', lambda a: next(r for r in a if r['Name'] == 'game-runtime.exe').__setitem__('ExecutablePath', str(ROOT / 'target/debug/game-runtime.exe')), 'NATIVE_PATH'),
    ]:
        candidate = copy.deepcopy(observation)
        mutate(candidate)
        try:
            paths(candidate, collection['window']['launch'], Path(cfg['applicationRoot']), verified['bindings'])
        except ValueError as error:
            require(code in str(error), 'WRONG_PATH_CONTROL')
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('ACCEPTED_WRONG_DELIVERY:' + name)
    zero_paths = ['surface.nodes', 'surface.spareNodes', 'surface.glyphs.entries', 'surface.glyphs.bytes',
                  'surface.glyphs.leases', 'surface.glyphs.metricContexts', 'surface.glyphs.metricPairs',
                  'surface.glyphs.measurementPixels', 'resources.images', 'resources.decodedBytes',
                  'resources.sharedFont.registeredOwners', 'resources.sharedFont.pendingLoads',
                  'input.pending', 'viewport.active', 'viewport.pending']
    rows = read(folder / 'cycles.json')
    require(len(rows) == 39, 'MISSING_RAW_CYCLES')
    matched = set()
    for index, row in enumerate(rows):
        events = [e for e in row['uiClosed']['retired'] if e['id'] == row['uiOwnerId']]
        require(len(events) == 1 and events[0]['cycle'] == row['cycle'] == index and
                events[0]['status'] == 'FULFILLED' and row['uiOwnerId'] not in matched, 'CLOSE_CALLBACK_IDENTITY')
        matched.add(row['uiOwnerId'])
        state = events[0]['work']
        for name in zero_paths:
            value = state
            for key in name.split('.'):
                value = value[key]
            require(type(value) is int and value == 0, 'NONZERO_RAW_RETIREMENT:' + name)
    resources = read(folder / 'resource-audit.json')
    require(resources['observedResourceAndWorkChecks'] == 'PASS' and not resources['failures'], 'ORIGINAL_RESOURCE_FAILURE')
    references = [verified_path, preparation, observation_path, folder / 'cycles.json', folder / 'resource-audit.json', Path(__file__).resolve()]
    bindings = {str(p): sha(p) for p in references}
    # Preserve the preparer's initial over-broad historical source check failure.
    failure_folder = preparation.parent.parent / 'preparation-attempt-1'
    for p in failure_folder.iterdir():
        if p.is_file():
            bindings[str(p)] = sha(p)
    record = {'identity': 'r16-mixed-ui-owner-admission/1', 'status': 'PASS_SCOPED_CURRENT_MIXED_UI_RETIREMENT',
              'summary': verified['summary'], 'independentlyCheckedZeroCounters': len(rows) * len(zero_paths),
              'weakViewObservation': {
                  'maximumSurvivingClosedViews': max(len(row['uiClosed']['owners']) for row in rows),
                  'finalSurvivingViewCycles': [owner['cycle'] for owner in rows[-1]['uiClosed']['owners']],
                  'finalCollectedViewCycles': sorted(set(range(39)) - {owner['cycle'] for owner in rows[-1]['uiClosed']['owners']}),
                  'interpretation': 'Weak view observations describe this parent only. A collected View does not prove every referenced resource has no other owner; surviving wrappers with zero tracked storage are not declared leaks.'},
              'nativeDelivery': native, 'ownerControls': 15, 'nativePathControls': controls,
              'observerControlCases': 6, 'reusedUiPendingAndCleanupCases': 16,
              'bindings': bindings, 'failure': None, 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': verified['scope'], 'limits': verified['limits'], 'remaining': verified['remaining'],
              'memoryFinding': {'status': resources['status'], 'interpretation': 'Original memory evaluation retained separately; UI resource counter retirement does not establish bounded RSS or whole-run peaks.'}}
    out = Path(tempfile.mkdtemp(prefix='admission-', dir=preparation.parent.parent))
    (out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'summary': record['summary'],
                      'independentlyCheckedZeroCounters': record['independentlyCheckedZeroCounters']}), flush=True)


if __name__ == '__main__':
    main()
