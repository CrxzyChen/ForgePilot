import assert from 'node:assert/strict';
import { readCompleteCodexModels } from '../studio/server/codex-model-catalog.ts';
import type { Model } from '../generated/codex-app-server/v2/Model.ts';
import type { ModelListParams } from '../generated/codex-app-server/v2/ModelListParams.ts';
const model = (id: string, hidden = false): Model => ({
  id,
  model: id,
  displayName: id,
  description: 'Protocol fixture, not a live model',
  hidden,
  upgrade: null,
  upgradeInfo: null,
  availabilityNux: null,
  modelSpecialty: null,
  supportedReasoningEfforts: [
    { reasoningEffort: 'medium', description: 'Fixture effort' },
  ],
  defaultReasoningEffort: 'medium',
  inputModalities: ['text', 'image'],
  supportsPersonality: false,
  multiAgentVersion: null,
  additionalSpeedTiers: [],
  serviceTiers: [],
  defaultServiceTier: null,
  isDefault: false,
});
const first = model('fixture:first'),
  hidden = model('fixture:hidden', true);
const calls: ModelListParams[] = [];
const complete = await readCompleteCodexModels(async (params) => {
  calls.push(params);
  return params.cursor
    ? { data: [first, hidden], nextCursor: null }
    : { data: [first], nextCursor: 'page:two' };
});
assert.equal(calls.length, 2);
assert(
  calls.every((call) => call.includeHidden === true && call.limit === 100),
);
assert.equal(calls[1]?.cursor, 'page:two');
assert.deepEqual(complete.data, [first, hidden]);
assert.notEqual(complete.data[0], first);
assert.deepEqual(
  await readCompleteCodexModels(async () => ({ data: [], nextCursor: null })),
  { data: [], nextCursor: null },
);
await assert.rejects(
  readCompleteCodexModels(async () => ({ data: [], nextCursor: 'loop' })),
  /CURSOR_LOOP/,
);
await assert.rejects(
  readCompleteCodexModels(async (params) => {
    if (params.cursor) throw new Error('Second page unavailable');
    return { data: [first], nextCursor: 'next' };
  }),
  /Second page unavailable/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({
    data: [first, { ...first, hidden: true }],
    nextCursor: null,
  })),
  /CONFLICTING_DUPLICATE/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({ data: [first], nextCursor: null }), {
    pages: 1,
    entries: 0,
    timeoutMs: 1000,
  }),
  /ENTRY_LIMIT/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({ data: [first], nextCursor: 'more' }), {
    pages: 1,
    entries: 10,
    timeoutMs: 1000,
  }),
  /PAGE_LIMIT/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({ data: [], nextCursor: '' })),
  /INVALID_PAGE/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({
    data: [{ ...first, id: '' }],
    nextCursor: null,
  })),
  /INVALID_MODEL/,
);
await assert.rejects(
  readCompleteCodexModels(() => new Promise(() => {}), {
    pages: 1,
    entries: 10,
    timeoutMs: 20,
  }),
  /TIMEOUT/,
);
const invalidFields: Array<Record<string, unknown>> = [
  { hidden: 'false' },
  { isDefault: null },
  { description: null },
  { defaultReasoningEffort: '' },
  { id: 'a'.repeat(257) },
  { model: 'invalid\nmodel' },
  { displayName: 'a'.repeat(513) },
  { supportedReasoningEfforts: [null] },
  { supportedReasoningEfforts: [{ description: 'missing value' }] },
  {
    supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 3 }],
  },
  {
    supportedReasoningEfforts: [
      ...first.supportedReasoningEfforts,
      ...first.supportedReasoningEfforts,
    ],
  },
];
for (const fields of invalidFields) {
  await assert.rejects(
    readCompleteCodexModels(async () => ({
      data: [{ ...first, ...fields } as Model],
      nextCursor: null,
    })),
    /INVALID_MODEL/,
  );
}
for (const inputModalities of [
  null,
  'image',
  ['text', 1],
  ['image', 'image'],
]) {
  await assert.rejects(
    readCompleteCodexModels(async () => ({
      data: [{ ...first, inputModalities } as unknown as Model],
      nextCursor: null,
    })),
    /INVALID_MODALITIES/,
  );
}
await assert.rejects(
  readCompleteCodexModels(async (params) => ({
    data: [params.cursor ? { ...first, id: 'different-catalog-id' } : first],
    nextCursor: params.cursor ? null : 'next',
  })),
  /AMBIGUOUS_MODEL/,
);
await assert.rejects(
  readCompleteCodexModels(async () => ({
    data: [{ ...first, futureMetadata: '界'.repeat(22000) } as Model],
    nextCursor: null,
  })),
  /METADATA_LIMIT/,
);
let metadataPage = 0;
await assert.rejects(
  readCompleteCodexModels(async () => {
    const page = metadataPage++;
    return {
      data: Array.from({ length: 64 }, (_, index) => ({
        ...model(`fixture:metadata-${page}-${index}`),
        futureMetadata: 'x'.repeat(50000),
      })),
      nextCursor: page < 2 ? `metadata-page:${page + 1}` : null,
    };
  }),
  /METADATA_LIMIT/,
);
assert.equal(metadataPage, 3, 'Cumulative bound includes all pages');
// A late malformed page must reject the whole refresh, not expose its valid prefix.
await assert.rejects(
  readCompleteCodexModels(async (params) => ({
    data: [
      params.cursor ? ({ ...hidden, hidden: null } as unknown as Model) : first,
    ],
    nextCursor: params.cursor ? null : 'next',
  })),
  /INVALID_MODEL/,
);
const legacy = { ...first } as Partial<Model>;
delete legacy.inputModalities;
const future = {
  ...hidden,
  defaultReasoningEffort: 'future-effort',
  supportedReasoningEfforts: [
    { reasoningEffort: 'future-effort', description: 'New raw value' },
  ],
  inputModalities: ['text', 'future-modality'],
  futureMetadata: { revision: 2 },
} as unknown as Model;
const preserved = await readCompleteCodexModels(async () => ({
  data: [legacy as Model, future],
  nextCursor: null,
}));
assert.deepEqual(preserved.data, [legacy, future]);
assert(!Object.hasOwn(preserved.data[0], 'inputModalities'));
// Semantic default/list mismatch is handled by selection, not silently repaired here.
const inconsistentDefault = {
  ...first,
  defaultReasoningEffort: 'high' as const,
};
const noEfforts = { ...hidden, supportedReasoningEfforts: [] };
assert.deepEqual(
  (
    await readCompleteCodexModels(async () => ({
      data: [inconsistentDefault, noEfforts],
      nextCursor: null,
    }))
  ).data,
  [inconsistentDefault, noEfforts],
);
console.log(
  JSON.stringify({
    gate: 'P38 Codex complete catalog pagination',
    result: 'passed',
    liveAccount: false,
    pagination: true,
    hiddenPreserved: true,
    boundedFailures: true,
    malformedMetadataRejected: true,
    unknownMetadataPreserved: true,
    ambiguousModelIdsRejected: true,
  }),
);
