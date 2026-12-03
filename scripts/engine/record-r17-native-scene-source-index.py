"""Audit and register the unwired compiler helper without runtime admission."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as source: return hashlib.file_digest(source, 'sha256').hexdigest()
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())

gate_path = 'artifacts/engine-functional/R17/native-scene-source-index/run-76D8Kc/result.json'
baseline_path = 'artifacts/engine-functional/R17/native-scene-source-index/run-kMJKDL/result.json'
sparse_path = 'artifacts/engine-functional/R17/native-scene-source-index/run-c7UsBP/result.json'
guard_path = 'artifacts/r10-architecture/P68-01/run-rxqImd/result.json'
isolation_path = 'artifacts/engine-functional/r17-native-scene-source-index/isolation-WJ6fl4/record.json'
lint_path = 'artifacts/engine-functional/r17-native-scene-source-index/lint-repair-r7bksfg7/record.json'
bindings = {}
def bind(p, expected=None):
    h = sha(p)
    if expected is not None: assert h == expected, p
    bindings[str(p)] = h
    return h

for p in [gate_path, baseline_path, sparse_path, guard_path, isolation_path, lint_path, Path(__file__).resolve()]: bind(p)
gate, baseline, sparse, guard, isolation = map(read, [gate_path, baseline_path, sparse_path, guard_path, isolation_path])
ids = [c['id'] for c in gate['cases']]
assert len(ids) == 4 and gate['status'] == 'PASS' and all(c['status'] == 'PASS' for c in gate['cases'])
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in sparse['cases']] == ids
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 4 and not baseline['skips']
assert all('ERR_MODULE_NOT_FOUND' in c['error'] for c in baseline['cases'])
assert sparse['status'] == 'FAIL' and len(sparse['failures']) == 1 and not sparse['skips']
assert sparse['cases'][2]['status'] == 'FAIL' and 'NATIVE_SCENE_SOURCE_INVALID' in sparse['cases'][2]['error']
for p, h in (gate['hashes'] | gate['artifactHashes']).items(): bind(p, h)
for p, rel in baseline['sourceSnapshots'].items(): bind(Path(baseline_path).parent / rel, baseline['hashes'][p])
checker = next(p for p in baseline['sourceSnapshots'] if p.endswith('check-r17-native-scene-source-index.mjs'))
old_lines = (ROOT / Path(baseline_path).parent / baseline['sourceSnapshots'][checker]).read_text(encoding='utf-8').splitlines()
new_lines = (ROOT / checker).read_text(encoding='utf-8').splitlines(); cursor = iter(new_lines)
assert all(any(line == old for line in cursor) for old in old_lines), 'Original baseline lines/assertions changed'

assert guard['status'] == 'PASS' and len(guard['cases']) == 4 and all(c['status'] == 'PASS' for c in guard['cases'])
assert not guard['failures'] and not guard['skips'] and not guard['changedInputs']
helper = 'studio/compiler/native-scene-source-index.ts'
bind(helper, guard['hashes'][helper]); bind(helper, isolation['helper']['sha256'])
assert isolation['status'] == 'UNWIRED_AND_FROZEN_INPUTS_UNCHANGED'
assert str((ROOT / helper).resolve()).lower() not in {str(Path(p).resolve()).lower() for p in isolation['actorAndServerGraph']}
for p, h in isolation['frozenInputs'].items(): bind(p, h)
for p, h in isolation['actorAndServerGraph'].items(): assert sha(p) == h, p
bind(isolation['script']['path'], isolation['script']['sha256'])
lint = read(lint_path); assert lint['exitCode'] == 1 and lint['status'] == 'LINT_FAILURE_PRESERVED'
bind(Path(lint_path).parent / 'before.ts', lint['sourceSha256'])

raw_path = next(p for p in gate['artifactHashes'] if p.endswith('observations.json'))
raw = read(raw_path); assert raw['modulePresent']
fixture = read('artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json')
def check_fixture(row, seed):
    path = 'scenes/main.game.json'; source = Path(seed['root']) / path
    h = sha(source); assert h == seed['sourceHashes'][path]
    assert row['index'] == {'format': 'native-scene-source-index/1', 'entries': [
        {'selection': None, 'sceneId': read(source)['id'], 'path': path, 'sourceSha256': h}]}
real = [r for r in raw['observations'] if 'preset' in r]
assert len(real) == 3 and {r['preset'] for r in real} == {'2d', '3d', 'mixed'}
for row in real: check_fixture(row, next(s for s in fixture['presets'] if s['preset'] == row['preset']))
boundaries = next(r for r in raw['observations'] if r.get('id') == 'boundaries')
assert boundaries['rejected'] == 25 and boundaries['rawExactBytes'] == 67108864 and boundaries['rawOverBytes'] == 67108865
assert gate['cases'][2]['details'] == {'rejected': 25, 'rawExactBytes': 67108864}
controls = []; sample = real[0]; seed = next(s for s in fixture['presets'] if s['preset'] == sample['preset'])
for field, value in [('selection', 'scene:invented'), ('sceneId', 'scene:invented'), ('path', 'scenes/invented.json'), ('sourceSha256', '0' * 64)]:
    changed = copy.deepcopy(sample); changed['index']['entries'][0][field] = value
    try: check_fixture(changed, seed)
    except AssertionError: controls.append({'field': field, 'status': 'REJECTED'})
    else: raise AssertionError(field)
protected = read('artifacts/engine-functional/r17-cold-build-tail/audit-fd4jq0jz/record.json')['protected']
for p, h in protected.items(): bind(p, h)

out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r17-native-scene-source-index'))
limits = ('Compiler helper only, unwired. No Scene admission, filesystem authorization, delivered package/preview metadata, Player/MCP registration, object/component-field mapping or actual upload-Tick observation. '
          'Future integration must count metadata within original package capacity and preserve source-selection lifetime. Cold-build592-input import graph excludes the helper;6777 frozen inputs unchanged. '
          'Helper checks ran during collection as disclosed in isolation receipt; this is not pure observer overhead or whole-round performance qualification.')
record = {'identity': 'r17-native-scene-source-index-record/1', 'status': 'SCOPED_COMPILER_HELPER_ONLY_UNWIRED',
          'gate': gate_path, 'baseline': baseline_path, 'preservedSparseFailure': sparse_path, 'preservedLintFailure': lint_path,
          'guard': guard_path, 'isolation': isolation_path, 'fixtures': 3, 'catalogSelectionsPlusEntry': 257,
          'runtimeRejections': 25, 'rawExactBytes': 67108864, 'independentNegativeControls': controls,
          'originalBaselineLinesPreserved': True, 'hashes': bindings, 'protected': protected,
          'execution': [{'command': 'targeted oxlint', 'chunk': 'e49250', 'exitCode': 0},
                        {'command': 'strict targeted tsc', 'chunk': '1e519f', 'exitCode': 0}],
          'limits': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
port = {'path': (out / 'record.json').relative_to(ROOT).as_posix(), 'sha256': sha(out / 'record.json'),
        'contract': 'docs/design/R17-NATIVE-SCENE-SOURCE-INDEX-v1.json', 'status': record['status'],
        'cases': 4, 'fixtures': 3, 'runtimeRejections': 25, 'independentNegativeControls': 4,
        'limits': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentNativeSceneSourceIndex' not in status
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('来源索引编译辅助模块已实现但未接线：区分入口与最多256个目录选择，保留同场景ID的来源别名，记录实际原始字节hash和项目相对路径；按选择与场景ID精确查找，无回退。'
        '冻结缺模块0/4基线后实现，三真实预设、257选择、64MiB原始字节及多1字节、25拒绝和4独立证据反例通过；稀疏输入3/4与初次lint失败保留，修复后4/4及当前实际依赖4/4、定向类型/lint通过。'
        '592构建相关依赖未引入该模块，6777冻结输入未变。它不替代完整Scene准入、源码授权或来源绑定；包/预览交付、Player生命周期、字段及实际上传Tick、宿主/UI和性能资格仍待实现，正式33/48不变。')
status['currentNativeSceneSourceIndex'] = port
assembly['references']['nativeSceneSourceIndex'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
case = next(c for c in assembly['cases'] if c['id'] == 'P88-02-C1')
case['evidence'].append('nativeSceneSourceIndex'); case['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-12 R17来源索引辅助模块：' + note + ' 见[限定证据](../' + port['path'] + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2]); assert current.pop('currentNativeSceneSourceIndex') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']; assert current == old_status
assert mapped['references'].pop('nativeSceneSourceIndex') == port
assert mapped['remainingWork']['system-resource-cost-attribution'] == old_assembly['remainingWork']['system-resource-cost-attribution'] + ' ' + note
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
case = next(c for c in mapped['cases'] if c['id'] == 'P88-02-C1'); old = next(c for c in old_assembly['cases'] if c['id'] == case['id'])
assert case['evidence'].pop() == 'nativeSceneSourceIndex' and case['reconciliation'] == old['reconciliation'] + ' ' + note
case['reconciliation'] = old['reconciliation']; assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in protected.items())
write(out / 'registration.json', {'identity': 'r17-native-scene-source-index-registration/1', 'record': port,
      'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status'], 'bindings': len(bindings)}))
