"""Verify completed full-size host parity without rerunning product workloads."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    h = digest(p)
    assert expected is None or h == expected, str(p)
    bindings[str(p)] = h
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def ref(path):
    p = bind(path)
    return {'path': str(p), 'sha256': bindings[str(p)]}


def main():
    old_path = 'artifacts/engine-functional/R18/P92-01-host-parity/run-m5LnCg/result.json'
    current_path = 'artifacts/engine-functional/R18/P92-01-host-parity/run-H4AvyZ/result.json'
    studio_path = 'artifacts/engine-functional/R18/P92-01-studio-host-parity/run-MkxUnd/result.json'
    old, current, studio = [read(p) for p in (old_path, current_path, studio_path)]
    assert [c['status'] for c in old['cases']] == ['FAIL', 'FAIL', 'PASS']
    assert len(old['failures']) == 2
    snapshot = ROOT / 'artifacts/engine-functional/R18/P92-01-host-parity/run-m5LnCg/actor-before.mjs'
    old_actor = digest(snapshot)
    bind(snapshot)
    reviewed_drift = []
    for report in (old, current, studio):
        assert report['skips'] == [] and report['changedInputs'] == []
        if report is not old:
            assert report['status'] == 'PASS' and report['failures'] == []
        for path, h in report['hashes'].items():
            p = (ROOT / path).resolve()
            if report is old and p == ROOT / 'scripts/engine/check-r18-host-parity.mjs':
                assert h == old_actor
                reviewed_drift.append({'path': str(p), 'before': h, 'current': digest(p)})
                bind(p)
            else:
                bind(p, h)
        for path, h in report['artifactHashes'].items():
            bind(path, h)
    assert len(reviewed_drift) == 2  # relative and absolute aliases of one actor
    profile = read('docs/testing/R18-HOST-PARITY-STUDIO-v1.json')
    ui_rows = read('artifacts/engine-functional/r18-host-parity-studio/run-ATwlit/observations.json')
    assert {r['id'] for r in ui_rows} == {'2d', '3d', 'mixed'} and len(ui_rows) == 3
    cells = []
    for reference in profile['references']:
        bind(reference['path'], reference['sha256'])
        row = read(reference['path'])
        ui = next(r for r in ui_rows if r['id'] == row['preset'])
        assert row['status'] == ui['status'] == 'PASS'
        assert row['nativeClosed'] and row['mcpClosed'] and row['sourcePreserved'] and ui['sourcePreserved']
        assert row['playerProcess']['exit'] == 0 and row['playerProcess']['signal'] is None
        assert ui['applicationExit'] == {'code': 0, 'signal': None}
        assert row['native'] == row['mcp'] == row['player'] == ui['components']
        count = {'2d': 2378, '3d': 3926, 'mixed': 3930}[row['preset']]
        assert len(row['native']) == len(row['keys']) == count
        assert len({k for k, _ in row['native']}) == count
        frames = [[]] + [[{'action': 'input:neutral', 'phase': 'value', 'value': t % 5}] for t in range(1, 144)]
        assert row['frames'] == frames
        assert row['receipts'][-1]['next_tick'] == ui['final']['tick'] == ui['frame']['tick'] == 144
        assert ui['stopped']['status'] == 'stopped'
        for receipts in (row['inputReceipts'], ui['inputReceipts']):
            assert [r['tick'] for r in receipts] == list(range(1, 144))
        for audit in (row.get('mcpInputAudit', row['mcpFinal'].get('nativeInput')), ui['final']['nativeInput']):
            assert audit['applied'] == 143 and audit['queued'] == audit['inFlight'] == 0
        assert ui['final']['nativeInput']['id'] == ui['initial']['nativeInput']['id']
        assert ui['frame']['width'] > 0 and ui['frame']['height'] > 0
        screenshot = ref(f"artifacts/engine-functional/r18-host-parity-studio/run-ATwlit/{row['preset']}/fixed-tick-game-frame.png")
        for root in row['roots'].values():
            for path, h in row['sourceHashes'].items():
                bind(Path(root) / path, h)
        cells.append({'preset': row['preset'], 'paths': 4, 'ticksPerPath': 144,
                      'inputsPerPath': 143, 'components': count, 'screenshot': screenshot,
                      'visibleFrameReview': 'Game tab, paused Tick144, populated scene and Combined143 UI; no loading/error overlay.'})
    result = {
        'identity': 'r18-host-parity-verification/1',
        'status': 'FOUR_PATH_FULL_COMPONENT_PARITY_AND_STUDIO_VISIBLE_FRAME_VERIFIED',
        'reports': [ref(p) for p in (old_path, current_path, studio_path)],
        'cells': cells, 'logicalPathTicks': 1728, 'requiredSkips': 0,
        'reviewedActorDrift': reviewed_drift,
        'reuseReview': 'Only the test actor changed: select failed presets, reuse exact complete native references, and read the same input-audit counters on normal stop after summary responses. Current product sources and binaries match all reports. Old2d passed its full audit before stop and full component comparison; no recollection needed. The two original3d/mixed failures remain failures.',
        'limits': ['Components only; no cross-host private solver/guest state or pixel equality claim.',
                   'Studio uses public automated input, not physical input latency. Player execution is headless.',
                   'Not three complete authoring journeys, 60-minute lifecycle coverage, or numerical/device qualification.',
                   'No original case or formal task promoted; R18 formal dependency unchanged.'],
        'qualification': 'NOT_RUN', 'formalAdmission': False,
        'bindings': bindings,
    }
    bind(Path(__file__))
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=ROOT / 'artifacts/engine-functional/r18-host-parity'))
    p = out / 'record.json'
    p.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(p), 'sha256': digest(p), 'bindings': len(bindings), 'cells': len(cells)}))


if __name__ == '__main__':
    main()
