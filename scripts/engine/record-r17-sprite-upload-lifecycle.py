"""Reconcile combined worker/GPU lifecycle evidence without promoting R17."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = Path('artifacts/engine-functional/r17-sprite-upload-events')


def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


fixture_path = BASE / 'lifecycle-fixture-VHJIlA/fixture.json'
result_path = BASE / 'lifecycle-fixture-VHJIlA/run-56292-1791879780847010900/result.json'
fixture, result = read(fixture_path), read(result_path)
assert result['status'] == 'PASS' and result['savedBytesUnchanged'] is True
assert len(result['rows']) == 9 and result['missingSave']['status'] == 'missing'
bindings = {str(fixture_path): sha(fixture_path), str(result_path): sha(result_path)}


def bind(p, expected=None):
    actual = sha(p); assert expected is None or expected == actual, p
    bindings[str(p)] = actual


for p, h in fixture['hashes'].items(): bind(p, h)
for p in (ROOT / result_path.parent).rglob('*'):
    if p.is_file(): bind(p)
for package in fixture['packages']:
    normal, damaged = read(package['package']), read(package['negativePackage'])
    normal['runtime']['native']['scene_catalog']['scene:broken']['native']['program']['modules'][0]['code'] = 'invalid ( javascript'
    assert normal == damaged, 'Negative transport changed more than one dormant candidate code field'
    assert len({r['sceneId'] for r in package['index']['entries']}) == 1
    for row in package['index']['entries']:
        source = Path(package['root']) / row['path']
        bind(source, row['sourceSha256']); assert read(source)['id'] == row['sceneId']
rows = {r['id']: r for r in result['rows']}
assert len(rows) == 9
assert rows['initial']['snapshot']['payload']['activeSceneId'] == rows['alternate']['snapshot']['payload']['activeSceneId']
assert rows['initial']['upload']['context']['source']['selection'] is None
assert rows['alternate']['upload']['context']['source']['selection'] == 'scene:alternate'
assert rows['entry-alias']['upload']['context']['source']['selection'] == 'scene:entry'
assert rows['failed-scene']['receipt']['status'] == 'failed'
assert rows['failed-scene']['snapshot']['sessionId'] == rows['entry-alias']['snapshot']['sessionId']
assert rows['restored']['receipt']['status'] == 'loaded'
assert rows['restored']['snapshot']['payload'] == rows['saved']['snapshot']['payload']
assert rows['restored']['snapshot']['sessionId'] != rows['saved']['snapshot']['sessionId']
assert rows['restored']['upload']['context']['sourceTick'] == 1
assert sha(result_path.parent / 'saved.png') == sha(result_path.parent / 'restored.png')
assert rows['recovered-device']['upload']['context']['deviceGeneration'] == 2
assert len(rows['recovered-device']['upload']['events']) == 128
assert all(e['operation'] == 'buffer-initialize' for e in rows['recovered-device']['upload']['events'])
assert rows['stale-source-save']['receipt']['code'] == 'NATIVE_SAVE_REVISION_CONFLICT'
bare = rows['unindexed-current-execution']['upload']
assert len(bare['events']) == bare['unattributedEvents'] == 128
assert bare['context']['source'] == {'unavailable': 'NATIVE_SCENE_SOURCE_UNAVAILABLE'}
for row in result['rows']:
    snapshot, sample = row['snapshot'], row['upload']
    assert sample['context']['sourceTick'] == snapshot['tick']
    assert sample['context']['sourceSession'] == snapshot['sessionId']
    assert sample['context']['source'] == snapshot['uploadProvenance']['source']
    assert sample['complete'] and sample['droppedEvents'] == 0
    assert len(json.dumps(sample).encode()) <= 524288
    if row['id'] == 'unindexed-current-execution': continue
    package = fixture['packages'][1 if row['id'] == 'stale-source-save' else 0]
    address = sample['context']['source']
    expected = next(r for r in package['index']['entries'] if r['selection'] == address['selection'])
    assert {k: address[k] for k in expected} == expected
    components = {o['id']: {c['id']: c for c in o['components']} for o in read(Path(package['root']) / address['path'])['objects']}
    for e in sample['events']:
        c = components[e['objectId']][e['componentId']]
        assert c['type'] == 'render:sprite2d'
        for dep in e['sourceDependencies']: assert dep['field'] in c['data']

docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
previous = status['currentSpriteUploadEvents']
assert previous['status'] == 'PARTIAL_NATIVE_SPRITE_UPLOAD_EVENTS_VERIFIED'
prior = read(previous['audit']['path']); assert sha(previous['audit']['path']) == previous['audit']['sha256']
# This turn adds only a cfg(test) child module and its test. All previous
# production sources/binary keep their exact bytes, except the inert include.
parent = ROOT / 'crates/player/src/sprite_upload_events.rs'
addition = '#[cfg(test)]\n#[path = "sprite_upload_lifecycle_tests.rs"]\nmod lifecycle_tests;\n'
content = parent.read_text(encoding='utf8'); assert content.count(addition) == 1
without = content.replace(addition, '', 1)
matching = [h for p, h in prior['hashes'].items() if Path(p).resolve() == parent]
assert matching and all(h in {hashlib.sha256(without.encode()).hexdigest(), hashlib.sha256(without.replace('\n', '\r\n').encode()).hexdigest()} for h in matching)
for p, h in prior['hashes'].items():
    path = Path(p)
    if path.suffix == '.rs' and path.resolve() != parent: bind(p, h)
bind('target/debug/ai-game-player.exe', fixture['hashes'][str(ROOT / 'target/debug/ai-game-player.exe')])
bind(parent); bind('crates/player/src/sprite_upload_lifecycle_tests.rs')
bind('target/debug/deps/ai_game_player-892f807d1a20105e.exe')
guard_path = Path('artifacts/r10-architecture/P68-01/run-xRnGaN/result.json'); guard = read(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4 and all(c['status'] == 'PASS' for c in guard['cases'])
assert not guard['failures'] and not guard['skips'] and not guard['changedInputs']
for p, h in guard['hashes'].items(): bind(p, h)
for p, h in prior['protected'].items(): bind(p, h)
out = Path(tempfile.mkdtemp(prefix='lifecycle-audit-', dir=ROOT / BASE))
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
reconciliation = ('Frozen sprite contract acceptance4 asks for a deferred OR failed renderer attempt after actual writes. The earlier actual GPU test wrote buffers then failed capture-file I/O and retained events with outcome FAILED, satisfying that failure branch. Real surface deferral remains NOT_RUN; it is not an additional mandatory prerequisite for host integration and must not be described as exercised.')
audit = {'identity': 'r17-sprite-upload-lifecycle-audit/1', 'status': 'NATIVE_SPRITE_UPLOAD_LIFECYCLE_VERIFIED',
    'priorImplementation': previous['audit'], 'fixture': ref(fixture_path), 'result': ref(result_path), 'guard': ref(guard_path), 'hashes': bindings,
    'terminalToolVerification': {'session': 78811, 'chunk': '121853', 'exit': 0, 'passed': 1, 'failed': 0, 'ignored': 0, 'filtered': 479},
    'preservedFirstFailure': {'session': 96462, 'chunk': 'f70fbc', 'exit': 1, 'assertion': 'Expected failed candidate but got switched; a top-level throw did not reject scene construction.', 'fixture': ref(BASE / 'lifecycle-fixture-ZDDXnK/fixture.json'), 'test': ref(BASE / 'lifecycle-fixture-ZDDXnK/test-before-candidate-fix.rs'), 'preparer': ref(BASE / 'lifecycle-fixture-ZDDXnK/preparer-before-candidate-fix.mjs'), 'resolution': 'Original compiler output retained; separately addressed negative transport changes only dormant candidate module syntax. Expected rejection assertion kept. This is not compiler output or a runtime fix.'},
    'reuse': 'Prior production code and ordinary binary unchanged; only cfg(test) include/new test added. Prior359/120 unfiltered run remains historical; this explicitly executed new case passes. No new full-suite or performance claim.',
    'contractReconciliation': reconciliation,
    'limits': ['Combined lifecycle uses actual simulation workers and offscreen GPU, not a new live-window or GUI journey.', 'Negative candidate variants are separately addressed adversarial transport fixtures; normal compiler packages remain preserved.', 'Source dependencies do not identify causal authored writes; world/ancestor/constraint contributions remain explicit unresolved dependencies.', 'Other upload categories, host/MCP/source-verified GUI navigation and observer/full performance qualification remain incomplete.', 'R16/R18 and inherited type/schema contract failures remain unresolved.'],
    'protected': prior['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
port = copy.deepcopy(previous)
port.update(status=audit['status'], lifecycleAudit=ref((out / 'audit.json').relative_to(ROOT)), implementation='NATIVE_SPRITE_CATEGORY_SCOPED_VERIFIED',
    remaining=['Other upload categories and host/MCP/source-hash-checked GUI delivery.', 'Observer overhead/full qualification and inherited R16/R18/type/schema conditions.'],
    limitations=audit['limits'], contractReconciliation=reconciliation)
note = '精灵上传已补实际工作线程与离屏GPU组合生命周期：同SceneID不同selector/文件、切换失败、保存/恢复、旧来源修订拒绝、真实device.destroy/recovery至代际2均核对提交来源及Tick；失败加载保持存档字节，恢复像素一致。无索引当前执行仍产生128次真实上传，明确128条来源不可归因，不编造路径/哈希。首次候选模块抛错未在切换时拒绝的失败保留；后续负向传输夹具仅损坏休眠候选模块语法，普通编译包另存不变。本轮仅新增测试，无运行时代码修改；合同“deferred或failed”分支已有真实上传后截图IO失败证据，真实surface延迟仍未测但不额外扩大为宿主接入前置门槛。其他上传类别、宿主/GUI、观察扰动和R16/R18资格仍未完成，正式33/48不变。'
status['currentSpriteUploadEvents'] = port
status['next'] = '冻结并接入原生精灵上传事件的宿主/MCP和当前源哈希校验定位，保留明确类别覆盖；继续扩展其他上传类别、观察扰动、既有合同失败及R16/R18剩余工作。'
assembly['references']['spriteUploadEvents'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] == 'P88-02-C1': case['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-13 R17精灵上传组合生命周期：' + note + ' 见[独立核对](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2]); assert current['currentSpriteUploadEvents'] == port
current['currentSpriteUploadEvents'] = old_status['currentSpriteUploadEvents']
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
for field in ['currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
assert current == old_status
assert mapped['references']['spriteUploadEvents'] == port; mapped['references']['spriteUploadEvents'] = old_assembly['references']['spriteUploadEvents']
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P88-02-C1':
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note; case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in prior['protected'].items(): assert sha(p) == h
write(out / 'registration.json', {'audit': port['lifecycleAudit'], 'docs': {str(p): sha(p) for p in docs}, 'protected': prior['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': port['lifecycleAudit'], 'registration': ref((out / 'registration.json').relative_to(ROOT)), 'status': port['status']}))
