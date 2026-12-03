import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationMachineState } from './animation-machine-state-parser.ts';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { rebuildAnimationImport } from './animation-import-query.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationProjectDependencies } from './animation-project-dependencies.ts';
import { AnimationRuntime } from './animation-runtime.ts';
import { readModelMaterialInputs } from '../model/model-material-inputs.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationRetargetBinding } from './animation-retarget-binding.ts';
import { animationRetargetResources } from './animation-retarget-resources.ts';

/** Resolve a scene binding to the current project revision and its selected skin. */
export function loadProjectAnimationBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  inspectorExecutable?: string,
) {
  if ((value as { schemaVersion?: string } | null)?.schemaVersion === '1.4.0')
    return loadProjectRetargetBinding(
      root,
      value,
      meshResourceId,
      inspectorExecutable,
    );
  const binding = parseAnimationSceneBinding(value);
  if (!binding) throw new Error('Missing scene animation binding.');
  const readBounded = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > animationTextResourceBudget(path))
      throw new Error('Invalid animation binding resource.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw new Error('Animation binding resource changed.');
    return bytes;
  };
  const sourceBytes = readBounded(binding.sourcePath);
  if (
    (binding.schemaVersion === '1.8.0' || binding.schemaVersion === '1.9.0') &&
    createHash('sha256').update(sourceBytes).digest('hex') !==
      binding.sourceHash
  )
    throw new Error('ANIMATION_SOURCE_REVISION_CONFLICT');
  const source = parseAnimationSource(sourceBytes.toString('utf8'));
  const skin = source.skins.find((entry) => entry.id === binding.skinId);
  if (!skin || skin.meshResourceId !== meshResourceId)
    throw new Error(
      'Animation binding skin does not target this mesh resource.',
    );
  const loaded = loadProjectAnimationRuntime(
    root,
    {
      ...(binding.descriptorPath === null
        ? {}
        : {
            descriptorPath: binding.descriptorPath,
            expectedDescriptorHash: createHash('sha256')
              .update(readBounded(binding.descriptorPath))
              .digest('hex'),
          }),
      sourcePath: binding.sourcePath,
      expectedSourceHash: createHash('sha256')
        .update(sourceBytes)
        .digest('hex'),
    },
    inspectorExecutable,
  );
  const machine = binding.machine
    ? (() => {
        const bytes = readBounded(binding.machine.path),
          hash = createHash('sha256').update(bytes).digest('hex');
        const checkpoint = binding.machine.checkpoint;
        if (
          hash !== checkpoint.machineHash ||
          createHash('sha256').update(sourceBytes).digest('hex') !==
            checkpoint.sourceHash
        )
          throw new Error('Animation machine resource changed.');
        const definition = parseAnimationMachine(
          bytes.toString('utf8'),
          source,
        );
        const state = parseAnimationMachineState(
          JSON.stringify(checkpoint.state),
          definition,
          source,
        );
        return { definition, state, path: binding.machine.path, hash };
      })()
    : undefined;
  loaded.runtime.add(binding.state);
  return {
    ...loaded,
    machine,
    guards: [
      ...loaded.guards,
      ...(machine ? [{ path: machine.path, sha256: machine.hash }] : []),
    ],
    assertCurrent() {
      loaded.assertCurrent();
      if (
        machine &&
        createHash('sha256').update(readBounded(machine.path)).digest('hex') !==
          machine.hash
      )
        throw new Error('Animation machine definition changed.');
    },
    skinId: binding.skinId,
    sample(tick: number) {
      if (machine && tick !== machine.state.tick)
        throw new Error(
          'Machine sampling requires a checkpoint at the requested tick.',
        );
      const sample = machine
        ? loaded.runtime.sampleMachine(machine.state)
        : loaded.runtime.sample(binding.state.instanceId, tick);
      const skin = sample.skins.find(
        (entry) => entry.skinId === binding.skinId,
      );
      if (!skin) throw new Error('Animation runtime lost bound skin.');
      return {
        instanceId: sample.instanceId,
        sourceTick: sample.sourceTick,
        skin,
      };
    },
  };
}

/** Resolve donor revisions together with the existing target model/material loader. */
export function loadProjectRetargetBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  inspectorExecutable?: string,
) {
  const binding = parseAnimationRetargetBinding(value);
  const captured = animationRetargetResources(root, [
    {
      objects: [
        {
          components: [
            {
              type: 'render:mesh3d',
              data: { mesh: meshResourceId, animation: binding },
            },
          ],
        },
      ],
    },
  ]);
  const resource = captured.resources[binding.retarget.profilePath];
  const loaded = loadProjectAnimationRuntime(
    root,
    {
      sourcePath: binding.sourcePath,
      expectedSourceHash: binding.retarget.targetHash,
    },
    inspectorExecutable,
  );
  const revisions = new Map(loaded.guards.map((g) => [g.path, g.sha256]));
  for (const [path, hash] of Object.entries(captured.revisions)) {
    if (revisions.has(path) && revisions.get(path) !== hash)
      throw Error('ANIMATION_RETARGET_STALE');
    revisions.set(path, hash);
  }
  const guards = [...revisions]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, sha256]) => ({ path, sha256 }));
  const assertCurrent = () => {
    loaded.assertCurrent();
    for (const [path, expected] of Object.entries(captured.revisions)) {
      assertModelTransactionPaths(root, [path]);
      const stat = lstatSync(join(root, path));
      if (
        !stat.isFile() ||
        stat.size >
          (path.endsWith('.retarget.json') ? 256 * 1024 : animationTextResourceBudget(path))
      )
        throw Error('ANIMATION_RETARGET_BUDGET');
      if (
        createHash('sha256')
          .update(readFileSync(join(root, path)))
          .digest('hex') !== expected
      )
        throw Error('ANIMATION_RETARGET_STALE');
    }
  };
  assertCurrent();
  return {
    ...loaded,
    machine: undefined,
    retarget: resource,
    guards,
    assertCurrent,
    revision: createHash('sha256').update(JSON.stringify(guards)).digest('hex'),
    skinId: binding.skinId,
    sample(tick: number) {
      const sample = loaded.runtime.sampleRetarget(
        resource.source,
        resource.profile,
        binding.state,
        tick,
      );
      const skin = sample.skins.find((s) => s.skinId === binding.skinId);
      if (!skin) throw Error('ANIMATION_RETARGET_SKIN');
      return {
        instanceId: sample.instanceId,
        sourceTick: sample.sourceTick,
        skin,
      };
    },
  };
}

/** Load a revision-bound current project resource. Call assertCurrent before reusing a cached runtime. */
export function loadProjectAnimationRuntime(
  root: string,
  args: {
    descriptorPath?: string;
    expectedDescriptorHash?: string;
    sourcePath: string;
    expectedSourceHash: string;
  },
  inspectorExecutable?: string,
) {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_RUNTIME_RESOURCE', path, message },
    ]);
  };
  if (
    Object.keys(args).some(
      (key) =>
        ![
          'descriptorPath',
          'expectedDescriptorHash',
          'sourcePath',
          'expectedSourceHash',
        ].includes(key),
    ) ||
    !/^animations\/.+\.animation\.json$/u.test(args.sourcePath) ||
    !/^[a-f0-9]{64}$/u.test(args.expectedSourceHash)
  )
    return fail('/arguments', 'Invalid source path/hash.');
  const hash = (bytes: Uint8Array | string) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string, limit: number) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > limit)
      return fail(path, 'Invalid bounded resource file.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      return fail(path, 'Resource changed while reading.');
    return bytes;
  };
  const cache = new Map<
    string,
    { path: string; source: string; hash: string }
  >();
  let bytesRead = 0;
  const readText = (path: string) => {
    const cached = cache.get(path);
    if (cached) return cached;
    const bytes = read(path, animationTextResourceBudget(path));
    bytesRead += bytes.length;
    if (bytesRead > 64 * 1024 * 1024)
      return fail(path, 'Runtime source byte budget exceeded.');
    const value = { path, source: bytes.toString('utf8'), hash: hash(bytes) };
    cache.set(path, value);
    return value;
  };
  if (
    (args.descriptorPath === undefined) !==
    (args.expectedDescriptorHash === undefined)
  )
    return fail(
      '/arguments',
      'Import descriptor path and hash must be supplied together.',
    );
  // Absence means an authored source, never recovery from corrupt provenance.
  const rebuilt =
    args.descriptorPath !== undefined &&
    args.expectedDescriptorHash !== undefined
      ? rebuildAnimationImport(
          root,
          {
            descriptorPath: args.descriptorPath,
            expectedDescriptorHash: args.expectedDescriptorHash,
          },
          inspectorExecutable,
        )
      : null;
  const sourceFile = readText(args.sourcePath);
  if (sourceFile.hash !== args.expectedSourceHash)
    return fail(args.sourcePath, 'Current animation source changed.');
  const source = parseAnimationSource(sourceFile.source);
  if (rebuilt && source.animationId !== rebuilt.report.source.animationId)
    return fail(args.sourcePath, 'Animation identity differs from import.');
  const dependencies = animationProjectDependencies(source, readText);
  const assets = JSON.parse(readText('assets/asset-manifest.json').source)
    .assets as Record<string, unknown>[];
  const models = new Map<string, string>(),
    materials = new Map<string, string>();
  const guards = new Map<string, string>();
  for (const dependency of [
    ...dependencies.meshes,
    ...(dependencies.nodeMeshes ?? []),
  ]) {
    const model = readText(dependency.sourcePath);
    models.set(dependency.resourceId, model.source);
    const resolved = readModelMaterialInputs(
      root,
      parseModelRecipe(model.source),
      assets,
    );
    for (const [id, text] of resolved.sources) materials.set(id, text);
    for (const material of resolved.dependencies)
      guards.set(material.path, material.sha256);
  }
  if (rebuilt && args.descriptorPath && args.expectedDescriptorHash) {
    const descriptor = rebuilt.report.descriptor;
    guards.set(args.descriptorPath, args.expectedDescriptorHash);
    for (const record of [
      descriptor.source,
      descriptor.mapping,
      descriptor.animation,
      ...descriptor.dependencies,
    ])
      guards.set(record.path, record.sha256);
  }
  for (const file of cache.values()) guards.set(file.path, file.hash);
  const revisions = [...guards]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, sha256]) => ({ path, sha256 }));
  const assertCurrent = () => {
    for (const file of revisions)
      if (hash(read(file.path, 128 * 1024 * 1024)) !== file.sha256)
        fail(
          file.path,
          'Animation runtime dependencies changed; reload before continuing.',
        );
  };
  const runtime = new AnimationRuntime(rebuilt?.imported ?? null, {
    source,
    models,
    materials,
  });
  assertCurrent();
  return {
    runtime,
    source,
    modelDependencies: dependencies.meshes,
    nodeModelDependencies: dependencies.nodeMeshes ?? [],
    revision: hash(JSON.stringify(revisions)),
    guards: revisions,
    assertCurrent,
    scope: rebuilt
      ? 'Current animation/model/material sources and immutable import snapshot. Published GLB and texture-render closure are separate.'
      : 'Authored animation/model/material sources with revision guards. Published GLB and texture-render closure are separate.',
  };
}
