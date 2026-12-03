"""Freeze one canonical-product host check and explicit prior source mapping."""
import hashlib, json, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

spec = read(BASE / 'contract.json')
audit = read(BASE / 'audit-v2-result.json')
intent = read(BASE / 'adoption-intent.json')
assert audit['status'] == 'PASS_PRIVATE_HEADER_CANDIDATE_ONLY'
assert read(BASE / 'candidate-typecheck.json')['status'] == 'PASS'
assert sha(spec['source']) == sha(BASE / 'candidate-product.ts') == intent['afterSha256']
assert sha(BASE / 'before.ts') == spec['beforeSha256'] == intent['beforeSha256']
changed = []
for p, h in audit['hashes'].items():
    actual = sha(p)
    if actual != h:
        assert Path(p).resolve() == Path(spec['source']).resolve()
        assert h == spec['beforeSha256'] and actual == intent['afterSha256']
        changed.append(dict(source=p, beforeSha256=h, afterSha256=actual))
assert len(changed) == 1
out = Path(tempfile.mkdtemp(prefix='current-', dir=BASE))
(out / 'current').mkdir()
current = dict(spec)
current.update(identity='r16-current-canonical-host-snapshot-header/1', out=str(out),
               modes=['current'], sourceSha256=intent['afterSha256'],
               productChanged=True, admission='Four original private host semantic assertions on the canonical current product import; unchanged bounded ticks, checkpoint/restore and retirement.',
               priorCandidateContract=str(BASE / 'contract.json'),
               priorCandidateAudit=str(BASE / 'audit-v2-result.json'))
(out / 'contract.json').write_bytes((json.dumps(current, indent=2) + '\n').encode('utf8'))
currency = dict(identity='r16-host-header-exact-source-mapping/1',
                status='ONE_EXACT_SOURCE_ADOPTED_ALL_OTHER_BOUND_INPUTS_UNCHANGED',
                changedSources=changed, reusedPrivateWorkbench=str(BASE / 'workbench-v2/collection-receipt.json'),
                explanation='The private full Workbench build maps exactly the adopted product bytes at the canonical source path. Its other 704 main modules and all other bound sources, runtime/tool versions and fixture inputs are unchanged. Reuse is limited to its three original functional cycles and static row comparisons, not RSS/CPU/GPU/input qualification.',
                earlierStudioWholeSourceEpoch='PRIOR_EPOCH_NOT_AUTOMATIC_CURRENT_ADMISSION',
                nativeRustLedgerSourceCurrency='UNAFFECTED_NO_STUDIO_TS_IN_1682_INPUT_BINDINGS',
                qualification='NOT_RUN', formalAdmission=False)
(out / 'source-currency-review.json').write_bytes((json.dumps(currency, indent=2) + '\n').encode('utf8'))
bindings = {p: sha(p) for p in audit['hashes']}
extra = [BASE / 'audit-v2-result.json', BASE / 'candidate-typecheck.json',
         BASE / 'typecheck-candidate.mjs', BASE / 'adoption-intent.json',
         ROOT / 'scripts/engine/check-r16-current-host-header.ts', Path(__file__),
         out / 'contract.json', out / 'source-currency-review.json']
bindings.update({str(p): sha(p) for p in extra})
(out / 'bindings.json').write_bytes((json.dumps(bindings, indent=2) + '\n').encode('utf8'))
print(json.dumps(dict(root=str(out), bindings=len(bindings), productChanged=True, qualification='NOT_RUN')))
