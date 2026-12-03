import { readSceneAnimationBoneLodResource } from './animation-bone-lod-resource.ts';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { readSceneAnimationLodResource } from './animation-lod-resource.ts';
import { loadProjectNodeMachineBinding } from './animation-node-machine-project-runtime.ts';
import { createHash } from 'node:crypto';
import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { readAnimationMorphRetargetResource } from './animation-morph-retarget-resource.ts';
import { parseAnimationRetargetBinding } from './animation-retarget-binding.ts';
import { animationConstraintResources } from './animation-constraint-resources.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import { lstatSync, openSync, closeSync, fstatSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { loadProjectAnimationBinding, loadProjectRetargetBinding } from './animation-project-runtime.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { loadProjectAnimationLayerBinding } from './animation-layer-project-runtime.ts';
import { animationPreviewGpu, animationNodePreviewGpu } from './animation-preview-gpu.ts';
import { loadProjectAnimationRuntime } from './animation-project-runtime.ts';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { loadProjectNodeLayerBinding } from './animation-node-layer-project-runtime.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { buildModelResourcePreview } from '../model/model-resource-preview.ts';
import { readGlbContainer } from '../model/model-glb-container.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { loadNativeAnimationPreviewSource } from './native-animation-preview-source.ts';
import {prepareNativeControllerPreviewResources} from '../compiler/native-controller-preview-resources.ts';
import type {NativeControllerResourceCatalog} from '../contracts/native-controller-resources.ts';

export type AnimationResourcePreviewInput = {
  controller?: NativeControllerResourceCatalog;
  kind: 'animation-resource-preview';
  requestId: string;
  projectRoot: string;
  inspectorExecutable: string;
  /** Installed host path; never accepted from a renderer or project request. */
  uiFontPath?: string;
  resourceId: string;
  expectedArtifactHash: string;
  expectedSourceHash: string;
  binding: unknown;
  constraints?: unknown;
  morph?: unknown;
  animationLod?: unknown;
  boneLod?: unknown;
};
/** Worker-only derived preparation. No writes or GPU handles; parent verifies the receipt before delivery. */
export function buildAnimationResourcePreview(
  input: AnimationResourcePreviewInput,
) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_RESOURCE_PREVIEW_INVALID',
      '/animation',
      message,
    );
  };
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) ||
    !/^[a-f0-9]{64}$/.test(input.expectedSourceHash) ||
    !/^[a-f0-9]{64}$/.test(input.expectedArtifactHash)
  )
    return fail('Invalid request or expected hashes.');
  const isLayer =
    (input.binding as { schemaVersion?: unknown } | null)?.schemaVersion ===
    '1.2.0';
  const isRetarget =
    (input.binding as { schemaVersion?: string } | null)?.schemaVersion ===
    '1.4.0';
  const isNodeLayer =
    (input.binding as { schemaVersion?: string })?.schemaVersion === '1.6.0';
  const isNodeMachine =
    (input.binding as { schemaVersion?: string })?.schemaVersion === '1.7.0';
  const binding = isNodeMachine
    ? parseAnimationNodeMachineBinding(input.binding)
    : isNodeLayer
      ? parseAnimationNodeLayerBinding(input.binding)
      : isRetarget
        ? parseAnimationRetargetBinding(input.binding)
        : isLayer
          ? parseAnimationLayerBinding(input.binding)
          : (input.binding as { schemaVersion?: string })?.schemaVersion ===
              '1.5.0'
            ? parseAnimationNodeBinding(input.binding)
            : parseAnimationSceneBinding(input.binding);
  if (!binding) return fail('Missing animation binding.');
  const controller = input.controller === undefined ? undefined
    : prepareNativeControllerPreviewResources(input.projectRoot,input.controller,input.inspectorExecutable,input.uiFontPath);
  if (controller && (binding.schemaVersion !== '1.9.0'
    || !controller.catalog.parts.some(p=>p.resource===input.resourceId && p.sourceHash===input.expectedArtifactHash
      && p.skinId===binding.skinId && p.animationPath===binding.sourcePath && p.animationHash===input.expectedSourceHash)))
    return fail('Controller resource preview requires its exact selected geometry carrier.');
  const nativeBinding = binding.schemaVersion === '1.8.0' || binding.schemaVersion === '1.9.0';
  if (
    nativeBinding &&
    [input.constraints, input.morph, input.animationLod, input.boneLod].some(
      (v) => v !== undefined,
    )
  )
    return fail(
      'Native binding advanced animation resources require an admitted contract.',
    );
  if (
    (binding.schemaVersion === '1.8.0' || binding.schemaVersion === '1.9.0') &&
    binding.sourceHash !== input.expectedSourceHash
  )
    return fail('Animation binding source revision mismatch.');
  const lod =
    input.animationLod === undefined
      ? undefined
      : readSceneAnimationLodResource(
          input.projectRoot,
          binding,
          input.resourceId,
          input.animationLod,
        );
  if (lod && lod.binding.sourceHash !== input.expectedSourceHash)
    return fail('LOD source revision mismatch.');
  if (input.boneLod !== undefined && (input.constraints || input.morph))
    return fail('Bone LOD constraint/morph combinations are pending.');
  const boneLod =
    input.boneLod === undefined
      ? undefined
      : readSceneAnimationBoneLodResource(
          input.projectRoot,
          binding,
          input.resourceId,
          input.boneLod,
        );
  if (boneLod && boneLod.sourceHash !== input.expectedSourceHash)
    return fail('Bone LOD source revision mismatch.');
  const constraintBinding =
    input.constraints === undefined
      ? undefined
      : parseAnimationConstraintBinding(input.constraints);
  const constraints = constraintBinding
    ? animationConstraintResources(input.projectRoot, [
        {
          objects: [
            {
              components: [
                {
                  type: 'render:mesh3d',
                  data: {
                    mesh: input.resourceId,
                    animation: binding,
                    constraints: constraintBinding,
                  },
                },
              ],
            },
          ],
        },
      ]).resources[constraintBinding.constraintPath]
    : undefined;
  if (constraints && constraints.sourceHash !== input.expectedSourceHash)
    return fail('Constraint animation source revision mismatch.');
  process.send?.({ type: 'progress', phase: 'reading' });
  const loaded =
    binding.schemaVersion === '1.8.0' || binding.schemaVersion === '1.9.0'
      ? loadNativeAnimationPreviewSource(
          input.projectRoot,
          binding,
          input.resourceId,
          input.expectedArtifactHash,
        )
      : binding.schemaVersion === '1.5.0' ||
          binding.schemaVersion === '1.6.0' ||
          binding.schemaVersion === '1.7.0'
        ? loadProjectAnimationRuntime(
            input.projectRoot,
            {
              sourcePath: binding.sourcePath,
              expectedSourceHash: input.expectedSourceHash,
            },
            input.inspectorExecutable,
          )
        : (isLayer
            ? loadProjectAnimationLayerBinding
            : loadProjectAnimationBinding)(
            input.projectRoot,
            binding,
            input.resourceId,
            input.inspectorExecutable,
          );
  if (binding.schemaVersion === '1.5.0')
    parseAnimationInstance(JSON.stringify(binding.state), loaded.source);
  const nodeMachine = isNodeMachine
    ? loadProjectNodeMachineBinding(
        input.projectRoot,
        binding,
        input.resourceId,
        input.morph,
      )
    : undefined;
  const nodeLayer = isNodeLayer
    ? loadProjectNodeLayerBinding(
        input.projectRoot,
        binding,
        input.resourceId,
        input.morph,
      )
    : undefined;
  if (
    loaded.guards.find((file) => file.path === binding.sourcePath)?.sha256 !==
    input.expectedSourceHash
  )
    return fail('Animation source changed; refresh before loading.');
  const preview = buildModelResourcePreview({
    ...input,
    kind: 'resource-preview',
  });
  // Verify publication provenance as well as bytes; a valid old GLB must not mask a new model source.
  assertModelTransactionPaths(input.projectRoot, [preview.path]);
  const artifactPath = join(input.projectRoot, preview.path);
  const fd = openSync(artifactPath, 'r');
  let bytes: Buffer;
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 128 * 1024 * 1024)
      return fail('Invalid published artifact budget.');
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (!count) break;
      offset += count;
    }
    bytes = buffer.subarray(0, offset);
    if (
      offset !== info.size ||
      fstatSync(fd).size !== info.size ||
      createHash('sha256').update(bytes).digest('hex') !==
        input.expectedArtifactHash
    )
      return fail('Published artifact changed during preparation.');
  } finally {
    closeSync(fd);
  }

  const extras = readGlbContainer(bytes).document.extras as
    { sourceHash?: unknown; transformsBaked?: unknown } | undefined;
  const dependency =
    binding.schemaVersion === '1.5.0' ||
    binding.schemaVersion === '1.6.0' ||
    binding.schemaVersion === '1.7.0'
      ? loaded.nodeModelDependencies.find(
          (m) => m.meshBindingId === binding.meshBindingId,
        )
      : loaded.modelDependencies.find((item) => item.skinId === binding.skinId);
  if (
    !dependency ||
    dependency.resourceId !== input.resourceId ||
    (!nativeBinding && extras?.sourceHash !== dependency.sourceHash) ||
    extras?.transformsBaked !== true
  )
    return fail(
      'Published GLB does not match the registered editable model revision.',
    );
  const meshes = preview.preview.draw.geometry.meshes.filter(
    (mesh) => mesh.sourcePartId === dependency.partId,
  );
  if (
    !meshes.length ||
    meshes.reduce((total, mesh) => total + mesh.indices.length * 128, 0) >
      128 * 1024 * 1024
  )
    return fail('Missing skin mesh or animated vertex budget exceeded.');
  if (
    input.morph !== undefined &&
    binding.schemaVersion !== '1.0.0' &&
    binding.schemaVersion !== '1.1.0' &&
    binding.schemaVersion !== '1.2.0' &&
    binding.schemaVersion !== '1.3.0' &&
    binding.schemaVersion !== '1.4.0' &&
    binding.schemaVersion !== '1.5.0' &&
    binding.schemaVersion !== '1.6.0' &&
    binding.schemaVersion !== '1.7.0'
  )
    return fail('Morph playback requires a clip, machine or layer binding.');
  const morphRetarget =
    input.morph !== undefined && binding.schemaVersion === '1.4.0'
      ? readAnimationMorphRetargetResource(
          input.projectRoot,
          binding,
          input.resourceId,
          input.morph,
        )
      : undefined;
  const morph =
    input.morph === undefined
      ? undefined
      : (morphRetarget?.target ??
        readAnimationMorphResource(
          input.projectRoot,
          input.morph,
          loaded.source,
          input.expectedSourceHash,
          binding.schemaVersion === '1.5.0' ||
            binding.schemaVersion === '1.6.0' ||
            binding.schemaVersion === '1.7.0'
            ? binding.meshBindingId
            : binding.skinId,
          dependency.sourcePath,
          dependency.sourceHash,
        ));
  const parts = meshes.map((mesh) => {
    const morphPartTransform = morph?.partTransforms.get(
      mesh.sourceInstancePartId ?? '',
    );
    if (morph && !morphPartTransform)
      return fail('Missing morph authoring part-instance transform.');
    const { packet, renderVertexIds } = (
      binding.schemaVersion === '1.5.0' ||
        binding.schemaVersion === '1.6.0' ||
        binding.schemaVersion === '1.7.0'
        ? animationNodePreviewGpu
        : animationPreviewGpu
    )(
      loaded.source,
      binding.schemaVersion === '1.5.0' ||
        binding.schemaVersion === '1.6.0' ||
        binding.schemaVersion === '1.7.0'
        ? binding.meshBindingId
        : binding.skinId,
      input.resourceId,
      mesh,
    );
    return {
      partId: mesh.partId,
      sourcePartId: mesh.sourcePartId,
      boneIds: packet.boneIds,
      vertexBytes: packet.vertexBytes,
      vertexCount: mesh.indices.length,
      renderVertexIds,
      ...(morphPartTransform ? { morphPartTransform } : {}),
    };
  });
  const boneLodParts = boneLod
    ? meshes.map((mesh) => {
        const { packet, renderVertexIds } = animationPreviewGpu(
          boneLod.source,
          binding.skinId!,
          input.resourceId,
          mesh,
        );
        return {
          partId: mesh.partId,
          sourcePartId: mesh.sourcePartId,
          boneIds: packet.boneIds,
          vertexBytes: packet.vertexBytes,
          vertexCount: mesh.indices.length,
          renderVertexIds,
        };
      })
    : undefined;
  loaded.assertCurrent();
  const guards = loaded.guards.map((file) => ({
    ...file,
    bytes: lstatSync(join(input.projectRoot, file.path)).size,
  }));
  guards.push({
    path: preview.path,
    sha256: input.expectedArtifactHash,
    bytes: bytes.length,
  });
  if (constraints)
    guards.push({
      path: constraints.constraintPath,
      sha256: constraints.constraintHash,
      bytes: lstatSync(join(input.projectRoot, constraints.constraintPath))
        .size,
    });
  if (morph) guards.push(morph.guard);
  if (lod) {
    const file = lod.guards.find((g) => g.path === lod.binding.lodPath)!;
    guards.push({
      path: file.path,
      sha256: file.hash,
      bytes: Buffer.byteLength(file.source),
    });
  }
  if (boneLod)
    for (const guard of boneLod.guards) {
      const existing = guards.find((g) => g.path === guard.path);
      if (existing && existing.sha256 !== guard.sha256)
        return fail('Bone LOD dependency revision mismatch.');
      if (!existing) guards.push(guard);
    }
  if (nodeMachine) {
    nodeMachine.assertCurrent();
    const machine = nodeMachine.binding.machine;
    guards.push({
      path: machine.path,
      sha256: machine.machineHash,
      bytes: lstatSync(join(input.projectRoot, machine.path)).size,
    });
  }
  if (nodeLayer) {
    nodeLayer.assertCurrent();
    const layer = nodeLayer.binding.layerStack;
    guards.push({
      path: layer.path,
      sha256: layer.stackHash,
      bytes: lstatSync(join(input.projectRoot, layer.path)).size,
    });
  }
  if (morphRetarget) guards.push(...morphRetarget.guards);
  if (controller) for (const guard of controller.guards) {
    const previous=guards.find(g=>g.path===guard.path);
    if(previous && (previous.sha256!==guard.sha256 || previous.bytes!==guard.bytes))
      return fail('Controller preview dependency revision mismatch.');
    if(!previous) guards.push(guard);
  }
  if (
    guards.length > 264 ||
    guards.reduce((total, file) => total + file.bytes, 0) > 264 * 1024 * 1024
  )
    return fail('Animation dependency receipt exceeds resource budget.');
  return {
    kind: 'animation-resource-preview' as const,
    controller,
    requestId: input.requestId,
    resourceId: input.resourceId,
    artifactHash: input.expectedArtifactHash,
    sourceHash: input.expectedSourceHash,
    source: loaded.source,
    ...(boneLod
      ? {
          boneLod: {
            binding: boneLod.binding,
            source: boneLod.source,
            derivedHash: boneLod.derivedHash,
            parts: boneLodParts!,
          },
        }
      : {}),
    ...(lod
      ? { animationLod: { binding: lod.binding, policy: lod.policy } }
      : {}),
    ...(morph
      ? {
          morph: {
            binding: morph.binding,
            definition: morph.definition,
            ...(morphRetarget
              ? {
                  retarget: {
                    driver: morphRetarget.binding.retarget,
                    source: morphRetarget.skeletal.source,
                    definition: morphRetarget.donor.definition,
                    profile: morphRetarget.profile,
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(isRetarget
      ? {
          retarget: (loaded as ReturnType<typeof loadProjectRetargetBinding>)
            .retarget,
        }
      : {}),
    ...(constraints
      ? {
          constraints: {
            path: constraints.constraintPath,
            hash: constraints.constraintHash,
            definition: constraints.definition,
          },
        }
      : {}),
    machine: nodeMachine
      ? {
          definition: nodeMachine.definition,
          path: nodeMachine.binding.machine.path,
          hash: nodeMachine.binding.machine.machineHash,
        }
      : binding.schemaVersion === '1.1.0'
        ? (() => {
            const machine = (
              loaded as ReturnType<typeof loadProjectAnimationBinding>
            ).machine!;
            return {
              definition: machine.definition,
              path: machine.path,
              hash: machine.hash,
            };
          })()
        : undefined,
    layerStack: nodeLayer
      ? {
          definition: nodeLayer.definition,
          path: nodeLayer.binding.layerStack.path,
          hash: nodeLayer.binding.layerStack.stackHash,
        }
      : isLayer
        ? (() => {
            const layer = loaded as ReturnType<
              typeof loadProjectAnimationLayerBinding
            >;
            return {
              definition: layer.definition,
              path: layer.binding.layerStack.path,
              hash: layer.binding.layerStack.stackHash,
            };
          })()
        : undefined,
    skinId: binding.skinId,
    ...(binding.schemaVersion === '1.5.0' ||
    binding.schemaVersion === '1.6.0' ||
    binding.schemaVersion === '1.7.0'
      ? { meshBindingId: binding.meshBindingId }
      : {}),
    parts,
    guards,
    revision: createHash('sha256').update(JSON.stringify(guards)).digest('hex'),
  };
}
