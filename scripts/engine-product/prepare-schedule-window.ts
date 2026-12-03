import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRuntimeWindowFixture } from "../engine/runtime-window-fixture.ts";
const base = resolve("artifacts/engine-product/N01");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "player-window-"));
const fixture = createRuntimeWindowFixture(
  output,
  process.argv.includes("--projection-refresh"),
);
writeFileSync(
  join(output, "fixture.json"),
  JSON.stringify(fixture, null, 2) + "\n",
);
console.log(output);
