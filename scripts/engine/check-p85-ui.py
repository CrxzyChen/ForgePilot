"""Assemble the four frozen P85-01 cases from executed, scope-checked evidence.

This command opens no windows. A partial report exits nonzero and cannot promote
the task. Original failed observations and unavailable coverage remain explicit.
"""
import copy
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / 'docs/testing/R16-P85-01-CASE-ASSEMBLY.json'
PLAN = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
RUNNER = dict(status='AVAILABLE', command='python -X utf8 scripts/engine/check-p85-ui.py')


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def task(plan):
    return next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-01')


def plan_registration(before, current):
    expected = copy.deepcopy(before)
    task(expected)['runner'] = RUNNER
    assert current == expected, 'Only the exact P85-01.runner registration may differ'


def vector(cases, ids, status='PASS'):
    assert len(ids) == len(set(ids)), 'Duplicate frozen case identity'
    assert [c['id'] for c in cases] == ids, 'Missing, duplicate or substituted executed case'
    assert all(c['status'] == status for c in cases), 'Failed or skipped executed case'


def dpi_matches(raw, dpi, studio=False):
    measured = raw.get('dpi')
    if measured is None and studio:
        measured = raw['cases'][0]['initial']['dpi']
    assert measured == dpi, 'Observed DPI differs'
    if not studio:
        assert raw['clientPhysical'] == [int(1280 * dpi), int(720 * dpi)], 'Wrong native viewport'


def wheel_matches(wheel, target):
    units = -target * 3
    # Preserve the original winit f32 line conversion, including the recorded
    # fractional12/24px offsets. Never relabel those as exact integer alignment.
    normalized = -struct.unpack('f', struct.pack('f', units / 120))[0] * 40
    assert wheel['target'] == target and wheel['win32Units'] == units
    assert wheel['normalizedLogicalDelta'] == normalized
    assert wheel['clampedTarget'] == max(0, min(4320, normalized))
    assert wheel['exactFrozenOffset'] == (normalized == target)


class Assembly:
    def __init__(self, out):
        self.out = out
        self.bindings = {}
        self.cache = {}
        self.projections = []
        self.config = self.read(CONFIG)
        self.receipts = self.config['receipts']
        self.old_plan = self.read(self.config['planBeforeRunner']['path'])
        self.bind(self.config['planBeforeRunner']['path'], self.config['planBeforeRunner']['sha256'])
        self.plan = self.read(PLAN)
        plan_registration(self.old_plan, self.plan)
        assert task(self.plan)['status'] == 'ACTIVE'
        assert [c['id'] for c in task(self.plan)['cases']] == self.config['caseIds']
        assert all(c['status'] == 'NOT_RUN' for c in task(self.plan)['cases'])
        assert task(self.plan)['evidence'] == []
        self.bind(__file__)

    def fullpath(self, path):
        return (ROOT / path).resolve()

    def sha(self, path):
        full = self.fullpath(path)
        if full not in self.cache:
            self.cache[full] = digest(full)
        return self.cache[full]

    def bind(self, path, expected=None):
        full = str(self.fullpath(path))
        actual = self.sha(path)
        assert expected is None or expected == actual, f'Changed evidence: {full}'
        assert full not in self.bindings or self.bindings[full] == actual, full
        self.bindings[full] = actual

    def read(self, path):
        self.bind(path)
        return json.loads(self.fullpath(path).read_text(encoding='utf8'))

    def closure(self, path, status='PASS', native=False):
        data = self.read(path)
        assert data['status'] == status, str(path)
        for field in ['failures', 'skips', 'changedInputs']:
            assert not data.get(field), f'{path}: {field}'
        for field in ['hashes', 'artifactHashes']:
            for source, old_hash in data.get(field, {}).items():
                full = self.fullpath(source)
                if full == PLAN.resolve() and old_hash != self.sha(source):
                    assert field == 'hashes' and old_hash == self.config['planBeforeRunner']['sha256']
                    self.bind(source)
                    self.projections.append(dict(receipt=str(path), file=source,
                        originalHash=old_hash, currentHash=self.sha(source),
                        scope='Exact administrative runner metadata delta; old full report remains historical.'))
                elif native and field == 'hashes' and self.sha(source) != old_hash:
                    relative = full.relative_to(ROOT).as_posix()
                    assert relative in self.config['nativeExternalHostChanges'], relative
                    self.bind(source)
                    self.projections.append(dict(receipt=str(path), file=relative,
                        originalHash=old_hash, currentHash=self.sha(source),
                        scope='External TS producer/Studio-host scope excluded. Same native binary/font and exact package verified separately.'))
                else:
                    self.bind(source, old_hash)
        return data

    def exact_package(self, item, old_gate):
        assert self.fullpath(item['originalGate']) == self.fullpath(old_gate)
        assert item['exactJsonAndBytes'] is True
        self.bind(item['originalPackage'], item['packageSha256'])
        self.bind(item['currentPackage'], item['packageSha256'])
        assert self.fullpath(item['originalPackage']).read_bytes() == self.fullpath(item['currentPackage']).read_bytes()
        self.bind('target/release/ai-game-player.exe', item['nativeBinarySha256'])

    def native(self, family):
        build = self.closure(self.receipts['nativeBuild'])
        assert build['version'] == 'engine-functional-evidence/1'
        self.bind('target/release/ai-game-player.exe', build['artifactHashes']['target/release/ai-game-player.exe'])
        self.bind('third-party/ai-game-sans-sc/AIGameSansSC.ttf')
        admission_name = 'inputReadmission' if family == 'nativeInputs' else 'sceneReadmission'
        admission = self.closure(self.receipts[admission_name])
        expected = ['current-compiler-exact-96DPI-input-package'] if family == 'nativeInputs' else [
            f'current-compiler-exact-scene-{dpi}-package' for dpi in ['100', '150', '200']]
        vector(admission['cases'], expected)
        result = []
        for index, (scale, path) in enumerate(self.receipts[family].items()):
            # Only input100 and the three scene packages have exact current
            # re-admission. Other input scales must retain their full producer
            # hashes; a future compiler edit cannot silently reuse their gates.
            gate = self.closure(path, native=family == 'nativeScenes' or scale == '1')
            ids = self.config['expectedNativeInputGateIds' if family == 'nativeInputs' else 'expectedNativeSceneGateIds']
            vector(gate['cases'], ids)
            if family == 'nativeScenes' or scale == '1':
                self.exact_package(admission['cases'][index if family == 'nativeScenes' else 0]['details'], path)
            package = next(p for p in gate['hashes'] if p.endswith('input.player.json' if family == 'nativeInputs' else 'scene.player.json'))
            payload = self.read(package)
            document = self.read(next(p for p in gate['hashes'] if p.replace('\\', '/').endswith('/ui/main.ui.json')))
            assert sum(n.get('parent') == 'list' for n in document['nodes']) == 200
            # Every original inner identity, including seven separately observed
            # wheel offsets and terminal resource assertions, must be present.
            inner = 0
            for number, case in enumerate(gate['cases']):
                raw = self.closure(case['details']['receipt'])
                dpi_matches(raw, float(scale))
                assert case['details']['dpi'] == float(scale)
                assert raw['cases'] == case['details']['cases'], 'Raw/parent assertions differ'
                if family == 'nativeInputs':
                    ids = self.config['expectedNativeInputCaseIds'] if number == 0 else self.config['expectedNativeWheelCaseIds']
                    vector(raw['cases'], ids)
                    if number:
                        offset = [0, 12, 24, 120, 4320, 10000, -24][number - 1]
                        wheel = raw['wheel']
                        wheel_matches(wheel, offset)
                    retired = raw['close']['close']['nativeUiRetirement']['after']
                    assert retired['closed'] is True and retired['focus'] is None
                    assert retired['paintNodes'] == 0
                    assert retired['glyphResidency'] == dict(entries=0, leasedEntries=0, payloadBytes=0)
                else:
                    ids = self.config['expectedNativeSceneCaseIds'] if number == 0 else ['target-image-failure-is-terminal-and-retires-original-owner']
                    vector(raw['cases'], ids)
                    if number:
                        assert raw['expectedFailureExit'] == 1
                        expected_failure = 'NATIVE_UI_IMAGE_CHANGED' if number == 1 else 'NATIVE_UI_IMAGE_MISSING'
                        assert raw['terminal']['failure'] == 'native simulation failed: ' + expected_failure
                inner += len(raw['cases'])
            result.append(dict(dpi=float(scale), gate=str(path), originalCases=inner,
                package=package, engineVersion=payload['engineVersion'],
                scope='Observed native function at recorded Win32 DPI; no complete performance/hardware qualification.'))
        return result

    def studio(self, families):
        journeys = self.closure(self.receipts['studioJourney'], 'CURRENT_EM_JOURNEYS_PASS_HISTORICAL_AUDIT_FAILURES_PRESERVED')
        result = []
        for family in families:
            parents = journeys['journeys'][family]
            assert len(parents) == 3
            for dpi, path in zip([1, 1.5, 2], parents):
                gate = self.closure(path)
                assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
                details = gate['cases'][0]['details']
                raw = self.closure(details['receipt'])
                vector(raw['cases'], self.config['expectedStudioCaseIds'][family])
                assert len(raw['cases']) == details['cases']
                dpi_matches(raw, dpi, studio=True)
                assert not raw['errors']
                warnings = raw.get('consoleErrors', [])
                expected_warning = ('Canvas2D: Multiple readback operations using getImageData are faster '
                    'with the willReadFrequently attribute set to true. See: '
                    'https://html.spec.whatwg.org/multipage/canvas.html#concept-canvas-will-read-frequently')
                assert all(w == dict(level=2, message=expected_warning) for w in warnings)
                result.append(dict(family=family, dpi=dpi, gate=path,
                    originalCases=len(raw['cases']), retainedReadbackWarnings=len(warnings),
                    scope='Full Workbench; Chromium DPR, synthetic addressed input.'))
        return result

    def metrics(self):
        studio = self.closure(self.receipts['studioMetrics'])
        vector(studio['cases'], self.config['expectedStudioMetricCaseIds'])
        raw_path = next(p for p in studio['artifactHashes'] if p.endswith('result.json'))
        raw = self.read(raw_path)
        rows = raw['em']['rows']
        assert len(rows) == 81 and raw['em']['failures'] == 0
        assert len({(r['dpi'], r['size'], r['align'], r['text']) for r in rows}) == 81
        native = self.closure(self.receipts['nativeMetrics'])
        vector(native['cases'], ['current-108-native-em-metrics-against-pinned-TTF',
            'all-108-height-normalized-control-rows-rejected',
            'current-dependency-identities-root-lock-and-ordinary-binary-preserved'])
        assert native['observations']['current']['failedRows'] == 0
        assert native['observations']['height-normalized']['failedRows'] == 108
        pixels = self.closure(self.receipts['pixelMetrology'])
        assert len(pixels['cases']) == 10 and all(c['status'] == 'PASS' for c in pixels['cases'])
        images = [c for c in pixels['cases'] if 'host' in c]
        assert {(c['host'], c['dpi']) for c in images} == {(h, d) for h in ['Studio', 'Player'] for d in [1, 1.5, 2]}
        assert len(images) == 6 and all(c['unclipped'] for c in images)
        assert all(max(c['errorsLogicalPixels']) <= 1 for c in images)
        return dict(studioRows=81, nativeRows=108, originalWindowImages=6,
            rejectedHeightNormalizedRows=108, studioResourceCases=12,
            scope='Current font geometry and bounded component resources; not30 reopen qualification.')

    def internal_negatives(self):
        script = ('import {verifiedRustRegression} from "./scripts/r10/architecture-rust-regression.ts";'
                  'const r=verifiedRustRegression();console.log(JSON.stringify({report:r.report,ignored:r.ignored.length}));')
        command = ['node', '--input-type=module', '-e', script]
        child = subprocess.run(command, cwd=ROOT, capture_output=True, text=True,
            encoding='utf8', timeout=45, creationflags=subprocess.CREATE_NO_WINDOW)
        write(self.out / 'rust-command.json', dict(command=command, exit=child.returncode,
            stdout=child.stdout, stderr=child.stderr))
        assert child.returncode == 0, child.stderr
        verified = json.loads(child.stdout)
        assert self.fullpath(verified['report']) == self.fullpath(self.receipts['rustRegression'])
        rust = self.closure(self.receipts['rustRegression'])
        assert len(rust['ignored']) == verified['ignored'] == 112
        units = [c for run in rust['runs'] for c in run['cases']]
        assert len(units) == 1001 and sum(c['status'] == 'ok' for c in units) == 889
        raw = ''
        for run in rust['runs']:
            assert run['exit'] == 0
            self.bind(run['log'])
            raw += self.fullpath(run['log']).read_text(encoding='utf8')
        for name in self.config['expectedInternalCaseIds']:
            assert sum(c['name'] == name and c['status'] == 'ok' for c in units) == 1
            assert len(re.findall(r'^test ' + re.escape(name) + r' \.\.\. ok$', raw, re.M)) == 1
        self.bind('scripts/r10/architecture-rust-regression.ts')
        seed = self.read(self.receipts['negativeSeed'])
        vector(seed['cases'][0]['details']['originalCases'], self.config['expectedInternalCaseIds'], 'ok')
        resources = []
        for name, path in self.receipts['fontResources'].items():
            gate = self.closure(path)
            vector(gate['cases'], self.config['expectedFontResourceCaseIds'][name])
            resources.append(dict(kind=name, cases=len(gate['cases']), gate=path))
        renderer = self.closure(self.receipts['studioReplacement'])
        vector(renderer['cases'], ['production-surface-source-text-replacement-pixels-cold-load-and-retirement'])
        render = self.closure(renderer['cases'][0]['details']['path'])
        assert [c['dpi'] for c in render['cases']] == [1, 1.5, 2]
        assert all(c['exactReplacementPixels'] and c['originalTextRetained'] and c['unchangedFrameReused'] for c in render['cases'])
        assert render['staleFont'] == 'NATIVE_UI_FONT_CHANGED'
        return dict(originalExecutedInternalCases=58, ignoredUnaccepted=112,
            resources=resources, currentLogicalReplacementScales=[1, 1.5, 2],
            sourceScope='Original58 identities matched raw current Rust logs; old whole negative aggregate remains historical.')

    def retained_failures(self):
        result = []
        for name, expected in [('uiOptionFailure', 2), ('startupFailure', 1)]:
            report = self.read(self.receipts[name])
            assert report['status'] == 'FAIL' and len(report['failures']) == expected
            assert sum(c['status'] == 'FAIL' for c in report['cases']) == expected
            assert not report['skips'] and not report['changedInputs']
            for path, sha in report.get('artifactHashes', {}).items():
                self.bind(path, sha)
            result.append(dict(receipt=self.receipts[name],
                failedCases=[c['id'] for c in report['cases'] if c['status'] == 'FAIL'],
                resolution='UNEXPLAINED; later PASS and font-unit repair do not establish a fix.'))
        return result

    def resource_gap(self):
        supplement = self.config['resourceEvidenceSupplement']
        for source in supplement['previousSources']:
            self.bind(source['snapshot'], source['sha256'])
        previous = self.read(supplement['previousFormal'])
        assert previous['status'] == 'FAIL'
        current = self.closure(self.receipts['currentStudioResourceAudit'])
        assert current['full'] is True and current['qualification'] == 'NOT_RUN'
        vector(current['cases'], [
            'original-control-workload-counter-and-source-scope',
            'counter-assessor-rejection-controls',
            'observer-original-return-error-promise-and-bounded-recording',
            'current-nine-warm-thirty-measured-original-workload-and-resources'])
        assert current['cases'][1]['details']['rejected'] == 18
        assert len(current['cases'][2]['details']['controls']) == 4
        observed = current['cases'][3]['details']['observation']
        coverage = current['cases'][3]['details']['coverage']
        assert observed['status'] == 'PASS' and not observed['controlOnly']
        assert observed['cycles'] == 39 and observed['measuredCycles'] == 30
        assert observed['totals']['surfaceRetirements'] == observed['totals']['resourceRetirements'] == 39
        assert coverage['exactPublicationApplicationCoverage'] and len(coverage['perCycle']) == 39
        assert sum(coverage['perCycle']) == observed['totals']['applications'] == observed['totals']['nativePublications']
        native_supplement = self.config['nativeResourceEvidenceSupplement']
        for source in native_supplement['previousSources']:
            self.bind(source['snapshot'], source['sha256'])
        previous_native_gap = self.read(native_supplement['previousFormal'])
        assert [c['status'] for c in previous_native_gap['cases']] == ['PASS', 'FAIL', 'PASS', 'FAIL']
        direct = self.closure(self.receipts['currentNativeResourceAudit'])
        assert direct['full'] is True and direct['qualification'] == 'NOT_RUN'
        vector(direct['cases'], [
            'original-three-cycle-reference-and-isolated-native-measurement-control',
            'native-resource-assessor-rejection-controls',
            'current-native-thirty-cycle-original-workload-and-all-present-resource-coverage'])
        assert direct['cases'][1]['details']['rejected'] == 25
        control = direct['cases'][0]['details']
        assert control['controlOnly'] and control['comparison']['semanticRetirementsExact'] and control['comparison']['staticPixelsExact']
        native_observed = direct['cases'][2]['details']['observation']
        native_coverage = direct['cases'][2]['details']['coverage']
        assert direct['cases'][2]['details']['controlOnly'] is False
        assert native_observed['status'] == 'PASS' and native_observed['cycles'] == 30
        assert native_observed['frames'] == 3600 and native_observed['audioPairs'] == 960 and native_observed['retirements'] == 30
        assert native_observed['allFrameCoverage'] and native_coverage['exactRawPresentCoverage']
        assert native_coverage['presentedFrames'] == native_observed['presentedFrames']
        assert native_coverage['liveResourceFrames'] == native_observed['liveResourceFrames']
        assert native_coverage['idleResourceFrames'] == native_observed['idleResourceFrames']
        assert len(native_coverage['perCycle']) == 30 and sum(c['captures'] for c in native_coverage['perCycle']) == 3600
        assert sum(c['committedTicks'] for c in native_coverage['perCycle']) == native_observed['committedTicks']
        native = self.closure(self.receipts['nativeResourceApplicability'])
        assert len(native['cases']) == 11 and all(c['status'] == 'PASS' for c in native['cases'])
        groups = native['groups']
        assert sum(g['originalMeasuredCases'][0]['details']['sameParentCycles'] for name, g in groups.items() if name.startswith('lifecycle')) == 180
        matrix = self.closure(self.receipts['studioLifecycleMatrix'], 'THREE_SAMPLED_LIFECYCLE_WINDOWS_PASS_TREND_REVIEW_REQUIRED')
        assert len(matrix['repetitions']) == 3
        drifts = []
        for repetition in matrix['repetitions']:
            assert repetition['warmup'] == 9 and repetition['measured'] == 30
            gate = self.read(repetition['gate'])
            source = 'studio/electron/renderer/native-ui-glyph-cache-v2.ts'
            old = next(v for p, v in gate['hashes'].items() if self.fullpath(p) == self.fullpath(source))
            assert old != self.sha(source), 'Reassess applicability if lifecycle source now matches'
            drifts.append(dict(gate=repetition['gate'], source=source,
                originalHash=old, currentHash=self.sha(source),
                scope='Historical full lifecycle closure retained; separate current font-unit UI resource observation audited.'))
        return dict(nativeRecordedCycles=180, studioRecordedMeasuredCycles=90,
            historicalStudioSourceDrift=drifts,
            currentStudioResourceAudit=self.receipts['currentStudioResourceAudit'],
            currentStudio=observed,
            currentNativeResourceAudit=self.receipts['currentNativeResourceAudit'],
            currentNative=native_observed, currentNativeCoverage=native_coverage,
            nativeMeasurementScope='Actual144DPI direct present-boundary scalar counters in isolated source-equivalent Player. Existing unchanged96/192DPI lifecycle/glyph scopes remain separately recorded; no blanket measurement/default-path parity or historical C2 resolution.',
            missing=[],
            limits='Current component quota/retirement and ordinary journeys provide narrower evidence. FullGPU and distinct audio endpoints are later cases; uncalibratedRSS trend is not a substitute UI gate.')


def self_test(out):
    """Adversarial admission controls: prevent plausible-looking false passes."""
    ids = ['a', 'b']
    valid = [dict(id=i, status='PASS') for i in ids]
    controls = []
    def rejects(name, fn):
        try:
            fn()
        except (AssertionError, KeyError):
            controls.append(dict(id=name, status='PASS'))
            return
        raise AssertionError('False PASS admitted: ' + name)
    vector(valid, ids)
    rejects('missing-inner-case', lambda: vector(valid[:1], ids))
    rejects('duplicate-inner-case', lambda: vector([valid[0], valid[0]], ids))
    rejects('substituted-inner-case', lambda: vector([valid[0], dict(id='c', status='PASS')], ids))
    for status in ['FAIL', 'SKIP', 'NOT_RUN']:
        rejects('reject-' + status, lambda status=status: vector([valid[0], dict(id='b', status=status)], ids))
    rejects('wrong-observed-DPI', lambda: dpi_matches(dict(dpi=2, clientPhysical=[1920, 1080]), 1.5))
    rejects('wrong-native-viewport', lambda: dpi_matches(dict(dpi=1.5, clientPhysical=[1280, 720]), 1.5))
    wheel = dict(target=12, win32Units=-36, normalizedLogicalDelta=12.000000476837158,
        clampedTarget=12.000000476837158, exactFrozenOffset=False)
    wheel_matches(wheel, 12)
    for key, bad in [('win32Units', -35), ('normalizedLogicalDelta', 12),
                     ('clampedTarget', 12), ('exactFrozenOffset', True)]:
        changed = {**wheel, key: bad}
        rejects('wrong-wheel-' + key, lambda changed=changed: wheel_matches(changed, 12))
    before = dict(rounds=[dict(tasks=[dict(id='P85-01', runner=dict(status='NOT_IMPLEMENTED', command=None), dependsOn=['P84-02'])])], accepted=32)
    current = copy.deepcopy(before); task(current)['runner'] = RUNNER
    plan_registration(before, current)
    for name, edit in [('acceptance-count-change', lambda p: p.update(accepted=33)),
                       ('dependency-rewrite', lambda p: task(p).update(dependsOn=[])),
                       ('different-runner-command', lambda p: task(p).update(runner=dict(status='AVAILABLE', command='fabricated')) )]:
        changed = copy.deepcopy(current); edit(changed)
        rejects(name, lambda changed=changed: plan_registration(before, changed))
    # Exercise the same binding and closure policy against real temporary files.
    probe = Assembly.__new__(Assembly)
    probe.out, probe.bindings, probe.cache, probe.projections = out, {}, {}, []
    probe.config = dict(nativeExternalHostChanges=['studio/compiler/native-ui-font-v2.ts'])
    fixture = out / 'binding-control.json'; write(fixture, dict(value=1))
    probe.bind(fixture)
    rejects('mismatched-fixture-binary-or-artifact-digest', lambda: probe.bind(fixture, '0' * 64))
    gate = out / 'closure-control.json'
    write(gate, dict(status='PASS', hashes={str(fixture): '0' * 64}, artifactHashes={}))
    rejects('unknown-native-or-observer-drift', lambda: probe.closure(gate, native=True))
    write(gate, dict(status='PASS', hashes={}, artifactHashes={str(fixture): '0' * 64}))
    probe.cache.pop(gate.resolve(), None)
    probe.bindings.pop(str(gate.resolve()), None)
    rejects('changed-raw-artifact', lambda: probe.closure(gate, native=True))
    write(out / 'self-test.json', dict(status='PASS', cases=controls, positiveControls=4))
    return controls


def main():
    base = ROOT / 'artifacts/engine-functional/R16/P85-01'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    if sys.argv[1:] == ['--self-test']:
        controls = self_test(out)
        print(json.dumps(dict(status='PASS', controls=len(controls), path=str(out / 'self-test.json'))))
        return 0
    assert not sys.argv[1:], 'Unknown argument'
    assembly, preflight_error = None, None
    try:
        assembly = Assembly(out)
        self_test(out)
    except Exception:
        preflight_error = traceback.format_exc()
    cases = []
    def case(identifier, observe, incomplete=None):
        item = dict(id=identifier, status='FAIL')
        try:
            assert not preflight_error, preflight_error
            item['details'] = observe()
            if incomplete:
                item['error'] = incomplete
                item['coverageStatus'] = 'INCOMPLETE'
            else:
                item['status'] = 'PASS'
        except Exception:
            item['error'] = traceback.format_exc()
        cases.append(item)
        write(out / (identifier + '.json'), item)
        print(identifier + ': ' + item['status'], flush=True)
    case('P85-01-C1', lambda: dict(studio=assembly.studio(['input']),
        native=assembly.native('nativeInputs'), font=assembly.metrics()))
    case('P85-01-C2', lambda: dict(supporting=assembly.internal_negatives(),
        retainedFailures=assembly.retained_failures()),
        'Unexplained ordinary focus/geometry and freshStudio startup failures remain unresolved.')
    case('P85-01-C3', lambda: dict(studio=assembly.studio(['input', 'scenes', 'source']),
        native=assembly.native('nativeScenes'), font=assembly.metrics()))
    case('P85-01-C4', lambda: dict(component=assembly.metrics(), resources=assembly.resource_gap()))
    changed = []
    if assembly:
        changed = [p for p, old in assembly.bindings.items() if digest(p) != old]
    report = dict(version='engine-functional-evidence/1', plan='engine-functional-r11-r18/1',
        round='R16', identity='r16-game-ui-audio/1', task='P85-01',
        scope='FOUR_FROZEN_UI_CASES_WITH_EXPLICIT_REUSED_SCOPE_AND_RETAINED_FAILURES',
        status='PASS' if all(c['status'] == 'PASS' for c in cases) and not changed else 'FAIL',
        cases=cases, failures=[c for c in cases if c['status'] != 'PASS'], skips=[],
        changedInputs=changed, hashes=assembly.bindings if assembly else {}, sourceSnapshots={},
        artifactHashes={str(p): digest(p) for p in out.iterdir() if p.is_file()},
        command=['python', '-X', 'utf8', 'scripts/engine/check-p85-ui.py'],
        versions=dict(python=sys.version), qualification='NOT_RUN',
        scopedHistoricalProjections=assembly.projections if assembly else [],
        formalProgress='32/48;R16accepted2/6;P85-01ACTIVE;formalPlanCasesNOT_RUN')
    write(out / 'result.json', report)
    print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'],
        cases=[dict(id=c['id'], status=c['status']) for c in cases], bindings=len(report['hashes']), changedInputs=len(changed))))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
