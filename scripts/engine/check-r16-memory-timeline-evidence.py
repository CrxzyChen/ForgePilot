"""Audit raw native timeline, unchanged Workbench assertions, pixels and coverage."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('control', type=Path)
    parser.add_argument('checks', type=Path)
    args = parser.parse_args()
    root = args.control.resolve()
    read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
    cache, bindings = {}, {}
    def bind(path, expected=None):
        path = Path(path).resolve()
        if str(path) not in cache:
            cache[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
        if expected is not None:
            assert cache[str(path)] == expected, str(path)
        bindings[str(path)] = cache[str(path)]
        return cache[str(path)]
    def current(path):
        bind(path)
        value = read(path)
        for field in ['hashes', 'artifactHashes']:
            for p, h in value.get(field, {}).items():
                bind(p, h)
        assert not value.get('changedInputs')
        return value
    report = current(root / 'result.json')
    assert report['status'] == 'COLLECTED_PENDING_AUDIT' and not report['failure']
    arms = {a['mode']: a for a in report['arms']}
    cases = []

    def check(name, fn):
        try:
            cases.append({'id': name, 'status': 'PASS', 'details': fn()})
        except Exception:
            cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})

    def original_probe_and_bindings():
        original = ROOT / 'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
        hashes = []
        for mode in ['off', 'on']:
            arm = arms[mode]
            gate = current(arm['gate'])
            assert gate['status'] == 'PASS' and len(gate['cases']) == 2
            assert all(c['status'] == 'PASS' for c in gate['cases']) and not gate['failures'] and not gate['skips']
            assert gate['qualification'] == 'NOT_RUN'
            method = current(root / mode / 'method.json')
            bind(original, method['sourceSha256'])
            source = original.read_text(encoding='utf8')
            for patch in method['basePatches'] + method['patches']:
                assert source.count(patch['original']) == patch['occurrences']
                source = source.replace(patch['original'], patch['replacement'])
            generated = root / mode / 'collector.ts'
            assert source == generated.read_text(encoding='utf8')
            bind(generated, method['generatedSha256'])
            # Off and on probes are byte-identical except their private output paths.
            probe = Path(arm['raw']) / 'probe.mjs'
            text = probe.read_text(encoding='utf8').replace(str(Path(arm['raw'])).replace('\\', '\\\\'), '<RAW>')
            hashes.append(hashlib.sha256(text.encode()).hexdigest())
        assert hashes[0] == hashes[1], 'Off/on measured probes differ beyond private output directory'
        return {'gates': 2, 'gateCases': 4, 'exactPatchReplay': True, 'sameMeasuredProbe': True}

    def original_work_and_pixels():
        values, pixels = {}, {}
        for mode, arm in arms.items():
            raw = Path(arm['raw'])
            rows = read(raw / 'cycles.json')
            assert len(rows) == 3
            assert len({(c['parent']['pid'], c['parent']['creationTime']) for c in rows}) == 1
            assert all(len(c['frames']) == c['completedFrames'] == 120 and c['committedTicks'] >= 120 for c in rows)
            assert all(c['closeMs'] <= 2000 and c['retiredObserver'] == {'width': 0, 'height': 0} for c in rows)
            for index, cycle in enumerate(rows):
                assert cycle['cycle'] == index
                assert cycle['audioReady']['starts'] == cycle['audioClosed']['stops'] == (index + 1) * 32
                assert cycle['audioClosed']['liveCursors'] == 0 and cycle['audioClosed']['contexts'] == []
                assert cycle['audioReady']['decodes'] == 4
                frames = cycle['frames']
                assert all(a['captureSha256'] != b['captureSha256'] for a, b in zip(frames, frames[1:]))
            reconstructed = read(raw / 'reconstruction.json')
            assert reconstructed['cycles'] == 3 and reconstructed['observations'] == 7 and reconstructed['childExit'] == 0
            for dpi in ['1', '1.5', '2']:
                pair = []
                for method in ['cdp', 'electron']:
                    file = raw / f'capture-pair-{dpi}-{method}.png'
                    bind(file)
                    with Image.open(file) as picture:
                        decoded = picture.convert('RGBA')
                        pair.append((decoded.size, decoded.tobytes()))
                assert pair[0] == pair[1]
                pixels[(mode, dpi)] = pair[0]
            values[mode] = {'frames': 360, 'ticks': sum(c['committedTicks'] for c in rows),
                'audioPairs': 96, 'closeMaxMs': max(c['closeMs'] for c in rows),
                'boundaryRssPeakMiB': max(c[key]['rssBytes'] for c in rows for key in ['beforeCloseTree', 'afterCloseTree']) / 1048576}
        for dpi in ['1', '1.5', '2']:
            assert pixels[('off', dpi)] == pixels[('on', dpi)], f'Cross-arm pixels changed at {dpi}'
        return {'arms': values, 'decodedImages': 12, 'crossArmExactPixelPairs': 3, 'scope': 'Functional equivalence only'}

    def timeline_replay():
        arm = arms['on']
        receipt = current(arm['timeline'])
        assert receipt['status'] == 'PASS' and receipt['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
        assert receipt['completion'] == 'EXPLICIT_STOP'
        for field in ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures']:
            assert receipt[field] == 0
        timeline_dir = Path(arm['timeline']).parent
        samples = [json.loads(line) for line in (timeline_dir / 'samples.jsonl').read_text().splitlines()]
        assert len(samples) == receipt['completeSamples']
        assert [r['slot'] for r in samples] == list(range(len(samples)))
        assert samples[-1]['kind'] == 'final' and all(r['kind'] == 'regular' for r in samples[:-1])
        observations = [r['sample']['observation'] for r in samples]
        for sample in observations:
            assert sample['version'] == 'owned-process-native-snapshot/1'
            assert (sample['rootPid'], sample['rootBirth']) == (arm['rootPid'], arm['rootBirth'])
            assert not any(p['pid'] == receipt['observerPid'] for p in sample['processes'])
            for field in ['rssBytes', 'privateBytes']:
                assert sample[field] == sum(p[field] for p in sample['processes'])
        assert receipt['sampledTreeRssPeak']['bytes'] == max(s['rssBytes'] for s in observations)
        assert receipt['sampledTreePrivateCommitPeak']['bytes'] == max(s['privateBytes'] for s in observations)
        rows = read(Path(arm['raw']) / 'cycles.json')
        assert int(observations[0]['afterUnixNs']) < int(rows[0]['beforeCloseTree']['beforeUnixNs'])
        assert int(observations[-1]['beforeUnixNs']) > int(rows[-1]['afterCloseTree']['afterUnixNs'])
        summary = {}
        for sample in observations:
            for p in sample['processes']:
                key = (p['pid'], p['birthFileTime100ns'])
                summary[key] = max(summary.get(key, 0), p['rssBytes'])
        assert len(summary) == len(receipt['processes'])
        assert all(summary[(p['pid'], p['birth'])] == p['sampledRssPeakBytes'] for p in receipt['processes'])
        boundary = max(c[k]['rssBytes'] for c in rows for k in ['beforeCloseTree', 'afterCloseTree'])
        return {'samples': len(samples), 'owners': len(summary),
            'sampledRssPeakMiB': receipt['sampledTreeRssPeak']['bytes'] / 1048576,
            'boundaryPeakMiB': boundary / 1048576,
            'additionalObservedPeakMiB': (receipt['sampledTreeRssPeak']['bytes'] - boundary) / 1048576,
            'observerCpuMs': receipt['observerCpuMs'], 'elapsedMs': receipt['elapsedMs'],
            'maximumObservationDurationMs': receipt['maximumObservationDurationMs'],
            'qualification': 'NOT_RUN'}

    def regressions():
        value = current(args.checks)
        assert value['status'] == 'PASS' and len(value['cases']) == 6 and not value['failures'] and not value['skips']
        assert all(c['status'] == 'PASS' for c in value['cases'])
        return {'passed': 6, 'ignored': 0, 'formalQualification': 'NOT_RUN'}

    check('source-artifact-bindings-and-exact-original-probe-specialization', original_probe_and_bindings)
    check('both-real-workbench-workloads-retirement-and-decoded-pixels', original_work_and_pixels)
    check('native-timeline-all-slots-owners-and-peaks-replay', timeline_replay)
    check('native-units-generation-and-negative-coverage-tests', regressions)
    bind(Path(__file__))
    out = Path(tempfile.mkdtemp(prefix='audit-', dir=root))
    result = {'identity': 'r16-memory-timeline-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
        'cases': cases, 'failures': [c for c in cases if c['status'] == 'FAIL'], 'skips': [],
        'qualification': 'NOT_RUN', 'hashes': bindings,
        'scope': 'Short instrumentation validation, not long memory, CPU, GPU, latency or R16 qualification.'}
    (out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'output': str(out), 'status': result['status'], 'bindings': len(bindings), 'cases': cases}))
    return int(result['status'] != 'PASS')


if __name__ == '__main__':
    raise SystemExit(main())
