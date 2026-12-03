"""Audit actual committed/uncommitted transport outcomes, not inferred rollback."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROCESS = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-3ggx4b6c/result.json'
PROFILE = ROOT / 'docs/testing/R17-MCP-WRITE-TRANSPORT-v1.json'


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def lines(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


process, profile = read(PROCESS), read(PROFILE)
gate = read(process['actorReceipt'])
for report in [process, gate]:
    for p, h in {**report['hashes'], **report.get('artifactHashes', {})}.items(): assert sha(p) == h, p
prepared_path = next(p for p in process['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
samples = lines(PROCESS.parent / 'samples.jsonl')
events = lines(PROCESS.parent / 'process-events.jsonl')
for i, c in enumerate(gate['cases']):
    assert c['details'] == read(PROCESS.parent / (c['id'] + '.json'))
    for filename, value in c['details']['finalReceipts'].items():
        path = PROCESS.parent / f'project-{i}/.aigame/local/transaction-receipts' / filename
        assert sha(path) == value['hash'] and read(path) == value['receipt']


def audit(data):
    r, g, rows = data['process'], data['gate'], data['samples']
    assert g['status'] == 'PASS' and [c['id'] for c in g['cases']] == profile['cases']
    assert all(c['status'] == 'PASS' for c in g['cases']) and g['failures'] == g['skips'] == g['changedInputs'] == []
    assert g['qualification'] == 'NOT_RUN'
    for i, c in enumerate(g['cases']):
        d = c['details']
        assert d['exit'] == dict(code=1, signal=None) and not d['originalKilled'] and d['lostApplyReplyAbsent']
        assert d['initialPagedReview'] == (i != 0) and d['fullReviewPreserved']
        assert d['initialTransactionCount'] == (0 if i == 2 else 1)
        assert d['recoveredStatus'] == ('awaitingApproval' if i == 2 else 'applied')
        assert d['duplicateApplyNoNewTransaction'] == (i < 2) and d['expiredProofRejected'] == (i == 2)
        assert d['restored'] and d['reportUnchanged'] and len(d['finalReceipts']) == 2
        assert not d['automaticRollback'] and d['inFlightTransactionInterruption'] == d['performanceQualification'] == 'NOT_RUN'
        assert len(d['diagnostics']) == 1
        error = d['diagnostics'][0]
        assert error['code'] == ('MCP_OUTPUT_BACKPRESSURE' if i == 2 else 'MCP_OUTPUT_WRITE_FAILED')
        assert error['operationStatus'] == 'MAY_HAVE_COMPLETED' and error['retry'] == 'RECONCILE_FIRST'
        committed = d['committedReceipt']
        assert committed['identity']['purpose'] == 'apply'
        after = hashlib.sha256(('a' * profile['sizes'][i]).encode()).hexdigest()
        assert committed['files'] == [dict(path='notes/transport.txt', beforeHash=None, afterHash=after)]
        assert sum(value['receipt'] == committed for value in d['finalReceipts'].values()) == 1
        inverse = next(v['receipt'] for v in d['finalReceipts'].values() if v['receipt'] != committed)
        assert inverse['files'] == [dict(path='notes/transport.txt', beforeHash=after, afterHash=None)]
        assert inverse['identity']['ownerId'] != committed['identity']['ownerId']
    assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
    assert r['qualification'] == r['activeMutationQuiescence'] == r['observerEquivalence'] == r['retentionQualification'] == 'NOT_RUN'
    assert r['coverage']['samples'] == len(rows) and r['coverage']['unavailable'] == r['coverage']['late'] == []
    assert len(r['roots']) == len(r['electronRootKeys']) == 6
    assert len([e for e in data['events'] if e['kind'] == 'attempt-after-terminal']) == 1
    owners, admitted = r['observedOwners'], set(r['roots'])
    for key, root in r['roots'].items():
        assert key == f"{root['pid']}:{root['birth']}"
        assert root['beforeUnixMs'] - 1 <= (int(root['birth'])-116444736000000000)/10000 <= root['afterUnixMs'] + 1
    while True:
        added = {key for key, p in owners.items() if key not in admitted and any(owners[parent]['pid'] == p['parent'] and int(owners[parent]['birthFileTime100ns']) <= int(p['birthFileTime100ns']) for parent in admitted)}
        if not added: break
        admitted.update(added)
    assert admitted == set(r['productOwnerKeys'])
    for row in rows:
        assert row['sample']['status'] == 'MEASURED' and row['sample']['observation']['uncertainAncestry'] == []
        assert row['startedNs'] - row['dueNs'] <= 100_000_000
    for row in rows[-5:]:
        assert all(f"{p['pid']}:{p['birthFileTime100ns']}" not in admitted for p in row['sample']['observation']['processes'])
    assert r['retirement']['consecutiveEmptySamples'] == 5 and r['retirement']['elapsedMs'] <= 15000


data = dict(process=process, gate=gate, samples=samples, events=events)
audit(data)
controls = []
mutations = {
    'lost-committed-state': lambda d: d['gate']['cases'][0]['details'].update(recoveredStatus='awaitingApproval'),
    'late-apply-committed': lambda d: d['gate']['cases'][2]['details'].update(initialTransactionCount=1),
    'duplicate-apply-wrote': lambda d: d['gate']['cases'][1]['details'].update(duplicateApplyNoNewTransaction=False),
    'expired-proof-accepted': lambda d: d['gate']['cases'][2]['details'].update(expiredProofRejected=False),
    'false-rollback': lambda d: d['gate']['cases'][0]['details'].update(automaticRollback=True),
    'inverse-not-bound': lambda d: next(iter(d['gate']['cases'][1]['details']['finalReceipts'].values()))['receipt']['files'][0].update(afterHash='0'*64),
    'retained-child': lambda d: d['samples'][-1]['sample']['observation']['processes'].append(copy.deepcopy(d['process']['observedOwners'][d['process']['productOwnerKeys'][0]])),
    'in-flight-overclaim': lambda d: d['gate']['cases'][0]['details'].update(inFlightTransactionInterruption='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-write-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
commands = [['node', 'node_modules/oxlint/bin/oxlint', 'scripts/engine/check-r17-mcp-write-transport.mjs'],
            ['node', '--check', 'scripts/engine/check-r17-mcp-write-transport.mjs']]
checks = []
for i, command in enumerate(commands):
    p = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW, timeout=30)
    (out / f'check-{i}.txt').write_text(p.stdout + p.stderr, encoding='utf8')
    checks.append(dict(command=command, exitCode=p.returncode)); assert p.returncode == 0
record = dict(identity=profile['identity'], status='PASS_SCOPED_WRITE_TRANSPORT_BOUNDARIES', processReceipt=str(PROCESS), actorReceipt=process['actorReceipt'], prepared=prepared_path,
              productChanged=False, cases=profile['cases'], passed=3, checks=checks, negativeControls=controls,
              observedProductOwners=len(process['productOwnerKeys']), coverage=process['coverage'], retirement=process['retirement'],
              meaning='Two writes committed before actual broken-pipe response failure and reconciled after reconnect. One request attempted after known output failure remained uncommitted. All review, receipt, retry rejection and explicit inverse checks passed.',
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['No transaction interrupted during its synchronous commit', 'No arbitrary mutation/rollback or worker quiescence guarantee', 'No2second cancellation performance qualification', '100ms OS snapshots may miss short-lived children; observer equivalence unmeasured', 'No installed distribution/media/memory retention qualification'],
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(), PROCESS, Path(process['actorReceipt']), PROFILE, Path(prepared_path)]})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), passed=3, negativeControls=len(controls))))
