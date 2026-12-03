"""Reconcile revised fixed-count journeys; retain the original partial audit."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'

def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}
def write(p, value): (ROOT / p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

bindings = {}
def bind(p, expected=None):
    actual = sha(p)
    assert expected is None or actual == expected, (str(p), expected, actual)
    bindings[str(p)] = actual

assert len(sys.argv) == 3, 'Pass completed source/human and private result.json paths.'
paths = [Path(p) for p in sys.argv[1:]]
reports = [read(p) for p in paths]
prior_path = BASE / 'r17-player-diagnostic-commands-v10/host-partial-audit-yk3be2mu/audit.json'
prior = read(prior_path)
bind(prior_path)
assert prior['ordinaryDeliveryAcceptance'] == 'FAIL'
# Reuse the independently audited semantic checker without executing its
# one-shot registration. Its exact source is bound by the previous audit.
checker_path = ROOT / 'scripts/engine/record-r17-static-upload-host.py'
bind(checker_path, prior['hashes'][str(checker_path)])
module = ast.parse(checker_path.read_text(encoding='utf8'))
function = next(n for n in module.body if isinstance(n, ast.FunctionDef) and n.name == 'check_journey')
source = ast.unparse(function).replace('len(samples) == 64', 'len(samples) == 512').replace("'reads': 64", "'reads': 512")
old_gpu = "assert row['gpu']['value']['sample']['data']['format'] == 'native-player-gpu-observation/2'"
assert old_gpu in source
source = source.replace(old_gpu, "assert (row['gpu'].get('error', {}).get('code') == 'PLAYER_CONTROL_GPU_FRAME_DEFERRED' if 'error' in row['gpu'] else row['gpu']['value']['sample']['data']['format'] == 'native-player-gpu-observation/2')")
source = source.replace("'gpuTiming': 'ACTUAL_PASS_TIMING'", "'gpuTiming': 'DEFERRED_NO_TIMING_SAMPLE' if 'error' in row['gpu'] else 'ACTUAL_PASS_TIMING'")
exec(compile(source, str(checker_path) + ':revised-count-and-explicit-gpu-outcome', 'exec'), globals())

journeys = []
all_rows = []
for path, report, count in zip(paths, reports, [4, 2], strict=True):
    bind(path)
    assert report['status'] == 'PASS' and len(report['cases']) == count
    assert not report['failures'] and not report['skips'] and not report['changedInputs']
    assert all(c['status'] == 'PASS' for c in report['cases'])
    for p, h in report['hashes'].items(): bind(Path(p), h)
    for p, h in report['artifactHashes'].items(): bind(Path(p), h)
    rows = read(next(Path(p) for p in report['artifactHashes'] if p.endswith('observations.json')))
    journal_path = next(Path(p) for p in report['artifactHashes'] if p.endswith('operations.jsonl'))
    journal = [json.loads(line) for line in journal_path.read_text(encoding='utf8').splitlines()]
    assert len(rows) == count
    assert len(journal) == sum(len(row['requests']) for row in rows)
    for row, case in zip(rows, report['cases'], strict=True):
        assert row['id'] + '/' + row['entry'] == case['id']
        detail = check_journey(row, 'PASS')
        assert case['details'] == dict(liveReads=512, events=detail['events'], normalCloses=2)
        ops = [op for op in journal if op['id'] == row['id'] and op['entry'] == row['entry']]
        assert len(ops) == len(row['requests'])
        last_received = -1
        for i, (op, request) in enumerate(zip(ops, row['requests'], strict=True)):
            assert op['sequence'] == i + 1
            assert op['receivedMs'] >= op['startedMs'] >= last_received
            last_received = op['receivedMs']
            assert {k:v for k,v in op.items() if k not in ['id','entry','sequence','startedMs','receivedMs']} == request
        reads = [op for op in ops if op['command'] == 'player.diagnostics.static-uploads' and 'value' in op]
        assert len(reads) == 512
        assert [op['value'] for op in reads] == row['samples']
        assert all(b['startedMs'] - a['receivedMs'] >= 24 for a,b in zip(reads, reads[1:]))
        journeys.append({'id': case['id'], **detail, 'journalOperations': len(ops)})
        all_rows.append(row)
assert len(journeys) == 6 and len({j['id'] for j in journeys}) == 6

negative = []
for name in ['missing-events', 'wrong-owner', 'resource-hash', 'dropped-event', 'forced-close', 'short-batch']:
    row = copy.deepcopy(all_rows[0])
    if name == 'missing-events':
        for s in row['samples']: s['sample']['data']['events'] = []
    elif name == 'wrong-owner': row['samples'][0]['sample']['owner'] = 'session:obsolete'
    elif name == 'resource-hash': next(s for s in row['samples'] if s['sample']['data']['events'])['sample']['data']['events'][0]['resource']['contentSha256'] = '0' * 64
    elif name == 'dropped-event': row['samples'][0]['sample']['data']['droppedEvents'] = 1
    elif name == 'forced-close': row['stop']['value']['forced'] = True
    else: row['samples'].pop()
    try: check_journey(row, 'PASS')
    except AssertionError: negative.append(name)
    else: raise AssertionError('Corrupt evidence accepted: ' + name)

# The previous schema/client/discovery/legacy checks cover unchanged production.
reuse = {}
for key in ['admission', 'discovery', 'oldAdmission', 'oldJourneys', 'checks']:
    item = prior['evidence'][key]
    bind(Path(item['path']), item['sha256'])
    report = read(Path(item['path']))
    for p,h in report.get('hashes', {}).items():
        if sha(p) != h:
            assert key == 'checks' and Path(p).name == 'check-r17-player-diagnostic-commands-v10.mjs'
            archived = BASE / 'r17-player-diagnostic-commands-v10/host-partial-audit-yk3be2mu/checker-before-sampling-v2.mjs'
            bind(archived, h)
        else: bind(Path(p), h)
    for p,h in report.get('artifactHashes', {}).items(): bind(Path(p), h)
    reuse[key] = item
diagnostic_path = BASE / 'r17-player-diagnostic-commands-v10/sampling-diagnostic-5vybhW/result.json'
diagnostic = read(diagnostic_path)
bind(diagnostic_path)
assert diagnostic['design'] == [25, 0, 0, 25] and diagnostic['status'] == 'DIAGNOSTIC_COMPLETE'
for p,h in diagnostic['hashes'].items(): bind(Path(p), h)
assert [sum(len(s['sample']['data']['events']) for s in row['samples']) for row in diagnostic['rows']] == [2,2,0,1]
for row in diagnostic['rows']:
    assert len(row['samples']) == 64 and row['close']['graceful'] and not row['close']['forced']
contracts = [Path('docs/design/' + name) for name in ['R17-PLAYER-DIAGNOSTIC-COMMANDS-v10.json','R17-STATIC-UPLOAD-HOST-FIXTURE-v1.json','R17-STATIC-UPLOAD-GPU-OUTCOME-CASE-v1.json','R17-STATIC-UPLOAD-SAMPLING-v2.json']]
for p in contracts: bind(p)
bind(Path(__file__))
for p,h in prior['protected'].items(): bind(Path(p), h)
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert status['currentPlayerDiagnosticCommandsV10']['audit']['sha256'] == sha(prior_path)
out = Path(tempfile.mkdtemp(prefix='host-delivery-audit-', dir=BASE / 'r17-player-diagnostic-commands-v10'))
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
limits = prior['limitations'][1:]
limits.insert(0, 'Revised fixed512-read journeys prove scoped ordinary delivery, not complete upload history, no sampling reliability guarantee or performance qualification. Prior64-read acceptance remains failed and retained; no failed row is replaced in its original batch.')
audit = dict(identity='r17-static-upload-host-delivery-audit/2', status='SCOPED_STATIC_UPLOAD_HOST_MCP_VERIFIED', prior=ref(prior_path),
             evidence=[ref(p) for p in paths], reusedChecks=reuse, diagnostic=ref(diagnostic_path), contracts=[ref(p) for p in contracts],
             journeys=journeys, counts=dict(journeys=6, reads=3072, events=sum(j['events'] for j in journeys), normalCloses=12, gpuTimingSamples=sum(j['gpuTiming']=='ACTUAL_PASS_TIMING' for j in journeys), gpuDeferred=sum(j['gpuTiming']=='DEFERRED_NO_TIMING_SAMPLE' for j in journeys)),
             corruptionControls=negative, hashes=bindings, protected=prior['protected'], limitations=limits,
             ordinaryDeliveryAcceptance='PASS_REVISED_FIXED_512_READ_SCOPE', qualification='NOT_RUN', formalAdmission=False)
write(out / 'audit.json', audit)
entry = dict(status=audit['status'], contract=ref(contracts[0]), samplingContract=ref(contracts[-1]), audit=ref(out / 'audit.json'), priorPartialAudit=ref(prior_path), implementation='HOST_MCP_VERIFIED_STATIC_SOURCE_AND_GUI_PENDING', remaining=limits, ordinaryDeliveryAcceptance=audit['ordinaryDeliveryAcceptance'], qualification='NOT_RUN', formalAdmission=False)
status['currentPlayerDiagnosticCommandsV10'] = entry
assembly['references']['playerDiagnosticCommandsV10'] = entry
note = '静态上传宿主补验：时序诊断25/0/0/25ms四组各64次读取得到2/2/0/1事件，取消等待不能消除空批次。冻结采样v2后逐条追加原始JSONL、每旅程固定512次/25ms，人工/源码4/4及隔离应用2/2通过，3072读取逐条与原始日志对齐、12次正常见证关闭。原64读取失败及强制清理完整保留；新证据仅覆盖交付，不等于全量历史、采样可靠性或性能资格。静态资源源码校验与工作台展示待实现，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']: case['reconciliation'] += ' ' + note
status['next'] = '静态上传宿主/MCP已完成修订采样范围内交付；继续静态资源当前源码校验和工作台展示，再覆盖网格实例、动态材质、控制器等上传及观察扰动资格。正式R16依赖、内存校准、隔离类型/模式缺口及R18待验收保持，第二真实音频设备继续暂缓。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading,newline,rest = (ROOT / docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT / docs[2]).write_text(heading+newline+'\n2026-10-13 R17静态上传交付：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped = map(read, docs[:2])
for key in ['currentPlayerDiagnosticCommandsV10','next','currentOriginalCaseAssembly']: actual[key] = before_status[key]
assert actual == before_status
mapped['references']['playerDiagnosticCommandsV10'] = before_assembly['references']['playerDiagnosticCommandsV10']
mapped['remainingWork'] = before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation'] == old['reconciliation']+' '+note
        case['reconciliation'] = old['reconciliation']
assert mapped == before_assembly
for p,h in prior['protected'].items(): assert sha(p) == h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps({'audit':entry['audit'],'status':entry['status'],'counts':audit['counts']}))
