"""Versioned current execution of the same four cases; no hardware waiver."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


admission = module('scheduled_source_applicability', 'scripts/engine/check-r16-scheduled-audio-source-readmission.py')
original = module('preserved_audio_four_cases', 'scripts/engine/check-p85-audio.py')
admission.source_map = {}
read, bind, receipt = admission.read, admission.bind, admission.receipt


def main():
    policy = read('docs/testing/R16-P85-02-CURRENT-ASSEMBLY-V3.json')
    config = read(policy['originalConfig'])
    original_config = copy.deepcopy(config)
    config['knownIncomplete'] = policy['knownIncomplete']
    assert config['caseIds'] == policy['caseIds']
    proof = receipt(policy['currentReadmission'])
    assert proof['identity'] == 'r16-scheduled-audio-source-readmission/1'
    admission.source_map = proof['mappings']
    status = read('docs/design/R16-IMPLEMENTATION-STATUS.json')
    current = status['currentP85AudioScheduledImplementation']
    assert current['status'] == 'ADOPTED_CURRENT_SCOPED_VERIFICATION_PASS'
    plan = read('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    assert plan['accepted'] == 33
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert task['status'] == 'ACTIVE' and not task['evidence']
    assert all(c['status'] == 'NOT_RUN' for c in task['cases'])
    assert task['runner']['command'] == original_config['runner']
    bind(config['criteria']['path'], config['criteria']['sha256'])
    out = Path(tempfile.mkdtemp(prefix='current-', dir=ROOT / 'artifacts/engine-functional/R16/P85-02'))
    cases = []
    def case(identifier, fn):
        try:
            item = dict(id=identifier, status='PASS', details=fn())
            if identifier in config['knownIncomplete']:
                item.update(status='FAIL', coverageStatus='INCOMPLETE', error=config['knownIncomplete'][identifier])
        except Exception:
            item = dict(id=identifier, status='FAIL', error=traceback.format_exc())
        cases.append(item)
        original.write(out / (identifier + '.json'), item)
        print(identifier + ': ' + item['status'], flush=True)

    def signal():
        native = receipt(config['receipts']['releaseReadmission'])
        original.vector(native['cases'], config['expectedNativeAdmissionIds'])
        selected = next(g for g in proof['groups'] if g['name'] == 'on')
        studio = receipt(selected['signal'])
        original.vector(studio['cases'], config['expectedStudioSignalIds'])
        raw = read(selected['raw'])
        rows = raw['final']['publications']
        assert [r['tick'] for r in rows] == list(range(1, raw['lastTick'] + 1))
        assert raw['lastTick'] >= 700 and len(rows[:700]) == 700
        assert all(not r.get('audio') for r in rows[700:])
        calls = [e for e in raw['final']['events'] if e['op'] in ['start', 'stop']]
        assert len(calls) == 192 and max(e['observedTick'] for e in calls) == 661
        assert raw['final']['starts'] == raw['final']['stops'] == 96 and raw['final']['decodes'] == 4
        assert raw['observerReady']['endpointCount'] == 1 and raw['observerReady']['channels'] == 2
        assert raw['observerReady']['sampleRate'] == 48000
        return dict(native=config['receipts']['releaseReadmission'], studio=selected['signal'],
                    studioCapture=selected['capture'], studioSignalCases=15, nativeSignalCases=90,
                    voices=32, sharedClips=4, studioTicks=700, actualStudioTerminalTick=raw['lastTick'], nativeTicks=4200, endpoint=raw['observerReady'],
                    currentSourceReadmission=policy['currentReadmission'], qualification='NOT_RUN')

    def negatives():
        data = receipt(config['receipts']['currentNegatives'])
        original.vector(data['cases'], config['expectedNegativeIds'])
        counts = data['cases'][0]['originalCounts']
        assert counts == dict(output=11, device=9, studioHost=9, compiler=9, publicDelivery=6)
        inventory = data['cases'][1]
        assert inventory['fullInventory'] == 1001 and inventory['passed'] == 889 and inventory['ignoredUnaccepted'] == 112
        assert len(inventory['selectedAudioIdentities']) == 96
        assert sum(c['status'] == 'ok' for c in inventory['selectedAudioIdentities']) == 93
        categories = data['cases'][2]['categories']
        assert [c['requirement'] for c in categories] == config['expectedNegativeCategories']
        assert len(categories[2]['distinctSupplement']['cases']) == 2
        retained = data['cases'][3]['preservedFailure']
        assert retained['id'] == config['historicalCompilerCase'] and retained['status'] == 'FAIL'
        assert '/audio2 remains unavailable/' in retained['error']
        output = receipt(current['originalOutput'])
        original.vector(output['cases'], config['expectedOutputIds'])
        added_device = receipt(current['scheduledDeviceControls'])
        added_failure = receipt(current['failureAndCloseControls'])
        assert len(added_device['cases']) == 7 and len(added_failure['cases']) == 2
        return dict(receipt=config['receipts']['currentNegatives'], originalCounts=counts, categories=categories,
                    originalCompilerFailure=retained, ignoredRustUnaccepted=112, selectedAudioIgnoresUnaccepted=3,
                    currentOutput=current['originalOutput'], addedDevice=current['scheduledDeviceControls'],
                    addedFailure=current['failureAndCloseControls'], scope=policy['sourceApplicability']['negativeAndLifecycleReceipts'])

    def lifecycle():
        studio = receipt(config['receipts']['studioResourceAudit'])
        native = receipt(config['receipts']['nativeResourceAudit'])
        assert studio['cases'][3]['details']['observation']['cycles'] == 39
        assert native['cases'][2]['details']['observation']['cycles'] == 30
        device = receipt(current['currentDefaultDevice'])
        raw = read(device['cases'][0]['details']['result'])
        assert len(raw['realStarts']) == 96 and raw['distinctDeviceSwitch'] is False
        clocks = next(c for c in proof['cases'] if c['id'] == 'on-current-scheduled-direct-clocks-and-source-work')
        assert clocks['status'] == 'PASS'
        return dict(studioCycles=39, nativeCycles=30, currentDefaultDevice=current['currentDefaultDevice'],
                    currentScheduledDirectClocks=clocks['details']['clock'], physicalEndpointCount=1,
                    distinctPhysicalSwitch='NOT_RUN', historicalFailures=proof['retainedFailures'],
                    scope=policy['sourceApplicability']['negativeAndLifecycleReceipts'])

    def work():
        output = receipt(current['originalOutput'])
        original.vector(output['cases'], config['expectedOutputIds'])
        runtime = []
        for c in output['cases'][-3:]:
            d = c['details']
            assert d['actualRuntime'] and d['actualPcm'] and d['ticks'] == 720
            assert d['work']['decodes'] == 4 and d['work']['residentBytes'] == 1536000
            assert d['work']['queuedOperations'] == d['work']['activeOperations'] == d['work']['decodeLanes'] == 0
            runtime.append(dict(batch=d['batch'], ticks=720, work=d['work']))
        assert [d['batch'] for d in runtime] == [1, 4, 8]
        native = receipt(current['nativeWork'])
        io = receipt(current['nativeIoInput'], 'FAIL')
        assert len(native['cases']) == 10 and len(io['cases']) == 13 and len(io['failures']) == 1
        native_work = status['currentP85NativeOrdinaryAudioWork']['observedWork']
        assert native_work['actualCommittedTicks'] == 700 and native_work['decodes'] == 4
        assert native_work['hotRepeatedDecode'] == 0 and native_work['sharedPcmPeakBytes'] == 1536000
        assert native_work['activeVoicesPeak'] == 32 and native_work['queuePeak'] == 0
        assert native_work['retiredOwnerFinished'] and native_work['actualMixer']['livingMeasuredVoices'] == 0
        assert native_work['actualMixer']['successfulSamplesLowerBound'] > 0
        inputs = [c for c in io['cases'] if c['id'].endswith('-actual-pending-io-input-and-authoritative-commit')]
        assert len(inputs) == 2 and all(c['status'] == 'PASS' for c in inputs)
        assert all(c['details']['actualPostedKeyEvents'] == c['details']['committedExactlyOnce'] == 18 for c in inputs)
        assert all(c['details']['enclosedPressInputs'] == 8 for c in inputs)
        studio_work = next(c for c in proof['cases'] if c['id'] == 'on-current-scheduled-direct-clocks-and-source-work')['details']['work']
        studio_input = next(c for c in proof['cases'] if c['id'] == 'off-current-scheduled-clocks-and-actual-pending-input-ack')['details']['input']
        assert studio_input['spans']
        return dict(actualRuntimeWithInjectedDevice=runtime, native= current['nativeWork'], nativeWork=native_work,
                    nativeIo=current['nativeIoInput'], nativeIoInputCases=inputs, nativeIoRetainedFailures=io['failures'],
                    studioSourceWork=studio_work, studioInput=studio_input, sourceReadmission=policy['currentReadmission'],
                    actualDistinctDeviceSwitch='NOT_RUN', qualification='NOT_RUN', scope=policy['sourceApplicability']['work'])

    case('P85-02-C1', signal)
    case('P85-02-C2', negatives)
    case('P85-02-C3', lifecycle)
    case('P85-02-C4', work)
    validation_error = None
    def validate(value):
        original.validate_cases(value, config)
        assert value[0]['status'] == value[1]['status'] == value[3]['status'] == 'PASS'
        d = value[3]['details']
        assert d['nativeWork']['hotRepeatedDecode'] == 0 and d['nativeWork']['decodes'] == 4
        assert d['nativeWork']['sharedPcmPeakBytes'] == 1536000 and d['nativeWork']['activeVoicesPeak'] == 32
        assert d['nativeWork']['retiredOwnerFinished']
        assert len(d['nativeIoInputCases']) == 2 and all(c['status'] == 'PASS' for c in d['nativeIoInputCases'])
        assert d['studioInput']['spans']
    try:
        validate(cases)
        controls = []
        mutations = [
            ('missing-original-case', lambda c: c.pop()), ('substituted-case', lambda c: c[0].update(id='other')),
            ('hidden-skip', lambda c: c[0].update(status='SKIP')),
            ('unmeasured-distinct-device-promoted', lambda c: c[2].update(status='PASS')),
            ('unmeasured-audio-work-promoted', lambda c: c[3]['details'].pop('nativeWork')),
            ('reduced-voices', lambda c: c[0]['details'].update(voices=31)),
            ('missing-Studio-signal-check', lambda c: c[0]['details'].update(studioSignalCases=14)),
            ('missing-native-signal-check', lambda c: c[0]['details'].update(nativeSignalCases=89)),
            ('partial-Studio-ticks', lambda c: c[0]['details'].update(studioTicks=699)),
            ('wrong-channel-format', lambda c: c[0]['details']['endpoint'].update(channels=1)),
            ('historical-compiler-failure-erased', lambda c: c[1]['details']['originalCompilerFailure'].update(status='PASS')),
            ('Rust-ignores-hidden', lambda c: c[1]['details'].update(ignoredRustUnaccepted=0)),
            ('selected-audio-ignores-accepted', lambda c: c[1]['details'].update(selectedAudioIgnoresUnaccepted=0)),
            ('missing-device-negative', lambda c: c[1]['details']['originalCounts'].update(device=8)),
            ('hot-repeat-decode-hidden', lambda c: c[3]['details']['nativeWork'].update(hotRepeatedDecode=1)),
            ('missing-Studio-actual-await', lambda c: c[3]['details']['studioInput'].update(spans=[])),
            ('missing-Native-input-evidence', lambda c: c[3]['details'].update(nativeIoInputCases=[])),
        ]
        for identity, mutate in mutations:
            value = copy.deepcopy(cases)
            mutate(value)
            try: validate(value)
            except (AssertionError, KeyError): controls.append(dict(id=identity, status='PASS'))
            else: raise AssertionError('Invalid current case accepted: ' + identity)
        original.write(out / 'admission-controls.json', dict(status='PASS', cases=controls))
    except Exception:
        validation_error = traceback.format_exc()
    bind(__file__)
    bind(policy['originalRunner'])
    changed = [p for p, h in admission.hashes.items() if admission.sha(p) != h]
    report = dict(version='engine-functional-evidence/1', identity='r16-game-ui-audio/1', plan='engine-functional-r11-r18/1', round='R16',
        task='P85-02', measurementVersion=policy['identity'], status='PASS' if all(c['status'] == 'PASS' for c in cases) and not validation_error and not changed else 'FAIL',
        cases=cases, failures=[c for c in cases if c['status'] != 'PASS'], skips=[], changedInputs=changed,
        hashes=admission.hashes, projections=admission.projections, admissionValidationError=validation_error,
        qualification='NOT_RUN', formalProgress=policy['formalProgress'], planRunnerRegistrationChanged=False,
        preservedHistoricalAudio=policy['preservedHistoricalAudio'], sourceApplicability=policy['sourceApplicability'],
        retainedScheduledFailures=proof['retainedFailures'], command=['python', '-X', 'utf8', 'scripts/engine/check-p85-audio-current-v3.py'])
    report['adapterRevision'] = policy['adapterRevision']
    report['firstExecutionRetained'] = policy['firstExecution']
    original.write(out / 'result.json', report)
    print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=[c['status'] for c in cases],
                          bindings=len(admission.hashes), admissionValidationError=validation_error)))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
