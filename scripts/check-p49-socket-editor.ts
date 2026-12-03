import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import { projectEditorSocketSnapshot } from '../studio/animation/animation-socket-editor-projection.ts';
import { prepareSocketRuntime } from '../studio/animation/animation-socket-runtime.ts';
import type { validateSceneSocketBindings } from '../studio/animation/animation-socket-authoring-binding.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-socket-editor-')),
  root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const path = JSON.parse(readFileSync(join(root, 'project.aigame.json'), 'utf8'))
  .entry.scene;
const text = readFileSync(join(root, path), 'utf8');
const data = callImportMcp<
  ReturnType<typeof validateSceneSocketBindings> & {
    scene: SceneDocument;
    path: string;
  }
>(root, 'scene.sockets.read', { path });
assert.equal(data.path, path);
assert.deepEqual(data.scene, JSON.parse(text));
const assets = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets;
const snapshot = projectSceneToRenderSnapshot({ scene: data.scene, assets });
const before = JSON.stringify(snapshot);
const projected = projectEditorSocketSnapshot(snapshot, data);
assert.deepEqual(
  projected,
  prepareSocketRuntime(root, [data.scene]).project(snapshot, data.scene),
);
assert.equal(JSON.stringify(snapshot), before);
const owner = data.owners[0].objectId,
  follower = data.attachments[0].objectId;
const dragging = {
  ...snapshot,
  payload: {
    ...snapshot.payload,
    drawables: snapshot.payload.drawables.map((d) =>
      d.objectId === owner
        ? {
            ...d,
            transform3d: {
              ...d.transform3d!,
              position: [
                d.transform3d!.position[0] + 5,
                d.transform3d!.position[1],
                d.transform3d!.position[2],
              ] as const,
            },
          }
        : d,
    ),
  },
};
const moved = projectEditorSocketSnapshot(dragging, data);
const original = projected.payload.drawables.find(
  (d) => d.objectId === follower,
)!.worldMatrix!;
const changed = moved.payload.drawables.find(
  (d) => d.objectId === follower,
)!.worldMatrix!;
assert(Math.abs(changed[12] - original[12] - 5) < 1e-10);
assert.equal(readFileSync(join(root, path), 'utf8'), text);
const socketPath = join(root, data.attachments[0].socketPath),
  socketText = readFileSync(socketPath, 'utf8');
writeFileSync(socketPath, socketText + '\n');
callImportMcp(root, 'scene.sockets.read', { path }, { expectError: true });
writeFileSync(socketPath, socketText);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', projected, moved }, null, 2),
);
console.log(
  'PASS MCP editor socket read, runtime parity, immediate drag projection, immutability and stale resource rejection: ' +
    evidence,
);
