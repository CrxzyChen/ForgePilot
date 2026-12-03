"""Record current first-use construction; preserve formal R16-R18 facts."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def absolute(p):
    p = Path(p)
    return p if p.is_absolute() else ROOT / p
def read(p): return json.loads(absolute(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with absolute(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, d): absolute(p).write_bytes((json.dumps(d, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def ref(p):
    p = absolute(p)
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p
def gate(p, count):
    r = read(p)
    assert r['status'] == 'PASS' and len(r['cases']) == count and not r['failures'] and not r['skips']
    assert all(c['status'] == 'PASS' for c in r['cases'])
    verify({**r['hashes'], **r.get('artifactHashes', {})})
    return {**ref(p), 'status': 'PASS', 'scope': r['scope'], 'cases': [dict(id=c['id'], status=c['status']) for c in r['cases']], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

source, bundled, replay, recording, load_failure = sys.argv[1:6]
prior_path = 'artifacts/engine-functional/r17-cold-control-followup-record/record-noetmjqz/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
protected = prior['protectedHashes']; verify(protected)
support = dict(sourceAuthoringParity=gate(source, 4), bundledAuthoringParity=gate(bundled, 4), nativeReplay=gate(replay, 3), nativeInputLog=gate(recording, 5), firstUseSemantics=gate('artifacts/engine-functional/R17/P88-01-typescript-first-use/run-qzYuxs/result.json', 5), loadFailure=gate(load_failure, 2), languageCoordinates=gate('artifacts/engine-functional/R16/language-position-work/run-MJHncp/result.json', 4))
type_path = 'artifacts/engine-functional/r17-cold-control-verification/run-qXd7Wa/result.json'
types = read(type_path); assert types['status'] == 'PASS' and len(types['roots']) == 39 and types['diagnostics'] == types['lintExitCode'] == 0
verify(types['hashes']); verify({str(absolute(type_path).parent / p): h for p, h in types['artifacts'].items()})
compiler_path = 'artifacts/r10-native-compiler-cache-v1/run-vj3TZE/result.json'
compiler = read(compiler_path); assert compiler['correctness'] == 'PASS'; verify(compiler['hashes'])
guard_path = 'artifacts/r10-architecture/P68-01/run-aUMtrG/result.json'
guard = read(guard_path); assert guard['status'] == 'PASS' and len(guard['cases']) == 4; verify({**guard['hashes'], **guard.get('artifactHashes', {})})
for key, p, scope in [('typeLint', type_path, '39 product roots and exact installed module identity'), ('originalCompilerCache', compiler_path, 'Original cache and real native project loader assertions'), ('dependencyGuard', guard_path, 'Actual TS and Cargo dependencies')]:
    support[key] = {**ref(p), 'status': 'PASS', 'scope': scope, 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

preparation_path = 'artifacts/engine-functional/r17-typescript-first-use/prepared-f3Edfl/preparation.json'
preparation = read(preparation_path); verify(preparation['baseline'])
changes = {}
for c in preparation['changes']:
    assert sha(c['beforeSnapshot']) == c['beforeSha256'] and sha(c['path']) == c['candidateSha256']
    changes[c['path']] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=ref(c['beforeSnapshot']), afterSha256=sha(c['path']))
assert len(changes) == 5

metrics = []
for mode, p in [('source', source), ('bundled', bundled)]:
    r = read(p); raw_path = next(p for p in r['artifactHashes'] if p.endswith('raw-samples.json')); raw = read(raw_path)
    assert len(raw['samples']) == 192
    for preset in ['2d', '3d', 'mixed']:
        for entry in ['human', 'ai']:
            rows = [s for s in raw['samples'] if s['preset'] == preset and s['path'] == entry and s['phase'] == 'measured']
            warm = [s for s in raw['samples'] if s['preset'] == preset and s['path'] == entry and s['phase'] == 'warm']
            assert len(rows) == 24 and len(warm) == 8 and all(s['status'] == 'PASS' for s in rows + warm)
            times = sorted(s['ms'] for s in rows)
            metrics.append(dict(execution=mode, preset=preset, path=entry, samples=24, p95Ms=times[22], budgetMs=1000, budgetStatus='PASS' if times[22] <= 1000 else 'FAIL', raw=ref(raw_path)))

base = ROOT / 'artifacts/engine-functional/r17-typescript-first-use-record'; base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
shutil.copyfile(absolute(status_path), out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
historical = {}
for key, s in status['support'].items():
    r = read(s['receipt']); bindings = {**r.get('hashes', {}), **r.get('artifactHashes', {})}
    drift = [p for p, h in bindings.items() if sha(p) != h]
    if drift:
        historical[key] = drift; s['currentWholeRecordedClosure'] = False
        s['applicability'] = 'Preserved at recorded source epoch; installed TypeScript first-use loading changes host source. No whole closure readmission.'
for p, c in changes.items():
    assert p in status['sourceChanges']
    status['sourceChanges'][p]['afterSha256'] = c['afterSha256']
status['support'].update({'typescriptFirstUse/' + k: v for k, v in support.items()})
contract_path = 'docs/design/R17-TYPESCRIPT-FIRST-USE-CONTRACT-v1.json'
status['supplementalContracts'].append(ref(contract_path))
status['originalFrozenContractSourceDrift'] = [dict(path=p, frozenSha256=h, currentSha256=sha(p)) for p, h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p) != h]
followup = dict(identity='r17-typescript-first-use-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), sourceChanges=changes, support=support, preparation=ref(preparation_path), contract=ref(contract_path), metrics=metrics, verification=dict(typeLint=ref(type_path), originalCompilerCache=ref(compiler_path), dependencyGuard=ref(guard_path)), diagnostics=[ref('artifacts/engine-functional/r17-proposal-worker-cpu/run-PI5uX4/report.json'), ref('artifacts/engine-functional/r17-proposal-worker-cpu/run-Ef5yEp/report.json')], preservedFailures=[ref('artifacts/engine-functional/R17/P88-01-typescript-first-use/run-SFfPDw/result.json'), ref('artifacts/engine-functional/r17-first-use-actor-launch-failure/run-87d13f005ca74a7096112b1926a9935f/result.json')], actorLaunches=[ref('artifacts/engine-functional/r17-first-use-bundled-background/run-a06ccd9924b94ca18e041e5acf54d4fa/launch.json'), ref('artifacts/engine-functional/r17-first-use-source-background/run-2ea224601575452596a36d7e61124817/launch.json')], historicalWholeClosureDrift=historical, claim='Actual compiler/parser load is deferred until use; same installed module object, compiler options, emission, diagnostics and cache identity. Locks, approval, audit, inverse, validation and one-shot worker isolation unchanged.', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['implementation'].append('Load the same installed TypeScript API at actual compiler/parser use. Cold source-only edits, text search and valid JSON perform zero TypeScript loads.')
status['record'] = str((out / 'record.json').relative_to(ROOT)).replace('\\', '/')
status['next'] = ['Continue remaining independent control budget/child RSS/queue qualification under original criteria.', 'R16 root cause and original failed/ignored cases remain unresolved; second physical audio output DEFERRED_NOT_RUN.', 'Formal R17/R18 dependencies and 33/48 accepted progress remain unchanged.']
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies']

documents = prior['documents']; before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(absolute(p), out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument']['receiptSha256'] == prior['statusDocument']['receiptSha256']
write(status_path, status)
for p in documents:
    d = read(p); port = d['r17IndependentConstructionSourceDrift']
    port['statusDocument'] = ref(status_path); port['sourceChanges'] = status['sourceChanges']; write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current = read(p); previous = read(out / Path(p).name)
    port = current.pop('r17IndependentConstructionSourceDrift'); before = previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path); before.pop('statusDocument')
    assert port.pop('sourceChanges') == status['sourceChanges']; before.pop('sourceChanges'); assert port == before
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(protected)
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
record = dict(identity='r17-typescript-first-use-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=protected, followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, mirrors=len(mirrors), protectedPaths=len(protected)), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
print(json.dumps(dict(record=str(out / 'record.json'), status=record['status'], metrics=metrics, formalProgress=status['formalProgress'])))
