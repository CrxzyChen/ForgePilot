"""Assemble current original P85-02 cases without promoting deferred hardware.

Read-only evidence validation. Original runners, failures and formal plan stay intact.
The Player audit is an explicit argument so an older run cannot be picked silently.
"""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'
hashes = {}


def bind(path, expected=None):
    path = (ROOT / path).resolve()
    if str(path) not in hashes:
        with path.open('rb') as stream:
            hashes[str(path)] = hashlib.file_digest(stream, 'sha256').hexdigest()
    actual = hashes[str(path)]
    assert expected is None or actual == expected, str(path)
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def receipt(path, status):
    data = read(path)
    assert data['status'] == status, (str(path), data['status'])
    assert not data.get('changedInputs')
    for field in ['hashes', 'artifactHashes']:
        for name, value in data.get(field, {}).items():
            bind(name, value)
    return data


def validate(report):
    assert report['status'] == 'INCOMPLETE'
    assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
    assert report['secondPhysicalEndpoint'] == 'DEFERRED_NOT_RUN'
    cases = report['cases']
    assert [c['id'] for c in cases] == [f'P85-02-C{i}' for i in range(1, 5)]
    assert [c['status'] for c in cases] == ['PASS', 'PASS', 'INCOMPLETE', 'PASS']
    life = cases[2]['details']
    assert life['studioCycles'] == 39 and life['playerCycles'] == 30
    assert life['studioFrames'] == 4680 and life['playerFrames'] == 3600
    assert life['studioAudioPairs'] == 1248 and life['playerAudioPairs'] == 960
    assert life['defaultEndpointLifecycle'] == 'PASS'
    assert life['distinctPhysicalSwitch'] == 'DEFERRED_NOT_RUN'
    assert report['diagnostics']['studioMemory'] == 'REVIEW_REQUIRED'
    assert report['diagnostics']['wholeObservationPairStatus'] == ['FAIL', 'FAIL']
    assert report['ignoredRustUnaccepted'] == 3


def main():
    assert len(sys.argv) == 2, 'Pass the current Player lifecycle audit result.json'
    bind(__file__)
    policy = read('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json')
    plan = read('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert task['status'] == 'ACTIVE' and plan['accepted'] == 33
    bind('lib/roadmap.ts')
    paths = {
        'signal': BASE / 'r16-current-player-signal/prepared-n2hz2fj2/current-functional-record.json',
        'negative': BASE / 'r16-current-audio-negatives/prepared-c60plh8p/current-functional-record.json',
        'work': BASE / 'r16-current-studio-audio-work/prepared-s68qwvd0/current-functional-record.json',
        'studioLifecycle': BASE / 'r16-current-audio-lifecycle/prepared-1tm0l1oi/studio-audit.json',
        'playerLifecycle': Path(sys.argv[1]).resolve(),
    }
    signal = receipt(paths['signal'], 'CURRENT_P85_02_C1_FUNCTIONAL_EVIDENCE_VERIFIED')
    negative = receipt(paths['negative'], 'CURRENT_P85_02_C2_FUNCTIONAL_EVIDENCE_VERIFIED')
    work = receipt(paths['work'], 'CURRENT_P85_02_C4_FUNCTIONAL_WORK_EVIDENCE_VERIFIED')
    studio = receipt(paths['studioLifecycle'], 'PASS_CURRENT_STUDIO_LIFECYCLE')
    player = receipt(paths['playerLifecycle'], 'PASS')
    history_method = read(BASE / 'r16-current-audio-lifecycle/prepared-1tm0l1oi/history-audit-method.json')
    for name, value in history_method['hashes'].items():
        bind(name, value)
    historical_audit = read(player['preservedAuditFailure'])
    assert historical_audit['status'] == 'FAIL'
    assert [c['id'] for c in historical_audit['cases'] if c['status'] == 'FAIL'] == [
        'real-truncation-and-failed-capacity-baselines-preserved']
    assert [c['id'] for c in player['cases']] == [
        'current-source-Release-and-original-test-ledger',
        'real-truncation-and-failed-capacity-baselines-preserved',
        'raw-scenes-completed-composition-and-UI-retirement',
        'real-device-cursor-retirement-order-and-endpoint-brackets',
        'every-closed-owned-process-working-set-within-frozen-budget',
        'actual144DPI-owned-monitor-and-original-fixture',
    ]
    assert all(c['status'] == 'PASS' for c in player['cases'])
    assert len(studio['cases']) == 4 and all(c['status'] == 'PASS' for c in studio['cases'])
    assert signal['studioSignalAssertions'] == 15 and signal['playerSignalAssertions'] == 90
    assert signal['studioTicks'] == 700 and signal['playerTicks'] == 4200
    assert negative['rust']['ignoredUnaccepted'] == 3
    assert negative['preservedCompilerFailure']['status'] == 'FAIL'
    native_life = player['cases'][2]['details']
    native_audio = player['cases'][3]['details']
    observation = studio['observation']
    lifecycle = dict(id='P85-02-C3', status='INCOMPLETE', details=dict(
        studioCycles=observation['cycles'], playerCycles=native_life['sameParentCycles'],
        studioFrames=observation['frames'], playerFrames=native_life['distinctComposedFrames'],
        studioAudioPairs=observation['audioStartStopPairs'], playerAudioPairs=native_audio['matchedCursorPairs'],
        defaultEndpointLifecycle='PASS', pauseResumeEvidence=str(paths['signal']),
        distinctPhysicalSwitch='DEFERRED_NOT_RUN',
        scope='Current default-endpoint lifecycle only; second physical output remains untested.'))
    cases = [copy.deepcopy(signal['cases'][0]), copy.deepcopy(negative['cases'][0]), lifecycle, copy.deepcopy(work['cases'][0])]
    for case, original in zip(cases, task['cases']):
        assert case['id'] == original['id']
        case.update(scenario=original['scenario'], expected=original['expected'])
    report = dict(identity='r16-current-original-audio-case-assembly/1', task='P85-02',
        status='INCOMPLETE', cases=cases, qualification='NOT_RUN', formalAdmission=False,
        secondPhysicalEndpoint='DEFERRED_NOT_RUN', ignoredRustUnaccepted=3,
        evidence={k: str(v) for k, v in paths.items()},
        diagnostics=dict(studioMemory=studio['memory']['status'], studioMemoryDetail=studio['memory'],
            playerMemory=player['cases'][4]['details'],
            wholeObservationPairStatus=work['wholeObservationPairStatus']),
        preservedFailures=dict(studioSummary=studio['preservedSummaryFailure'],
            playerHistoricalBinding=player['preservedAuditFailure'],
            compiler=negative['preservedCompilerFailure'], observations=work['retainedObservationFailures'],
            clock=signal['preservedClockFailure'], excludedCapture=signal['excludedMethodDeviation']),
        formalProgress=dict(accepted=33, total=48),
        remaining=['Second physical output deferred by owner; C3 and whole P85-02 stay incomplete.',
            'P86 integration and full memory/GPU/performance qualification require independent evidence.'])
    validate(report)
    controls = []
    for name, mutate in [
        ('promote-whole-task', lambda r: r.update(status='PASS')),
        ('promote-deferred-case', lambda r: r['cases'][2].update(status='PASS')),
        ('claim-device-switch', lambda r: r['cases'][2]['details'].update(distinctPhysicalSwitch='PASS')),
        ('drop-original-case', lambda r: r['cases'].pop()),
        ('reduce-native-cycles', lambda r: r['cases'][2]['details'].update(playerCycles=29)),
        ('reduce-composed-frames', lambda r: r['cases'][2]['details'].update(playerFrames=3599)),
        ('hide-memory-alert', lambda r: r['diagnostics'].update(studioMemory='PASS')),
        ('hide-observation-failure', lambda r: r['diagnostics'].update(wholeObservationPairStatus=['PASS','PASS'])),
        ('admit-ignored-tests', lambda r: r.update(ignoredRustUnaccepted=0)),
        ('claim-qualification', lambda r: r.update(qualification='PASS')),
    ]:
        altered = copy.deepcopy(report); mutate(altered)
        try: validate(altered)
        except (AssertionError, KeyError, IndexError): controls.append(dict(id=name, status='PASS'))
        else: raise AssertionError('False admission accepted: ' + name)
    report.update(admissionControls=controls, hashes=hashes, changedInputs=[])
    base = BASE / 'r16-current-original-audio-assembly'; base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(path=str(out), status=report['status'], cases=[c['status'] for c in cases],
        bindings=len(hashes), controls=len(controls)), ensure_ascii=False))
    return 2  # Explicitly incomplete; successful assembly is not task acceptance.


if __name__ == '__main__':
    raise SystemExit(main())
