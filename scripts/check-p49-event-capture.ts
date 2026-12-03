import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { animationEventRuntimeResources } from '../studio/animation/animation-event-runtime-resources.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-event-capture-')),
  root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const manifest = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scene = JSON.parse(
  readFileSync(join(root, manifest.entry.scene), 'utf8'),
) as SceneDocument;
const component = scene.objects
  .flatMap((o) => o.components)
  .find((c) => c.type === 'render:mesh3d' && c.data.animation)!;
const sourcePath = (component.data.animation as { sourcePath: string })
  .sourcePath;
const sourceText = readFileSync(join(root, sourcePath), 'utf8'),
  source = JSON.parse(sourceText);
const eventPath = 'animations/events/capture.events.json';
mkdirSync(join(root, 'animations/events'), { recursive: true });
const eventText = JSON.stringify({
  schemaVersion: '1.0.0',
  id: 'animation-event-set:capture',
  markers: [
    {
      id: 'animation-event:step',
      clipId: source.clips[0].id,
      tick: 1,
      payload: { sound: 'step' },
    },
  ],
});
writeFileSync(join(root, eventPath), eventText);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
component.data.eventBinding = {
  schemaVersion: '1.0.0',
  eventPath,
  sourceHash: hash(sourceText),
  eventHash: hash(eventText),
};
const before = JSON.stringify(scene),
  captured = animationEventRuntimeResources(root, [scene]);
assert.equal(Object.keys(captured.resources).length, 1);
assert.equal(Object.keys(captured.revisions).length, 2);
assert.deepEqual(
  animationEventRuntimeResources(root, [scene, structuredClone(scene)]),
  captured,
);
assert.equal(JSON.stringify(scene), before);
writeFileSync(join(root, eventPath), eventText + '\n');
assert.throws(() => animationEventRuntimeResources(root, [scene]), /revision/);
assert.equal(captured.revisions[eventPath], hash(eventText));
(component.data.eventBinding as { eventHash: string }).eventHash = hash(
  eventText + '\n',
);
const refreshed = animationEventRuntimeResources(root, [scene]);
assert.notDeepEqual(refreshed.revisions, captured.revisions);
component.enabled = false;
assert.deepEqual(animationEventRuntimeResources(root, [scene]), {
  resources: {},
  revisions: {},
});
component.enabled = true;
component.data.eventBinding = {
  ...(component.data.eventBinding as object),
  extra: true,
};
assert.throws(() => animationEventRuntimeResources(root, [scene]));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', captured, refreshed }, null, 2),
);
console.log(
  'PASS event resource capture, deduplication, revision guard, refresh and disabled components: ' +
    evidence,
);
