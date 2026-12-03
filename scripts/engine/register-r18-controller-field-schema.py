"""Register exact native parity and bounded schema reuse, not latency qualification."""
import hashlib
import json
from pathlib import Path
import re
import statistics
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


base = Path('artifacts/engine-functional/r18-controller-field-schema/baseline-tL11Kz')
before_path, after_path = base / 'frozen.json', Path('artifacts/engine-functional/r18-controller-field-schema/candidate-6JtVew/result.json')
before, after = read(before_path), read(after_path)
assert sha(before_path) == '1d6024219d3a55728d72ee036d8c328f53e80d329d0b888ee55bdc979ca7b3c9'
assert sha(after_path) == '3976064349b7e2b51a98b0ce7d6dbe1d900921a810b9675ea9c2a90661f6a24c'
source = Path(before['source']['path'])
original = Path(before['source']['snapshot']).read_text(encoding='utf-8')
assert sha(before['source']['snapshot']) == before['source']['sha256']
expected = original
edits = [
    ('    pub(super) bindings: BTreeMap<String, ControllerBinding>,\n}',
     '    pub(super) bindings: BTreeMap<String, ControllerBinding>,\n    // The admitted source owns a bounded schema (18 fixed fields + <=8 aliases).\n    // Reuse names only; every decoded value still receives full validation.\n    state_fields: BTreeSet<String>,\n}'),
    ('        Ok(Self {\n            program,\n            aliases: source.aliases,\n            bindings,\n        })',
     '        let mut state_fields: BTreeSet<String> = FIELDS.iter().map(|f| (*f).into()).collect();\n        state_fields.extend(source.aliases.values().map(|a| format!("p_{a}")));\n        Ok(Self {\n            program,\n            aliases: source.aliases,\n            bindings,\n            state_fields,\n        })'),
    ('        let mut expected: BTreeSet<String> = FIELDS.iter().map(|f| (*f).into()).collect();\n        expected.extend(self.aliases.values().map(|a| format!("p_{a}")));\n        if fields.keys().cloned().collect::<BTreeSet<_>>() != expected {',
     '        if fields.len() != self.state_fields.len()\n            || self.state_fields.iter().any(|name| !fields.contains_key(name))\n        {'),
]
for old, new in edits:
    assert expected.count(old) == 1
    expected = expected.replace(old, new)
assert source.read_text(encoding='utf-8') == expected
for run in [before, after]:
    for p, h in run['bindings'].items():
        if run is before and Path(p).resolve() == source.resolve():
            assert h == before['source']['sha256']
        else:
            assert sha(p) == h, p
    assert sha(run['raw']['path']) == run['raw']['sha256']
    assert run['normalCloses'] == 3 and len(run['rows']) == 3
    for row in run['rows']:
        assert row['status'] == 'PASS' and row['closed']
        assert len(row['poses']) == len(row['actorHashes']) == 145
        assert len(row['advances']) == 144
        assert row['actorHashes'] == before['rows'][0]['actorHashes']

test_path = Path('crates/engine-runtime/src/native_program/animation_controller_tests.rs').resolve()
test = test_path.read_text(encoding='utf-8')
start = test.index('#[test]\nfn animation_controller_admitted_field_schema_')
end = test.index('#[test]\nfn animation_controller_thirty_two_guest_', start)
old_tests = test[:start] + test[end:]
old_build = read(before['release']['path'])
assert hashlib.sha256(old_tests.encode()).hexdigest() == old_build['sourceHashes'][str(test_path)]
log = (base / 'candidate-animation-tests-v2.txt').read_text(encoding='utf-8')
assert read(base / 'candidate-animation-tests-v2-exit.json')['exitCode'] == 0
cases = re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$', log, re.M)
assert len(cases) == 48 and all(status == 'ok' for _, status in cases)
assert '48 passed; 0 failed; 0 ignored; 0 measured; 190 filtered out' in log
first = re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$', (base / 'candidate-animation-tests.txt').read_text(encoding='utf-8'), re.M)
assert {name for name, _ in first} == {name for name, _ in cases}
assert sum(status == 'FAILED' for _, status in first) == 1
admission_path = Path('artifacts/engine-functional/R18/current-release-sdk-admission/run-FmCxQz/result.json')
admission = read(admission_path)
assert admission['status'] == 'PASS' and len(admission['cases']) == 3
assert not admission['failures'] and not admission['skips'] and not admission['changedInputs']
for p, h in {**admission['hashes'], **admission['artifactHashes']}.items():
    assert sha(p) == h, p
for case in admission['cases']:
    assert case['status'] == 'PASS'
    d = case['details']
    assert d['ticksPerPath'] == 144 and d['paths'] == 2
    assert d['normalPlayerExit'] and d['nativeOwnerRetired'] and d['sourceUnavailablePortable']
guard_path = Path('artifacts/r10-architecture/P68-01/run-8PmP6b/result.json')
guard = read(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
assert all(c['status'] == 'PASS' for c in guard['cases'])
reviewed_build_path = Path('artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json')
reviewed_build = read(reviewed_build_path)
for p, h in {**reviewed_build['sourceHashes'], **reviewed_build['protectedHashes']}.items():
    assert sha(p) == h, p
for item in reviewed_build['executables']:
    assert sha(item['path']) == item['sha256']
out = Path(tempfile.mkdtemp(prefix='verified-', dir=base.parent)).resolve()
(out / 'controllers.rs').write_bytes(source.read_bytes())
(out / 'animation_controller_tests.rs').write_bytes(test_path.read_bytes())
(out / 'original-animation_controller_tests.rs').write_text(old_tests, encoding='utf-8')
record = {
    'identity': 'r18-controller-field-schema-registration/1', 'status': 'VERIFIED_FUNCTIONAL_AND_BOUNDED_SCHEMA_REUSE',
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalProgress': '33/48',
    'originalCasesCompletedByRecord': [], 'source': ref(source), 'sourceSnapshot': ref(out / 'controllers.rs'),
    'baseline': ref(before_path), 'candidate': ref(after_path), 'reviewedReleaseBuild': ref(reviewed_build_path),
    'runtimeAndPlayerAdmission': ref(admission_path), 'architectureGuard': ref(guard_path),
    'tests': {'result': ref(base / 'candidate-animation-tests-v2.txt'), 'exit': ref(base / 'candidate-animation-tests-v2-exit.json'),
              'cases': cases, 'passed': 48, 'failed': 0, 'ignored': 0, 'filteredOutsideAnimationScope': 190,
              'original47TestIdentitiesAndAssertionsPreserved': True, 'recoveredOriginalSource': ref(out / 'original-animation_controller_tests.rs'),
              'newControls': '19 required fields individually missing or same-count replaced (38 rejections at controller gate); source alias rebinding and independent original admission.'},
    'preservedTestFailure': {'result': ref(base / 'candidate-animation-tests.txt'),
                             'cause': 'New fixture was first rejected by public component schema (SDK_SCHEMA_INVALID) before controller schema. Corrected all component instances and test-only registry shape; original rejection conditions unchanged.'},
    'work': {'before': 'Build expected field-name BTreeSet and clone actual field names into a second BTreeSet on every controller decode.',
             'after': 'One immutable expected schema per admitted driver; count plus addressed key checks on every decode. Value checks unchanged.',
             'capacity': '18 fixed fields plus at most8 admitted aliases; at most26 names. Driver/source replacement retires schema.'},
    'poseParity': {'repetitionsPerBuild': 3, 'snapshotsPerRepetition': 145, 'actors': 32, 'exactActorValueHashes': True},
    'timing': {'baseline': before['summary'], 'candidate': after['summary'],
               'medianOfPoseMediansBeforeMs': statistics.median(r['pose']['p50Ms'] for r in before['summary']),
               'medianOfPoseMediansAfterMs': statistics.median(r['pose']['p50Ms'] for r in after['summary']),
               'conclusion': 'Small difference only; no significant latency improvement or resolution of pose-refresh bottleneck established.'},
    'scope': 'Production native controller decoder only; no world observation/borrow API, SDK/protocol, committed Tick, failed-session or rollback change. New private Release runtime and Player admitted on all three presets,144Ticks/path,all components. Current Studio actual-window path has not yet been refreshed to these native bytes.',
    'sourceApplicability': reviewed_build['currentSourceApplicability'],
}
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
entry = {**ref(path), 'status': record['status'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
         'scope': record['scope'], 'latencyConclusion': record['timing']['conclusion']}
next_action = 'Controller field-schema reuse verified, but direct pose request remains about4.8-4.9ms. Freeze bounded native-stage attribution for committed-state decoding,pose sampling,wire serialization and compression before further native changes. Preserve raw-value parity and all rejection/session semantics. Do not repeat whole duration/RSS matrices or resume deferred devices. Ordinary Studio candidate-binary applicability still needs targeted refresh.'
queue_path = Path('docs/testing/ENGINE-DELIVERY-QUEUE-v1.json')
queue = read(queue_path)
queue['currentControllerFieldSchemaFix'] = entry
for item in queue['queue'][:2]:
    item['firstAction'] = next_action
queue['deliveryClosure']['executionPriority'][0]['current'] = 'Mixed mesh reuse,private MessagePort ownership and bounded controller schema reuse implemented. Last native change preserves full pose/three-preset component parity but has no established significant latency benefit; continue native pose stage attribution.'
queue_path.write_text(json.dumps(queue, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json')
status = read(status_path)
status['currentControllerFieldSchemaFix'] = entry
status['currentSourceApplicabilityDelta']['nativeControllerSchema'] = {'evidence': ref(path), 'source': ref(source), 'reviewedBuild': ref(reviewed_build_path), 'wholeCurrentDeliveryMatrixReassembled': False, 'newFormalAcceptance': False}
status['currentOriginalCriteriaSummary']['sourceApplicability'] = '14 criteria retain their recorded revisions. Projection,MessagePort ownership and native controller schema changes have explicitly scoped regressions; new Release binaries have three-preset native/Player component parity. Current Studio window and whole numerical qualification remain separate.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'record': ref(path), 'nativeTests': 48, 'admissionPresets': 3, 'formalProgress': '33/48'}))
