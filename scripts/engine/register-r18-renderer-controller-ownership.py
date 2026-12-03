"""Check exact receiver-copy evidence and register its limited delivery scope."""
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-renderer-controller-ownership'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def save(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


bindings = {}


def bind(path, expected=None):
    path = Path(path).resolve()
    digest = sha(path)
    assert expected is None or digest == expected, str(path)
    assert str(path) not in bindings or bindings[str(path)] == digest, str(path)
    bindings[str(path)] = digest
    return {'path': str(path), 'sha256': digest}


gates = [
    ('artifacts/engine-functional/R18/renderer-controller-transfer/run-s7hOwM/result.json', 4),
    ('artifacts/engine-functional/R18/renderer-controller-port/run-B3EkGj/result.json', 1),
    ('artifacts/engine-functional/R15/studio-worker-controller-wire/run-5XzG32/result.json', 2),
    ('artifacts/engine-functional/R16/runtime-port-owner/run-1GhNl3/result.json', 4),
    ('artifacts/engine-functional/R15/studio-controller-wire-delivery/run-pSsBvN/result.json', 2),
    ('artifacts/engine-functional/R15/studio-immutable-transport/run-QgGSvf/result.json', 2),
    ('artifacts/engine-functional/R18/render-transfer-ownership/run-E6uZlR/result.json', 5),
    ('artifacts/r10-architecture/P68-01/run-SrAqQA/result.json', 4),
]
checks = []
for relative, count in gates:
    path = ROOT / relative
    data = read(path)
    assert data['status'] == 'PASS' and len(data['cases']) == count
    assert all(case['status'] == 'PASS' for case in data['cases'])
    assert not data['failures'] and not data['skips'] and not data['changedInputs']
    for key in ('hashes', 'artifactHashes'):
        for source, digest in data.get(key, {}).items():
            bind(ROOT / source, digest)
    checks.append({**bind(path), 'passed': count, 'failures': 0, 'skips': 0})

for version, run, requests in [(1, '4ddXOe', 3), (2, 'dUDYgV', 4)]:
    path = ROOT / f'artifacts/r10-publication-refresh-ownership-v{version}/run-{run}/result.json'
    data = read(path)
    assert data['status'] == 'PASS'
    assert data['rows'] == [{'repetition': i, 'refreshRequests': requests, 'published': 3, 'removed': 1} for i in range(3)]
    for source, digest in data['hashes'].items():
        bind(ROOT / source, digest)
    checks.append({**bind(path), 'repetitions': 3, 'refreshRequestsEach': requests})

observations = read(BASE / 'checks-K7srF7/observations.json')
assert observations == [
    {'case': 'private', 'actors': 32, 'numericBytes': 224256, 'inputBytesAfter': 0, 'copiedBytes': 0},
    {'case': 'complete-values', 'captures': 6, 'privateCopiedBytes': 0, 'publicCopiedBytes': 1345536, 'numericBytes': 1345536},
    {'case': 'signed-zero-and-isolation', 'privateAliasesDetached': True, 'defaultCallerMutable': True, 'signedZeroLanes': 2},
    {'case': 'corruption', 'rejected': 11},
]
electron = read(BASE / 'electron-C8d7fP/result.json')
assert electron['status'] == 'PASS' and electron['installedReceiver'] and electron['actualBrowserMessagePort']
assert electron['contextBridgeBypass'] and electron['published'] == 12 and electron['closed'] == 1
assert len(electron['rows']) == 9
assert all(row['copiedBytes'] == 0 and row['consumedBuffers'] == 1 and row['numericBytes'] == 224256 for row in electron['rows'])
assert all(row['kind'] == 'complete' and row['index'] == i and row['numbers'] == 52329 for i, row in enumerate(electron['rows'][:6]))
assert [row['mutation'] for row in electron['rows'][6:]] == ['nan', 'tick', 'base']
process = read(BASE / 'electron-C8d7fP/process.json')
assert process['exit'] == 0 and process['timedOut'] is False

baseline_path = ROOT / 'artifacts/engine-functional/R18/renderer-controller-transfer-before/run-x2NYS9/result.json'
baseline = read(baseline_path)
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert len(baseline['cases']) == len(baseline['failures']) == 1 and not baseline['skips'] and not baseline['changedInputs']
assert 'PRIVATE_RECEIVER_MUST_CONSUME_BUFFER' in baseline['failures'][0]['error']
before_work = read(BASE / 'baseline-L4mufk/observations.json')
assert before_work == [{'case': 'private', 'actors': 32, 'numericBytes': 224256, 'inputBytesAfter': 224256, 'copiedBytes': 224256}]
for source, snapshot in baseline['sourceSnapshots'].items():
    bind(baseline_path.parent / snapshot, baseline['hashes'][source])
bind(baseline_path)
bind(BASE / 'baseline-L4mufk/observations.json')

failed_path = ROOT / 'artifacts/engine-functional/R18/renderer-controller-port/run-n8uvGc/result.json'
failed = read(failed_path)
assert failed['status'] == 'FAIL' and len(failed['failures']) == 1
failed_raw = read(BASE / 'electron-JmU6s7/result.json')
assert failed_raw['status'] == 'FAIL' and 'read only property' in failed_raw['error']
bind(BASE / 'electron-JmU6s7/executed-probe.ts', failed['hashes']['scripts/engine/r18-renderer-controller-port-probe.ts'])
bind(failed_path)
bind(BASE / 'electron-JmU6s7/result.json')

cost_path = ROOT / 'artifacts/engine-functional/r18-studio-collector-cost/review-ft2qb6ew/record.json'
cost_ref = bind(cost_path, 'd4fcf09081929abdda863ee4e5cbc2966b74df6917395ab127fea68d12645dcc')
cost = read(cost_path)
cost_hashes = {str(Path(p).resolve()): h for p, h in cost['bindings'].items()}
out = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))
epochs = []
for source in ['studio/workspace/runtime-publication-subscription.ts', 'studio/workspace/native-runtime-publication.ts',
               'studio/workspace/native-runtime-controller-transport.ts', 'studio/resource-validation/native-controller-render.ts']:
    path = ROOT / source
    previous = baseline_path.parent / baseline['sourceSnapshots'][source]
    before_hash = sha(previous)
    assert cost_hashes[str(path)] == before_hash and before_hash != sha(path), source
    current = out / path.name
    current.write_bytes(path.read_bytes())
    diff = out / (path.name + '.diff')
    diff.write_text(''.join(difflib.unified_diff(previous.read_text(encoding='utf-8').splitlines(True),
        path.read_text(encoding='utf-8').splitlines(True), fromfile=source + ':before', tofile=source + ':after')), encoding='utf-8')
    epochs.append({'source': source, 'before': bind(previous), 'after': bind(current), 'diff': bind(diff)})
    bind(path)

protected = cost['protected']
for source, digest in protected.items():
    bind(ROOT / source, digest)
bind(Path(__file__))
review = {
    'identity': 'r18-renderer-controller-ownership-review/1', 'status': 'PASS_PRIVATE_RECEIVER_WORK_AND_SEMANTICS',
    'checks': checks, 'observations': observations, 'sourceEpochs': epochs,
    'scope': 'Existing private MessagePort selector now reaches complete numeric admission. It consumes and detaches fixed receiver storage instead of copying; default callers still copy. No SDK/wire/limits/cache change.',
    'electronScope': 'Actual isolated Electron installed renderer receiver with real browser MessagePort; private bridge open/close stubs bypass contextBridge/main authorization. No full Workbench rendering or numerical performance qualification.',
    'preservedFailures': [
        {'path': str(baseline_path), 'kind': 'EXPECTED_PRODUCT_FAILURE_BASELINE', 'failed': 1},
        {'path': str(failed_path), 'kind': 'HARNESS_FROZEN_INPUT_MUTATION', 'failed': 1, 'resolution': 'Clone frozen packed wire before deliberate corruption. Final typed probe passes.'}],
    'historicalCost': {**cost_ref, 'applicability': 'BEFORE_FIX_NUMERICAL_BASELINE', 'changedProductFiles': 4,
        'remaining': 'About34Tick/s and32ms host P95 are pre-fix common-probe measurements. No post-fix throughput, whole-frame, GPU, input-latency or memory-qualification claim.'},
    'summary': {'newCasesPassed': 5, 'unchangedRegressionCasesPassed': 19, 'refreshRepetitionsPassed': 6,
        'numericCopyBytesPerFull32ActorPacketBefore': 224256, 'numericCopyBytesPerFull32ActorPacketAfter': 0,
        'newCaches': 0, 'formalProgress': '33/48', 'scopedOriginalCases': {'R17': 21, 'R18': 15}},
    'bindings': bindings, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False,
}
review_path = out / 'record.json'
save(review_path, review)
ref = {'status': review['status'], 'path': str(review_path), 'sha256': sha(review_path), 'summary': review['summary'],
       'originalCases': ['P91-01-C3', 'P91-02-C1', 'P92-01-C4'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
registration = Path(tempfile.mkdtemp(prefix='registration-', dir=BASE))
changes = []
for name in ['R16-ACCEPTANCE-V2-STATUS.json', 'R18-INDEPENDENT-CONSTRUCTION-STATUS.json', 'ENGINE-DELIVERY-QUEUE-v1.json']:
    path = ROOT / 'docs/testing' / name
    before = path.read_bytes()
    (registration / name).write_bytes(before)
    data = read(path)
    formal = data.get('formalProgress')
    assert data['formalAdmission'] is False and data['qualification'] == 'NOT_RUN'
    data['currentRendererControllerOwnership'] = ref
    data['currentStudioCollectorCost']['sourceApplicability'] = review['historicalCost']
    if name == 'R18-INDEPENDENT-CONSTRUCTION-STATUS.json':
        for case in data['originalCases']:
            if case['id'] in ref['originalCases']:
                case['currentExecution']['supplementalRendererControllerOwnership'] = ref
            if case['id'] == 'P92-01-C4':
                case['currentExecution']['supplementalStudioCollectorCost']['sourceApplicability'] = review['historicalCost']
    if name == 'ENGINE-DELIVERY-QUEUE-v1.json':
        row = next(row for row in data['queue'] if row['id'] == 'studio-frame-commit-association')
        row['currentRendererControllerOwnership'] = ref
        row['firstAction'] = ('Reuse completed collection/parity and18-window pre-fix numerical baseline. Private renderer controller numeric copy is now removed:224256 to0bytes per full32actor packet, complete semantics and installed Electron receiver verified. Next use bounded current-source stage attribution to locate remaining host/UI/renderer cost, then fix proven work; do not call historical34Tick/s a post-fix result or repeat the unchanged18-window matrix. Complete fullframe/physical-input qualification separately. Independent bounded-memory calibration remains priority0; deferred GPU/audio and unavailable192DPI remain explicit.')
    assert data.get('formalProgress') == formal
    save(path, data)
    changes.append({'path': str(path), 'before': sha(registration / name), 'after': sha(path)})

path = ROOT / 'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md'
before = path.read_bytes()
(registration / path.name).write_bytes(before)
text = path.read_text(encoding='utf-8')
heading, rest = text.split('\n\n', 1)
note = ('2026-10-17 当前产品修复：私有 MessagePort 接收链已移除 32 角色完整包的第二次数值缓冲区复制，'
        '每包复制量由 224,256 字节降至 0；完整数值、负零、失败刷新、普通调用者隔离和真实 Electron 接收路径已核验。'
        '新增 5 个案例、原有 19 个回归案例及 6 次刷新回归重复通过。'
        f'证据见[接收所有权核验](../../{review_path.relative_to(ROOT).as_posix()})。'
        '下文 18 窗口约 34 Tick/秒、宿主 P95 约 32ms 是修复前基线；本次不宣称修复后已达 60Hz 或内存资格通过。'
        '正式仍为 33/48，原案例范围计数保持 R17 21/24、R18 15/24。')
path.write_text(heading + '\n\n' + note + '\n\n' + rest, encoding='utf-8')
changes.append({'path': str(path), 'before': sha(registration / path.name), 'after': sha(path)})
for source, digest in protected.items():
    assert sha(ROOT / source) == digest, source
for source, digest in bindings.items():
    assert sha(source) == digest, source
save(registration / 'record.json', {'identity': 'r18-renderer-controller-ownership-registration/1', 'review': ref,
    'changes': changes, 'verifiedBindings': len(bindings), 'formalProgress': '33/48', 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'review': str(review_path), 'registration': str(registration / 'record.json'), 'verifiedBindings': len(bindings)}))
