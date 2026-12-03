import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import schema from '../../schemas/game-sdk-description.schema.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import packageMetadata from '../../package.json' with { type: 'json' };
import { inspectGameRuntimeSelection } from './runtime-support.ts';
import { assertDescriptorReturnBudget } from './descriptor-return-admission.ts';

import {
  gameSdkOperations as operations,
  gameSdkLimits as limits,
} from '../../sdk/game-sdk/description.ts';

let validate: ValidateFunction | undefined;
export function validateRuntimeSdkDescription(value: unknown): void {
  assertDescriptorReturnBudget(value, 'runtime.sdk.describe');
  validate ??= new Ajv2020({ strict: false, allErrors: true }).compile(schema);
  if (!validate(value))
    throw new ProjectError(
      'NATIVE_SDK_DESCRIPTION_INVALID',
      'Runtime SDK description violates its bundled schema.',
      { errors: structuredClone(validate.errors ?? []) },
    );
}

/** Read-only project selection description. It neither loads a world nor certifies it. */
export function describeRuntimeSdk(root: string) {
  const inspected = inspectGameRuntimeSelection(root);
  const selection = {
    backend: 'game-runtime' as const,
    manifestVersion: inspected.version,
    state: inspected.problem ? 'invalid-configuration' : 'selection-checked',
    limitations: inspected.problem
      ? [inspected.problem]
      : [
          'Authoring registration does not certify runtime or performance support.',
        ],
  };
  const native = selection.backend === 'game-runtime';
  const valid = native && selection.state !== 'invalid-configuration';
  const version = valid ? Number(selection.manifestVersion!.split('/')[1]) : 0;
  const description = {
    schemaId: 'aigame://schemas/game-sdk-description/2',
    contract: 'game-sdk-description/2',
    engineVersion: packageMetadata.version,
    backend: selection.backend,
    manifestVersion: selection.manifestVersion,
    state: valid ? 'selection-checked' : 'invalid-configuration',
    sdkVersion: valid ? 'game-sdk/2' : null,
    protocol: valid ? 'native-session/6' : null,
    implementation: 'partial',
    qualification: 'NOT_EVALUATED',
    evidence: {
      status: 'NOT_BOUND',
      executionRevision: null,
      checks: valid
        ? [
            {
              id: 'native-sdk:components',
              scenario: 'Scoped access, authority, rollback and typed storage',
              command:
                'cargo test -p ai-game-runtime --lib native_components --offline',
            },
            {
              id: 'native-sdk:execution',
              scenario:
                'State, input, events and deterministic callback execution',
              command:
                'cargo test -p ai-game-runtime --lib native_execution --offline',
            },
            {
              id: 'native-sdk:discovery',
              scenario:
                'Human/MCP parity, version selection and bundled schema',
              command: 'npm run check:r10:sdk-description',
            },
            {
              id: 'native-sdk:physics-query',
              scenario:
                'Selected resident solver geometry, filters, scope expiry and failure rollback',
              command:
                'cargo test --locked -p ai-game-runtime --lib physics_sdk_query',
            },
            {
              id: 'native-sdk:physics-motion',
              scenario:
                'Scoped command permissions, ordered deferred application, atomic rejection and guest-failure discard',
              command:
                'cargo test --locked -p ai-game-runtime --lib physics_sdk_motion',
            },
            {
              id: 'native-sdk:physics-character',
              scenario:
                'Deferred capsule movement, grounded/jump results, authority, expiry, shared budget and guest-failure discard',
              command:
                'cargo test --locked -p ai-game-runtime --lib physics_sdk_character',
            },
            {
              id: 'native-sdk:physics-destroy',
              scenario:
                'Whole-subtree authority, callback visibility, deferred solver removal, conflicts, shared budget and guest-failure rollback',
              command:
                'cargo test --locked -p ai-game-runtime --lib physics_sdk_destroy',
            },
          ]
        : [],
    },
    costBasis:
      'Algorithmic operation description; excludes caller getter code and is not a measured latency guarantee.',
    operations: valid
      ? operations.map((op) => ({
          ...op,
          ...(op.requiredCapability === 'native-game-flow/1' && inspected.gameFlow === 'native-game-flow/2' ? {requiredCapability:inspected.gameFlow}:{}),
          ...(op.requiredCapability === 'native-scene-navigation/1' && (inspected.navigation === 'native-scene-navigation/2' || inspected.navigation === 'native-scene-navigation/3') ? {requiredCapability:inspected.navigation}:{}),
          ...(op.requiredCapability === 'native-scene-audio/1' &&
          (inspected.audio === 'native-scene-audio/2' || (inspected.audio === 'native-scene-audio/3' || inspected.audio === 'native-scene-audio/4'))
            ? { requiredCapability: inspected.audio }
            : {}),
          ...((op.requiredCapability === 'native-scene-physics/1' || (op.requiredCapability === 'native-scene-physics/3' && inspected.physics?.version === 'native-scene-physics/4')) &&
          (inspected.physics?.version === 'native-scene-physics/2' || inspected.physics?.version === 'native-scene-physics/3' || inspected.physics?.version === 'native-scene-physics/4')
            ? { requiredCapability: inspected.physics.version }
            : {}),
          state:
            version < op.minManifest
              ? 'requires-manifest-upgrade'
              : op.requiredPhysicsDimension &&
                  inspected.physics?.dimension !== op.requiredPhysicsDimension
                ? 'requires-capability-selection'
                : op.requiredCapability &&
                    op.requiredCapability !== inspected.navigation &&
                    !(op.requiredCapability === 'native-scene-navigation/1' && (inspected.navigation === 'native-scene-navigation/2' || inspected.navigation === 'native-scene-navigation/3')) &&
                    op.requiredCapability !== inspected.animation &&
                    op.requiredCapability !== inspected.audio &&
                    op.requiredCapability !== inspected.physics?.version &&
                    op.requiredCapability !== inspected.physicsPrefabs &&
                    op.requiredCapability !== inspected.persistence &&
                    op.requiredCapability !== inspected.sceneComposition &&
                    op.requiredCapability !== inspected.gameFlow &&
                    !(op.requiredCapability === 'native-game-flow/1' && inspected.gameFlow === 'native-game-flow/2') &&
                    op.requiredCapability !== inspected.gamePause &&
                    !(op.requiredCapability === 'native-game-pause/1' && inspected.gamePause === 'native-game-pause/2') &&
                    op.requiredCapability !== inspected.behaviors &&
                    !(op.requiredCapability === 'native-object-behavior/1' && ['native-object-behavior/2','native-object-behavior/3'].includes(inspected.behaviors ?? '')) &&
                    op.requiredCapability !== inspected.network &&
                    !(
                      op.requiredCapability === 'native-scene-audio/1' &&
                      (inspected.audio === 'native-scene-audio/2' || (inspected.audio === 'native-scene-audio/3' || inspected.audio === 'native-scene-audio/4'))
                    ) &&
                    !(
                      (op.requiredCapability === 'native-scene-physics/1' || (op.requiredCapability === 'native-scene-physics/3' && inspected.physics?.version === 'native-scene-physics/4')) &&
                      (inspected.physics?.version === 'native-scene-physics/2' || inspected.physics?.version === 'native-scene-physics/3' || inspected.physics?.version === 'native-scene-physics/4')
                    ) &&
                    !(
                      op.requiredCapability === 'native-scene-animation/1' &&
                      (inspected.animation === 'native-scene-animation/2' ||
                        inspected.animation === 'native-scene-animation/3')
                    ) &&
                    !(
                      op.requiredCapability ===
                        'native-persistence-mailbox/1' &&
                      inspected.persistence === 'native-persistence-mailbox/2'
                    )
                  ? 'requires-capability-selection'
                  : 'available',
          instrumentation: 'NOT_IMPLEMENTED',
        }))
      : [],
    limits: (valid ? { ...limits } : {}) as Partial<typeof limits>,
    diagnostics: valid
      ? [
          'SDK_VIEW_EXPIRED',
          'SDK_WRITE_DENIED',
          'SDK_VALUE_LIMIT',
          'SDK_WORLD_LIMIT',
          'SDK_BATCH_LIMIT',
          'SDK_BATCH_RESULT_LIMIT',
          'SDK_EVENT_LIMIT',
          'SDK_SYSTEM_MUST_BE_SYNCHRONOUS',
          'SDK_PHYSICS_QUERY_INVALID',
          'PHYSICS_QUERY_HIT_LIMIT',
        ]
      : [],
    limitations: valid
      ? [
          'Selection is not full manifest/scene validation or runtime/performance qualification.',
          'Component data access uses direct QuickJS bindings; host checkpoint/transport still uses JSON.',
          'Systems are global callbacks; disabled objects do not suspend systems.',
          'Structural APIs commit at callback exit; component writes are visible immediately.',
          'Per-operation counters are not exposed by this description; internal fixture counters do not certify all operations.',
          'Physics, navigation, animation, audio, UI and 3D runtime composition are not implied by these data/system APIs.',
        ]
      : selection.limitations,
  };
  validateRuntimeSdkDescription(description);
  return description;
}
