"""Register scoped recovered collection evidence without promoting formal cases."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def bound(value):
    assert ref(value['path']) == value, value['path']


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    combined_path, controls_path, state_path = [Path(p).resolve() for p in sys.argv[1:4]]
    combined, controls, state = [read(p) for p in [combined_path, controls_path, state_path]]
    assert combined['identity'] == 'r17-capture-pair-recovered-assembly/1'
    assert combined['status'] == 'SCOPED_INTERRUPTION_RECOVERED_PAIR_VERIFIED'
    assert combined['qualification'] == 'NOT_RUN' and combined['formalAdmission'] is False
    assert combined['wholeDriverExit'] is None
    assert combined['originalInterruptedSessionIncludedInDistributions'] is False
    for key in ['assembler', 'prefix', 'remainder', 'refreshControls', 'profile', 'recoveryContract',
                'interruption', 'originalMatrix', 'remainderMatrix', 'remainderDriverExit']:
        bound(combined[key])
    assert controls['status'] == 'SCOPED_ASSEMBLY_METADATA_CONTROLS_VERIFIED'
    assert controls['assembler'] == combined['assembler']
    assert controls['prefix'] == combined['prefix'] and controls['profile'] == combined['profile']
    bound(controls['checker'])
    assert len(controls['checks']) == 12
    assert all(c['expected'] == c['actual'] for c in controls['checks'])
    assert sum(c['expected'] == 'REJECT' for c in controls['checks']) == 11
    coverage = combined['coverage']
    assert coverage['cells'] == 18 and coverage['forward'] == coverage['verifiedUndos'] == 15552
    assert coverage['actions'] == 108864 and coverage['measuredGroups'] == 1008
    assert coverage['requiredSkips'] == coverage['pilotGroups'] == 0
    assert len(combined['sourcePairs']) == 9 and len(combined['distributions']) == 2016
    assert len(combined['pairedDescriptiveMetrics']) == 3168
    assert Path(state['matrix']).resolve() == Path(combined['remainderMatrix']['path']).resolve()
    assert state['prefix'] == combined['prefix']
    assert Path(state['driverExit']).resolve() == Path(combined['remainderDriverExit']['path']).resolve()
    driver = read(combined['remainderDriverExit']['path'])
    assert driver['exitCode'] == 0 and driver['signal'] is None
    bound(state['driverRecord'])
    assert all(driver[k] == value for k, value in read(state['driverRecord']['path']).items())
    for key in ['actorPreservation', 'admission']:
        bound(state[key])
    remaining = read(combined['remainderMatrix']['path'])
    assert remaining['status'] == 'COLLECTED_CAPTURE_PAIR_REMAINDER_REQUIRES_REVIEW'
    assert len(remaining['cells']) == 6 and remaining['changedInputs'] == []
    for p, expected in remaining['bindings'].items():
        assert sha(p) == expected, p
    for cell in combined['cells']:
        bound(cell['result'])
    profile = read(combined['profile']['path'])
    findings = []
    for preset in profile['presets']:
        for mode in profile['modes']:
            groups = [d for d in combined['distributions'] if d['preset'] == preset
                      and d['captureMode'] == mode and d['phase'] == 'measured']
            assert len(groups) == 168
            worst = max(groups, key=lambda d: d['metrics']['secondAnimationFrameMs']['p95'])
            findings.append({'preset': preset, 'captureMode': mode, 'measuredGroups': 168,
                             'groupsAboveSecondFrameP95Reference': sum(d['metrics']['secondAnimationFrameMs']['p95'] > profile['referenceTargetMs'] for d in groups),
                             'measuredActionsAboveSecondFrameReference': sum(d['metrics']['secondAnimationFrameMs']['aboveReference'] for d in groups),
                             'worstSecondFrameP95': {k: worst[k] for k in ['repetition', 'slot', 'kind']} | worst['metrics']['secondAnimationFrameMs']})
    status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
    assembly_path = ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'
    status, assembly = read(status_path), read(assembly_path)
    before_cases = json.dumps([status['cases'], assembly['cases']], sort_keys=True)
    assert len(assembly['cases']) == 24
    assert all(c['formalStatus'] == 'NOT_RUN' and c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN'
               and not c['formalAdmission'] for c in assembly['cases'])
    bound(profile['productRevision'])
    revision = read(profile['productRevision']['path'])
    bound(revision['currentLongAudit'])
    protected = read(revision['currentLongAudit']['path'])['protectedSources']
    for p, expected in protected.items():
        assert sha(ROOT / p) == expected, p
    assert read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')['accepted'] == 33
    out = Path(tempfile.mkdtemp(prefix='recovered-audit-', dir=state_path.parent))
    write(out / 'state-before.json', state)
    auxiliary = state.get('auxiliaryWorkDuringCollection', [])
    for activity in auxiliary:
        if 'evidence' in activity:
            bound(activity['evidence'])
    audit = {'identity': 'r17-recovered-capture-pair-registration/1',
             'status': 'SCOPED_RECOVERED_CAPTURE_PAIR_REGISTERED', 'registrar': ref(__file__),
             'combinedVerification': ref(combined_path), 'assemblyMetadataControls': ref(controls_path),
             'executionStateBeforeRegistration': ref(out / 'state-before.json'),
             'originalInterruption': combined['interruption'], 'prefix': combined['prefix'],
             'remainder': combined['remainder'], 'remainderDriverExit': combined['remainderDriverExit'],
             'wholeDriverExit': None, 'profile': combined['profile'], 'coverage': coverage, 'findings': findings,
             'auxiliaryWorkDuringCollection': auxiliary, 'protectedSources': protected,
             'limits': combined['limits'] + [
                 'Brief metadata controls and historical baseline review ran during the first remaining common session; their documented potential contention stays in raw samples. No overhead is subtracted.',
                 'Registration preserves original24case statuses, formal33/48, R16 dependency and deferred second physical audio output.'],
             'qualification': 'NOT_RUN', 'formalAdmission': False}
    audit_path = out / 'audit.json'
    write(audit_path, audit)
    entry = ref(audit_path) | {'status': audit['status'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
    status['currentRecoveredCapturePair'] = entry
    assembly['references']['recoveredCapturePair'] = entry
    status['next'] = '完整18会话分段采集证据已核验并登记：原12会话独立复用，第三轮6会话重新采集；原中断及缺整批退出记录保留。此结果只关闭本冻结捕获配对的采集/核验缺口，不代表common等同未观察产品、完整性能或整轮通过。继续按原案例完成当前源码功能闭环、内部阶段/归因和有界内存等未完成项，保留R16正式依赖与第二物理音频暂缓。'
    assembly['executionState'].update(capturePairRecovered=entry, remainderCompleted=True,
                                      originalInterruptedBatchStatus='INTERRUPTED_INCOMPLETE')
    assert json.dumps([status['cases'], assembly['cases']], sort_keys=True) == before_cases
    for p, expected in protected.items():
        assert sha(ROOT / p) == expected, p
    write(status_path, status)
    write(assembly_path, assembly)
    state.update(status='SCOPED_RECOVERED_COLLECTION_REGISTERED', completedRemainingSessions=6,
                 combinedVerification=ref(combined_path), registration=entry, qualification='NOT_RUN', formalAdmission=False)
    write(state_path, state)
    print(json.dumps({'audit': entry, 'coverage': coverage, 'findings': findings}))


if __name__ == '__main__':
    main()
