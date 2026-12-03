"""R18 evidence rejection preflight. Passing preflight never grants qualification.

This boundary checks necessary conditions only. Device provenance, source/build
admission, observer equivalence, memory retention and full domain coverage still
need their independent evaluators. Control vectors are never measurements.
"""
import hashlib
import json
import math
from pathlib import Path
from r18_frame_tick_admission import check_cell

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/design/R18-COMBINED-CONTRACT-v1.json'
CONTRACT_SHA = '5cf2f0169c7d638567a7271fca6cd7370e6aaf5e31e4720a9b5516354b79238e'


def contract():
    raw = CONTRACT.read_bytes()
    if hashlib.sha256(raw).hexdigest() != CONTRACT_SHA:
        raise ValueError('R18_CONTRACT_CHANGED')
    return json.loads(raw)


def finite(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def evaluate(profile):
    frozen = contract()
    issues = []

    def issue(code, address):
        issues.append({'code': code, 'address': address})

    if not isinstance(profile, dict):
        profile = {}
        issue('INVALID_PROFILE', '')
    separate_ticks = profile.get('identity') == 'r18-qualification-preflight-input/2'
    if profile.get('identity') not in ('r18-qualification-preflight-input/1', 'r18-qualification-preflight-input/2'):
        issue('INVALID_PROFILE_VERSION', '/identity')
    if profile.get('fixture') != frozen['fixture']:
        issue('FIXTURE_CHANGED_OR_MISSING', '/fixture')
    if profile.get('sampling') != frozen['sampling']:
        issue('SAMPLING_CHANGED_OR_MISSING', '/sampling')
    if profile.get('budgets') != frozen['budgets']:
        issue('BUDGETS_CHANGED_OR_MISSING', '/budgets')
    if profile.get('kind') not in ('CONTROL', 'CAPTURE'):
        issue('EVIDENCE_KIND_MISSING', '/kind')
    for field in ('failures', 'requiredSkips'):
        if profile.get(field) != []:
            issue('FAILED_OR_SKIPPED_REQUIRED_CASE', '/' + field)

    count = frozen['sampling']['measuredFrames']
    warm = frozen['sampling']['warmupFrames']
    metrics = {row['id'].split('.', 1)[1]: row for row in frozen['budgets']['metrics']}
    expected = {(host, preset, repetition)
                for host in ('Studio', 'Player')
                for preset in frozen['fixture']['presets']
                for repetition in range(1, frozen['sampling']['repetitions'] + 1)}
    seen = set()
    cells = profile.get('cells')
    if not isinstance(cells, list):
        cells = []
        issue('MISSING_CELLS', '/cells')
    reductions = []

    def reduce_values(key, address, metric, values, limit, percentile=None, blocking=True):
        if not isinstance(values, list) or not values or not all(finite(v) for v in values):
            issue('MISSING_OR_INVALID_RAW_SERIES', address + '/' + metric)
            return
        value = (sorted(values)[(len(values) * percentile + 99) // 100 - 1]
                 if percentile else max(values))
        reductions.append({'cell': list(key), 'metric': metric,
                           'samples': len(values), 'value': value, 'limit': limit,
                           'blocking': blocking})
        if value > limit and blocking:
            issue('BUDGET_EXCEEDED', address + '/' + metric)

    for ordinal, cell in enumerate(cells):
        address = '/cells/' + str(ordinal)
        if not isinstance(cell, dict):
            issue('INVALID_CELL', address)
            continue
        key = (cell.get('host'), cell.get('preset'), cell.get('repetition'))
        if (not all(type(v) is str for v in key[:2]) or
                type(key[2]) is not int or key not in expected):
            issue('UNKNOWN_CELL', address)
            continue
        if key in seen:
            issue('DUPLICATE_CELL', address)
        seen.add(key)
        frames = cell.get('frames')
        if not isinstance(frames, list) or len(frames) != count:
            issue('MISSING_FRAME_SAMPLES', address + '/frames')
            frames = frames if isinstance(frames, list) else []
        present_ids = set()
        durations = []
        simulation = check_cell(cell, warm, count, issue, address) if separate_ticks else []
        for index, frame in enumerate(frames):
            loc = address + '/frames/' + str(index)
            if not isinstance(frame, dict):
                issue('INVALID_FRAME', loc)
                continue
            if not separate_ticks and (type(frame.get('tick')) is not int or frame['tick'] != warm + index + 1):
                issue('DROPPED_OR_REORDERED_TICK', loc + '/tick')
            present = frame.get('presentId')
            if not isinstance(present, str) or not present or present in present_ids:
                issue('MISSING_OR_DUPLICATE_PRESENT', loc + '/presentId')
            else:
                present_ids.add(present)
            # A timing with no association is insufficient even when its value is small.
            gpu = frame.get('gpu')
            if (not isinstance(gpu, dict) or not present or
                    gpu.get('presentId') != present or
                    not finite(gpu.get('startMs')) or not finite(gpu.get('endMs')) or
                    gpu['endMs'] < gpu['startMs']):
                issue('MISSING_GPU_FRAME_ASSOCIATION', loc + '/gpu')
            for name, target in [('frameMs', durations), ('simulationMs', simulation)]:
                if separate_ticks and name == 'simulationMs':
                    continue
                value = frame.get(name)
                if not finite(value):
                    issue('INVALID_RAW_DURATION', loc + '/' + name)
                else:
                    target.append(value)
        inputs = cell.get('inputs')
        if not isinstance(inputs, list) or not inputs:
            issue('MISSING_PHYSICAL_INPUT', address + '/inputs')
            inputs = []
        latencies = []
        input_ids = set()
        for index, event in enumerate(inputs):
            loc = address + '/inputs/' + str(index)
            if not isinstance(event, dict):
                issue('INVALID_INPUT', loc)
                continue
            identifier = event.get('id')
            if not isinstance(identifier, str) or not identifier or identifier in input_ids:
                issue('MISSING_OR_DUPLICATE_INPUT', loc + '/id')
            else:
                input_ids.add(identifier)
            if (event.get('origin') != 'physical' or
                    not isinstance(event.get('presentId'), str) or
                    event['presentId'] not in present_ids):
                issue('INPUT_NOT_LINKED_TO_COMPOSED_FRAME', loc)
            start, end = event.get('startMs'), event.get('composedMs')
            if not finite(start) or not finite(end) or end < start:
                issue('INVALID_INPUT_CLOCK', loc)
            else:
                latencies.append(end - start)
        # Recompute each cell separately: pooled means/FPS cannot replace tails.
        for metric, values, percentile in [
                ('frameProcessingP95Ms', durations, 95),
                ('simulationP99Ms', simulation, 99),
                ('inputToComposedPixelP95Ms', latencies, 95)]:
            if values:
                reduce_values(key, address, metric, values, metrics[metric]['activeValue'], percentile)
        # Do not turn the frozen allocation targets into new hard gates.
        if simulation:
            reduce_values(key, address, 'simulationP95Ms', simulation,
                          metrics['simulationP95Ms']['activeValue'], 95, False)
        gpu_times = [frame['gpu']['endMs'] - frame['gpu']['startMs'] for frame in frames
                     if isinstance(frame, dict) and isinstance(frame.get('gpu'), dict)
                     and finite(frame['gpu'].get('startMs')) and finite(frame['gpu'].get('endMs'))
                     and frame['gpu']['endMs'] >= frame['gpu']['startMs']]
        if gpu_times:
            reduce_values(key, address, 'gpuMainPassP95Ms', gpu_times,
                          metrics['gpuMainPassP95Ms']['activeValue'], 95, False)
        batches = cell.get('cpuBatches')
        if (not isinstance(batches, list) or not batches or
                not all(isinstance(row, dict) and finite(row.get('cpuMicros')) and
                        type(row.get('ticks')) is int and row['ticks'] > 0 for row in batches)):
            issue('MISSING_OR_INVALID_CPU_BATCHES', address + '/cpuBatches')
        else:
            try:
                cpu = math.fsum(row['cpuMicros'] for row in batches) / 1000 / sum(row['ticks'] for row in batches)
                reduce_values(key, address, 'meanProcessCpuMsPerTick', [cpu],
                              metrics['meanProcessCpuMsPerTick']['activeValue'], blocking=False)
            except OverflowError:
                issue('MISSING_OR_INVALID_CPU_BATCHES', address + '/cpuBatches')
        required = {name: metrics[name]['activeValue'] for name in
                    ['coldReadyMaxMs', 'closeMaxMs', 'runtimePeakRssMiB',
                     'studioViewportPeakRssMiB' if key[0] == 'Studio' else 'playerPeakRssMiB']}
        required.update(frozen['budgets']['capacities'])
        required.update(frozen['budgets']['workload'])
        series = cell.get('series')
        if not isinstance(series, dict) or set(series) != set(required):
            issue('INCOMPLETE_OR_UNKNOWN_METRIC_SERIES', address + '/series')
            series = series if isinstance(series, dict) else {}
        counts = {'glyphEntries', 'hostQueuedRequests', 'hostAudioQueuedOperations',
                  'decodeLanes', 'decodeQueuedUniqueClips', *frozen['budgets']['workload']}
        for name, limit in required.items():
            values = series.get(name)
            if name in counts and isinstance(values, list) and any(type(v) is not int for v in values):
                issue('INVALID_CAPACITY_OR_WORK_COUNT', address + '/series/' + name)
            reduce_values(key, address + '/series', name, values, limit)
    if seen != expected:
        issue('INCOMPLETE_HOST_PRESET_REPETITIONS', '/cells')
    return {'identity': 'r18-qualification-preflight/2' if separate_ticks else 'r18-qualification-preflight/1',
            'status': 'REJECTED' if issues else 'READY_FOR_DOMAIN_REVIEW',
            'issues': issues, 'reductions': reductions,
            'qualification': 'NOT_RUN', 'formalAdmission': False,
            'remaining': ['SOURCE_BUILD_AND_DEVICE_PROVENANCE', 'OBSERVER_EQUIVALENCE',
                          'MEMORY_CAPACITY_AND_RETIREMENT', 'FULL_DOMAIN_COVERAGE'],
            'scope': 'NECESSARY_CONDITIONS_ONLY_NOT_PERFORMANCE_QUALIFICATION'}


def main():
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', type=Path)
    args = parser.parse_args()
    try:
        raw = args.profile.read_bytes()
        result = evaluate(json.loads(raw))
        result['input'] = {'path': str(args.profile.resolve()),
                           'sha256': hashlib.sha256(raw).hexdigest()}
    except (OSError, ValueError) as error:
        result = {'identity': 'r18-qualification-preflight/1', 'status': 'REJECTED',
                  'issues': [{'code': 'UNREADABLE_OR_INVALID_PROFILE',
                              'address': str(args.profile), 'detail': str(error)}],
                  'qualification': 'NOT_RUN', 'formalAdmission': False}
    result['contract'] = {'path': str(CONTRACT), 'sha256': CONTRACT_SHA}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 1 if result['issues'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
