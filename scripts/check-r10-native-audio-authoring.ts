import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import type { ComponentDescriptor } from '../studio/capabilities/capability-registry.ts';
import { capabilitiesForProject } from '../studio/capabilities/capability-registry.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { componentRuntimeSupport } from '../studio/capabilities/runtime-support.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-audio-authoring-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const paths = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/scene-authoring-service.ts',
  'studio/server/engine-mcp-server.ts',
  'schemas/native-audio-voice-component.json',
  'scripts/check-r10-native-audio-authoring.ts',
  'target/debug/game-runtime.exe',
  'target/debug/kernelctl.exe',
];
const hashes = Object.fromEntries(paths.map((path) => [path, hash(path)]));
writeFileSync(join(out, 'inputs.json'), JSON.stringify(hashes, null, 2));
const cases = [];
const legacyRoot = join(out, 'legacy-selection');
mkdirSync(legacyRoot);
writeFileSync(
  join(legacyRoot, 'project.aigame.json'),
  JSON.stringify({ templates: [] }),
);
const legacySupport = componentRuntimeSupport(legacyRoot)('audio:voice', true);
assert.equal(legacySupport.backend, 'game-runtime');
assert.equal(legacySupport.state, 'invalid-configuration');
assert.equal(legacySupport.scope, 'authoring-only');
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  const root = join(out, preset);
  cpSync(
    resolve('artifacts/r10-native-audio-project-v1/run-BWam5e', preset),
    root,
    { recursive: true },
  );
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const manifestPath = join(root, 'scripts/runtime.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const scene = manifest.scene as string;
  registry.execute('scene.component.remove', {
    scene,
    objectId: 'actor:a',
    componentId: 'instance:audio',
  });
  const client = nativeMcpClient(root),
    transcript: unknown[] = [];
  const call = async <T>(
    name: string,
    input: Record<string, unknown>,
    expectError = false,
  ) => {
    const result = await client.call<T>(name, input, expectError);
    transcript.push({ name, input, result, expectError });
    return result;
  };
  const apply = async (
    operations: Array<{ command: string; input: Record<string, unknown> }>,
  ) => {
    const proposal = await call<{
      id: string;
      status: string;
      proposalHash: string;
    }>('change.propose', { summary: 'Native audio authoring', operations });
    assert.equal(proposal.status, 'awaitingApproval');
    const applyInput = { id: proposal.id, proposalHash: proposal.proposalHash };
    assert.throws(() => changes.apply(proposal.id), /审批|approval/iu);
    await call(
      'change.apply',
      { ...applyInput, proposalHash: '0'.repeat(64) },
      true,
    );
    const applied = await call<{
      status: string;
      approval: { authority: { kind: string; proposalHash: string } };
    }>('change.apply', applyInput);
    assert.equal(applied.status, 'applied');
    assert.equal(applied.approval.authority.kind, 'codex');
    assert.equal(
      applied.approval.authority.proposalHash,
      proposal.proposalHash,
    );
    return proposal.id;
  };
  try {
    const types = await call<ComponentDescriptor[]>('component.types', {});
    const descriptor = types.find((type) => type.type === 'audio:voice')!;
    assert(descriptor);
    assert.equal(descriptor.runtimeSupport?.state, 'available');
    assert.equal(descriptor.runtimeSupport?.qualification, 'NOT_EVALUATED');
    const schema = JSON.parse(
      readFileSync('schemas/native-audio-voice-component.json', 'utf8'),
    );
    assert.deepEqual(descriptor.fields, schema.fields);
    const addId = await apply([
      {
        command: 'scene.component.add',
        input: { scene, objectId: 'actor:a', type: 'audio:voice' },
      },
    ]);
    const authored = (
      registry.execute('scene.inspect', { path: scene }).data as SceneDocument
    ).objects
      .find((object) => object.id === 'actor:a')!
      .components.find((component) => component.type === 'audio:voice')!;
    const key = { object: 'actor:a', component: authored.id };
    const bindings = JSON.parse(
      readFileSync(join(root, 'assets/voices.json'), 'utf8'),
    );
    bindings.voices[0].key = key;
    manifest.systems[0].writable = [key];
    const files = [
      ['assets/voices.json', bindings],
      ['scripts/runtime.json', manifest],
    ] as const;
    await apply(
      files.map(([path, value]) => ({
        command: 'project.file.write',
        input: {
          path,
          content: JSON.stringify(value),
          baseHash: hash(join(root, path)),
        },
      })),
    );
    await apply([
      {
        command: 'scene.component.update',
        input: {
          scene,
          objectId: 'actor:a',
          componentId: authored.id,
          data: { volume: 0.25 },
        },
      },
    ]);
    const before = hash(join(root, scene));
    for (const data of [
      { volume: 2 },
      { anchorTick: 1 },
      { positionUnits: 1 },
      { playSequence: 1 },
      { voiceId: 'not semantic' },
      { schemaVersion: 'wrong' },
    ]) {
      const rejected = await call(
        'change.propose',
        {
          summary: 'Reject invalid voice',
          operations: [
            {
              command: 'scene.component.update',
              input: {
                scene,
                objectId: 'actor:a',
                componentId: authored.id,
                data,
              },
            },
          ],
        },
        true,
      );
      assert(
        JSON.stringify(rejected).includes('NATIVE_AUDIO_AUTHORING_INVALID'),
      );
      assert.equal(hash(join(root, scene)), before);
    }
    const compiled = prepareNativeSessionDefinition(root);
    assert.deepEqual(compiled.command.audio!.voices[0]!.key, key);
    const session = await NativeProjectSession.open(
      root,
      resolve('target/debug/game-runtime.exe'),
      { render: true, componentObservation: 'presentation-components/3' },
    );
    try {
      await session.advance(Array.from({ length: 8 }, () => []));
      const saved = await session.checkpoint();
      await session.advance([[], [], [], []]);
      const payload = session.audioSnapshot()!.payload;
      const state = payload.voices[0]!.state as {
        volume: number;
        playing: boolean;
      };
      assert.equal(state.volume, 0.25);
      assert.equal(state.playing, true);
      await session.restore(saved);
      await session.advance([[], [], [], []]);
      assert.deepEqual(session.audioSnapshot()!.payload, payload);
    } finally {
      await session.close();
    }
    const selected = readFileSync(manifestPath, 'utf8');
    delete manifest.audio;
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(
      componentRuntimeSupport(root)('audio:voice', true).state,
      'not-selected',
    );
    manifest.audio = { version: 'invalid', source: 'assets/voices.json' };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(
      componentRuntimeSupport(root)('audio:voice', true).state,
      'invalid-configuration',
    );
    writeFileSync(manifestPath, selected);
    const invalidBuiltins = JSON.parse(selected);
    invalidBuiltins.builtin_components.push('audio:voice');
    writeFileSync(manifestPath, JSON.stringify(invalidBuiltins));
    assert.equal(
      componentRuntimeSupport(root)('audio:voice', true).state,
      'invalid-configuration',
    );
    assert.throws(() => prepareNativeSessionDefinition(root));
    writeFileSync(manifestPath, selected);
    const descriptorsPath = join(root, 'capabilities/components.json');
    const originalDescriptors = readFileSync(descriptorsPath, 'utf8');
    const descriptors = JSON.parse(originalDescriptors);
    descriptors.components.push({
      type: 'audio:voice',
      label: 'Override',
      fields: [],
    });
    writeFileSync(descriptorsPath, JSON.stringify(descriptors));
    assert.throws(() => capabilitiesForProject(root, ['core']), /audio:voice/u);
    assert.throws(() => prepareNativeSessionDefinition(root));
    writeFileSync(descriptorsPath, originalDescriptors);
    assert.deepEqual(
      prepareNativeSessionDefinition(root).command.audio!.voices[0]!.key,
      key,
    );
    cases.push({
      preset,
      addId,
      componentId: authored.id,
      mcpDiscovery: true,
      proposalHashAndGrantChecked: true,
      rejectedEdits: 6,
      nativeTick: 12,
      restore: true,
      builtinMisuseRejected: true,
      engineSchemaOverrideRejected: true,
    });
  } finally {
    writeFileSync(
      join(out, `${preset}-mcp.json`),
      JSON.stringify(transcript, null, 2),
    );
    await client.close();
    registry.dispose();
  }
}
assert.equal(cases.length, 3);
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(path), expected, path);
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      legacyVoiceUnsupported: true,
      realModelTurn: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, cases }));
