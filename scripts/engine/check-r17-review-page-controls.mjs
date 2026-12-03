import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import {
  mcpJsonResult,
  mcpResponseBytes,
  reviewFileResult,
  REVIEW_ENVELOPE_BYTES as limit,
} from '../../studio/server/mcp-review-page.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const parent = resolve('artifacts/engine-functional/r17-review-page-controls');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const page = (text) => ({
  id: 'changeset:neutral',
  proposalHash: 'a'.repeat(64),
  path: 'notes/review.txt',
  side: 'after',
  fileHash: 'b'.repeat(64),
  exists: true,
  offset: 0,
  total: text.length,
  nextOffset: null,
  offsetUnit: 'utf16',
  text,
});
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const root = join(out, 'project');
cpSync(seed.root, root, { recursive: true });
const fingerprint = workspaceFingerprint(root);
const transcript = join(out, 'actual-wire.jsonl');
writeFileSync(transcript, '');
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
const cases = [
  {
    id: 'exact-envelope-inclusive-and-one-byte-shortening',
    run() {
      const value = page('x'.repeat(32768)),
        id = 'i'.repeat(limit - mcpResponseBytes('', mcpJsonResult(value)));
      const exact = reviewFileResult(value, id);
      assert.equal(mcpResponseBytes(id, exact), limit);
      assert.deepEqual(exact.structuredContent, value);
      const shorter = reviewFileResult(value, id + 'i');
      assert(mcpResponseBytes(id + 'i', shorter) <= limit);
      assert(shorter.structuredContent.text.length < value.text.length);
      assert.equal(
        shorter.structuredContent.nextOffset,
        shorter.structuredContent.text.length,
      );
      return { exactBytes: limit, oneByteOverShortened: true };
    },
  },
  {
    id: 'all-json-escape-classes-preserve-input-and-progress',
    run() {
      for (const unit of [
        '\u0001',
        '\t',
        '"',
        '\\',
        '中',
        '😀',
        '\ud800',
        '\udc00',
      ]) {
        const value = page(unit.repeat(Math.floor(32768 / unit.length))),
          before = structuredClone(value);
        const result = reviewFileResult(value, 'request:页\\"');
        assert(mcpResponseBytes('request:页\\"', result) <= limit);
        assert.deepEqual(value, before);
        const p = result.structuredContent;
        assert(p.text.length > 0);
        assert.equal(p.text, value.text.slice(0, p.text.length));
        assert.equal(
          p.nextOffset,
          p.text.length < value.text.length ? p.text.length : null,
        );
        assert.equal(result.content[0].text, JSON.stringify(p));
      }
      return { classes: 8, inputUnchanged: true };
    },
  },
  {
    id: 'shortened-page-does-not-split-astral-pair',
    run() {
      const value = page('😀'.repeat(16384));
      const candidate = {
        ...value,
        text: value.text.slice(0, 1000),
        nextOffset: 1000,
      };
      const id = 'i'.repeat(
        limit - mcpResponseBytes('', mcpJsonResult(candidate)),
      );
      const r = reviewFileResult(value, id),
        p = r.structuredContent;
      assert(mcpResponseBytes(id, r) <= limit);
      assert.equal(p.text.length, 1000);
      assert.equal(p.text.length % 2, 0);
      assert.equal(p.nextOffset, 1000);
      return { utf16Units: 1000 };
    },
  },
  {
    id: 'absent-empty-and-end-pages-preserved',
    run() {
      for (const value of [
        { ...page(''), exists: false, fileHash: null, text: null },
        page(''),
        { ...page(''), offset: 100, total: 100 },
      ])
        assert.deepEqual(reviewFileResult(value, 7).structuredContent, value);
      return { variants: 3 };
    },
  },
  {
    id: 'metadata-overflow-rejected-without-empty-loop',
    run() {
      for (const value of [page('x'), page(''), { ...page(''), text: null }])
        assert.throws(
          () => reviewFileResult({ ...value, path: 'p'.repeat(limit) }, 1),
          { code: 'CHANGESET_REVIEW_ENVELOPE_EXCEEDED' },
        );
      assert.throws(() => reviewFileResult(page('x'), 'i'.repeat(limit)), {
        code: 'CHANGESET_REVIEW_ENVELOPE_EXCEEDED',
      });
      return { structuredRejections: 4 };
    },
  },
  {
    id: 'actual-mcp-oversized-request-identity-bounded-error',
    async run() {
      const client = envelopeClient(root, transcript);
      try {
        const proposed = await client.call('change.propose', {
          summary: 'Request identity boundary',
          operations: [
            {
              command: 'project.file.create',
              input: { path: 'notes/id.txt', content: 'neutral' },
            },
          ],
        });
        assert.equal(proposed.result.isError, false);
        const c = proposed.result.structuredContent;
        await assert.rejects(
          () =>
            client.call(
              'change.read_file',
              {
                id: c.id,
                proposalHash: c.proposalHash,
                path: 'notes/id.txt',
                side: 'after',
              },
              'i'.repeat(limit),
            ),
          /Review request identity exceeds the response budget/,
        );
        const last = readFileSync(transcript, 'utf8')
            .trimEnd()
            .split('\n')
            .at(-1),
          error = JSON.parse(last);
        assert.equal(error.id, null);
        assert.equal(error.error.code, -32600);
        assert(Buffer.byteLength(last + '\n') <= limit);
        const valid = await client.call('change.read_file', {
          id: c.id,
          proposalHash: c.proposalHash,
          path: 'notes/id.txt',
          side: 'after',
        });
        assert.equal(valid.result.structuredContent.text, 'neutral');
        assert.equal(workspaceFingerprint(root), fingerprint);
        return {
          boundedInvalidRequest: true,
          subsequentRead: true,
          sourceUnchanged: true,
        };
      } finally {
        await client.close();
      }
    },
  },
];
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-review-page-controls',
  'COMPLETE_WIRE_BOUNDARIES_NOT_FULL_REVIEW_QUALIFICATION',
  cases,
  [
    process.argv[1],
    fixturePath,
    'docs/testing/R17-REVIEW-ENVELOPE-PROFILE-v2.json',
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...Object.keys(seed.sourceHashes).map((p) => join(root, p)),
  ],
  () => [transcript],
);
