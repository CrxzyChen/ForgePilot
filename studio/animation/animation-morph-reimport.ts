import { createHash } from 'node:crypto';
import { mergeSemanticRecords } from './animation-semantic-merge.ts';
import { parseAnimationMorph } from './animation-morph-parser.ts';
import { linkAnimationMesh, linkAnimationNodeMesh } from './animation-mesh-link.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function animationMorphAddress(importId: string, skinId: string) {
  const id = `morph-set:${hash(JSON.stringify([importId, skinId]))}`;
  return { id, path: `animations/morphs/${hash(id)}.morph.json` };
}
type Imported = {
  source: AnimationSource;
  morphs: Map<string, Pick<AnimationMorphSet, 'targets' | 'tracks'>>;
};
/** Revision-pinned semantic three-way merge; this function performs no writes. */
export function mergeAnimationImportMorphs(input: {
  importId: string;
  base: Imported;
  incoming: Imported;
  localSource: AnimationSource;
  finalSource: AnimationSource;
  baseModel: string;
  localModel: string;
  incomingModel: string;
  finalModel: string;
  read: (path: string) => Buffer | null;
}) {
  const resources: Record<string, AnimationMorphSet> = {},
    live: { path: string; hash: string | null }[] = [],
    removedPaths: string[] = [],
    conflicts: { path: string; reason: string }[] = [];
  const ids = new Set([
    ...input.base.morphs.keys(),
    ...input.incoming.morphs.keys(),
  ]);
  const admit = (
    value: unknown,
    source: AnimationSource,
    model: string,
    skinId: string,
  ) => {
    const skinned = source.skins.find((s) => s.id === skinId);
    const skin = skinned ?? source.meshes?.find((s) => s.id === skinId);
    if (!skin) throw new Error('ANIMATION_MORPH_REIMPORT_BINDING');
    const vertices = (skinned ? linkAnimationMesh : linkAnimationNodeMesh)(
      source,
      skinId,
      {
        id: skin.meshResourceId,
        source: model,
      },
    );
    return parseAnimationMorph(JSON.stringify(value), source, {
      resourceId: skin.meshResourceId,
      partId: skin.meshPartId,
      sourceHash: hash(model),
      vertexIds: [...vertices.keys()],
    });
  };
  const make = (imported: Imported, model: string, skinId: string) => {
    const skin = [
      ...imported.source.skins,
      ...(imported.source.meshes ?? []),
    ].find((s) => s.id === skinId)!;
    return admit(
      {
        schemaVersion: '1.0.0',
        id: animationMorphAddress(input.importId, skinId).id,
        animationId: imported.source.animationId,
        meshResourceId: skin.meshResourceId,
        meshPartId: skin.meshPartId,
        meshSourceHash: hash(model),
        ...imported.morphs.get(skinId),
      },
      imported.source,
      model,
      skinId,
    );
  };
  for (const skinId of ids) {
    const address = animationMorphAddress(input.importId, skinId),
      bytes = input.read(address.path);
    live.push({
      path: address.path,
      hash: bytes ? hash(bytes.toString('utf8')) : null,
    });
    if (!input.incoming.morphs.has(skinId)) {
      if (bytes) {
        const baseline = make(input.base, input.baseModel, skinId);
        const local = admit(
          JSON.parse(bytes.toString('utf8')),
          input.localSource,
          input.localModel,
          skinId,
        );
        // Model hashes are derived; authored expression edits must not disappear
        // merely because the upstream asset dropped its morph channel.
        const expression = (value: AnimationMorphSet) => {
          const { meshSourceHash: _hash, ...authored } = value;
          return JSON.stringify(authored);
        };
        if (expression(local) !== expression(baseline)) {
          conflicts.push({
            path: address.path,
            reason:
              'Incoming morph removal conflicts with local expression edits. Preserve or migrate them explicitly.',
          });
          continue;
        }
      }
      removedPaths.push(address.path);
      continue;
    }
    const incoming = make(input.incoming, input.incomingModel, skinId);
    if (!input.base.morphs.has(skinId)) {
      if (bytes) {
        conflicts.push({
          path: address.path,
          reason: 'New morph destination is occupied.',
        });
        continue;
      }
      resources[skinId] = admit(
        { ...incoming, meshSourceHash: hash(input.finalModel) },
        input.finalSource,
        input.finalModel,
        skinId,
      );
      continue;
    }
    if (!bytes) {
      conflicts.push({
        path: address.path,
        reason: 'Imported morph resource is missing.',
      });
      continue;
    }
    const base = make(input.base, input.baseModel, skinId);
    const local = admit(
      JSON.parse(bytes.toString('utf8')),
      input.localSource,
      input.localModel,
      skinId,
    );
    if (local.id !== address.id) {
      conflicts.push({
        path: address.path,
        reason: 'Local morph identity differs from import ownership.',
      });
      continue;
    }
    // Model revision is derived from the independently merged model, not authored
    // expression data. Each of the three inputs was admitted at its own revision.
    const expression = (m: AnimationMorphSet) => {
      const { meshSourceHash: _hash, ...rest } = m;
      return rest;
    };
    const merged = mergeSemanticRecords(
      expression(base),
      expression(local),
      expression(incoming),
      { targets: 'id', deltas: 'vertexId', tracks: 'id', keys: 'id' },
    );
    conflicts.push(
      ...merged.conflicts.map((c) => ({
        path: address.path + c.path,
        reason: c.reason,
      })),
    );
    if (merged.conflicts.length) continue;
    try {
      resources[skinId] = admit(
        {
          ...(merged.candidate as object),
          meshSourceHash: hash(input.finalModel),
        },
        input.finalSource,
        input.finalModel,
        skinId,
      );
    } catch (error) {
      if (!(error instanceof AnimationSourceError)) throw error;
      conflicts.push(
        ...error.diagnostics.map((d) => ({
          path: address.path + d.path,
          reason: d.message,
        })),
      );
    }
  }
  return {
    resources: conflicts.length ? null : resources,
    live,
    conflicts,
    removedPaths,
  };
}
