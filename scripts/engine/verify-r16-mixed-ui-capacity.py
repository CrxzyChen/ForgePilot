"""Audit lifetime image/glyph charges from the ordinary mixed UI workload."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded


def capacity(value, work, closed):
    require(isinstance(value, dict) and set(value) == {'resources', 'glyphs'}, 'MISSING_VIEW_CAPACITY')
    for kind in ['resources', 'glyphs']:
        row = value[kind]
        image = kind == 'resources'
        version = 'native-ui-image-capacity/1' if image else 'native-ui-glyph-capacity/1'
        limits = {'bytes': 268435456, 'entries': 1024, 'decodeLanes': 1} if image else {
            'bytes': 33554432, 'entries': 2048, 'metricPairs': 512}
        extra = 'decodeLanes' if image else 'metricPairs'
        fields = {'residentBytes', 'reservedBytes', 'chargedBytes', 'entries', extra}
        require(isinstance(row, dict) and set(row) == {'version', 'limits', 'current', 'peaks'} and
                row['version'] == version, 'CAPACITY_IDENTITY')
        require(row['limits'] == limits and all(type(v) is int for v in row['limits'].values()), 'CAPACITY_LIMIT')
        peaks, current = row['peaks'], row['current']
        require(isinstance(peaks, dict) and set(peaks) == fields and
                all(type(v) is int and v >= 0 for v in peaks.values()), 'PEAK_COUNTERS')
        current_fields = {'residentBytes', 'reservedBytes', 'entries'} | ({'decodeLanes'} if image else set())
        require(isinstance(current, dict) and set(current) == current_fields and
                all(type(v) is int and v >= 0 for v in current.values()), 'CURRENT_COUNTERS')
        require(0 < peaks['reservedBytes'] <= peaks['chargedBytes'] == peaks['residentBytes'] <= limits['bytes'] and
                0 < peaks['entries'] <= limits['entries'] and 0 < peaks[extra] <= limits[extra], 'CAPACITY_BOUND')
        if image:
            require(peaks == {'residentBytes': 1024, 'reservedBytes': 1024, 'chargedBytes': 1024,
                              'entries': 1, 'decodeLanes': 1}, 'IMAGE_FIXTURE_CHARGE')
            require(current['decodeLanes'] == 0, 'PENDING_IMAGE_LANE')
            observed_bytes, observed_entries = work['resources']['decodedBytes'], work['resources']['images']
        else:
            observed_bytes, observed_entries = work['surface']['glyphs']['bytes'], work['surface']['glyphs']['entries']
            require(peaks['metricPairs'] >= work['surface']['glyphs']['metricPairs'], 'PAIR_PEAK_BELOW_LIVE')
        require(current['residentBytes'] == observed_bytes and current['entries'] == observed_entries and
                current['reservedBytes'] == 0, 'LIVE_COUNTER_DISAGREEMENT')
        require(peaks['residentBytes'] >= observed_bytes and peaks['entries'] >= observed_entries, 'PEAK_BELOW_LIVE')
        if closed:
            require(all(v == 0 for v in current.values()), 'RETAINED_UI_CAPACITY')


def inspect(rows):
    require(len(rows) == 39, 'INCOMPLETE_CYCLES')
    known = {}
    for i, row in enumerate(rows):
        live = [o for o in row['uiReady']['owners'] if not o['work']['closed']]
        require(len(live) == 1 and live[0]['cycle'] == i and live[0]['id'] == row['uiOwnerId'] and
                live[0]['id'] not in known, 'PEAK_OWNER_IDENTITY')
        owner = live[0]
        capacity(owner.get('capacity'), owner['work'], False)
        known[owner['id']] = {'cycle': i, 'peaks': {k: owner['capacity'][k]['peaks'] for k in ['resources', 'glyphs']}}
        for boundary in ['uiReady', 'uiClosed']:
            for observed in [*row[boundary]['owners'], *row[boundary]['retired']]:
                require(observed['id'] in known and observed['cycle'] == known[observed['id']]['cycle'], 'FOREIGN_PEAK_OWNER')
                capacity(observed.get('capacity'), observed['work'], observed['work']['closed'])
                require({k: observed['capacity'][k]['peaks'] for k in ['resources', 'glyphs']} ==
                        known[observed['id']]['peaks'], 'PEAK_CHANGED_AFTER_READY')
    return {'owners': len(known), 'perOwnerImagePeakBytes': 1024,
            'glyphPeakRanges': {key: [min(o['peaks']['glyphs'][key] for o in known.values()),
                                     max(o['peaks']['glyphs'][key] for o in known.values())]
                                for key in next(iter(known.values()))['peaks']['glyphs']},
            'limits': {'imageBytes': 268435456, 'glyphBytes': 33554432, 'glyphEntries': 2048, 'metricPairs': 512},
            'scope': 'Per-owner lifetime logical image/glyph charge. These are not process RSS, driver allocation or surface-paint canvas peaks.'}


def main():
    path = Path(sys.argv[1]).resolve()
    result = read(path)
    require(result['identity'] == 'r16-mixed-ui-capacity/1' and result['status'] == 'PASS_SCOPED_MIXED_UI_OWNERS' and
            not result['failure'] and not result['changedInputs'], 'COLLECTION_FAILED')
    bindings = {**result['bindings'], **result['artifactHashes'], str(path): sha(path)}
    for p, expected in bindings.items():
        require(sha(p) == expected, 'CHANGED_INPUT:' + p)
    folder = Path(result['window']['directory'])
    cfg = read(path.parent / 'prepared.json')
    original_path = ROOT / 'scripts/engine/run-r16-mixed-ui-owners.py'
    original = module('ui_retirement_oracle', original_path)
    rows = read(folder / 'cycles.json')
    workload = original.inspect(rows)
    summary = inspect(rows)
    require(result['window']['launch']['exitCode'] == result['window']['launch']['terminalExitCode'] == 0, 'ABNORMAL_EXIT')
    resource = read(folder / 'resource-audit.json')
    require(resource['observedResourceAndWorkChecks'] == 'PASS' and not resource['failures'], 'ORIGINAL_RESOURCE_FAILURE')
    raw = read(folder / 'workbench-result.json')
    require(raw['status'] == 'PASS' and not raw['errors'] and len(raw['cases']) == 1 and
            raw['cases'][0]['status'] == 'PASS', 'ORIGINAL_CASE_FAILURE')
    patches = read(path.parent / 'patches.json')
    for kind, file, expected in [
        ('actor', folder / 'probe.mjs', Path(read(folder / 'method.json')['source'])),
        ('build', path.parent / 'build.mjs', ROOT / 'scripts/build-electron.mjs'),
    ]:
        text = file.read_bytes().decode('utf-8')
        for patch in reversed(patches[kind]):
            require(text.count(patch['after']) == 1, 'PATCH_IDENTITY')
            text = text.replace(patch['after'], patch['before'])
        require(text == expected.read_bytes().decode('utf-8'), 'ORIGINAL_CHANGED:' + kind)
    observer = patches['observer']
    require((path.parent / 'instrumented-view.ts').read_bytes().decode('utf-8') ==
            Path(observer['source']).read_bytes().decode('utf-8') + observer['appended'], 'OBSERVER_PRODUCT_PATCH')
    path_module = ROOT / 'scripts/engine/record-r16-mixed-ui-owners.py'
    native = module('ui_native_path_oracle', path_module)
    observation = read(path.parent / 'runtime-path-observation.json')
    native_paths = native.paths(observation, result['window']['launch'], Path(cfg['applicationRoot']), bindings)
    controls = []
    def ready(r): return r[0]['uiReady']['owners'][0]['capacity']
    def closed(r): return r[0]['uiClosed']['retired'][0]['capacity']
    mutations = [
        ('missing-capacity', lambda r: r[0]['uiReady']['owners'][0].pop('capacity'), 'MISSING_VIEW_CAPACITY'),
        ('wrong-version', lambda r: ready(r)['glyphs'].update(version='unknown'), 'CAPACITY_IDENTITY'),
        ('changed-budget', lambda r: ready(r)['resources']['limits'].update(bytes=536870912), 'CAPACITY_LIMIT'),
        ('missing-reservation', lambda r: ready(r)['glyphs']['peaks'].pop('reservedBytes'), 'PEAK_COUNTERS'),
        ('boolean-counter', lambda r: ready(r)['resources']['peaks'].update(entries=True), 'PEAK_COUNTERS'),
        ('double-charged-image', lambda r: ready(r)['resources']['peaks'].update(chargedBytes=2048), 'CAPACITY_BOUND'),
        ('cleared-glyph-peak', lambda r: closed(r)['glyphs']['peaks'].update(entries=0), 'CAPACITY_BOUND'),
        ('hidden-pending-decode', lambda r: closed(r)['resources']['current'].update(decodeLanes=1), 'PENDING_IMAGE_LANE'),
        ('retained-closed-bytes', lambda r: closed(r)['resources']['current'].update(residentBytes=1024), 'LIVE_COUNTER_DISAGREEMENT'),
        ('foreign-owner', lambda r: r[0]['uiClosed']['retired'][0].update(id=999), 'FOREIGN_PEAK_OWNER'),
        ('missing-cycle', lambda r: r.pop(), 'INCOMPLETE_CYCLES'),
    ]
    for name, mutate, expected in mutations:
        candidate = copy.deepcopy(rows)
        mutate(candidate)
        try:
            inspect(candidate)
        except ValueError as error:
            require(str(error) == expected, 'WRONG_CONTROL:' + name + ':' + str(error))
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('CORRUPTION_ACCEPTED:' + name)
    for p in [Path(__file__).resolve(), original_path, path_module, path.parent / 'runtime-path-observation.json']:
        bindings[str(p)] = sha(p)
    record = {'identity': 'r16-mixed-ui-capacity-admission/1', 'status': 'PASS_SCOPED_LIFETIME_UI_CAPACITY',
              'originalCases': ['P86-02-C2', 'P91-02-C3'], 'summary': summary, 'workload': workload,
              'nativePaths': native_paths, 'controls': controls, 'collection': {'path': str(path), 'sha256': sha(path)},
              'bindings': bindings, 'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'memoryFinding': {'status': resource['status'], 'rssAlert': resource['rssAlert']['status'],
                                'interpretation': 'Lifetime logical cache charge does not qualify whole-process memory or calibrated trend.'},
              'remaining': read(ROOT / 'docs/testing/R16-UI-CAPACITY-PEAKS-v1.json')['limitsOfEvidence']}
    target = Path(tempfile.mkdtemp(prefix='verified-', dir=path.parent.parent)) / 'record.json'
    target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(target), 'sha256': sha(target), 'summary': summary, 'workload': workload,
                      'controls': len(controls)}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
