import nativeReflectionProbes from '../../schemas/native-reflection-probes-component.json' with { type: 'json' };
import nativeCameraExposure from '../../schemas/native-camera-exposure-component.json' with { type: 'json' };
import nativeExposureZone from '../../schemas/native-exposure-zone-component.json' with { type: 'json' };
import nativeDayNight from "../../schemas/native-day-night-component.json" with {type:"json"};
import nativeWeather from "../../schemas/native-weather-component.json" with {type:"json"};
import nativeNightLight from "../../schemas/native-night-light-component.json" with {type:"json"};
import nativeAudioVoice from '../../schemas/native-audio-voice-component.json' with { type: 'json' };
import nativeAudioBus from '../../schemas/native-audio-bus-component.json' with { type: 'json' };
import nativeAudioListener from '../../schemas/native-audio-listener-component.json' with { type: 'json' };
import nativeAudioEmitter from '../../schemas/native-audio-emitter-component.json' with { type: 'json' };
import nativeUiState from '../../schemas/native-ui-state-component.json' with { type: 'json' };
import nativeAnimationClock from '../../schemas/native-animation-clock-component.json' with { type: 'json' };
import nativeMeshLod from '../../schemas/native-mesh-lod-component.json' with { type: 'json' };
import nativeStreamCell from '../../schemas/native-stream-cell-component.json' with { type: 'json' };
import nativeTerrain from '../../schemas/native-terrain-component.json' with { type: 'json' };
/** Authoring metadata for existing native-registry rules. Runtime admission
 * separately validates rule/type compatibility, defaults and resource membership. */
export type ComponentFieldConstraints = {
  minimum?: number;
  maximum?: number;
  gpuFinite?: boolean;
  positiveNormal?: boolean;
  nonzeroVector?: boolean;
  opaqueColor?: boolean;
  rgbaColor?: boolean;
  enum?: string[];
  resourceCatalog?: string[];
};
export type ComponentField = {
  /** Machine-readable authoring unit; never infer units from magnitude. */
  unit?: 'degrees';
  name: string;
  type:
    'number' | 'string' | 'boolean' | 'vec2' | 'vec3' | 'color' | 'resource';
  default: unknown;
  constraints?: ComponentFieldConstraints;
};
export type BuiltinComponentDefinition = {
  type: string;
  label: string;
  capability: 'core' | '2d' | '3d' | 'ui';
  fields: ComponentField[];
  inspectorEditor?: string;
};
export const builtinComponentDefinitions: Record<
  'core' | '2d' | '3d' | 'ui',
  BuiltinComponentDefinition[]
> = {
  core: [
    ...[nativeAudioBus, nativeAudioListener, nativeAudioEmitter].map((schema) => ({
      type: schema.type,
      label: schema.label,
      capability: 'core' as const,
      fields: structuredClone(schema.fields) as ComponentField[],
    })),
    {
      type: nativeAnimationClock.type,
      label: nativeAnimationClock.label,
      capability: 'core',
      fields: structuredClone(nativeAnimationClock.fields) as ComponentField[],
    },
    {
      type: nativeAudioVoice.type,
      label: nativeAudioVoice.label,
      capability: 'core',
      fields: structuredClone(nativeAudioVoice.fields) as ComponentField[],
    },
    {
      type: 'core:metadata',
      label: 'Metadata',
      capability: 'core',
      fields: [{ name: 'tags', type: 'string', default: '' }],
    },
    {
      type: 'core:script',
      label: 'Script Behavior',
      capability: 'core',
      fields: [
        { name: 'path', type: 'resource', default: '' },
        { name: 'enabled', type: 'boolean', default: true },
      ],
    },
    {
      type: 'core:prefab-instance',
      label: 'Prefab Instance',
      capability: 'core',
      fields: [
        { name: 'path', type: 'resource', default: '' },
        { name: 'sourceObjectId', type: 'string', default: '' },
      ],
    },
    {
      type: 'audio:source',
      label: 'Audio Source',
      capability: 'core',
      fields: [
        { name: 'clip', type: 'resource', default: '' },
        { name: 'busId', type: 'string', default: 'audio:bus/master' },
        { name: 'volume', type: 'number', default: 1 },
        { name: 'loop', type: 'boolean', default: false },
        { name: 'autoplay', type: 'boolean', default: false },
      ],
    },
  ],
  '2d': [
    {
      type: 'core:transform2d',
      label: 'Transform 2D',
      capability: '2d',
      fields: [
        { name: 'position', type: 'vec2', default: { x: 0, y: 0 } },
        { name: 'rotation', type: 'number', default: 0, unit: 'degrees' },
        { name: 'scale', type: 'vec2', default: { x: 1, y: 1 } },
      ],
    },
    {
      type: 'render:camera2d',
      label: 'Camera 2D',
      capability: '2d',
      fields: [
        { name: 'zoom', type: 'number', default: 1 },
        { name: 'primary', type: 'boolean', default: true },
        { name: 'clearColor', type: 'color', default: '#08121f' },
      ],
    },
    {
      type: 'render:shape2d',
      label: 'Shape 2D',
      capability: '2d',
      fields: [
        { name: 'shape', type: 'string', default: 'rectangle' },
        { name: 'size', type: 'vec2', default: { x: 1, y: 1 } },
        { name: 'color', type: 'color', default: '#49cddd' },
        { name: 'layer', type: 'number', default: 0 },
      ],
    },
    {
      type: 'render:sprite2d',
      label: 'Sprite 2D',
      capability: '2d',
      fields: [
        { name: 'texture', type: 'resource', default: '' },
        { name: 'size', type: 'vec2', default: { x: 1, y: 1 } },
        { name: 'pivot', type: 'vec2', default: { x: 0.5, y: 0.5 } },
        { name: 'tint', type: 'color', default: '#ffffff' },
        { name: 'filter', type: 'string', default: 'linear' },
        { name: 'layer', type: 'number', default: 0 },
        { name: 'atlasRegion', type: 'string', default: '' },
      ],
    },
    {
      type: 'render:text2d',
      label: 'Text 2D',
      capability: '2d',
      fields: [
        { name: 'text', type: 'string', default: 'TEXT' },
        { name: 'fontSize', type: 'number', default: 1 },
        { name: 'color', type: 'color', default: '#ffffff' },
        { name: 'align', type: 'string', default: 'left' },
      ],
    },
    {
      type: 'physics:collider2d',
      label: 'Collider 2D',
      capability: '2d',
      fields: [
        { name: 'shape', type: 'string', default: 'box' },
        { name: 'isTrigger', type: 'boolean', default: false },
        { name: 'size', type: 'vec2', default: { x: 1, y: 1 } },
        { name: 'offset', type: 'vec2', default: { x: 0, y: 0 } },
        { name: 'layer', type: 'string', default: 'default' },
      ],
    },
    {
      type: 'physics:rigidbody2d',
      label: 'Rigid Body 2D',
      capability: '2d',
      fields: [
        { name: 'bodyType', type: 'string', default: 'dynamic' },
        { name: 'velocity', type: 'vec2', default: { x: 0, y: 0 } },
        { name: 'gravityScale', type: 'number', default: 0 },
        { name: 'mass', type: 'number', default: 1 },
        { name: 'linearDamping', type: 'number', default: 0 },
      ],
    },
  ],
  '3d': [
    ...[nativeReflectionProbes,nativeCameraExposure,nativeExposureZone].map(schema=>({type:schema.type,label:schema.label,capability:'3d' as const,fields:structuredClone(schema.fields) as ComponentField[]})),
    ...[nativeDayNight,nativeNightLight,nativeWeather].map(schema=>({type:schema.type,label:schema.label,capability:"3d" as const,fields:structuredClone(schema.fields) as ComponentField[]})),
    {type:nativeTerrain.type,label:nativeTerrain.label,capability:'3d',fields:structuredClone(nativeTerrain.fields) as ComponentField[]},
    {
      type: 'core:transform3d',
      label: 'Transform 3D',
      capability: '3d',
      fields: [
        { name: 'position', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'rotation', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'scale', type: 'vec3', default: { x: 1, y: 1, z: 1 } },
      ],
    },
    {
      type: 'spatial:bounds3d',
      label: 'Spatial Bounds 3D',
      capability: '3d',
      fields: [
        { name: 'min', type: 'vec3', default: { x: -1, y: -1, z: -1 } },
        { name: 'max', type: 'vec3', default: { x: 1, y: 1, z: 1 } },
        { name: 'layers', type: 'number', default: 1 },
      ],
    },
    {
      type: 'render:camera3d',
      label: 'Camera 3D',
      capability: '3d',
      fields: [
        { name: 'fieldOfView', type: 'number', default: 60 },
        { name: 'primary', type: 'boolean', default: true },
        { name: 'near', type: 'number', default: 0.1 },
        { name: 'far', type: 'number', default: 1000 },
        { name: 'clearColor', type: 'color', default: '#08121f' },
      ],
    },
    {
      type: 'render:mesh3d',
      label: 'Primitive Mesh',
      capability: '3d',
      fields: [
        { name: 'primitive', type: 'string', default: 'cube' },
        { name: 'mesh', type: 'resource', default: '' },
        { name: 'material', type: 'resource', default: '' },
      ],
    },
    {
      type: nativeStreamCell.type,
      label: nativeStreamCell.label,
      capability: '3d',
      fields: structuredClone(nativeStreamCell.fields) as ComponentField[],
    },
    {
      type: nativeMeshLod.type,
      label: nativeMeshLod.label,
      capability: '3d',
      fields: structuredClone(nativeMeshLod.fields) as ComponentField[],
    },
    {
      type: 'render:material',
      label: 'Material',
      capability: '3d',
      fields: [
        { name: 'color', type: 'color', default: '#49cddd' },
        { name: 'roughness', type: 'number', default: 0.7 },
        { name: 'texture', type: 'resource', default: '' },
      ],
    },
    {
      type: 'render:directional-light',
      label: 'Directional Light',
      capability: '3d',
      fields: [
        { name: 'color', type: 'color', default: '#ffffff' },
        { name: 'intensity', type: 'number', default: 1 },
      ],
    },
    {
      type: 'physics:collider3d',
      label: 'Collider 3D',
      capability: '3d',
      fields: [
        { name: 'shape', type: 'string', default: 'box' },
        { name: 'isTrigger', type: 'boolean', default: false },
        { name: 'size', type: 'vec3', default: { x: 1, y: 1, z: 1 } },
        { name: 'offset', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'layer', type: 'string', default: 'default' },
      ],
    },
    {
      type: 'physics:rigidbody3d',
      label: 'Rigid Body 3D',
      capability: '3d',
      fields: [
        { name: 'bodyType', type: 'string', default: 'dynamic' },
        { name: 'velocity', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'gravityScale', type: 'number', default: 0 },
        { name: 'mass', type: 'number', default: 1 },
        { name: 'linearDamping', type: 'number', default: 0 },
      ],
    },
  ],
  ui: [
    {
      type: nativeUiState.type,
      label: nativeUiState.label,
      capability: 'ui',
      fields: structuredClone(nativeUiState.fields) as ComponentField[],
    },
    {
      type: 'core:ui-transform',
      label: 'UI Transform',
      capability: 'ui',
      fields: [
        { name: 'anchor', type: 'vec2', default: { x: 0.5, y: 0.5 } },
        { name: 'size', type: 'vec2', default: { x: 100, y: 40 } },
      ],
    },
    {
      type: 'ui:text',
      label: 'UI Text',
      capability: 'ui',
      fields: [
        { name: 'text', type: 'string', default: 'TEXT' },
        { name: 'fontSize', type: 'number', default: 24 },
        { name: 'color', type: 'color', default: '#ffffff' },
        { name: 'align', type: 'string', default: 'left' },
      ],
    },
    {
      type: 'ui:image',
      label: 'UI Image',
      capability: 'ui',
      fields: [
        { name: 'texture', type: 'resource', default: '' },
        { name: 'tint', type: 'color', default: '#ffffff' },
        { name: 'filter', type: 'string', default: 'linear' },
        { name: 'atlasRegion', type: 'string', default: '' },
      ],
    },
    {
      type: 'ui:button',
      label: 'UI Button',
      capability: 'ui',
      fields: [
        { name: 'label', type: 'string', default: 'Button' },
        { name: 'action', type: 'string', default: 'ui-action' },
        { name: 'backgroundColor', type: 'color', default: '#16344d' },
        { name: 'textColor', type: 'color', default: '#ffffff' },
        { name: 'fontSize', type: 'number', default: 24 },
        { name: 'disabled', type: 'boolean', default: false },
      ],
    },
  ],
};

export function builtinComponentCapabilities(enabled: string[]) {
  const wanted = new Set([
    'core',
    ...enabled.filter((id) => ['2d', '3d', 'ui'].includes(id)),
  ]);
  return Object.entries(builtinComponentDefinitions)
    .filter(([id]) => wanted.has(id))
    .map(([id, components]) => ({
      id,
      components: structuredClone(components),
    }));
}
