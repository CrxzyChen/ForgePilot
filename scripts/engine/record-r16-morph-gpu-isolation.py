"""Record one GPU diagnostic while preserving all selected default-adapter failures."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation'
run = BASE / 'prepared-e_7yb8f2'
prior = ROOT / 'artifacts/engine-functional/r16-original-export-animation/record-hnbmie5k'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json'); documents = old['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/26'
protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items(): assert digest(ROOT / p) == h, p
audit = read(run / 'audit-result.json'); policy = read(run / 'contract.json')
assert audit['status'] == 'PASS_MORPH_ALTERNATE_ADAPTER_EVIDENCE_AUDIT_ONLY' and audit['nativeDiagnosticStatus'] == 'PASS'
assert len(audit['cases']) == 5 and len(audit['controls']) == 9 and len(audit['nativeOutcomes']) == 1
for p, h in audit['hashes'].items(): assert digest(p) == h, p
port = copy.deepcopy(previous); port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/27'
relative = lambda p: str(Path(p).relative_to(ROOT)).replace('\\', '/')
receipt = relative(run / 'audit-result.json'); port['receipts'].append(receipt); port['receiptSha256'][receipt] = digest(run / 'audit-result.json')
port['contracts'].append(relative(run / 'contract.json'))
for key in ['directOriginalHarnessCaseExecutions', 'scopedNativeTestProcesses', 'diagnosticOnlyOriginalHarnessExecutions', 'strictAlternateGpuDiagnosticHarnessExecutions']:
    port[key] += 1
port['scopedAuditCases'] += 5; port['detachedFalseExecutionRejections'] += 9
scope = ('One same-binary alternative-adapter morph diagnostic passes all original assertions on Intel IrisXe/Vulkan13contexts: '
         'original failing Debugopt3 b32binary,17byte-identical independent neutral asset/reference copies,root-only fixture relocation, '
         'original mean<=0.1/fraction>2<=0.005 unchanged,all blink/smile/jaw-open and hash/path/override/seek/rebuild guards reached. '
         'Only owned child Vulkan driver changes; one prior main source snapshot explicitly bound,not current-source qualification. '
         'Smile meanNVIDIA0.1057080078125 versus Intel0.0976220703125; cross-adapter20235RGBApixels/23070channels differ,maxchannel5, '
         'GPU/driver combination experimentally affects current image error. HistoricalWebGLhardware provenance UNKNOWN, '
         'no driver bug/particular color stage/StudioRSS cause inferred; originalNVIDIAFAIL retained. '
         'Jaw-open branch newly reached on alternate adapter; no favorable-oracle/tolerance change and no selected default-case promotion. '
         'Five evidence cases/nine controls;one diagnostic native process. Selected112/109PASS/3FAIL,current37/prior75 unchanged; '
         '134direct/4nested/2default=140native,131eligible/3diagnostic. Default112/four closingFAIL/StudioGPU/RSS/two-host/formal remain unaccepted.')
port['scope'] += ' ' + scope; port['sourceEpoch'] += ' ' + scope
supplement = {k: copy.deepcopy(v) for k, v in audit.items() if k not in ['identity', 'hashes', 'cases', 'controls']}
supplement.update(identity='r16-morph-alternate-gpu-diagnostic-supplement/1', receipt=receipt, nativeReceipt=relative(run / 'result.json'),
                  testExecutableSha256=policy['executableSha256'], testBuildBinding=policy['buildBinding'],
                  nativeProcessCount=1, priorSourceEpoch=True, selectedDefaultOriginalOutcome='FAIL', selectedOriginalOutcomesChanged=False,
                  historicalProjectSdkAdmission=False, scopedAuditCaseCount=5, detachedControlCount=9, additionalNativeExecutions=0,
                  productRebuilt=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True)
port['morphAlternateGpuDiagnostic'] = supplement
append = dict(gaps=['2026-10-10: ' + scope], evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/32'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/32'])
before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-morph-gpu-isolation-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record); shutil.copyfile(ROOT / 'scripts/engine/verify-r16-morph-gpu-isolation-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert data['currentOriginalRustIgnoredExecutions'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port; data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port; write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items(): case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8'); (out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
