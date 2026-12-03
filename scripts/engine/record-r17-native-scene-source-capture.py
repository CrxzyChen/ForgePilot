"""Reconcile source capture evidence and preserve historical failures explicitly."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}


paths = {
    'baseline': 'artifacts/engine-functional/R17/native-scene-source-capture/run-phr2yH/result.json',
    'current': 'artifacts/engine-functional/R17/native-scene-source-capture/run-NWqHiv/result.json',
    'compatibilityBaseline': 'artifacts/engine-functional/R17/scene-source-compiler-compatibility/run-3RFJJj/result.json',
    'compatibility': 'artifacts/engine-functional/R17/scene-source-compiler-compatibility/run-P8wrko/result.json',
    'compilerBefore': 'artifacts/r10-architecture/P65-03/run-r3jJE0/result.json',
    'compilerAfter': 'artifacts/r10-architecture/P65-03/run-9NAEra/result.json',
    'contracts': 'artifacts/r10-architecture/P65-02/run-rYcbBN/result.json',
    'guard': 'artifacts/r10-architecture/P68-01/run-FDyltS/result.json',
    'replay': 'artifacts/engine-functional/R17/P88-02-replay-definition-reuse/run-BafF98/result.json',
    'cache': 'artifacts/r10-native-definition-cache-v1/run-vebe1s/result.json',
    'preimplementation': 'artifacts/engine-functional/r17-native-scene-source-capture/preimplementation-b75fh8p2/record.json',
    'contractFailureReview': 'artifacts/engine-functional/r17-native-scene-source-capture/contract-failure-review-JEry9P/record.json',
    'observations': 'artifacts/engine-functional/r17-native-scene-source-capture/run-c2UElr/observations.json',
}
data = {k: read(p) for k, p in paths.items()}
bindings = {p: sha(p) for p in paths.values()}


def current_bindings(report):
    for field in ['hashes', 'artifactHashes']:
        for p, h in report.get(field, {}).items():
            assert sha(p) == h, p
            bindings[p] = h


for name, count in [('current', 4), ('compatibility', 3), ('guard', 4), ('replay', 7)]:
    gate = data[name]
    assert gate['status'] == 'PASS' and len(gate['cases']) == count
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    current_bindings(gate)
for before, after, count in [('baseline', 'current', 4), ('compatibilityBaseline', 'compatibility', 3)]:
    a, b = data[before], data[after]
    assert a['status'] == 'FAIL' and len(a['failures']) == count and not a['skips'] and not a['changedInputs']
    assert [c['id'] for c in a['cases']] == [c['id'] for c in b['cases']]
    for p, h in a['hashes'].items():
        if p.endswith('check-r17-native-scene-source-capture.mjs') or p.endswith('check-r17-scene-source-compiler-compatibility.mjs'):
            assert sha(p) == h == b['hashes'][p], 'Original assertions changed'
assert all('+ undefined' in c['error'] for c in data['baseline']['failures'])
assert all('sceneSource' in c['error'] for c in data['compatibilityBaseline']['failures'])
assert data['compilerBefore']['status'] == 'PASS' and len(data['compilerBefore']['cases']) == 3
assert data['compilerAfter']['status'] == 'FAIL'
assert [c['id'] for c in data['compilerAfter']['failures']] == ['P65-03-C1']
assert '+   sceneSource:' in data['compilerAfter']['failures'][0]['error']
assert sum(c['status'] == 'PASS' for c in data['compilerAfter']['cases']) == 2
assert data['compilerBefore']['hashes']['scripts/check-r10-architecture-compiler.ts'] == sha('scripts/check-r10-architecture-compiler.ts')
for name in ['compilerAfter', 'contracts']:
    assert not data[name]['skips'] and not data[name]['changedInputs']
    current_bindings(data[name])
assert [c['id'] for c in data['contracts']['failures']] == ['P65-02-C1', 'P65-02-C3']
review = data['contractFailureReview']
assert review['isolatedDiagnosticsBefore'] == review['isolatedDiagnosticsCurrent'] and len(review['isolatedDiagnosticsBefore']) == 22
assert review['schema']['sha256'] == data['compilerBefore']['hashes'][review['schema']['path']] == sha(review['schema']['path'])
for p, h in review['inputs'].items(): assert sha(p) == h, p
assert data['cache']['correctness'] == 'PASS' and data['cache']['cacheHitJsonParses'] == 0
assert len(data['cache']['checks']) == 9
current_bindings(data['cache'])

# Check that the implementation only retained the existing read fingerprint and
# added the explicit DTO. Do not normalize or replace historical test assertions.
snapshots = data['preimplementation']['snapshots']
for p, item in snapshots.items(): assert sha(item['snapshot']) == item['sha256']
loader = 'studio/compiler/native-project-loader.ts'
addition = "  // Reuse the fingerprint from the exact admitted read above. Retain no raw\n  // buffer and do not reread or hash a serialization of the parsed Scene.\n  const sceneSourceSha256 = files.get(scenePath)!.hash;\n"
output = "      sceneSource: {\n        format: 'native-scene-source/1',\n        sceneId: (scene as SceneDocument).id,\n        path: scenePath,\n        sourceSha256: sceneSourceSha256,\n      },\n"
content = (ROOT / loader).read_text(encoding='utf-8')
assert content.count(addition) == content.count(output) == 1
assert content.replace(addition, '', 1).replace(output, '', 1) == (ROOT / snapshots[loader]['snapshot']).read_text(encoding='utf-8')
contract = 'studio/contracts/compiled-project.ts'
member = "  sceneSource: {\n    format: 'native-scene-source/1';\n    sceneId: string;\n    path: string;\n    sourceSha256: string;\n  };\n"
content = (ROOT / contract).read_text(encoding='utf-8')
assert content.count(member) == 1
assert content.replace(member, '', 1) == (ROOT / snapshots[contract]['snapshot']).read_text(encoding='utf-8')
assert sha('studio/compiler/native-definition-cache.ts') == snapshots['studio/compiler/native-definition-cache.ts']['sha256']

fixture_path = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json'
fixtures = read(fixture_path)['presets']
raw_rows = [r for r in data['observations']['observations'] if r['id'] == 'raw']
assert len(raw_rows) == len(fixtures) == 3
for seed, row in zip(fixtures, raw_rows, strict=True):
    path = 'scenes/main.game.json'
    source = Path(seed['root']) / path
    value = {'format': 'native-scene-source/1', 'sceneId': read(source)['id'], 'path': path, 'sourceSha256': sha(source)}
    assert value['sourceSha256'] == seed['sourceHashes'][path]
    assert row['preset'] == seed['preset'] and row['actual'] == row['expected'] == value
    bindings[str(source)] = sha(source)
controls = []
for field in ['format', 'sceneId', 'path', 'sourceSha256']:
    wrong = copy.deepcopy(raw_rows[0]['actual']); wrong[field] = 'corrupt-evidence'
    try: assert wrong == raw_rows[0]['expected']
    except AssertionError: controls.append({'id': field, 'status': 'REJECTED'})
    else: raise AssertionError(field)
controls_scope = 'Independent receipt oracle rejects corrupted metadata evidence; these are not additional Player/runtime admission tests.'

docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentNativeSceneSourceCapture' not in status
assert status['currentColdBuildTail']['status'] == 'SELECTED_COLD_BUILD_MATRIX_INDEPENDENTLY_AUDITED'
cold_ref = status['currentColdBuildTail']['fullMatrixAudit']
assert sha(cold_ref['path']) == cold_ref['sha256']
cold = read(cold_ref['path'])
for p, h in cold['protected'].items(): assert sha(p) == h
out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r17-native-scene-source-capture'))
out_rel = out.relative_to(ROOT)
audit = {
    'identity': 'r17-native-scene-source-capture-audit/1', 'status': 'SCOPED_COMPILER_SOURCE_CAPTURE_VERIFIED',
    'references': {k: ref(p) for k, p in paths.items()}, 'hashes': bindings,
    'negativeControls': controls, 'negativeControlScope': controls_scope,
    'preservedFailures': {'compiler': 'P65-03-C1 exact historical definition comparison now reports the explicit added source DTO. Original assertion remains intact; separate three-fixture comparison verifies every prior field and identical Player packages.',
                          'contracts': 'P65-02-C1 has22 isolated type diagnostics reproduced with the prior contract source; P65-02-C3 discovery-schema hash mismatch predates this change. Both remain unresolved failures, not passes.'},
    'terminalToolVerification': [
        {'command': 'npx tsc --noEmit', 'exitCode': 0, 'toolChunk': '75c7cd'},
        {'command': 'npx oxlint studio/compiler/native-project-loader.ts studio/contracts/compiled-project.ts scripts/engine/check-r17-native-scene-source-capture.mjs scripts/engine/check-r17-scene-source-compiler-compatibility.mjs', 'exitCode': 0, 'toolChunk': 'cb4a05'}],
    'terminalToolVerificationScope': 'Transcribed terminal tool results, alongside source-bound gate records; not fabricated process receipts.',
    'coldMeasurementApplicability': {'audit': cold_ref, 'changedMeasuredSources': [loader, contract], 'qualificationAfterCapture': 'NOT_RUN',
        'limits': 'Historical cold matrix remains valid for its frozen revision. Three historical compiler-package parity fixtures do not requalify the full current R17 cold matrix.'},
    'protected': cold['protected'], 'scriptSha256': sha(Path(__file__).resolve()), 'qualification': 'NOT_RUN', 'formalAdmission': False,
}
write(out / 'audit.json', audit)
port = {'status': audit['status'], 'contract': 'docs/design/R17-NATIVE-SCENE-SOURCE-CAPTURE-v1.json', 'audit': ref(out_rel / 'audit.json'),
        'cases': {'capture': '4/4', 'explicitCompatibility': '3/3', 'replayReuse': '7/7', 'dependencyGuard': '4/4', 'cache': '9 preserved checks', 'historicalCompiler': '2/3 FAIL retained', 'historicalContracts': '1/3 FAIL retained'},
        'limits': 'Internal source DTO only; source-index package/preview delivery, Player admission/lifetime, upload events and file/field/Tick delivery remain unavailable. Historical failures and unmeasured current performance are explicit in audit.',
        'qualification': 'NOT_RUN', 'formalAdmission': False}
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('编译器现从已准入Scene的同一次读取复用原始字节SHA256，提供路径/场景ID/哈希的sceneSource内部DTO；不重复读盘、哈希序列化结果或保留原始缓冲。'
        '既有缓存值遍历计费与冻结保持。缺字段0/4基线后当前4/4，三旧预设严格验证仅增加该字段且Player包一致3/3，回放复用7/7、缓存原9检查、实际依赖4/4、类型及lint通过。'
        '旧编译器精确快照比较因新增字段为2/3，原断言保留；旧合同检查1/3，其22类型诊断及发现schema哈希差异均已证明早于本改动，仍未解决。'
        '冷构建完整审计绑定修改前修订，不能据此宣称本次修订性能资格。来源索引包/预览交付、Player生命周期、实际上传事件及文件/字段/Tick定位仍未实现，正式33/48不变。')
status['currentNativeSceneSourceCapture'] = port
status['next'] = '继续冻结并实现source-index包/预览交付及Player准入、场景切换/存档生命周期，然后接通实际上传事件的文件/字段/Tick定位。来源捕获已完成；保留当前合同检查的已证实既有失败、历史冷构建修订范围及R16/R18未完成条件。'
assembly['references']['nativeSceneSourceCapture'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
assembly['remainingWork']['functional-closure'] += ' 当前P65-02合同检查仍有已证实既有的22项隔离类型诊断和发现schema演进哈希不匹配，见nativeSceneSourceCapture审计；不作为通过或忽略。'
for case in assembly['cases']:
    if case['id'] == 'P88-02-C1':
        case['evidence'].append('nativeSceneSourceCapture'); case['reconciliation'] += ' ' + note
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-13 R17原始Scene来源捕获：' + note + ' 见[独立核对](../' + (out_rel / 'audit.json').as_posix() + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2])
assert current.pop('currentNativeSceneSourceCapture') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
for field in ['currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
assert current == old_status
assert mapped['references'].pop('nativeSceneSourceCapture') == port
for field in ['system-resource-cost-attribution', 'functional-closure']: mapped['remainingWork'][field] = old_assembly['remainingWork'][field]
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P88-02-C1':
        assert case['evidence'].pop() == 'nativeSceneSourceCapture'
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in cold['protected'].items(): assert sha(p) == h
write(out / 'registration.json', {'identity': 'r17-native-scene-source-capture-registration/1', 'audit': port['audit'], 'before': before,
      'after': {str(p): sha(p) for p in docs}, 'protected': cold['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': port['audit'], 'registration': ref(out_rel / 'registration.json'), 'status': port['status']}))
