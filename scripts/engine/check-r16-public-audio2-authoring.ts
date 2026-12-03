import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import type { ComponentDescriptor } from '../../studio/capabilities/capability-registry.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-public-audio2-authoring');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  fixture = createAudio2PublicFixture(out, 'audio');
const registry = new StudioCommandRegistry({
  projectRoot: fixture.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const client = nativeMcpClient(fixture.root);
const transcript: unknown[] = [],
  artifacts: string[] = [];
const scenePath = fixture.manifest.scene as string;
const call = async <T>(
  name: string,
  input: Record<string, unknown>,
  error = false,
) => {
  const result = await client.call<T>(name, input, error);
  transcript.push({ name, input, result, error });
  return result;
};
const apply = async (
  operations: Array<{ command: string; input: Record<string, unknown> }>,
) => {
  const p = await call<{ id: string; status: string; proposalHash: string }>(
    'change.propose',
    { summary: 'Neutral audio2 source authoring', operations },
  );
  assert.equal(p.status, 'awaitingApproval');
  await call('change.apply', { id: p.id, proposalHash: '0'.repeat(64) }, true);
  const a = await call<{ status: string }>('change.apply', {
    id: p.id,
    proposalHash: p.proposalHash,
  });
  assert.equal(a.status, 'applied');
};
const inputs = [
  ...new Set([
    process.argv[1]!,
    'scripts/engine/audio2-public-fixture.ts',
    ...nativeRuntimeEvidenceSources(),
    'studio/contracts/component-definitions.ts',
    'studio/workspace/scene-authoring-service.ts',
    'studio/server/engine-mcp-server.ts',
    'schemas/native-audio-bus-component.json',
    'schemas/native-audio-listener-component.json',
    'schemas/native-audio-emitter-component.json',
    'target/debug/game-runtime.exe',
    'target/debug/kernelctl.exe',
  ]),
];
const discovery = {
  id: 'human-and-mcp-audio2-descriptors-and-selected-contract',
  async run() {
    const human = registry.execute('component.types', {})
      .data as ComponentDescriptor[];
    const ai = await call<ComponentDescriptor[]>('component.types', {});
    for (const type of ['audio:bus', 'audio:listener', 'audio:emitter']) {
      const expected = human.find((c) => c.type === type);
      assert(expected, type);
      assert.deepEqual(
        ai.find((c) => c.type === type),
        expected,
      );
      assert.equal(expected.runtimeSupport?.state, 'available');
      assert.equal(expected.runtimeSupport?.qualification, 'NOT_EVALUATED');
    }
    return {
      types: human.filter((c) =>
        ['audio:bus', 'audio:listener', 'audio:emitter'].includes(c.type),
      ),
    };
  },
};
try {
  await runEngineGate(
    'R16',
    'r16-game-ui-audio/1',
    baseline ? 'public-audio2-authoring-baseline' : 'public-audio2-authoring',
    baseline
      ? 'BASELINE'
      : 'ORDINARY_SOURCE_MCP_CHANGESET_SDK_RESTORE_NOT_DEVICE_OR_RENDERER',
    [
      discovery,
      ...(baseline
        ? []
        : [
            {
              id: 'semantic-component-create-bind-update-and-reject-invalid-candidate',
              async run() {
                const selected = (fixture.scene as SceneDocument).objects
                  .flatMap((o) =>
                    o.components.map((c) => ({ object: o.id, component: c })),
                  )
                  .filter(
                    ({ component: c }) =>
                      c.type === 'audio:listener' ||
                      c.type === 'audio:emitter' ||
                      (c.type === 'audio:bus' && c.data.busId === 'bus:master'),
                  );
                assert.equal(selected.length, 3);
                await apply(
                  selected.flatMap(({ object, component }) => [
                    {
                      command: 'scene.component.remove',
                      input: {
                        scene: scenePath,
                        objectId: object,
                        componentId: component.id,
                      },
                    },
                    {
                      command: 'scene.component.add',
                      input: {
                        scene: scenePath,
                        objectId: object,
                        type: component.type,
                        data: component.data,
                      },
                    },
                  ]),
                );
                const scene = JSON.parse(
                  readFileSync(join(fixture.root, scenePath), 'utf8'),
                ) as SceneDocument;
                const sourcePath = fixture.manifest.audio.source as string;
                const source = JSON.parse(
                  readFileSync(join(fixture.root, sourcePath), 'utf8'),
                );
                const manifest = structuredClone(fixture.manifest);
                const ids: Array<{ object: string; id: string; type: string }> =
                  [];
                for (const { object, component } of selected) {
                  const updated = scene.objects
                    .find((o) => o.id === object)!
                    .components.find((c) => c.type === component.type)!;
                  assert.notEqual(updated.id, component.id);
                  ids.push({ object, id: updated.id, type: updated.type });
                  const replace = (
                    key: { object: string; component: string } | null,
                  ) => {
                    if (
                      key &&
                      key.object === object &&
                      key.component === component.id
                    )
                      key.component = updated.id;
                  };
                  source.buses.forEach(
                    (b: { key: { object: string; component: string } }) =>
                      replace(b.key),
                  );
                  replace(source.listener);
                  source.voices.forEach(
                    (v: {
                      emitter: { object: string; component: string } | null;
                    }) => replace(v.emitter),
                  );
                  manifest.systems[0].writable.forEach(replace);
                }
                await apply(
                  [
                    [sourcePath, source],
                    ['scripts/runtime.json', manifest],
                  ].map(([path, value]) => ({
                    command: 'project.file.write',
                    input: {
                      path,
                      content: JSON.stringify(value, null, 2),
                      baseHash: hashFile(join(fixture.root, path as string)),
                    },
                  })),
                );
                const master = ids.find((i) => i.type === 'audio:bus')!;
                await apply([
                  {
                    command: 'scene.component.update',
                    input: {
                      scene: scenePath,
                      objectId: master.object,
                      componentId: master.id,
                      data: { volume: 0.5 },
                    },
                  },
                ]);
                for (const item of ids) {
                  const before = hashFile(join(fixture.root, scenePath));
                  const data =
                    item.type === 'audio:bus'
                      ? { volume: 2 }
                      : item.type === 'audio:listener'
                        ? { schemaVersion: 'wrong' }
                        : { maximumDistance: 0.5 };
                  const result = await call(
                    'change.propose',
                    {
                      summary: 'Invalid audio2 state must reject',
                      operations: [
                        {
                          command: 'scene.component.update',
                          input: {
                            scene: scenePath,
                            objectId: item.object,
                            componentId: item.id,
                            data,
                          },
                        },
                      ],
                    },
                    true,
                  );
                  assert(
                    JSON.stringify(result).includes(
                      'NATIVE_AUDIO2_COMPONENT_INVALID',
                    ),
                  );
                  assert.equal(hashFile(join(fixture.root, scenePath)), before);
                }
                assert.equal(
                  prepareNativeProjectDefinition(fixture.root).command.audio
                    ?.version,
                  'native-audio-controls/2',
                );
                return { ids, invalidCandidates: 3 };
              },
            },
            {
              id: 'authored-source-ordinary-sdk-checkpoint-and-continued-audio-equivalence',
              async run() {
                const session = await NativeProjectSession.open(
                  fixture.root,
                  resolve('target/debug/game-runtime.exe'),
                  {
                    render: true,
                    componentObservation: 'presentation-audio2-components/1',
                  },
                );
                try {
                  await session.advance(Array.from({ length: 8 }, () => []));
                  const saved = await session.checkpoint();
                  await session.advance([[], [], [], []]);
                  const expected = session.audioSnapshot()!.payload;
                  assert.equal(expected.voices.length, 32);
                  await session.restore(saved);
                  await session.advance([[], [], [], []]);
                  assert.deepEqual(session.audioSnapshot()!.payload, expected);
                  return { savedTick: 8, continuedTick: 12, voices: 32 };
                } finally {
                  await session.close();
                }
              },
            },
          ]),
    ],
    inputs,
    () => {
      const path = join(out, 'transcript.json');
      writeFileSync(path, JSON.stringify(transcript, null, 2));
      artifacts.push(path);
      return [
        ...artifacts,
        ...readdirSync(fixture.root, { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(f.parentPath, f.name)),
      ];
    },
  );
} finally {
  registry.dispose();
  await client.close();
}
