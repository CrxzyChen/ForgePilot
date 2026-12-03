import { createHash } from 'node:crypto';
import { readGlbContainer } from '../model/model-glb-container.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { provisionalAnimationGlbParts } from './animation-glb-parts.ts';
import {
  importAnimationGlb,
  animationGlbBindingId,
  type AnimationGlbPartMapping,
} from './animation-glb-import.ts';
import {
  animationIdentityCandidate,
  reconcileAnimationIdentities,
  type AnimationIdentityMapping,
} from './animation-import-identity.ts';

/** Prepare stable animation identities from decoded content, then run the real importer. */
export function planAnimationGlb(input: {
  bytes: Uint8Array;
  importId: string;
  animationId: string;
  ticksPerSecond: number;
  parts?: readonly AnimationGlbPartMapping[];
  meshResourceId?: string;
  missingNormals?: 'reject' | 'generate-flat';
  materialMode?: 'standard-pbr';
  imageDependencies?: ReadonlyMap<string, Uint8Array>;
  inspectorExecutable?: string;
  inspectImage?: Parameters<typeof importAnimationGlb>[0]['inspectImage'];
  previous?: AnimationIdentityMapping;
  resolutions?: { previousId: string; sourceKey: string }[];
}) {
  const { document } = readGlbContainer(input.bytes);
  const table = (value: unknown, max: number): Record<string, unknown>[] => {
    if (
      !Array.isArray(value) ||
      value.length > max ||
      value.some(
        (entry) => !entry || typeof entry !== 'object' || Array.isArray(entry),
      )
    )
      throw new ModelDocumentError(
        'ANIMATION_GLB_PLAN_INVALID',
        '/source',
        'Invalid bounded identity source table.',
      );
    return value;
  };
  const nodes = table(document.nodes, 4096);
  const skins = table(document.skins === undefined ? [] : document.skins, 128);
  const clips = table(
    document.animations === undefined ? [] : document.animations,
    1024,
  );
  if (input.parts !== undefined && input.meshResourceId !== undefined)
    throw new ModelDocumentError(
      'ANIMATION_GLB_PLAN_INVALID',
      '/partMapping',
      'Use explicit part mapping or automatic mesh resource mapping, not both.',
    );
  const parts =
    input.parts ??
    provisionalAnimationGlbParts(document, input.meshResourceId ?? '');
  const nodeIds = new Map(
    nodes.map((_, index) => [index, `node:import-temporary-${index}`]),
  );
  const skeletonIds = new Map(
    skins.map((_, index) => [index, `skeleton:import-temporary-${index}`]),
  );
  const clipIds = new Map(
    clips.map((_, index) => [index, `clip:import-temporary-${index}`]),
  );
  // Validation and decoding precede identity reconciliation. Temporary IDs never persist.
  const decoded = importAnimationGlb({
    ...input,
    parts,
    nodeIds,
    skeletonIds,
    clipIds,
  });
  const digest = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const nodeContents = decoded.source.nodes.map((node, index) => ({
    name: nodes[index].name ?? '',
    pose: node.pose,
  }));
  const nodeFingerprints = nodeContents.map((content) => digest(content));
  const nodeById = new Map(
    decoded.source.nodes.map((node, index) => [node.id, index]),
  );
  const nodeCandidates = nodes.map((node, index) =>
    animationIdentityCandidate('node', ['node', index], {
      ...nodeContents[index],
      children: ((node.children ?? []) as number[])
        .map((child) => nodeFingerprints[child])
        .sort(),
    }),
  );
  const skeletonCandidates = skins.map((skin, index) =>
    animationIdentityCandidate('skeleton', ['skin-skeleton', index], {
      name: skin.name ?? '',
      joints: (skin.joints as number[])
        .map((joint) => nodeFingerprints[joint])
        .sort(),
    }),
  );
  const clipCandidates = clips.map((clip, index) =>
    animationIdentityCandidate('clip', ['animation', index], {
      name: clip.name ?? '',
      ...(decoded.morphs.size
        ? {
            morphTracks: parts
              .flatMap((part) => {
                const morph = decoded.morphs.get(animationGlbBindingId(part));
                if (!morph) return [];
                const positions = decoded.positions.get(
                  animationGlbBindingId(part),
                )!;
                return morph.tracks
                  .filter((t) => t.clipId === decoded.source.clips[index].id)
                  .map((track) => {
                    const target = morph.targets.find(
                      (t) => t.id === track.targetId,
                    )!;
                    return {
                      node: nodeFingerprints[part.nodeIndex],
                      target: {
                        name: target.name,
                        deltas: target.deltas
                          .map((d) => ({
                            position: positions.get(d.vertexId),
                            delta: d.position,
                            normal: d.normal,
                            tangent: d.tangent,
                          }))
                          .sort((a, b) => digest(a).localeCompare(digest(b))),
                      },
                      interpolation: track.interpolation,
                      keys: track.keys.map(({ id: _id, ...key }) => key),
                    };
                  });
              })
              .sort((a, b) => digest(a).localeCompare(digest(b))),
          }
        : {}),
      tracks: decoded.source.clips[index].tracks
        .filter((track) => track.target.kind === 'node')
        .map((track) => ({
          target: nodeFingerprints[nodeById.get(track.target.id)!],
          path: track.path,
          interpolation: track.interpolation,
          keys: track.keys.map((key) => ({
            tick: key.tick,
            value: key.value,
            ...(key.inTangent
              ? { inTangent: key.inTangent, outTangent: key.outTangent }
              : {}),
          })),
        }))
        .sort((a, b) =>
          digest(a) < digest(b) ? -1 : digest(a) > digest(b) ? 1 : 0,
        ),
    }),
  );
  const boneFingerprints = new Map<string, string>();
  for (const [skeletonIndex, skeletonId] of skeletonIds) {
    for (const [nodeIndex, nodeId] of nodeIds) {
      boneFingerprints.set(
        `bone:${digest([skeletonId, nodeId])}`,
        digest([
          skeletonCandidates[skeletonIndex].fingerprint,
          nodeFingerprints[nodeIndex],
        ]),
      );
    }
  }
  const partCandidates = input.parts
    ? []
    : parts.map((part) => {
        const positions = decoded.positions.get(animationGlbBindingId(part))!;
        const skin = decoded.source.skins.find(
          (skin) => skin.id === part.skinId,
        )!;
        const weighted = new Map(
          (skin?.vertices ?? []).map((vertex) => [
            vertex.vertexId,
            vertex.influences
              .map((influence) => ({
                bone: boneFingerprints.get(influence.boneId)!,
                weight: influence.weight,
              }))
              .sort((a, b) => (a.bone < b.bone ? -1 : a.bone > b.bone ? 1 : 0)),
          ]),
        );
        const vertexContent = (id: string) => ({
          position: positions.get(id)!,
          influences: weighted.get(id) ?? [],
        });
        const content = {
          node: nodeFingerprints[part.nodeIndex],
          triangles: decoded.triangles
            .get(animationGlbBindingId(part))!
            .map((triangle) => triangle.map(vertexContent))
            .map((triangle) => digest(triangle))
            .sort(),
        };
        const location = ['primitive', part.nodeIndex, part.primitiveIndex];
        // Every vertex belongs to the same primitive. Hash its triangle inventory
        // once; reserializing the whole mesh per vertex makes real assets quadratic.
        const partFingerprint = digest(content);
        return {
          part: animationIdentityCandidate('part', location, content),
          skin: animationIdentityCandidate(
            part.meshBindingId ? 'mesh-binding' : 'skin',
            location,
            content,
          ),
          vertices: part.vertexIds.map((id, index) =>
            animationIdentityCandidate('vertex', [...location, index], {
              part: partFingerprint,
              ...vertexContent(id),
            }),
          ),
          morphTargets: (
            decoded.morphs.get(animationGlbBindingId(part))?.targets ?? []
          ).map((target, index) =>
            animationIdentityCandidate(
              'morph-target',
              [...location, 'morph', index],
              {
                part: partFingerprint,
                name: target.name,
                defaultWeight: target.defaultWeight,
                deltas: target.deltas
                  .map(({ vertexId, ...delta }) => ({
                    vertex: vertexContent(vertexId),
                    ...delta,
                  }))
                  .sort((a, b) => digest(a).localeCompare(digest(b))),
              },
            ),
          ),
        };
      });
  const identity = reconcileAnimationIdentities({
    importId: input.importId,
    sourceHash: decoded.sourceHash,
    candidates: [
      ...nodeCandidates,
      ...skeletonCandidates,
      ...clipCandidates,
      ...partCandidates.flatMap((entry) => [
        entry.part,
        entry.skin,
        ...entry.vertices,
        ...entry.morphTargets,
      ]),
    ],
    previous: input.previous,
    resolutions: input.resolutions,
  });
  if (!identity.mapping) return { identity, result: null };
  const assigned = new Map(
    identity.mapping.entries.map((entry) => [entry.sourceKey, entry.id]),
  );
  const result = importAnimationGlb({
    ...input,
    parts:
      input.parts ??
      parts.map((part, index) => ({
        nodeIndex: part.nodeIndex,
        primitiveIndex: part.primitiveIndex,
        meshResourceId: part.meshResourceId,
        ...(part.meshBindingId
          ? {
              meshBindingId: assigned.get(
                partCandidates[index].skin.sourceKey,
              )!,
            }
          : { skinId: assigned.get(partCandidates[index].skin.sourceKey)! }),
        meshPartId: assigned.get(partCandidates[index].part.sourceKey)!,
        vertexIds: partCandidates[index].vertices.map((candidate) =>
          assigned.get(candidate.sourceKey)!,
        ),
        ...(part.morphTargets
          ? {
              morphTargets: part.morphTargets.map((target, targetIndex) => ({
                ...target,
                id: assigned.get(
                  partCandidates[index].morphTargets[targetIndex].sourceKey,
                )!,
              })),
            }
          : {}),
      })),
    nodeIds: new Map(
      nodeCandidates.map((candidate, index) => [
        index,
        assigned.get(candidate.sourceKey)!,
      ]),
    ),
    skeletonIds: new Map(
      skeletonCandidates.map((candidate, index) => [
        index,
        assigned.get(candidate.sourceKey)!,
      ]),
    ),
    clipIds: new Map(
      clipCandidates.map((candidate, index) => [
        index,
        assigned.get(candidate.sourceKey)!,
      ]),
    ),
  });
  return { identity, result };
}
