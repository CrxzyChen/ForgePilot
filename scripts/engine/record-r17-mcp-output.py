"""Audit asynchronous output, retain disproven queue inference and real failures."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


paths = {
    'initial': 'artifacts/engine-functional/R17/P88-02-mcp-output/run-MxnCy8/result.json',
    'diagnostic': 'artifacts/engine-functional/R17/P88-02-mcp-output/run-QO7Ai3/result.json',
    'baseline': 'artifacts/engine-functional/R17/P88-02-mcp-output-responsive/run-Esy1m1/result.json',
    'responsive': 'artifacts/engine-functional/R17/P88-02-mcp-output-responsive/run-M2PaHB/result.json',
    'capacity': 'artifacts/engine-functional/R17/P88-02-mcp-output-v2/run-XYc4YI/result.json',
    'owner': 'artifacts/engine-functional/R17/P88-02-mcp-output-owner/run-a49W1q/result.json',
    'terminalBaseline': 'artifacts/engine-functional/R17/P88-02-mcp-output-terminal/run-rsEDrH/result.json',
    'terminal': 'artifacts/engine-functional/R17/P88-02-mcp-output-terminal/run-aim4vS/result.json',
    'wire': 'artifacts/engine-functional/R17/P88-02-mcp-wire/run-ZtejgU/result.json',
    'wireBoundary': 'artifacts/engine-functional/R17/P88-02-mcp-wire-boundary/run-woBCCB/result.json',
    'review': 'artifacts/engine-functional/R17/P88-02-mcp-wire-review/run-oSyUfl/result.json',
    'errors': 'artifacts/engine-functional/R17/P88-02-mcp-error-return/run-hGuQEE/result.json',
    'testRun': 'artifacts/engine-functional/R17/P88-02-test-run-return/run-EaQDiM/result.json',
    'guard': 'artifacts/r10-architecture/P68-01/run-7Ews0F/result.json',
    'verification': 'artifacts/engine-functional/r17-mcp-output-verification/run-9crtu33w/result.json',
    'regressionProcess': 'artifacts/engine-functional/r17-mcp-output-regression/run-fxc6s3rn/result.json',
}
reports = {k: read(p) for k, p in paths.items()}
base = Path('artifacts/engine-functional/r17-mcp-output-record'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)).resolve()
server = 'studio/server/engine-mcp-server.ts'
old_server = out / 'pre-watchdog-engine-mcp-server.ts'
current_bytes = Path(server).read_bytes()
assert current_bytes.count(b"process.kill(process.pid, 'SIGKILL')") == 1
old_server.write_bytes(current_bytes.replace(b"process.kill(process.pid, 'SIGKILL')", b'process.exit(1)'))
assert sha(old_server) == reports['terminalBaseline']['hashes'][server]
for key, report in reports.items():
    for path, digest in report.get('hashes', {}).items():
        if report.get('scope') == 'BASELINE':
            actual = Path(paths[key]).parent / report['sourceSnapshots'][path]
        elif key == 'terminalBaseline' and path == server:
            actual = old_server
        else:
            actual = path
        assert sha(actual) == digest, (key, path)
    for path, digest in report.get('artifactHashes', {}).items():
        assert sha(path) == digest, path
for key in ['baseline', 'responsive', 'terminalBaseline', 'terminal']:
    reports[key]['process'] = read(next(p for p in reports[key]['artifactHashes'] if p.endswith('process.json')))
for key in ['initial', 'diagnostic']:
    path = next(p for p in reports[key]['artifactHashes'] if p.endswith('stalled-reader-burst-writes.jsonl'))
    reports[key]['events'] = [json.loads(line) for line in Path(path).read_text(encoding='utf-8').splitlines()]


def audit(data):
    for key, count in [('responsive', 1), ('capacity', 2), ('owner', 5), ('terminal', 1), ('wire', 3), ('wireBoundary', 5), ('review', 1), ('errors', 3), ('testRun', 3), ('guard', 4)]:
        r = data[key]
        assert r['status'] == 'PASS' and not r['failures'] and not r.get('skips') and not r.get('changedInputs')
        assert len(r['cases']) == count and len({c['id'] for c in r['cases']}) == count
        assert all(c['status'] == 'PASS' for c in r['cases'])
    for key in ['initial', 'diagnostic']:
        r = data[key]
        assert r['status'] == 'FAIL' and len(r['failures']) == 1 and not r['changedInputs']
        returns = [e for e in r['events'] if e['event'] == 'return']
        assert len(returns) == 8 and all(e['returned'] and e['writableLength'] == 0 for e in returns)
        assert max(e['pendingBytes'] for e in returns) == 33555480
    assert max(e.get('callElapsedMs', 0) for e in data['diagnostic']['events']) > 200
    assert data['baseline']['status'] == 'FAIL' and len(data['baseline']['failures']) == 1
    assert data['baseline']['process']['pingSubmittedWhileBlocked'] is False
    for key in ['baseline', 'responsive']:
        p = data[key]['process']
        assert p['exit'] == 0 and not p['killed'] and p['repliesAfterDrain'] == 2 and p['sourceUnchanged'] and p['reportUnchanged']
    assert data['responsive']['process']['pingSubmittedWhileBlocked'] is True
    c = data['capacity']['cases']
    assert c[0]['details']['actualWrites'] == 3 and c[0]['details']['peakPendingEncodedBytes'] == 12583305
    assert c[0]['details']['writeReturnedFalse'] == 3 and c[0]['details']['exit'] == 1
    assert c[1]['details']['completeReplies'] == 8 and c[1]['details']['peakPendingFrames'] == 1 and c[1]['details']['exit'] == 0
    owner = data['owner']['cases']
    assert owner[0]['details']['exactBytes'] == 16777216 and owner[0]['details']['plusOneRejected']
    assert owner[1]['details']['admitted'] == 16 and owner[1]['details']['seventeenthRejected']
    assert owner[2]['details']['mediaQualification'] == 'NOT_RUN' and owner[2]['details']['concurrentSecondRejected']
    assert owner[4]['details']['failedWriteNeverCommitted'] and owner[4]['details']['cancelledWriteNeverCommitted'] and owner[4]['details']['delayedCallbackRequired']
    assert data['terminalBaseline']['status'] == 'FAIL' and data['terminalBaseline']['process']['killed'] is True
    p = data['terminal']['process']; assert p['code'] == 1 and not p['killed'] and p['stdoutReadOnlyAfterExit']
    assert len(p['diagnostics']) == 1 and p['diagnostics'][0]['code'] == 'MCP_OUTPUT_BACKPRESSURE'
    assert p['diagnostics'][0]['operationStatus'] == 'MAY_HAVE_COMPLETED' and p['diagnostics'][0]['retry'] == 'RECONCILE_FIRST'
    terminal = data['terminal']['cases'][0]['details']
    assert terminal['freshReadExact'] and terminal['sourceWrites'] == 0 and terminal['cancellationPerformanceQualification'] == 'NOT_RUN'
    assert data['review']['cases'][0]['details']['exactSnapshotReconstructed'] and data['review']['cases'][0]['details']['noApprovalGranted']
    assert all(c['exitCode'] == 0 for c in data['verification']['checks'])
    assert all(c['exitCode'] == 0 and c['unchanged'] for c in data['regressionProcess']['checks'])


audit(reports)
controls = []
for label, mutate in [
    ('missing-case', lambda d: d['capacity']['cases'].pop()),
    ('hidden-skip', lambda d: d['responsive']['skips'].append('skip')),
    ('unresponsive-current', lambda d: d['responsive']['process'].update(pingSubmittedWhileBlocked=False)),
    ('over-budget-output', lambda d: d['capacity']['cases'][0]['details'].update(peakPendingEncodedBytes=33555480)),
    ('lost-normal-reply', lambda d: d['capacity']['cases'][1]['details'].update(completeReplies=7)),
    ('false-review-commit', lambda d: d['owner']['cases'][4]['details'].update(failedWriteNeverCommitted=False)),
    ('harness-killed-host', lambda d: d['terminal']['process'].update(killed=True)),
    ('rollback-overclaim', lambda d: d['terminal']['process']['diagnostics'][0].update(operationStatus='ROLLED_BACK')),
    ('performance-overclaim', lambda d: d['terminal']['cases'][0]['details'].update(cancellationPerformanceQualification='PASS')),
]:
    changed = copy.deepcopy(reports); mutate(changed)
    try:
        audit(changed)
    except AssertionError:
        controls.append({'id': label, 'status': 'REJECTED'})
    else:
        raise AssertionError(label)
actor = 'scripts/engine/check-r17-mcp-output-responsive.ts'
actor_before = Path(paths['baseline']).parent / reports['baseline']['sourceSnapshots'][actor]
code = "const fs=require('fs'),ts=require('typescript'),crypto=require('crypto');const emit=p=>ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}}).outputText;const a=emit(process.argv[1]),b=emit(process.argv[2]);if(a!==b)throw Error('Actor JS changed');console.log(JSON.stringify({emittedJavaScriptByteIdentical:true,sha256:crypto.createHash('sha256').update(a).digest('hex')}));"
actor_parity = json.loads(subprocess.check_output(['node', '-e', code, str(actor_before), actor], text=True, encoding='utf-8'))
before, after = reports['baseline']['hashes'], reports['responsive']['hashes']
assert sorted(p for p in before.keys() & after.keys() if before[p] != after[p]) == sorted([actor, str(Path(actor).resolve()), server])
assert before[actor] == before[str(Path(actor).resolve())]
assert after[actor] == after[str(Path(actor).resolve())]
assert [p for p in after.keys() - before.keys() if p.startswith('studio/')] == ['studio/server/mcp-output.ts']
terminal_actor = 'scripts/engine/check-r17-mcp-output-terminal.ts'
assert reports['terminalBaseline']['hashes'][terminal_actor] == reports['terminal']['hashes'][terminal_actor] == sha(terminal_actor)
for row in reports['regressionProcess']['checks']:
    assert sha(row['actor']) == row['sha256']
contracts = ['docs/design/R17-MCP-OUTPUT-CONTRACT-v1.json', 'docs/testing/R17-MCP-OUTPUT-BASELINE-v2.json', 'docs/testing/R17-MCP-OUTPUT-FAILURE-PROFILE-v1.json', 'docs/testing/R17-MCP-OUTPUT-FAILURE-PROFILE-v2.json']
record = {
    'identity': 'r17-mcp-output-record/1', 'status': 'ASYNC_OUTPUT_CAPACITY_AND_FAILED_HOST_RETIREMENT_VERIFIED',
    'contracts': [{'path': p, 'sha256': sha(p)} for p in contracts],
    'evidence': {k: {'path': p, 'sha256': sha(p)} for k, p in paths.items()},
    'initialFinding': '33,555,480 pending-callback bytes with writableLength=0 and all writes returning true did not prove native buffered memory growth. Actual blocking write and absent ping dispatch motivated the corrected responsiveness baseline.',
    'current': {'responsiveCases': 1, 'capacityCases': 2, 'ownerLifecycleCases': 5, 'terminalCases': 1, 'regressionCases': 15, 'architectureCases': 4, 'slowReaderPendingBytes': 12583305, 'normalCompleteReports': 8, 'fatalToExitMs': reports['terminal']['process']['fatalToExitMs']},
    'actorParity': actor_parity,
    'failedCandidateReconstruction': {'path': str(old_server), 'sha256': sha(old_server), 'provenance': 'Reconstructed after the watchdog fix by exactly reversing its sole one-line edit; hash equals the original failed run binding. Original result untouched.'},
    'negativeAuditControls': controls,
    'sourceHashes': {p: sha(p) for p in [server, 'studio/server/mcp-output.ts', actor, terminal_actor, 'scripts/engine/check-r17-mcp-output-v2.ts', 'scripts/engine/check-r17-mcp-output-owner.ts', 'scripts/engine/r17-stdout-observer-v2.mjs', __file__]},
    'limitations': [
        'Outstanding output is limited to 16 frames/16 MiB, with an existing-capacity solitary larger frame exception. No global media/frame-size or total RSS qualification.',
        'Windows source Node path only. Bundled/native launcher delivery, active tool concurrency, stdin buffering and full construction/retention memory remain separate.',
        'The terminal watchdog terminates only its current failed MCP process after disposal/abort attempts. Active mutation/child-worker quiescence and rollback are not proven by read-only stored-report fixtures.',
        'Actual fatal-to-exit exceeded 2000 ms and is not a cancellation-performance PASS. Old partial output is not claimed complete.',
        'The first candidate used unsupported TypeScript parameter properties and failed startup; corrected to explicit private fields before functional qualification. The responsive actor later received type-only lint fixes; emitted JavaScript remains byte-identical to the frozen baseline.',
        'Legacy review null-vs-undefined failure from the prior turn remains retained; this turn verifies current protocol reconstruction, not a rewritten original test.',
    ],
    'formalAdmission': False, 'qualification': 'NOT_RUN',
    'formalProgress': {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'},
}
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'); status = read(status_path)
assert status['formalProgress'] == record['formalProgress']
status['currentMcpOutputLifecycle'] = {'path': str(target), 'sha256': sha(target)}
status['next'][1] = 'Source MCP output now uses an asynchronous owner with bounded outstanding submissions, preserved review callbacks and terminal retirement on permanently unread pipes. The initial deferred-callback count was not buffered-memory proof; corrected actual responsiveness baseline is retained. Next qualify bundled/native-launcher delivery and remaining input/progress/media capacities, then construction/retention memory; active mutation/worker quiescence and original cancellation timing remain unqualified.'
status['limitations'].append('MCP output cap is 16 frames/16 MiB with one pre-existing-capacity oversized frame allowed only when idle. Permanent unread output exits the failed source server after a watchdog; actual 2.036 s exit is not a 2 s cancellation PASS. Operations may have completed; no retry/rollback is automatic. See currentMcpOutputLifecycle.')
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(target)
