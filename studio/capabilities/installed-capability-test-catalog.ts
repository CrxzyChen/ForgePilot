import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST } from './installed-authoring-test-protocol.ts';

export const NATIVE_COMPONENT_TEST = 'native:component-access/1';
export const NATIVE_SDK_TEST = 'native:sdk-contract/1';
export const NATIVE_ADMISSION_TEST = 'native:admission-contract/1';

/** Fixed host implementations, not commands or paths supplied by project metadata. */
export function installedCapabilityTests() {
  return [
    ...[
      NATIVE_HIERARCHY_TEST,
      NATIVE_3D_TEST,
      NATIVE_PREFAB_TEST,
      NATIVE_UI_TEST,
      NATIVE_ANIMATION_TEST,
      NATIVE_CAPABILITY_LIFECYCLE_TEST,
    ].map((id) => ({
      id,
      backend: 'game-runtime',
      version: 1,
      scope:
        id === NATIVE_CAPABILITY_LIFECYCLE_TEST
          ? 'Game capability enablement, human/MCP approved file parity, proposal persistence across three MCP processes, inverse transaction isolation, atomic rejection and injected prepared-journal recovery. Not all P17/P19 authoring cases, actual OS crash recovery or runtime/performance qualification.'
          : id === NATIVE_ANIMATION_TEST
            ? 'Animation clock component and source rebinding: compiler-owned schema/backend selection, human/MCP component parity, two approved transactions and three independent native processes executing eight ticks, restoring and replaying equal complete checkpoints. Not mesh pose, advanced animation, GPU or performance qualification.'
            : id === NATIVE_UI_TEST
              ? 'UI state component (2 commands) and five-file authoring transaction: human/MCP parity, approval/undo/stale/duplicate/atomic guards, schema and backend selection, three independent native sessions with equal UI state and checkpoints. Not layout, GPU, physical input or performance qualification.'
              : id === NATIVE_PREFAB_TEST
                ? 'Prefab create/instantiate/root apply/revert and runtime catalog (5 transactions, 8 operations): exact human/MCP writes, approval bytes, undo, stale/duplicate/atomic rejection, native spawning and independent-process checkpoint replay. Not complete subtree merge, capability or performance qualification.'
                : `${id === NATIVE_HIERARCHY_TEST ? '2D hierarchy (22 operations)' : '3D transform/material/camera (9 operations)'}: human/shared-command and real MCP transactions, approval bytes, undo, stale/duplicate/hash rejection and native presentation. Not complete capability or performance qualification.`,
      qualification: 'NOT_EVALUATED',
      command: 'capability.test.run',
      arguments: { id },
      platforms: ['win32'],
      limits: {
        workerHeapMiB: 384,
        timeoutMs: 120000,
        cancellationGraceMs: 5000,
      },
      projectEffects:
        'Durable report only; fixture projects and processes are host-owned, guarded and isolated. Valid abandoned ownership records are recovered on subsequent runs.',
    })),
    {
      id: NATIVE_ADMISSION_TEST,
      backend: 'game-runtime',
      version: 1,
      scope:
        'Bundled descriptor schemas and synthetic admission candidates: missing schema, commands, tests, SDK, costs and counters cannot declare completeness. Not production reference resolution or gameplay qualification.',
      qualification: 'NOT_EVALUATED',
      command: 'capability.test.run',
      arguments: { id: NATIVE_ADMISSION_TEST },
      limits: { workerHeapMiB: 384, timeoutMs: 60000 },
      projectEffects:
        'Durable report only; synthetic candidates run in an isolated worker.',
    },
    {
      id: NATIVE_SDK_TEST,
      backend: 'game-runtime',
      version: 1,
      scope:
        'Installed SDK declaration/compiler examples, operation/version/selection/cost/limit metadata, immutable descriptions, invalid configuration and schema rejection. No gameplay or performance qualification.',
      qualification: 'NOT_EVALUATED',
      command: 'capability.test.run',
      arguments: { id: NATIVE_SDK_TEST },
      limits: { workerHeapMiB: 384, timeoutMs: 60000 },
      projectEffects:
        'Durable report only; fixed selection fixtures and type checking run in an isolated worker.',
    },
    {
      id: NATIVE_COMPONENT_TEST,
      backend: 'game-runtime',
      version: 1,
      scope:
        'Scalar/batch component access, write-after-read visibility, detached reads, rejected schema/permission writes, checkpoint restoration and independent native process replay.',
      qualification: 'NOT_EVALUATED',
      command: 'capability.test.run',
      arguments: { id: NATIVE_COMPONENT_TEST },
      projectEffects:
        'Durable report only; fixture and native worlds are host-owned and isolated.',
    },
  ];
}
