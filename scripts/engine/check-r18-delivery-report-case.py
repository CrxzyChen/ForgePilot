"""Close P91-02-C4's delivery/evidence dimensions without granting performance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
LAYERS = {'internal', 'compiler', 'guest', 'Studio', 'Player'}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def validate_matrix(matrix, contract):
    assert matrix['identity'] == 'r18-current-delivery-matrix/1'
    assert matrix['status'] == 'CURRENT_EXECUTED_SCOPE_MATRIX_INCOMPLETE_QUALIFICATION'
    assert matrix['qualification'] == matrix['numericQualification']['status'] == 'NOT_RUN', 'UNSUPPORTED_PERFORMANCE_CLAIM'
    assert matrix['formalAdmission'] is False and matrix['formalTasksPromoted'] == 0
    assert matrix['budgets'] == contract['budgets'], 'BUDGET_CHANGED'
    assert matrix['numericQualification']['sampling'] == contract['sampling'], 'SAMPLING_CHANGED'
    declared = {feature['id']: feature for feature in contract['features']}
    actual = matrix['features']
    assert len(actual) == len(declared) and {feature['id'] for feature in actual} == set(declared), 'INCOMPLETE_FEATURES'
    for feature in actual:
        assert feature['declaredScope'] == declared[feature['id']]['scope']
        assert set(feature['owners']) == LAYERS, 'INCOMPLETE_LAYERS'
        assert feature['qualification'] == 'NOT_RUN' and feature['formalAdmission'] is False, 'UNSUPPORTED_FEATURE_CLAIM'
        assert feature['componentPresenceIsFeatureAcceptance'] is False and feature['limitation']
        assert feature['guest']['sdk'] == contract['selectedSdk'], 'SDK_CONTRACT_CHANGED'
        for layer in LAYERS:
            value = feature[layer]
            assert value['scope']
            refs = [value['evidence']] if layer in {'internal', 'compiler', 'guest'} else (
                [value['parity'], value['duration']] if layer == 'Studio' else [value['semantics']])
            assert all(isinstance(ref, dict) and ref.get('path') and ref.get('sha256') for ref in refs), 'MISSING_LAYER_EVIDENCE'


def main():
    # Explicit immutable matrix assembly, rather than a mutable status PASS label.
    assembly_path = Path(sys.argv[1]).resolve()
    status = read(ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json')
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

    bind(__file__)
    assembly = read(bind(assembly_path))
    assert assembly['identity'] == 'r18-current-delivery-matrix-assembly/1'
    assert assembly['status'] == 'CURRENT_EXECUTED_SCOPE_MATRIX_INCOMPLETE_QUALIFICATION'
    assert assembly['failures'] == assembly['skips'] == []
    matrix = reference(assembly['matrix'])
    contract = reference(matrix['contract'])
    policy_ref = next(ref for ref in contract['authorities'] if ref['path'].endswith('ENGINE-ACCEPTANCE-POLICY-v2.json'))
    policy = reference(policy_ref)
    mapping = next(case for case in policy['caseMapping'] if case['id'] == 'P91-02-C4')
    original = next(case for case in contract['originalCases'] if case['id'] == mapping['id'])
    assert mapping['dimensions'] == ['delivery', 'evidence'] and mapping['originalExpected'] == original['expected']
    validate_matrix(matrix, contract)
    # The matrix assembler already normalizes reviewed source changes. Require
    # every underlying binding to remain current before using those reviews.
    for path, digest in assembly['bindings'].items():
        bind(path, digest)
    journeys_ref = status['currentThreeJourneys']
    templates_ref = status['currentTemplateLifecycleCase']
    assert bindings.get(str(Path(journeys_ref['path']).resolve())) == journeys_ref['sha256']
    assert bindings.get(str(Path(templates_ref['path']).resolve())) == templates_ref['sha256']
    journeys, templates = reference(journeys_ref), reference(templates_ref)
    assert journeys['status'] == 'THREE_JOURNEYS_PER_PRESET_WITH_IDENTICAL_SOURCE_AND_REPRODUCIBLE_CORE_VERIFIED'
    assert templates['status'] == 'PASS_SELECTED_FUNCTIONAL_CASE'
    assert {row['preset'] for row in templates['installed']} == {'2d', '3d', 'mixed'}
    assert templates['actualWorkbenchReopens'] == 3 and set(templates['localRulesPreservedPresets']) == {'2d', '3d', 'mixed'}
    assert sum(row['knowledgeFiles'] for row in templates['installed']) == 97
    assert sum(row['checkedLinks'] for row in templates['installed']) == 93
    cells = journeys['cells']
    assert len(cells) == 9 and {(row['preset'], row['repetition']) for row in cells} == {
        (preset, repetition) for preset in ['2d', '3d', 'mixed'] for repetition in [1, 2, 3]}
    for row in cells:
        assert row['approvedChanges'] == 8 and row['nativeAndPortableTicks'] == 144
        assert row['sourceReopened'] and row['sourceUnavailablePortable'] and row['normalWorkbenchAndPlayerExit']
    assert journeys['coverage']['approvedChanges'] == 72
    assert journeys['coverage']['normalJourneyWorkbenchExits'] == journeys['coverage']['normalPortableExits'] == 9
    bind(contract['installedSdk']['path'], contract['installedSdk']['sha256'])
    assert contract['selectedSdk']['version'] == 'game-sdk/2' and contract['selectedSdk']['backend'] == 'game-runtime'
    assert len(contract['sdkOperations']) == 46 and all(contract[key] for key in ['sdkLimits', 'sdkLifetime', 'failuresAndRecovery'])
    guide = {
        'identity': 'r18-developer-delivery-guide/1', 'selectedSdk': contract['selectedSdk'],
        'installedSdk': contract['installedSdk'], 'authorities': contract['authorities'],
        'operationContracts': {'document': matrix['contract'], 'jsonPointer': '/sdkOperations', 'operations': 46},
        'runtimeLimits': {'document': matrix['contract'], 'jsonPointer': '/sdkLimits'},
        'lifetimeAndFailureRules': contract['sdkLifetime'],
        'recoveryContracts': {'document': matrix['contract'], 'jsonPointer': '/failuresAndRecovery'},
        'authoringRules': [
            'Game IR source is authoritative; runtime, renderer, physics and editor state are derived.',
            'Use the selected Game SDK and installed manifest contract; historical SDKs/backends require migration.',
            'Use stable semantic IDs; public protocols must not expose renderer, ECS, solver or array-index handles.',
            'Source writes follow preview, validation, approval, audit and owned-source rollback. Preserve local project rules.',
            'Respect each operation cost, visibility, permission and return-value lifetime; unsupported capabilities remain unavailable.',
            'Keep 2D sprite-clock and 3D controller/skin subsets explicit. Component rollback does not establish solver or external-I/O rollback.',
            'Treat budgets as targets or limits according to their frozen category. Only verified profiles may support performance claims.',
        ],
        'templateInstallation': {'evidence': templates_ref, 'presets': templates['installed'], 'preservedLocalRules': templates['localRulesPreservedPresets']},
        'authoringJourneys': {'evidence': journeys_ref, 'coverage': journeys['coverage'],
            'cells': [{key: row[key] for key in ['preset', 'repetition', 'approvedChanges', 'nativeAndPortableTicks',
                                                'sourceReopened', 'sourceUnavailablePortable', 'normalWorkbenchAndPlayerExit']} for row in cells]},
        'capabilityMatrix': assembly['matrix'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
        'limits': ['Journey timings and functional duration evidence are not numeric qualification.',
                   'The layer matrix describes executed fixture scope and explicit limitations, not universal feature acceptance.',
                   'Physical-device deferrals and R16/R17 formal dependencies remain. No installation or publication is authorized.'],
    }
    base = ROOT / 'artifacts/engine-functional/r18-delivery-report-case'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    guide_path = out / 'developer-guide.json'
    content = json.dumps(guide, ensure_ascii=False, indent=2) + '\n'
    guide_path.write_text(content, encoding='utf8')
    bind(guide_path)
    result = dict(identity='r18-delivery-report-case/1', status='PASS_DELIVERY_EVIDENCE_SCOPE',
                  case={'id': original['id'], 'scenario': original['scenario'], 'expected': original['expected'],
                        'dimensions': {'delivery': 'PASS', 'evidence': 'PASS'}},
                  acceptancePolicy={'identity': policy['identity'], 'sha256': policy_ref['sha256']},
                  matrixAssembly={'path': str(assembly_path), 'sha256': bindings[str(assembly_path)]},
                  developerGuide={'path': str(guide_path), 'sha256': bindings[str(guide_path)]},
                  journeys=journeys_ref, installedTemplates=templates_ref, bindings=bindings,
                  failures=[], skips=[], qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0,
                  scope='Only original P91-02-C4 delivery/evidence dimensions. No numeric/performance/capacity or whole-task acceptance.')
    record = out / 'record.json'
    record.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    (ROOT / 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json').write_text(content, encoding='utf8')
    print(json.dumps({'path': str(record), 'sha256': sha(record), 'status': result['status'], 'bindings': len(bindings)}))


if __name__ == '__main__':
    main()
