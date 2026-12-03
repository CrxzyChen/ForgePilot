"""Execute the four original integration cases without admitting deferred hardware.

This assembly rechecks immutable actual recordings and current source scope. It
opens no windows, and an incomplete case exits nonzero. Historical failures are
not successful observations and are never replaced by an unrelated PASS.
"""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-P86-INTEGRATION-CURRENT-ASSEMBLY.json'


def load(path):
    spec = importlib.util.spec_from_file_location('p86_source_admission', ROOT/path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def vector(cases, ids):
    assert len(ids) == len(set(ids)) and [c['id'] for c in cases] == ids
    assert all(c['status'] == 'PASS' for c in cases)


def main():
    a = load('scripts/engine/check-r16-scheduled-audio-source-readmission.py')
    a.source_map = {}
    policy = a.read(CONFIG)
    owner = a.read(policy['ownerDeferral'])
    assert owner['authority'] == 'DIRECT_OWNER_INSTRUCTION'
    assert owner['ownerInstruction'] == '没有 先跳过'
    assert owner['status'] == 'TEMPORARILY_DEFERRED_BY_OWNER'
    assert owner['workOrder']['nextTask'] == 'P86-01'
    a.bind(policy['criteria']['path'], policy['criteria']['sha256'])
    original_bind = a.bind
    # Registration/working direction are administrative. Require the entire
    # before snapshot plus the exact allowed edit; no case/dependency promotion.
    def bind(path, expected=None):
        full = (ROOT/path).resolve()
        item = policy['administrativeBefore'].get(full.relative_to(ROOT).as_posix()) if full.is_relative_to(ROOT) else None
        if item and expected is not None and a.sha(full) != expected:
            assert expected == item['sha256'], 'Unknown administrative source revision'
            original_bind(item['snapshot'], expected)
            before = Path(item['snapshot']).read_text(encoding='utf8')
            now = full.read_text(encoding='utf8')
            if full.suffix == '.json':
                permitted = json.loads(before)
                task = next(t for r in permitted['rounds'] for t in r['tasks'] if t['id'] == 'P86-01')
                task['runner'] = policy['runner']
                assert json.loads(now) == permitted, 'Case/status/dependency change is not registration'
            else:
                permitted = before.replace("firstAcceptance: 'P85-02 音频播放与设备生命周期'", "firstAcceptance: 'P86-01 SDK、两端宿主与人工/AI接线'")
                permitted = permitted.replace('R16合同/基线及游戏UI四案例通过，总33/48；当前P85-02音频与设备', 'R16已通过33/48；第二物理输出暂缓，当前推进P86两端集成')
                assert now == permitted, 'Only the exact working-direction text may differ'
            original_bind(full)
            a.projections.append(dict(source=str(full), originalHash=expected, currentHash=a.sha(full),
                                      snapshot=item['snapshot'], scope='Exact administrative runner/work direction only; counts, statuses, cases and dependencies unchanged.'))
            return
        original_bind(path, expected)
    a.bind = bind
    receipts = policy['receipts']
    proof = a.receipt(receipts['sourceReadmission'])
    vector(proof['cases'], policy['expectedIds']['sourceReadmission'])
    a.source_map = proof['mappings']
    ui = a.receipt(receipts['approvedUi'])
    vector(ui['cases'], policy['expectedIds']['approvedUi'])
    public, authoring, template, audio, pause, hook, device = [a.receipt(receipts[k]) for k in
        ['publicDelivery', 'authoring', 'template', 'audioParity', 'pauseParity', 'actualHook', 'actualDefaultAudio']]
    for k, value in zip(['publicDelivery', 'authoring', 'template', 'audioParity', 'pauseParity', 'actualHook', 'actualDefaultAudio'],
                        [public, authoring, template, audio, pause, hook, device]):
        vector(value['cases'], policy['expectedIds'][k])
    plan = a.read('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P86-01')
    prerequisite = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert plan['accepted'] == 33 and task['status'] == 'PLANNED'
    assert prerequisite['status'] == 'ACTIVE' and task['dependsOn'] == ['P85-01', 'P85-02']
    assert [c['id'] for c in task['cases']] == policy['caseIds']
    assert all(c['status'] == 'NOT_RUN' for c in task['cases']) and not task['evidence']
    assert task['runner'] in [dict(status='NOT_IMPLEMENTED', command=None), policy['runner']]
    base = ROOT/'artifacts/engine-functional/R16/P86-01'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    cases = []
    def case(identifier, fn):
        try:
            item = dict(id=identifier, status='PASS', details=fn())
            if identifier in policy['knownIncomplete']:
                item.update(status='FAIL', coverageStatus='INCOMPLETE', error=policy['knownIncomplete'][identifier])
        except Exception:
            item = dict(id=identifier, status='FAIL', error=traceback.format_exc())
        cases.append(item)
        (out/(identifier+'.json')).write_text(json.dumps(item, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
        print(identifier+': '+item['status'], flush=True)

    def ui_parity():
        results = []
        c1 = ui['cases'][0]['details']
        for studio, native in zip(c1['studio'], c1['native']):
            assert studio['dpi'] == native['dpi'] and studio['dpi'] in policy['fixture']['dpiScales']
            sg, ng = [a.receipt(x['gate']) for x in [studio, native]]
            sr, nr = [a.receipt(g['cases'][0]['details']['receipt']) for g in [sg, ng]]
            documents = [next(p for p in g['hashes'] if p.replace('\\', '/').endswith('/ui/main.ui.json')) for g in [sg, ng]]
            assert all(a.sha(p) == policy['uiDocumentSha256'] for p in documents)
            document = a.read(documents[0])
            assert sum(n.get('parent') == 'list' for n in document['nodes']) == 200
            ncases = {c['id']: c for c in nr['cases']}
            # The recorded hosts drive different action journeys; compare four
            # named common hit tests, not aggregate counts from different inputs.
            indexes = [0, 2, 3, 4]
            names = ['row0-center-ui-consumes-game-pointer', 'half-open-row1-boundary',
                     'half-open-list-right-game-pointer', 'half-open-list-bottom-game-pointer']
            comparisons = []
            for index, name in zip(indexes, names):
                b = sr['cases'][1]['boundaries'][index]
                routed = b['reply']['reply']['value']['routed']
                expected = [['ui:activate', 1.0]] if routed['activated'] else [['game:click', 1.0], ['game:click', 0.0]]
                assert routed['consumed'] == (routed['activated'] is not None)
                assert b['game'] == (not routed['consumed']) and ncases[name]['actual'] == expected
                comparisons.append(dict(studioIndex=index, playerCase=name, matchingSemanticDecisions=expected))
            for index, name in [(4, 'hidden-capture-release-no-game-leak'), (5, 'disabled-space-release-no-game-leak')]:
                assert ncases[name]['actual'] == []
                for c in sr['cases'][index]['cancellations']:
                    assert c['release']['reply']['value']['routed'] == dict(activated=None, consumed=True)
            retired = nr['close']['close']['nativeUiRetirement']['after']
            assert retired['closed'] and retired['focus'] is None and retired['paintNodes'] == 0
            assert retired['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
            assert sr['cases'][-1]['id'] == 'ordinary-stop-retires-native-UI-audio-and-processes'
            results.append(dict(dpi=studio['dpi'], studio=studio['gate'], player=native['gate'],
                                document=policy['uiDocumentSha256'], commonInputComparisons=comparisons,
                                hiddenAndDisabledReleasePairs=2, originalStudioCases=studio['originalCases'],
                                originalPlayerCases=native['originalCases']))
        assert [r['dpi'] for r in results] == [1, 1.5, 2]
        return results

    def vertical():
        assert [c['details']['states'] for c in audio['cases'][:3]] == [160, 320, 320]
        assert audio['cases'][3]['details']['matchedPublications'] == 700
        negatives = public['cases'][3:5]
        assert len(negatives[0]['details']['attempts']) == len(negatives[1]['details']['cases']) == 6
        return dict(ui=ui_parity(), uiScope=policy['sameFixtureScope'], audio=receipts['audioParity'],
                    actualAudioHostStates=640, publicCompilerSdkPlayer=receipts['publicDelivery'],
                    negativeSelections=12, pauseEntryParity=receipts['pauseParity'],
                    headlessReferences='Additional semantic oracle only; actual two-host windows/device recordings remain bound.')

    def authoring_paths():
        d = authoring['cases'][0]['details']
        assert d['sceneBytesEqual'] and d['exactSourceRestored']
        assert len(authoring['cases'][1:]) == 4
        return dict(receipt=receipts['authoring'], successfulSameIr=True, exactSourceInverse=True,
                    rejectedAndAuditedPaths=[c['id'] for c in authoring['cases'][1:]],
                    boundary='Actual registry/service and standalone MCP, not a native Codex approval-UI session or every possible request failure.')

    def template_paths():
        for c in template['cases'][:2]:
            assert [p['preset'] for p in c['details']['presets']] == ['empty', 'empty-2d', 'empty-3d']
            assert all(len(p['references']) == 9 for p in c['details']['presets'])
        reopened = template['cases'][2]['details']
        assert reopened['before'] == reopened['after'] and reopened['reopens'] == 3
        assert reopened['explicitManifest'] == 'game-project/10'
        assert len(ui['cases'][2]['details']['studio']) == 9 and len(ui['cases'][2]['details']['native']) == 3
        assert hook['cases'][0]['details']['assertions'] == 6
        return dict(template=receipts['template'], sourceAndRelocatedPresets=6, referencesPerPreset=9,
                    preservedLocalRules=True, reopens=3, installedManifest='game-project/10',
                    sourceAndSceneRestoration=receipts['approvedUi'], currentAudioPauseHandoffRetirement=receipts['actualHook'],
                    boundary=policy['domainRestorationScope'])

    def ordinary_paths():
        failed = a.read(receipts['uiCounterFailure'])
        assert failed['status'] == 'FAIL' and not failed['skips'] and not failed['changedInputs']
        assert [c['id'] for c in failed['cases']] == policy['expectedIds']['uiCounterFailure']
        failed_ids = [c['id'] for c in failed['cases'] if c['status'] == 'FAIL']
        assert failed_ids == ['dpi-1.5-rep-0-observed-True', 'dpi-1.5-rep-1-observed-True']
        # This immutable old failed observation is retained as historical. Its
        # old producer hashes are not asserted to be a current full source pass.
        for path, h in failed['artifactHashes'].items():
            a.bind(path, h)
        analysis = a.read(receipts['uiFailureAnalysis'])
        assert analysis['status'] == 'UNRESOLVED_NO_REPLACEMENT' and analysis['cases'] == failed_ids
        for path, h in analysis['hashes'].items():
            a.bind(path, h)
        actual = a.read(device['cases'][0]['details']['result'])
        assert actual['actualWebAudio'] and len(actual['realStarts']) == 96
        return dict(actualDefaultAudio=receipts['actualDefaultAudio'], realWebAudioStarts=96,
                    actualHook=receipts['actualHook'], hookAssertions=6, pauseEntryParity=receipts['pauseParity'],
                    actualAudioObservationEquivalence=receipts['audioParity'], matchedPublications=700,
                    retainedUiOptionFailures=failed_ids, failureAnalysis=receipts['uiFailureAnalysis'],
                    actualDistinctDeviceSwitch='DEFERRED_NOT_RUN', fullMeasurementNeutrality='INCOMPLETE')

    case('P86-01-C1', vertical)
    case('P86-01-C2', authoring_paths)
    case('P86-01-C3', template_paths)
    case('P86-01-C4', ordinary_paths)
    controls = []
    def validate(value):
        assert [c['id'] for c in value] == policy['caseIds']
        assert [c['status'] for c in value] == ['PASS', 'PASS', 'PASS', 'FAIL']
        assert value[0]['details']['actualAudioHostStates'] == 640
        assert len(value[0]['details']['ui']) == 3 and value[0]['details']['negativeSelections'] == 12
        assert value[1]['details']['successfulSameIr'] and value[1]['details']['exactSourceInverse']
        assert len(value[1]['details']['rejectedAndAuditedPaths']) == 4
        assert value[2]['details']['preservedLocalRules'] and value[2]['details']['reopens'] == 3
        assert value[3]['coverageStatus'] == 'INCOMPLETE'
        assert len(value[3]['details']['retainedUiOptionFailures']) == 2
        assert value[3]['details']['actualDistinctDeviceSwitch'] == 'DEFERRED_NOT_RUN'
    validation_error = None
    try:
        validate(cases)
        mutations = [('missing-original-case', lambda c: c.pop()),
                     ('false-observer-pass', lambda c: c[3].update(status='PASS')),
                     ('missing-host-states', lambda c: c[0]['details'].update(actualAudioHostStates=320)),
                     ('missing-ui-scale', lambda c: c[0]['details']['ui'].pop()),
                     ('missing-backend-rejection', lambda c: c[0]['details'].update(negativeSelections=11)),
                     ('nonidentical-human-ai-ir', lambda c: c[1]['details'].update(successfulSameIr=False)),
                     ('missing-policy-rejection', lambda c: c[1]['details']['rejectedAndAuditedPaths'].pop()),
                     ('local-rule-overwrite', lambda c: c[2]['details'].update(preservedLocalRules=False)),
                     ('missing-reopen', lambda c: c[2]['details'].update(reopens=2)),
                     ('historical-failure-erased', lambda c: c[3]['details']['retainedUiOptionFailures'].pop()),
                     ('deferred-device-as-pass', lambda c: c[3]['details'].update(actualDistinctDeviceSwitch='PASS'))]
        for name, mutate in mutations:
            value = copy.deepcopy(cases)
            mutate(value)
            try:
                validate(value)
            except (AssertionError, KeyError):
                controls.append(dict(id=name, status='PASS'))
            else:
                raise AssertionError('Invalid integration result admitted: '+name)
    except Exception:
        validation_error = traceback.format_exc()
    a.bind(__file__)
    changed = [p for p, h in a.hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    administrative = []
    for p in policy['administrativeBefore']:
        full = (ROOT/p).resolve()
        if str(full) in a.hashes:
            h = a.hashes.pop(str(full))
            snapshot = out/full.name
            snapshot.write_bytes(full.read_bytes())
            a.bind(snapshot, h)
            administrative.append(dict(source=p, sha256=h, snapshot=str(snapshot)))
    result = dict(version='engine-functional-evidence/1', plan='engine-functional-r11-r18/1', round='R16',
                  identity='r16-game-ui-audio/1', task='P86-01', measurementVersion=policy['identity'],
                  scope='FOUR_ORIGINAL_INTEGRATION_CASES_CURRENT_SCOPES_WITH_DEFERRED_PHYSICAL_OUTPUT_AND_RETAINED_WINDOW_FAILURES',
                  status='PASS' if all(c['status'] == 'PASS' for c in cases) and not changed and not validation_error else 'FAIL',
                  cases=cases, failures=[c['id'] for c in cases if c['status'] != 'PASS'], skips=[], changedInputs=changed,
                  hashes=a.hashes, projections=a.projections, administrativeInputs=administrative,
                  sourceSnapshots={}, admissionValidationError=validation_error, rejectionControls=controls,
                  actualDistinctDeviceSwitch='DEFERRED_NOT_RUN', coverageLimits=policy['coverageLimits'],
                  formalProgress=policy['formalProgress'], formalAdmission=False, qualification='NOT_RUN',
                  command=['python', '-X', 'utf8', 'scripts/engine/check-p86-integration.py'], versions=dict(python=sys.version))
    result['artifactHashes'] = {str(p):a.sha(p) for p in out.iterdir() if p.is_file()}
    path = out/'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), cases=[c['status'] for c in cases],
                          controls=len(controls), bindings=len(a.hashes), validationError=validation_error)), flush=True)
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
