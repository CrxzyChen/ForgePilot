import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const root = resolve(
    process.env.AIGAME_WATER_EVIDENCE ?? "artifacts/water-material-20261026",
  ),
  bytes = readFileSync(`${root}/neutral-water.glb`);
const jsonLength = bytes.readUInt32LE(12),
  original = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
const bin = bytes.subarray(28 + jsonLength);
function encode(document: unknown) {
  const raw = Buffer.from(JSON.stringify(document)),
    j = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 32);
  raw.copy(j);
  const out = Buffer.alloc(28 + j.length + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  j.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + j.length);
  out.writeUInt32LE(0x004e4942, 24 + j.length);
  bin.copy(out, 28 + j.length);
  return out;
}
const cases: any[] = [];
function run(name: string, mutate: (d: any) => void, valid: boolean) {
  const doc = structuredClone(original);
  mutate(doc);
  const r = spawnSync(
    resolve("target/debug/ai-game-player.exe"),
    ["--inspect-static-glb-stdin"],
    { input: encode(doc), windowsHide: true, timeout: 30000 },
  );
  const stderr = r.stderr?.toString() ?? "",
    stdout = r.stdout?.toString() ?? "";
  cases.push({ name, status: r.status, stdout, stderr });
  assert.equal(r.status === 0, valid, `${name}: ${stdout} ${stderr}`);
  assert(!stderr.includes("panicked"), name);
}
run("valid-water", () => {}, true);
run(
  "valid-water2",
  (d) => {
    Object.assign(d.materials[0].extras.forgepilotWater, {
      version: 2,
      surfaceY: 0.025,
      refractionStrength: 1,
      absorptionDistance: 8,
      sceneReflectionStrength: 1,
    });
  },
  true,
);
for (const [key, value] of [
  ["surfaceY", 100001],
  ["refractionStrength", -1],
  ["absorptionDistance", 0],
  ["sceneReflectionStrength", 2],
])
  run(
    `reject-water2-${key}`,
    (d) => {
      Object.assign(d.materials[0].extras.forgepilotWater, {
        version: 2,
        surfaceY: 0.025,
        refractionStrength: 1,
        absorptionDistance: 8,
        sceneReflectionStrength: 1,
        [key]: value,
      });
    },
    false,
  );

for (const [key, value] of [
  ["version", 2],
  ["waveScale", 0],
  ["shoreNormal", [0, 0]],
  ["skyTexture", { index: 999 }],
  ["skyTexture", { index: -1 }],
  ["foamWidth", 0],
  ["reflectionStrength", 2],
  ["unknown", 1],
] as const)
  run(
    `reject-${key}-${JSON.stringify(value)}`,
    (d) => {
      d.materials[0].extras.forgepilotWater[key] = value;
    },
    false,
  );
run(
  "reject-transparent-water",
  (d) => {
    d.materials[0].alphaMode = "BLEND";
  },
  false,
);
run(
  "reject-metal-water",
  (d) => {
    d.materials[0].pbrMetallicRoughness.metallicFactor = 1;
  },
  false,
);
run(
  "reject-emissive-water",
  (d) => {
    d.materials[0].emissiveFactor = [1, 0, 0];
  },
  false,
);
run(
  "missing-sky-reference",
  (d) => {
    delete d.materials[0].extras.forgepilotWater.skyTexture;
  },
  false,
);
writeFileSync(
  `${root}/native-admission-tests.json`,
  JSON.stringify(
    { status: "PASS", passed: cases.length, failed: 0, skipped: 0, cases },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: "PASS", cases: cases.length }));
