"""Verify scoped repair evidence and append it without admitting original cases."""
import copy
import hashlib
import json
import math
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-contract-portability-repair'
bindings, cache = {}, {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    path = Path(path).resolve()
    stat = path.stat()
    key = (str(path), stat.st_size, stat.st_mtime_ns)
    if key not in cache:
        with path.open('rb') as stream:
            cache[key] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[key]


def ref(path):
    path = Path(path).resolve()
    return {'path': path.relative_to(ROOT).as_posix(), 'sha256': sha(path)}


def verify(hashes):
    for path, digest in hashes.items():
        assert sha(path) == digest, path
        bindings[str(Path(path).resolve())] = digest


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


baseline_path = BASE / 'current-baseline-oxwpj8rh/baseline.json'
baseline = read(baseline_path)
assert [c['status'] for c in baseline['cases']] == ['FAIL', 'PASS', 'FAIL']
assert '37 !== 0' in baseline['cases'][0]['error']
assert not baseline['changedInputs'] and not baseline['skips']
baseline_sources = baseline_path.parent / 'source-snapshots'
changed = []
for path, old_sha in baseline['before']['hashes'].items():
    source = Path(path)
    old = baseline_sources / source.relative_to(ROOT)
    assert sha(old) == old_sha
    if sha(source) != old_sha:
        assert source.parent == ROOT / 'studio/contracts' or source in [ROOT / 'scripts/r10/contract-evolution.ts', ROOT / 'docs/design/ENGINE-CONTRACT-EVOLUTION.json']
        changed.append({'path': source.relative_to(ROOT).as_posix(), 'before': ref(old), 'afterSha256': sha(source)})
assert sha(ROOT / 'schemas/game-sdk-description.schema.json') == '8d5e3a6e17c706617b78668b666ef1073fee149a5de5bc248a749cb0ce3ebd9b'
assert sha(ROOT / 'scripts/check-r10-architecture-contracts.ts') == baseline['before']['hashes'][str(ROOT / 'scripts/check-r10-architecture-contracts.ts')]

checks_path = BASE / 'checks-5xkrsnjn/result.json'
checks = read(checks_path)
verify(checks['hashes'])
assert not checks['changedInputs'] and len(checks['checks']) == 16
assert all(c['exitCode'] == 0 for c in checks['checks'][:-1])
assert checks['checks'][-1]['exitCode'] == 1
assert 'Cargo.toml' in (checks_path.parent / '15.stderr.txt').read_text(encoding='utf8')
gate_paths = []
for i in range(1, 15):
    text = (checks_path.parent / f'{i:02d}.stdout.txt').read_text(encoding='utf8').strip()
    gate_paths.append(Path(text.split('; ')[-1]) / 'result.json')
gate_paths.append(ROOT / 'artifacts/engine-functional/R16/ui-host-v2/run-u2nDsF/result.json')
decode_path = BASE / 'decode-host-_vi8ncnh/result.json'
decode = read(decode_path)
assert decode['exitCode'] == 0
verify(decode['hashes'])
gate_paths.append(Path((decode_path.parent / 'stdout.txt').read_text(encoding='utf8').strip().split('; ')[-1]) / 'result.json')
extra_path = BASE / 'source-regressions-tognai93/result.json'
extra = read(extra_path)
verify(extra['hashes'])
assert not extra['changedInputs'] and len(extra['checks']) == 5
for i, row in enumerate(extra['checks']):
    assert row['exitCode'] == 0
    gate_paths.append(Path((extra_path.parent / f'{i}.stdout.txt').read_text(encoding='utf8').strip().split('; ')[-1]) / 'result.json')
gates = []
for path in gate_paths:
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs'], path
    assert gate['cases'] and all(c['status'] == 'PASS' for c in gate['cases'])
    verify(gate['hashes'])
    verify(gate.get('artifactHashes', {}))
    gates.append({'result': ref(path), 'caseIds': [c['id'] for c in gate['cases']], 'passed': len(gate['cases']), 'skips': 0})
assert sum(g['passed'] for g in gates) == 123
ui_process_path = BASE / 'ui-process-locmcitr/result.json'
ui_process = read(ui_process_path)
verify(ui_process['hashes'])
assert ui_process['status'] == 'SCOPED_CURRENT_UI_PROCESS_AND_SIX_UNITS_VERIFIED'
assert len(ui_process['rustCases']) == 6 and all(status == 'ok' for _, status in ui_process['rustCases'])
binary = ui_process['cases'][0]['details']['processBinary']
assert sha(binary['path']) == binary['sha256']

lint_path = BASE / 'lint-cxu5b6pf/result.json'
lint = read(lint_path)
assert lint['exitCode'] == 0
verify(lint['hashes'])
lint_review_path = BASE / 'evolution-lint-review-ai7mki1l/review.json'
lint_comparison_path = lint_review_path.parent / 'default-comparison.json'
lint_review, lint_comparison = read(lint_review_path), read(lint_comparison_path)
assert lint_review['status'] == 'TWO_PREEXISTING_SYNTAX_FINDINGS_UNCHANGED'
assert lint_comparison['sameNormalizedFindings'] and len(lint_comparison['priorFindings']) == 46
assert lint_review['checks'][0]['sourceSha256'] == sha(ROOT / 'scripts/r10/contract-evolution.ts')

cost_path = BASE / 'primitive-cost-a4jvew/result.json'
cost = read(cost_path)
verify(cost['hashes'])
verify(cost['artifacts'])
assert cost['status'] == 'COLLECTED_INDEPENDENT_REVIEW_REQUIRED'
assert len(cost['actors']) == 3 and all(row['exitCode'] == 0 and not row.get('error') for row in cost['actors'])
texts = {'ascii-frame': ' ' * 540672, 'unicode-frame': '界😀' * (540672 // 7) + 'a' * (540672 % 7), 'compact-json-limit': '{"message":"' + 'a' * (1048576 - 14) + '"}'}
order = [(fixture, method) for fixture in texts for method in ['portable-count', 'native-count'] + ([] if fixture == 'compact-json-limit' else ['portable-decode', 'native-decode'])]
distributions = []
for repetition in range(1, 4):
    row = read(cost_path.parent / f'actor-{repetition}.json')
    assert row['status'] == 'PASS' and row['repetition'] == repetition
    assert [(g['fixture'], g['method']) for g in row['groups']] == (order[::-1] if repetition == 2 else order)
    for group in row['groups']:
        text = texts[group['fixture']]
        raw = text.encode('utf8')
        assert group['inputBytes'] == len(raw) and group['inputSha256'] == hashlib.sha256(raw).hexdigest()
        assert len(group['samples']) == 108
        expected = {'kind': 'number', 'value': len(raw)} if group['method'].endswith('count') else {'kind': 'string', 'codeUnits': len(text.encode('utf-16-le')) // 2}
        for i, sample in enumerate(group['samples']):
            assert sample['index'] == i and sample['phase'] == ('warm' if i < 8 else 'measured')
            assert sample['result'] == expected and sample['elapsedMs'] == sample['endedMs'] - sample['startedMs'] >= 0
            if i:
                assert sample['startedMs'] >= group['samples'][i - 1]['endedMs']
        samples = sorted(s['elapsedMs'] for s in group['samples'][8:])
        summary = {'n': 100, 'p50': samples[49], 'p95': samples[94], 'max': samples[-1]}
        assert group['summary'] == summary
        distributions.append({'repetition': repetition, 'fixture': group['fixture'], 'method': group['method'], 'summary': summary})
assert len(distributions) == 30

docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
parent_ref = status['currentPlayerUploadGuiCost']['audit']
parent_path = ROOT / parent_ref['path']
assert sha(parent_path) == parent_ref['sha256'] == '11f1f52a1ccb23b047657e1214ab5d0ad13752a8e9525b5a53a102c6f5a8f4d2'
parent = read(parent_path)
verify(parent['protected'])
allowed_changes = {str((ROOT / c['path']).resolve()) for c in changed}
historical_mismatches = []
for path, digest in parent['hashes'].items():
    if sha(path) != digest:
        assert str(Path(path).resolve()) in allowed_changes, path
        historical_mismatches.append({'path': path, 'historicalSha256': digest, 'currentSha256': sha(path)})
assert len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
assert 'currentContractPortabilityRepair' not in status
out = Path(tempfile.mkdtemp(prefix='audit-', dir=BASE))
for path in docs:
    (out / ('before-' + path.name)).write_bytes(path.read_bytes())
cost_review = {'identity': 'r17-portable-utf8-cost-review/1', 'status': 'SCOPED_PRIMITIVE_COST_VERIFIED', 'matrix': ref(cost_path), 'counts': {'freshProcesses': 3, 'distributions': 30, 'measured': 3000, 'warm': 240}, 'distributions': distributions, 'scope': cost['scope'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'primitive-cost-review.json', cost_review)
limitations = [
    'Current unchanged original P65-02 failure baseline had37 isolated diagnostics and a schema chain mismatch, with C2 passing. Three original cases now pass. Historical22diagnostic evidence remains historical; no old report or assertion was rewritten.',
    'UTF-8 byte limits, fatal decoding, BOM handling, raw surrogate replacement versus JSON escaping, and COMPLETE/OMITTED semantics remain. Tests run with host codec globals absent, all Unicode scalars, exhaustive one/two-byte sequences, malformed/random inputs, offset views and540672byte frames. No Node/DOM ambient library was added to isolated contract compilation.',
    'NativeUiDeliveryV2 retains AbortSignal and actual host objects. Only the ES-only structural declaration is added; real Node/DOM interfaces merge their complete types. Both environment compilations and original five UI host cases pass. The obsolete Cargo-bound fixture rejection and discarded narrowed signal type remain recorded.',
    'Schema bytes and public protocol versions are unchanged. The exact R16 project10/audio2 ledger addition traverses preserved R15/R14 hashes. Fourteen negative metadata/schema controls reject forged, missing, duplicate or unrelated changes; the R15 predecessor is explicitly reconstructed, not an original capture.',
    'Changed contracts and new tests lint pass. Direct lint of the architecture evolution helper retains46 normalized diagnostics identical to its preserved prior copy, including two unchanged syntax findings. This is not a clean full lint result; complete current tsc and the actual dependency guard separately pass.',
    'Primitive latency is diagnostic only. Portable ASCII counting/decoding is slower than the native oracle in these maximum-payload samples; no optimization or zero-cost claim. Thirty distributions and every sample remain, without a new tolerance or full performance qualification.',
    'Earlier host/GUI measurements remain bound to their pre-repair source and private application bytes. Changed source bindings are listed; do not promote those observations to current source-service performance. R17 original mappings, R16 dependency, second physical audio deferral, full frame/memory/observer qualification and formal33/48 remain unchanged.',
]
audit = {'identity': 'r17-contract-portability-repair-audit/1', 'status': 'SCOPED_CONTRACT_PORTABILITY_AND_SCHEMA_CHAIN_REPAIRED', 'functional': 'TARGETED_PASS', 'workloadCapacity': 'DECLARED_BYTE_BOUNDARIES_PRESERVED_NOT_FULL_CAPACITY_QUALIFICATION', 'performanceQualification': 'NOT_RUN', 'diagnostic': 'MEASURED', 'parent': ref(parent_path), 'baseline': ref(baseline_path), 'contract': ref(ROOT / 'docs/design/R17-CONTRACT-PORTABILITY-REPAIR-v1.json'), 'changes': changed, 'addedContract': ref(ROOT / 'studio/contracts/utf8.ts'), 'checks': ref(checks_path), 'gates': gates, 'coverage': {'gateCasesPassed': 123, 'currentRustUiUnitsPassed': 6, 'requiredSkips': 0, 'typecheckExitCode': 0}, 'uiProcess': ref(ui_process_path), 'sourceRegressions': ref(extra_path), 'decodeHost': ref(decode_path), 'lint': ref(lint_path), 'preexistingHelperLint': ref(lint_review_path), 'helperLintComparison': ref(lint_comparison_path), 'primitiveCost': ref(out / 'primitive-cost-review.json'), 'historicalMeasurementsChangedSourceBindings': historical_mismatches, 'hashes': bindings, 'protected': parent['protected'], 'limitations': limitations, 'recorder': ref(__file__), 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'audit': ref(out / 'audit.json'), 'remaining': limitations, 'qualification': 'NOT_RUN', 'formalAdmission': False}
note = '共享契约可移植性与R16发现schema演进链已局部修复：当前原P65-02基线37项隔离类型错误及schema哈希断链保留，原3案例现通过；123项针对性回归、6项当前UI进程单元及完整类型/真实依赖守卫通过。保留真实AbortSignal、UTF-8/JSON字节边界与拒绝语义，schema字节未变。30组最大负载原语耗时仅作诊断；旧宿主/GUI测量不自动覆盖改后源码。演进辅助脚本原有lint诊断单列未消除。正式33/48不变。'
status['currentContractPortabilityRepair'] = entry
assembly['references']['contractPortabilityRepair'] = entry
assembly['remainingWork']['functional-closure'] += ' ' + note
for case in assembly['cases']:
    if case['id'] == 'P89-02-C1':
        case['reconciliation'] += ' ' + note
status['next'] = '继续按P87–P89原案例核对功能关闭和当前入口覆盖，优先未覆盖的人类/GUI创作与审阅事务。共享契约及schema断链的局部修复已登记；旧宿主/GUI耗时保留其源码修订，后续当前性能资格需对应证据。R16依赖、第二真实音频暂缓及整帧/内存/观察扰动资格仍未关闭，正式33/48保持。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-14 R17契约修复：' + note + ' 见[局部修复审计](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8')
actual, mapped = map(read, docs[:2])
actual.pop('currentContractPortabilityRepair')
for key in ['next', 'currentOriginalCaseAssembly']:
    actual[key] = old_status[key]
assert actual == old_status
mapped['references'].pop('contractPortabilityRepair')
assert mapped['remainingWork']['functional-closure'] == old_assembly['remainingWork']['functional-closure'] + ' ' + note
mapped['remainingWork'] = old_assembly['remainingWork']
for case, original in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if case['id'] == 'P89-02-C1':
        assert case['reconciliation'] == original['reconciliation'] + ' ' + note
        case['reconciliation'] = original['reconciliation']
assert mapped == old_assembly
verify(parent['protected'])
write(out / 'registration.json', {'status': 'REGISTERED_WITH_ORIGINAL_CASES_UNCHANGED', 'audit': ref(out / 'audit.json'), 'documents': [ref(path) for path in docs], 'formalAdmission': False})
print(json.dumps({'audit': ref(out / 'audit.json'), 'coverage': audit['coverage'], 'historicalChangedSourceBindings': len(historical_mismatches)}))
