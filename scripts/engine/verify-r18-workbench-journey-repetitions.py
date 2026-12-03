"""Assemble three required journeys while preserving first-run applicability limits."""
import hashlib
import json
from pathlib import Path
import sys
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
    assert len(sys.argv) == 3, 'Pass terminal repetition2 and repetition3 result.json paths'
    first_path = 'artifacts/engine-functional/r18-workbench-journey/verified-eaqczz7g/record.json'
    first = read(first_path)
    assert first['coverage']['journeysPerPreset'] == 1 and first['coverage']['approvedChanges'] == 24
    allowed = {
        str(ROOT / 'studio/server/engine-mcp-server.ts'): '877bf1773f0415de34ee676273299f0d3a40f512c28aae97b4af7be1a12c6279',
        str(ROOT / 'studio/workspace/runtime-report-view.ts'): '8e1a26af45b4b1ea3f596b3bcf884408975d3948c11621fce7f38dbc4f5d9e70',
        str(ROOT / 'studio/workspace/changesets/index.ts'): 'b08171f7c7bf9ed32be60eaa1b63141a9ffb8bbe4c67938c437d64af072b595a',
    }
    drift = []
    for path, h in first['checkedHashes'].items():
        p = bind(path)
        current = bindings[str(p)]
        if current != h:
            assert allowed.get(str(p)) == h, str(p)
            drift.append({'path': str(p), 'before': h, 'current': current})
    assert len(drift) == 3
    raw_paths = [ROOT / 'artifacts/engine-functional/r18-workbench-journey/run-hcrdXs/observations.json']
    raw_before = str(raw_paths[0].resolve())
    bind(raw_before, first['checkedHashes'][raw_before])
    reports = []
    for repetition, path in zip([2, 3], sys.argv[1:]):
        r = read(path)
        assert r['task'] == f'P91-01-workbench-journey-repetition-{repetition}'
        assert r['status'] == 'PASS' and len(r['cases']) == 3
        assert r['failures'] == r['skips'] == r['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in r['cases'])
        for p, h in {**r['hashes'], **r['artifactHashes']}.items():
            bind(p, h)
        raw = [p for p in r['artifactHashes'] if Path(p).name == 'observations.json']
        assert len(raw) == 1
        raw_paths.append(Path(raw[0]))
        reports.append(ref(path))
    sources = {}
    cores = {}
    cells = []
    for repetition, raw_path in enumerate(raw_paths, 1):
        rows = read(raw_path)
        assert len(rows) == 3 and {r['id'] for r in rows} == {'3d', 'mixed', '2d'}
        for row in rows:
            preset = row['id']
            assert row['status'] == 'PASS' and len(row['steps']) == 8
            assert row['applicationExit'] == {'code': 0, 'signal': None}
            assert row['reopenedSourcePreserved'] and len(row['reopenedChanges']) == 8
            assert row['portableProcess']['exit'] == 0 and row['portableProcess']['sourceUnavailable']
            assert row['player']['status'] == 'completed' and row['player']['tick'] == 144
            components = {k: c for k, c in row['nativeComponents']}
            player = {json.dumps(k, separators=(',', ':'), ensure_ascii=False): c for k, c in row['player']['components']}
            assert components == player
            assert len(components) == {'3d': 3926, 'mixed': 3930, '2d': 2378}[preset]
            prior = None
            for step in row['steps']:
                assert step['status'] == 'PASS' and step['applied']['status'] == 'applied'
                if prior is not None:
                    assert step['before'] == prior
                prior = step['after']
                p = step['proposal']
                assert p['status'] == 'awaitingApproval' and p['approval'] is None
                assert set(step['reviewedFiles']) == {f['path'] for f in step['applied']['files']}
                for f in step['applied']['files']:
                    assert f['beforeHash'] == step['before'].get(f['path'])
                    assert f['afterHash'] == step['after'].get(f['path'])
                for action in ['changeset.approve', 'changeset.apply']:
                    events = [e for e in step['events'] if e['action'] == action and e['changeId'] == p['id'] and e['status'] == 'ok']
                    assert len(events) == 1 and events[0]['approvalAuthority']['kind'] == 'human'
            assert prior == row['completedSource']
            if preset in sources:
                assert row['completedSource'] == sources[preset]
                assert row['build']['reproducibleCoreHash'] == cores[preset]
            else:
                sources[preset] = row['completedSource']
                cores[preset] = row['build']['reproducibleCoreHash']
            for p, h in row['completedSource'].items():
                bind(Path(row['root']) / p, h)
            for p, h in row['build']['files'].items():
                bind(Path(row['build']['outputDirectory']) / p, h)
            assert row['buildMs'] <= 60000
            cell = {'preset': preset, 'repetition': repetition, 'approvedChanges': 8, 'nativeAndPortableTicks': 144,
                    'sourceReopened': True, 'sourceUnavailablePortable': True, 'normalWorkbenchAndPlayerExit': True,
                    'reproducibleCoreHash': cores[preset], 'buildMs': row['buildMs']}
            if repetition > 1:
                assert row['repetition'] == repetition and row['visibleRunning']['tick'] > 0
                assert row['visiblePaused']['tick'] == row['paused']['tick']
                png = raw_path.parent / preset / 'paused-preview.png'
                cell['visiblePausedFrame'] = ref(png)
                cell['pausedTick'] = row['paused']['tick']
            cells.append(cell)
    bind(__file__)
    result = {'identity': 'r18-workbench-three-journeys-verification/1',
              'status': 'THREE_JOURNEYS_PER_PRESET_WITH_IDENTICAL_SOURCE_AND_REPRODUCIBLE_CORE_VERIFIED',
              'firstJourney': ref(first_path), 'currentRepetitionReports': reports,
              'rawRuns': [ref(p) for p in raw_paths], 'cells': cells,
              'coverage': {'journeysPerPreset': 3, 'presets': 3, 'approvedChanges': 72, 'nativeTicks': 1296,
                           'portableTicks': 1296, 'normalJourneyWorkbenchExits': 9, 'normalPortableExits': 9,
                           'sourceUnavailablePortableRuns': 9, 'currentInJourneyVisibleFrames': 6},
              'firstJourneyApplicability': {'reviewedDrift': drift,
                  'review': 'Only MCP description/selected observation projection and failed inverse-proposal audit changed after the first verified record. The first positive Workbench authoring/build/native/portable journey does not call those changed branches. First-record font propagation applicability and separate actual visible reopen remain explicit; two current repetitions now include visible Game frames within each journey. All completed source maps and reproducible package cores match across three journeys.'},
              'limits': ['First-journey visible Game evidence is its separately verified reopen supplement, not its original overview screenshot.',
                         'Three journey repetitions do not replace60-minute invalidation, numerical observer admission or physical-device qualification.',
                         'All original failures and budget alerts remain; no original case or formal task promoted by this supplemental assembly.'],
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
    out = Path(tempfile.mkdtemp(prefix='three-journeys-', dir=ROOT / 'artifacts/engine-functional/r18-workbench-journey'))
    p = out / 'record.json'
    p.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(p), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest(), 'bindings': len(bindings), 'journeys': 9, 'approvedChanges': 72}))


if __name__ == '__main__':
    main()
