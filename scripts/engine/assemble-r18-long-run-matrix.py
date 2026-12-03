"""Combine six verified functional durations; never grant numeric qualification."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PRESETS = {'2d', '3d', 'mixed'}
EVENTS = {
    'Studio': {'project-reopen': 600, 'resource-revision': 1200,
               'source-revision': 1800, 'webgl-context-rebuild': 2400, 'seed-and-replay': 3000},
    'Player': {'default-audio-recover': 1200, 'surface-target-rebuild': 2400},
}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def validate_cell(cell):
    assert cell['host'] in EVENTS and cell['preset'] in PRESETS, 'UNKNOWN_CELL'
    assert cell['elapsedMs'] >= 3600000, 'INCOMPLETE_DURATION'
    assert cell['scheduledIntervals'] == 119, 'INCOMPLETE_INTERVALS'
    assert cell['samples'] == (131 if cell['host'] == 'Studio' else 124), 'INCOMPLETE_SAMPLES'
    events = cell['events']
    assert len(events) == len(EVENTS[cell['host']]), 'INCOMPLETE_EVENTS'
    assert {e['kind'] for e in events} == set(EVENTS[cell['host']]), 'EVENT_IDENTITIES'
    for event in events:
        assert event['status'] == 'PASS', 'EVENT_FAILED'
        assert EVENTS[cell['host']][event['kind']] * 1000 <= event['completedMs'] <= cell['elapsedMs'], 'EVENT_TIME'
    owners = [(owner['pid'], owner['birth']) for owner in cell['observedOwners']]
    assert owners and len(owners) == len(set(owners)), 'OWNER_IDENTITIES'
    assert cell['normalExit'] and cell['retirementComplete'], 'RETIREMENT_INCOMPLETE'


def validate_player_builds(cells):
    players = [cell for cell in cells if cell['host'] == 'Player']
    assert players, 'MISSING_PLAYER'
    assert players[0]['releaseBuild'] and players[0]['releaseSemanticAdmission'], 'MISSING_RELEASE_BINDING'
    for player in players:
        assert player['releaseBuild'] == players[0]['releaseBuild'], 'MIXED_PLAYER_BUILDS'
        assert player['releaseSemanticAdmission'] == players[0]['releaseSemanticAdmission'], 'MIXED_PLAYER_ADMISSION'


def validate_coverage(cells):
    identities = [(cell['host'], cell['preset']) for cell in cells]
    assert len(identities) == len(set(identities)), 'DUPLICATE_CELL'
    assert set(identities) == {(host, preset) for host in EVENTS for preset in PRESETS}, 'INCOMPLETE_MATRIX'
    for cell in cells:
        validate_cell(cell)
    validate_player_builds(cells)
    owners = [(owner['pid'], owner['birth']) for cell in cells for owner in cell['observedOwners']]
    assert len(owners) == len(set(owners)), 'SHARED_PROCESS_OWNER'
    ordered = sorted(cells, key=lambda cell: cell['startedEpochSeconds'])
    for previous, following in zip(ordered, ordered[1:]):
        assert previous['startedEpochSeconds'] + previous['elapsedMs'] / 1000 <= following['startedEpochSeconds'], 'OVERLAPPING_RECORDED_RUN_INTERVALS'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--studio', required=True, help='Verified three-preset Studio matrix')
    parser.add_argument('--player', required=True, nargs=3, help='Three terminal Player verification records')
    args = parser.parse_args()
    bindings = {}

    def bind(path, expected=None):
        path = str((ROOT / path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        if expected is not None:
            assert bindings[path] == expected, path
        return Path(path)

    def reference(ref):
        return read(bind(ref['path'], ref['sha256']))

    def require_scope(record):
        assert record['qualification'] == 'NOT_RUN' and record['formalAdmission'] is False
        assert record['formalTasksPromoted'] == 0 and record['originalCaseComplete'] is False
        assert record['failures'] == record['skips'] == []

    studio_path = Path(args.studio).resolve()
    studio = read(bind(studio_path))
    assert studio['identity'] == 'r18-workbench-full-duration-matrix/1'
    assert studio['status'] == 'PASS_THREE_STUDIO_FUNCTIONAL_DURATIONS_ONLY'
    require_scope(studio)
    assert set(studio['completedStudioPresets']) == PRESETS and len(studio['records']) == 3
    records = [('Studio', ref, reference(ref)) for ref in studio['records']]
    for path in args.player:
        path = bind(path)
        records.append(('Player', {'path': str(path), 'sha256': bindings[str(path)]}, read(path)))
    cells = []
    for host, record_ref, record in records:
        expected_identity = 'r18-workbench-long-run-verification/1' if host == 'Studio' else 'r18-player-long-run-verification/1'
        assert record['identity'] == expected_identity and record['status'] == 'PASS_EXECUTED_FUNCTIONAL_DURATION_SCOPE'
        require_scope(record)
        rows = record['rows'] if host == 'Studio' else [record['row']]
        assert len(rows) == 1
        row = rows[0]
        gate = reference(record['gate'])
        assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
        assert gate['task'] == ('P91-01-workbench-long-run' if host == 'Studio' else 'P91-01-player-long-run')
        raw_paths = [path for path in gate['artifactHashes'] if Path(path).name == 'observations.json']
        assert len(raw_paths) == 1
        raw_path = raw_paths[0]
        raw = read(bind(raw_path, gate['artifactHashes'][raw_path]))
        if host == 'Studio':
            assert raw['mode'] == 'FULL_DURATION_FUNCTIONAL_RUN' and len(raw['rows']) == 1
            raw = raw['rows'][0]
        else:
            assert raw['mode'] == 'FULL_DURATION_FUNCTIONAL_RUN' and raw['packagePreserved']
            assert row['fullTeardownWitness']
            for field in ['teardownComplete', 'workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']:
                assert raw['close']['data'][field] is True
        assert raw['status'] == 'PASS' and raw['preset'] == row['preset']
        assert raw['elapsedMs'] == row['elapsedMs'] and raw['samples'] == row['samples']
        assert raw['applicationExit'] == {'code': 0, 'signal': None}
        for original, summary in zip(raw['events'], row['events']):
            assert all(original[key] == summary[key] for key in ['kind', 'status', 'completedMs'])
        assert len(raw['events']) == len(row['events'])
        retirement = raw['allObservedRetirement'] if host == 'Studio' else raw['retirement']
        assert retirement['alive'] == [] and retirement['checked'] == len(row['observedOwners'])
        cell = dict(row, host=host, verification=record_ref, raw={'path': raw_path, 'sha256': gate['artifactHashes'][raw_path]},
                    normalExit=True, retirementComplete=True,
                    startedEpochSeconds=datetime.datetime.fromisoformat(raw['startedAt'].replace('Z', '+00:00')).timestamp())
        if host == 'Player':
            cell.update(releaseBuild=record['releaseBuild'], releaseSemanticAdmission=record['releaseSemanticAdmission'])
        validate_cell(cell)
        cells.append(cell)
    # Coverage errors fail before hashing the larger provenance collections.
    validate_coverage(cells)
    assert studio['rows'] == [record['rows'][0] for host, _, record in records if host == 'Studio']
    for record in [studio, *[record for _, _, record in records]]:
        for path, digest in record['bindings'].items():
            bind(path, digest)
    import psutil
    for cell in cells:
        for owner in cell['observedOwners']:
            try:
                process = psutil.Process(owner['pid'])
                assert process.create_time() != owner['birth'] or not process.is_running(), owner
            except psutil.NoSuchProcess:
                pass
    bind(__file__)
    base = ROOT / 'artifacts/engine-functional/r18-long-run-matrix'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'record.json'
    report = dict(identity='r18-six-host-preset-functional-durations/1',
                  status='PASS_SIX_EXECUTED_FUNCTIONAL_DURATIONS_ONLY', cells=cells, bindings=bindings,
                  totalSamples=sum(cell['samples'] for cell in cells),
                  totalScheduledIntervals=sum(cell['scheduledIntervals'] for cell in cells),
                  events=sum(len(cell['events']) for cell in cells), failures=[], skips=[],
                  qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0, originalCaseComplete=False,
                  limits=['Studio and current Release Player remain separately bound build scopes.',
                          'Recorded duration intervals do not overlap; this is not independent timestamping of every process lifetime.',
                          'Sampled resource records and observed-owner retirement do not establish complete transient peaks or bounded memory trends.',
                          'Same-endpoint audio recovery and surface resize do not cover a second physical output or physical GPU loss.',
                          'Complete CPU/GPU/input and original-case residency/queue/performance qualification remain required.'])
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'path': str(out), 'sha256': sha(out), 'status': report['status'], 'cells': len(cells), 'bindings': len(bindings)}))


if __name__ == '__main__':
    main()
