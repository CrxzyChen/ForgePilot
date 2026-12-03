"""Revalidate the original four-host journey at its current source/binary revision."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def normalize(entries):
    return sorted([(key['object'], key['component'], value) for key, value in entries], key=lambda row: row[:2])


def observed(value):
    return normalize([(row['key'], row['component']) for row in value['components']])


def verify_row(row, count):
    assert not row.get('error')
    expected = observed(row['sdk'])
    assert len(expected) == count
    assert expected == observed(row['studio']['observation']) == observed(row['mcp']['observation']) == normalize(row['player']['components'])
    assert row['sdk']['tick'] == row['studio']['tick'] == row['mcp']['tick'] == row['player']['tick'] == 24
    assert all(not value['failed'] for value in [row['sdk'], row['studio']['observation'], row['mcp']['observation']])
    assert row['sourceChanges'] == 24 and len(row['frames']) == 24 and row['frames'][0] == []
    assert all(row['frames'][tick] == [dict(action='input:neutral', phase='value', value=tick % 5)] for tick in range(1, 24))
    assert all(row[key] is True for key in ['sdkClosed', 'mcpClosed', 'studioStaleRejected', 'mcpStaleRejected', 'sourceUnchanged', 'statusOnlyPreserved', 'projectionQuerySeparated'])
    assert row['mcpSelectionNegatives'] == 3
    assert row['studioStopped']['status'] == row['mcpStopped']['structuredContent']['status'] == 'stopped'
    assert row['playerProcess']['exitCode'] == 0 and row['playerProcess']['error'] is None
    assert row['playerProcess']['sourceUnavailable'] is True and row['player']['status'] == 'completed'
    assert row['qualification'] == 'NOT_RUN' and row['formalAdmission'] is False
    assert row['dimensions'] == dict(functional='PASS_SCOPED_COMPONENT_HOST_PARITY', workloadCapacity='NOT_RUN', performance='NOT_RUN', diagnostic='RECORDED')


def main():
    gate_path, profile_path = sys.argv[1:]
    bindings = {}

    def bind(path, expected=None):
        path = str(Path(path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        assert expected is None or bindings[path] == expected, path
        return read(path)

    profile, gate = bind(profile_path), bind(gate_path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 3
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert [(case['id'], case['status']) for case in gate['cases']] == [(f'P89-01-C1/{preset}/sdk-studio-mcp-portable', 'PASS') for preset in profile['presets']]
    # Files may be binary; hash without parsing them.
    def file_binding(path, expected):
        path = str(Path(path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        assert bindings[path] == expected, path

    for path, digest in (gate['hashes'] | gate['artifactHashes']).items():
        file_binding(path, digest)
    prepared = bind(profile['preparedDelivery'])
    for path, digest in (prepared['sources'] | prepared['copied'] | prepared['hashes']).items():
        file_binding(path, digest)
    player = bind(profile['playerBuild'])
    build = bind(player['buildReceipt'], player['buildReceiptSha256'])
    assert build['status'] == 'PASS' and build['exitCode'] == 0 and build['changedInputs'] == []
    assert {row['target'] for row in build['executables']} == {'game-runtime', 'ai-game-player'}
    assert player['sourceHashes'] == build['sourceHashes']
    for path, digest in build['sourceHashes'].items():
        file_binding(path, digest)
    for executable in build['executables']:
        file_binding(executable['path'], executable['sha256'])
        file_binding(Path(prepared['applicationRoot']) / 'bin' / Path(executable['path']).name, executable['sha256'])
    preactor = read(next(path for path in gate['artifactHashes'] if path.endswith('preactor.json')))
    assert preactor['actorsStarted'] == 0 and preactor['drift'] == []
    for path, digest in preactor['sourceRows']:
        file_binding(path, digest)
    for preset, count in zip(profile['presets'], [13, 17, 19], strict=True):
        row = read(next(path for path in gate['artifactHashes'] if path.endswith(preset + '-observations.json')))
        verify_row(row, count)
        for name, digest in row['build']['files'].items():
            file_binding(Path(row['build']['outputDirectory']) / name, digest)
            assert any(value == digest and '/' + preset + '/portable/' in path.replace('\\', '/') for path, value in gate['artifactHashes'].items())
            assert not name.lower().endswith(('.ts', '.js', '.mjs', '.cjs'))
            assert not any(token in name.lower() for token in ['node_modules', 'electron', '.aigame'])
    previous = bind(profile['previousProfile']['path'], profile['previousProfile']['sha256'])
    assert all(profile[key] == value for key, value in previous.items() if key not in ['identity', 'preparedDelivery', 'playerBuild', 'binaryApplicability'])
    snapshot = profile['originalActorSnapshot']
    file_binding(snapshot['path'], snapshot['sha256'])
    actor = Path('scripts/engine/check-r17-host-integration.ts').read_text(encoding='utf8')
    assert actor.replace("process.argv[3] ?? 'docs/testing/R17-HOST-INTEGRATION-v1.json'", "'docs/testing/R17-HOST-INTEGRATION-v1.json'") == Path(snapshot['path']).read_text(encoding='utf8')
    file_binding(__file__, sha(__file__))
    # End-of-audit currency check; no new gameplay runs or timing qualification.
    assert all(sha(path) == digest for path, digest in bindings.items())
    base = Path('artifacts/engine-functional/r17-current-host-evidence')
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=base)) / 'record.json'
    out.write_text(json.dumps(dict(identity='r17-current-host-evidence/1', status='PASS_CURRENT_FOUR_HOST_COMPONENT_PARITY', gate=gate_path, profile=profile_path, presets=3, pathsPerPreset=4, ticksPerPath=24, committedTicks=288, selectedComponents=[13, 17, 19], sourceUnavailablePortableRuns=3, normalHostClosures=9, bindings=bindings, qualification='NOT_RUN', formalAdmission=False, limitations=['Selected semantic component parity, not private script/solver equality or GPU/window/audio qualification.', 'Current ordinary debug-profile binaries; no release performance claim.', 'Original P89 task and R16 dependency remain unaccepted.']), ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(path=str(out), sha256=sha(out), bindings=len(bindings), committedTicks=288)))


if __name__ == '__main__':
    main()
