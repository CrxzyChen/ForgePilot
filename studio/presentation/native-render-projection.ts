import type { NativeExposureZone } from '../contracts/native-camera-exposure.ts';
import { selectedExposureZone } from '../resource-validation/native-camera-exposure.ts';
import { validateReflectionProbeSelection } from '../resource-validation/native-reflection-probes.ts';
import {captureWaterImpulses} from './water-impulses.ts';
import { validateLightProbeSelection } from '../resource-validation/native-light-probes.ts';
import { captureBurstEmissions } from './native-burst-emissions.ts';
import {createAnimationStatePool} from './native-animation-state-pool.ts';
import {createNativeStaticLeafPool} from './native-static-leaf-pool.ts';
import type { ProjectionWorld } from "../contracts/session-projection-ports.ts";
import { NativeMeshLodProjection } from './native-mesh-lod.ts';
import { selectedNativeMeshLod, NATIVE_MESH_LOD_TYPE } from '../resource-validation/native-mesh-lod-policy.ts';
import { native3dPart, native3dTransform } from "./native-render3d.ts";
import { NATIVE_RENDER3D_TYPES } from "../resource-validation/native-render3d.ts";
import { NativeAnimationProjection } from "./native-animation-projection.ts";
import {
  nativePointLights,
  NATIVE_POINT_LIGHT_TYPE,
} from "./native-point-lights.ts";
import {
  parseNativeRenderSelection,
  parseNativePointProjectionCatalog,
  type NativeRenderSelection,
} from "../resource-validation/native-render-policy.ts";
import { cameraViewBasis2d } from "./native-camera2d.ts";
import { nativeSprites } from "./native-sprites.ts";
import {
  nativeDirectionalLights,
  NATIVE_DIRECTIONAL_LIGHT_TYPE,
  validateSelectedLightCatalog,
} from "./native-directional-lights.ts";
import { selectedNativeCamera2d } from "../resource-validation/native-sprite2d-policy.ts";
import { selectedNativeShape } from "../resource-validation/native-shape2d-policy.ts";
import { createHash } from "node:crypto";
import type {
  SceneDocument,
  SceneObjectDocument,
} from "../contracts/scene-documents.ts";
import { ProjectError } from "../contracts/project.ts";
import { projectSceneToRenderSnapshot } from "./runtime-projection.ts";
import {
  RUNTIME_PROTOCOL_VERSION,
  type RuntimeRenderSnapshot,
  type RuntimeSessionId,
  type RuntimeAssetReference,
} from "../contracts/runtime-session-protocol.ts";
import { type NativeWorldChanges } from "../contracts/session-data.ts";

type Metadata = Omit<SceneObjectDocument, "components">;
type Definition = Pick<SceneDocument, "id" | "name" | "space"> & {
  objects: Metadata[];
};
type Payload = RuntimeRenderSnapshot["payload"];
type AnimationBinding = Payload['drawables'][number]['animation'];
const bindingFields = ['schemaVersion', 'descriptorPath', 'sourcePath', 'sourceHash', 'skinId'] as const;
const playbackFields = ['schemaVersion', 'instanceId', 'animationId', 'clipId',
  'simulationTicksPerSecond', 'anchorTick', 'positionTick', 'playing', 'loop'] as const;
/** Both operands come from complete native binding admission, never raw clocks. */
function sameNativeAnimation(a: AnimationBinding, b: AnimationBinding): boolean {
  if (a === b) return true;
  if (!a || !b ||
      (a.schemaVersion !== '1.8.0' && a.schemaVersion !== '1.9.0') ||
      (b.schemaVersion !== '1.8.0' && b.schemaVersion !== '1.9.0')) return false;
  return bindingFields.every(key => Object.is(a[key], b[key])) &&
    playbackFields.every(key => Object.is(a.state[key], b.state[key])) &&
    Object.is(a.state.speed.numerator, b.state.speed.numerator) &&
    Object.is(a.state.speed.denominator, b.state.speed.denominator);
}
const SUPPORTED = new Set([
  "render:animation",
  ...NATIVE_RENDER3D_TYPES,
  "core:transform3d",
  "core:transform2d",
  "core:transform",
  "render:shape2d",
  "render:camera2d",
]);
const address = (key: { object: string; component: string }) =>
  `${key.object}\0${key.component}`;
function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
function semantic(object: string, component: string): `render:${string}` {
  return `render:${createHash("sha256")
    .update(JSON.stringify([object, component]))
    .digest("hex")}`;
}
function drawableOrderIndices(rows: Payload['drawables']): Map<string, number> | undefined {
  if (rows.length > 4096) return undefined;
  const indices = new Map(rows.map((draw, index) => [draw.id, index]));
  return indices.size === rows.length ? indices : undefined;
}

/** Presentation-only cache. Native state is authoritative; no gameplay runs here. */
export class NativeRenderProjection {
  readonly #staticLeaves = createNativeStaticLeafPool();
  readonly #animationStates = createAnimationStatePool();
  #freezePart(part: Payload): Payload {
    const frozen = immutable(part);let changed = false;
    const drawables = frozen.drawables.map(draw => {
      const tint = this.#staticLeaves.intern(draw.tint), material = this.#staticLeaves.intern(draw.materialBinding);
      let animation = draw.animation;
      if (animation && 'state' in animation) {
        const state = this.#animationStates.intern(animation.state);
        if (state !== animation.state) animation = Object.freeze({...animation, state});
      }
      if (tint === draw.tint && material === draw.materialBinding && animation === draw.animation) return draw;
      changed = true;
      return Object.freeze({...draw, tint, ...(material !== undefined ? {materialBinding: material} : {}), ...(animation !== undefined ? {animation} : {})});
    });
    return changed ? Object.freeze({...frozen, drawables: Object.freeze(drawables)}) : frozen;
  }
  readonly #animation: NativeAnimationProjection;
  readonly #renderSelection: NativeRenderSelection | undefined;
  readonly #supported: ReadonlySet<string>;
  readonly #zonesByObject = new Map<string, {zone:NativeExposureZone|undefined}>();
  readonly #lightsByObject = new Map<string, Payload["lights"]>();
  readonly #resources: ReadonlyMap<string, RuntimeAssetReference>;
  readonly #resourceList: Payload["resources"];
  readonly #definition: Definition;
  readonly #metadata: Map<string, Metadata>;
  readonly #parts = new Map<string, Payload>();
  readonly #renderKeys = new Set<string>();
  readonly #dirty = new Set<string>();
  readonly #orders = new Map<string, number>();
  #orderedIds: string[] = [];
  #orderingPasses = 0;
  #drawableIndices: Map<string, number> | undefined;
  #drawableSortPasses = 0;
  #patchedDrawables = 0;
  #payload: Payload | undefined;
  readonly #lod = new NativeMeshLodProjection();
  #baseDrawables: Payload['drawables'] | undefined;
  #converted = 0;
  #error: { code: string; message: string } | undefined;

  constructor(
    scene: Definition,
    world: ProjectionWorld,
    resources: readonly RuntimeAssetReference[] = [],
    rendering?: NativeRenderSelection,
  ) {
    this.#renderSelection = parseNativeRenderSelection(
      rendering,
      (rendering?.lightProbes || rendering?.localReflections || rendering?.cameraExposure) ? "game-project/10" : "game-project/9",
    );
    this.#supported = new Set([
      ...SUPPORTED,
      ...(this.#renderSelection
        ? [
            NATIVE_POINT_LIGHT_TYPE,
            NATIVE_DIRECTIONAL_LIGHT_TYPE,
            "render:sprite2d",
            ...(this.#renderSelection.lightProbes ? ['render:light-probes'] : []),
            ...(this.#renderSelection.localReflections ? ['render:reflection-probes'] : []),
            ...(this.#renderSelection.cameraExposure ? ['render:camera-exposure','render:exposure-zone'] : []),
            "render:burst3d",
            "render:environment-visibility", "render:spatial-lighting", "render:camera-imaging", "render:environment", "render:particle-medium", "render:mesh-variants", "render:water-interaction",
            NATIVE_MESH_LOD_TYPE,
          ]
        : []),
    ]);
    this.#animation = new NativeAnimationProjection(world, this.#renderSelection !== undefined);
    this.#resources = new Map(
      resources.map((r) => [r.id, immutable({ ...r })]),
    );
    validateLightProbeSelection({space:scene.space,objects:[]}, resources, this.#renderSelection);
    validateReflectionProbeSelection({space:scene.space,objects:[]}, resources, this.#renderSelection);
    // The admitted resource catalog belongs to this projection revision.
    // Restore/recreate constructs a fresh catalog; a Tick cannot mutate it.
    this.#resourceList = Object.freeze(
      [...this.#resources.values()].sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      ),
    );
    this.#definition = {
      id: scene.id,
      name: scene.name,
      space: scene.space,
      objects: scene.objects.map((object) => ({
        id: object.id,
        name: object.name,
        order: object.order,
        enabled: true,
        parentId: null,
        visible: object.visible !== false,
        locked: object.locked === true,
        ...(object.prefab === undefined ? {} : { prefab: object.prefab }),
      })),
    };
    this.#metadata = new Map(
      this.#definition.objects.map((object) => [object.id, object]),
    );
    for (const object of world.objectIds()) {
      this.#dirty.add(object);
      for (const entry of world.componentTypes(object))
        if (this.#supported.has(entry.type) || entry.type.startsWith("render:"))
          this.#renderKeys.add(address(entry.key));
    }
    this.update(world, { objects: [], components: [] });
  }
  recreate(world: ProjectionWorld): NativeRenderProjection {
    return new NativeRenderProjection(
      this.#definition,
      world,
      [...this.#resources.values()],
      this.#renderSelection,
    );
  }
  get convertedObjects(): number {
    return this.#converted;
  }
  get work() {
    return {
      convertedObjects: this.#converted,
      orderingPasses: this.#orderingPasses,
      resourceOrderingPasses: 1,
    };
  }
  get error() {
    return this.#error ? { ...this.#error } : undefined;
  }
  get displayListWork() {
    return {sortPasses: this.#drawableSortPasses, patchedDrawables: this.#patchedDrawables,
      cachedIndices: this.#drawableIndices?.size ?? 0, capacity: 4096};
  }

  update(world: ProjectionWorld, changes: NativeWorldChanges): void {
    this.#animation.withSharedClocks(world, () => this.#update(world, changes));
  }
  #update(world: ProjectionWorld, changes: NativeWorldChanges): void {
    // A pending/failed cold conversion must never reuse its preceding part.
    const fullConversion = new Set(this.#dirty);
    let changed = changes.objects.length > 0;
    for (const object of this.#animation.affected(changes)) {
      this.#dirty.add(object);
      changed = true;
    }
    for (const object of changes.objectStates ?? []) {
      this.#dirty.add(object);
      changed = true;
    }
    for (const object of changes.objects) {
      this.#dirty.add(object);
      fullConversion.add(object);
    }
    for (const entry of changes.components) {
      const key = address(entry.key);
      const relevant =
        entry.type !== null &&
        (this.#supported.has(entry.type) || entry.type.startsWith("render:"));
      if (relevant || this.#renderKeys.has(key)) {
        this.#dirty.add(entry.key.object);
        changed = true;
        // Only an existing transform component is a dynamic source. Adding,
        // removing or changing a render source still runs complete admission.
        if (entry.type !== "core:transform3d" || !this.#renderKeys.has(key))
          fullConversion.add(entry.key.object);
      }
      if (relevant) this.#renderKeys.add(key);
      else this.#renderKeys.delete(key);
    }
    if ((!this.#dirty.size && this.#payload) || (this.#error && !changed))
      return;
    const candidates = new Map<string, Payload | null>();
    const zoneCandidates = new Map<string, {zone:NativeExposureZone|undefined}|null>();
    let lastDynamicTransform: ReturnType<typeof native3dTransform> | undefined;
    try {
      if (!["2d", "3d", "mixed"].includes(this.#definition.space))
        throw new ProjectError(
          "NATIVE_RENDER_UNSUPPORTED",
          "Native render consumer requires a 2D, 3D or mixed scene.",
        );
      for (const objectId of this.#dirty) {
        zoneCandidates.set(objectId,null);
        if (!world.hasObject(objectId)) {
          this.#lod.bindings.delete(objectId);
          if (world.hasObjectState) this.#metadata.delete(objectId);
          candidates.set(objectId, null);
          continue;
        }
        const state = world.objectPresentation(objectId);
        if (state) {
          const priorMetadata = this.#metadata.get(objectId);
          // This map is private and only these fields are replaced from the
          // current admitted native presentation. Transform-only changes do
          // not require another metadata allocation.
          if (!priorMetadata || priorMetadata.id !== objectId ||
              priorMetadata.name !== state.metadata.local.name ||
              !Object.is(priorMetadata.order, state.metadata.local.order) ||
              priorMetadata.parentId !== null ||
              priorMetadata.enabled !== state.metadata.effective.enabled ||
              priorMetadata.visible !== state.metadata.effective.visible) {
            this.#metadata.set(objectId, {
              ...priorMetadata,
              id: objectId,
              name: state.metadata.local.name,
              order: state.metadata.local.order,
              parentId: null,
              enabled: state.metadata.effective.enabled,
              visible: state.metadata.effective.visible,
            });
          }
          if (!state.metadata.effective.enabled && !this.#zonesByObject.has(objectId) && !world.componentTypes(objectId).some(c=>c.type==='render:exposure-zone')) {
            this.#lod.bindings.delete(objectId);
            candidates.set(objectId, null);
            continue;
          }
        }
        const previous = this.#parts.get(objectId);
        // A mixed scene may contain an independently admitted 3D-only mesh.
        // Dual-space parts and changed render sources still require full conversion.
        if (this.#renderSelection &&
            (this.#definition.space === "3d" || this.#definition.space === "mixed") &&
            !this.#error && !fullConversion.has(objectId) && !this.#zonesByObject.has(objectId) && state?.matrix3d &&
            previous && previous.cameras.length === 0 && previous.lights.length === 0 &&
            previous.drawables.length === 1 &&
            previous.drawables[0]!.visible === state.metadata.effective.visible &&
            previous.drawables[0]!.space === "3d" && previous.drawables[0]!.primitive === "mesh3d") {
          const prior = previous.drawables[0]!;
          // Animation clocks can dirty a mesh without changing its admitted
          // world transform. Compare exact affine values, including signed zero;
          // changed/nonfinite inputs still go through native3dTransform.
          const unchanged = prior.worldMatrix && prior.transform3d &&
            state.matrix3d.length === 12 && state.matrix3d.every((value, index) =>
              Object.is(value, prior.worldMatrix![index + Math.floor(index / 3)]));
          const convertedTransform = unchanged
            ? {world: prior.worldMatrix!, transform: prior.transform3d!}
            : native3dTransform(state.matrix3d);
          // Share only a fully converted private result within this update.
          // Numeric admission still ran for every changed source matrix.
          const selectedTransform = !unchanged && lastDynamicTransform &&
            convertedTransform.world.every((value, index) => Object.is(value, lastDynamicTransform!.world[index]))
            ? lastDynamicTransform : convertedTransform;
          if (!unchanged) lastDynamicTransform = selectedTransform;
          const {world: matrix, transform} = selectedTransform;
          const animation = this.#animation.binding(objectId, world);
          let retainedAnimation = sameNativeAnimation(prior.animation, animation) ? prior.animation : animation;
          const metadata = this.#metadata.get(objectId)!;
          // A native clock can change solver/controller fields while leaving
          // this admitted render binding unchanged. The controller packet still
          // advances independently; do not rebuild and resend identical meshes.
          if (unchanged && prior.visible === (metadata.visible !== false) &&
              Object.is(prior.layer, metadata.order) && retainedAnimation === prior.animation)
            continue;
          // The converter returned detached numeric arrays and all other
          // borrowed leaves already belong to the preceding immutable part.
          // Freeze this known shape directly instead of walking every retained
          // material/resource field again on each world-transform change.
          Object.freeze(matrix);
          Object.freeze(transform.position);
          Object.freeze(transform.rotation);
          Object.freeze(transform.scale);
          Object.freeze(transform);
          if (retainedAnimation) {
            immutable(retainedAnimation);
            if (retainedAnimation !== prior.animation && 'state' in retainedAnimation) {
              const state = this.#animationStates.intern(retainedAnimation.state);
              if (state !== retainedAnimation.state) retainedAnimation = Object.freeze({...retainedAnimation, state});
            }
          }
          candidates.set(objectId, Object.freeze({...previous, drawables: Object.freeze(previous.drawables.map(draw => Object.freeze({
            ...draw, worldMatrix: matrix, transform3d: transform,
            visible: metadata.visible !== false, layer: metadata.order,
            ...(animation ? {animation: retainedAnimation} : {}),
          })))}));
          this.#converted++;
          continue;
        }
        // The dynamic branch above only consumes an already admitted mesh.
        // Enumerate component keys/types when a full conversion actually needs
        // them; source invalidation and failed conversions still arrive here.
        const types = world.componentTypes(objectId);
        const unsupported = types.find(
          (entry) =>
            entry.type.startsWith("render:") &&
            !this.#supported.has(entry.type),
        );
        if (unsupported)
          throw new ProjectError(
            "NATIVE_RENDER_UNSUPPORTED",
            `Native render adapter missing: ${objectId}/${unsupported.type}`,
          );
        const selected = types.filter((entry) =>
          this.#supported.has(entry.type),
        );
        if (!selected.some((entry) => entry.type.startsWith("render:"))) {
          candidates.set(objectId, null);
          continue;
        }
        if (
          new Set(selected.map((entry) => entry.type)).size !== selected.length
        )
          throw new ProjectError(
            "NATIVE_RENDER_UNSUPPORTED",
            `Duplicate render component type on ${objectId}`,
          );
        const values = world.observe(selected.map((entry) => entry.key));
        const object: SceneObjectDocument = {
          ...(this.#metadata.get(objectId) ?? {
            id: objectId,
            name: objectId,
            order: 0,
            enabled: true,
            parentId: null,
            visible: true,
          }),
          components: values.components.map((entry) => ({
            id: entry.key.component,
            type: entry.component!.component_type,
            enabled: entry.component!.enabled !== false,
            data: entry.component!.value as Record<string, unknown>,
          })),
        };
        if(object.components.some(c=>c.type==='render:exposure-zone')) {
          const zone=selectedExposureZone(object,state?.matrix3d?native3dTransform(state.matrix3d).world:undefined,object.id);
          zoneCandidates.set(objectId,{zone:zone?immutable(zone):undefined});
        }
        if(state && !state.metadata.effective.enabled) { candidates.set(objectId,null); continue; }
        const lod = this.#renderSelection ? selectedNativeMeshLod(object, this.#resources) : undefined;
        if (lod) this.#lod.bindings.set(objectId, lod);
        else this.#lod.bindings.delete(objectId);
        const mixed = this.#definition.space === "mixed";
        let part3d: Payload | null = null;
        if (this.#definition.space === "3d" || mixed) {
          const points = this.#renderSelection
            ? [
                ...nativePointLights(object, state?.matrix3d, semantic),
                ...nativeDirectionalLights(object, state?.matrix3d, semantic, this.#resources),
              ]
            : [];
          // The old adapter retains its unsupported-component boundary. Selected
          // light conversion is explicit and independent of mesh/camera support.
          const renderObject = this.#renderSelection
            ? {
                ...object,
                components: object.components.filter(
                  (c) =>
                    c.type !== NATIVE_POINT_LIGHT_TYPE &&
                    c.type !== NATIVE_MESH_LOD_TYPE &&
                    c.type !== "render:reflection-probes" && c.type !== "render:light-probes" && c.type !== "render:environment" && c.type !== NATIVE_DIRECTIONAL_LIGHT_TYPE,
                ),
              }
            : object;
          let part = native3dPart(
            mixed
              ? {
                  ...renderObject,
                  components: renderObject.components.filter(
                    (c) =>
                      c.type !== "render:shape2d" &&
                      c.type !== "render:sprite2d" &&
                      c.type !== "render:camera2d",
                  ),
                }
              : renderObject,
            state?.matrix3d,
            semantic,
            this.#resources,
            this.#renderSelection !== undefined,
          );
          if (part) part = {...part, drawables: part.drawables.map(draw => captureWaterImpulses(captureBurstEmissions(draw, previous?.drawables.find(old => old.id === draw.id), world.tick), previous?.drawables.find(old => old.id === draw.id), world.tick))};
          if (points.length)
            part = part
              ? { ...part, lights: points }
              : {
                  activeSceneId: "native:unused",
                  resources: [],
                  cameras: [],
                  drawables: [],
                  lights: points,
                };
          const animation = this.#animation.binding(objectId, world);
          if (part && animation)
            part = {
              ...part,
              drawables: part.drawables.map((draw) => ({ ...draw, animation })),
            };
          if (!mixed) {
            candidates.set(objectId, part ? this.#freezePart(part) : null);
            if (part) this.#converted++;
            continue;
          }
          if (!state?.matrix3d)
            throw new ProjectError(
              "NATIVE_RENDER_UNSUPPORTED",
              "Mixed presentation requires both native transform models.",
            );
          part3d = part;
          object.components = object.components.filter(
            (c) =>
              c.type !== "render:animation" &&
              c.type !== "render:burst3d" && c.type !== "render:particle-medium" && c.type !== "render:mesh-variants" && c.type !== "render:water-interaction" &&
              c.type !== "render:environment-visibility" && c.type !== "render:spatial-lighting" && c.type !== "render:camera-imaging" && c.type !== "render:camera-exposure" && c.type !== "render:exposure-zone" &&
              c.type !== NATIVE_MESH_LOD_TYPE &&
              c.type !== NATIVE_POINT_LIGHT_TYPE &&
              c.type !== "render:reflection-probes" && c.type !== "render:light-probes" && c.type !== "render:environment" && c.type !== NATIVE_DIRECTIONAL_LIGHT_TYPE &&
              !NATIVE_RENDER3D_TYPES.some((type) => type === c.type),
          );
        }
        if (
          !mixed &&
          selected.some(
            (entry) =>
              NATIVE_RENDER3D_TYPES.some((type) => type === entry.type) ||
              entry.type === NATIVE_POINT_LIGHT_TYPE,
          )
        )
          throw new ProjectError(
            "NATIVE_RENDER_UNSUPPORTED",
            "3D components require a 3D scene",
          );
        if (this.#renderSelection)
          for (const component of object.components)
            if (component.type === "render:shape2d")
              selectedNativeShape(component);
        const projected = projectSceneToRenderSnapshot({
          scene: {
            schemaVersion: "2.0.0-alpha.1",
            ...this.#definition,
            space: "2d",
            objects: [
              this.#renderSelection
                ? {
                    ...object,
                    components: object.components.filter(
                      (c) => c.type !== "render:sprite2d",
                    ),
                  }
                : object,
            ],
          },
        }).payload;
        const viewBasis2d =
          state && projected.cameras.length
            ? cameraViewBasis2d(state.matrix)
            : undefined;
        const transform = state
          ? {
              position: [state.matrix[4], state.matrix[5]] as const,
              rotation: 0,
              scale: [1, 1] as const,
              matrix: state.matrix,
            }
          : undefined;
        if (this.#renderSelection)
          for (const camera of object.components.filter(
            (c) => c.type === "render:camera2d",
          ))
            selectedNativeCamera2d(camera);
        const sprites = this.#renderSelection
          ? nativeSprites(object, transform, this.#resources, semantic)
          : [];
        candidates.set(
          objectId,
          this.#freezePart({
            ...projected,
            lights: part3d?.lights ?? projected.lights,
            cameras: [
              ...(part3d?.cameras ?? []),
              ...projected.cameras.map((item) => ({
                ...item,
                ...(viewBasis2d ? { viewBasis2d } : {}),
                ...(transform ? { transform2d: transform } : {}),
                id: semantic(objectId, item.id),
              })),
            ],
            drawables: [
              ...(part3d?.drawables ?? []),
              ...projected.drawables.map((item) => ({
                ...item,
                ...(transform ? { transform2d: transform } : {}),
                id: semantic(objectId, item.id),
              })),
              ...sprites,
            ],
          }),
        );
        this.#converted++;
      }
      const nextZones=new Map(this.#zonesByObject);
      for(const [id,row] of zoneCandidates) { if(row)nextZones.set(id,row);else nextZones.delete(id); }
      if(nextZones.size>64) throw new ProjectError('NATIVE_CAMERA_EXPOSURE_INVALID','At most 64 exposure declarations.');
      const zonesChanged=[...zoneCandidates].some(([id,row])=>row!==null || this.#zonesByObject.has(id));
      const zones=[...nextZones.values()].flatMap(row=>row.zone?[row.zone]:[]).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
      let orderChanged = !this.#payload;
      let camerasChanged = !this.#payload;
      let drawablesChanged = !this.#payload;
      let lightsChanged = !this.#payload;
      let stableDrawableShape = this.#drawableIndices !== undefined;
      const drawableUpdates: Array<readonly [number, Payload['drawables'][number]]> = [];
      // Only the bounded light catalog is copied; no static mesh/world scan.
      const nextLights = new Map(this.#lightsByObject);
      for (const [object, part] of candidates) {
        if (nextLights.has(object) || part?.lights.length) lightsChanged = true;
        if (part?.lights.length) nextLights.set(object, part.lights);
        else nextLights.delete(object);
      }
      const lightCatalog = lightsChanged
        ? [...nextLights.values()]
            .flat()
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        : undefined;
      if (this.#renderSelection && lightCatalog) {
        parseNativePointProjectionCatalog(lightCatalog);
        validateSelectedLightCatalog(lightCatalog);
      }
      // Validate before installing any changed display-list part.
      if (lightCatalog) {
        this.#lightsByObject.clear();
        for (const [object, lights] of nextLights)
          this.#lightsByObject.set(object, lights);
      }
      for (const [object, part] of candidates) {
        const previous = this.#parts.get(object);
        const order = this.#metadata.get(object)?.order ?? 0;
        const hasDisplayPart =
          part && (part.cameras.length > 0 || part.drawables.length > 0);
        if (
          !!previous !== !!hasDisplayPart ||
          (hasDisplayPart && this.#orders.get(object) !== order)
        )
          orderChanged = true;
        if (previous?.cameras.length || part?.cameras.length)
          camerasChanged = true;
        if (previous?.drawables.length || part?.drawables.length)
          drawablesChanged = true;
        if (stableDrawableShape && (previous?.drawables.length || part?.drawables.length)) {
          if (!previous || !part || previous.drawables.length !== part.drawables.length) stableDrawableShape = false;
          else for (let i = 0; i < previous.drawables.length; i++) {
            const before = previous.drawables[i]!, after = part.drawables[i]!;
            const index = this.#drawableIndices!.get(before.id);
            if (before.id !== after.id || !Object.is(before.layer, after.layer) || index === undefined || this.#baseDrawables?.[index] !== before) {
              stableDrawableShape = false; break;
            }
            drawableUpdates.push([index, after]);
          }
        }
        // Pure light objects do not participate in camera/drawable ordering.
        // Adding/removing them cannot rebuild an unchanged static display list.
        if (hasDisplayPart) {
          this.#parts.set(object, part);
          this.#orders.set(object, order);
        } else {
          this.#parts.delete(object);
          this.#orders.delete(object);
        }
      }
      if (orderChanged) {
        this.#orderedIds = [...this.#parts.keys()].sort(
          (a, b) =>
            this.#orders.get(a)! - this.#orders.get(b)! ||
            (a < b ? -1 : a > b ? 1 : 0),
        );
        this.#orderingPasses++;
      }
      const ids = this.#orderedIds;
      const nextCameras =
        !orderChanged && !camerasChanged && !zonesChanged
          ? this.#payload!.cameras
          : Object.freeze(ids.flatMap((id) => this.#parts.get(id)!.cameras).map(camera=>camera.imaging?.version==='native-camera-imaging/2'?immutable({...camera,imaging:{...camera.imaging,zones}}):camera));
      let baseDrawables: Payload['drawables'];
      if (!orderChanged && !drawablesChanged) baseDrawables = this.#baseDrawables!;
      else if (!orderChanged && stableDrawableShape) {
        const next = [...this.#baseDrawables!];
        for (const [index, row] of drawableUpdates) next[index] = row;
        this.#patchedDrawables += drawableUpdates.length;
        baseDrawables = Object.freeze(next);
      } else {
        baseDrawables = Object.freeze(
              ids
                .flatMap((id) => this.#parts.get(id)!.drawables)
                .sort((a, b) =>
                  this.#renderSelection
                    ? a.layer - b.layer ||
                      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
                    : 0,
                ),
            );
        this.#drawableSortPasses++;
        this.#drawableIndices = drawableOrderIndices(baseDrawables);
      }
      const nextDrawables = this.#lod.project(baseDrawables, nextCameras);
      this.#baseDrawables = baseDrawables;
      if (
        this.#renderSelection &&
        (this.#definition.space === "2d" ||
          nextDrawables.some((d) => d.space === "2d")) &&
        nextCameras.filter((c) => c.space === "2d" && c.primary).length !== 1
      )
        throw new ProjectError(
          "NATIVE_RENDER_CAMERA_INVALID",
          "Exactly one enabled primary2D camera is required.",
        );
      if (
        this.#renderSelection &&
        this.#definition.space !== "2d" &&
        nextCameras.filter((c) => c.space === "3d" && c.primary).length !== 1
      )
        throw new ProjectError(
          "NATIVE_RENDER_CAMERA_INVALID",
          "Exactly one enabled primary3D camera is required.",
        );
      // One immutable display list per changed frame; static entries retain identity.
      this.#payload = Object.freeze({
        activeSceneId: this.#definition.id as `${string}:${string}`,
        cameras: nextCameras,
        drawables: nextDrawables,
        lights: lightCatalog
          ? Object.freeze(lightCatalog)
          : this.#payload!.lights,
        resources: this.#resourceList,
      });
      this.#zonesByObject.clear();
      for(const [id,row] of nextZones)this.#zonesByObject.set(id,row);
      this.#error = undefined;
      this.#dirty.clear();
    } catch (error) {
      this.#error = {
        code:
          error instanceof ProjectError ? error.code : "NATIVE_RENDER_FAILED",
        message: error instanceof Error ? error.message : String(error),
      };
      // Keep dirty objects for recovery, but never label an old frame as current.
    }
  }

  snapshot(
    sessionId: RuntimeSessionId,
    generation: number,
    sequence: number,
    tick: number,
  ): RuntimeRenderSnapshot | undefined {
    if (this.#error || !this.#payload) return undefined;
    return Object.freeze({
      protocolVersion: RUNTIME_PROTOCOL_VERSION,
      kind: "render.snapshot",
      sessionId,
      generation,
      sequence,
      tick,
      payload: this.#payload,
    });
  }
}
