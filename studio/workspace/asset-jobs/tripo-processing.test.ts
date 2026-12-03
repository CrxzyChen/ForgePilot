import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTripo, validateTripoParameters } from './tripo.ts';
function glb() {
  const raw = Buffer.from(
    JSON.stringify({ asset: { version: '2.0' }, meshes: [{}] }),
  );
  const data = Buffer.alloc(20 + Math.ceil(raw.length / 4) * 4, 32);
  data.writeUInt32LE(0x46546c67, 0);
  data.writeUInt32LE(2, 4);
  data.writeUInt32LE(data.length, 8);
  data.writeUInt32LE(data.length - 20, 12);
  data.writeUInt32LE(0x4e4f534a, 16);
  raw.copy(data, 20);
  return data;
}
async function run(
  model: string,
  parameters: Record<string, string | number | boolean>,
  riggable = true,
  operationId: string | null = null,
) {
  const calls: { path: string; body: Record<string, unknown> | null }[] = [];
  const state = { pending: false, submitted: null as string | null };
  const bytes = await generateTripo({
    model,
    parameters,
    prompt: 'Protocol test',
    apiKey: 'TEST_SECRET',
    signal: new AbortController().signal,
    operationId,
    submissionPending: false,
    submitting: () => {
      state.pending = true;
    },
    submitted: (id) => {
      state.pending = false;
      state.submitted = id;
    },
    progress: () => {},
    fetch: (async (url, init) => {
      const path = new URL(
          typeof url === 'string'
            ? url
            : url instanceof URL
              ? url.href
              : url.url,
        ).pathname,
        body =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : null;
      calls.push({ path, body });
      if (path.endsWith('.glb')) return new Response(glb());
      if (init?.method === 'POST')
        return Response.json({
          code: 0,
          data: { task_id: path.endsWith('rig-check') ? 'check_1' : 'paid_1' },
        });
      return Response.json({
        code: 0,
        data: path.endsWith('/check_1')
          ? { status: 'success', output: { riggable, topology: 'biped' } }
          : {
              status: 'success',
              output: { model_url: 'https://cdn.tripo3d.ai/result.glb' },
            },
      });
    }) as typeof fetch,
  });
  return { calls, state, bytes };
}
await test('rig checks compatibility before submitting the versioned paid rig', async () => {
  const r = await run('v3.0-20260909', {
    operation: 'rig',
    inputTaskId: 'source_1',
    rig_type: 'biped',
    spec: 'mixamo',
  });
  assert.deepEqual(
    r.calls.slice(0, 3).map((v) => v.path),
    ['/v3/animations/rig-check', '/v3/tasks/check_1', '/v3/animations/rig'],
  );
  assert.deepEqual(r.calls[2].body, {
    input: 'source_1',
    model: 'v3.0-20260909',
    rig_type: 'biped',
    spec: 'mixamo',
    out_format: 'glb',
  });
  assert.equal(r.state.submitted, 'paid_1');
});
await test('failed rig compatibility never submits paid processing', async () => {
  await assert.rejects(
    () =>
      run(
        'v3.0-20260909',
        {
          operation: 'rig',
          inputTaskId: 'source_1',
          rig_type: 'biped',
          spec: 'mixamo',
        },
        false,
      ),
    { code: 'ASSET_PROVIDER_NOT_RIGGABLE' },
  );
});
await test('retarget sends bounded explicit clips in-place with geometry', async () => {
  const r = await run('retarget-v3', {
    operation: 'retarget',
    inputTaskId: 'rig_1',
    animations: 'preset:idle,preset:run,preset:shoot,preset:hurt,preset:fall',
    animate_in_place: true,
  });
  assert.deepEqual(r.calls[0], {
    path: '/v3/animations/retarget',
    body: {
      input: 'rig_1',
      animations: [
        'preset:idle',
        'preset:run',
        'preset:shoot',
        'preset:hurt',
        'preset:fall',
      ],
      out_format: 'glb',
      export_with_geometry: true,
      animate_in_place: true,
    },
  });
});
await test('retopology maps its model explicitly and keeps texture bake options', async () => {
  const r = await run('retopology-v3.0', {
    operation: 'retopology',
    inputTaskId: 'mesh_1',
    face_limit: 12000,
    quad: false,
    smart_uv: true,
    bake: true,
  });
  assert.equal(r.calls[0].path, '/v3/mesh/decimate');
  assert(r.calls[0].body);
  assert.equal(r.calls[0].body.model, 'v3.0');
  assert.equal(r.calls[0].body.bake, true);
});
await test('known rig resumes by GET without another compatibility or paid POST', async () => {
  const r = await run(
    'v3.0-20260909',
    {
      operation: 'rig',
      inputTaskId: 'source_1',
      rig_type: 'biped',
      spec: 'mixamo',
    },
    true,
    'paid_1',
  );
  assert.equal(r.calls[0].path, '/v3/tasks/paid_1');
  assert(r.calls.every((v) => v.body === null));
});
await test('processing admission rejects mixed generation parameters, URLs and unknown presets', () => {
  const cases: Record<string, string | number | boolean>[] = [
    {
      operation: 'rig',
      inputTaskId: 'source_1',
      rig_type: 'biped',
      spec: 'mixamo',
      pbr: true,
    },
    {
      operation: 'rig',
      inputTaskId: 'https://other.test/model',
      rig_type: 'biped',
      spec: 'mixamo',
    },
    {
      operation: 'retarget',
      inputTaskId: 'rig_1',
      animations: 'preset:unknown',
      animate_in_place: true,
    },
    {
      operation: 'retarget',
      inputTaskId: 'rig_1',
      animations: 'preset:idle,preset:idle',
      animate_in_place: true,
    },
  ];
  for (const params of cases)
    assert.throws(() => validateTripoParameters(params), {
      code: 'ASSET_JOB_PARAMETER_INVALID',
    });
});
await test('paid rig lost response keeps the reconciliation boundary', async () => {
  let posts = 0,
    pending = false;
  const options = {
    model: 'v3.0-20260909',
    parameters: {
      operation: 'rig',
      inputTaskId: 'source_1',
      rig_type: 'biped',
      spec: 'mixamo',
    },
    prompt: 'test',
    apiKey: 'TEST_SECRET',
    signal: new AbortController().signal,
    operationId: null,
    submissionPending: false,
    submitting: () => {
      pending = true;
    },
    submitted: () => assert.fail('No ID was returned'),
    progress: () => {},
    fetch: (async (url, init) => {
      const path = new URL(
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      ).pathname;
      if (init?.method === 'POST') {
        posts++;
        if (path.endsWith('rig')) throw Error('TEST_SECRET');
        return Response.json({ code: 0, data: { task_id: 'check_1' } });
      }
      return Response.json({
        code: 0,
        data: {
          status: 'success',
          output: { riggable: true, topology: 'biped' },
        },
      });
    }) as typeof fetch,
  };
  await assert.rejects(() => generateTripo(options), {
    code: 'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS',
  });
  assert(pending);
  await assert.rejects(
    () => generateTripo({ ...options, submissionPending: true }),
    { code: 'ASSET_PROVIDER_TIMEOUT_AMBIGUOUS' },
  );
  assert.equal(posts, 2);
});
