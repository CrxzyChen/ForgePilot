import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTripo } from './tripo.ts';

const secret = 'TEST_SECRET_DO_NOT_PERSIST';

async function submissionFailure(response: () => Promise<Response>) {
  const state = {
    requests: 0,
    pending: false,
    rejected: false,
    submitted: false,
  };
  const options = {
    fetch: (async () => {
      state.requests++;
      return response();
    }) as typeof fetch,
    apiKey: secret,
    model: 'v3.1-20260211',
    prompt: 'A coastal turret',
    parameters: {},
    signal: new AbortController().signal,
    operationId: null,
    submissionPending: false,
    submitting: () => {
      state.pending = true;
    },
    submitted: () => {
      state.submitted = true;
    },
    rejected: () => {
      state.rejected = true;
      state.pending = false;
    },
    progress: () => {},
  };
  let failure: unknown;
  try {
    await generateTripo(options);
  } catch (error) {
    failure = error;
  }
  assert.ok(failure instanceof Error);
  assert.equal(failure.message.includes(secret), false);
  assert.equal(state.requests, 1);
  assert.equal(state.submitted, false);
  if (state.pending) {
    await assert.rejects(
      () => generateTripo({ ...options, submissionPending: true }),
      { code: 'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS' },
    );
    assert.equal(
      state.requests,
      1,
      'Unknown submissions must not be sent again',
    );
  }
  return { state, code: (failure as Error & { code: string }).code };
}

for (const [name, response] of [
  [
    'live v3 error code 2',
    () =>
      Promise.resolve(
        Response.json(
          { code: 2, message: `Invalid API key ${secret}` },
          { status: 401 },
        ),
      ),
  ],
  [
    'non-JSON response',
    () =>
      Promise.resolve(new Response(`Unauthorized ${secret}`, { status: 401 })),
  ],
  [
    'empty response',
    () => Promise.resolve(new Response(null, { status: 401 })),
  ],
] as const) {
  await test(`Tripo HTTP 401 is a definitive credential rejection: ${name}`, async () => {
    const { state, code } = await submissionFailure(response);
    assert.equal(code, 'ASSET_PROVIDER_CREDENTIAL_INVALID');
    assert.equal(state.pending, false);
    assert.equal(state.rejected, true);
  });
}

for (const [name, response] of [
  [
    'unknown 403',
    () =>
      Promise.resolve(
        Response.json({ code: 9999, message: secret }, { status: 403 }),
      ),
  ],
  [
    '500 with authentication-like code',
    () =>
      Promise.resolve(
        Response.json({ code: 2, message: secret }, { status: 500 }),
      ),
  ],
  [
    'lost POST response',
    async (): Promise<Response> => {
      throw new Error(secret);
    },
  ],
  [
    'success without task ID',
    () => Promise.resolve(Response.json({ code: 0, data: {} })),
  ],
] as const) {
  await test(`Tripo preserves reconciliation and no-resubmit boundary: ${name}`, async () => {
    const { state, code } = await submissionFailure(response);
    assert.equal(code, 'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS');
    assert.equal(state.pending, true);
    assert.equal(state.rejected, false);
  });
}
