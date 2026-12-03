"""Verify real portable window captures and bounded resource-worker interruption."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h == expected, str(p)
    bindings[str(p)] = h
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def ref(path):
    p = bind(path)
    return {'path': str(p), 'sha256': bindings[str(p)]}


def main():
    reports = [
        'artifacts/engine-functional/R18/P92-01-standalone-player-window/run-akvlrI/result.json',
        'artifacts/engine-functional/R18/resource-worker-interruption/run-rXPa9v/result.json',
    ]
    for path, count in zip(reports, [6, 2]):
        r = read(path)
        assert r['status'] == 'PASS' and r['failures'] == r['skips'] == r['changedInputs'] == []
        assert len(r['cases']) == count and all(c['status'] == 'PASS' for c in r['cases'])
        for p, h in {**r['hashes'], **r['artifactHashes']}.items():
            bind(p, h)
    window_base = ROOT / 'artifacts/engine-functional/r18-standalone-player-window/run-sbQaFH'
    preactor = read(window_base / 'preactor.json')
    windows = []
    for preset in ('3d', 'mixed', '2d'):
        captures = []
        for mode in ('ordinary', 'controlled-device-rebuild'):
            row = read(window_base / preset / mode / 'observations.json')
            assert row['status'] == 'PASS' and row['packagePreserved']
            assert row['process']['exit'] == 0 and row['process']['signal'] is None and 'error' not in row['process']
            r = row['report']
            assert r == json.loads(row['process']['stdout'])
            assert r['ok'] and r['renderer'] == 'wgpu-surface' and r['capturedGpuFrame']
            assert r['framesPresented'] == 4 and r['ticksExecuted'] == 144
            assert r['drawableCount'] == (1153 if preset == 'mixed' else 1152)
            assert r['deviceRecoveryAttempts'] == (1 if mode == 'controlled-device-rebuild' else 0)
            png = bind(row['image']['path'], row['image']['sha256'])
            data = png.read_bytes()
            assert data[:8] == b'\x89PNG\r\n\x1a\n' and int.from_bytes(data[16:20], 'big') == 1280 and int.from_bytes(data[20:24], 'big') == 720
            captures.append(data)
            ui = r['nativeUiRetirement']
            assert any(n.get('text') == 'Combined 143' for n in ui['before']['retained'])
            assert ui['before']['diagnostics'] == ui['after']['diagnostics'] == []
            assert ui['after']['closed'] and ui['after']['retained'] == []
            assert ui['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
            if preset != '2d':
                c = r['controllerWindowConstruction']
                assert c['resources']['actualMeshReads'] == 4 and c['residentOutputsAfterClose'] == 0
                assert c['passes']['mainSubmissions'] > 0 and c['passes']['shadowSubmissions'] > 0
            package = next(j for j in preactor['jobs'] if j['preset'] == preset and j['mode'] == mode)
            for p, h in package['packageFiles'].items():
                bind(Path(package['root']) / p, h)
            windows.append({'preset': preset, 'mode': mode, 'raw': ref(window_base / preset / mode / 'observations.json'), 'capture': ref(png), 'normalExit': True, 'uiRetired': True})
        assert captures[0] == captures[1]
    resource_base = ROOT / 'artifacts/engine-functional/r18-resource-worker-interruption/run-909fAS'
    workers = []
    for preset in ('3d', 'mixed'):
        row = read(resource_base / (preset + '-observations.json'))
        assert row['status'] == 'PASS' and row['sourcePreserved'] and row['busyRejected']
        assert len(row['boundaryWitnesses']) == len(row['cancellations']) == len(row['recoveries']) == 2
        assert len({w['pid'] for w in row['boundaryWitnesses']}) == 2
        for w in row['boundaryWitnesses']:
            assert read(resource_base / (w['requestId'] + '.json')) == w
            data = bind(w['path'], w['sha256']).read_bytes()
            assert len(data) == w['bytes'] > 0 and Path(w['path']).name == 'runtime.json'
        assert all(c['status'] == 'rejected' and c['code'] == 'MODEL_IMPORT_PREVIEW_CANCELLED' and c['closedConfirmed'] for c in row['cancellations'])
        assert all(r['actorCount'] == 32 and r['vertexCount'] == 384 and r['defaultWorker'] and r['closedConfirmed'] for r in row['recoveries'])
        workers.append({'preset': preset, 'raw': ref(resource_base / (preset + '-observations.json')), 'actualReadBoundaryCancels': 2, 'defaultWorkerRecoveries': 2})
    bind(__file__)
    result = {'identity': 'r18-window-resource-lifecycle-verification/1', 'status': 'SIX_REAL_PLAYER_WINDOWS_AND_FOUR_RESOURCE_READ_BOUNDARY_CANCELLATIONS_VERIFIED',
              'reports': [ref(p) for p in reports], 'windows': windows, 'workers': workers,
              'visualReview': 'All three ordinary PNGs inspected: populated3D/mixed grid and actors, colored2D sprites, readable Combined143 label. Each corresponding rebuilt-device PNG is byte-identical.',
              'limits': ['Bounded no-input smoke freezes Tick144; not a normal long-running/input-latency or numerical qualification.',
                         'Device loss is controlled destruction/recreation; physical GPU removal, admin history and second audio device are not claimed.',
                         'Worker witness adds only a real-read progress event to a private source-derived entry; default-worker recovery is unmodified. Does not cover interruption at every nested native I/O phase.',
                         'Source directories were not renamed for these new windows; earlier portable source-unavailable evidence remains separately bound.'],
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=ROOT / 'artifacts/engine-functional/r18-standalone-player-window'))
    path = out / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'bindings': len(bindings), 'windows': 6, 'cancelledWorkers': 4}))


if __name__ == '__main__':
    main()
