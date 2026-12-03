"""Seal actual upload-capability failure; do not call it implementation."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = Path('artifacts/engine-functional/r17-sprite-upload-events')


def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}
def write(p, v): (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())


baseline_path = BASE / 'baseline-ph175oew/result.json'
first_path = BASE / 'baseline-g6u5m40s/result.json'
baseline, first = read(baseline_path), read(first_path)
assert baseline['status'] == 'FAIL' and len(baseline['cases']) == 2
assert [r['status'] for r in baseline['cases']] == ['FAIL', 'PASS']
assert [r['id'] for r in baseline['cases']] == [r['id'] for r in first['cases']]
bindings = {}
for p, h in baseline['hashes'].items():
    assert sha(p) == h, p
    bindings[p] = h
for p, snapshot in baseline['sourceSnapshots'].items():
    assert sha(snapshot) == baseline['hashes'][p]
    bindings[snapshot] = sha(snapshot)
for folder in [baseline_path.parent, first_path.parent]:
    for p in (ROOT / folder).glob('control-*/*.jsonl'): bindings[str(p)] = sha(p)
rejection = (ROOT / baseline_path.parent / 'control-8/stderr.jsonl').read_text()
assert rejection.strip() == '[player] PLAYER_CONTROL_SELECTION'
row = baseline['cases'][1]
assert row['exitCode'] == 0 and not row.get('terminatedByProbe') and not row['readerErrors']
assert row['sample']['status'] == 'RENDERER_OBSERVED'
assert row['sample']['data']['spriteWork']['outputUploads'] > 0
assert row['requests'][-1]['reply']['status'] == 'CLOSED'
assert row['requests'][-1]['reply']['data']['teardownComplete'] is True
assert '--smoke requires a frame count from 1 to 120' in (ROOT / first_path.parent / 'control-7/stderr.jsonl').read_text()
old_checker = ROOT / first_path.parent / 'checker-before-smoke-fix.py'
checker = ROOT / 'scripts/engine/check-r17-sprite-upload-baseline.py'
assert old_checker.read_text().replace("'--smoke', '600'", "'--smoke', '120'") == checker.read_text()
assert sha(old_checker) == first['hashes'][str(checker)]
delivery = read('artifacts/engine-functional/r17-native-scene-source-delivery/audit-364dyn1k/record.json')
for p, h in delivery['protected'].items(): assert sha(p) == h
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentSpriteUploadEvents' not in status
out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / BASE))
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
(out / 'checker-before-implementation.py').write_bytes(checker.read_bytes())
audit = {'identity': 'r17-sprite-upload-failure-baseline-record/1', 'status': 'FROZEN_ACTUAL_CAPABILITY_FAILURE',
         'baseline': ref(baseline_path), 'firstProbeFailure': ref(first_path), 'checkerCorrectionOnly': 'smoke600 exceeded the existing120-frame limit; only that argument changed; first failure and all assertions preserved',
         'legacyControl': {'status': 'PASS', 'actualSpriteOutputUploads': row['sample']['data']['spriteWork']['outputUploads'], 'frame': row['sample']['data']['frame'], 'normalTeardown': True},
         'newCapability': {'status': 'NOT_IMPLEMENTED', 'actualSelectionRejection': rejection.strip()},
         'hashes': bindings, 'contract': ref('docs/design/R17-SPRITE-UPLOAD-EVENTS-v1.json'), 'protected': delivery['protected'],
         'limits': 'No implementation or original-case acceptance. Existing fixture has no source index; new source/field/Tick tests must use current compiler-indexed selected sprites. Other upload categories, host/UI delivery and performance qualification remain required.',
         'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
port = {'status': audit['status'], 'contract': audit['contract'], 'audit': ref((out / 'audit.json').relative_to(ROOT)), 'implementation': 'NOT_IMPLEMENTED', 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = '精灵实例/仿射缓冲上传事件合同已冻结；实际当前Player拒绝control/8，旧control/7真实窗口资源读取及正常退场通过且存在实际上传计数。首轮smoke600超限的探针失败保留，仅改为合法120后建立有效失败基线。下一步在真实上传调用处有界采集，保留提交源Tick、语义对象/组件和来源绑定；不得从累计计数或观测Tick反推。尚无事件实现，其他上传类别、宿主/GUI和性能资格仍待完成，正式33/48不变。'
status['currentSpriteUploadEvents'] = port
status['next'] = '按R17-SPRITE-UPLOAD-EVENTS-v1实施真实调用处事件采集及提交来源跨worker/renderer传递；实际control/8拒绝基线已冻结。继续其他上传类别、宿主源哈希校验/定位、既有合同失败及R16/R18未完成条件，不以精灵单类别替代完整归因。'
assembly['references']['spriteUploadEvents'] = port
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] == 'P88-02-C1':
        case['evidence'].append('spriteUploadEvents'); case['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-13 R17真实上传事件失败基线：' + note + ' 见[基线核对](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2])
assert current.pop('currentSpriteUploadEvents') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
for field in ['currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
assert current == old_status
assert mapped['references'].pop('spriteUploadEvents') == port
mapped['remainingWork']['system-resource-cost-attribution'] = old_assembly['remainingWork']['system-resource-cost-attribution']
for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P88-02-C1':
        assert case['evidence'].pop() == 'spriteUploadEvents'
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
for p, h in delivery['protected'].items(): assert sha(p) == h
write(out / 'registration.json', {'audit': port['audit'], 'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': delivery['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': port['audit'], 'registration': ref((out / 'registration.json').relative_to(ROOT)), 'status': audit['status']}))
