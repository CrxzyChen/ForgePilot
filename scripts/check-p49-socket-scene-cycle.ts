import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateSceneSocketBindings } from '../studio/animation/animation-socket-authoring-binding.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import type { AnimationSocketBinding } from '../studio/animation/animation-socket-binding.ts';
const root = resolve(process.argv[2]);
const path = JSON.parse(readFileSync(join(root, 'project.aigame.json'), 'utf8'))
  .entry.scene;
const scene = JSON.parse(
  readFileSync(join(root, path), 'utf8'),
) as SceneDocument;
const follower = scene.objects.find((o) =>
  o.components.some((c) => c.data.socketBinding),
)!;
const component = follower.components.find((c) => c.data.socketBinding)!;
const binding = component.data.socketBinding as AnimationSocketBinding;
validateSceneSocketBindings(root, scene);
const owner = scene.objects.find((o) => o.id === binding.ownerObjectId)!;
owner.components.find(
  (c) => c.id === binding.ownerComponentId,
)!.data.socketBinding = {
  ...binding,
  ownerObjectId: follower.id,
  ownerComponentId: component.id,
};
assert.throws(() => validateSceneSocketBindings(root, scene), /cycle/);
console.log('PASS authoring rejects a two-object socket dependency cycle');
