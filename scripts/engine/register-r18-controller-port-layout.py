"""Register private controller layout transport; preserve formal case states."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-controller-port-layout'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


bindings = {}


def ref(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return {'path': str(path), 'sha256': bindings[str(path)]}


evidence = {}
for name, path, count in [
    ('unit', 'artifacts/engine-functional/R18/controller-port-layout/run-u7AFGL/result.json', 5),
    ('electron', 'artifacts/engine-functional/R18/controller-port-layout-electron/run-BD1PaU/result.json', 2),
    ('originalPortOwner', 'artifacts/engine-functional/R16/runtime-port-owner/run-XCs9wh/result.json', 4),
    ('originalNumberWire', 'artifacts/engine-functional/R15/studio-controller-number-wire/run-geHm3i/result.json', 3),
    ('originalPrivateOwnership', 'artifacts/engine-functional/R18/renderer-controller-transfer/run-qKkahX/result.json', 4),
    ('dependencyGuard', 'artifacts/r10-architecture/P68-01/run-ngmexu/result.json', 4),
]:
    report = read(ROOT / path)
    assert report['status'] == 'PASS' and len(report['cases']) == count
    assert report['failures'] == report['skips'] == [] and not report.get('changedInputs', [])
    assert all(c['status'] == 'PASS' for c in report['cases'])
    for p, digest in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(p) == digest, p
        ref(p)
    evidence[name] = ref(path)

baseline_path = ROOT / 'artifacts/engine-functional/R18/controller-port-layout-before/run-3xtXGM/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and '32 !== 0' in baseline['cases'][0]['error']
for name, path in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / path) == baseline['hashes'][name]
electron_path = BASE / 'electron/run-KXLYEg/result.json'
electron = read(electron_path)
assert electron['status'] == 'PASS' and len(electron['cases']) == 16 and not electron['owner']['active']
assert all(c['status'] == 'PASS' for c in electron['cases'])
assert electron['cases'][1]['details']['actualCompressedDeliveries'] >= 1
assert electron['cases'][2]['details']['actualCompressedDeliveries'] >= 2
observations_path = BASE / 'checks-3NI0GA/observations.json'
observations = read(observations_path)
assert len(observations) == 10
assert all(r['actors'] == 32 and r['numericBytes'] == 224256 and r['repeatedActorLabels'] == 0 for r in observations[:6])
failed_path = ROOT / 'artifacts/engine-functional/R18/controller-port-layout/run-lksgZD/result.json'
failed = read(failed_path)
executed_check = BASE / 'checks-75pIoQ/executed-check.mjs'
assert sha(executed_check) == failed['hashes'][str(ROOT / 'scripts/engine/check-r18-controller-port-layout.mjs')]
assert failed['status'] == 'FAIL' and len(failed['failures']) == 1
assert 'Invalid committed animation pose' in failed['cases'][-1]['error']

out = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))
epochs = []
for i, name in enumerate(['studio/presentation/native-controller-wire.ts', 'studio/resource-validation/native-controller-render.ts',
    'studio/electron/runtime-publication-port-owner.ts', 'studio/electron/renderer/runtime-publication-port.ts',
    'studio/electron/runtime-controller-port-layout.ts']):
    source = ROOT / name
    snapshot = out / f'current-{i}.ts'
    snapshot.write_bytes(source.read_bytes())
    before = baseline_path.parent / baseline['sourceSnapshots'][name] if name in baseline['sourceSnapshots'] else None
    epochs.append({'path': name, 'before': ref(before) if before else {'status': 'ABSENT'},
                   'after': ref(snapshot), 'currentSha256': sha(source)})
protected = {name: sha(ROOT / name) for name in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    'studio/electron/main.ts', 'studio/electron/preload.ts', 'studio/electron/contracts.ts',
    'studio/workspace/native-runtime-publication.ts', 'studio/workspace/native-runtime-controller-transport.ts']}
ref(__file__)
next_action = ('Private port layout transport is implemented and verified. Repeated actor labels are absent while every numeric lane and original admission remain. '
               'Legacy duplicate IPC remains because asynchronous demand toggles would change synchronous subscription behavior. '
               'Continue the remaining native/UI delivery and memory qualification work; the27.5ms diagnostic predates this transport repair and is not an after-fix measurement. '
               'Do not rerun unchanged long-duration or18window matrices.')
record = {
    'identity': 'r18-controller-port-layout-review/1', 'status': 'PASS_PRIVATE_PORT_LAYOUT_WORK_VALUES_AND_LIFECYCLE',
    'originalCases': ['P91-01-C3', 'P91-02-C1', 'P92-01-C4'],
    'baseline': ref(baseline_path), 'evidence': evidence, 'electron': ref(electron_path),
    'observations': ref(observations_path), 'sourceEpochs': epochs,
    'summary': {'newUnitCases': 5, 'newElectronGateCases': 2, 'preservedRealElectronAssertions': 15,
                'additionalMalformedFullElectronAssertions': 1, 'originalRegressionCases': 11, 'dependencyGuardCases': 4, 'snapshots': 6, 'actorsPerSnapshot': 32,
                'repeatedActorLabelFieldsBefore': 32, 'repeatedActorLabelFieldsAfter': 0,
                'originalActorMetadataCodeUnits': observations[0]['fullActorMetadataCodeUnits'],
                'numericBytesPerFullPacketUnchanged': 224256, 'maximumLayoutsPerEndpoint': 1,
                'maximumLogicalBytesPerEndpoint': 262144, 'malformedReuseControls': 12,
                'formalProgress': '33/48', 'r17ScopedCriteria': 21, 'r18ScopedCriteria': 17},
    'verification': {'typecheck': {'exitCode': 0, 'terminalChunk': '770e3e'},
                     'productLint': {'exitCode': 0, 'unchangedFilesTerminalChunk': 'ba8452', 'changedCodecTerminalChunk': '29a23d'},
                     'probeLint': {'exitCode': 0, 'terminalChunks': ['29a23d', '40c7b1']}},
    'preservedHarnessFailures': [
        {'report': ref(failed_path), 'executedSource': ref(executed_check),
         'reason': 'Oversize test initially appended120characters to already-long IDs, exceeding the original160character validity bound. Corrected to valid150character IDs; the layout still exceeds capacity and must use full transport.'},
        {'executedSource': ref(BASE / 'electron-driver-j9KvQU/check.ts'),
         'generator': ref(BASE / 'electron-driver-j9KvQU/executed-generator.mjs'), 'terminalChunk': '5e8a9e',
         'reason': 'Generator rewrote imports inside build strings, causing TypeScript syntax failure before any Electron execution. Restricted relocation to top-level module imports; all original assertions retained.'},
        {'executedSource': ref(BASE / 'generator-marker-failure-281b3f.mjs'), 'terminalChunk': '281b3f',
         'reason': 'Additional malformed-full test injection initially omitted the qualification field from its exact source marker. Generation stopped before Electron execution; corrected marker preserves all original fields.'}],
    'supersededReview': {'report': ref(BASE / 'review-0kpzabns/record.json'),
        'executedRegistrar': ref(BASE / 'review-0kpzabns/executed-register.py'),
        'reason': 'Final review additionally preserves malformed original full-delivery refresh behavior. Earlier source epoch is retained, not current admission.'},
    'limits': ['Private transport work/semantic qualification only; no current full-frame,60Hz,GPU,input or memory-trend acceptance.',
               'One metadata baseline per endpoint; logical capacity is not RSS or GC latency. Numeric buffers are not retained by either layout owner.',
               'No legacy observer suppression or API change. All numeric and semantic validations remain, including failed-frame refresh.',
               'Real Electron uses the production broker/preload/renderer subscription with actual native fixture packets. It is not a new ordinary Workbench duration or render benchmark.',
               'Previous full Workbench observations retain their prior source epoch; this repair does not silently re-admit them.'],
    'nextAction': next_action, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
record_path = out / 'record.json'
write(record_path, record)
entry = {'path': str(record_path), 'sha256': sha(record_path), 'status': record['status'], 'summary': record['summary'],
         'qualification': 'NOT_RUN', 'formalAdmission': False}
changes = []
for name in ['docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json',
             'docs/testing/R18-CURRENT-DELIVERY-MATRIX.json', 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json']:
    path = ROOT / name
    before = out / path.name
    before.write_bytes(path.read_bytes())
    value = read(path)
    value['currentControllerPortLayout'] = entry
    if name.endswith('ENGINE-DELIVERY-QUEUE-v1.json'):
        value['deliveryFocus']['currentControllerPortLayout'] = entry
        value['deliveryFocus']['nextAction'] = next_action
        value['deliveryFocus']['newProductImplementationThisReview'] = True
    write(path, value)
    changes.append({'path': str(path), 'before': {'path': str(before), 'sha256': sha(before)}, 'afterSha256': sha(path)})
prior, current = read(changes[0]['before']['path']), read(changes[0]['path'])
assert prior['originalCases'] == current['originalCases']
assert prior['currentOriginalCriteriaSummary'] == current['currentOriginalCriteriaSummary']
assert current['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
doc = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
before = out / doc.name
before.write_bytes(doc.read_bytes())
heading, rest = doc.read_text(encoding='utf-8').split('\n\n', 1)
note = ('2026-10-17 专用端口控制器元数据复用：完整首包与布局变化仍发送原包；稳定布局以明确基线序号复用，重建后逐帧执行原完整校验。'
        '6份32角色快照的重复骨骼字段组32→0，每包224256字节姿态数值完整保留；每端单份元数据逻辑容量≤256KiB，超限回退完整包。'
        '5项新单测、真实Electron两项门禁（保留15项原始断言，另加畸形原包刷新检查并确认压缩消息）、11项原回归、4项依赖守卫和类型/lint通过。'
        '未更改旧订阅通道，未宣称整帧、内存趋势或60Hz资格。正式33/48、R18范围17/24不变。'
        f'见[控制器端口布局核验](../../{record_path.relative_to(ROOT).as_posix()})。')
doc.write_text(heading + '\n\n' + note + '\n\n' + rest, encoding='utf-8')
changes.append({'path': str(doc), 'before': {'path': str(before), 'sha256': sha(before)}, 'afterSha256': sha(doc)})
for name, digest in protected.items():
    assert sha(ROOT / name) == digest, name
for path, digest in bindings.items():
    assert sha(path) == digest, path
write(out / 'registration.json', {'status': 'PASS', 'review': entry, 'changes': changes, 'protected': protected,
    'boundFiles': len(bindings), 'originalCasesUnchanged': 24, 'formalProgress': '33/48', 'qualification': 'NOT_RUN'})
print(json.dumps({'review': str(record_path), 'registration': str(out / 'registration.json'), 'boundFiles': len(bindings)}))
