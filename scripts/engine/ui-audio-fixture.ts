import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ProjectManager } from "../../studio/project/project-manager.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { nativeBuiltinComponents } from "../../studio/compiler/native-project-contract.ts";
import type { SceneObjectDocument } from "../../studio/contracts/scene-documents.ts";

/** Fresh current-contract source. This is not the unavailable R16 target or a
 * window/audio qualification. Keep the full 200-row/32-voice neutral load. */
export function createUiAudioFixture(parent: string) {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve("templates"),
    storageDirectory: join(parent, "manager"),
    engineVersion: "0.4.0-preview.1",
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: "neutral-ui-audio",
    name: "Neutral UI and audio",
    preset: "empty-2d",
    initializeGit: false,
  });
  manager.closeProject();
  const put = (path: string, value: unknown) => {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(
      full,
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value, null, 2) + "\n",
    );
  };
  const manifest = JSON.parse(
    readFileSync(join(root, "scripts/runtime.json"), "utf8"),
  );
  const writable: Array<{ object: string; component: string }> = [];
  Object.assign(manifest, {
    version: "game-project/9",
    seed: 1601,
    rendering: { version: "native-scene-render/1" },
    ui: { version: "native-ui-catalog/4", source: "ui/catalog.json" },
    audio: { version: "native-scene-audio/1", source: "audio/voices.json" },
    resource_catalog: "assets/native-resources.json",
    modules: [{ id: "module:neutral-ui-audio", source: "scripts/ui-audio.ts" }],
    systems: [
      {
        id: "system:neutral-ui-audio",
        module: "module:neutral-ui-audio",
        export: "update",
        writable,
        object_namespace: null,
      },
    ],
    input_actions: { "ui:activate": "number", "input:unconsumed": "number" },
  });
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), "utf8"));
  const objects: SceneObjectDocument[] = [];
  Object.assign(scene, {
    objects,
    id: "fixture:neutral-ui-audio",
    name: "Neutral UI and audio",
  });
  manifest.builtin_components = [
    ...new Set([...manifest.builtin_components, "render:camera2d"]),
  ];
  const camera = nativeBuiltinComponents(
    ["render:camera2d"],
    "game-project/9",
  )[0];
  assert(camera);
  objects.push({
    id: "fixture:camera",
    name: "Camera",
    enabled: true,
    parentId: null,
    order: 0,
    components: [
      {
        id: "instance:camera",
        type: camera.type,
        enabled: true,
        data: Object.fromEntries(
          camera.fields.map((f) => [f.name, structuredClone(f.default)]),
        ),
      },
    ],
  });
  const node = (
    id: string,
    parent: string | null,
    kind: string,
    text: string,
    offsets: number[],
    clip_children = false,
  ) => ({
    id,
    parent,
    kind,
    text,
    anchors_min: [0, 0],
    anchors_max: [0, 0],
    offsets,
    visible: true,
    enabled: true,
    clip_children,
  });
  const nodes = [
    node("menu", null, "panel", "", [40, 40, 680, 620]),
    node(
      "title",
      "menu",
      "label",
      "中文菜单 · 音频与滚动列表",
      [16, 12, 624, 48],
    ),
    node("list", "menu", "panel", "", [16, 64, 624, 544], true),
  ];
  const bindings = [],
    stateBindings = [];
  for (let i = 0; i < 200; i++) {
    const id = "row-" + String(i).padStart(3, "0"),
      key = { object: "fixture:" + id, component: "instance:ui" },
      text = "菜单项目 " + String(i + 1).padStart(3, "0");
    nodes.push(
      node(id, "list", "button", text, [0, i * 24, 608, (i + 1) * 24]),
    );
    bindings.push({ node: id, action: "ui:activate" });
    stateBindings.push({ node: id, key, maxTextBytes: 64 });
    objects.push({
      id: key.object,
      name: text,
      enabled: true,
      parentId: null,
      order: objects.length,
      components: [
        {
          id: key.component,
          type: "ui:state",
          enabled: true,
          data: {
            schemaVersion: "native-ui-state/1",
            text,
            visible: true,
            enabled: true,
          },
        },
      ],
    });
    writable.push(key);
  }
  const document = { version: "native-ui-document/1", nodes };
  put("ui/main.ui.json", document);
  put("ui/catalog.json", {
    version: "native-ui-catalog/4",
    entry: "ui:main",
    documents: [
      { id: "ui:main", source: "ui/main.ui.json", bindings, stateBindings },
    ],
  });
  const resources = [],
    frequencies = [440, 660, 880, 1100];
  for (const [index, frequency] of frequencies.entries()) {
    const frames = 48000,
      bytes = Buffer.alloc(44 + frames * 4);
    bytes.write("RIFF");
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write("WAVEfmt ", 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(2, 22);
    bytes.writeUInt32LE(48000, 24);
    bytes.writeUInt32LE(48000 * 4, 28);
    bytes.writeUInt16LE(4, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write("data", 36);
    bytes.writeUInt32LE(frames * 4, 40);
    for (let frame = 0; frame < frames; frame++) {
      const sample = Math.sin((2 * Math.PI * frequency * frame) / 48000);
      bytes.writeInt16LE(Math.round(sample * 16383), 44 + frame * 4);
      bytes.writeInt16LE(Math.round(sample * 8191), 46 + frame * 4);
    }
    const projectPath = `assets/tone-${index}.wav`;
    put(projectPath, bytes);
    resources.push({
      id: `clip:tone-${index}`,
      kind: "audio",
      projectPath,
      sourceHash: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  const voices = [];
  for (let i = 0; i < 32; i++) {
    const id = "voice:neutral-" + String(i).padStart(2, "0"),
      key = { object: "fixture:voice-" + i, component: "instance:audio" };
    voices.push({ id, key });
    writable.push(key);
    objects.push({
      id: key.object,
      name: "Voice " + i,
      enabled: true,
      parentId: null,
      order: objects.length,
      components: [
        {
          id: key.component,
          type: "audio:voice",
          enabled: true,
          data: {
            schemaVersion: "native-audio-voice/1",
            voiceId: id,
            clipId: "clip:tone-" + (i % 4),
            busId: i % 2 ? "bus:effects" : "bus:master",
            anchorTick: 0,
            positionUnits: 0,
            playSequence: 0,
            playing: false,
            loop: true,
            volume: 0.025,
          },
        },
      ],
    });
  }
  put("audio/voices.json", {
    version: "native-audio-bindings/1",
    buses: ["bus:master", "bus:effects"],
    voices,
  });
  put("assets/native-resources.json", {
    version: "native-resource-catalog/2",
    resources,
  });
  // Literal semantic IDs retain the installed SDK type. String concatenation
  // in the guest previously failed tsc and is not hidden behind a cast.
  put(
    "scripts/ui-audio.ts",
    `import {defineSystem} from '@aigame/sdk';
const voices=${JSON.stringify(voices.map((v, i) => ({ voice: v.id, clip: "clip:tone-" + (i % 4) })))} as const;
export const update=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});
 if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);
 ctx.setState({tick:ctx.tick,voice:ctx.readAudio!('voice:neutral-00'),activation:ctx.readInput('ui:activate')});
}});\n`,
  );
  put(manifest.scene, scene);
  put("scripts/runtime.json", manifest);
  const definition = prepareNativeProjectDefinition(root);
  assert.equal(definition.command.audio!.voices.length, 32);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  return { root, manifest, scene, document, resources, definition, files };
}
