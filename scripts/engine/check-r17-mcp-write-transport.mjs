import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]);
const prepared = readJson(preparedPath), profilePath = 'docs/testing/R17-MCP-WRITE-TRANSPORT-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const eventsPath = join(out, 'process-events.jsonl'); writeFileSync(eventsPath, '');
const event = v => appendFileSync(eventsPath, JSON.stringify({ ...v, unixMs: Date.now() }) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
const sha = v => createHash('sha256').update(v).digest('hex');
const roots = profile.cases.map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true });
  const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
  data.text = 'x'.repeat(2097152 - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
  return { id, root, content: 'a'.repeat(profile.sizes[i]), report: persistRuntimeTestReport(root, path, data) };
});
const commands = createInterface({ input: process.stdin }); let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const v = JSON.parse(line); if (v.command === 'run') run(); if (v.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;

function client(root, label) {
  const config = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null), beforeUnixMs = Date.now();
  const child = spawn(config.command, config.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
    ...process.env, ...config.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, label + '-compute'),
  } });
  event({ kind: 'mcp-spawn', label, pid: child.pid, beforeUnixMs, afterUnixMs: Date.now() });
  const replies = new Map(), pending = new Map(), lines = createInterface({ input: child.stdout });
  let stderr = '', killed = false, sequence = 0;
  const wire = join(out, label + '-wire.jsonl'); writeFileSync(wire, '');
  lines.on('line', line => { appendFileSync(wire, line + '\n'); const v = JSON.parse(line); replies.set(v.id, v); pending.get(v.id)?.resolve(v); pending.delete(v.id); });
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', error => event({ kind: 'stdin-error', label, code: error.code }));
  const exited = new Promise(r => child.once('exit', (code, signal) => { event({ kind: 'mcp-exit', label, pid: child.pid, code, signal }); r({ code, signal }); }));
  const closed = new Promise(r => child.once('close', code => { for (const p of pending.values()) p.reject(Error(`Launcher closed: ${code}: ${stderr}`)); pending.clear(); r(code); }));
  const kill = () => { if (child.exitCode !== null || killed) return; killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); };
  const timer = setTimeout(kill, profile.limits.caseMs);
  const send = (name, args) => { const id = ++sequence; child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n'); return id; };
  return { child, lines, exited, closed, replies, send, observation: () => ({ stderr, killed }),
    async call(name, args, errorCode) {
      const id = sequence + 1, reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject })); send(name, args);
      const v = await reply; assert.equal(v.result.isError, !!errorCode, JSON.stringify(v));
      if (errorCode) assert.equal(v.result.structuredContent.code, errorCode);
      return v.result.structuredContent;
    },
    async close() { child.stdin.end(); assert.equal(await closed, 0, stderr); assert.equal(killed, false); clearTimeout(timer); },
    cleanup() { clearTimeout(timer); kill(); },
  };
}
async function review(client, proposal) {
  const value = await client.call('change.read', { id: proposal.id });
  if (value.version !== 'changeset-review/2') return { change: value, proof: {}, paged: false };
  const m = value.delivery, binding = { id: proposal.id, proposalHash: proposal.proposalHash, session: m.session }; let json = '';
  for (let index = 0; index < m.pageCount; index++) {
    const page = await client.call('change.review_page', { ...binding, index });
    assert.equal(page.offset, json.length); assert.equal(page.fragmentHash, sha(page.jsonFragment)); assert.equal(page.snapshotHash, m.snapshotHash); json += page.jsonFragment;
  }
  assert.equal(sha(json), m.snapshotHash); assert.equal(Buffer.byteLength(json), m.utf8Bytes);
  const snapshot = JSON.parse(json), receipt = await client.call('change.review_complete', { ...binding, snapshotHash: m.snapshotHash });
  assert.equal(receipt.approvalGranted, false);
  return { change: snapshot.change, proof: { reviewReceipt: receipt.receipt, reviewSnapshotHash: receipt.snapshotHash }, paged: true };
}
function receipts(root) { const path = join(root, '.aigame/local/transaction-receipts'); return existsSync(path) ? Object.fromEntries(readdirSync(path).sort().map(f => [f, { hash: hashFile(join(path, f)), receipt: readJson(join(path, f)) }])) : {}; }
const cases = roots.map(({ id, root, content, report }, index) => ({ id, async run() {
  const before = workspaceFingerprint(root), reportHash = hashFile(report.reportPath), path = 'notes/transport.txt';
  const original = client(root, id + '-original'); let fresh;
  try {
    const proposal = await original.call('change.propose', { summary: 'Exact neutral transport boundary', operations: [{ command: 'project.file.create', input: { path, content } }] });
    assert.equal(proposal.status, 'awaitingApproval'); assert.equal(workspaceFingerprint(root), before);
    const reviewed = await review(original, proposal); assert.equal(reviewed.paged, index !== 0);
    assert.equal(reviewed.change.approval, null); assert.equal(reviewed.change.files[0].afterText, content);
    assert.deepEqual(receipts(root), {});
    let lostApplyId;
    if (index < 2) {
      original.lines.close(); original.child.stdout.destroy();
      lostApplyId = original.send('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash, ...reviewed.proof });
    } else {
      original.lines.pause(); original.child.stdout.pause();
      for (let i = 0; i < 8; i++) original.send('test.result', { id: report.testRunId, section: 'all' });
      const deadline = Date.now() + 10000;
      while (!original.observation().stderr.includes('MCP_OUTPUT_BACKPRESSURE')) { assert(Date.now() < deadline); await delay(10); }
      event({ kind: 'attempt-after-terminal', label: id });
      lostApplyId = original.send('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash, ...reviewed.proof });
    }
    const exit = await original.exited;
    if (index === 2) { original.lines.close(); original.child.stdout.removeAllListeners('data'); original.child.stdout.resume(); }
    await original.closed;
    assert.equal(exit.code, 1); assert.equal(original.observation().killed, false); assert(!original.replies.has(lostApplyId));
    const diagnostics = original.observation().stderr.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    assert.equal(diagnostics.length, 1); assert.equal(diagnostics[0].code, index === 2 ? 'MCP_OUTPUT_BACKPRESSURE' : 'MCP_OUTPUT_WRITE_FAILED');
    assert.equal(diagnostics[0].operationStatus, 'MAY_HAVE_COMPLETED'); assert.equal(diagnostics[0].retry, 'RECONCILE_FIRST');
    const atReconnect = receipts(root);
    assert.equal(Object.keys(atReconnect).length, index === 2 ? 0 : 1);
    assert.equal(existsSync(join(root, path)), index !== 2);
    fresh = client(root, id + '-fresh');
    const recovered = await review(fresh, proposal);
    assert.equal(recovered.change.status, index === 2 ? 'awaitingApproval' : 'applied');
    let afterApplied;
    if (index === 2) {
      assert.equal(workspaceFingerprint(root), before);
      await fresh.call('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash, ...reviewed.proof }, 'REVIEW_DELIVERY_RECEIPT');
      assert.deepEqual(receipts(root), {});
      afterApplied = await fresh.call('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash, ...recovered.proof });
      assert.equal(afterApplied.status, 'applied');
    } else {
      const after = workspaceFingerprint(root);
      await fresh.call('change.apply', { id: proposal.id, proposalHash: proposal.proposalHash, ...reviewed.proof }, 'CHANGESET_APPROVAL_REQUIRED');
      assert.equal(workspaceFingerprint(root), after); assert.deepEqual(receipts(root), atReconnect);
      afterApplied = recovered.change;
    }
    assert.equal(readFileSync(join(root, path), 'utf8'), content);
    const committed = receipts(root); assert.equal(Object.keys(committed).length, 1);
    const receipt = Object.values(committed)[0].receipt;
    assert.equal(receipt.identity.ownerId, proposal.id); assert.equal(receipt.identity.purpose, 'apply');
    assert.equal(receipt.identity.id, afterApplied.transactionId);
    assert.deepEqual(receipt.files, [{ path, beforeHash: null, afterHash: sha(content) }]);
    const inverse = await fresh.call('change.propose_rollback', { id: proposal.id, expectedProposalHash: proposal.proposalHash, summary: 'Explicit reviewed restoration after reconciliation' });
    const inverseReview = await review(fresh, inverse);
    assert.equal((await fresh.call('change.apply', { id: inverse.id, proposalHash: inverse.proposalHash, ...inverseReview.proof })).status, 'applied');
    assert.equal(workspaceFingerprint(root), before); assert.equal(hashFile(report.reportPath), reportHash); assert.equal(Object.keys(receipts(root)).length, 2);
    await fresh.close();
    const observation = { exit, diagnostics, originalKilled: original.observation().killed, lostApplyReplyAbsent: true, initialPagedReview: reviewed.paged, recoveredStatus: recovered.change.status,
      beforeDispatchFailure: index === 2, initialTransactionCount: Object.keys(atReconnect).length, committedReceipt: receipt, finalReceipts: receipts(root), restored: true,
      reportUnchanged: true, fullReviewPreserved: true, duplicateApplyNoNewTransaction: index < 2, expiredProofRejected: index === 2,
      automaticRollback: false, inFlightTransactionInterruption: 'NOT_RUN', performanceQualification: 'NOT_RUN' };
    writeFileSync(join(out, id + '.json'), JSON.stringify(observation, null, 2)); return observation;
  } finally { original.cleanup(); fresh?.cleanup(); }
} }));
const result = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-write-transport', 'ACTUAL_PRIVATE_WRITE_TRANSPORT_BOUNDARIES', cases,
  [process.argv[1], profilePath, profile.fixture, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...roots.flatMap(f => [f.report.reportPath, ...Object.keys(seed.sourceHashes).map(p => join(f.root, p))])]);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: result.report.status === 'PASS' ? 0 : 1, receipt: join(result.output, 'result.json') })); await stopping; commands.close();
