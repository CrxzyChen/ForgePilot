import { copyNativeObservationKeys } from '../resource-validation/native-component-observation.ts';

const semanticId = { type: 'string', minLength: 3, maxLength: 256, pattern: '^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$' };
export const MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA = {
  type: 'array', maxItems: 256,
  items: { type: 'object', properties: { object: semanticId, component: semanticId }, required: ['object', 'component'], additionalProperties: false },
};

/** Native selection and transport projection are distinct inputs. Both MCP
 * routes validate/copy the same semantic IDs before dispatching native work. */
export function parseMcpRuntimeTraceRequest(args: Record<string, unknown>) {
  const { components, ...query } = args;
  return { input: components === undefined ? {} : { components: copyNativeObservationKeys(components) }, query };
}
