"""Verify actual mixed-run lifetime audio peaks, separately from process memory."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import struct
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


def pcm_bytes(path):
    data = path.read_bytes()
    require(data[:4] == b'RIFF' and data[8:12] == b'WAVE' and
            struct.unpack_from('<I', data, 4)[0] + 8 == len(data), 'WAVE_IDENTITY')
    chunks, pos = {}, 12
    while pos < len(data):
        kind, size = data[pos:pos + 4], struct.unpack_from('<I', data, pos + 4)[0]
        require(kind not in chunks and pos + 8 + size <= len(data), 'WAVE_CHUNK')
        chunks[kind] = data[pos + 8:pos + 8 + size]
        pos += 8 + size + (size % 2)
    require(pos == len(data), 'WAVE_EXTENT')
    fmt = struct.unpack_from('<HHIIHH', chunks[b'fmt '])
    tag, channels, rate, byte_rate, block, bits = fmt
    require(tag in (1, 3) and 1 <= channels <= 2 and bits % 8 == 0 and
            block == channels * bits // 8 and byte_rate == rate * block and
            len(chunks[b'data']) % block == 0, 'WAVE_FORMAT')
    return len(chunks[b'data']) // block * channels * 4


LIMITS = {'pcmBytes': 268435456, 'resourceLanes': 1,
          'activeDeviceOperations': 1, 'queuedDeviceOperations': 4}


def inspect(rows, expected):
    known = {}
    for i, row in enumerate(rows):
        live = [o for o in row['residencyReady']['owners'] if not o['residency']['closed']]
        require(len(live) == 1 and live[0]['cycle'] == i, 'PEAK_OWNER_IDENTITY')
        owner = live[0]
        require(owner['id'] not in known, 'REUSED_PEAK_OWNER')
        known[owner['id']] = i
        for observed in [*row['residencyReady']['owners'], *row['residencyReady']['retired'],
                         *row['residencyClosed']['owners'], *row['residencyClosed']['retired']]:
            require(observed['id'] in known and observed['cycle'] == known[observed['id']], 'FOREIGN_PEAK_OWNER')
            capacity = observed.get('capacity')
            require(isinstance(capacity, dict) and set(capacity) == {'version', 'limits', 'peaks'} and
                    capacity['version'] == 'native-audio-capacity/1', 'MISSING_CAPACITY_IDENTITY')
            require(capacity['limits'] == LIMITS and
                    all(type(v) is int for v in capacity['limits'].values()), 'CHANGED_CAPACITY_LIMIT')
            peaks = capacity['peaks']
            require(isinstance(peaks, dict) and set(peaks) == set(expected) and
                    all(type(v) is int and v >= 0 for v in peaks.values()), 'INCOMPLETE_PEAK_COUNTERS')
            require(peaks == expected, 'PEAK_WORKLOAD_MISMATCH')
    require(len(known) == len(rows) == 39, 'INCOMPLETE_PEAK_LIFETIMES')
    return {'owners': len(known), 'perOwnerPeaks': expected, 'limits': LIMITS,
            'scope': 'Lifetime logical audio owner admission peaks. Not physical-memory peaks or aggregate concurrent process/device allocation.'}


def main():
    result_path = Path(sys.argv[1]).resolve()
    result = read(result_path)
    require(result['identity'] == 'r16-workbench-audio-capacity/1' and
            result['status'] == 'PASS_ORDINARY_AUDIO_OWNER_LIFECYCLE' and
            not result['failure'] and not result['changedInputs'], 'COLLECTION_FAILED')
    bindings = {**result['bindings'], **result['artifactHashes'], str(result_path): sha(result_path)}
    for path, expected in bindings.items():
        require(sha(path) == expected, 'CHANGED_INPUT:' + path)
    out = result_path.parent
    cfg = read(out / 'prepared.json')
    folder = Path(result['window']['directory'])
    rows = read(folder / 'cycles.json')
    original_path = ROOT / 'scripts/engine/verify-r16-workbench-audio-residency.py'
    original = module('audio_residency_audit', original_path)
    work = original.inspect(rows)
    require(work['distinctFrames'] == 4680 and work['audioStartStopPairs'] == 1248 and
            result['window']['launch']['exitCode'] == result['window']['launch']['terminalExitCode'] == 0, 'ORIGINAL_WORKLOAD_OR_EXIT')
    resources = read(folder / 'resource-audit.json')
    require(resources['observedResourceAndWorkChecks'] == 'PASS' and not resources['failures'], 'ORIGINAL_RESOURCE_FAILURE')
    raw = read(folder / 'workbench-result.json')
    require(raw['status'] == 'PASS' and not raw['errors'] and len(raw['cases']) == 1 and
            raw['cases'][0]['status'] == 'PASS', 'ORIGINAL_CASE_FAILURE')
    waves = sorted((folder / 'project/assets').glob('tone-*.wav'))
    require(len(waves) == 4 and all(str(p) in bindings for p in waves), 'FIXTURE_PCM_IDENTITY')
    unique = {sha(p): pcm_bytes(p) for p in waves}
    require(len(unique) == 4, 'FIXTURE_PCM_DEDUPLICATION')
    expected = {'residentBytes': sum(unique.values()), 'reservedBytes': max(unique.values()),
                'chargedPcmBytes': sum(unique.values()), 'retainedClips': len(unique),
                'activeVoices': 32, 'resourceLanes': 1,
                'activeDeviceOperations': 1, 'queuedDeviceOperations': 1}
    summary = inspect(rows, expected)
    patches = read(out / 'patches.json')
    actor = (folder / 'probe.mjs').read_bytes().decode('utf-8')
    for patch in reversed(patches['actor']):
        require(actor.count(patch['after']) == 1, 'ACTOR_PATCH_IDENTITY')
        actor = actor.replace(patch['after'], patch['before'])
    source = Path(read(folder / 'method.json')['source'])
    require(actor == source.read_bytes().decode('utf-8'), 'ORIGINAL_ASSERTIONS_CHANGED')
    build = (out / 'build.mjs').read_bytes().decode('utf-8')
    for patch in reversed(patches['build']):
        require(build.count(patch['after']) == 1, 'BUILD_PATCH_IDENTITY')
        build = build.replace(patch['after'], patch['before'])
    require(build == (ROOT / 'scripts/build-electron.mjs').read_bytes().decode('utf-8'), 'ORDINARY_BUILD_CHANGED')
    obs = patches['observer']
    require(Path(obs['transformed']).read_bytes().decode('utf-8') ==
            Path(obs['source']).read_bytes().decode('utf-8') + obs['appended'], 'PRODUCT_OBSERVER_PATCH')
    require(any('native-audio-capacity/1' in p.read_text(encoding='utf-8') for p in
                (Path(cfg['applicationRoot']) / 'dist/electron/renderer').rglob('*.js')), 'BUILT_CAPACITY_MISSING')
    path_auditor = ROOT / 'scripts/engine/record-r16-mixed-ui-owners.py'
    native = module('native_path_audit', path_auditor)
    observed = read(out / 'runtime-path-observation.json')
    paths = native.paths(observed, result['window']['launch'], Path(cfg['applicationRoot']), bindings)
    controls = []
    mutations = [
        ('missing-capacity', lambda r: r[0]['residencyReady']['owners'][0].pop('capacity'), 'MISSING_CAPACITY_IDENTITY'),
        ('wrong-version', lambda r: r[0]['residencyReady']['owners'][0]['capacity'].update(version='unknown'), 'MISSING_CAPACITY_IDENTITY'),
        ('changed-budget', lambda r: r[0]['residencyReady']['owners'][0]['capacity']['limits'].update(pcmBytes=536870912), 'CHANGED_CAPACITY_LIMIT'),
        ('missing-reservation', lambda r: r[0]['residencyReady']['owners'][0]['capacity']['peaks'].pop('reservedBytes'), 'INCOMPLETE_PEAK_COUNTERS'),
        ('boolean-counter', lambda r: r[0]['residencyReady']['owners'][0]['capacity']['peaks'].update(resourceLanes=True), 'INCOMPLETE_PEAK_COUNTERS'),
        ('double-charge', lambda r: r[0]['residencyReady']['owners'][0]['capacity']['peaks'].update(chargedPcmBytes=sum(unique.values()) + max(unique.values())), 'PEAK_WORKLOAD_MISMATCH'),
        ('cleared-peaks-on-close', lambda r: r[0]['residencyClosed']['retired'][0]['capacity']['peaks'].update(residentBytes=0), 'PEAK_WORKLOAD_MISMATCH'),
        ('queue-overflow-hidden', lambda r: r[0]['residencyClosed']['retired'][0]['capacity']['peaks'].update(queuedDeviceOperations=5), 'PEAK_WORKLOAD_MISMATCH'),
        ('foreign-peak-owner', lambda r: r[0]['residencyClosed']['retired'][0].update(id=999), 'FOREIGN_PEAK_OWNER'),
        ('missing-cycle', lambda r: r.pop(), 'INCOMPLETE_PEAK_LIFETIMES'),
    ]
    for name, mutate, error in mutations:
        candidate = copy.deepcopy(rows)
        mutate(candidate)
        try:
            inspect(candidate, expected)
        except ValueError as caught:
            require(str(caught) == error, 'WRONG_CONTROL:' + name)
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(caught)})
        else:
            raise ValueError('INVALID_CAPACITY_ACCEPTED:' + name)
    for path in [Path(__file__).resolve(), original_path, path_auditor, out / 'runtime-path-observation.json']:
        bindings[str(path)] = sha(path)
    record = {'identity': 'r16-workbench-audio-capacity-admission/1', 'status': 'PASS_SCOPED_LIFETIME_AUDIO_CAPACITY',
              'originalCases': ['P86-02-C2', 'P91-02-C3'], 'summary': summary, 'workload': work,
              'nativePaths': paths, 'controls': controls, 'collection': {'path': str(result_path), 'sha256': sha(result_path)},
              'bindings': bindings, 'memoryFinding': {'status': resources['status'],
                'interpretation': 'Logical PCM/device queue peaks do not establish whole-process memory qualification.'},
              'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'remaining': [item for item in read(ROOT / 'docs/testing/R16-AUDIO-CAPACITY-PEAKS-v1.json')['remaining']
                            if item != 'Current ordinary mixed Workbench peak collection']}
    target = Path(tempfile.mkdtemp(prefix='verified-', dir=out.parent)) / 'record.json'
    target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(target), 'sha256': sha(target), 'summary': summary,
                      'workload': work, 'controls': len(controls)}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
