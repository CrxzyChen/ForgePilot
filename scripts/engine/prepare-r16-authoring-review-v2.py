"""Adapt the original R16 authoring fixture to the installed full-review protocol."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
original = ROOT/'scripts/engine/check-r16-authoring-apply-audit.ts'
baseline = ROOT/'artifacts/engine-functional/R16/authoring-apply-audit/run-DQhRTv/result.json'
old = json.loads(baseline.read_text(encoding='utf-8'))
assert [c['status'] for c in old['cases']] == ['FAIL', 'PASS', 'FAIL', 'FAIL', 'PASS']
base = ROOT/'artifacts/engine-functional/r16-current-authoring-review'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
source = original.read_text(encoding='utf-8')
helper = """
async function fullReview(client: ReturnType<typeof nativeMcpClient>, proposal: StudioChangeSet) {
  const value = await client.call<any>('change.read', { id: proposal.id });
  if (value.version !== 'changeset-review/2') return {};
  const m = value.delivery;
  const binding = { id: proposal.id, proposalHash: proposal.proposalHash, session: m.session };
  let text = '';
  for (let index = 0; index < m.pageCount; index++) {
    const page = await client.call<any>('change.review_page', {...binding, index});
    assert.equal(page.offset, text.length);
    assert.equal(page.fragmentHash, createHash('sha256').update(page.jsonFragment).digest('hex'));
    assert.equal(page.snapshotHash, m.snapshotHash);
    text += page.jsonFragment;
  }
  assert.equal(createHash('sha256').update(text).digest('hex'), m.snapshotHash);
  assert.equal(Buffer.byteLength(text), m.utf8Bytes);
  const snapshot = JSON.parse(text);
  assert.equal(snapshot.change.id, proposal.id);
  assert.equal(snapshot.change.proposalHash, proposal.proposalHash);
  assert.equal(snapshot.change.approval, null);
  const complete = await client.call<any>('change.review_complete', {...binding, snapshotHash:m.snapshotHash});
  assert.equal(complete.approvalGranted, false);
  return {reviewReceipt:complete.receipt, reviewSnapshotHash:complete.snapshotHash};
}
"""
patches = [
    ("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport { createHash } from 'node:crypto';"),
    ("const baseline = process.argv.includes('--baseline');", helper+"\nconst baseline = false;"),
    ("resolve('artifacts/engine-functional/r16-authoring-apply-audit')", "resolve('artifacts/engine-functional/r16-current-authoring-review-capture')"),
    ("baseline ? 'authoring-apply-audit-baseline' : 'authoring-apply-audit'", "'current-authoring-review-v2'"),
    ("const applied = await client.call<StudioChangeSet>('change.apply', {\n            id: p.id,", "const review = await fullReview(client, p);\n          const applied = await client.call<StudioChangeSet>('change.apply', {\n            ...review,\n            id: p.id,"),
    ("id: inverse.id,\n                proposalHash: inverse.proposalHash,", "...(await fullReview(client, inverse)),\n                id: inverse.id,\n                proposalHash: inverse.proposalHash,"),
    ("assert.equal(result.code, 'CHANGESET_PROPOSAL_CHANGED');", "assert.equal(result.code, 'CHANGESET_REVIEW_STALE');"),
    ("          s.registry.execute(operation(0.625).command, operation(0.625).input);", "          const review = await fullReview(client, p);\n          s.registry.execute(operation(0.625).command, operation(0.625).input);"),
    ("{ id: p.id, proposalHash: p.proposalHash },\n            true,", "{ id: p.id, proposalHash: p.proposalHash, ...review },\n            true,"),
]
for before, after in patches:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
source = re.sub(r"from '(\.[^']+)'", lambda m: 'from '+json.dumps((original.parent/m.group(1)).resolve().as_uri()), source)
target = out/'authoring.ts'; target.write_text(source, encoding='utf-8')
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
method = dict(identity='r16-current-authoring-review/2', status='FROZEN_BEFORE_EXECUTION',
    original=str(original), preservedFailure=str(baseline), generated=str(target),
    scope='Same original five cases and fixture. Complete current MCP review before successful apply/rollback and before inducing stale source. Current review preflight rejects wrong proposal hash as CHANGESET_REVIEW_STALE, already required by R17 authorization contract. Preserve original old-code FAIL; never bypass review.',
    unchanged='Human/MCP byte equality, preview no-write, exact inverse, approval authority, rejected source/proposal preservation and exactly-once audit assertions retained.',
    nativeScope='Source authoring only; observed debug helper binaries are hashed by original runner, not claimed as current native runtime or device qualification.',
    patches=[dict(before=a,after=b) for a,b in patches],
    hashes={str(p):digest(p) for p in [Path(__file__), original, baseline, target,
        ROOT/'studio/server/mcp-change-review.ts', ROOT/'scripts/engine/check-r17-authorization-integration.mjs']},
    qualification='NOT_RUN', formalAdmission=False)
(out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'script':str(target),'method':str(out/'method.json')}))
