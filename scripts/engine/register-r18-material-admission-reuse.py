"""Register the bounded material-work repair, without promoting qualification."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


bindings = {}


def ref(p):
    p = (ROOT / p).resolve()
    bindings[str(p)] = sha(p)
    return {'path': str(p), 'sha256': bindings[str(p)]}


reports = [
    ('unit', 'artifacts/engine-functional/R18/material-admission-reuse/run-D7Rckf/result.json', 3),
    ('viewport', 'artifacts/engine-functional/R18/material-admission-viewport/run-cBZpEL/result.json', 1),
    ('privateReceiver', 'artifacts/engine-functional/R18/renderer-controller-transfer/run-gfCK92/result.json', 4),
    ('immutableTransport', 'artifacts/engine-functional/R15/studio-immutable-transport/run-GpuoL2/result.json', 2),
    ('dependencyGuard', 'artifacts/r10-architecture/P68-01/run-K6Y4Q5/result.json', 4),
]
evidence = {}
for name, path, count in reports:
    report = read(ROOT / path)
    assert report['status'] == 'PASS' and len(report['cases']) == count
    assert report['failures'] == report['skips'] == []
    assert all(c['status'] == 'PASS' for c in report['cases'])
    if 'changedInputs' in report:
        assert report['changedInputs'] == []
    for p, digest in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(p) == digest, p
        ref(p)
    evidence[name] = ref(path)
baseline_path = ROOT / 'artifacts/engine-functional/R18/material-admission-reuse-before/run-2Trtp8/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and '672 !== 0' in baseline['cases'][0]['error']
for p, relative in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / relative) == baseline['hashes'][p]
comparison_path = ROOT / 'artifacts/engine-functional/r18-material-admission-reuse/viewport-fxg62W/comparison.json'
comparison = read(comparison_path)
assert [r['warmMaterialValidations'] for r in comparison['reports']] == [1344, 0]
assert comparison['pixelPairs'] == 4 and comparison['devicePixelPairs'] == 2
assert all(r['deviceRecovered'] and r['retiredGlObjects'] == 0 for r in comparison['reports'])
out = Path(tempfile.mkdtemp(prefix='review-', dir=ROOT / 'artifacts/engine-functional/r18-material-admission-reuse'))
source_epochs = []
for index, name in enumerate(['studio/workspace/native-runtime-publication.ts',
                              'studio/electron/renderer/webgl3d-renderer.ts',
                              'studio/electron/renderer/studio-material-admission.ts']):
    source = ROOT / name
    snapshot = out / f'current-{index}.ts'
    snapshot.write_bytes(source.read_bytes())
    before = baseline_path.parent / baseline['sourceSnapshots'][name] if name in baseline['sourceSnapshots'] else None
    if name.endswith('webgl3d-renderer.ts'):
        original = before.read_text(encoding='utf-8')
        expected = original.replace("import { validateNativeMaterialBinding } from '../../resource-validation/native-material-policy.ts';", "import { validatePresentationNativeMaterial } from './studio-material-admission.ts';").replace('validateNativeMaterialBinding(drawable.materialBinding);', 'validatePresentationNativeMaterial(drawable.materialBinding);')
        assert expected == source.read_text(encoding='utf-8'), 'UNRELATED_RENDERER_EDIT'
    source_epochs.append({'path': name, 'before': ref(before) if before else {'status': 'ABSENT'}, 'after': ref(snapshot), 'currentSha256': sha(source)})
protected = {name: sha(ROOT / name) for name in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
record = {'identity': 'r18-material-admission-reuse-review/1', 'status': 'PASS_PRIVATE_IMMUTABLE_MATERIAL_WORK_AND_RENDERER_PARITY',
    'originalCases': ['P91-01-C3', 'P91-02-C1', 'P92-01-C4'], 'baseline': ref(baseline_path), 'evidence': evidence,
    'comparison': ref(comparison_path), 'sourceEpochs': source_epochs,
    'summary': {'newCasesPassed': 4, 'unchangedTransportRegressionCasesPassed': 6, 'dependencyGuardCasesPassed': 4,
                'fullSnapshots': 6, 'newInvalidMaterialFamilies': 11, 'unitRepeatValidationBefore': 672, 'unitRepeatValidationAfter': 0,
                'actualResizeValidationBefore': 1344, 'actualResizeValidationAfter': 0, 'crossBuildPixelPairs': 4,
                'deviceRecoveryPixelPairs': 2, 'retiredGlObjects': 0, 'formalProgress': '33/48', 'r18ScopedCriteria': 17},
    'verification': {'typecheck': {'command': 'node_modules/.bin/tsc --noEmit --incremental false', 'exitCode': 0, 'terminalChunk': '15223a'},
        'targetedLint': {'exitCode': 0, 'terminalChunk': '4f589f'},
        'rendererLint': {'status': 'PREEXISTING_SINGLE_RULE_FAILURE_REPRODUCED', 'rule': 'unicorn/no-new-array', 'line': 1230,
                         'currentFailureChunk': '66b939', 'originalFailureChunk': '063e6f',
                         'otherRules': {'command': 'node_modules/.bin/oxlint --allow unicorn/no-new-array studio/electron/renderer/webgl3d-renderer.ts', 'exitCode': 0, 'terminalChunk': 'cde81f'}},
        'visualInspection': 'Actual current frame-2.png shows the complete neutral cube/32actor scene; numerical RGBA comparisons cover first/final and device recovery frames.'},
    'preservedHarnessFailure': {'report': ref('artifacts/engine-functional/R18/material-admission-viewport/run-WAjb5U/result.json'),
        'executedSource': ref('artifacts/engine-functional/r18-material-admission-reuse/viewport-nvUhXg/executed-probe.mjs'),
        'reason': comparison['preservedHarnessFailure']},
    'limits': ['Weak membership retains no material graph, history, resource or GL handle. First complete validation and all non-private callers remain unchanged.',
               'Compatibility checks, resource admission and device rebuilding still run. No dropped Tick, reduced runtime workload or changed budget.',
               'Measured work reduction and pixel/lifecycle parity only. No after-fix complete-frame,60Hz,GPU/input,memory-trend or whole-round qualification.',
               'Prior final delivery report remains a source-era report; these three source changes are recorded subsequently, not silently readmitted.'],
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
ref(__file__)
record_path = out / 'record.json'
write(record_path, record)
entry = {'path': str(record_path), 'sha256': sha(record_path), 'status': record['status'], 'summary': record['summary'],
         'qualification': 'NOT_RUN', 'formalAdmission': False}
changes = []
for name in ['docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json',
             'docs/testing/R18-CURRENT-DELIVERY-MATRIX.json', 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json']:
    path = ROOT / name
    old = out / path.name
    old.write_bytes(path.read_bytes())
    value = read(path)
    value['currentMaterialAdmissionReuse'] = entry
    if name.endswith('R18-INDEPENDENT-CONSTRUCTION-STATUS.json'):
        assert value['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
    if name.endswith('ENGINE-DELIVERY-QUEUE-v1.json'):
        value['deliveryFocus']['newProductImplementationThisReview'] = True
        value['deliveryFocus']['currentMaterialAdmissionReuse'] = entry
    write(path, value)
    changes.append({'path': str(path), 'before': {'path': str(old), 'sha256': sha(old)}, 'afterSha256': sha(path)})
doc = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
snapshot = out / doc.name
snapshot.write_bytes(doc.read_bytes())
heading, rest = doc.read_text(encoding='utf-8').split('\n\n', 1)
note = ('2026-10-17 渲染热路径修复：私有消息接收后冻结的同一材质对象，仅首次执行完整结构校验；普通调用者、新对象和非法材质保持原校验。'
        '完整672材质快照重复校验由672降为0，真实Electron两次尺寸变化重绘由1344降为0；4组跨版本像素及2组设备恢复像素一致，GL对象全部释放。'
        '新增4项、原传输回归6项、依赖守卫4项和类型检查通过；原渲染文件第1230行lint告警在修复前也存在，其他定向规则通过。'
        '最初检查器误把序号刷新视为必然重绘的失败已保留，未重跑原始成功捕获。正式33/48、R18范围17/24不变，不宣称60Hz或内存资格。'
        f'见[材质校验复用核验](../../{record_path.relative_to(ROOT).as_posix()})。')
doc.write_text(heading + '\n\n' + note + '\n\n' + rest, encoding='utf-8')
changes.append({'path': str(doc), 'before': {'path': str(snapshot), 'sha256': sha(snapshot)}, 'afterSha256': sha(doc)})
for name, digest in protected.items():
    assert sha(ROOT / name) == digest, name
write(out / 'registration.json', {'identity': 'r18-material-admission-reuse-registration/1', 'status': 'PASS',
    'review': entry, 'changes': changes, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'review': str(record_path), 'registration': str(out / 'registration.json'), 'boundFiles': len(bindings), 'formalProgress': '33/48', 'r18ScopedCriteria': 17}))
