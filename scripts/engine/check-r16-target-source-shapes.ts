import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { build } from "esbuild";
import schemas from "../../docs/design/R16-TARGET-SOURCE-SCHEMAS.json" with { type: "json" };
import semantics from "../../docs/design/R16-TARGET-SOURCE-SEMANTICS.json" with { type: "json" };
import { createUiAudioFixture } from "./ui-audio-fixture.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const base = "artifacts/engine-functional/r16-target-source-shapes";
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, "run-")),
  files: string[] = [];
const dependencies = await build({
  entryPoints: ["scripts/engine/check-r16-target-source-shapes.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const ajv = new Ajv2020({ allErrors: true, strict: true, strictNumbers: true });
ajv.addSchema(schemas);
const validators = Object.fromEntries(
  ["document", "catalog", "audioSource", "bus", "listener", "emitter"].map(
    (name) => {
      const validate = ajv.getSchema(schemas.$id + "#/$defs/" + name);
      assert(validate, name);
      return [name, validate];
    },
  ),
);
const key = (object: string, component: string) => ({ object, component });
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  files.push(path);
  return value;
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "target-source-shapes",
  "DRAFT_SCHEMA_EXAMPLES_ONLY_NOT_FORMAL_OR_RUNTIME_ACCEPTANCE",
  [
    {
      id: "six-exact-target-envelopes-full-neutral-scale-and-font-identity",
      run() {
        const fixture = createUiAudioFixture(out);
        files.push(...fixture.files);
        const document = {
          version: "native-ui-document/2",
          font: {
            face: "font:noto-sans-sc",
            missingFace: "reject",
            missingGlyph: "replacement",
          },
          nodes: fixture.document.nodes.map<Record<string, unknown>>((n) => ({
            ...n,
            ...(n.parent === "list"
              ? {
                  anchors_min: [0, 0],
                  anchors_max: [1, 0],
                  offsets: [0, 0, 0, 0],
                }
              : {}),
            text_style: ["button", "label"].includes(n.kind)
              ? { size: 16, align: "left" }
              : null,
            image: null,
            fixed_list: n.id === "list" ? { row_height: 24 } : null,
          })),
        };
        document.nodes.push({
          id: "image",
          parent: "menu",
          kind: "image",
          text: "",
          anchors_min: [0, 0],
          anchors_max: [0, 0],
          offsets: [16, 548, 40, 572],
          visible: true,
          enabled: true,
          clip_children: false,
          text_style: null,
          image: { resource: "image:neutral", fit: "contain" },
          fixed_list: null,
        });
        const catalog = JSON.parse(
          readFileSync(join(fixture.root, "ui/catalog.json"), "utf8"),
        );
        catalog.version = "native-ui-catalog/5";
        const audioSource = {
          version: "native-audio-bindings/2",
          buses: [
            { id: "bus:master", key: key("fixture:master", "instance:bus") },
            { id: "bus:effects", key: key("fixture:effects", "instance:bus") },
          ],
          listener: key("fixture:listener", "instance:listener"),
          voices: fixture.definition.command.audio!.voices.map((v, i) => ({
            ...v,
            emitter: i % 2 ? key("fixture:emitter", "instance:emitter") : null,
          })),
        };
        const examples: Record<string, unknown> = {
          document,
          catalog,
          audioSource,
          bus: {
            schemaVersion: "native-audio-bus/1",
            busId: "bus:master",
            volume: 0.5,
            muted: false,
          },
          listener: {
            schemaVersion: "native-audio-listener/1",
            position: { x: 0, y: 0, z: 0 },
          },
          emitter: {
            schemaVersion: "native-audio-emitter/1",
            position: { x: 3, y: 0, z: 0 },
            referenceDistance: 1,
            maximumDistance: 10,
          },
        };
        for (const [name, example] of Object.entries(examples)) {
          assert(
            validators[name]!(example),
            JSON.stringify(validators[name]!.errors),
          );
          raw("example-" + name, example);
        }
        assert.equal(hashFile(semantics.font.file), semantics.font.sha256);
        assert.equal(
          readFileSync(semantics.font.file).length,
          semantics.font.bytes,
        );
        return raw("positive", {
          envelopes: Object.keys(examples),
          nodes: document.nodes.length,
          listItems: 200,
          voices: audioSource.voices.length,
          font: semantics.font,
          status: "SHAPE_ONLY",
          sourceAdmission: "NOT_IMPLEMENTED_UNAVAILABLE",
        });
      },
    },
    {
      id: "reject-unknown-fields-wrong-versions-types-and-explicit-capacity-overflow",
      run() {
        const read = (name: string): Record<string, unknown> =>
          JSON.parse(
            readFileSync(join(out, "example-" + name + ".json"), "utf8"),
          );
        const rows: unknown[] = [];
        const reject = (name: string, type: string, value: unknown) => {
          const validate = validators[type]!;
          assert.equal(validate(value), false, name);
          rows.push({ name, type, errors: structuredClone(validate.errors) });
          raw("negative-" + name, value);
        };
        for (const type of Object.keys(validators))
          reject(type + "-unknown-field", type, {
            ...read(type),
            unexpected: true,
          });
        reject("document-old-version", "document", {
          ...read("document"),
          version: "native-ui-document/1",
        });
        reject("catalog-old-version", "catalog", {
          ...read("catalog"),
          version: "native-ui-catalog/4",
        });
        reject("audio-old-version", "audioSource", {
          ...read("audioSource"),
          version: "native-audio-bindings/1",
        });
        reject("bus-volume", "bus", { ...read("bus"), volume: 1.01 });
        reject("bus-string-muted", "bus", { ...read("bus"), muted: "false" });
        reject("position-bound", "listener", {
          ...read("listener"),
          position: { x: 1e9 + 1, y: 0, z: 0 },
        });
        reject("position-nonfinite", "listener", {
          ...read("listener"),
          position: { x: Infinity, y: 0, z: 0 },
        });
        reject("reference-zero", "emitter", {
          ...read("emitter"),
          referenceDistance: 0,
        });
        reject("reference-negative", "emitter", {
          ...read("emitter"),
          maximumDistance: -1,
        });
        const document = read("document"),
          nodes = document.nodes as Array<Record<string, unknown>>;
        reject("node-overflow", "document", {
          ...document,
          nodes: Array.from({ length: 4097 }, () => nodes[0]),
        });
        reject("missing-font-policy", "document", {
          ...document,
          font: { face: "font:noto-sans-sc" },
        });
        reject("text-size", "document", {
          ...document,
          nodes: [{ ...nodes[1], text_style: { size: 97, align: "left" } }],
        });
        reject("panel-text-style", "document", {
          ...document,
          nodes: [{ ...nodes[0], text_style: { size: 16, align: "left" } }],
        });
        reject("image-url", "document", {
          ...document,
          nodes: [
            {
              ...nodes.at(-1),
              image: {
                resource: "https://example.com/image.png",
                fit: "contain",
              },
            },
          ],
        });
        reject("list-on-button", "document", {
          ...document,
          nodes: [{ ...nodes[3], fixed_list: { row_height: 24 } }],
        });
        const audio = read("audioSource");
        reject("voice-overflow", "audioSource", {
          ...audio,
          voices: Array.from(
            { length: 129 },
            () => (audio.voices as unknown[])[0],
          ),
        });
        reject("bus-overflow", "audioSource", {
          ...audio,
          buses: Array.from(
            { length: 33 },
            () => (audio.buses as unknown[])[0],
          ),
        });
        reject("listener-handle", "audioSource", {
          ...audio,
          listener: { object: 0, component: 1 },
        });
        const catalog = read("catalog");
        const entries = catalog.documents as Array<Record<string, unknown>>;
        for (const [index, source] of [
          "../outside.json",
          "./menu.json",
          "/menu.json",
          "C:\\menu.json",
        ].entries())
          reject("catalog-escaped-path-" + index, "catalog", {
            ...catalog,
            documents: [{ ...entries[0], source }],
          });
        reject("unknown-font-policy", "document", {
          ...document,
          font: {
            face: "font:noto-sans-sc",
            missingFace: "system-font",
            missingGlyph: "replacement",
          },
        });
        const voice = {
          ...(audio.voices as Array<Record<string, unknown>>)[0],
        };
        delete voice.emitter;
        reject("missing-explicit-emitter", "audioSource", {
          ...audio,
          voices: [voice],
        });
        assert.equal(rows.length, 30);
        return raw("negatives", {
          rows,
          scope:
            "Shape validation only. Duplicate identity, parent topology, resource closure, UTF-8 aggregate size, cross-field distance and component permissions need executable semantic admission before implementation acceptance.",
        });
      },
    },
  ],
  [
    ...Object.keys(dependencies.metafile!.inputs),
    ...readdirSync("templates", { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name)),
    "scripts/engine/check-r16-target-source-shapes.ts",
    "scripts/engine/ui-audio-fixture.ts",
    "scripts/engine/evidence.ts",
    "docs/design/R16-TARGET-SOURCE-SCHEMAS.json",
    "docs/design/R16-TARGET-SOURCE-SEMANTICS.json",
    semantics.font.file,
    "node_modules/ajv/package.json",
    "package-lock.json",
  ],
  () => files,
);
