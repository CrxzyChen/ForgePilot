import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import { nativeMeshLodResources } from '../../resource-validation/native-mesh-lod-resources.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';
import { isPrivateRuntimeRenderData } from '../../workspace/native-runtime-publication.ts';
import { animationResourceKey, type AnimationResourceTarget } from './animation-resource-loader.ts';

type Targets = Readonly<{ objTargets: string; animationTargets: string; modelTargets: string }>;
const empty: Targets = Object.freeze({ objTargets: '[]', animationTargets: '[]', modelTargets: '[]' });

/** Immutable publications can share one traversal; mutable/accessor inputs keep
 * the original expression evaluation order below. Maps preserve last-value /
 * first-insertion semantics, including each animation target's current binding.
 */
function computeImmutableViewportResourceTargets(snapshot: RuntimeRenderSnapshot): Targets {
  const privateDrawables = isPrivateRuntimeRenderData(snapshot.payload.drawables);
  let previousStatic: { id: string; path: string; hash: string } | undefined;
  const objects = new Map<string, { path: string; hash: string }>();
  const animations = new Map<string, AnimationResourceTarget>();
  const models = new Map<string, { resourceId: string; expectedArtifactHash: string }>();
  for (const item of snapshot.payload.drawables) {
    if (!item.visible || !item.asset) continue;
    if (privateDrawables) {
      const asset = item.asset, hash = asset.derivedHash ?? asset.sourceHash;
      if (item.resourceLod === undefined && item.animation === undefined &&
          typeof asset.id === 'string' && typeof asset.projectPath === 'string' && typeof hash === 'string') {
        if (previousStatic?.id === asset.id && previousStatic.path === asset.projectPath && previousStatic.hash === hash) continue;
        previousStatic = { id: asset.id, path: asset.projectPath, hash };
      } else previousStatic = undefined;
    }
    for (const asset of nativeMeshLodResources(item)) {
    const path = asset.projectPath.toLowerCase();
    const hash = asset.derivedHash ?? asset.sourceHash;
    if (path.endsWith('.obj')) {
      objects.set(`${asset.projectPath}@${hash}`, { path: asset.projectPath, hash });
    } else if (path.endsWith('.glb')) {
      if (item.animation) {
        const target: AnimationResourceTarget = {
          controller: snapshot.payload.controller?.catalog,
          resourceId: asset.id,
          expectedArtifactHash: hash,
          binding: item.animation,
          constraints: item.constraints,
          morph: item.morph,
          animationLod: item.animationLod,
          boneLod: item.boneLod,
        };
        animations.set(animationResourceKey(target), target);
      }
      const target = { resourceId: asset.id, expectedArtifactHash: hash };
      models.set(`${target.resourceId}@${target.expectedArtifactHash}`, target);
    }
    }
  }
  return Object.freeze({
    objTargets: JSON.stringify([...objects.values()]),
    animationTargets: JSON.stringify([...animations.values()]),
    modelTargets: JSON.stringify([...models.values()].sort((a, b) => a.resourceId.localeCompare(b.resourceId))),
  });
}

function computeViewportResourceTargets(snapshot: RuntimeRenderSnapshot, viewportVisible: boolean): Targets {
  if (viewportVisible && snapshot.payload.drawables.some(d => d.resourceLod !== undefined)) return computeImmutableViewportResourceTargets(snapshot);
  const objTargets = JSON.stringify(
    !viewportVisible
      ? []
      : [
          ...new Map(
            snapshot.payload.drawables
              .filter(
                (d) =>
                  d.visible &&
                  d.asset?.projectPath.toLowerCase().endsWith('.obj'),
              )
              .map((d) => {
                const a = d.asset!;
                const hash = a.derivedHash ?? a.sourceHash;
                return [
                  `${a.projectPath}@${hash}`,
                  { path: a.projectPath, hash },
                ] as const;
              }),
          ).values(),
        ],
  );
  const animationTargets = JSON.stringify(
    !viewportVisible
      ? []
      : [
          ...new Map(
            snapshot.payload.drawables
              .filter(
                (item) =>
                  item.visible &&
                  item.animation &&
                  item.asset?.projectPath.toLowerCase().endsWith('.glb'),
              )
              .map((item) => {
                const target = {
                  controller: snapshot.payload.controller?.catalog,
                  resourceId: item.asset!.id,
                  expectedArtifactHash:
                    item.asset!.derivedHash ?? item.asset!.sourceHash,
                  binding: item.animation!,
                  constraints: item.constraints,
                  morph: item.morph,
                  animationLod: item.animationLod,
                  boneLod: item.boneLod,
                };
                return [animationResourceKey(target), target] as const;
              }),
          ).values(),
        ],
  );
  const modelTargets = JSON.stringify(
    !viewportVisible
      ? []
      : [
          ...new Map(
            snapshot.payload.drawables
              .filter(
                (item) =>
                  item.visible &&
                  item.asset?.projectPath.toLowerCase().endsWith('.glb'),
              )
              .map((item) => {
                const asset = item.asset!;
                const target = {
                  resourceId: asset.id,
                  expectedArtifactHash: asset.derivedHash ?? asset.sourceHash,
                };
                return [
                  `${target.resourceId}@${target.expectedArtifactHash}`,
                  target,
                ] as const;
              }),
          ).values(),
        ].sort((a, b) => a.resourceId.localeCompare(b.resourceId)),
  );
  return Object.freeze({ objTargets, animationTargets, modelTargets });
}

/** One viewport's current immutable selection. Mutable editor values always recompute.
 * Strings detach loader input; no prior versions or hidden-view references are retained.
 */
export function createViewportResourceTargets() {
  let resident: {
    drawables: RuntimeRenderSnapshot['payload']['drawables'];
    catalog: unknown;
    projectRoot: string | undefined;
    sessionId: string;
    generation: number;
    value: Targets;
  } | undefined;
  return (snapshot: RuntimeRenderSnapshot, visible: boolean, projectRoot?: string): Targets => {
    if (!visible) { resident = undefined; return empty; }
    const { drawables } = snapshot.payload;
    const catalog = snapshot.payload.controller?.catalog;
    if (resident && resident.drawables === drawables && resident.catalog === catalog &&
        resident.projectRoot === projectRoot && resident.sessionId === snapshot.sessionId &&
        resident.generation === snapshot.generation) return resident.value;
    resident = undefined;
    // The private receiver already froze this detached graph. Generic/editor
    // values still need the original deep-data proof before cached selection.
    const immutable = (isPrivateRuntimeRenderData(drawables) || frozenData(drawables)) && frozenData(catalog);
    const value = immutable
      ? computeImmutableViewportResourceTargets(snapshot)
      : computeViewportResourceTargets(snapshot, true);
    if (immutable)
      resident = { drawables, catalog, projectRoot, sessionId: snapshot.sessionId,
        generation: snapshot.generation, value };
    return value;
  };
}
