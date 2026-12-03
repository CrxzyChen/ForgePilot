import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';

const profile = 'docs/testing/R17-REVIEW-ENVELOPE-PROFILE-v2.json';
const fixturePath =
  'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson(fixturePath),
  seed = fixture.presets.find((p) => p.preset === '2d');
assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const parent = resolve('artifacts/engine-functional/r17-review-envelope');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const limit = 262144,
  sha = (s) => createHash('sha256').update(s).digest('hex');
const specs = readJson(profile).cases.map((spec) => {
  const root = join(out, spec.id);
  cpSync(seed.root, root, { recursive: true });
  return { ...spec, root, fingerprint: workspaceFingerprint(root) };
});
const observations = [],
  artifacts = [];
const create = (path, content) => ({
  command: 'project.file.create',
  input: { path, content },
});
const proposal = (operations) => ({
  summary: 'Neutral full-envelope review',
  operations,
});
const deps = await build({
  entryPoints: [
    process.argv[1],
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/compute-service-host.ts',
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
const preactor = join(out, 'preactor.json');
writeFileSync(
  preactor,
  JSON.stringify(
    {
      actorsStarted: 0,
      profile,
      fixture: fixturePath,
      projects: specs.map(({ id, root, fingerprint }) => ({
        id,
        root,
        fingerprint,
      })),
      measurement: 'Actual JSON-RPC UTF-8 response line including LF',
      limit,
      qualification: 'NOT_RUN',
      formalAdmission: false,
    },
    null,
    2,
  ),
);
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-review-envelope-v2',
  process.argv.includes('--baseline')
    ? 'BASELINE'
    : 'CURRENT_COMPLETE_WIRE_BYTES_AND_FILE_RECONSTRUCTION',
  specs.map((spec) => ({
    id: spec.id,
    async run() {
      const transcript = join(out, `${spec.id}.jsonl`);
      writeFileSync(transcript, '');
      artifacts.push(transcript);
      const client = envelopeClient(spec.root, transcript),
        observation = { id: spec.id, responses: [] };
      observations.push(observation);
      const call = async (name, args, id) => {
        const r = await client.call(name, args, id);
        observation.responses.push({
          name,
          bytes: r.bytes,
          isError: r.result.isError,
          code: r.result.structuredContent?.code,
        });
        return r;
      };
      const ok = (r) => {
        assert.equal(
          r.result.isError,
          false,
          JSON.stringify(r.result.structuredContent),
        );
        return r.result.structuredContent;
      };
      try {
        if (spec.id === 'aggregate-preview-over-one-page') {
          const result = ok(
            await call(
              'change.propose',
              proposal([
                create('notes/one.txt', 'a'.repeat(140000)),
                create('notes/two.txt', 'b'.repeat(140000)),
              ]),
            ),
          );
          assert.equal(result.status, 'awaitingApproval');
          assert.equal(result.files.length, 2);
          return { admitted: true };
        }
        if (spec.id === 'full-read-complete-envelope') {
          const change = ok(
            await call(
              'change.propose',
              proposal([create('notes/read.txt', 'a'.repeat(120000))]),
            ),
          );
          const response = await call('change.read', { id: change.id });
          ok(response);
          assert(
            response.bytes <= limit,
            `Full read wire ${response.bytes} > ${limit}`,
          );
          return { wireBytes: response.bytes };
        }
        const content =
            spec.id === 'unicode-file-page-complete-envelope'
              ? '😀"\\\t'.repeat(60000)
              : '\u0001'.repeat(300000),
          path = 'notes/paged.txt';
        const change = ok(
          await call('change.propose', proposal([create(path, content)])),
        );
        const args = {
          id: change.id,
          proposalHash: change.proposalHash,
          path,
          side: 'after',
          limit: 32768,
        };
        if (spec.id === 'stale-and-out-of-scope-read-rejected') {
          for (const input of [
            { ...args, proposalHash: '0'.repeat(64) },
            { ...args, path: 'notes/not-owned.txt' },
          ]) {
            const r = await call('change.read_file', input);
            assert.equal(r.result.isError, true);
            assert(
              [
                'CHANGESET_REVIEW_STALE',
                'CHANGESET_REVIEW_FILE_NOT_FOUND',
              ].includes(r.result.structuredContent.code),
            );
          }
          assert.equal(
            ok(await call('change.read', { id: change.id })).approval,
            null,
          );
          return { unauthorizedScopeRejected: true, approval: null };
        }
        let offset = 0,
          reconstructed = '',
          pages = 0,
          maxBytes = 0;
        const oversize = [];
        do {
          const r = await call(
              'change.read_file',
              { ...args, offset },
              `页:"\\${pages++}`,
            ),
            page = ok(r);
          maxBytes = Math.max(maxBytes, r.bytes);
          if (r.bytes > limit) oversize.push({ offset, bytes: r.bytes });
          assert.equal(page.offset, offset);
          assert.equal(page.offsetUnit, 'utf16');
          assert.equal(page.total, content.length);
          assert.equal(page.proposalHash, change.proposalHash);
          assert.equal(page.fileHash, sha(content));
          assert.equal(
            page.text,
            content.slice(offset, offset + page.text.length),
          );
          assert(page.text.length > 0);
          reconstructed += page.text;
          assert.equal(
            page.nextOffset,
            offset + page.text.length < content.length
              ? offset + page.text.length
              : null,
          );
          offset = page.nextOffset;
          assert(pages < 128);
        } while (offset !== null);
        assert.equal(reconstructed, content);
        observation.reconstruction = {
          pages,
          maxBytes,
          sha256: sha(reconstructed),
          oversize,
        };
        assert.deepEqual(oversize, [], JSON.stringify(oversize));
        return { pages, maxBytes, complete: true };
      } finally {
        assert.equal(workspaceFingerprint(spec.root), spec.fingerprint);
        await client.close();
      }
    },
  })),
  [
    process.argv[1],
    profile,
    fixturePath,
    preactor,
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...specs.flatMap((s) =>
      Object.keys(seed.sourceHashes).map((p) => join(s.root, p)),
    ),
  ],
  () => {
    const p = join(out, 'observations.json');
    writeFileSync(
      p,
      JSON.stringify(
        { observations, qualification: 'NOT_RUN', formalAdmission: false },
        null,
        2,
      ),
    );
    return [p, ...artifacts];
  },
);
