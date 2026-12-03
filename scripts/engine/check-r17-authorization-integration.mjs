import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint, WORKSPACE_FINGERPRINT_EXCLUDED } from '../../studio/workspace/workspace-fingerprint.ts';
import { envelopeClient } from './r17-launcher-envelope-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json', profile = readJson(profilePath);
const fixture = readJson(profile.fixture), prepared = readJson(profile.preparedDelivery);
for (const [path, hash] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(path), hash, path);
assert.deepEqual(fixture.presets.map(p => p.preset), profile.presets);
for (const seed of fixture.presets) for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-authorization-integration'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts = [], rows = [];
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'source-compute-owner');
const put = (name, value) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const source = root => {
  const result = {};
  const walk = dir => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name)) continue;
    const p = join(dir, e.name); if (e.isDirectory()) walk(p); else result[relative(root, p).replaceAll('\\', '/')] = hashFile(p);
  } }; walk(root); return result;
};
const audit = root => existsSync(join(root, '.aigame/audit.jsonl')) ? readFileSync(join(root, '.aigame/audit.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s)) : [];
const recordPath = (root, p) => join(root, '.aigame/local/changes', p.id.replace(':', '_') + '.json');
function open(seed, role, authorizeProjectChange) {
  const root = join(out, seed.preset, role); mkdirSync(root, { recursive: true });
  for (const p of Object.keys(seed.sourceHashes)) { mkdirSync(dirname(join(root, p)), { recursive: true }); copyFileSync(join(seed.root, p), join(root, p)); }
  const options = { projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
  const registry = new StudioCommandRegistry(options), changes = new StudioChangeSetService({ ...options, registry, authorizeProjectChange });
  return { root, registry, changes };
}
function connect(s, label) {
  const transcript = join(out, s.root.split(/[\\/]/).slice(-2).join('-') + '-' + label + '.jsonl');
  writeFileSync(transcript, '');
  const client = envelopeClient(s.root, transcript, { ...prepared, env: { AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'bundled-compute-owner') } }); let id = 0;
  return { async call(name, args, errorCode) {
    const response = await client.call(name, args, ++id); const r = response.result;
    assert.equal(r.isError, !!errorCode, JSON.stringify(r));
    if (errorCode) assert.equal(r.structuredContent.code, errorCode);
    return r.structuredContent;
  }, async close() { await client.close(); artifacts.push(transcript, transcript + '-launch.json'); } };
}
function successful(s, p, authority) {
  const events = audit(s.root).filter(e => e.changeId === p.id);
  for (const action of ['changeset.propose', authority === 'human' ? 'changeset.approve' : 'changeset.policy-approve', 'changeset.apply']) assert.equal(events.filter(e => e.action === action && e.status === 'ok' && e.proposalHash === p.proposalHash).length, 1, action);
  const applied = events.find(e => e.action === 'changeset.apply'); assert.equal(applied.approvalAuthority.kind, authority);
  return events;
}
async function rejected(s, p, code, act, kind) {
  const before = source(s.root), recordBefore = readFileSync(recordPath(s.root, p), 'utf8'), eventsBefore = audit(s.root).length;
  const result = await act();
  assert.deepEqual(source(s.root), before); assert.equal(readFileSync(recordPath(s.root, p), 'utf8'), recordBefore);
  const events = audit(s.root).slice(eventsBefore); assert.equal(events.length, 1);
  assert.equal(events[0].action, 'changeset.apply-validation'); assert.equal(events[0].status, 'rejected'); assert.equal(events[0].errorCode, code);
  assert.equal(events[0].changeId, p.id); assert.equal(events[0].proposalHash, p.proposalHash);
  for (const field of ['input', 'message', 'details']) assert(!Object.hasOwn(events[0], field));
  const row = { kind, root: s.root, proposal: p, code, before, after: source(s.root), recordBefore, recordAfter: readFileSync(recordPath(s.root, p), 'utf8'), events, result: result ?? null };
  rows.push(row); return row;
}
const syncReject = (fn, code) => () => assert.throws(fn, { code });
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });
const preactor = put('preactor.json', { sourceHostBinaryScope: 'Source compute entry uses its adjacent target/debug binaries; bundled MCP uses its own prepared installation and separate compute service. Authoring only, no world/device qualification.', sourceHostBinaries: Object.fromEntries(['kernelctl', 'game-runtime', 'ai-game-player'].map(n => { const p = resolve('target/debug/' + n + '.exe'); return [p, hashFile(p)]; })), profile: profilePath, prepared: profile.preparedDelivery, fixture: profile.fixture, inputs: fixture.inputs, actorsStarted: 0, formalAdmission: false });
const cases = fixture.presets.flatMap(seed => [
  { id: `P89-01-C2/${seed.preset}/three-authoring-paths-24-changes`, async run() {
    const direct = open(seed, 'direct'), human = open(seed, 'reviewed'), ai = open(seed, 'mcp'), client = connect(ai, 'journey');
    const steps = [];
    try {
      for (const cycle of fixture.inputs.find(p => p.preset === seed.preset).cycles) {
        assert.equal(cycle.operations.length, 8);
        for (const [slot, operation] of cycle.operations.entries()) {
          const before = source(direct.root), beforeFingerprint = workspaceFingerprint(direct.root);
          assert.deepEqual(source(human.root), before); assert.deepEqual(source(ai.root), before);
          direct.registry.execute(operation.command, operation.input);
          const hp = await human.changes.propose({ summary: 'R17 reviewed human integration', operations: [operation] });
          assert.deepEqual(source(human.root), before); assert.equal(hp.status, 'awaitingApproval');
          human.changes.approve(hp.id); assert.equal(human.changes.apply(hp.id).status, 'applied');
          const ap = await client.call('change.propose', { summary: 'R17 MCP integration', operations: [operation] });
          assert.deepEqual(source(ai.root), before); assert.equal(ap.status, 'awaitingApproval');
          const applied = await client.call('change.apply', { id: ap.id, proposalHash: ap.proposalHash }); assert.equal(applied.status, 'applied');
          const after = source(direct.root); assert.notDeepEqual(after, before); assert.deepEqual(source(human.root), after); assert.deepEqual(source(ai.root), after);
          assert.notEqual(workspaceFingerprint(direct.root), beforeFingerprint); assert.equal(workspaceFingerprint(human.root), workspaceFingerprint(ai.root));
          steps.push({ preset: seed.preset, cycle: cycle.cycle, slot: slot + 1, operation, before, after, human: { proposal: hp, events: successful(human, hp, 'human') }, mcp: { proposal: ap, applied, events: successful(ai, ap, 'codex') } });
        }
      }
      assert.equal(steps.length, 24);
      const last = steps.at(-1).mcp.proposal;
      await rejected(ai, last, 'CHANGESET_APPROVAL_REQUIRED', () => client.call('change.apply', { id: last.id, proposalHash: last.proposalHash }, 'CHANGESET_APPROVAL_REQUIRED'), 'duplicate-applied-request');
      assert.equal(audit(ai.root).filter(e => e.action === 'changeset.apply' && e.changeId === last.id && e.status === 'ok').length, 1);
      return { changes: 24, paths: 3, successfulApplies: 48, duplicateRejected: true, qualification: 'NOT_RUN' };
    } finally {
      put(seed.preset + '-journey.json', steps);
      for (const s of [direct, human, ai]) { put(seed.preset + '-' + s.root.split(/[\\/]/).at(-1) + '-audit.json', audit(s.root)); s.registry.dispose(); }
      await client.close();
    }
  } },
  ...['unapproved', 'wrong-hash', 'stale-source', 'revoked-policy'].map(kind => ({ id: `P89-01-C2/${seed.preset}/${kind}`, async run() {
    let grant = 'test-policy:revision1';
    const s = open(seed, kind, () => grant), client = connect(s, 'negative');
    const operation = fixture.inputs.find(p => p.preset === seed.preset).cycles[0].operations[7];
    try {
      const p = kind === 'unapproved' || kind === 'revoked-policy' ? await s.changes.propose({ summary: kind, operations: [operation] }) : await client.call('change.propose', { summary: kind, operations: [operation] });
      let code, act;
      if (kind === 'unapproved') { code = 'CHANGESET_APPROVAL_REQUIRED'; act = syncReject(() => s.changes.apply(p.id), code); }
      if (kind === 'wrong-hash') { code = 'CHANGESET_REVIEW_STALE'; act = () => client.call('change.apply', { id: p.id, proposalHash: '0'.repeat(64) }, code); }
      if (kind === 'stale-source') {
        s.registry.execute(operation.command, { ...operation.input, data: { volume: 0.625 } });
        code = 'CHANGESET_BASE_CHANGED'; act = () => client.call('change.apply', { id: p.id, proposalHash: p.proposalHash }, code);
      }
      if (kind === 'revoked-policy') { s.changes.approveByProjectPolicy(p.id, p.proposalHash); grant = null; code = 'CHANGESET_POLICY_EXPIRED'; act = syncReject(() => s.changes.apply(p.id), code); }
      await rejected(s, p, code, act, kind);
      assert(!audit(s.root).some(e => e.action === 'changeset.apply' && e.changeId === p.id && e.status === 'ok'));
      return { code, sourceAndProposalUnchanged: true, rejectionAudits: 1 };
    } finally { s.registry.dispose(); await client.close(); }
  } })),
]);
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-authorization-integration', 'CURRENT_AUTHORIZATION_INTEGRATION_BASELINE_NOT_FULL_P89', cases,
  [...new Set([process.argv[1], 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', profilePath, profile.fixture, profile.preparedDelivery, preactor, ...Object.keys(deps.metafile.inputs), ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...fixture.presets.flatMap(s => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])],
  () => [...artifacts, put('rejections.json', rows)]);
