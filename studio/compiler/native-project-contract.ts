import { NATIVE_REFLECTION_PROBES_DESCRIPTOR } from '../contracts/native-reflection-probes.ts';
import { NATIVE_CAMERA_EXPOSURE_DESCRIPTOR, NATIVE_EXPOSURE_ZONE_DESCRIPTOR } from '../contracts/native-camera-exposure.ts';
import {DAY_NIGHT_DESCRIPTOR,NIGHT_LIGHT_DESCRIPTOR} from "../contracts/native-day-night.ts";
import { NATIVE_LIGHT_PROBES_DESCRIPTOR } from '../contracts/native-light-probes.ts';
import {WEATHER_DESCRIPTOR} from '../contracts/native-weather.ts';
import {NATIVE_ENVIRONMENT_VISIBILITY_DESCRIPTOR} from '../contracts/native-environment-visibility.ts';
import {STREAM_CELL_DESCRIPTOR} from '../contracts/native-stream-cell.ts';
import {MESH_VARIANTS_DESCRIPTOR,WATER_INTERACTION_DESCRIPTOR} from '../contracts/native-scene-interaction.ts';
import {TERRAIN_DESCRIPTOR} from '../contracts/native-terrain.ts';
import {NATIVE_PARTICLE_MEDIUM_DESCRIPTOR} from '../contracts/native-particle-medium.ts';
import {NATIVE_ENVIRONMENT_DESCRIPTOR} from '../contracts/native-environment.ts';
import { NATIVE_BURST3D_DESCRIPTOR } from '../contracts/native-burst3d.ts';
import {NATIVE_SPATIAL_LIGHTING_DESCRIPTOR} from '../contracts/native-spatial-lighting.ts';
import {NATIVE_CAMERA_IMAGING_DESCRIPTOR} from '../contracts/native-camera-imaging.ts';
import { builtinComponentCapabilities } from "../contracts/component-definitions.ts";
import { ProjectError } from "../contracts/project.ts";
import { nativeBuiltinTypes } from "./native-runtime-selection.ts";
import type { NativeScenePhysics } from "./native-scene-physics.ts";
import {
  nativePointDescriptor,
  NATIVE_SELECTED_POINT_TYPE,
} from "./native-render-source.ts";
import { NATIVE_CAMERA3D_DESCRIPTOR } from "../contracts/native-camera3d-descriptor.ts";
import { NATIVE_SPRITE2D_DESCRIPTOR } from "../contracts/native-sprite2d-descriptor.ts";
import { NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR } from "../contracts/native-directional-light-descriptor.ts";
import { NATIVE_MATERIAL_DESCRIPTOR } from "../contracts/native-material-descriptor.ts";
import { NATIVE_SHAPE2D_DESCRIPTOR } from "../contracts/native-shape2d-descriptor.ts";
import { NATIVE_MESH_LOD_DESCRIPTOR } from "../contracts/native-mesh-lod-descriptor.ts";
export { usesNativeRuntime } from "./native-runtime-selection.ts";

export function nativeBuiltinComponents(
  request: unknown,
  version?: string,
  physics?: NativeScenePhysics,
) {
  const supported = new Set(nativeBuiltinTypes(version, physics));
  if (
    !Array.isArray(request) ||
    new Set(request).size !== request.length ||
    request.some((t) => typeof t !== "string" || !supported.has(t))
  )
    throw new ProjectError(
      "NATIVE_BUILTIN_UNSUPPORTED",
      "Invalid, duplicate or unimplemented builtin component.",
    );
  const registered = builtinComponentCapabilities(["core", "2d", "3d"]).flatMap(
    (c) => c.components,
  );
  return request.map((type) => {
    if(type==='render:reflection-probes')return structuredClone(NATIVE_REFLECTION_PROBES_DESCRIPTOR);
    if(type==='render:camera-exposure')return structuredClone(NATIVE_CAMERA_EXPOSURE_DESCRIPTOR);
    if(type==='render:exposure-zone')return structuredClone(NATIVE_EXPOSURE_ZONE_DESCRIPTOR);
    if(type==='render:light-probes')return structuredClone(NATIVE_LIGHT_PROBES_DESCRIPTOR);
    if(type==='render:day-night')return structuredClone(DAY_NIGHT_DESCRIPTOR);
    if(type==='render:weather')return structuredClone(WEATHER_DESCRIPTOR);
    if(type==='render:night-light')return structuredClone(NIGHT_LIGHT_DESCRIPTOR);
    if(type==='render:stream-cell')return structuredClone(STREAM_CELL_DESCRIPTOR);
    if(type==='terrain:surface')return structuredClone(TERRAIN_DESCRIPTOR);
    if(type==='render:mesh-variants')return structuredClone(MESH_VARIANTS_DESCRIPTOR);
    if(type==='render:water-interaction')return structuredClone(WATER_INTERACTION_DESCRIPTOR);
    if(type==='render:particle-medium')return structuredClone(NATIVE_PARTICLE_MEDIUM_DESCRIPTOR);
    if(type==='render:environment')return structuredClone(NATIVE_ENVIRONMENT_DESCRIPTOR);
    if(type==='render:environment-visibility')return structuredClone(NATIVE_ENVIRONMENT_VISIBILITY_DESCRIPTOR);
    if(type==='render:spatial-lighting')return structuredClone(NATIVE_SPATIAL_LIGHTING_DESCRIPTOR);
    if(type==='render:camera-imaging')return structuredClone(NATIVE_CAMERA_IMAGING_DESCRIPTOR);
    if (type === 'render:burst3d') return structuredClone(NATIVE_BURST3D_DESCRIPTOR);
    if (type === 'render:mesh-lod') return structuredClone(NATIVE_MESH_LOD_DESCRIPTOR);
    if (type === "render:shape2d" && (version === "game-project/9" || version === "game-project/10"))
      return structuredClone(NATIVE_SHAPE2D_DESCRIPTOR);
    if (type === "render:material" && (version === "game-project/9" || version === "game-project/10"))
      return structuredClone(NATIVE_MATERIAL_DESCRIPTOR);
    if (type === "render:directional-light" && (version === "game-project/9" || version === "game-project/10"))
      return structuredClone(NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR);
    if (type === NATIVE_SELECTED_POINT_TYPE && (version === "game-project/9" || version === "game-project/10"))
      return nativePointDescriptor();
    if (type === "render:camera3d" && (version === "game-project/9" || version === "game-project/10"))
      return structuredClone(NATIVE_CAMERA3D_DESCRIPTOR);
    if (type === "render:sprite2d" && (version === "game-project/9" || version === "game-project/10"))
      return structuredClone(NATIVE_SPRITE2D_DESCRIPTOR);
    const descriptor = registered.find((c) => c.type === type)!;
    return {
      type: descriptor.type,
      label: descriptor.label,
      fields: descriptor.fields.map(({ name, type, default: value }) => ({
        name,
        type,
        default: value,
      })),
    };
  });
}
