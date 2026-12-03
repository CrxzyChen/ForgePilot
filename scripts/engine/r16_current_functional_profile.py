"""Admit the current functional receipts without promoting performance or rounds."""
import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-CURRENT-FUNCTIONAL-PROFILE-v1.json'


def require(value, message):
    if not value:
        raise ValueError(message)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def at(value, pointer):
    for key in pointer.split('/')[1:]:
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def validate_receipt(key, selected, receipt):
    require(receipt['identity'] == selected['identity'], key + ': identity')
    require(receipt['status'] == selected['status'], key + ': status')
    require(receipt.get('qualification') == 'NOT_RUN' and receipt.get('formalAdmission') is False,
            key + ': unexpected qualification')
    require(not receipt.get('changedInputs') and not receipt.get('skips') and not receipt.get('failures'),
            key + ': changed input, failure or skip')
    vector = [dict(id=c['id'], status=c['status']) for c in receipt.get('cases', [])]
    require(vector == selected['caseVector'], key + ': original cases changed')
    for pointer, expected in selected.get('observations', {}).items():
        actual = at(receipt, pointer)
        require(type(actual) is type(expected) and actual == expected,
                key + ': changed observation ' + pointer)
    require(bool(receipt.get('hashes')), key + ': missing source closure')


def binding_disposition(path, expected, actual, projection, allowed):
    if actual == expected:
        return 'EXACT'
    if (allowed and path == Path(projection['source']).resolve()
            and expected == projection['historicalSha256']
            and actual == projection['currentSha256']):
        return 'EXISTING_FUNCTIONAL_REPAIR_MAPPING'
    raise ValueError('Unadmitted source/artifact binding: ' + str(path))


def validate_projection(repair, bindings):
    projection = repair['sourceProjection']
    current = Path(projection['source']).resolve()
    snapshot = Path(projection['snapshot']).resolve()
    require(current == (ROOT / 'studio/electron/renderer/Workbench.tsx').resolve(),
            'unexpected projected source')
    require(bindings.actual(current) == projection['currentSha256'], 'current repair changed')
    require(bindings.actual(snapshot) == projection['historicalSha256'], 'repair snapshot changed')
    transformed = snapshot.read_text(encoding='utf-8')
    for patch in repair['patches']:
        require(transformed.count(patch['before']) == 1, 'repair patch is not unique')
        transformed = transformed.replace(patch['before'], patch['after'])
    require(transformed == current.read_text(encoding='utf-8'), 'additional repair source edit')
    return projection


def build_profile(bindings):
    policy = read(CONTRACT)
    require(policy['status'] == 'FROZEN_BEFORE_ADAPTER_IMPLEMENTATION', 'profile not frozen')
    require(policy['qualification'] == 'NOT_RUN' and policy['formalAdmission'] is False,
            'profile cannot qualify rounds')
    for ref in [policy['baseline'], policy['originalAdapter'], *policy['sources'].values()]:
        require(bindings.actual(ROOT / ref['path']) == ref['sha256'], 'selected receipt changed: ' + ref['path'])
    baseline = read(ROOT / policy['baseline']['path'])
    require(baseline['status'] == 'INCOMPLETE' and not baseline['changedInputs'], 'invalid wiring baseline')
    require([r['task'] for r in baseline['tasks']] == ['P86-01'], 'unexpected baseline task')
    require(all(not r['profileRefs'] and 'currentFunctionalEvidence' not in r
                for r in baseline['tasks'][0]['policyCases']), 'baseline already has current evidence')
    records = {key: read(ROOT / row['path']) for key, row in policy['sources'].items()}
    for key, receipt in records.items():
        validate_receipt(key, policy['sources'][key], receipt)
    repair = records['restoration']
    projection = validate_projection(repair, bindings)
    for field, key in [('audioCases', 'audio'), ('inputProfiles', 'input'), ('authoringTemplate', 'authoring')]:
        require((ROOT / repair['unchangedFunctionalEvidence'][field]).resolve()
                == (ROOT / policy['sources'][key]['path']).resolve(), 'repair evidence scope changed')
    require((ROOT / records['input']['audio']['path']).resolve()
            == (ROOT / policy['sources']['crossAudio']['path']).resolve(), 'cross-host audio not included in input scope')
    projected, inspected = [], 0
    for key, receipt in records.items():
        for field in ('hashes', 'artifactHashes'):
            for name, expected in receipt.get(field, {}).items():
                path = (ROOT / name).resolve()
                require(isinstance(expected, str) and len(expected) == 64, 'invalid digest')
                disposition = binding_disposition(path, expected, bindings.actual(path), projection,
                    field == 'hashes' and key in policy['projection']['eligibleRecords'])
                inspected += 1
                if disposition != 'EXACT':
                    projected.append(dict(receipt=key, path=str(path), historicalSha256=expected,
                                          currentSha256=projection['currentSha256']))
    plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    originals = {t['id']: t for r in plan['rounds'] for t in r['tasks']}
    tasks = copy.deepcopy(policy['cases'])
    for task, cases in tasks.items():
        require([c['id'] for c in cases] == [c['id'] for c in originals[task]['cases']], 'original case identity mismatch')
        for case, original in zip(cases, originals[task]['cases']):
            case.update(scenario=original['scenario'], expected=original['expected'],
                        qualification='NOT_RUN', formalAdmission=False,
                        support=[dict(key=key, path=policy['sources'][key]['path'],
                                      sha256=policy['sources'][key]['sha256']) for key in case['support']])
    require(tasks['P85-02'][2]['functionalStatus'] == 'INCOMPLETE'
            and tasks['P86-01'][0]['functionalStatus'] == tasks['P86-01'][2]['functionalStatus'] == 'INCOMPLETE',
            'missing physical scopes cannot pass')
    return dict(identity='r16-current-functional-profiles/1', status='CURRENT_SCOPED_FUNCTIONAL_PROFILES',
                contract=dict(path=CONTRACT.relative_to(ROOT).as_posix(), sha256=bindings.actual(CONTRACT)),
                sources=policy['sources'], tasks=tasks, inspectedBindings=inspected,
                sourceProjection=dict(**projection, occurrences=projected, scope=policy['projection']['scope']),
                qualification='NOT_RUN', formalAdmission=False,
                fullMeasurementNeutrality='INCOMPLETE',
                remaining=['SECOND_PHYSICAL_OUTPUT_DEFERRED_NOT_RUN', 'NATIVE_192_DPI_NOT_RUN',
                           'BOUNDED_MEMORY_TREND_INCOMPLETE', 'COMPLETE_GPU_FRAME_ASSOCIATION_INCOMPLETE',
                           'FULL_PERFORMANCE_QUALIFICATION_NOT_RUN'],
                limits=['Functional receipt closure only; original binary epochs remain explicit.',
                        'No performance projection, fresh device run, ignored-test admission or whole-case promotion.'])


def attach_profile(result, reference, profile):
    require(profile['identity'] == 'r16-current-functional-profiles/1'
            and profile['status'] == 'CURRENT_SCOPED_FUNCTIONAL_PROFILES', 'unsupported functional profile')
    require(profile['qualification'] == 'NOT_RUN' and profile['formalAdmission'] is False,
            'functional profile cannot grant qualification')
    # The old layer and original failures remain visible and unmodified.
    if result['task'] in profile['tasks']:
        selected = profile['tasks'][result['task']]
        require([c['id'] for c in selected] == [c['id'] for c in result['policyCases']], 'wrong functional case targets')
        for case, current in zip(result['policyCases'], selected):
            require('currentFunctionalEvidence' not in case, 'duplicate functional attachment')
            case['currentFunctionalEvidence'] = dict(profile=reference, **copy.deepcopy(current))
    else:
        require(result['task'] == 'P86-02', 'unsupported functional profile task')
        result['supportingFunctionalProfile'] = reference
    result['currentFunctionalProfileStatus'] = 'SCOPED_FUNCTIONAL_EVIDENCE_QUALIFICATION_INCOMPLETE'
