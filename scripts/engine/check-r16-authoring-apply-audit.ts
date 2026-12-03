import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import type { StudioChangeSet } from '../../studio/contracts/commands/changesets.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-authoring-apply-audit');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const initial = createAudio2PublicFixture(join(out, 'seed'), 'mixed');
// Runtime UI selection and editor capability selection are separate contracts.
const projectManifestPath = join(initial.root, 'project.aigame.json');
const projectManifest = JSON.parse(readFileSync(projectManifestPath, 'utf8'));
if (!projectManifest.capabilities.includes('ui'))
  projectManifest.capabilities.push('ui');
writeFileSync(
  projectManifestPath,
  JSON.stringify(projectManifest, null, 2) + '\n',
);
const scene = initial.manifest.scene as string;
const rows: unknown[] = [];
const deps = await build({
  entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
const operation = (volume: number) => ({
  command: 'scene.component.update',
  input: {
    scene,
    objectId: 'fixture:master',
    componentId: 'instance:bus',
    data: { volume },
  },
});
const read = (root: string) => readFileSync(join(root, scene), 'utf8');
const audit = (root: string): Array<Record<string, unknown>> => {
  const path = join(root, '.aigame/audit.jsonl');
  return existsSync(path)
    ? readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
};
function open(name: string, authorizeProjectChange?: () => string | null) {
  const root = join(out, name);
  cpSync(initial.root, root, { recursive: true });
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
    authorizeProjectChange,
  });
  return { root, registry, changes };
}
function rejected(
  root: string,
  proposal: StudioChangeSet,
  before: string,
  beforeRecord: string,
  code: string,
) {
  const record = join(
    root,
    '.aigame/local/changes',
    proposal.id.replace(':', '_') + '.json',
  );
  assert.equal(read(root), before);
  assert.equal(
    readFileSync(record, 'utf8'),
    beforeRecord,
    'Rejected validation changed durable proposal/approval',
  );
  const events = audit(root).filter(
    (e) =>
      e.action === 'changeset.apply-validation' && e.changeId === proposal.id,
  );
  rows.push({
    root,
    changeId: proposal.id,
    expectedCode: code,
    unchangedScene: true,
    unchangedProposal: true,
    events,
  });
  assert.equal(
    events.length,
    1,
    'Exactly one persisted validation rejection required',
  );
  assert.equal(events[0]!.status, 'rejected');
  assert.equal(events[0]!.proposalHash, proposal.proposalHash);
  assert.equal(events[0]!.errorCode, code);
  assert(
    !Object.hasOwn(events[0]!, 'input') &&
      !Object.hasOwn(events[0]!, 'message') &&
      !Object.hasOwn(events[0]!, 'details'),
  );
}
const proposalRecord = (root: string, p: StudioChangeSet) =>
  readFileSync(
    join(root, '.aigame/local/changes', p.id.replace(':', '_') + '.json'),
    'utf8',
  );
const expectCode = (fn: () => unknown, code: string) =>
  assert.throws(
    fn,
    (e: unknown) =>
      !!e && typeof e === 'object' && 'code' in e && e.code === code,
  );

await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  baseline ? 'authoring-apply-audit-baseline' : 'authoring-apply-audit',
  baseline
    ? 'BASELINE'
    : 'KNOWN_CHANGESET_PREFLIGHT_REJECTION_AUDIT_AND_SOURCE_PARITY_NOT_FULL_ACCEPTANCE',
  [
    {
      id: 'human-mcp-identical-ir-preview-no-write-success-audit-and-exact-inverse',
      async run() {
        const human = open('human'),
          ai = open('ai'),
          client = nativeMcpClient(ai.root);
        try {
          const before = read(ai.root),
            operations = [
              operation(0.75),
              {
                command: 'scene.component.update',
                input: {
                  scene,
                  objectId: 'fixture:row-000',
                  componentId: 'instance:ui',
                  data: { text: '人工与AI一致' },
                },
              },
            ];
          for (const op of operations)
            human.registry.execute(op.command, op.input);
          const p = await client.call<StudioChangeSet>('change.propose', {
            summary: 'R16 source parity',
            operations,
          });
          assert.equal(p.status, 'awaitingApproval');
          assert.equal(read(ai.root), before);
          const applied = await client.call<StudioChangeSet>('change.apply', {
            id: p.id,
            proposalHash: p.proposalHash,
          });
          assert.equal(applied.status, 'applied');
          assert.equal(read(ai.root), read(human.root));
          assert.notEqual(read(ai.root), before);
          assert.equal(
            audit(ai.root).filter(
              (e) => e.action === 'changeset.apply-validation',
            ).length,
            0,
          );
          const inverse = await client.call<StudioChangeSet>(
            'change.propose_rollback',
            {
              id: p.id,
              expectedProposalHash: p.proposalHash,
              summary: 'Restore exact R16 source',
            },
          );
          assert.equal(inverse.status, 'awaitingApproval');
          assert.equal(
            (
              await client.call<StudioChangeSet>('change.apply', {
                id: inverse.id,
                proposalHash: inverse.proposalHash,
              })
            ).status,
            'applied',
          );
          assert.equal(read(ai.root), before);
          for (const proposal of [p, inverse]) {
            const events = audit(ai.root).filter(
              (e) =>
                e.action === 'changeset.apply' && e.changeId === proposal.id,
            );
            assert.equal(events.length, 1);
            assert.equal(events[0]!.status, 'ok');
            assert.equal(events[0]!.proposalHash, proposal.proposalHash);
            assert(events[0]!.approvalHash);
            assert.equal(
              (events[0]!.approvalAuthority as { kind: string }).kind,
              'codex',
            );
          }
          return {
            humanRoot: human.root,
            mcpRoot: ai.root,
            applied: p.id,
            inverse: inverse.id,
            sceneBytesEqual: true,
            exactSourceRestored: true,
          };
        } finally {
          human.registry.dispose();
          ai.registry.dispose();
          await client.close();
        }
      },
    },
    {
      id: 'unapproved-service-apply-rejects-preserves-proposal-and-audits-once',
      async run() {
        const s = open('unapproved');
        try {
          const p = await s.changes.propose({
            summary: 'Unapproved apply must fail',
            operations: [operation(0.5)],
          });
          const before = read(s.root),
            record = proposalRecord(s.root, p);
          expectCode(
            () => s.changes.apply(p.id),
            'CHANGESET_APPROVAL_REQUIRED',
          );
          rejected(s.root, p, before, record, 'CHANGESET_APPROVAL_REQUIRED');
          return { root: s.root, id: p.id };
        } finally {
          s.registry.dispose();
        }
      },
    },
    {
      id: 'mcp-wrong-proposal-hash-rejects-no-approval-and-audits-once',
      async run() {
        const s = open('wrong-hash'),
          client = nativeMcpClient(s.root);
        try {
          const p = await client.call<StudioChangeSet>('change.propose', {
            summary: 'Hash-bound review',
            operations: [operation(0.5)],
          });
          const before = read(s.root),
            record = proposalRecord(s.root, p);
          const result = await client.call<{ code: string }>(
            'change.apply',
            { id: p.id, proposalHash: '0'.repeat(64) },
            true,
          );
          rows.push({ kind: 'mcp-error', result });
          assert.equal(result.code, 'CHANGESET_PROPOSAL_CHANGED');
          rejected(s.root, p, before, record, result.code);
          return { root: s.root, id: p.id };
        } finally {
          s.registry.dispose();
          await client.close();
        }
      },
    },
    {
      id: 'mcp-stale-source-rejects-preserves-human-edit-and-audits-once',
      async run() {
        const s = open('stale'),
          client = nativeMcpClient(s.root);
        try {
          const p = await client.call<StudioChangeSet>('change.propose', {
            summary: 'Source conflict',
            operations: [operation(0.5)],
          });
          s.registry.execute(operation(0.625).command, operation(0.625).input);
          const before = read(s.root),
            record = proposalRecord(s.root, p);
          const result = await client.call<{ code: string }>(
            'change.apply',
            { id: p.id, proposalHash: p.proposalHash },
            true,
          );
          rows.push({ kind: 'mcp-error', result });
          assert.equal(result.code, 'CHANGESET_BASE_CHANGED');
          rejected(s.root, p, before, record, result.code);
          return { root: s.root, id: p.id };
        } finally {
          s.registry.dispose();
          await client.close();
        }
      },
    },
    {
      id: 'expired-project-policy-rejects-no-ir-write-and-audits-once',
      async run() {
        let grant: string | null = 'test-policy:revision1';
        const s = open('expired', () => grant);
        try {
          const p = await s.changes.propose({
            summary: 'Expired policy',
            operations: [operation(0.5)],
          });
          s.changes.approveByProjectPolicy(p.id, p.proposalHash);
          const before = read(s.root),
            record = proposalRecord(s.root, p);
          grant = null;
          expectCode(() => s.changes.apply(p.id), 'CHANGESET_POLICY_EXPIRED');
          rejected(s.root, p, before, record, 'CHANGESET_POLICY_EXPIRED');
          return { root: s.root, id: p.id };
        } finally {
          s.registry.dispose();
        }
      },
    },
  ],
  [
    ...new Set([
      process.argv[1]!,
      ...Object.keys(deps.metafile!.inputs),
      ...nativeRuntimeEvidenceSources(),
      'scripts/r10/native-mcp-client.ts',
      'scripts/engine/evidence.ts',
      'docs/testing/R16-AUTHORING-APPLY-AUDIT.json',
      'target/debug/kernelctl.exe',
      'target/debug/game-runtime.exe',
    ]),
  ],
  () => {
    writeFileSync(
      join(out, 'observations.json'),
      JSON.stringify(rows, null, 2),
    );
    return readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name));
  },
);
