"""Regression controls for functional admission; no device or qualification run."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

from r16_current_functional_profile import (
    ROOT, CONTRACT, read, validate_receipt, binding_disposition,
    validate_projection, attach_profile,
)


def main():
    policy = read(CONTRACT)
    records = {key: read(ROOT / r['path']) for key, r in policy['sources'].items()}
    cases = []

    def reject(name, operation):
        try:
            operation()
        except (ValueError, KeyError, IndexError):
            cases.append(dict(id=name, status='PASS'))
        else:
            raise AssertionError('Unexpected admission: ' + name)

    for key, receipt in records.items():
        validate_receipt(key, policy['sources'][key], receipt)
    cases.append(dict(id='actual-six-receipt-semantics', status='PASS'))
    mutations = [
        ('drop-original-audio-case', 'audio', lambda d: d['cases'].pop()),
        ('promote-deferred-output', 'audio', lambda d: d.update(secondPhysicalEndpoint='PASS')),
        ('reduce-player-lifecycle', 'audio', lambda d: d['cases'][2]['details'].update(playerCycles=29)),
        ('reduce-studio-frame-work', 'audio', lambda d: d['cases'][2]['details'].update(studioFrames=120)),
        ('admit-hot-redecode', 'audio', lambda d: d['cases'][3]['details']['native'].update(hotRepeatedDecode=1)),
        ('promote-unavailable-dpi', 'input', lambda d: d['profiles'][2].update(status='PASS')),
        ('omit-authoring-case', 'authoring', lambda d: d.update(originalAuthoringCases=4)),
        ('promote-timing-neutrality', 'entry', lambda d: d.update(fullMeasurementNeutrality='PASS')),
        ('omit-repair-regression', 'restoration', lambda d: d.update(callbackCases=7)),
        ('hide-required-skip', 'crossAudio', lambda d: d.update(skips=['required'])),
        ('allow-changing-input', 'crossAudio', lambda d: d.update(changedInputs=['source.ts'])),
        ('allow-failed-case', 'crossAudio', lambda d: d['cases'][0].update(status='FAIL')),
        ('claim-performance', 'entry', lambda d: d.update(qualification='PASS')),
        ('claim-formal-admission', 'entry', lambda d: d.update(formalAdmission=True)),
        ('omit-source-closure', 'entry', lambda d: d.update(hashes={})),
        ('boolean-work-count', 'entry', lambda d: d['studio'].update(actions=True)),
    ]
    for name, key, mutate in mutations:
        detached = copy.deepcopy(records[key])
        mutate(detached)
        reject(name, lambda: validate_receipt(key, policy['sources'][key], detached))

    repair = records['restoration']
    projection = repair['sourceProjection']
    source = Path(projection['source']).resolve()
    old, current = projection['historicalSha256'], projection['currentSha256']
    assert binding_disposition(source, current, current, projection, False) == 'EXACT'
    assert binding_disposition(source, old, current, projection, True) == 'EXISTING_FUNCTIONAL_REPAIR_MAPPING'
    cases.append(dict(id='exact-and-previously-validated-functional-mapping', status='PASS'))
    for name, path, expected, actual, allowed in [
        ('unknown-source-change', ROOT / 'studio/electron/main.ts', old, current, True),
        ('unknown-old-revision', source, '0' * 64, current, True),
        ('subsequent-source-edit', source, old, '0' * 64, True),
        ('mapping-outside-approved-receipt', source, old, current, False),
        ('changed-raw-artifact', ROOT / 'artifacts/changed.json', old, current, False),
    ]:
        reject(name, lambda: binding_disposition(path, expected, actual, projection, allowed))

    class Files:
        def actual(self, path):
            return hashlib.sha256(Path(path).read_bytes()).hexdigest()

    assert validate_projection(repair, Files()) == projection
    cases.append(dict(id='exact-existing-repair-patches-and-source-bytes', status='PASS'))
    detached = copy.deepcopy(repair)
    detached['patches'][0]['after'] += '\n'
    reject('additional-projection-patch', lambda: validate_projection(detached, Files()))

    profile = dict(identity='r16-current-functional-profiles/1', status='CURRENT_SCOPED_FUNCTIONAL_PROFILES',
                   qualification='NOT_RUN', formalAdmission=False, tasks=copy.deepcopy(policy['cases']))
    reference = dict(path='detached-functional-profile.json', sha256='0' * 64)
    legacy = dict(task='P86-01', status='FAIL', originalFailures=['historical-failure'],
                  qualification='NOT_RUN', formalAdmission=False,
                  policyCases=[dict(id=c['id'], originalStatus='FAIL', dimensions=dict(functional='FAIL'),
                                    originalError='preserved', profileRefs=[]) for c in policy['cases']['P86-01']])
    before = copy.deepcopy(legacy)
    attach_profile(legacy, reference, profile)
    for old_case, new_case in zip(before['policyCases'], legacy['policyCases']):
        assert {k:v for k,v in new_case.items() if k != 'currentFunctionalEvidence'} == old_case
    assert {k:v for k,v in legacy.items() if k not in ('policyCases', 'currentFunctionalProfileStatus')} == {
        k:v for k,v in before.items() if k != 'policyCases'}
    cases.append(dict(id='legacy-failures-and-dimensions-preserved', status='PASS'))
    reject('duplicate-functional-attachment', lambda: attach_profile(legacy, reference, profile))
    wrong = copy.deepcopy(before)
    wrong['policyCases'][0]['id'] = 'P85-02-C1'
    reject('wrong-original-case-target', lambda: attach_profile(wrong, reference, profile))
    detached = copy.deepcopy(profile)
    detached['formalAdmission'] = True
    reject('promoted-profile-refused', lambda: attach_profile(copy.deepcopy(before), reference, detached))
    closing = dict(task='P86-02', status='FAIL', policyCases=[dict(id='P86-02-C1', dimensions=dict(functional='FAIL'))])
    old_closing = copy.deepcopy(closing)
    attach_profile(closing, reference, profile)
    assert all(closing[k] == v for k, v in old_closing.items())
    cases.append(dict(id='closing-task-references-do-not-promote-cases', status='PASS'))

    base = ROOT / 'artifacts/engine-functional/r16-current-functional-profile'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='controls-', dir=base)) / 'result.json'
    paths = [CONTRACT, Path(__file__), ROOT / 'scripts/engine/r16_current_functional_profile.py',
             ROOT / 'scripts/engine/check-r16-acceptance-v2.py']
    result = dict(identity='r16-current-functional-profile-controls/1', status='PASS', cases=cases,
                  failures=[], skips=[], qualification='NOT_RUN', formalAdmission=False,
                  hashes={str(p): Files().actual(p) for p in paths})
    out.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(path=str(out), status=result['status'], cases=len(cases))))


if __name__ == '__main__':
    main()
