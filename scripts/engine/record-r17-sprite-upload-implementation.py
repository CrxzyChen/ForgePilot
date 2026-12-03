"""Audit current native event evidence; retain unfinished contract dimensions."""
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = Path('artifacts/engine-functional/r17-sprite-upload-events')


def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}
def write(p, value): (ROOT / p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


paths = {
    'before': BASE / 'baseline-ph175oew/result.json',
    'currentControl': BASE / 'baseline-pquenslz/result.json',
    'live': BASE / 'live-0oml4hjr/result.json',
    'fixture': BASE / 'fixture-dKTO4U/fixture.json',
    'player': BASE / 'player-regression-daudqdq8/record.json',
    'gpu': BASE / 'gpu-3332-1791878739420397600/result.json',
    'originalSpriteGpu': Path('artifacts/engine-functional/r15-sprite-private-gpu/run-8892-1791878751698192700/result.json'),
    'originalInstanceGpu': Path('artifacts/engine-functional/r15-sprite-instance-gpu/run-8892-1791878752335494200/result.json'),
    'guard': Path('artifacts/r10-architecture/P68-01/run-Ui2bM2/result.json'),
}
data = {k: read(p) for k, p in paths.items()}
bindings = {str(p): sha(p) for p in paths.values()}


def bind(p, h=None):
    actual = sha(p); assert h is None or actual == h, p
    bindings[str(p)] = actual


for name in ['currentControl', 'live', 'fixture', 'player', 'guard']:
    for p, h in data[name]['hashes'].items(): bind(p, h)
    for field in ['artifacts', 'artifactHashes']:
        for p, h in data[name].get(field, {}).items(): bind(p, h)
assert [r['status'] for r in data['before']['cases']] == ['FAIL', 'PASS']
assert [r['status'] for r in data['currentControl']['cases']] == ['PASS', 'PASS']
assert [r['id'] for r in data['before']['cases']] == [r['id'] for r in data['currentControl']['cases']]
for r in data['currentControl']['cases']: assert r['exitCode'] == 0 and not r.get('terminatedByProbe') and not r['readerErrors']
assert data['guard']['status'] == 'PASS' and len(data['guard']['cases']) == 4
assert all(c['status'] == 'PASS' for c in data['guard']['cases'])
assert not data['guard']['failures'] and not data['guard']['skips'] and not data['guard']['changedInputs']
player = data['player']
assert len(player['cases']) == 479 and player['preservedOriginalCases'] == 474 and player['terminalToolExit'] == 0
assert sum(c['status'] == 'ok' for c in player['cases']) == 359
assert sum(c['status'].startswith('ignored') for c in player['cases']) == 120
for key in ['before', 'log', 'testExecutable']: bind(player[key]['path'], player[key]['sha256'])
old_player = read(player['before']['path'])['runs'][1]['cases']
current_cases = {r['name']: r for r in player['cases']}
assert all(current_cases[r['name']] == r for r in old_player)

live = data['live']; assert live['status'] == 'PASS' and live['exitCode'] == 0 and not live['forcedTermination'] and live['error'] is None
assert len(live['samples']) == 8
assert sum(len(s['events']) for s in live['samples']) == 140
fixture = data['fixture']; source = Path(fixture['root']) / fixture['source']['path']
bind(source, fixture['source']['sourceSha256'])
source_objects = {o['id']: o for o in read(source)['objects']}
for sample in live['samples']:
    assert sample['complete'] and sample['droppedEvents'] == sample['unattributedEvents'] == 0
    context = sample['context']; address = context['source']
    assert {k: address[k] for k in fixture['source']} == fixture['source']
    for event in sample['events']:
        obj = source_objects[event['objectId']]
        component = next(c for c in obj['components'] if c['id'] == event['componentId'])
        assert component['type'] == 'render:sprite2d'
        for dep in event['sourceDependencies']: assert dep['field'] in component['data']
        semantic = json.dumps([obj['id'], component['id']], separators=(',', ':')).encode()
        assert event['renderId'] == 'render:' + hashlib.sha256(semantic).hexdigest()
        assert event['payloadBytes'] == {'sprite-instance': 64, 'sprite-affine': 16}[event['category']]
    assert len(json.dumps(sample).encode()) <= 524288

gpu = data['gpu']; assert gpu['status'] == 'PASS' and len(gpu['records']) == 6
cold, stable, changed, failed, reordered, rebuilt = gpu['records']
assert len(cold['events']) == len(rebuilt['events']) == 128
assert sum(e['payloadBytes'] for e in cold['events']) == 5120
assert stable['events'] == [] and len(changed['events']) == 2
assert failed['outcome'] == 'FAILED' and len(failed['events']) == 1
assert failed['events'][0]['changedOutputFields'] == ['tint']
gpu_root = paths['gpu'].parent
assert sha(gpu_root / 'default.png') == sha(gpu_root / 'observed.png')
assert sha(gpu_root / 'after-failed-capture.png') == sha(gpu_root / 'rebuilt.png')
for p in (ROOT / gpu_root).glob('*.png'): bind(p)
for name in ['originalSpriteGpu', 'originalInstanceGpu']:
    assert data[name]['status'] == 'PASS'
    for p in (ROOT / paths[name].parent).glob('*.png'): bind(p)
original = data['originalInstanceGpu']
assert original['cold'] == original['stable'] and original['cold']['outputUploads'] == 128
assert original['changed']['outputUploads'] - original['stable']['outputUploads'] == 2
assert original['released']['bufferReleases'] == 128

# Two existing test files were extended, and constructors gained only the
# optional private field. Reconstruct their original complete bytes and match
# the frozen source hash, preserving all original identities and assertions.
before_hashes = data['before']['hashes']
preserved = []
for file, marker in [('native_player_source_index_test.rs', '\n#[test]\nfn upload_source_snapshot_default_off_and_scene_candidate_binding'), ('player_control_stdio_tests.rs', '\n#[test]\nfn upload_control_selection_delivery_and_old_version_rejection')]:
    p = ROOT / 'crates/player/src' / file; content = p.read_text(encoding='utf8'); assert content.count(marker) == 1
    old = content.split(marker)[0]
    expected = before_hashes[str(p)]
    assert expected in {hashlib.sha256(old.encode()).hexdigest(), hashlib.sha256(old.replace('\n', '\r\n').encode()).hexdigest()}
    preserved.append({'path': str(p), 'originalSha256': expected, 'currentSha256': sha(p), 'change': 'append new test only'})
for file in ['multisample_tests.rs', 'ui_raster_v2_probe.rs']:
    p = ROOT / 'crates/player/src' / file; content = p.read_text(encoding='utf8')
    assert content.count('SpriteDraw { upload_identity: None,') == 1
    old = content.replace('SpriteDraw { upload_identity: None,', 'SpriteDraw {')
    expected = before_hashes[str(p)]
    assert expected in {hashlib.sha256(old.encode()).hexdigest(), hashlib.sha256(old.replace('\n', '\r\n').encode()).hexdigest()}
    preserved.append({'path': str(p), 'originalSha256': expected, 'currentSha256': sha(p), 'change': 'private optional constructor field only'})

docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
previous = status['currentSpriteUploadEvents']; assert previous['implementation'] == 'NOT_IMPLEMENTED'
protected = read(previous['audit']['path'])['protected']
for p, h in protected.items(): bind(p, h)
out = Path(tempfile.mkdtemp(prefix='implementation-', dir=ROOT / BASE))
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
remaining = [
    'Live indexed selected-sprite scene/save replacement, stale source and device-generation transitions need combined lifecycle evidence; existing source-index lifecycle tests and selected snapshot alias check are scoped components.',
    'Actual surface-deferred upload attempt remains unexercised; envelope DEFERRED unit check is not a device/surface result. Actual after-upload capture I/O failure is verified and distinguished.',
    'Static/mesh/material/controller and other upload categories, host/MCP and current-source hash-checked GUI navigation, observer overhead and full qualification remain incomplete.',
    'Inherited type/schema contract failures, R16 external/deferred and memory/full-frame gaps and R18 qualification remain unchanged.'
]
audit = {'identity': 'r17-native-sprite-upload-implementation/1', 'status': 'PARTIAL_NATIVE_SPRITE_UPLOAD_EVENTS_VERIFIED',
    'references': {k: ref(p) for k, p in paths.items()}, 'hashes': bindings, 'preservedTestSources': preserved,
    'nativeEvidence': {'liveReads': 8, 'liveEvents': 140, 'privateGpuColdCalls': 128, 'privateGpuColdBytes': 5120, 'stableCalls': 0, 'changedCalls': 2, 'actualAfterUploadCaptureFailureCalls': 1, 'originalGpuCases': 2, 'playerPassed': 359, 'playerIgnoredInUnfilteredRun': 120, 'originalPlayerIdentitiesPreserved': 474},
    'terminalToolReceipts': {'fullPlayer': {'session': 27092, 'exit': 0}, 'gpu': {'chunk': '243e5a', 'passed': 1, 'ignored': 0}, 'originalGpu': {'chunk': '1e8f5f', 'passed': 2, 'ignored': 0}, 'normalBinaryBuild': {'chunk': '907b58', 'exit': 0}, 'fixtureLint': {'chunk': '085838', 'exit': 0}},
    'receiptScope': 'Transcribed terminal receipts accompanied by actual case log, fixture/source/binary hashes, GPU records/pixels and native control traces. No fabricated process receipts.',
    'limits': remaining, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
port = {'status': audit['status'], 'contract': previous['contract'], 'audit': ref((out / 'audit.json').relative_to(ROOT)), 'baseline': previous, 'implementation': 'NATIVE_SPRITE_CATEGORY_WITH_REMAINING_LIFECYCLE_GATES', 'remaining': remaining, 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = '原生control/8已从真实精灵实例/仿射缓冲上传调用处按需记录事件，默认不保留事件历史；显式提交快照携带有界来源与语义组件信息，输出变化字段和源字段依赖分列，世界变换贡献仍明确未解析。当前普通编译64精灵窗口8次读取140事件，核对原始源哈希及对象/组件/提交Tick；GPU冷128调用5120字节、稳定零上传、两类修改各一次、重排/重建及观察开关像素/工作量一致，实际上传后截图写盘失败保留1事件并标记FAILED。完整Player359通过/120忽略，原474项身份与状态保持；新GPU项及原精灵GPU两项另行显式通过。组合场景/存档/设备生命周期、真实surface延迟、其他上传类别、宿主/GUI及性能资格仍待完成，正式33/48不变。'
status['currentSpriteUploadEvents'] = port
status['next'] = '补齐精灵上传事件的组合场景/存档/设备生命周期和真实surface延迟证据，再扩展其他上传类别并接入宿主/MCP与源哈希校验定位；保留既有合同失败和R16/R18未完成条件。'
assembly['references']['spriteUploadEvents'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] == 'P88-02-C1': case['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-13 R17原生精灵上传事件：' + note + ' 见[独立核对](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2])
assert current['currentSpriteUploadEvents'] == port; current['currentSpriteUploadEvents'] = old_status['currentSpriteUploadEvents']
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
for field in ['currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
assert current == old_status
assert mapped['references']['spriteUploadEvents'] == port; mapped['references']['spriteUploadEvents'] = old_assembly['references']['spriteUploadEvents']
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P88-02-C1':
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in protected.items(): assert sha(p) == h
write(out / 'registration.json', {'audit': port['audit'], 'docs': {str(p): sha(p) for p in docs}, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': port['audit'], 'registration': ref((out / 'registration.json').relative_to(ROOT)), 'status': audit['status']}))
