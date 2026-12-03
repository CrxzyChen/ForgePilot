import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST } from './installed-authoring-test-protocol.ts';
import type { CapabilityDescriptor } from './capability-registry.ts';
import { describeRuntimeSdk } from './game-sdk-description.ts';
import { admitCapability, type CapabilityReferences } from './capability-admission.ts';
import { validateCapabilityDescriptor } from './capability-schema-validator.ts';
import { NATIVE_COMPONENT_TEST, NATIVE_SDK_TEST, NATIVE_ADMISSION_TEST } from './installed-capability-test-catalog.ts';

const slices = {
  core: {
    sdk: ['ctx.readField', 'ctx.writeField', 'ctx.readBatch', 'ctx.writeBatch'],
    test: NATIVE_SDK_TEST,
    scenario:
      'SDK operation discovery, cost/limit descriptions, declarations and human/MCP parity; not execution qualification.',
    scope:
      'Game component access subset; lifecycle, persistence and other core composition require separate qualification.',
  },
  '2d': {
    sdk: ['ctx.readField', 'ctx.writeField', 'ctx.querySpatialSnapshot'],
    test: NATIVE_HIERARCHY_TEST,
    scenario:
      '2D hierarchy authoring, human/MCP transaction parity and committed transforms; not spatial-query qualification.',
    scope:
      'Game 2D component/transform authoring and selected spatial queries; not complete rendering, physics or resource qualification.',
  },
  '3d': {
    sdk: ['ctx.readField', 'ctx.writeField', 'ctx.querySpatialSnapshot'],
    test: NATIVE_3D_TEST,
    scenario:
      '3D transform/material/camera authoring and human/MCP transaction parity; not spatial-query qualification.',
    scope:
      'Game 3D component/transform authoring and selected spatial queries; not complete rendering, physics or resource qualification.',
  },
  ui: {
    sdk: ['ctx.readField', 'ctx.writeField', 'ctx.writeBatch'],
    test: NATIVE_UI_TEST,
    scenario:
      'UI source and component authoring transactions, committed script text and independent process replay; not all batch operations.',
    scope:
      'Game component-bound UI state and source transactions; not layout, physical input or GPU qualification.',
  },
} as const;

const accessCounters: Record<string, string> = {
  'ctx.readField': 'read_field',
  'ctx.writeField': 'write_field',
  'ctx.readBatch': 'read_batch',
  'ctx.writeBatch': 'write_batch',
};

function counterPath(operation: string): string | undefined {
  if (operation === 'ctx.querySpatialSnapshot')
    return 'runtime.read_trace.sdkSpatial.sample.counters.query_spatial_snapshot';
  const access = accessCounters[operation];
  return access
    ? `runtime.read_trace.sdkAccess.sample.counters.${access}`
    : undefined;
}

/** Installed metadata only. Missing counters are explicit gaps, not invented metrics. */
export function attachGameCapabilityContracts(
  root: string,
  capabilities: CapabilityDescriptor[],
  references?: CapabilityReferences,
) {
  const description = describeRuntimeSdk(root);
  if (
    description.backend !== 'game-runtime' ||
    description.state !== 'selection-checked'
  )
    return;
  for (const capability of capabilities) {
    const slice = slices[capability.id];
    const operations = slice.sdk.map((name) => {
      const operation = description.operations.find(
        (candidate) => candidate.name === name,
      );
      if (!operation) throw Error(`Missing installed SDK operation: ${name}`);
      return operation;
    });
    // Replace references wherever they occur: hierarchy also belongs to core.
    // Preserve that dependency instead of dropping it from the owning capability.
    capability.tests = [
      ...new Set(
        capability.tests.map((test) =>
          test === 'check:r10:hierarchy-write-parity'
            ? NATIVE_HIERARCHY_TEST
            : test === 'check:r10:3d-write-parity'
              ? NATIVE_3D_TEST
              : test === 'check:r10:prefab-write-parity'
                ? NATIVE_PREFAB_TEST
                : test === 'check:r10:ui-write-parity'
                  ? NATIVE_UI_TEST
                  : test === 'check:r10:animation-authoring'
                    ? NATIVE_ANIMATION_TEST
                    : test,
        ),
      ),
    ];
    if (!capability.tests.includes(slice.test))
      capability.tests.push(slice.test);
    if (!capability.tests.includes(NATIVE_ADMISSION_TEST))
      capability.tests.push(NATIVE_ADMISSION_TEST);
    // This shared transaction slice supplements, rather than replaces, P17/P19.
    if (
      capability.id === 'core' &&
      !capability.tests.includes(NATIVE_CAPABILITY_LIFECYCLE_TEST)
    )
      capability.tests.push(NATIVE_CAPABILITY_LIFECYCLE_TEST);
    if (
      capability.id === 'core' &&
      !capability.tests.includes(NATIVE_COMPONENT_TEST)
    )
      capability.tests.push(NATIVE_COMPONENT_TEST);
    capability.contract = {
      version: 'capability-contract/2',
      backend: 'game-runtime',
      implementation: 'partial',
      sdk: [...slice.sdk],
      limits: {
        ...description.limits,
        scope: slice.scope,
        counterScope:
          'Installed Studio-owner runtime.read_trace.sdkAccess and sdkSpatial samples only; requires a live owner and OBSERVED status. World-local cumulative binding entries after ABI conversion, including rejected calls; one per batch or spatial query, not item, candidate or index node. Check session, sampledTick and overflowed. NOT_EVALUATED performance qualification.',
        selection:
          'Consult runtime.sdk.describe operation states and component.runtimeSupport. Installed names do not imply project selection, source validity or host delivery.',
      },
      costs: operations.map((operation) => ({
        operation: operation.name,
        model: operation.cost,
        counters: counterPath(operation.name)
          ? [counterPath(operation.name)!]
          : [],
        counterStatus: counterPath(operation.name)
          ? 'AVAILABLE'
          : 'NOT_IMPLEMENTED',
      })),
      diagnostics: [
        ...description.diagnostics,
        'runtime.read_trace.sdkAccess (native-sdk-access-diagnostics/1)',
        'runtime.read_trace.sdkSpatial (native-sdk-spatial-diagnostics/1)',
      ],
      acceptance: [
        {
          id: `native:${capability.id}:admission-policy`,
          scenario:
            'Installed descriptor schema and synthetic incomplete-registration rejection; not production reference resolution or capability execution qualification.',
          test: NATIVE_ADMISSION_TEST,
        },
        ...(capability.id === 'core'
          ? [
              {
                id: 'native:core:installed-component-access',
                scenario:
                  'Installed isolated native scalar/batch access, invalid-write rejection, checkpoint restoration and fresh-process equality; not all core operations or performance qualification.',
                test: NATIVE_COMPONENT_TEST,
              },
            ]
          : []),
        {
          id: `native:${capability.id}:partial-contract`,
          scenario: slice.scenario,
          test: slice.test,
        },
      ],
    };
    capability.buildMetadata = {
      ...capability.buildMetadata,
      nativeContract: {
        version: 'capability-contract/2',
        manifestVersion: description.manifestVersion,
        scope: slice.scope,
        qualification: 'NOT_EVALUATED',
      },
    };
    capability.admission = admitCapability(capability, references);
    validateCapabilityDescriptor(capability);
  }
}
