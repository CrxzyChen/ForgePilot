import assert from "node:assert/strict";
import test from "node:test";
import { generateTripo } from "./tripo.ts";

function glb() {
  const raw = Buffer.from(
    JSON.stringify({ asset: { version: "2.0" }, meshes: [{}] }),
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

function resume(modelUrl: string, previewUrl?: string) {
  const downloads: string[] = [];
  const result = generateTripo({
    model: "v3.1-20260211",
    prompt: "Existing successful task download",
    parameters: {},
    apiKey: "PRIVATE_API_TOKEN",
    signal: new AbortController().signal,
    operationId: "existing-task",
    submissionPending: false,
    submitting: () => assert.fail("Must not resubmit a billable generation"),
    submitted: () => assert.fail("Must preserve the existing operation"),
    progress: () => {},
    fetch: (async (input, init) => {
      assert.equal(init?.method ?? "GET", "GET");
      assert.equal(init?.redirect, "error");
      const url = new URL((typeof input === 'string' ? input : input instanceof URL ? input.href : input.url));
      if (url.hostname === "openapi.tripo3d.ai") {
        assert.equal(url.pathname, "/v3/tasks/existing-task");
        return Response.json({
          code: 0,
          data: {
            status: "success",
            output: {
              model_url: modelUrl,
              rendered_image_url: previewUrl,
            },
          },
        });
      }
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      downloads.push(url.href);
      return new Response(
        url.pathname.endsWith(".glb")
          ? glb()
          : Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );
    }) as typeof fetch,
  });
  return { result, downloads };
}

void test("Tripo existing task downloads model and preview from the current exact CDN without resubmission", async () => {
  const { result, downloads } = resume(
    "https://openapi-dl.data.tripo3d.com/task/model.glb?signature=opaque",
    "https://openapi-dl.data.tripo3d.com/task/preview.png?signature=opaque",
  );
  const output = await result;
  assert.deepEqual(output.bytes, glb());
  assert.equal(output.preview?.mime, "image/png");
  assert.equal(downloads.length, 2);
});

void test("Tripo download admission retains HTTPS, credentials, port and exact host boundaries", async () => {
  for (const url of [
    "http://openapi-dl.data.tripo3d.com/a.glb",
    "https://user:pass@openapi-dl.data.tripo3d.com/a.glb",
    "https://openapi-dl.data.tripo3d.com:8443/a.glb",
    "https://openapi-dl.data.tripo3d.com.attacker.invalid/a.glb",
    "https://arbitrary.tripo3d.com/a.glb",
    "https://127.0.0.1/a.glb",
  ]) {
    const { result, downloads } = resume(url);
    await assert.rejects(result, { code: "ASSET_PROVIDER_URL_REJECTED" });
    assert.equal(downloads.length, 0);
  }
});

void test("Tripo skips an untrusted optional preview while retaining the valid model", async () => {
  const { result, downloads } = resume(
    "https://cdn.tripo3d.ai/model.glb",
    "https://attacker.invalid/preview.png",
  );
  assert.deepEqual((await result).bytes, glb());
  assert.equal(downloads.length, 1);
});
