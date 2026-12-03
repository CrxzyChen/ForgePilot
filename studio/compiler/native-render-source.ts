import { NATIVE_REFLECTION_PROBES_DESCRIPTOR } from '../contracts/native-reflection-probes.ts';
import {
  NATIVE_CAMERA_EXPOSURE_DESCRIPTOR,
  NATIVE_EXPOSURE_ZONE_DESCRIPTOR,
} from '../contracts/native-camera-exposure.ts';
import {
  selectedReflectionProbes,
  validateReflectionProbeSelection,
} from '../resource-validation/native-reflection-probes.ts';
import {
  validateCameraExposureSelection,
} from '../resource-validation/native-camera-exposure.ts';
import { sceneExposureZones } from '../resource-validation/scene-exposure-zones.ts';
import { selectedDayNight } from '../resource-validation/native-day-night.ts';
import {
  selectedLightProbes,
  validateLightProbeSelection,
} from '../resource-validation/native-light-probes.ts';
import { NATIVE_LIGHT_PROBES_DESCRIPTOR } from '../contracts/native-light-probes.ts';
import { selectedWeather } from '../resource-validation/native-weather.ts';
import { selectedEnvironmentVisibility } from '../resource-validation/native-environment-visibility.ts';
import { validateStreamCells } from '../resource-validation/native-stream-cell.ts';
import { selectedSpatialLighting } from '../resource-validation/native-spatial-lighting.ts';
import {
  selectedMeshVariants,
  selectedWaterInteraction,
} from '../resource-validation/native-scene-interaction.ts';
import { selectedTerrain } from '../resource-validation/native-terrain.ts';
import { selectedParticleMedium } from '../resource-validation/native-particle-medium.ts';
import {
  MESH_VARIANTS_DESCRIPTOR,
  WATER_INTERACTION_DESCRIPTOR,
} from '../contracts/native-scene-interaction.ts';
import { NATIVE_PARTICLE_MEDIUM_DESCRIPTOR } from '../contracts/native-particle-medium.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import { selectedEnvironment } from '../resource-validation/native-environment.ts';
import { selectedCameraImaging } from '../resource-validation/native-camera-imaging.ts';
import {
  selectedNativeMeshLod,
  nativeMeshLodDescriptor,
  NATIVE_MESH_LOD_TYPE,
} from '../resource-validation/native-mesh-lod-policy.ts';
import { NATIVE_BURST3D_DESCRIPTOR } from '../contracts/native-burst3d.ts';
import {
  selectedBurst3D,
  BURST3D_TYPE,
} from '../resource-validation/native-burst3d.ts';
import { NATIVE_MESH_LOD_DESCRIPTOR } from '../contracts/native-mesh-lod-descriptor.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';
import { native3dComponents } from '../resource-validation/native-render3d.ts';
import { parseNativeRenderLight } from '../resource-validation/native-render-policy.ts';
import { NATIVE_POINT_LIGHT_DESCRIPTOR } from '../contracts/native-point-light-descriptor.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../contracts/native-camera3d-descriptor.ts';
import { selectedNativeCamera } from '../resource-validation/native-camera3d-policy.ts';
import {
  selectedNativeSprite,
  selectedNativeCamera2d,
  nativeSpriteDescriptor,
} from '../resource-validation/native-sprite2d-policy.ts';
import { NATIVE_SPRITE2D_DESCRIPTOR } from '../contracts/native-sprite2d-descriptor.ts';
import { spriteAtlasPixels } from '../engine-math/sprite-atlas-pixels.ts';
import { NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR } from '../contracts/native-directional-light-descriptor.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../contracts/native-material-descriptor.ts';
import { NATIVE_SHAPE2D_DESCRIPTOR } from '../contracts/native-shape2d-descriptor.ts';
import { selectedNativeShape } from '../resource-validation/native-shape2d-policy.ts';
import {
  nativeMaterialDescriptor,
  selectedNativeMaterial,
} from '../resource-validation/native-material-policy.ts';
import {
  selectedDirectionalLight,
  NATIVE_DIRECTIONAL_LIGHT_TYPE,
} from '../resource-validation/native-directional-light-policy.ts';

export const NATIVE_SELECTED_POINT_TYPE = NATIVE_POINT_LIGHT_DESCRIPTOR.type;
export function nativePointDescriptor() {
  return structuredClone(NATIVE_POINT_LIGHT_DESCRIPTOR);
}
/** Validate local source values separately from committed world transforms. */
export function validateNativeRenderSource(
  scene: SceneDocument,
  resources: RuntimeAssetReference[],
  rendering: NativeRenderSelection,
  spriteImageSize?: (asset: RuntimeAssetReference) => readonly [number, number],
) {
  validateStreamCells(scene);
  if (rendering.version !== "native-scene-render/1")
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Missing selected renderer.",
    );
  const catalog = new Map<string, RuntimeAssetReference>(
    resources.map((r) => [r.id, r]),
  );
  validateLightProbeSelection(scene, resources, rendering);
  validateReflectionProbeSelection(scene, resources, rendering);
  validateCameraExposureSelection(scene, rendering);
  sceneExposureZones(scene);
  let dayOwners=0, nightOwners=0;
  let points = 0;
  let directional = 0;
  let primary3d = 0;
  let primary2d = 0,
    has2d = false;
  let burstCount=0, particleCount=0,waterOwners=0,waterCapacity=0;
  let terrainOwners=0,terrainCells=0;
  for (const object of scene.objects) {
    selectedLightProbes(object, catalog);
    selectedReflectionProbes(object, catalog);
    const cycle=selectedDayNight(object);
    const weather=selectedWeather(object);
    if(weather&&scene.space==='2d')throw new ProjectError('NATIVE_WEATHER_INVALID','Weather requires3D.');
    if((cycle.day||cycle.night)&&scene.space==="2d")throw new ProjectError("NATIVE_DAY_NIGHT_INVALID","Day/night requires3D.");
    dayOwners+=Number(cycle.day); nightOwners+=Number(cycle.night);
    const terrain=selectedTerrain(object);
    if(terrain){const mesh=object.components.find(c=>c.type==='render:mesh3d')!.data.mesh as string;if(!catalog.get(mesh)?.projectPath.endsWith('.glb'))throw new ProjectError('TERRAIN_MATERIAL_UNSUPPORTED','Terrain requires one opaque GLB material source.');terrainOwners++;terrainCells+=terrain.surface.columns*terrain.surface.rows;if(scene.space==='2d'||terrainOwners>16||terrainCells>65536)throw new ProjectError('TERRAIN_SURFACE_BUDGET','At most 16 surfaces / 65536 cells.');}
    selectedCameraImaging(object);selectedSpatialLighting(object);selectedEnvironmentVisibility(object);
    selectedParticleMedium(object);
    const variants=selectedMeshVariants(object,catalog),water=selectedWaterInteraction(object);
    if((variants||water)&&scene.space==='2d')throw new ProjectError('NATIVE_SCENE_INTERACTION_REQUIRES_3D','3D scene required.');
    if(water){waterOwners++;waterCapacity+=water.maxImpulses;if(waterOwners>8||waterCapacity>32)throw new ProjectError('NATIVE_WATER_INTERACTION_BUDGET','At most 8 owners / 32 records.');}
    const environment=selectedEnvironment(object,catalog);
    if(environment){if(scene.space==='2d'||!spriteImageSize)throw new ProjectError('NATIVE_ENVIRONMENT_INVALID','3D environment image admission required.');const [w,h]=spriteImageSize(environment.image);if(w<16||w>4096||h<8||h>2048)throw new ProjectError('NATIVE_ENVIRONMENT_IMAGE_DIMENSIONS','Environment image exceeds the bounded profile.');}
    const burst=selectedBurst3D(object);
    if(burst){
      burstCount++; particleCount+=burst.count * burst.maxBursts;
      if(scene.space==="2d" || burstCount>16 || particleCount>256)
        throw new ProjectError("NATIVE_BURST3D_BUDGET", "At most 16 emitters / 256 particles in a 3D or mixed scene.");
    }
    if (object.components.some(c => c.type === NATIVE_MESH_LOD_TYPE)) {
      if (scene.space === '2d') throw new ProjectError('NATIVE_MESH_LOD_INVALID', 'Static LOD requires 3D.');
      selectedNativeMeshLod(object, catalog);
    }
    const shapes = object.components.filter(
      (c) => c.type === NATIVE_SHAPE2D_DESCRIPTOR.type,
    );
    if (shapes.length > 1 || (shapes.length && scene.space === "3d"))
      throw new ProjectError(
        "NATIVE_RENDER_SHAPE_INVALID",
        "One shape per 2D/mixed object.",
      );
    for (const shape of shapes) selectedNativeShape(shape);
    const materials = object.components.filter(
      (c) => c.type === NATIVE_MATERIAL_DESCRIPTOR.type,
    );
    if (materials.length > 1 || (materials.length && scene.space === "2d"))
      throw new ProjectError(
        "NATIVE_RENDER_MATERIAL_INVALID",
        "One selected material per3D/mixed object.",
      );
    for (const material of materials) {
      const { binding, texture } = selectedNativeMaterial(material, catalog);
      if (
        (binding.alpha === "mask" ||
          binding.normalTexture ||
          binding.metallicRoughnessTexture) &&
        !object.components.some(
          (c) =>
            c.type === "render:mesh3d" &&
            typeof c.data.mesh === "string" &&
            catalog
              .get(c.data.mesh)
              ?.projectPath.toLowerCase()
              .endsWith(".glb"),
        )
      )
        throw new ProjectError(
          "NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE",
          "Mask delivery and data textures require admitted UV GLB geometry.",
        );
      for (const image of [
        texture,
        binding.normalTexture,
        binding.metallicRoughnessTexture,
      ])
        if (image) {
          if (!spriteImageSize)
            throw new ProjectError(
              "NATIVE_RENDER_MATERIAL_IMAGE_UNAVAILABLE",
              "Decoded image admission is required.",
            );
          spriteImageSize(image);
        }
    }
    const directionalComponents = object.components.filter(
      (c) => c.type === NATIVE_DIRECTIONAL_LIGHT_TYPE,
    );
    if (
      directionalComponents.length > 1 ||
      (directionalComponents.length && scene.space === "2d")
    )
      throw new ProjectError(
        "NATIVE_RENDER_LIGHT_UNSUPPORTED",
        "One directional per3D/mixed object.",
      );
    for (const component of directionalComponents) {
      selectedDirectionalLight(component, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
      if (component.enabled && object.enabled && object.visible !== false)
        directional++;
    }
    if (directional > 1)
      throw new ProjectError(
        "NATIVE_RENDER_LIGHT_BUDGET",
        "At most one directional.",
      );
    const sprites = object.components.filter(
      (c) => c.type === "render:sprite2d",
    );
    if (sprites.length > 1 || (sprites.length && scene.space === "3d"))
      throw new ProjectError(
        "NATIVE_RENDER_SPRITE_INVALID",
        "One sprite per2D/mixed object.",
      );
    for (const sprite of sprites) {
      const { asset, region } = selectedNativeSprite(sprite, catalog);
      if (!spriteImageSize)
        throw new ProjectError(
          "NATIVE_RENDER_SPRITE_IMAGE_UNAVAILABLE",
          "Decoded image admission is required.",
        );
      const [width, height] = spriteImageSize(asset);
      if (region) spriteAtlasPixels(region, width, height);
      if (sprite.enabled && object.enabled) has2d = true;
    }
    for (const camera of object.components.filter(
      (c) => c.type === "render:camera2d",
    )) {
      selectedNativeCamera2d(camera);
      if (camera.enabled && object.enabled && camera.data.primary) primary2d++;
    }
    if (
      object.enabled &&
      object.components.some((c) => c.enabled && c.type === "render:shape2d")
    )
      has2d = true;
    for (const camera of object.components.filter(
      (c) => c.type === "render:camera3d",
    )) {
      selectedNativeCamera(camera);
      if (camera.enabled && object.enabled && camera.data.primary) primary3d++;
    }
    const lights = object.components.filter(
      (c) => c.type === NATIVE_SELECTED_POINT_TYPE,
    );
    if (lights.length > 1)
      throw new ProjectError(
        "NATIVE_RENDER_LIGHT_UNSUPPORTED",
        "One point component per object.",
      );
    if (lights.length && scene.space === "2d")
      throw new ProjectError(
        "NATIVE_RENDER_LIGHT_UNSUPPORTED",
        "Point lights require a3D or mixed scene.",
      );
    for (const light of lights) {
      if (
        Object.keys(light.data).length !== 3 ||
        Object.keys(light.data).some(
          (k) => !["color", "intensity", "radius"].includes(k),
        )
      )
        throw new ProjectError(
          "NATIVE_RENDER_POLICY_INVALID",
          "Point fields must exactly match selected descriptor.",
        );
      parseNativeRenderLight(
        light.id,
        object.id,
        { ...light.data, kind: "point", ambientIntensity: 0 },
        [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      );
      if (light.enabled) points++;
    }
    if (points > 4)
      throw new ProjectError(
        "NATIVE_RENDER_LIGHT_BUDGET",
        "At most4 enabled points.",
      );
    if (scene.space !== "2d")
      native3dComponents(
        {
          ...object,
          components: object.components.filter(
            (c) =>
              c.type !== NATIVE_SELECTED_POINT_TYPE &&
              c.type !== NATIVE_MESH_LOD_TYPE && c.type !== "render:stream-cell" &&
              c.type !== BURST3D_TYPE && c.type !== 'render:particle-medium' && c.type !== 'render:mesh-variants' && c.type !== 'render:water-interaction' &&
              c.type !== 'render:reflection-probes' && c.type !== 'render:camera-exposure' && c.type !== 'render:exposure-zone' && c.type !== 'render:light-probes' && c.type !== 'render:weather' && c.type !== 'render:day-night' && c.type !== 'render:night-light' && c.type !== 'render:environment-visibility' && c.type !== 'render:spatial-lighting' && c.type !== 'render:camera-imaging' && c.type !== 'render:environment' &&
              c.type !== NATIVE_DIRECTIONAL_LIGHT_TYPE &&
              (scene.space !== "mixed" ||
                ![
                  "render:shape2d",
                  "render:camera2d",
                  "render:sprite2d",
                ].includes(c.type)),
          ),
        },
        catalog,
      );
  }
  if(dayOwners>1||(nightOwners>0&&dayOwners!==1))throw new ProjectError("NATIVE_DAY_NIGHT_OWNER_REQUIRED","Night lights require one day/night owner.");
  if (scene.space !== "2d" && primary3d !== 1)
    throw new ProjectError(
      "NATIVE_RENDER_CAMERA_INVALID",
      "Exactly one enabled primary3D camera is required.",
    );
  if ((scene.space === "2d" || has2d) && primary2d !== 1)
    throw new ProjectError(
      "NATIVE_RENDER_CAMERA_INVALID",
      "Exactly one enabled primary2D camera is required.",
    );
}
/** Final schema upgrade after existing UI binding installation. */
export function installNativeRenderSchema(
  registry: Record<string, unknown>,
  components: Array<[unknown, { component_type: string; value?: unknown }]>,
  resources: RuntimeAssetReference[] = [],
  selectedMobileLods = false,
) {
  if (
    !["native-registry/2", "native-registry/3"].includes(
      String(registry.schemaVersion),
    ) ||
    !Array.isArray(registry.components)
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected rendering needs the admitted object registry.",
    );
  for(const d of [MESH_VARIANTS_DESCRIPTOR,WATER_INTERACTION_DESCRIPTOR]){const row=(registry.components as Array<{type:string;fields:unknown}>).find(c=>c.type===d.type);if((components.some(([,c])=>c.component_type===d.type)&&!row)||(row&&JSON.stringify(row.fields)!==JSON.stringify(d.fields)))throw new ProjectError('NATIVE_SCENE_INTERACTION_REGISTRY_INVALID','Exact versioned descriptor required.');}
  for (const descriptor of [NATIVE_REFLECTION_PROBES_DESCRIPTOR, NATIVE_CAMERA_EXPOSURE_DESCRIPTOR, NATIVE_EXPOSURE_ZONE_DESCRIPTOR]) {
    const row=(registry.components as Array<{type:string;fields:unknown}>).find(c=>c.type===descriptor.type);
    if ((components.some(([,c])=>c.component_type===descriptor.type)&&!row)||(row&&JSON.stringify(row.fields)!==JSON.stringify(descriptor.fields))) throw new ProjectError('NATIVE_RENDER_REGISTRY_INVALID','Exact versioned reflection/exposure descriptor required.');
    if (row && descriptor.type==='render:reflection-probes') {
      const ids=resources.filter(r=>r.kind==='reflection-probes').map(r=>r.id).sort();
      if(ids.length>64) throw new ProjectError('NATIVE_REFLECTION_PROBES_CATALOG_BUDGET','At most 64 reflection resource IDs.');
      row.fields=structuredClone(descriptor.fields).map(field=>field.name==='resource'?{...field,constraints:{...('constraints' in field?field.constraints:{}),resourceCatalog:ids}}:field);
    }
  }
  const probes=(registry.components as Array<{type:string;fields:unknown}>).find(c=>c.type==='render:light-probes');
  if ((components.some(([,c])=>c.component_type==='render:light-probes')&&!probes) || (probes&&JSON.stringify(probes.fields)!==JSON.stringify(NATIVE_LIGHT_PROBES_DESCRIPTOR.fields)))
    throw new ProjectError('NATIVE_LIGHT_PROBES_REGISTRY_INVALID','Exact engine light probe descriptor required.');
  const medium=(registry.components as Array<{type:string;fields:unknown}>).find(c=>c.type==='render:particle-medium');
  if((components.some(([,c])=>c.component_type==='render:particle-medium') && !medium) || (medium && JSON.stringify(medium.fields)!==JSON.stringify(NATIVE_PARTICLE_MEDIUM_DESCRIPTOR.fields))) throw new ProjectError('NATIVE_PARTICLE_MEDIUM_REGISTRY_INVALID','Exact engine medium descriptor required.');
  const burst=(registry.components as Array<{type:string;fields:unknown}>).find(c=>c.type===BURST3D_TYPE);
  if((components.some(([,c])=>c.component_type===BURST3D_TYPE) && !burst)
      || (burst && JSON.stringify(burst.fields)!==JSON.stringify(NATIVE_BURST3D_DESCRIPTOR.fields)))
    throw new ProjectError("NATIVE_BURST3D_DESCRIPTOR_INVALID", "Exact engine burst descriptor required.");
  const declared = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === NATIVE_SELECTED_POINT_TYPE);
  const shape = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === NATIVE_SHAPE2D_DESCRIPTOR.type);
  if (
    (components.some(
      ([, c]) => c.component_type === NATIVE_SHAPE2D_DESCRIPTOR.type,
    ) &&
      !shape) ||
    (shape &&
      JSON.stringify(shape.fields) !==
        JSON.stringify(NATIVE_SHAPE2D_DESCRIPTOR.fields))
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected shape requires the exact engine descriptor.",
    );
  const material = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === NATIVE_MATERIAL_DESCRIPTOR.type);
  if (
    (components.some(
      ([, c]) => c.component_type === NATIVE_MATERIAL_DESCRIPTOR.type,
    ) &&
      !material) ||
    (material &&
      JSON.stringify(material.fields) !==
        JSON.stringify(NATIVE_MATERIAL_DESCRIPTOR.fields))
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected material requires exact engine descriptor.",
    );
  if (material) material.fields = nativeMaterialDescriptor(resources).fields;
  const directional = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === NATIVE_DIRECTIONAL_LIGHT_TYPE);
  if (
    (components.some(
      ([, c]) => c.component_type === NATIVE_DIRECTIONAL_LIGHT_TYPE,
    ) &&
      !directional) ||
    (directional &&
      JSON.stringify(directional.fields) !==
        JSON.stringify(NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR.fields))
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected directional requires its exact engine descriptor.",
    );
  const sprite = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === "render:sprite2d");
  if (sprite) {
    const canonical = NATIVE_SPRITE2D_DESCRIPTOR;
    if (JSON.stringify(sprite.fields) !== JSON.stringify(canonical.fields))
      throw new ProjectError(
        "NATIVE_RENDER_SELECTION_INVALID",
        "Sprite schema differs from engine contract.",
      );
    sprite.fields = nativeSpriteDescriptor(resources).fields;
  }
  if (
    components.some(
      ([, c]) => c.component_type === NATIVE_SELECTED_POINT_TYPE,
    ) &&
    !declared
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Point light builtin must be explicitly requested.",
    );
  if (
    declared &&
    JSON.stringify(declared.fields) !==
      JSON.stringify(NATIVE_POINT_LIGHT_DESCRIPTOR.fields)
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected point schema differs from engine contract.",
    );
  const camera = (
    registry.components as Array<{ type: string; fields: unknown }>
  ).find((c) => c.type === "render:camera3d");
  if (
    camera &&
    JSON.stringify(camera.fields) !==
      JSON.stringify(NATIVE_CAMERA3D_DESCRIPTOR.fields)
  )
    throw new ProjectError(
      "NATIVE_RENDER_SELECTION_INVALID",
      "Selected camera schema differs from engine contract.",
    );
  const lod = (registry.components as Array<{ type: string; fields: unknown }>).find(c => c.type === NATIVE_MESH_LOD_TYPE);
  if (lod) {
    if (JSON.stringify(lod.fields) !== JSON.stringify(NATIVE_MESH_LOD_DESCRIPTOR.fields))
      throw new ProjectError('NATIVE_MESH_LOD_INVALID', 'LOD descriptor differs from installed contract.');
    const bound = new Set(components.filter(([,c])=>c.component_type===NATIVE_MESH_LOD_TYPE)
      .map(([,c])=>(c.value as {farMesh?:string}|undefined)?.farMesh));
    const candidates = selectedMobileLods ? resources.filter(r=>bound.has(r.id)) : resources;
    if(selectedMobileLods && (bound.size>64 || candidates.length!==bound.size))
      throw new ProjectError('NATIVE_MESH_LOD_INVALID','Mobile static LOD needs up to 64 declared far meshes per scene.');
    lod.fields = nativeMeshLodDescriptor(candidates).fields;
  }
  return { ...registry, schemaVersion: "native-registry/4" };
}
