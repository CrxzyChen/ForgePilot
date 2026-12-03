"""Record exact grouping work/parity evidence without promoting qualification."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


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
    ('unit', 'artifacts/engine-functional/R18/primitive-group-reuse/run-2o7pBh/result.json', 4),
    ('viewport', 'artifacts/engine-functional/R18/primitive-group-viewport/run-dk8VyX/result.json', 1),
    ('originalOracle', 'artifacts/engine-functional/R15/primitive-group-serialization/run-gJQlbX/result.json', 1),
    ('dependencyGuard', 'artifacts/r10-architecture/P68-01/run-4j1C4A/result.json', 4),
]:
    report = read(ROOT / path)
    assert report['status'] == 'PASS' and len(report['cases']) == count
    assert report['failures'] == report['skips'] == []
    assert all(c['status'] == 'PASS' for c in report['cases'])
    assert not report.get('changedInputs', [])
    for p, digest in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(p) == digest, p
        ref(p)
    evidence[name] = ref(path)

baseline_path = ROOT / 'artifacts/engine-functional/R18/primitive-group-reuse-before/run-wAl4kc/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and '672 !== 0' in baseline['cases'][0]['error']
for name, relative in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / relative) == baseline['hashes'][name]
comparison_path = ROOT / 'artifacts/engine-functional/r18-primitive-group-reuse/viewport-hd8DFT/comparison.json'
comparison = read(comparison_path)
assert [r['resizeGroupSerializations'] for r in comparison['reports']] == [1090, 0]
assert comparison['pixelPairs'] == 4 and comparison['devicePixelPairs'] == 2
assert all(r['deviceRecovered'] and r['retiredGlObjects'] == 0 for r in comparison['reports'])

out = Path(tempfile.mkdtemp(prefix='review-', dir=ROOT / 'artifacts/engine-functional/r18-primitive-group-reuse'))
epochs = []
for i, name in enumerate(['studio/electron/renderer/webgl3d-renderer.ts',
                           'studio/electron/renderer/presentation-primitive-group.ts']):
    source = ROOT / name
    snapshot = out / f'current-{i}.ts'
    snapshot.write_bytes(source.read_bytes())
    before = baseline_path.parent / baseline['sourceSnapshots'][name] if name in baseline['sourceSnapshots'] else None
    if before:
        original = before.read_text(encoding='utf-8')
        expected = original.replace("import {primitiveGroupSerialization} from './primitive-group-serialization.ts';",
                                    "import {presentationPrimitiveGroupSerialization as primitiveGroupSerialization} from './presentation-primitive-group.ts';")
        expected = expected.replace('d.roughness??null,mirror);', 'd.roughness??null,mirror,d);')
        assert expected == source.read_text(encoding='utf-8'), 'UNRELATED_RENDERER_EDIT'
    epochs.append({'path': name, 'before': ref(before) if before else {'status': 'ABSENT'},
                   'after': ref(snapshot), 'currentSha256': sha(source)})
protected = {name: sha(ROOT / name) for name in [
    'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    'studio/electron/renderer/primitive-group-serialization.ts', 'studio/workspace/native-runtime-publication.ts']}
ref(__file__)
record = {
    'identity': 'r18-primitive-group-reuse-review/1', 'status': 'PASS_PRIVATE_GROUP_WORK_BYTES_CAPACITY_AND_VIEWPORT_PARITY',
    'originalCases': ['P91-01-C3', 'P91-02-C1', 'P92-01-C4'], 'baseline': ref(baseline_path),
    'evidence': evidence, 'comparison': ref(comparison_path), 'sourceEpochs': epochs,
    'summary': {'newCasesPassed': 5, 'originalOracleCasesPassed': 1, 'dependencyGuardCasesPassed': 4,
                'fullSnapshots': 6, 'unitRepeatSerializationsBefore': 672, 'unitRepeatSerializationsAfter': 0,
                'actualResizeSerializationsBefore': 1090, 'actualResizeSerializationsAfter': 0,
                'crossBuildPixelPairs': 4, 'deviceRecoveryPixelPairs': 2, 'retiredGlObjects': 0,
                'maximumGenerationAdmissions': 4096, 'maximumLogicalChargeBytes': 4194304,
                'formalProgress': '33/48', 'r18ScopedCriteria': 17},
    'verification': {
        'typecheck': {'command': 'node_modules/.bin/tsc --noEmit --incremental false', 'exitCode': 0, 'terminalChunk': '1864ff'},
        'targetedLint': {'exitCode': 0, 'terminalChunk': '292edd'},
        'rendererLint': {'status': 'OTHER_RULES_PASS_KNOWN_PREEXISTING_RULE_EXCLUDED', 'rule': 'unicorn/no-new-array',
                         'terminalChunk': '051a55',
                         'priorFailureEvidence': ref('artifacts/engine-functional/r18-material-admission-reuse/review-5j8ky0oa/record.json')},
        'visualInspection': 'Actual current frame-2.png shows the complete cube grid and32actors; exact RGBA checks cover first/final/device frames.'},
    'limits': [
        'Original stateless serializer remains unchanged. New wrapper applies only to proven private immutable flat records and exact owner/input identity.',
        'Weak ownership, logical entry/string bounds and invalidation are tested. These are not measured RSS, memory trend, GC retirement latency or whole-round memory acceptance.',
        'Actual render grouping work reduced without changing pixels, workload, device reconstruction, validation or original group ordering. No complete-frame/60Hz/GPU/input qualification follows.',
        'Earlier reports retain their source epochs. This source change is recorded explicitly and does not silently readmit prior qualification.'],
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
record_path = out / 'record.json'
write(record_path, record)
entry = {'path': str(record_path), 'sha256': sha(record_path), 'status': record['status'],
         'summary': record['summary'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
changes = []
for name in ['docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json',
             'docs/testing/R18-CURRENT-DELIVERY-MATRIX.json', 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json']:
    path = ROOT / name
    before = out / path.name
    before.write_bytes(path.read_bytes())
    value = read(path)
    value['currentPrimitiveGroupReuse'] = entry
    if name.endswith('ENGINE-DELIVERY-QUEUE-v1.json'):
        value['deliveryFocus']['currentPrimitiveGroupReuse'] = entry
        value['deliveryFocus']['newProductImplementationThisReview'] = True
    write(path, value)
    changes.append({'path': str(path), 'before': {'path': str(before), 'sha256': sha(before)}, 'afterSha256': sha(path)})
doc = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
before = out / doc.name
before.write_bytes(doc.read_bytes())
heading, rest = doc.read_text(encoding='utf-8').split('\n\n', 1)
note = ('2026-10-17 渲染分组复用修复：对私有消息接收链路中的不变对象复用原分组字符串；普通调用者和不安全记录保持原序列化。'
        '6份672对象快照重复序列化672→0，真实Electron两次尺寸重绘1090→0；4组跨版本及2组设备恢复像素完全一致，GL对象全部释放。'
        '缓存使用弱对象键，最多4096次准入及4MiB逻辑容量；不把该容量视为RSS限额或内存资格。'
        '新增5项、原序列化回归1项、实际依赖守卫4项、类型及定向lint通过；原渲染文件已知lint规则例外保持披露。'
        '正式33/48、R18范围17/24不变。'
        f'见[分组复用核验](../../{record_path.relative_to(ROOT).as_posix()})。')
doc.write_text(heading + '\n\n' + note + '\n\n' + rest, encoding='utf-8')
changes.append({'path': str(doc), 'before': {'path': str(before), 'sha256': sha(before)}, 'afterSha256': sha(doc)})
for name, digest in protected.items():
    assert sha(ROOT / name) == digest, name
status_change = changes[0]
prior = read(status_change['before']['path'])
current = read(status_change['path'])
assert current['originalCases'] == prior['originalCases']
assert current['currentOriginalCriteriaSummary'] == prior['currentOriginalCriteriaSummary']
assert current['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
assert len(current['originalCases']) == 24
for path, digest in bindings.items():
    assert sha(path) == digest, path
write(out / 'registration.json', {'identity': 'r18-primitive-group-reuse-registration/1', 'status': 'PASS',
    'review': entry, 'changes': changes, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False})
write(out / 'postcheck.json', {'status': 'PASS', 'boundFilesVerified': len(bindings),
    'originalCasesUnchanged': 24, 'scopedCriteriaUnchanged': 17, 'formalProgress': '33/48'})
print(json.dumps({'review': str(record_path), 'registration': str(out / 'registration.json'),
                  'postcheck': str(out / 'postcheck.json'), 'boundFiles': len(bindings)}))
