"""Prepare source-bound current C2 evidence for review; never change acceptance."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-c2-review'
ASSEMBLER = ROOT / 'scripts/engine/check-p85-ui.py'
CAUSAL = 'artifacts/engine-functional/r16-c2-native-event-causality/audit-byub2b9g/result.json'
FORMAL = 'artifacts/engine-functional/R16/P85-01/run-wy2n59n5/result.json'
PROPOSAL = 'docs/testing/R16-P85-C2-HISTORICAL-FAILURE-REVISION-PROPOSAL.json'
FONT_WINDOWS = [
    ('glyph', 150, 'artifacts/engine-functional/R16/font-profile-player-window-dpi150/run-Ofk7pa/result.json'),
    ('face', 150, 'artifacts/engine-functional/R16/font-face-player-window-dpi150/run-Td40pT/result.json'),
    ('glyph', 200, 'artifacts/engine-functional/R16/font-profile-player-window-dpi200/run-BIREyS/result.json'),
    ('face', 200, 'artifacts/engine-functional/R16/font-face-player-window-dpi200/run-jVqoAp/result.json'),
]

spec = importlib.util.spec_from_file_location('original_p85_assembly', ASSEMBLER)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)

def verify_review(report):
    assert report['formalEvidencePromotion'] is False
    assert report['ownerDecision'] == 'PENDING_OWNER_DECISION_NOT_AUTHORIZED'
    assert report['formalCaseStatus'] == 'FAIL'
    assert report['formalProgress'] == '32/48;R16accepted2/6;P85-01ACTIVE;all16remainingformalcasesNOT_RUN'
    original.vector(report['cases'], ['original-internal-negative-font-resource-and-declared-replacement-cases',
        'original-three-scale-Studio-and-native-input-conflict-cases',
        'current-native-causal-diagnostic-original-failures-and-ordinary-pair',
        'historical-failures-and-current-authority-preserved',
        'original-native-missing-glyph-and-face-window-policies'])
    internal = report['cases'][0]['details']
    assert internal['originalExecutedInternalCases'] == 58 and internal['ignoredUnaccepted'] == 112
    assert internal['currentLogicalReplacementScales'] == [1, 1.5, 2]
    assert [(r['kind'], r['cases']) for r in internal['resources']] == [('profile', 3), ('resources', 5), ('host', 3)]
    inputs = report['cases'][1]['details']
    for name, count in [('studio', 9), ('native', 65)]:
        assert [item['dpi'] for item in inputs[name]] == [1, 1.5, 2]
        assert all(item['originalCases'] == count for item in inputs[name])
    causal = report['cases'][2]['details']
    assert causal['auditCases'] == 4 and causal['rejectionControls'] == 13
    assert causal['historicalCause'] == 'NOT_PROVEN' and causal['formalCasePromotion'] is False
    assert [item['originalStatus'] for item in causal['coverage']] == ['FAIL', 'FAIL', 'PASS', 'PASS']
    assert [item['mode'] for item in causal['coverage']] == ['focus-loss', 'resize', 'ordinary-default', 'ordinary-on']
    assert causal['ordinaryActions'] == 40 and causal['exactRgbPairs'] == 43 and causal['exactDecisionDetails'] == 21
    assert causal['fullObserverOffParity'] == 'NOT_RUN'
    historical = report['cases'][3]['details']
    assert [len(item['failedCases']) for item in historical['retainedFailures']] == [2, 1]
    assert all(item['resolution'].startswith('UNEXPLAINED;') for item in historical['retainedFailures'])
    assert historical['formalCaseStatuses'] == ['PASS', 'FAIL', 'PASS', 'PASS']
    assert historical['proposalStatus'] == 'PENDING_OWNER_DECISION_NOT_AUTHORIZED'
    fonts = report['cases'][4]['details']
    assert fonts['windows'] == 8 and fonts['originalCases'] == 12 and fonts['exactPixelPairs'] == 12
    assert [(r['kind'], r['actualDpi']) for r in fonts['gates']] == [('glyph', 144), ('face', 144), ('glyph', 192), ('face', 192)]

def reject_controls(report):
    mutations = [
        ('formal-promotion-without-owner-decision', lambda r: r.__setitem__('formalEvidencePromotion', True)),
        ('assumed-owner-approval', lambda r: r.__setitem__('ownerDecision', 'APPROVED')),
        ('relabelled-current-formal-c2', lambda r: r.__setitem__('formalCaseStatus', 'PASS')),
        ('missing-original-internal-cases', lambda r: r['cases'][0]['details'].__setitem__('originalExecutedInternalCases', 57)),
        ('required-ignores-hidden', lambda r: r['cases'][0]['details'].__setitem__('ignoredUnaccepted', 0)),
        ('duplicate-DPI-missing-native-scale', lambda r: r['cases'][1]['details']['native'][0].__setitem__('dpi', 1.5)),
        ('missing-Studio-input-case', lambda r: r['cases'][1]['details']['studio'][0].__setitem__('originalCases', 8)),
        ('missing-native-input-case', lambda r: r['cases'][1]['details']['native'][0].__setitem__('originalCases', 64)),
        ('injected-original-failure-relabelled-pass', lambda r: r['cases'][2]['details']['coverage'][0].__setitem__('originalStatus', 'PASS')),
        ('unproven-historical-cause-promoted', lambda r: r['cases'][2]['details'].__setitem__('historicalCause', 'PROVEN')),
        ('narrow-pair-promoted-full-parity', lambda r: r['cases'][2]['details'].__setitem__('fullObserverOffParity', 'PASS')),
        ('historical-failure-erased', lambda r: r['cases'][3]['details']['retainedFailures'][0].__setitem__('failedCases', [])),
        ('historical-failure-cause-assumed', lambda r: r['cases'][3]['details']['retainedFailures'][0].__setitem__('resolution', 'FIXED')),
        ('formal-progress-incremented', lambda r: r.__setitem__('formalProgress', '33/48')),
        ('missing-native-font-window', lambda r: r['cases'][4]['details'].__setitem__('windows', 7)),
        ('missing-original-native-font-case', lambda r: r['cases'][4]['details'].__setitem__('originalCases', 11)),
        ('missing-native-font-pixel-pair', lambda r: r['cases'][4]['details'].__setitem__('exactPixelPairs', 11)),
    ]
    result = []
    for name, mutate in mutations:
        detached = copy.deepcopy(report)
        mutate(detached)
        try: verify_review(detached)
        except (AssertionError, KeyError, TypeError):
            result.append(dict(id=name, status='PASS'))
            continue
        raise AssertionError('Invalid review admitted: ' + name)
    return result

def main():
    assert not sys.argv[1:], 'Unknown argument'
    BASE.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    assembly = original.Assembly(out)
    assembly.bind(__file__)
    assembly.bind('docs/testing/ROUND-16-CRITERIA.md')
    cases = []
    def case(identifier, observe):
        try: cases.append(dict(id=identifier, status='PASS', details=observe()))
        except Exception: cases.append(dict(id=identifier, status='FAIL', error=traceback.format_exc()))
        original.write(out / (identifier + '.json'), cases[-1])
        print(identifier + ': ' + cases[-1]['status'], flush=True)

    case('original-internal-negative-font-resource-and-declared-replacement-cases', assembly.internal_negatives)
    case('original-three-scale-Studio-and-native-input-conflict-cases',
         lambda: dict(studio=assembly.studio(['input']), native=assembly.native('nativeInputs')))

    def causal():
        data = assembly.closure(CAUSAL)
        original.vector(data['cases'], ['isolated-build-original-source-lock-and-feature-lineage',
            'controlled-focus-and-geometry-original-failures-with-complete-internal-route-coverage',
            'one-original-default-on-pair-exact-semantic-and-pixel-scope', 'causal-admission-rejection-controls'])
        assert data['historicalCause'] == 'NOT_PROVEN' and data['formalCasePromotion'] is False
        observation, pair, controls = [c['details'] for c in data['cases'][1:]]
        return dict(audit=CAUSAL, auditCases=4, rejectionControls=controls['rejected'],
            historicalCause=data['historicalCause'], formalCasePromotion=data['formalCasePromotion'],
            coverage=observation['coverage'], ordinaryActions=pair['ordinaryActions'],
            exactRgbPairs=pair['exactRgbImages'], exactDecisionDetails=pair['exactDecisionDetails'],
            fullObserverOffParity='NOT_RUN', diagnosticPairScope=pair['scope'])
    case('current-native-causal-diagnostic-original-failures-and-ordinary-pair', causal)

    def retained():
        # A FAIL parent can contain real passing inner observations; never hide it.
        formal = assembly.read(FORMAL)
        assert formal['status'] == 'FAIL' and len(formal['failures']) == 1
        assert not formal['skips'] and not formal['changedInputs']
        for role in ['hashes', 'artifactHashes']:
            for path, expected in formal[role].items(): assembly.bind(path, expected)
        proposal = assembly.read(PROPOSAL)
        assert proposal['status'] == 'PENDING_OWNER_DECISION_NOT_AUTHORIZED'
        return dict(retainedFailures=assembly.retained_failures(), formalReceipt=FORMAL,
            formalCaseStatuses=[c['status'] for c in formal['cases']], proposal=PROPOSAL,
            proposalStatus=proposal['status'], originalKnownIncomplete=assembly.config['knownIncomplete']['P85-01-C2'])
    case('historical-failures-and-current-authority-preserved', retained)

    def native_fonts():
        gates = []
        for kind, scale, path in FONT_WINDOWS:
            gate = assembly.closure(path)
            ids = ([f'ordinary-release-actual-dpi{scale}-{mode}-glyph-source-and-retirement' for mode in ['missing', 'explicit']]
                + ['actual-composed-title-pixels-exactly-equal-explicit-real-replacement']) if kind == 'glyph' else (
                [f'ordinary-release-actual{scale}-{mode}-face-policy-and-retirement' for mode in ['missing', 'explicit']]
                + ['missing-face-three-complete-panels-equal-explicit-bundled-face'])
            original.vector(gate['cases'], ids)
            captures = []
            for index in range(2):
                details = gate['cases'][index]['details']
                raw = assembly.closure(details['receipt'])
                original.dpi_matches(raw, scale / 100)
                assert all(c['status'] == 'PASS' for c in raw['cases'])
                retired = raw['close']['close']['nativeUiRetirement']
                assert retired['after']['closed'] and retired['after']['focus'] is None
                assert retired['after']['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
                if kind == 'glyph':
                    expected_text = '中文' + ('\U0010ffff' if index == 0 else '\ufffd') * 2
                    assert details['originalText'] == expected_text
                    assert next(n['text'] for n in retired['before']['retained'] if n['id'] == 'title') == expected_text
                    diagnostics = [d for d in retired['before']['diagnostics'] if d['code'] == 'UI_GLYPH_REPLACEMENT']
                    assert len(diagnostics) == (1 if index == 0 else 0)
                    if index == 0: assert diagnostics[0]['node'] == 'title' and diagnostics[0]['codepoint'] == 0x10ffff
                else:
                    assert details['rejectCode'] == ('NATIVE_UI_FONT_UNAVAILABLE' if index == 0 else None)
                    assert retired['before']['diagnostics'] == ([dict(code='UI_FONT_FALLBACK', codepoint=None, document='ui:main', node=None)] if index == 0 else [])
                captures.append(assembly.fullpath(details['receipt']).parent)
            compare = next(p for p in gate['artifactHashes'] if Path(p).name == 'compare.py')
            command = [sys.executable, '-X', 'utf8', compare, *map(str, captures)]
            child = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding='utf8',
                timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
            original.write(out / f'font-pixels-{kind}-{scale}.json', dict(command=command, exit=child.returncode,
                stdout=child.stdout, stderr=child.stderr))
            assert child.returncode == 0, child.stderr
            pixels = json.loads(child.stdout)
            assert pixels == gate['cases'][2]['details']
            assert [r['name'] for r in pixels] == ['initial', 'scrolled', 'scrolled-hit']
            assert all(r['ink'] > 0 for r in pixels)
            gates.append(dict(kind=kind, actualDpi=int(scale / 100 * 96), gate=path,
                originalCaseIds=ids, originalCases=3, exactPixelPairs=len(pixels), captures=list(map(str, captures))))
        return dict(gates=gates, windows=8, originalCases=12, exactPixelPairs=12,
            scope='Actual144/192DPI ordinary native missingglyph/missingface policy and exact original three-state comparisons. LogicalStudio replacement covers1/1.5/2 separately; no new physical100%missing-font sample or fullperformanceclaim.')
    case('original-native-missing-glyph-and-face-window-policies', native_fonts)
    report = dict(identity='r16-current-c2-owner-review/1',
        status='READY_FOR_OWNER_REVIEW_NOT_ACCEPTED', candidateFor='P85-01-C2', qualification='NOT_RUN',
        formalEvidencePromotion=False, formalCaseStatus='FAIL',
        ownerDecision='PENDING_OWNER_DECISION_NOT_AUTHORIZED',
        formalProgress='32/48;R16accepted2/6;P85-01ACTIVE;all16remainingformalcasesNOT_RUN',
        cases=cases, skips=[], scopedHistoricalProjections=assembly.projections,
        applicableScope='Current missing-glyph/font policy, invalid UI/protocol cases, ordinary three-scale Studio/native input conflicts and current causal instruments. No historical cause, actual all-observer-off path parity, cold-start, RSS, GPU, audio-endpoint or whole-round qualification claim.',
        officialAssemblerUnchanged=True, proposal=PROPOSAL)
    try:
        verify_review(report)
        report['rejectionControls'] = reject_controls(report)
    except Exception:
        report['reviewValidationError'] = traceback.format_exc()
    changed = [p for p, h in assembly.bindings.items() if original.digest(p) != h]
    failures = [c for c in cases if c['status'] != 'PASS']
    report.update(failures=failures, changedInputs=changed, hashes=assembly.bindings,
                  artifactHashes={str(p): original.digest(p) for p in out.iterdir() if p.is_file()})
    if failures or changed or report.get('reviewValidationError'): report['status'] = 'REVIEW_PREPARATION_FAIL'
    original.write(out / 'result.json', report)
    print(json.dumps(dict(status=report['status'], receipt=str(out / 'result.json'), bindings=len(assembly.bindings),
        failures=len(failures), changedInputs=len(changed), rejectionControls=len(report.get('rejectionControls', [])),
        reviewValidationError=report.get('reviewValidationError'))))
    return 0 if report['status'] == 'READY_FOR_OWNER_REVIEW_NOT_ACCEPTED' else 1

if __name__ == '__main__': raise SystemExit(main())
