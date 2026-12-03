import { NATIVE_LIVE_TOOLS } from '../commands/native-live-tools.ts';
import { MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA } from './mcp-runtime-trace.ts';

type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
export function hasStudioRuntimeConnection(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    env.AIGAME_STUDIO_ASSET_BROKER_URL || env.AIGAME_STUDIO_ASSET_BROKER_TOKEN,
  );
}
/** Discovery reports the configured adapter, not connection liveness. */
export function runtimeToolView<T extends Tool>(
  tools: readonly T[],
  bound: boolean,
): T[] {
  if (!bound) return [...tools];
  return tools
    .filter(
      (tool) =>
        !tool.name.startsWith('runtime.') ||
        ['runtime.sdk.describe', 'runtime.connection.describe'].includes(
          tool.name,
        ) ||
        NATIVE_LIVE_TOOLS.has(tool.name),
    )
    .map((tool) => {
      if (!NATIVE_LIVE_TOOLS.has(tool.name)) return tool;
      let schema = structuredClone(tool.inputSchema);
      const properties = {
        ...(schema.properties as Record<string, unknown>),
      };
      let description = tool.description;
      if (
        [
          'runtime.run',
          'runtime.resume',
          'runtime.restart',
          'runtime.advance_ticks',
        ].includes(tool.name)
      ) {
        properties.ticks = { type: 'integer', minimum: 1, maximum: 8 };
        if (tool.name !== 'runtime.advance_ticks')
          properties.continuous = { type: 'boolean' };
      }
      if (tool.name === 'runtime.run') {
        delete properties.commands;
        delete properties.inputs;
        properties.seed = { type: 'integer', minimum: 0, maximum: 0xffff_ffff };
        description =
          'Start the owning Studio native world with 1–8 initial fixed ticks. continuous=false leaves it paused; this replaces the current session.';
      }
      if (tool.name === 'runtime.advance_ticks')
        description =
          'Advance the owning paused native world by 1–8 fixed ticks with exact sessionId, generation and expectedTick. Stale checkpoints fail without advancing.';
      if (tool.name === 'runtime.input')
        properties.value = { type: ['number', 'boolean'] };
      if (tool.name === 'runtime.read_trace') {
        description +=
          ' Includes spatialWork: native-spatial-work-diagnostics/1 with actual successful query node/leaf walks and committed per-dimension index updates/refits/rotations. Startup construction is included; compare sampled deltas for hot work. Failed query work still counts while uncommitted index changes do not. This is not exact physics, GPU work or performance qualification.';
        description +=
          ' Includes worldWork: versioned native-world-work-diagnostics/1, cumulative selected component read conversion nodes, conservative value_charge bytes, component staging/validation/projection work, explicit full snapshots and type query/index work. Bytes are charged logical values, not allocations, JSON wire or GPU bytes. Failed rolled-back work still counts; no CPU or window latency inference.';
        description +=
          ' Includes sdkSpatial: bounded querySpatialSnapshot binding-entry counters (including rejected queries), not index work or CPU time. Includes sdkAccess: the latest validated native component binding-entry counters with session and sampled Tick. Rejected calls count; batches count once. NO_SESSION/NOT_SAMPLED are not zero measurements; performance qualification remains NOT_EVALUATED.';
        properties.components = structuredClone(MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA);
      }
      schema = { ...schema, properties };
      return {
        ...tool,
        inputSchema: schema,
        description:
          description +
          ' Uses the configured Studio native owner; runtime.connection.describe verifies liveness. No local fallback.',
      };
    });
}
