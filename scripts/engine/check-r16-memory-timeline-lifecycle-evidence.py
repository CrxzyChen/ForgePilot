"""Verify full9+30 work, native timeline, source specialization and sampled peak."""
import argparse
import hashlib
import inspect
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=Path)
    args = parser.parse_args()
    root = args.run.resolve()
    read = lambda path: json.loads(Path(path).read_text(encoding='utf8'))
    bindings, cache, cases = {}, {}, []
    def bind(path, expected=None):
        path = str(Path(path).resolve())
        if path not in cache:
            cache[path] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
        if expected is not None:
            assert cache[path] == expected, path
        bindings[path] = cache[path]
        return cache[path]
    def current(path):
        bind(path)
        result = read(path)
        for field in ['hashes', 'artifactHashes']:
            for path, digest in result.get(field, {}).items():
                bind(path, digest)
        assert not result.get('changedInputs'), path
        return result
    run = current(root / 'result.json')
    arm = run['arm']
    assert arm is not None and run['failure'] is None
    raw = Path(arm['raw'])
    rows = read(raw / 'cycles.json')
    timeline = read(arm['timeline'])
    def check(name, action):
        try:
            cases.append({'id': name, 'status': 'PASS', 'details': action()})
        except Exception:
            cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})

    def source_and_controller():
        gate = current(arm['gate'])
        assert gate['status'] == 'PASS' and len(gate['cases']) == 2
        assert not gate['failures'] and not gate['skips'] and gate['qualification'] == 'NOT_RUN'
        manifest = current(root / 'on/method.json')
        original = ROOT / 'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
        bind(original, manifest['sourceSha256'])
        source = original.read_text(encoding='utf8')
        for patch in manifest['basePatches'] + manifest['patches']:
            assert source.count(patch['original']) == patch['occurrences']
            source = source.replace(patch['original'], patch['replacement'])
        assert source == (root / 'on/collector.ts').read_text(encoding='utf8')
        bind(root / 'on/collector.ts', manifest['generatedSha256'])
        driver = current(root / 'controller-method.json')
        bind(driver['source'], driver['sourceSha256'])
        spec = importlib.util.spec_from_file_location('controller', driver['source'])
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        source = inspect.getsource(module.run_arm)
        assert len(driver['patches']) == 3
        for patch in driver['patches']:
            assert source.count(patch['original']) == patch['occurrences']
            source = source.replace(patch['original'], patch['replacement'])
        assert source == (root / 'controller.py').read_text(encoding='utf8')
        bind(root / 'controller.py', driver['generatedSha256'])
        return {'engineCases': 2, 'fullProbePatchReplay': True, 'controllerChanges': 3, 'qualification': 'NOT_RUN'}

    def workload_and_images():
        assert len(rows) == 39 and [r['cycle'] for r in rows] == list(range(39))
        assert len({r['token'] for r in rows}) == 39
        assert len({(r['parent']['pid'], r['parent']['creationTime']) for r in rows}) == 1
        for index, row in enumerate(rows):
            assert row['completedFrames'] == len(row['frames']) == 120 and row['committedTicks'] >= 120
            assert row['closeMs'] <= 2000 and row['retiredObserver'] == {'width': 0, 'height': 0}
            assert row['audioReady']['starts'] == row['audioClosed']['stops'] == (index + 1) * 32
            assert row['audioClosed']['liveCursors'] == 0 and row['audioClosed']['contexts'] == []
            assert row['audioReady']['decodes'] == 4
            assert row['audioReady']['resourceRequests'] == (index + 1) * 4
            assert row['audioReady']['wavHashes'] == (index + 1) * 8
            frames = row['frames']
            assert all(a['captureSha256'] != b['captureSha256'] for a, b in zip(frames, frames[1:]))
            assert len({frame['captureSha256'] for frame in frames}) == 120
            assert [f['dpi'] for f in frames] == [row['dpi']] * 60 + [row['liveTransitionDpi']] * 60
            assert not any(f['family'].startswith('NativeUiPinned') for f in row['closedFonts'])
            assert not any(p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']
                           for p in row['afterCloseTree']['processes'])
        reconstructed = read(raw / 'reconstruction.json')
        assert reconstructed['cycles'] == 39 and reconstructed['observations'] == 79 and reconstructed['childExit'] == 0
        for dpi in ['1', '1.5', '2']:
            pair = []
            for kind in ['cdp', 'electron']:
                path = raw / f'capture-pair-{dpi}-{kind}.png'
                bind(path)
                with Image.open(path) as picture:
                    rgba = picture.convert('RGBA'); pair.append((rgba.size, rgba.tobytes()))
            assert pair[0] == pair[1], dpi
        for dpi in [1, 1.5, 2]:
            assert len([r for r in rows[9:] if r['liveTransitionDpi'] == dpi]) == 10
        return {'cycles': 39, 'warmup': 9, 'measured': 30, 'frames': 4680, 'measuredFrames': 3600,
                'ticks': sum(r['committedTicks'] for r in rows), 'audioPairs': 1248, 'measuredAudioPairs': 960,
                'boundaryObservations': 79, 'boundaryAttempts': reconstructed['attempts'], 'decodedImages': 6,
                'maximumCloseMs': max(r['closeMs'] for r in rows)}

    def native_trace():
        value = current(arm['timeline'])
        assert value['identity'] == 'r16-owned-memory-timeline/2'
        assert value['status'] == 'PASS' and value['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
        for field in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures']:
            assert value[field] == 0, field
        events = [json.loads(line) for line in Path(arm['timeline']).with_name('samples.jsonl').read_text().splitlines()]
        assert len(events) == value['completeSamples'] and len(events) > 100
        assert [e['slot'] for e in events] == list(range(len(events)))
        assert all(e['kind'] == 'regular' for e in events[:-1]) and events[-1]['kind'] == 'final'
        snapshots = [e['sample']['observation'] for e in events]
        owner_peaks = {}
        retired_native = {(p['pid'], p['birthFileTime100ns']): int(row['afterCloseTree']['afterUnixNs'])
            for row in rows for p in row['beforeCloseTree']['processes']
            if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
        assert len(retired_native) == 78
        for event, snapshot in zip(events, snapshots):
            assert snapshot['version'] == 'owned-process-native-snapshot/1'
            assert snapshot['status'] == 'MEASURED'
            assert (snapshot['rootPid'], snapshot['rootBirth']) == (arm['rootPid'], arm['rootBirth'])
            assert event['endedNs'] - event['startedNs'] <= 100_000_000
            if event['kind'] == 'regular':
                assert 0 <= event['startedNs'] - event['dueNs'] <= 100_000_000
            for field in ['rssBytes', 'privateBytes']:
                assert snapshot[field] == sum(p[field] for p in snapshot['processes'])
            for process in snapshot['processes']:
                assert process['pid'] != value['observerPid']
                key = (process['pid'], process['birthFileTime100ns'])
                if key in retired_native:
                    assert int(snapshot['beforeUnixNs']) <= retired_native[key], 'Retired native generation observed alive later'
                owner_peaks[key] = max(owner_peaks.get(key, 0), process['rssBytes'])
        assert len(owner_peaks) == len(value['processes'])
        assert all(owner_peaks[(p['pid'], p['birth'])] == p['sampledRssPeakBytes'] for p in value['processes'])
        assert value['sampledTreeRssPeak']['bytes'] == max(s['rssBytes'] for s in snapshots)
        assert value['sampledTreePrivateCommitPeak']['bytes'] == max(s['privateBytes'] for s in snapshots)
        assert int(snapshots[0]['afterUnixNs']) < int(rows[0]['beforeCloseTree']['beforeUnixNs'])
        assert int(snapshots[-1]['beforeUnixNs']) > int(rows[-1]['afterCloseTree']['afterUnixNs'])
        assert not any(p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']
                       for p in snapshots[-1]['processes'])
        before_ready = read(Path(arm['timeline']).with_name('ready.json'))
        assert before_ready['status'] == 'MEASURED'
        assert before_ready['firstSampleEndedNs'] == events[0]['endedNs']
        return {'samples': len(events), 'owners': len(owner_peaks), 'sampledPeakMiB': value['sampledTreeRssPeak']['bytes'] / 1048576,
                'nativeGenerationsCheckedAfterRetirement': len(retired_native),
                'privateCommitPeakMiB': value['sampledTreePrivateCommitPeak']['bytes'] / 1048576,
                'observerCpuMs': value['observerCpuMs'], 'elapsedMs': value['elapsedMs'],
                'maximumObservationDurationMs': value['maximumObservationDurationMs'], 'coverage': value['coverage']}

    def verdict_scope():
        aggregate = read(run['assessment']); bind(run['assessment'])
        boundary = read(raw / 'memory-assessment.json')
        assert aggregate['qualification'] == boundary['qualification'] == run['qualification'] == 'NOT_RUN'
        assert aggregate['trendCalibration'] == boundary['trendCalibration'] == 'NOT_RUN'
        assert aggregate['rssAlert'] == boundary['rssAlert']
        assert aggregate['sampledLifecyclePeak']['observedMiB'] == timeline['sampledTreeRssPeak']['bytes'] / 1048576
        expected = 'FAIL' if timeline['sampledTreeRssPeak']['bytes'] > 1536 * 1048576 else 'PASS_SAMPLED_LIFECYCLE_WINDOW'
        assert aggregate['sampledLifecyclePeak']['verdict'] == expected
        assert aggregate['status'] == ('FAIL' if expected == 'FAIL' else 'REVIEW_REQUIRED')
        return {'sampledWindowBudget': expected, 'trend': 'REVIEW_REQUIRED', 'qualification': 'NOT_RUN',
                'rssAlert': aggregate['rssAlert']['status'], 'completedRepetition': run['repetition']}

    for name, action in [('current-sources-controller-and-full-probe-exact-replay', source_and_controller),
                         ('all39-original-work-and-retirement-cases-and-six-decoded-pngs', workload_and_images),
                         ('every-native-slot-generation-and-peak-independently-replayed', native_trace),
                         ('finite-lifecycle-budget-and-uncalibrated-trend-never-promote-qualification', verdict_scope)]:
        check(name, action)
    bind(Path(__file__))
    output = Path(tempfile.mkdtemp(prefix='audit-', dir=root))
    report = {'identity': 'r16-memory-timeline-lifecycle-evidence/1',
        'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'cases': cases,
        'failures': [c for c in cases if c['status'] == 'FAIL'], 'skips': [], 'hashes': bindings,
        'scope': 'Raw observation integrity and finite sampled lifecycle-window scope only', 'qualification': 'NOT_RUN'}
    (output / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'output': str(output), 'status': report['status'], 'bindings': len(bindings), 'cases': cases}))
    return int(report['status'] != 'PASS')


if __name__ == '__main__':
    raise SystemExit(main())
