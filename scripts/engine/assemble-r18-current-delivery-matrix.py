"""Assemble current delivery evidence without promoting performance or formal cases.

This is a report generator, not a new acceptance gate. Existing assertion records
remain authoritative; component presence is explicitly not feature qualification.
"""
import collections
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
STATUS = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
CONTRACT = ROOT / 'docs/design/R18-COMBINED-CONTRACT-v1.json'
DESTINATION = ROOT / 'docs/testing/R18-CURRENT-DELIVERY-MATRIX.json'
PROOFS = {
    'currentTemplateLifecycleCase': 'PASS_SELECTED_FUNCTIONAL_CASE',
    'currentIntegrationCaseClosure': 'PASS_SELECTED_FUNCTIONAL_CASES',
    'currentReleaseRuntimeAdmission': 'PASS_CURRENT_RELEASE_SEMANTIC_RUNTIME_SCOPE',
    'currentStudioLongRunMatrix': 'PASS_THREE_STUDIO_FUNCTIONAL_DURATIONS_ONLY',
}
PREFIXES = {
    'world-and-ordered-ticks': ('core:',),
    'guest-isolation': (),
    'spatial-and-motion': ('core:transform',),
    'physics': ('physics:',),
    'navigation': (),
    'animation': ('animation:', 'render:animation'),
    'rendering': ('render:',),
    'ui': ('ui:',),
    'audio': ('audio:',),
    'source-authoring-and-delivery': (),
}
LIMITS = {
    'world-and-ordered-ticks': 'Fixed seeded component/input parity and long-run Tick progress do not prove performance.',
    'guest-isolation': 'Selected SDK admission and isolation declarations are not a fresh exhaustive sandbox/security execution.',
    'spatial-and-motion': 'Transform component parity does not establish all spatial-query edge cases or costs.',
    'physics': 'Component parity alone does not establish solver rollback; use the separately bound restore evidence.',
    'navigation': '3D/mixed only. No navigation component count is used as an execution witness; 2D navigation remains unavailable.',
    'animation': '2D clocks/sprites and 3D controllers/skins are different supported subsets. Complete upload attribution remains incomplete.',
    'rendering': 'Actual windows/images and logical renderer records do not prove complete GPU timing or physical VRAM.',
    'ui': 'Committed text and visible game UI do not prove physical-input latency, all pixel/layout cases or native 192 DPI.',
    'audio': 'Committed voice state and same-endpoint recovery do not prove audible correctness or a second physical output.',
    'source-authoring-and-delivery': 'Approved source edits/undo and source-unavailable portable execution do not authorize installation or publication.',
}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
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

    def checked_proof(ref, status):
        proof = reference(ref)
        assert proof['status'] == status, proof['status']
        assert proof['formalAdmission'] is False and proof['qualification'] == 'NOT_RUN'
        assert not proof.get('failures') and not proof.get('skips')
        for path, digest in proof['bindings'].items():
            bind(path, digest)
        return proof

    source_status = read(STATUS)
    contract = read(bind(CONTRACT))
    bind(__file__)
    assert contract['identity'] == 'r18-combined-contract/1'
    for ref in contract['authorities']:
        bind(ref['path'], ref['sha256'])
    assert set(PREFIXES) == {feature['id'] for feature in contract['features']}
    assert set(LIMITS) == set(PREFIXES)
    proofs = {key: checked_proof(source_status[key], status) for key, status in PROOFS.items()}
    integration = proofs['currentIntegrationCaseClosure']
    hosts = reference(integration['references']['hosts'])
    assert hosts['status'] == 'FOUR_PATH_FULL_COMPONENT_PARITY_AND_STUDIO_VISIBLE_FRAME_VERIFIED'
    assert {cell['preset'] for cell in hosts['cells']} == {'2d', '3d', 'mixed'}
    assert all(cell['paths'] == 4 and cell['ticksPerPath'] == 144 and cell['inputsPerPath'] == 143 for cell in hosts['cells'])
    release = proofs['currentReleaseRuntimeAdmission']
    assert {row['preset'] for row in release['rows']} == {'2d', '3d', 'mixed'}
    component_counts = {}
    raw_refs = {}
    # These are the original raw sources referenced by the accepted four-path
    # record, already rebound with reviewed source changes by integration.
    for preset, folder in [('3d', 'run-TYbLeG'), ('mixed', 'run-TYbLeG'), ('2d', 'run-hGYjVL')]:
        path = ROOT / 'artifacts/engine-functional/r18-host-parity' / folder / f'{preset}-observations.json'
        assert str(path) in integration['bindings']
        raw = read(bind(path, integration['bindings'][str(path)]))
        assert raw['status'] == 'PASS' and raw['preset'] == preset
        counts = collections.Counter(value['component_type'] for _, value in raw['native'])
        host = next(row for row in hosts['cells'] if row['preset'] == preset)
        current = next(row for row in release['rows'] if row['preset'] == preset)
        assert sum(counts.values()) == host['components'] == current['componentsPerPath']
        assert current['paths'] == 2 and current['ticksPerPath'] == 144 and current['inputsPerPath'] == 143
        assert current['nativeOwnerRetired'] and current['portableExit'] == 0
        assert current['sourceUnavailablePortable'] and current['sourcePreserved']
        component_counts[preset] = counts
        raw_refs[preset] = {'path': str(path), 'sha256': bindings[str(path)]}

    player_durations = {}
    for preset, key in [('mixed', 'currentPlayerMixedVerification'), ('3d', 'currentPlayer3dVerification'), ('2d', 'currentPlayer2dVerification')]:
        if key not in source_status:
            continue
        record = checked_proof(source_status[key], 'PASS_EXECUTED_FUNCTIONAL_DURATION_SCOPE')
        row = record['row']
        assert row['preset'] == preset and row['elapsedMs'] >= 3600000
        assert row['scheduledIntervals'] == 119 and row['fullTeardownWitness']
        assert record['releaseBuild'] == release['build']
        player_durations[preset] = {'evidence': source_status[key], 'seconds': row['elapsedMs'] / 1000}

    features = []
    for feature in contract['features']:
        identity = feature['id']
        owners = {}
        for layer, value in feature['delivery'].items():
            path = bind(value['owner'])
            owners[layer] = {'path': str(path), 'sha256': bindings[str(path)], 'scope': 'SOURCE_LOCATION_ONLY_NOT_EXECUTION_PROOF'}
        presence = {preset: {name: count for name, count in counts.items() if name.startswith(PREFIXES[identity])}
                    for preset, counts in component_counts.items()}
        features.append({
            'id': identity, 'declaredScope': feature['scope'], 'owners': owners,
            'componentPresenceInExecutedFixture': presence,
            'componentPresenceIsFeatureAcceptance': False,
            'internal': {'scope': 'COMBINED_NATIVE_SEMANTIC_EXECUTION', 'evidence': source_status['currentReleaseRuntimeAdmission']},
            'compiler': {'scope': 'FULL_FIXTURE_AND_TEMPLATE_ADMISSION_WITH_23_NEGATIVE_SELECTIONS', 'evidence': source_status['currentIntegrationCaseClosure']},
            'guest': {'scope': 'SELECTED_GAME_SDK_COMBINED_SCENARIO_ONLY', 'sdk': contract['selectedSdk'], 'evidence': source_status['currentReleaseRuntimeAdmission']},
            'Studio': {'scope': 'FOUR_PATH_COMPONENT_PARITY_VISIBLE_FRAME_AND_FUNCTIONAL_DURATION', 'parity': integration['references']['hosts'], 'duration': source_status['currentStudioLongRunMatrix']},
            'Player': {'scope': ('CURRENT_RELEASE_PORTABLE_SEMANTICS_COMPLETE_FUNCTIONAL_DURATION_MATRIX'
                                if set(player_durations) == {'2d', '3d', 'mixed'}
                                else 'CURRENT_RELEASE_PORTABLE_SEMANTICS_PARTIAL_DURATION_MATRIX'),
                       'semantics': source_status['currentReleaseRuntimeAdmission'], 'durations': player_durations},
            'limitation': LIMITS[identity], 'qualification': 'NOT_RUN', 'formalAdmission': False,
        })
    matrix = {
        'identity': 'r18-current-delivery-matrix/1',
        'status': 'CURRENT_EXECUTED_SCOPE_MATRIX_INCOMPLETE_QUALIFICATION',
        'contract': {'path': str(CONTRACT), 'sha256': bindings[str(CONTRACT)]},
        'evidence': {key: source_status[key] for key in PROOFS},
        'rawComponentSources': raw_refs, 'features': features,
        'budgets': contract['budgets'],
        'numericQualification': {'status': 'NOT_RUN', 'sampling': contract['sampling'],
            'remaining': ['Independent justified memory trend/capacity method', 'Complete CPU/GPU and physical-input frame linkage and observer admission', 'Current reference-machine cold/warm/change measurements and three repetitions', 'Full residency/queue/retirement case assembly'],
            'historicalFailuresPreserved': True},
        'remainingPlayerDurationPresets': sorted({'2d', '3d', 'mixed'} - set(player_durations)),
        'originalCases': {'P91-02-C4': 'PARTIAL_MATRIX_ONLY', 'P92-02-C4': 'NOT_ACCEPTED'},
        'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalTasksPromoted': 0,
        'limits': ['No general feature PASS is inferred from component presence or owner paths.',
                   'Studio parity/long runs and Release Player are separately bound build scopes.',
                   'This report does not clear R16/R17 dependencies or deferred physical devices.'],
    }
    base = ROOT / 'artifacts/engine-functional/r18-delivery-matrix'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    snapshot = out / 'input-status.json'
    snapshot.write_text(json.dumps(source_status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    bind(snapshot)
    output = out / 'matrix.json'
    content = json.dumps(matrix, ensure_ascii=False, indent=2) + '\n'
    output.write_text(content, encoding='utf8')
    bind(output)
    receipt = {'identity': 'r18-current-delivery-matrix-assembly/1', 'status': matrix['status'],
               'matrix': {'path': str(output), 'sha256': sha(output)}, 'bindings': bindings,
               'featureCount': len(features), 'layersPerFeature': 5, 'failures': [], 'skips': [],
               'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalTasksPromoted': 0}
    record = out / 'record.json'
    record.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    DESTINATION.write_text(content, encoding='utf8')
    print(json.dumps({'record': str(record), 'sha256': sha(record), 'features': len(features),
                      'bindings': len(bindings), 'remainingPlayerDurations': matrix['remainingPlayerDurationPresets']}))


if __name__ == '__main__':
    main()
