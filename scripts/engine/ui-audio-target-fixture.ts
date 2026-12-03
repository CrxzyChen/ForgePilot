import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SceneObjectDocument } from "../../studio/contracts/scene-documents.ts";
import { modelPng } from "../fixtures/model-png.ts";
import { createUiAudioFixture } from "./ui-audio-fixture.ts";

/** Author target source without claiming compiler admission. Current source is
 * created through the installed template first; target versions stay explicit. */
export function createUiAudioTargetFixture(parent: string, journey = true) {
  const current = createUiAudioFixture(parent),
    { root, scene, manifest } = current;
  const put = (path: string, value: unknown) =>
    writeFileSync(
      join(root, path),
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value, null, 2) + "\n",
    );
  manifest.version = "game-project/10";
  manifest.ui.version = "native-ui-catalog/5";
  manifest.audio.version = "native-scene-audio/2";
  const document = {
    version: "native-ui-document/2",
    font: {
      face: "font:noto-sans-sc",
      missingFace: "reject",
      missingGlyph: "replacement",
    },
    nodes: current.document.nodes.map<Record<string, unknown>>((n) => ({
      ...n,
      ...(n.parent === "list"
        ? { anchors_min: [0, 0], anchors_max: [1, 0], offsets: [0, 0, 0, 0] }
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
    readFileSync(join(root, "ui/catalog.json"), "utf8"),
  );
  catalog.version = "native-ui-catalog/5";
  const image = modelPng(16, 255, 16, [0, 0, 0], (x, y) =>
    x < 8
      ? y < 8
        ? [255, 0, 0]
        : [0, 0, 255]
      : y < 8
        ? [0, 255, 0]
        : [255, 255, 255],
  );
  const imageResource = {
    id: "image:neutral",
    kind: "image",
    projectPath: "assets/neutral-ui.png",
    sourceHash: createHash("sha256").update(image).digest("hex"),
  };
  put(imageResource.projectPath, image);
  put("assets/native-resources.json", {
    version: "native-resource-catalog/2",
    resources: [...current.resources, imageResource],
  });
  const components: Array<{
    object: string;
    type: string;
    component: string;
    data: Record<string, unknown>;
  }> = [
    {
      object: "fixture:master",
      type: "audio:bus",
      component: "instance:bus",
      data: {
        schemaVersion: "native-audio-bus/1",
        busId: "bus:master",
        volume: 1,
        muted: false,
      },
    },
    {
      object: "fixture:effects",
      type: "audio:bus",
      component: "instance:bus",
      data: {
        schemaVersion: "native-audio-bus/1",
        busId: "bus:effects",
        volume: 1,
        muted: false,
      },
    },
    {
      object: "fixture:listener",
      type: "audio:listener",
      component: "instance:listener",
      data: {
        schemaVersion: "native-audio-listener/1",
        position: { x: 0, y: 0, z: 0 },
      },
    },
    {
      object: "fixture:emitter",
      type: "audio:emitter",
      component: "instance:emitter",
      data: {
        schemaVersion: "native-audio-emitter/1",
        position: { x: 1, y: 0, z: 0 },
        referenceDistance: 1,
        maximumDistance: 10,
      },
    },
  ];
  for (const row of components) {
    const object: SceneObjectDocument = {
      id: row.object,
      name: row.object,
      enabled: true,
      parentId: null,
      order: scene.objects.length,
      components: [
        { id: row.component, type: row.type, enabled: true, data: row.data },
      ],
    };
    scene.objects.push(object);
    manifest.systems[0].writable.push({
      object: row.object,
      component: row.component,
    });
  }
  const audio = {
    version: "native-audio-bindings/2",
    buses: [
      {
        id: "bus:master",
        key: { object: "fixture:master", component: "instance:bus" },
      },
      {
        id: "bus:effects",
        key: { object: "fixture:effects", component: "instance:bus" },
      },
    ],
    listener: { object: "fixture:listener", component: "instance:listener" },
    voices: current.definition.command.audio!.voices.map((v, i) => ({
      ...v,
      emitter:
        i % 2
          ? { object: "fixture:emitter", component: "instance:emitter" }
          : null,
    })),
  };
  const source = `import {defineSystem} from '@aigame/sdk';
const voices=${JSON.stringify(audio.voices.map((v, i) => ({ voice: v.id, clip: "clip:tone-" + (i % 4) })))} as const;
export const update=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});
 if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);
 ${
   journey
     ? `
 if(ctx.tick===120)ctx.writeField('fixture:effects','instance:bus','/volume',0.5);
 if(ctx.tick===180)ctx.writeField('fixture:effects','instance:bus','/muted',true);
 if(ctx.tick===240)ctx.writeBatch([{object:'fixture:effects',component:'instance:bus',pointer:'/volume',value:1},{object:'fixture:effects',component:'instance:bus',pointer:'/muted',value:false}]);
 if(ctx.tick===300)ctx.writeField('fixture:emitter','instance:emitter','/position',{x:5.5,y:0,z:0});
 if(ctx.tick===360)ctx.writeField('fixture:emitter','instance:emitter','/position',{x:10,y:0,z:0});
 if(ctx.tick===420)ctx.writeField('fixture:emitter','instance:emitter','/position',{x:1,y:0,z:0});
 if(ctx.tick===480)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'pause'}});
 if(ctx.tick===510)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'resume'}});
 if(ctx.tick===540)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'seek',frame:12000}});
 if(ctx.tick===600)ctx.writeField('fixture:master','instance:bus','/volume',0.5);
 if(ctx.tick===660)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'stop'}});
 `
     : ""
 }
 ctx.setState({tick:ctx.tick,voice:ctx.readAudio!('voice:neutral-00'),activation:ctx.readInput('ui:activate')});
}});\n`;
  put("scripts/ui-audio.ts", source);
  put("scripts/runtime.json", manifest);
  put(manifest.scene, scene);
  put("ui/main.ui.json", document);
  put("ui/catalog.json", catalog);
  put("audio/voices.json", audio);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  return {
    root,
    manifest,
    scene,
    document,
    catalog,
    audio,
    components,
    imageResource,
    resources: [...current.resources, imageResource],
    files,
    journey,
    status: "TARGET_AUTHORED_NOT_ADMITTED" as const,
  };
}
