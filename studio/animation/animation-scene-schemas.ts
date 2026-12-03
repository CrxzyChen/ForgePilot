import { ANIMATION_BONE_LOD_BINDING_SCHEMA } from '../resource-validation/animation-bone-lod-binding.ts';
import rootMotionSchema from '../../schemas/animation-root-motion-binding.schema.json' with { type: 'json' };
import { ANIMATION_LOD_BINDING_SCHEMA } from '../resource-validation/animation-lod-binding.ts';
import { ANIMATION_RETARGET_BINDING_SCHEMA } from './animation-retarget-binding-schema.ts';
import { ANIMATION_CONSTRAINT_BINDING_SCHEMA } from './animation-constraint-binding-schema.ts';
import { ANIMATION_MORPH_BINDING_SCHEMA } from '../resource-validation/animation-morph-binding.ts';
import { ANIMATION_MORPH_RETARGET_BINDING_SCHEMA } from '../resource-validation/animation-morph-retarget-binding.ts';
import { ANIMATION_SOCKET_BINDING_SCHEMA } from './animation-socket-binding-schema.ts';
import eventBindingSchema from '../../schemas/animation-event-binding.schema.json' with { type: 'json' };
import instanceSchema from '../../schemas/animation-instance.schema.json' with { type: 'json' };
import machineStateSchema from '../../schemas/animation-machine-state.schema.json' with { type: 'json' };
// Tool schemas are embedded in larger documents; keep references local and avoid
// duplicate schema IDs when both binding versions appear in the same command.
const inlineSchema = (
  schema: unknown,
): import('../contracts/commands/json.ts').JsonSchemaDocument =>
  JSON.parse(
    JSON.stringify(schema, (key, value) => {
      if (key === '$id' || key === '$schema' || key === '$defs')
        return undefined;
      if (value?.$ref === '#/$defs/instance') return instanceSchema;
      return value;
    }),
  );
const playbackSchema = inlineSchema(instanceSchema);
const bindingProperties = {
  descriptorPath: { type: 'string' },
  sourcePath: { type: 'string' },
  skinId: { type: 'string' },
  state: playbackSchema,
};
/** Shared MCP and animation.describe schemas; runtime resource checks remain in the registry. */
export const SCENE_ANIMATION_CONTROL_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  tick: { type: 'integer', minimum: 0, maximum: 9007199254740991 },
  control: {
    oneOf: [
      {
        type: 'object',
        additionalProperties: false,
        required: ['kind'],
        properties: { kind: { enum: ['play', 'pause'] } },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'positionTick'],
        properties: {
          kind: { const: 'seek' },
          positionTick: {
            type: 'number',
            minimum: 0,
            maximum: 9007199254740991,
          },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'numerator', 'denominator'],
        properties: {
          kind: { const: 'speed' },
          numerator: { type: 'integer', minimum: 0, maximum: 16000 },
          denominator: { type: 'integer', minimum: 1, maximum: 1000 },
        },
      },
    ],
  },
};
export const SCENE_MESH_ANIMATION_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  animation: {
    oneOf: [
      {
        type: 'object',
        additionalProperties: false,
        required: [
          'schemaVersion',
          'descriptorPath',
          'sourcePath',
          'meshBindingId',
          'machine',
        ],
        properties: {
          schemaVersion: { const: '1.7.0' },
          descriptorPath: { type: 'null' },
          sourcePath: {
            type: 'string',
            maxLength: 240,
            pattern: '^animations/[a-zA-Z0-9_./-]+\\.animation\\.json$',
          },
          meshBindingId: {
            type: 'string',
            maxLength: 160,
            pattern: '^mesh-binding:[a-z0-9][a-z0-9_./-]*$',
          },
          machine: {
            type: 'object',
            additionalProperties: false,
            required: ['path', 'sourceHash', 'machineHash', 'state'],
            properties: {
              path: {
                type: 'string',
                maxLength: 240,
                pattern:
                  '^animations/machines/[a-z0-9][a-z0-9_-]*\\.machine\\.json$',
              },
              sourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              machineHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              state: inlineSchema(machineStateSchema),
            },
          },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: [
          'schemaVersion',
          'descriptorPath',
          'sourcePath',
          'meshBindingId',
          'state',
        ],
        properties: {
          schemaVersion: { const: '1.5.0' },
          descriptorPath: { type: 'null' },
          sourcePath: {
            type: 'string',
            maxLength: 240,
            pattern: '^animations/[a-zA-Z0-9_./-]+\\.animation\\.json$',
          },
          meshBindingId: {
            type: 'string',
            maxLength: 160,
            pattern: '^mesh-binding:[a-z0-9][a-z0-9_./-]*$',
          },
          state: playbackSchema,
        },
      },
      {
        ...ANIMATION_RETARGET_BINDING_SCHEMA,
        properties: {
          ...ANIMATION_RETARGET_BINDING_SCHEMA.properties,
          state: playbackSchema,
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: ['schemaVersion', ...Object.keys(bindingProperties)],
        properties: {
          ...bindingProperties,
          schemaVersion: { const: '1.3.0' },
          descriptorPath: { type: 'null' },
        },
      },
      {
        type: 'object',
        required: [
          'schemaVersion',
          'descriptorPath',
          'sourcePath',
          'skinId',
          'state',
        ],
        additionalProperties: false,
        properties: {
          schemaVersion: { const: '1.0.0' },
          ...bindingProperties,
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: [
          'schemaVersion',
          ...Object.keys(bindingProperties),
          'machine',
        ],
        properties: {
          schemaVersion: { const: '1.1.0' },
          ...bindingProperties,
          machine: {
            type: 'object',
            additionalProperties: false,
            required: ['path', 'checkpoint'],
            properties: {
              path: {
                type: 'string',
                pattern:
                  '^animations/machines/[a-z0-9][a-z0-9_-]*\\.machine\\.json$',
                maxLength: 240,
              },
              checkpoint: {
                type: 'object',
                additionalProperties: false,
                required: ['sourceHash', 'machineHash', 'state'],
                properties: {
                  sourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
                  machineHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
                  state: inlineSchema(machineStateSchema),
                },
              },
            },
          },
        },
      },
      ...(['1.2.0', '1.6.0'] as const).map((version) => ({
        type: 'object',
        additionalProperties: false,
        required: [
          'schemaVersion',
          'descriptorPath',
          'sourcePath',
          version === '1.6.0' ? 'meshBindingId' : 'skinId',
          'layerStack',
        ],
        properties: {
          schemaVersion: { const: version },
          descriptorPath:
            version === '1.6.0'
              ? { type: 'null' }
              : bindingProperties.descriptorPath,
          sourcePath: bindingProperties.sourcePath,
          ...(version === '1.6.0'
            ? {
                meshBindingId: {
                  type: 'string',
                  maxLength: 160,
                  pattern: '^mesh-binding:[a-z0-9][a-z0-9_./-]*$',
                },
              }
            : { skinId: bindingProperties.skinId }),
          layerStack: {
            type: 'object',
            additionalProperties: false,
            required: ['path', 'sourceHash', 'stackHash', 'state'],
            properties: {
              path: {
                type: 'string',
                pattern:
                  '^animations/layers/[a-z0-9][a-z0-9_-]*\\.layers\\.json$',
                maxLength: 240,
              },
              sourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              stackHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              state: {
                type: 'object',
                additionalProperties: false,
                required: [
                  'schemaVersion',
                  'instanceId',
                  'stackId',
                  'tick',
                  'parameters',
                  'playbacks',
                ],
                properties: {
                  schemaVersion: { const: '1.0.0' },
                  instanceId: {
                    type: 'string',
                    pattern: '^animation-instance:[a-z0-9][a-z0-9_./-]*$',
                    maxLength: 160,
                  },
                  stackId: {
                    type: 'string',
                    pattern: '^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$',
                    maxLength: 160,
                  },
                  tick: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 9007199254740991,
                  },
                  parameters: {
                    type: 'object',
                    maxProperties: 128,
                    propertyNames: {
                      pattern: '^[a-z][a-z0-9_-]*$',
                      maxLength: 80,
                    },
                    additionalProperties: { type: 'number' },
                  },
                  playbacks: {
                    type: 'object',
                    minProperties: 1,
                    maxProperties: 256,
                    additionalProperties: playbackSchema,
                  },
                },
              },
            },
          },
        },
      })),
      { type: 'null' },
    ],
  },
};
export const SCENE_MESH_SOCKET_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  socketBinding: { oneOf: [ANIMATION_SOCKET_BINDING_SCHEMA, { type: 'null' }] },
};
export const SCENE_MESH_ROOT_MOTION_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  rootMotion: { oneOf: [rootMotionSchema, { type: 'null' }] },
};
export const SCENE_MESH_CONSTRAINTS_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  constraints: {
    oneOf: [ANIMATION_CONSTRAINT_BINDING_SCHEMA, { type: 'null' }],
  },
};
export const SCENE_MESH_EVENTS_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  eventBinding: { oneOf: [eventBindingSchema, { type: 'null' }] },
};
export const SCENE_MESH_MORPH_PROPERTIES = {
  morph: {
    oneOf: [
      ANIMATION_MORPH_BINDING_SCHEMA,
      ANIMATION_MORPH_RETARGET_BINDING_SCHEMA,
      { type: 'null' },
    ],
  },
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
};
export const SCENE_MESH_BONE_LOD_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  boneLod: { oneOf: [ANIMATION_BONE_LOD_BINDING_SCHEMA, { type: 'null' }] },
};
export const SCENE_MESH_LOD_PROPERTIES = {
  scene: { type: 'string' },
  objectId: { type: 'string' },
  componentId: { type: 'string' },
  animationLod: { oneOf: [ANIMATION_LOD_BINDING_SCHEMA, { type: 'null' }] },
};
export const SCENE_MESH_LOD_BATCH_PROPERTIES = {
  scene: { type: 'string' },
  changes: {
    type: 'array',
    minItems: 1,
    maxItems: 4096,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['objectId', 'componentId', 'animationLod'],
      properties: {
        objectId: { type: 'string' },
        componentId: { type: 'string' },
        animationLod: SCENE_MESH_LOD_PROPERTIES.animationLod,
      },
    },
  },
};
export const SCENE_MESH_BONE_LOD_BATCH_PROPERTIES = {
  scene: { type: 'string' },
  changes: {
    type: 'array',
    minItems: 1,
    maxItems: 4096,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['objectId', 'componentId', 'boneLod'],
      properties: {
        objectId: { type: 'string' },
        componentId: { type: 'string' },
        boneLod: SCENE_MESH_BONE_LOD_PROPERTIES.boneLod,
      },
    },
  },
};
export const ANIMATION_SCENE_COMMAND_SCHEMAS: Record<
  string,
  {
    type: string;
    properties: Record<
      string,
      import('../contracts/commands/json.ts').JsonSchemaDocument
    >;
    required: string[];
    additionalProperties: boolean;
  }
> = {
  'scene.mesh.bone_lod_batch': {
    type: 'object',
    properties: SCENE_MESH_BONE_LOD_BATCH_PROPERTIES,
    required: Object.keys(SCENE_MESH_BONE_LOD_BATCH_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.animation_lod_batch': {
    type: 'object',
    properties: SCENE_MESH_LOD_BATCH_PROPERTIES,
    required: Object.keys(SCENE_MESH_LOD_BATCH_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.bone_lod': {
    type: 'object',
    properties: SCENE_MESH_BONE_LOD_PROPERTIES,
    required: Object.keys(SCENE_MESH_BONE_LOD_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.animation_lod': {
    type: 'object',
    properties: SCENE_MESH_LOD_PROPERTIES,
    required: Object.keys(SCENE_MESH_LOD_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.morph': {
    type: 'object',
    properties: SCENE_MESH_MORPH_PROPERTIES,
    required: Object.keys(SCENE_MESH_MORPH_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.constraints': {
    type: 'object',
    properties: SCENE_MESH_CONSTRAINTS_PROPERTIES,
    required: Object.keys(SCENE_MESH_CONSTRAINTS_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.root_motion': {
    type: 'object',
    properties: SCENE_MESH_ROOT_MOTION_PROPERTIES,
    required: Object.keys(SCENE_MESH_ROOT_MOTION_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.events': {
    type: 'object',
    properties: SCENE_MESH_EVENTS_PROPERTIES,
    required: Object.keys(SCENE_MESH_EVENTS_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.socket': {
    type: 'object',
    properties: SCENE_MESH_SOCKET_PROPERTIES,
    required: Object.keys(SCENE_MESH_SOCKET_PROPERTIES),
    additionalProperties: false,
  },
  'scene.animation.control': {
    type: 'object',
    properties: SCENE_ANIMATION_CONTROL_PROPERTIES,
    required: Object.keys(SCENE_ANIMATION_CONTROL_PROPERTIES),
    additionalProperties: false,
  },
  'scene.mesh.animation': {
    type: 'object',
    properties: SCENE_MESH_ANIMATION_PROPERTIES,
    required: Object.keys(SCENE_MESH_ANIMATION_PROPERTIES),
    additionalProperties: false,
  },
};
