import assert from "node:assert/strict";
import test from "node:test";
import { validateStreamCells } from "./native-stream-cell.ts";
import type { SceneDocument } from "../contracts/scene-documents.ts";

const object = (id: string, cell = "neutral:a") => ({
  id,
  enabled: true,
  components: [
    {
      id: id + ":mesh",
      type: "render:mesh3d",
      enabled: true,
      data: { mesh: "neutral:mesh" },
    },
    {
      id: id + ":cell",
      type: "render:stream-cell",
      enabled: true,
      data: {
        version: "native-static-stream-cell/1",
        cell,
        min: { x: 0, y: 0, z: 0 },
        max: { x: 100, y: 100, z: 100 },
        loadDistance: 20,
        unloadDistance: 40,
      },
    },
  ],
});
const scene = (objects: unknown[], space = "3d") =>
  ({ space, objects }) as SceneDocument;
await test("static partition identity ignores JSON axis order but rejects conflicting definitions", () => {
  const a = object("neutral:a"),
    b = object("neutral:b");
  b.components[1]!.data.min = { z: 0, y: 0, x: 0 };
  validateStreamCells(scene([a, b]));
  b.components[1]!.data.max = { x: 101, y: 100, z: 100 };
  assert.throws(() => validateStreamCells(scene([a, b])), /Conflicting/);
});
await test("inactive partition definitions, dynamic members and finite capacities remain validated", () => {
  const a = object("neutral:a");
  a.enabled = false;
  a.components[1]!.enabled = false;
  for (const [field, value] of [
    ["version", "old"],
    ["loadDistance", 40],
    ["unloadDistance", NaN],
    ["cell", "../invalid"],
    ["max", { x: 0, y: 100, z: 100 }],
  ] as const) {
    const b = structuredClone(a);
    Object.assign(b.components[1]!.data, { [field]: value });
    assert.throws(() => validateStreamCells(scene([b])));
  }
  const dynamic = object("neutral:dynamic");
  dynamic.components.push({
    id: "neutral:animation",
    type: "render:animation",
    enabled: false,
    data: {},
  } as (typeof dynamic.components)[number]);
  assert.throws(() => validateStreamCells(scene([dynamic])));
  assert.throws(() => validateStreamCells(scene([a], "2d")));
  assert.throws(
    () =>
      validateStreamCells(
        scene(
          Array.from({ length: 257 }, (_, i) =>
            object("neutral:" + i, "cell:" + i),
          ),
        ),
      ),
    /maximum/,
  );
  assert.throws(
    () =>
      validateStreamCells(
        scene(Array.from({ length: 4097 }, (_, i) => object("neutral:" + i))),
      ),
    /maximum/,
  );
});
